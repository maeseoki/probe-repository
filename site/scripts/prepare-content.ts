import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import YAML from 'yaml';
import {
  SourceRegistrySchema,
  FigureRecordSchema,
  TableRecordSchema,
  DocumentIndexItemSchema,
  SectionIndexItemSchema,
  FigureIndexItemSchema,
  parseMarkdownUnit,
  serializeMarkdownUnit,
} from '@probe/core';
import type {
  FigureRecord,
  TableRecord,
  DocumentIndexItem,
  SectionIndexItem,
  FigureIndexItem,
} from '@probe/core';

const root = path.resolve('..');
const docs = path.resolve('src/content/docs');
const pub = path.resolve('public');
const profile = process.env.PROBE_PROFILE ?? 'public';

if (profile !== 'public' && profile !== 'private') {
  throw new Error(`Invalid PROBE_PROFILE: ${profile}`);
}

const allowed = (status: string): boolean => profile === 'private' || status === 'public';

const registry = SourceRegistrySchema.parse(
  YAML.parse(await fs.readFile(path.join(root, 'sources/registry.yaml'), 'utf8')),
);
const sources = new Map(registry.sources.map((s) => [s.sourceId, s]));

async function walk(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  const nested = await Promise.all(
    entries.map((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name))
        : e.isFile()
          ? [path.join(dir, e.name)]
          : [],
    ),
  );
  return nested.flat().sort();
}

async function write(file: string, data: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data, 'utf8');
}

function escapeMdxBody(markdown: string): string {
  // Strip HTML comments and escape bare `{`, `}`, and `<` outside fenced/inline code
  // so technical units containing `< 0.5 V` or `{pin}` compile cleanly in Starlight MDX.
  const lines = markdown.split(/\r?\n/);
  let inFence = false;
  const out: string[] = [];

  for (const line of lines) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }

    // Preserve inline code spans while escaping MDX metacharacters outside them
    const segments = line.split(/(`[^`]*`)/g);
    const transformed = segments
      .map((seg, idx) => {
        if (idx % 2 === 1) return seg;
        return seg
          .replace(/<!--[\s\S]*?-->/g, '')
          .replace(/\{/g, '\\{')
          .replace(/\}/g, '\\}')
          .replace(/<(?=[0-9\s=.~+-])/g, '&lt;')
          .replace(/<(\/?)(?!(?:a|br|code|em|hr|img|kbd|li|ol|p|strong|sub|sup|ul)\b)/g, '&lt;$1');
      })
      .join('');
    out.push(transformed);
  }
  return out.join('\n');
}

function yamlTitle(title: string, description?: string): string {
  const lines = [`title: ${JSON.stringify(title)}`];
  if (description) lines.push(`description: ${JSON.stringify(description)}`);
  return `---\n${lines.join('\n')}\n---\n\n`;
}

function componentImport(name: string): string {
  return `import ${name} from '/src/components/${name}.astro';\n`;
}

const isSourceAllowed = (id: string): boolean => {
  const s = sources.get(id);
  return Boolean(s) && allowed(s!.publicationStatus);
};

// Clean generated content before regenerating for the active profile
for (const p of ['manuals', 'knowledge', 'projects']) {
  await fs.rm(path.join(docs, p), { recursive: true, force: true });
}
for (const p of ['md', 'index', 'media', 'llms.txt']) {
  await fs.rm(path.join(pub, p), { recursive: true, force: true });
}

const corpusFiles = await walk(path.join(root, 'corpus'));
const figures = new Map<string, FigureRecord>();
const tables = new Map<string, TableRecord>();

for (const file of corpusFiles.filter((f) => /\/figures\/[^/]+\.json$/.test(f))) {
  const f = FigureRecordSchema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
  if (allowed(f.publicationStatus) && isSourceAllowed(f.sourceId)) {
    figures.set(f.figureId, f);
  }
}

for (const file of corpusFiles.filter((f) => /\/tables\/[^/]+\.json$/.test(f))) {
  const t = TableRecordSchema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
  if (allowed(t.publicationStatus) && isSourceAllowed(t.sourceId) && figures.has(t.visualReferenceFigureId)) {
    tables.set(t.tableId, t);
  }
}

function assetUrl(assetPath: string): string {
  const clean = assetPath.replaceAll('\\', '/').replace(/^\.\//, '');
  if (!/^(corpus|knowledge)\//.test(clean) || clean.split('/').includes('..')) {
    throw new Error(`Invalid asset path: ${assetPath}`);
  }
  return `/media/${clean}`;
}

for (const f of figures.values()) {
  for (const asset of [f.masterAsset, f.webAsset]) {
    const url = assetUrl(asset.path);
    const target = path.join(pub, url.slice(1));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(root, asset.path), target);
  }
}

const documents: DocumentIndexItem[] = [];
const sections: SectionIndexItem[] = [];
const figureIndex: FigureIndexItem[] = [];
const links: string[] = [];
const writtenMdxRoutes = new Set<string>();

const unitFiles = [
  ...corpusFiles.filter((f) => /\/sections\/[^/]+\.md$/.test(f)),
  ...(await walk(path.join(root, 'knowledge'))).filter((f) => f.endsWith('.md')),
  ...(await walk(path.join(root, 'projects'))).filter((f) => f.endsWith('.md')),
];

for (const file of unitFiles) {
  const raw = await fs.readFile(file, 'utf8');
  const { frontmatter: u, body } = parseMarkdownUnit(raw);

  if (!allowed(u.publicationStatus)) continue;
  if (u.kind === 'corpus_section') {
    if (!u.sourceId || !isSourceAllowed(u.sourceId)) continue;
    if (u.provenance.some((p) => !isSourceAllowed(p.sourceId))) continue;
  } else {
    // Public curated knowledge/projects may cite private bibliographic sources by reference,
    // as long as the cited source exists in registry.yaml (never exposing private bodies/images).
    if (u.provenance.some((p) => !sources.has(p.sourceId))) {
      throw new Error(`Unknown provenance sourceId in ${file}`);
    }
    if (u.sourceId && !isSourceAllowed(u.sourceId)) continue;
  }

  const rel = path.relative(root, file).replaceAll('\\', '/');
  const parts = rel.split('/');
  let route: string;

  if (u.kind === 'corpus_section') {
    if (!u.sourceId || parts[0] !== 'corpus' || parts[1] !== u.sourceId) {
      throw new Error(`Invalid corpus path: ${rel}`);
    }
    const chapter =
      (u.hierarchy[0] || 'sections')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'sections';
    route = `manuals/${u.sourceId}/${chapter}/${path.basename(file, '.md')}`;
  } else if (u.kind === 'knowledge_topic' && parts[0] === 'knowledge') {
    route = `knowledge/${parts.slice(1).join('/').replace(/\.md$/, '')}`;
  } else if (u.kind === 'project_doc' && parts[0] === 'projects') {
    route = `projects/${parts.slice(1).join('/').replace(/\.md$/, '')}`;
  } else {
    throw new Error(`Invalid unit path: ${rel}`);
  }

  const mdUrl = `/md/${route}.md`;
  const webUrl = `/${route}/`;

  const figs = u.figureIds
    .map((id) => figures.get(id))
    .filter((x): x is FigureRecord => Boolean(x));
  const tabs = u.tableIds
    .map((id) => tables.get(id))
    .filter((x): x is TableRecord => Boolean(x));

  const provenanceSummary = u.provenance
    .map((p) => {
      const printed =
        p.printedPages === 'unknown'
          ? 'unknown'
          : `${p.printedPages.start}–${p.printedPages.end} (${p.printedPages.confidence})`;
      return `- Fuente: \`${p.sourceId}\` (${p.edition}) | Páginas PDF: ${p.physicalPages.start}–${p.physicalPages.end} | Páginas impresas: ${printed}`;
    })
    .join('\n');

  const figureContextLines = figs
    .map(
      (f) =>
        `- Figura \`${f.figureId}\`: [${f.title}](${assetUrl(f.webAsset.path)}) ([maestro sin pérdida](${assetUrl(f.masterAsset.path)}))`,
    )
    .join('\n');

  const tableContextLines = tabs
    .map((t) => {
      const refFig = figures.get(t.visualReferenceFigureId)!;
      return `- Tabla \`${t.tableId}\`: ${t.title} ([referencia visual](${assetUrl(refFig.webAsset.path)}))`;
    })
    .join('\n');

  const contextBlock = [
    '## Procedencia y aplicabilidad',
    '',
    provenanceSummary,
    '',
    `- **Aplicabilidad**: ${u.applicability.make} ${u.applicability.model} (${u.applicability.generation}), años: ${u.applicability.years === 'unknown' ? 'unknown' : `${u.applicability.years.from}–${u.applicability.years.to}`}, motores: ${u.applicability.engines.join(', ')}, mercados: ${u.applicability.markets.join(', ')}`,
    `- **Extracción**: \`${u.extractionMethod}\` | **Revisión**: \`${u.reviewStatus}\` | **Publicación**: \`${u.publicationStatus}\``,
    figureContextLines ? `\n### Figuras vinculadas\n\n${figureContextLines}` : '',
    tableContextLines ? `\n### Tablas vinculadas\n\n${tableContextLines}` : '',
    '',
  ]
    .filter(Boolean)
    .join('\n');

  await write(
    path.join(pub, mdUrl.slice(1)),
    serializeMarkdownUnit(u, `${contextBlock}\n${body}`),
  );

  const imports =
    componentImport('ProvenanceBanner') +
    (figs.length ? componentImport('FigureCard') : '') +
    (tabs.length ? componentImport('TableEvidence') : '');

  const safeBody = escapeMdxBody(body);
  const render = [
    `<ProvenanceBanner unit={${JSON.stringify(u)}} markdownUrl=${JSON.stringify(mdUrl)} />`,
    '',
    safeBody,
    figs.length
      ? '\n' +
        figs
          .map(
            (f) =>
              `<FigureCard figure={${JSON.stringify(f)}} webUrl=${JSON.stringify(assetUrl(f.webAsset.path))} masterUrl=${JSON.stringify(assetUrl(f.masterAsset.path))} />`,
          )
          .join('\n\n')
      : '',
    tabs.length
      ? '\n' +
        tabs
          .map(
            (t) =>
              `<TableEvidence table={${JSON.stringify(t)}} figureUrl=${JSON.stringify(assetUrl(figures.get(t.visualReferenceFigureId)!.webAsset.path))} />`,
          )
          .join('\n\n')
      : '',
    '',
  ]
    .filter((chunk) => chunk !== '')
    .join('\n');

  await write(path.join(docs, `${route}.mdx`), yamlTitle(u.title) + imports + '\n' + render);
  writtenMdxRoutes.add(`${route}.mdx`);

  sections.push(
    SectionIndexItemSchema.parse({
      ...u,
      figureIds: figs.map((f) => f.figureId),
      tableIds: tabs.map((t) => t.tableId),
      webUrl,
      markdownUrl: mdUrl,
      contentSha256: createHash('sha256').update(body).digest('hex'),
    }),
  );

  if (u.kind !== 'corpus_section') {
    documents.push(
      DocumentIndexItemSchema.parse({
        ...u,
        webUrl,
        markdownUrl: mdUrl,
        sectionCount: 1,
        figureCount: figs.length,
      }),
    );
  }

  links.push(`- [${u.title}](${mdUrl}) — \`${u.id}\` (\`${u.reviewStatus}\`)`);
}

for (const f of figures.values()) {
  figureIndex.push(
    FigureIndexItemSchema.parse({
      ...f,
      webAssetUrl: assetUrl(f.webAsset.path),
      masterAssetUrl: assetUrl(f.masterAsset.path),
      markdownSectionUrl: sections.find((s) => s.id === f.sectionId)?.markdownUrl,
    }),
  );
}

for (const s of registry.sources) {
  const visible = allowed(s.publicationStatus);
  const own = sections.filter((x) => x.sourceId === s.sourceId);
  const mdBody = own.length
    ? own.map((x) => `- [${x.title}](${x.webUrl}) ([Markdown](${x.markdownUrl}))`).join('\n')
    : 'Sin secciones procesadas todavía en este perfil.';

  await write(
    path.join(docs, `manuals/${s.sourceId}/index.mdx`),
    yamlTitle(s.title) +
      componentImport('SourceCatalogCard') +
      `\n<SourceCatalogCard source={${JSON.stringify(s)}} />\n\n${
        visible
          ? mdBody
          : 'El contenido completo de esta fuente es `private_only` por derechos de autor y no se publica en compilaciones públicas (`PROBE_PROFILE=public`).'
      }\n`,
  );

  if (visible) {
    documents.push(
      DocumentIndexItemSchema.parse({
        schemaVersion: s.schemaVersion,
        id: s.sourceUrn,
        kind: 'source_manual',
        sourceId: s.sourceId,
        title: s.title,
        language: s.languages[0] ?? 'es',
        publicationStatus: s.publicationStatus,
        applicability: s.applicability,
        webUrl: `/manuals/${s.sourceId}/`,
        markdownUrl: `/md/manuals/${s.sourceId}/index.md`,
        sectionCount: own.length,
        figureCount: [...figures.values()].filter((f) => f.sourceId === s.sourceId).length,
      }),
    );
    await write(
      path.join(pub, `md/manuals/${s.sourceId}/index.md`),
      `---\ntitle: ${JSON.stringify(s.title)}\nsourceId: ${JSON.stringify(s.sourceId)}\nedition: ${JSON.stringify(s.edition)}\n---\n\n${own.map((x) => `- [${x.title}](${x.markdownUrl})`).join('\n')}\n`,
    );
  }
}

await write(
  path.join(docs, 'manuals/index.mdx'),
  yamlTitle('Catálogo de fuentes y manuales') +
    componentImport('SourceCatalogCard') +
    `\nPerfil de compilación activo: \`${profile}\`.\n\n` +
    registry.sources.map((s) => `<SourceCatalogCard source={${JSON.stringify(s)}} />`).join('\n\n') +
    '\n',
);

const generatedIndices: Array<[string, string, string]> = [
  ['knowledge/index', 'Base de conocimiento temática', '/knowledge/'],
  ['projects/index', 'Proyectos aplicados', '/projects/'],
  ['projects/obd1-diagnostics/index', 'Diagnóstico OBD-I (MECS / EEC-IV)', '/projects/obd1-diagnostics/'],
];

for (const [route, title, prefix] of generatedIndices) {
  if (writtenMdxRoutes.has(`${route}.mdx`)) continue;
  const matching = sections.filter((s) => s.webUrl.startsWith(prefix));
  const list = matching.length
    ? matching.map((s) => `- [${s.title}](${s.webUrl}) — \`${s.domain ?? s.kind}\``).join('\n')
    : 'Todavía no hay documentos publicados en esta sección para el perfil activo.';
  await write(path.join(docs, `${route}.mdx`), yamlTitle(title) + list + '\n');
}

await write(
  path.join(docs, 'index.mdx'),
  yamlTitle('Ford Probe Knowledge Base') +
    `Base de conocimiento técnico del **Ford Probe** (y plataformas Mazda MX-6 / 626 compatibles) con trazabilidad documental estricta.\n\n` +
    `Perfil de compilación activo: \`${profile}\`.\n\n` +
    `## Navegación principal\n\n` +
    `- [Catálogo de fuentes y manuales](/manuals/) (${registry.sources.length} fuentes registradas)\n` +
    `- [Base de conocimiento temática](/knowledge/) (${sections.filter((s) => s.kind === 'knowledge_topic').length} artículos públicos)\n` +
    `- [Proyecto de diagnóstico OBD-I](/projects/obd1-diagnostics/)\n\n` +
    `## Acceso para LLMs e integraciones\n\n` +
    `- [llms.txt](/llms.txt)\n` +
    `- [Catálogo de documentos (JSON)](/index/documents.json)\n` +
    `- [Índice de secciones (JSONL)](/index/sections.jsonl)\n` +
    `- [Índice de figuras (JSONL)](/index/figures.jsonl)\n`,
);

await write(path.join(pub, 'index/documents.json'), JSON.stringify(documents, null, 2) + '\n');
await write(
  path.join(pub, 'index/sections.jsonl'),
  sections.map((x) => JSON.stringify(x)).join('\n') + (sections.length ? '\n' : ''),
);
await write(
  path.join(pub, 'index/figures.jsonl'),
  figureIndex.map((x) => JSON.stringify(x)).join('\n') + (figureIndex.length ? '\n' : ''),
);
await write(
  path.join(pub, 'llms.txt'),
  [
    '# Ford Probe Knowledge Base',
    '',
    `Documentación técnica del Ford Probe con trazabilidad verificable (páginas físicas PDF, páginas impresas, aplicabilidad y figuras). Perfil activo: ${profile}.`,
    '',
    '## Índices estructurados',
    '',
    '- [Catálogo de documentos (JSON)](/index/documents.json)',
    '- [Secciones documentales (JSONL)](/index/sections.jsonl)',
    '- [Figuras y esquemas (JSONL)](/index/figures.jsonl)',
    '',
    '## Documentos Markdown autónomos',
    '',
    links.length ? links.join('\n') : '_Sin secciones publicadas todavía en este perfil._',
    '',
  ].join('\n'),
);
