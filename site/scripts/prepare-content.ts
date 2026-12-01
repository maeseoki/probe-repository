import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import YAML from 'yaml';
import { chunkUnit, formatChunkMarkdownForExport } from '../../packages/pipeline/src/chunking/index.js';
import { TECHNICAL_DOMAINS, TECHNICAL_DOMAIN_LABELS, loadTechnicalRecords, filterTechnicalRecordsForProfile, buildTechnicalIndexManifest } from '../../packages/pipeline/src/technical-index/index.js';
import {
  ChunkIndexItemSchema, slugify, SourceRegistrySchema, ExportProfilesConfigSchema, PageRecordSchema, PageIndexItemSchema, TableIndexItemSchema,
  FigureRecordSchema,
  TableRecordSchema,
  DocumentIndexItemSchema,
  SectionIndexItemSchema,
  FigureIndexItemSchema,
  parseMarkdownUnit,
  serializeMarkdownUnit,
} from '@probe/core';
import type {
  ChunkIndexItem, TechnicalRecord, FigureRecord,
  TableRecord,
  DocumentIndexItem,
  SectionIndexItem,
  FigureIndexItem,
} from '@probe/core';

const root = path.resolve('..');
const docs = path.resolve('src/content/docs');
const pub = path.resolve('public');
const config = ExportProfilesConfigSchema.parse(YAML.parse(await fs.readFile(path.join(root, 'sources/export-profiles.yaml'), 'utf8')));
const profile = process.env.PROBE_PROFILE ?? 'public';
const spec = config.profiles[profile];
if (!spec) throw new Error(`Invalid PROBE_PROFILE: ${profile}`);
const mediaBase = (process.env.PUBLIC_MEDIA_BASE_URL ?? spec.mediaBaseUrl).replace(/\/+$/, '');
const allowed = (status: string): boolean => spec.allowedPublicationStatuses.some((s) => s === status);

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
          .replace(/</g, '&lt;');
      })
      .join('');
    out.push(transformed);
  }
  return out.join('\n');
}

function escapeHtml(value: string): string { return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll('{', '&#123;').replaceAll('}', '&#125;'); }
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
  return Boolean(s) && allowed(s!.publicationStatus) && (!spec.includeSourceIds || spec.includeSourceIds.includes(id)) && !spec.excludeSourceIds.includes(id);
};

// Clean generated content before regenerating for the active profile
for (const p of ['manuals', 'knowledge', 'projects', 'technical-index']) {
  await fs.rm(path.join(docs, p), { recursive: true, force: true });
}
for (const p of ['md', 'index', 'media', 'overrides', 'llms.txt']) {
  await fs.rm(path.join(pub, p), { recursive: true, force: true });
}

const corpusFiles = spec.includeCorpusManuals ? (await Promise.all(registry.sources.filter((s) => isSourceAllowed(s.sourceId)).map((s) => walk(path.join(root, 'corpus', s.sourceId))))).flat() : [];
const pages = corpusFiles.filter((f) => /\/pages\/p[^/]+\.json$/.test(f)).map(async (f) => PageRecordSchema.parse(JSON.parse(await fs.readFile(f, 'utf8'))));
const pageRecords = await Promise.all(pages);
const pagesBySourceAndNum = new Map(pageRecords.map((p) => [`${p.sourceId}:${p.physicalPage}`, p]));
const chunkIndex: ChunkIndexItem[] = [];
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
  return `${mediaBase}/media/${clean}`;
}

async function copyAsset(asset: string): Promise<void> {
  if (mediaBase) return;
  const target = path.join(pub, assetUrl(asset).slice(1));
  await fs.mkdir(path.dirname(target), { recursive: true });
  try { await fs.link(path.join(root, asset), target); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw error; await fs.copyFile(path.join(root, asset), target); }
}
for (const f of figures.values()) for (const asset of [f.masterAsset, f.webAsset]) await copyAsset(asset.path);
for (const page of pageRecords) for (const asset of [page.pageImageWebPath, page.pageImageMasterPath]) if (asset) await copyAsset(asset);

const documents: DocumentIndexItem[] = [];
const sections: SectionIndexItem[] = [];
const figureIndex: FigureIndexItem[] = [];
const links: string[] = [];
const writtenMdxRoutes = new Set<string>();

const unitFiles = [
  ...corpusFiles.filter((f) => /\/sections\/[^/]+\.md$/.test(f)),
  ...(spec.includeKnowledge ? await walk(path.join(root, 'knowledge')) : []).filter((f) => f.endsWith('.md')),
  ...(spec.includeProjects ? await walk(path.join(root, 'projects')) : []).filter((f) => f.endsWith('.md')),
];

for (const file of unitFiles) {
  const raw = await fs.readFile(file, 'utf8');
  const { frontmatter: u, body } = parseMarkdownUnit(raw);

  if (!allowed(u.publicationStatus) || u.tags.some((t) => spec.excludeTags.includes(t)) || (u.domain && spec.excludeDomains.includes(u.domain))) continue;
  if (!spec.allowBibliographicCitationsToExcludedSources && u.provenance.some((p) => !isSourceAllowed(p.sourceId))) continue;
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
  const webRoute = route.replace(/(?:^|\/)index$/, '');
  const webUrl = webRoute ? `/${webRoute}/` : '/';

  const corpusLayer = u.kind === 'corpus_section' ? 'corpus' : u.kind === 'knowledge_topic' ? 'knowledge' : 'project';
  const scope = corpusLayer === 'corpus' ? u.sourceId! : corpusLayer === 'knowledge' ? (u.domain ?? 'general') : 'obd1-diagnostics';
  const chunks = chunkUnit({ file, corpusLayer, route, webUrl, scope, unitSlug: slugify(path.basename(file, '.md')), frontmatter: u, body }, pagesBySourceAndNum, figures, tables);
  for (const chk of chunks) {
    await write(path.join(pub, chk.markdownUrl.slice(1)), formatChunkMarkdownForExport(chk, u));
    const { bodyMarkdown: _bodyMarkdown, ...metadata } = chk;
    chunkIndex.push(ChunkIndexItemSchema.parse(metadata));
  }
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

  const unitPages = u.kind === 'corpus_section' ? pageRecords.filter((page) => u.provenance.some((p) => p.sourceId === page.sourceId && page.physicalPage >= p.physicalPages.start && page.physicalPage <= p.physicalPages.end)) : [];
  const pageLines = unitPages.map((p) => `- Página PDF ${p.physicalPage}, impresa ${p.printedPage} (${p.printedPageConfidence}); OCR: ${p.ocrMeanConfidence ?? 'unknown'}; revisión: ${p.reviewStatus}; avisos: ${[...p.anomalies, ...p.warnings].join(', ') || 'ninguno'}${p.pageImageWebPath ? ` — [vista](${assetUrl(p.pageImageWebPath)})` : ''}${p.pageImageMasterPath ? ` — [maestro](${assetUrl(p.pageImageMasterPath)})` : ''}`).join('\n');
  const contextBlock = [
    '## Procedencia y aplicabilidad',
    '',
    provenanceSummary,
    '',
    `- **Aplicabilidad**: ${u.applicability.make} ${u.applicability.model} (${u.applicability.generation}), años: ${u.applicability.years === 'unknown' ? 'unknown' : `${u.applicability.years.from}–${u.applicability.years.to}`}, motores: ${u.applicability.engines.join(', ')}, mercados: ${u.applicability.markets.join(', ')}`,
    `- **Extracción**: \`${u.extractionMethod}\` | **Revisión**: \`${u.reviewStatus}\` | **Publicación**: \`${u.publicationStatus}\``,
    pageLines ? `\n### Evidencia de páginas\n\n${pageLines}` : '',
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
    (unitPages.length ? componentImport('PageEvidenceStrip') : '') +
    (figs.length ? componentImport('FigureCard') : '') +
    (tabs.length ? componentImport('TableEvidence') : '');

  const safeBody = escapeMdxBody(body);
  const render = [
    `<ProvenanceBanner unit={${JSON.stringify(u)}} markdownUrl=${JSON.stringify(mdUrl)} chunks={${JSON.stringify(chunks.map(({ bodyMarkdown: _bodyMarkdown, ...c }) => c))}} />`,
    '',
    unitPages.length
      ? `<PageEvidenceStrip pages={${JSON.stringify(
          unitPages.map((p) => ({
            physicalPage: p.physicalPage,
            printedPage: p.printedPage,
            printedPageConfidence: p.printedPageConfidence,
            reviewStatus: p.reviewStatus,
            extractionStatus: p.extractionStatus,
            verificationStatus: p.verificationStatus,
            ocrMeanConfidence: p.ocrMeanConfidence,
            anomalies: p.anomalies,
            warnings: p.warnings,
            webUrl: p.pageImageWebPath ? assetUrl(p.pageImageWebPath) : undefined,
            masterUrl: p.pageImageMasterPath ? assetUrl(p.pageImageMasterPath) : undefined,
          })),
        )}} chunks={${JSON.stringify(chunks.map(({ bodyMarkdown: _bodyMarkdown, ...c }) => c))}} />`
      : '',
    safeBody,
    ...chunks.map((c) => `<section id="chunk-${String(c.chunkIndex).padStart(3, '0')}"><a href="${c.markdownUrl}">Chunk ${c.chunkIndex}: ${escapeHtml(c.sectionTitle)}</a></section>`),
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

for (const s of (spec.includeCorpusManuals ? registry.sources.filter((s) => isSourceAllowed(s.sourceId)) : [])) {
  const visible = isSourceAllowed(s.sourceId);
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

if (spec.includeCorpusManuals) await write(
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

const { records } = await loadTechnicalRecords({ repoRoot: root });
const filteredTech: TechnicalRecord[] = filterTechnicalRecordsForProfile(records, spec);
const copiedOverrides = new Set<string>();
if (spec.includeCorpusManuals) {
  for (const rec of filteredTech) {
    for (const asset of rec.evidenceAssets) {
      if (asset.relativePath.startsWith('overrides/')) {
        if (copiedOverrides.has(asset.relativePath)) continue;
        copiedOverrides.add(asset.relativePath);
        const srcAbs = path.join(root, asset.relativePath);
        const dstAbs = path.join(pub, asset.relativePath);
        await fs.mkdir(path.dirname(dstAbs), { recursive: true });
        await fs.copyFile(srcAbs, dstAbs);
      } else if (asset.relativePath.startsWith('corpus/')) {
        await copyAsset(asset.relativePath);
      }
    }
  }
}
const manifest = buildTechnicalIndexManifest(filteredTech, profile);
await write(path.join(pub, 'index/chunks.jsonl'), chunkIndex.map((c) => JSON.stringify(c)).join('\n') + (chunkIndex.length ? '\n' : ''));
await write(path.join(pub, 'index/technical/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
for (const domain of TECHNICAL_DOMAINS) {
  const items = filteredTech.filter((r) => r.domain === domain);
  await write(path.join(pub, `index/technical/${domain}.jsonl`), items.map((r) => JSON.stringify(r)).join('\n') + (items.length ? '\n' : ''));
  await write(path.join(docs, `technical-index/${domain}.mdx`), yamlTitle(TECHNICAL_DOMAIN_LABELS[domain].title) + componentImport('TechnicalIndexList') + `\n<TechnicalIndexList records={${JSON.stringify(items)}} mediaBase={${JSON.stringify(mediaBase)}} />\n\n[Descargar JSONL](/index/technical/${domain}.jsonl)\n`);
}
await write(path.join(docs, 'technical-index/index.mdx'), yamlTitle('Índice Técnico') + `Registros: **${manifest.totalRecords}**. Discrepancias preservadas: **${manifest.discrepancyCount}**.\n\n` + ['multi_agent_cross_checked', 'agent_reviewed', 'disputed', 'unresolved_illegible'].map((status) => `- ${status}: ${manifest.countsByVerificationStatus[status] ?? 0}`).join('\n') + '\n\n' + manifest.domains.map((d) => `- [${d.title}](/technical-index/${d.domain}/) — ${d.recordCount} registros · [JSONL](${d.jsonlUrl})`).join('\n') + '\n');

await write(
  path.join(docs, 'index.mdx'),
  yamlTitle('Ford Probe Knowledge Base') +
    `Base de conocimiento técnico del **Ford Probe** (y plataformas Mazda MX-6 / 626 compatibles) con trazabilidad documental estricta.\n\n` +
    `Perfil de compilación activo: \`${profile}\`.\n\n` +
    `## Navegación principal\n\n` +
    (spec.includeCorpusManuals ? `- [Catálogo de fuentes y manuales](/manuals/) (${registry.sources.length} fuentes registradas)\n` : '') +
    `- [Base de conocimiento temática](/knowledge/) (${sections.filter((s) => s.kind === 'knowledge_topic').length} artículos públicos)\n` +
    `- [Proyecto de diagnóstico OBD-I](/projects/obd1-diagnostics/)\n\n` +
    `## Acceso para LLMs e integraciones\n\n` +
    `- [Índice Técnico](/technical-index/)\n` +
    `- [Chunks](/index/chunks.jsonl) · [Manifiesto técnico](/index/technical/manifest.json)\n` +
    TECHNICAL_DOMAINS.map((d) => `- [${TECHNICAL_DOMAIN_LABELS[d].title} JSONL](/index/technical/${d}.jsonl)\n`).join('') +
    `- [llms.txt](/llms.txt)\n` +
    `- [Catálogo de documentos (JSON)](/index/documents.json)\n` +
    `- [Índice de secciones (JSONL)](/index/sections.jsonl)\n` +
    `- [Índice de páginas físicas (JSONL)](/index/pages.jsonl)\n` +
    `- [Índice de figuras (JSONL)](/index/figures.jsonl)\n` +
    `- [Índice de tablas (JSONL)](/index/tables.jsonl)\n`,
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
    '- [Índice Técnico](/technical-index/)',
    '- [Chunks](/index/chunks.jsonl)',
    '- [Manifiesto técnico](/index/technical/manifest.json)',
    ...TECHNICAL_DOMAINS.map((d) => `- [${TECHNICAL_DOMAIN_LABELS[d].title}](/index/technical/${d}.jsonl)`),
    '- [Catálogo de documentos (JSON)](/index/documents.json)',
    '- [Secciones documentales (JSONL)](/index/sections.jsonl)',
    '- [Páginas físicas con trazabilidad y enlaces visuales (JSONL)](/index/pages.jsonl)',
    '- [Figuras y esquemas (JSONL)](/index/figures.jsonl)',
    '- [Tablas técnicas (JSONL)](/index/tables.jsonl)',
    '',
    '## Documentos Markdown autónomos',
    '',
    mediaBase ? `Base multimedia: ${mediaBase}` : '',
    ...Object.entries(sections.reduce<Record<string, SectionIndexItem[]>>((groups, s) => { const key = s.kind === 'corpus_section' ? `Manuales / ${s.sourceId} / ${s.hierarchy[0] ?? 'sections'}` : s.kind === 'knowledge_topic' ? `Conocimiento / ${s.domain ?? 'otros'}` : 'Proyectos'; (groups[key] ??= []).push(s); return groups; }, {})).flatMap(([group, items]) => [`### ${group}`, '', ...(items ?? []).map((s) => `- [${s.title}](${s.markdownUrl}) — \`${s.reviewStatus}\``), '']),
    '',
  ].join('\n'),
);

const tableIndex = [...tables.values()].map((t) => TableIndexItemSchema.parse({ ...t, rowCount: t.rows.length, columnCount: t.columns.length, visualFigureUrl: assetUrl(figures.get(t.visualReferenceFigureId)!.webAsset.path), markdownSectionUrl: sections.find((s) => s.id === t.sectionId)?.markdownUrl }));
const pageIndex = pageRecords.map((p) => PageIndexItemSchema.parse({ ...p, anomalies: [...p.anomalies, ...p.warnings], pageWebUrl: p.pageImageWebPath ? assetUrl(p.pageImageWebPath) : undefined, pageMasterUrl: p.pageImageMasterPath ? assetUrl(p.pageImageMasterPath) : undefined, markdownSectionUrl: sections.find((s) => s.id === p.sectionId)?.markdownUrl }));
for (const [name, items] of [['tables', tableIndex], ['pages', pageIndex]] as const) await write(path.join(pub, `index/${name}.jsonl`), items.map((x) => JSON.stringify(x)).join('\n') + (items.length ? '\n' : ''));
if (!spec.includeCorpusManuals) for (const dir of [path.join(pub, 'media/corpus'), path.join(pub, 'md/manuals'), path.join(pub, 'md/chunks/manuals'), path.join(pub, 'overrides'), path.join(docs, 'manuals')]) { try { await fs.access(dir); throw new Error(`Private path emitted: ${dir}`); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; } }

if (!spec.includeCorpusManuals) {
  if (chunkIndex.some((c) => c.publicationStatus !== 'public' || c.corpusLayer === 'corpus')) throw new Error('Private chunk emitted');
  if (filteredTech.some((r) => r.publicationStatus !== 'public' || r.evidenceAssets.some((a) => a.publicationStatus !== 'public' || a.relativePath.startsWith('corpus/') || a.relativePath.startsWith('overrides/')))) throw new Error('Private technical evidence emitted');
}
