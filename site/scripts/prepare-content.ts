import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import YAML from 'yaml';
import { chunkUnit, formatChunkMarkdownForExport } from '../../packages/pipeline/src/chunking/index.js';
import {
  TECHNICAL_DOMAINS,
  TECHNICAL_DOMAIN_LABELS,
  loadTechnicalRecords,
  filterTechnicalRecordsForProfile,
  enrichTechnicalRecordsForExport,
  buildTechnicalIndexManifest,
} from '../../packages/pipeline/src/technical-index/index.js';
import {
  ChunkIndexItemSchema,
  CorpusManifestSchema,
  InventoryManifestSchema,
  slugify,
  SourceRegistrySchema,
  ExportProfilesConfigSchema,
  PageRecordSchema,
  PageIndexItemSchema,
  TableIndexItemSchema,
  FigureRecordSchema,
  TableRecordSchema,
  DocumentIndexItemSchema,
  SectionIndexItemSchema,
  FigureIndexItemSchema,
  parseMarkdownUnit,
  serializeMarkdownUnit,
  normalizeMediaRelativePath,
  formatVersionedMediaPath,
  resolvePublicMediaUrl,
} from '@probe/core';
import type {
  ChunkIndexItem,
  CorpusManifest,
  InventoryManifest,
  TechnicalRecord,
  FigureRecord,
  TableRecord,
  DocumentIndexItem,
  SectionIndexItem,
  FigureIndexItem,
  MediaVersioningMode,
  PageRecord,
  SectionUnitFrontmatter,
} from '@probe/core';
import {
  buildCloudflareHeadersFile,
  buildRobotsTxt,
  resolveEffectiveIndexingPolicy,
} from './deploy-headers.js';
import { DIAGNOSTIC_SHORTCUTS, PRIORITY_SEARCH_QUERIES, SITE_BRAND, VEHICLE_SYSTEMS } from '../src/config/site-config.js';
import { classifyWorkshopGroup, formatApplicabilityLine, padPage } from '../src/lib/formatters.js';

const root = path.resolve('..');
const docs = path.resolve('src/content/docs');
const pub = path.resolve('public');
const astroMetaDir = path.resolve('.astro');
const config = ExportProfilesConfigSchema.parse(
  YAML.parse(await fs.readFile(path.join(root, 'sources/export-profiles.yaml'), 'utf8')),
);
const profile = process.env.PROBE_PROFILE ?? 'public';
const spec = config.profiles[profile];
if (!spec) throw new Error(`Invalid PROBE_PROFILE: ${profile}`);
const mediaBase = (process.env.PUBLIC_MEDIA_BASE_URL ?? spec.mediaBaseUrl).replace(/\/+$/, '');
const siteUrl = (process.env.SITE_URL ?? 'https://probe-archive.example').replace(/\/+$/, '');
const rawVersioning = (process.env.PROBE_MEDIA_VERSIONING ?? spec.mediaVersioning ?? 'none') as string;
const mediaVersioning: MediaVersioningMode =
  rawVersioning === 'content-hash' ? 'content-hash' : 'none';
const indexingPolicy = resolveEffectiveIndexingPolicy(siteUrl, process.env.PROBE_INDEXING_POLICY);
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

async function readOptionalJson<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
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

function rewriteMediaUrlsInMarkdown(markdown: string): string {
  return markdown.replace(/\]\(\/media\/([^)\s]+)\)/g, (full, rawRel: string) => {
    try {
      const clean = normalizeMediaRelativePath(rawRel);
      if (
        !mediaRegistry.has(clean) &&
        !existsSync(path.join(root, clean))
      ) {
        return full;
      }
      return `](${assetUrl(clean)})`;
    } catch {
      return full;
    }
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('{', '&#123;')
    .replaceAll('}', '&#125;');
}

function injectPageAnchors(mdxBody: string, unitPages: PageRecord[]): string {
  const byPage = new Map(unitPages.map((p) => [p.physicalPage, p]));
  const lines = mdxBody.split('\n');
  const out: string[] = [];
  let inFence = false;

  for (const line of lines) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (!inFence) {
      const m = line.match(/^###\s+Página física PDF\s+(\d+)\b/);
      if (m) {
        const pNum = Number.parseInt(m[1]!, 10);
        const rec = byPage.get(pNum);
        const printed = rec?.printedPage ?? 'unknown';
        const pad = padPage(pNum);
        out.push(
          `<div id="page-p${pad}" class="doc-page-anchor not-content" data-physical-page="${pNum}" data-printed-page=${JSON.stringify(printed)}><a class="doc-page-pill" href="#page-p${pad}">PDF ${pNum} · Impresa: ${escapeHtml(printed)}</a></div>`,
        );
        out.push('');
      }
    }
    out.push(line);
  }

  return out.join('\n');
}

function mdxFrontmatter(fields: {
  title: string;
  description?: string;
  tableOfContents?: boolean;
  pagefind?: boolean;
}): string {
  const lines = [`title: ${JSON.stringify(fields.title)}`];
  if (fields.description) lines.push(`description: ${JSON.stringify(fields.description)}`);
  if (fields.tableOfContents === false) lines.push('tableOfContents: false');
  if (fields.pagefind === false) lines.push('pagefind: false');
  return `---\n${lines.join('\n')}\n---\n\n`;
}

function componentImport(name: string): string {
  return `import ${name} from '/src/components/${name}.astro';\n`;
}

function inferSystemSlug(u: SectionUnitFrontmatter): string {
  if (u.domain && VEHICLE_SYSTEMS.some((s) => s.slug === u.domain)) {
    return u.domain;
  }
  const text = `${u.id} ${u.title} ${u.hierarchy.join(' ')}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // 1. Explicit manual chapters, sections, and workshop groups take precedence
  if (/\b(?:sec-00|grupo\s+00|ch00|ch01|ch13)\b|(?:^|:|\s)(?:00-|19-glosario|20-indice)/.test(text)) {
    return 'general';
  }
  if (/\b(?:04-gestion|05-diagnost|ch06)\b/.test(text)) return 'diagnostics';
  if (/\b(?:sec-03-03[ab]?|03-03[ab]?|ch03)\b/.test(text)) return 'cooling';
  if (/\b(?:03-encendido|03-07|sec-03-07|ch05|ch14)\b/.test(text)) return 'ignition';
  if (/\b(?:grupo\s+1[34578]|sec-1[34578]|ch12b?)\b/.test(text)) return 'electrical';
  if (/\b(?:grupo\s+06|sec-06|ch09|01-chasis)\b/.test(text)) return 'brakes';
  if (/\b(?:grupo\s+0[578]|sec-0[578]|ch7[ab]?|ch08)\b/.test(text)) return 'transmission';
  if (/\b(?:grupo\s+04|sec-04|ch10)\b/.test(text)) return 'suspension';
  if (/\b(?:grupo\s+11|sec-11)\b/.test(text)) return 'steering';
  if (/\b(?:grupo\s+12|sec-12)\b/.test(text)) return 'hvac';
  if (/\b(?:grupo\s+09|grupo\s+10|sec-09|sec-10|ch04)\b/.test(text)) return 'fuel';
  if (/\b(?:grupo\s+03|sec-03|ch2[abc]?|02-motor)\b/.test(text)) return 'engine';
  if (/\b(?:grupo\s+0[12]|sec-0[12]|ch11|06-carroceria)\b/.test(text)) return 'body';

  // 2. Fallback to word-boundary automotive domain keywords
  if (/\b(?:coolant|refrigeracion|ventilador|ectf?|radiador)\b/.test(text)) return 'cooling';
  if (/\b(?:obd|dlc|star|diagnostico|pcm|ecm)\b/.test(text)) return 'diagnostics';
  if (/\b(?:distribuidor|encendido|ignition|bujia|spark)\b/.test(text)) return 'ignition';
  if (/\b(?:electric\w*|wiring|fusible\w*|rele\w*|alumbrado|bateria|alternador)\b/.test(text)) return 'electrical';
  if (/\b(?:freno\w*|brake\w*|abs)\b/.test(text)) return 'brakes';
  if (/\b(?:transmision|embrague|clutch|cambio|transaxle|palier\w*)\b/.test(text)) return 'transmission';
  if (/\b(?:suspension|rueda\w*|eje\w*)\b/.test(text)) return 'suspension';
  if (/\b(?:direccion|servodireccion|steering)\b/.test(text)) return 'steering';
  if (/\b(?:climatiz\w*|calefaccion|hvac)\b/.test(text)) return 'hvac';
  if (/\b(?:combustible|escape|fuel|egr|emision\w*)\b/.test(text)) return 'fuel';
  if (/\b(?:motor|culata|distribucion|piston\w*|kl-de|fs-de)\b/.test(text)) return 'engine';
  if (/\b(?:carroceria|bastidor|vin|puerta\w*|body)\b/.test(text)) return 'body';
  return u.domain ?? 'general';
}

function buildPagefindMetaAndFilters(
  u: SectionUnitFrontmatter,
  systemSlug: string,
  markdownUrl: string,
): string {
  const years = u.applicability.years;
  const filterTags: Array<[string, string]> = [];
  const primarySource = u.kind === 'corpus_section' && u.sourceId ? u.sourceId : 'curated';
  filterTags.push(['fuente', primarySource]);
  filterTags.push(['sistema', systemSlug]);
  filterTags.push(['idioma', u.language]);
  filterTags.push([
    'tipo',
    u.kind === 'corpus_section'
      ? 'Sección de manual'
      : u.kind === 'project_doc'
        ? 'Proyecto'
        : 'Conocimiento',
  ]);

  if (u.applicability.generation !== 'unknown') {
    filterTags.push(['anio', u.applicability.generation]);
  }
  if (years === 'unknown') {
    filterTags.push(['anio', 'unknown']);
  } else {
    if (years.to >= 1998) filterTags.push(['anio', '1998-2001']);
    for (let y = Math.max(1993, years.from); y <= Math.min(1997, years.to); y++) {
      filterTags.push(['anio', String(y)]);
    }
  }

  for (const eng of u.applicability.engines) {
    filterTags.push(['motor', eng]);
  }
  if (u.figureIds.length > 0) filterTags.push(['tipo', 'Figura']);
  if (u.tableIds.length > 0) filterTags.push(['tipo', 'Tabla']);

  const yearsStr = years === 'unknown' ? 'unknown' : `${years.from}-${years.to}`;
  const isUnknownApp =
    years === 'unknown' ||
    u.applicability.engines.includes('unknown') ||
    u.applicability.generation === 'unknown' ||
    u.applicability.markets.includes('unknown');

  const physStr = u.physicalPages
    ? `PDF ${u.physicalPages.start}-${u.physicalPages.end}`
    : '';

  const spans = filterTags
    .map(
      ([k, v]) =>
        `<span data-pagefind-filter=${JSON.stringify(`${k}:${v}`)}></span>`,
    )
    .join('');

  return `<div class="probe-pf-tags" style="display:none" aria-hidden="true" data-pagefind-meta=${JSON.stringify(
    `fuente:${primarySource}, tipo:${filterTags[3]![1]}, idioma:${u.language}, sistema:${systemSlug}, pages:${physStr}, markdownUrl:${markdownUrl}, verificationStatus:${u.verificationStatus ?? u.reviewStatus}, anio:${yearsStr}, motor:${u.applicability.engines[0] ?? 'unknown'}, unknown:${isUnknownApp ? 'true' : 'false'}`,
  )}>${spans}</div>`;
}

const isSourceAllowed = (id: string): boolean => {
  const s = sources.get(id);
  return (
    Boolean(s) &&
    allowed(s!.publicationStatus) &&
    (!spec.includeSourceIds || spec.includeSourceIds.includes(id)) &&
    !spec.excludeSourceIds.includes(id)
  );
};

// Clean generated content before regenerating for the active profile
for (const p of ['manuals', 'knowledge', 'projects', 'technical-index', 'llms', 'about']) {
  await fs.rm(path.join(docs, p), { recursive: true, force: true });
}
for (const f of ['index.mdx', 'search.mdx', 'diagnostics-hub.mdx', '404.mdx', '.manuals-sidebar.json']) {
  await fs.rm(path.join(docs, f), { force: true });
}
for (const p of ['md', 'index', 'media', 'overrides', 'llms.txt', '_headers', 'robots.txt']) {
  await fs.rm(path.join(pub, p), { recursive: true, force: true });
}

const corpusFiles = spec.includeCorpusManuals
  ? (
      await Promise.all(
        registry.sources
          .filter((s) => isSourceAllowed(s.sourceId))
          .map((s) => walk(path.join(root, 'corpus', s.sourceId))),
      )
    ).flat()
  : [];

const pages = corpusFiles
  .filter((f) => /\/pages\/p[^/]+\.json$/.test(f))
  .map(async (f) => PageRecordSchema.parse(JSON.parse(await fs.readFile(f, 'utf8'))));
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

interface RegisteredMediaEntry {
  sourceRelPath: string;
  sha256: string;
  sizeBytes: number;
  sourceId: string;
  kind: 'page_master' | 'page_web' | 'figure_master' | 'figure_web' | 'other';
  contentType: string;
}

interface EmittedMediaManifestEntry extends RegisteredMediaEntry {
  mediaKey: string;
}

const mediaRegistry = new Map<string, RegisteredMediaEntry>();
const emittedMedia = new Map<string, EmittedMediaManifestEntry>();

function inferContentType(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

async function registerMediaAsset(
  assetPath: string,
  meta: {
    sourceId: string;
    kind: RegisteredMediaEntry['kind'];
    sha256?: string;
    sizeBytes?: number;
  },
): Promise<RegisteredMediaEntry | null> {
  const clean = normalizeMediaRelativePath(assetPath);
  const existing = mediaRegistry.get(clean);
  if (existing) return existing;

  const abs = path.join(root, clean);
  if (!existsSync(abs)) return null;

  let sha = meta.sha256;
  let sizeBytes = meta.sizeBytes;
  if (!sha || sizeBytes === undefined) {
    const buf = await fs.readFile(abs);
    sha = sha ?? createHash('sha256').update(buf).digest('hex');
    sizeBytes = sizeBytes ?? buf.length;
  }

  const entry: RegisteredMediaEntry = {
    sourceRelPath: clean,
    sha256: sha,
    sizeBytes,
    sourceId: meta.sourceId,
    kind: meta.kind,
    contentType: inferContentType(clean),
  };
  mediaRegistry.set(clean, entry);
  return entry;
}

for (const f of figures.values()) {
  await registerMediaAsset(f.masterAsset.path, {
    sourceId: f.sourceId,
    kind: 'figure_master',
    sha256: f.masterAsset.sha256,
    sizeBytes: f.masterAsset.sizeBytes,
  });
  await registerMediaAsset(f.webAsset.path, {
    sourceId: f.sourceId,
    kind: 'figure_web',
    sha256: f.webAsset.sha256,
    sizeBytes: f.webAsset.sizeBytes,
  });
}

for (const page of pageRecords) {
  if (page.pageImageMasterPath) {
    await registerMediaAsset(page.pageImageMasterPath, {
      sourceId: page.sourceId,
      kind: 'page_master',
      sha256: page.pageImageMasterSha256,
    });
  }
  if (page.pageImageWebPath) {
    await registerMediaAsset(page.pageImageWebPath, {
      sourceId: page.sourceId,
      kind: 'page_web',
      sha256: page.pageImageWebSha256,
    });
  }
}

function versionedRelMediaPath(assetPath: string): string {
  const clean = normalizeMediaRelativePath(assetPath);
  const entry = mediaRegistry.get(clean);
  const relWithSlash = formatVersionedMediaPath(clean, entry?.sha256, mediaVersioning);
  if (entry) {
    emittedMedia.set(clean, {
      ...entry,
      mediaKey: relWithSlash.slice(1),
    });
  }
  return relWithSlash;
}

function assetUrl(assetPath: string): string {
  return resolvePublicMediaUrl(versionedRelMediaPath(assetPath), mediaBase);
}

async function copyAsset(asset: string): Promise<void> {
  const clean = normalizeMediaRelativePath(asset);
  if (!mediaRegistry.has(clean)) {
    const srcId = clean.split('/')[1] ?? 'unknown';
    await registerMediaAsset(clean, { sourceId: srcId, kind: 'other' });
  }
  const relUrl = versionedRelMediaPath(clean);
  if (mediaBase) return;
  const target = path.join(pub, relUrl.slice(1));
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    await fs.link(path.join(root, clean), target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') return;
    if (code === 'ENOENT') throw error;
    await fs.copyFile(path.join(root, clean), target);
  }
}

for (const f of figures.values()) for (const asset of [f.masterAsset, f.webAsset]) await copyAsset(asset.path);
for (const page of pageRecords) for (const asset of [page.pageImageWebPath, page.pageImageMasterPath]) if (asset) await copyAsset(asset);

const documents: DocumentIndexItem[] = [];
const sections: SectionIndexItem[] = [];
const figureIndex: FigureIndexItem[] = [];
const links: string[] = [];
const writtenMdxRoutes = new Set<string>();
const pageRoutesFull: Record<string, { webUrl: string; printedPage: string; sectionTitle: string }> = {};

const unitFiles = [
  ...corpusFiles.filter((f) => /\/sections\/[^/]+\.md$/.test(f)),
  ...(spec.includeKnowledge ? await walk(path.join(root, 'knowledge')) : []).filter((f) => f.endsWith('.md')),
  ...(spec.includeProjects ? await walk(path.join(root, 'projects')) : []).filter((f) => f.endsWith('.md')),
];

interface ParsedUnitTask {
  file: string;
  u: SectionUnitFrontmatter;
  body: string;
  route: string;
  mdUrl: string;
  webUrl: string;
  systemSlug: string;
  chunks: ReturnType<typeof chunkUnit>;
  figs: FigureRecord[];
  tabs: TableRecord[];
  unitPages: PageRecord[];
}

const parsedUnitTasks: ParsedUnitTask[] = [];

for (const file of unitFiles) {
  const raw = await fs.readFile(file, 'utf8');
  const { frontmatter: u, body } = parseMarkdownUnit(raw);

  if (
    !allowed(u.publicationStatus) ||
    u.tags.some((t) => spec.excludeTags.includes(t)) ||
    (u.domain && spec.excludeDomains.includes(u.domain))
  ) {
    continue;
  }
  if (!spec.allowBibliographicCitationsToExcludedSources && u.provenance.some((p) => !isSourceAllowed(p.sourceId))) {
    continue;
  }
  if (u.kind === 'corpus_section') {
    if (!u.sourceId || !isSourceAllowed(u.sourceId)) continue;
    if (u.provenance.some((p) => !isSourceAllowed(p.sourceId))) continue;
  } else {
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
  const chunks = chunkUnit(
    { file, corpusLayer, route, webUrl, scope, unitSlug: slugify(path.basename(file, '.md')), frontmatter: u, body },
    pagesBySourceAndNum,
    figures,
    tables,
  );
  for (const chk of chunks) {
    const chunkMd = rewriteMediaUrlsInMarkdown(formatChunkMarkdownForExport(chk, u));
    await write(path.join(pub, chk.markdownUrl.slice(1)), chunkMd);
    const { bodyMarkdown: _bodyMarkdown, ...metadata } = chk;
    chunkIndex.push(
      ChunkIndexItemSchema.parse({
        ...metadata,
        excerpt: rewriteMediaUrlsInMarkdown(metadata.excerpt),
      }),
    );
  }

  const figs = u.figureIds.map((id) => figures.get(id)).filter((x): x is FigureRecord => Boolean(x));
  const tabs = u.tableIds.map((id) => tables.get(id)).filter((x): x is TableRecord => Boolean(x));

  const unitPages =
    u.kind === 'corpus_section'
      ? pageRecords
          .filter((page) =>
            u.provenance.some(
              (p) =>
                p.sourceId === page.sourceId &&
                page.physicalPage >= p.physicalPages.start &&
                page.physicalPage <= p.physicalPages.end,
            ),
          )
          .sort((a, b) => a.physicalPage - b.physicalPage)
      : [];

  for (const p of unitPages) {
    const info = {
      webUrl: `${webUrl}#page-p${padPage(p.physicalPage)}`,
      printedPage: p.printedPage,
      sectionTitle: u.title,
    };
    pageRoutesFull[p.pageId] = info;
    pageRoutesFull[`${p.sourceId}:${p.physicalPage}`] = info;
  }

  parsedUnitTasks.push({
    file,
    u,
    body,
    route,
    mdUrl,
    webUrl,
    systemSlug: inferSystemSlug(u),
    chunks,
    figs,
    tabs,
    unitPages,
  });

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

// Compute ordered prev/next section pointers per manual source
const corpusSectionsBySource = new Map<string, ParsedUnitTask[]>();
for (const task of parsedUnitTasks) {
  if (task.u.kind === 'corpus_section' && task.u.sourceId) {
    const arr = corpusSectionsBySource.get(task.u.sourceId) ?? [];
    arr.push(task);
    corpusSectionsBySource.set(task.u.sourceId, arr);
  }
}
for (const list of corpusSectionsBySource.values()) {
  list.sort((a, b) => (a.u.physicalPages?.start ?? 99999) - (b.u.physicalPages?.start ?? 99999));
}

for (const task of parsedUnitTasks) {
  const { u, body, route, mdUrl, systemSlug, chunks, figs, tabs, unitPages } = task;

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

  const pageLines = unitPages
    .map(
      (p) =>
        `- Página PDF ${p.physicalPage}, impresa ${p.printedPage} (${p.printedPageConfidence}); OCR: ${p.ocrMeanConfidence ?? 'unknown'}; revisión: ${p.reviewStatus}; avisos: ${[...p.anomalies, ...p.warnings].join(', ') || 'ninguno'}${p.pageImageWebPath ? ` — [vista](${assetUrl(p.pageImageWebPath)})` : ''}${p.pageImageMasterPath ? ` — [maestro](${assetUrl(p.pageImageMasterPath)})` : ''}`,
    )
    .join('\n');

  const contextBlock = [
    '## Procedencia y aplicabilidad',
    '',
    provenanceSummary,
    '',
    `- **Aplicabilidad**: ${formatApplicabilityLine(u.applicability)}`,
    `- **Extracción**: \`${u.extractionStatus ?? u.extractionMethod}\` | **Verificación**: \`${u.verificationStatus ?? u.reviewStatus}\` | **Publicación**: \`${u.publicationStatus}\``,
    pageLines ? `\n### Evidencia de páginas\n\n${pageLines}` : '',
    figureContextLines ? `\n### Figuras vinculadas\n\n${figureContextLines}` : '',
    tableContextLines ? `\n### Tablas vinculadas\n\n${tableContextLines}` : '',
    '',
  ]
    .filter(Boolean)
    .join('\n');

  await write(
    path.join(pub, mdUrl.slice(1)),
    rewriteMediaUrlsInMarkdown(serializeMarkdownUnit(u, `${contextBlock}\n${body}`)),
  );

  const safeBodyEscaped = rewriteMediaUrlsInMarkdown(escapeMdxBody(body));
  const pfMetaBlock = buildPagefindMetaAndFilters(u, systemSlug, mdUrl);
  const compactChunks = chunks.map(({ bodyMarkdown: _bodyMarkdown, ...c }) => c);

  if (u.kind === 'corpus_section') {
    const safeEnrichedBody = injectPageAnchors(safeBodyEscaped, unitPages);
    const orderedSiblings = corpusSectionsBySource.get(u.sourceId!) ?? [];
    const curIdx = orderedSiblings.findIndex((t) => t.u.id === u.id);
    const prevTask = curIdx > 0 ? orderedSiblings[curIdx - 1]! : null;
    const nextTask = curIdx >= 0 && curIdx < orderedSiblings.length - 1 ? orderedSiblings[curIdx + 1]! : null;
    const sourceRec = sources.get(u.sourceId!);

    const workspacePages = unitPages.map((p) => ({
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
      widthPx: p.pageWidthPx,
      heightPx: p.pageHeightPx,
    }));

    const imports =
      componentImport('DocumentWorkspace') +
      (figs.length ? componentImport('FigureCard') : '') +
      (tabs.length ? componentImport('TableEvidence') : '');

    const render = [
      pfMetaBlock,
      `<DocumentWorkspace unit={${JSON.stringify(u)}} markdownUrl=${JSON.stringify(mdUrl)} pages={${JSON.stringify(workspacePages)}} chunks={${JSON.stringify(compactChunks)}} sourceMeta={${JSON.stringify(sourceRec ? { sourceId: sourceRec.sourceId, title: sourceRec.title, edition: sourceRec.edition, publisher: sourceRec.publisher } : undefined)}} prevSection={${JSON.stringify(prevTask ? { title: prevTask.u.title, webUrl: prevTask.webUrl } : null)}} nextSection={${JSON.stringify(nextTask ? { title: nextTask.u.title, webUrl: nextTask.webUrl } : null)}}>`,
      '',
      safeEnrichedBody,
      '',
      ...chunks.map(
        (c) =>
          `<section id="chunk-${String(c.chunkIndex).padStart(3, '0')}" class="probe-chunk-anchor"><a href="${c.markdownUrl}">Fragmento ${c.chunkIndex}: ${escapeHtml(c.sectionTitle)}</a></section>`,
      ),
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
            .map((t) => {
              const refFig = figures.get(t.visualReferenceFigureId)!;
              return `<TableEvidence table={${JSON.stringify(t)}} figureUrl=${JSON.stringify(assetUrl(refFig.webAsset.path))} masterUrl=${JSON.stringify(assetUrl(refFig.masterAsset.path))} />`;
            })
            .join('\n\n')
        : '',
      '</DocumentWorkspace>',
      '',
    ]
      .filter((chunk) => chunk !== '')
      .join('\n');

    await write(
      path.join(docs, `${route}.mdx`),
      mdxFrontmatter({
        title: u.title,
        description: `${sourceRec?.title ?? u.sourceId} — ${u.title}. ${formatApplicabilityLine(u.applicability)}.`,
        tableOfContents: false,
      }) +
        imports +
        '\n' +
        render,
    );
  } else {
    const localPageRoutes: Array<{ sourceId: string; physicalPage: number; webUrl?: string; label?: string }> = [];
    if (spec.includeCorpusManuals) {
      for (const p of u.provenance) {
        const hit = pageRoutesFull[`${p.sourceId}:${p.physicalPages.start}`];
        if (hit) {
          localPageRoutes.push({
            sourceId: p.sourceId,
            physicalPage: p.physicalPages.start,
            webUrl: hit.webUrl,
            label: `${p.sourceId} · PDF ${p.physicalPages.start} (${hit.printedPage})`,
          });
        }
      }
    }

    const imports =
      componentImport('ProvenanceBanner') +
      (figs.length ? componentImport('FigureCard') : '') +
      (tabs.length ? componentImport('TableEvidence') : '');

    const render = [
      pfMetaBlock,
      `<ProvenanceBanner unit={${JSON.stringify(u)}} markdownUrl=${JSON.stringify(mdUrl)} chunks={${JSON.stringify(compactChunks)}} pageRoutesMap={${JSON.stringify(localPageRoutes)}} />`,
      '',
      safeBodyEscaped,
      '',
      ...chunks.map(
        (c) =>
          `<section id="chunk-${String(c.chunkIndex).padStart(3, '0')}" class="probe-chunk-anchor"><a href="${c.markdownUrl}">Fragmento ${c.chunkIndex}: ${escapeHtml(c.sectionTitle)}</a></section>`,
      ),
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
            .map((t) => {
              const refFig = figures.get(t.visualReferenceFigureId)!;
              return `<TableEvidence table={${JSON.stringify(t)}} figureUrl=${JSON.stringify(assetUrl(refFig.webAsset.path))} masterUrl=${JSON.stringify(assetUrl(refFig.masterAsset.path))} />`;
            })
            .join('\n\n')
        : '',
      '',
    ]
      .filter((chunk) => chunk !== '')
      .join('\n');

    await write(
      path.join(docs, `${route}.mdx`),
      mdxFrontmatter({ title: u.title }) + imports + '\n' + render,
    );
  }

  writtenMdxRoutes.add(`${route}.mdx`);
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

// Read manifests when available
const corpusManifestRaw = await readOptionalJson<unknown>(path.join(root, 'reports/corpus-manifest.json'));
const corpusManifest: CorpusManifest | null = corpusManifestRaw
  ? CorpusManifestSchema.parse(corpusManifestRaw)
  : null;
const inventoryRaw = await readOptionalJson<unknown>(path.join(root, 'reports/inventory.json'));
const inventoryManifest: InventoryManifest | null = inventoryRaw
  ? InventoryManifestSchema.parse(inventoryRaw)
  : null;
const multiAgentRaw = await readOptionalJson<{ totalOverrideFiles?: number; totals?: { overrides?: number } }>(
  path.join(root, 'reports/multiagent-review-report.json'),
);

let reviewQueueCount = 0;
try {
  const rqText = await fs.readFile(path.join(root, 'reports/review-queue.jsonl'), 'utf8');
  reviewQueueCount = rqText.split('\n').filter(Boolean).length;
} catch {
  reviewQueueCount = 0;
}

const coversBySource: Record<
  string,
  { webUrl?: string; masterUrl?: string; widthPx?: number; heightPx?: number }
> = {};
if (spec.includeCorpusManuals) {
  for (const s of registry.sources.filter((src) => isSourceAllowed(src.sourceId))) {
    const p1 = pagesBySourceAndNum.get(`${s.sourceId}:1`);
    if (p1?.pageImageWebPath) {
      coversBySource[s.sourceId] = {
        webUrl: assetUrl(p1.pageImageWebPath),
        masterUrl: p1.pageImageMasterPath ? assetUrl(p1.pageImageMasterPath) : undefined,
        widthPx: p1.pageWidthPx ?? 1179,
        heightPx: p1.pageHeightPx ?? 1622,
      };
    }
  }
}

// Generate manual library & sidebar when includeCorpusManuals is enabled
const manualSidebarItems: unknown[] = [{ label: 'Catálogo de fuentes y manuales', link: '/manuals/' }];

for (const s of spec.includeCorpusManuals ? registry.sources.filter((src) => isSourceAllowed(src.sourceId)) : []) {
  const own = sections
    .filter((x) => x.sourceId === s.sourceId)
    .sort((a, b) => (a.physicalPages?.start ?? 99999) - (b.physicalPages?.start ?? 99999));

  const accounting = corpusManifest?.sources.find((entry) => entry.sourceId === s.sourceId) ?? null;
  const invEntry = inventoryManifest?.sources.find((entry) => entry.sourceId === s.sourceId) ?? null;
  const cover = coversBySource[s.sourceId];

  await write(
    path.join(docs, `manuals/${s.sourceId}/index.mdx`),
    mdxFrontmatter({
      title: s.title,
      description: `Ficha bibliográfica e índice completo de ${s.title} (${s.edition}, ${s.pageCount} páginas).`,
      tableOfContents: false,
    }) +
      componentImport('ManualDetailView') +
      `\n<ManualDetailView source={${JSON.stringify(s)}} sections={${JSON.stringify(
        own.map((x) => ({
          id: x.id,
          sourceId: x.sourceId,
          title: x.title,
          webUrl: x.webUrl,
          markdownUrl: x.markdownUrl,
          physicalPages: x.physicalPages,
          printedPages: x.printedPages,
          reviewStatus: x.reviewStatus,
          extractionStatus: x.extractionStatus,
          verificationStatus: x.verificationStatus,
          figureIds: x.figureIds,
          tableIds: x.tableIds,
        })),
      )}} accounting={${JSON.stringify(accounting)}} inventoryEntry={${JSON.stringify(invEntry)}} coverUrl={${JSON.stringify(cover?.webUrl)}} coverMasterUrl={${JSON.stringify(cover?.masterUrl)}} coverWidthPx={${JSON.stringify(cover?.widthPx ?? 1179)}} coverHeightPx={${JSON.stringify(cover?.heightPx ?? 1622)}} />\n`,
  );

  // Build clean grouped sidebar items per manual
  const shortTitle =
    s.sourceId === 'ford-training-es'
      ? `Capacitación 24V (${s.pageCount} pp.)`
      : s.sourceId === 'ford-workshop-es'
        ? `Manual Taller 12/93 (${s.pageCount} pp.)`
        : s.sourceId === 'haynes'
          ? `Haynes Probe/MX-6/626 (${s.pageCount} pp.)`
          : `${s.title} (${s.pageCount} pp.)`;

  if (s.sourceId === 'ford-workshop-es') {
    const groupsMap = new Map<string, { label: string; items: Array<{ label: string; link: string }> }>();
    for (const sec of own) {
      const slug = sec.webUrl.split('/').filter(Boolean).pop() ?? sec.id;
      const g = classifyWorkshopGroup(sec.title, slug);
      const entry = groupsMap.get(g.groupKey) ?? { label: g.groupLabel, items: [] };
      entry.items.push({ label: sec.title, link: sec.webUrl });
      groupsMap.set(g.groupKey, entry);
    }
    manualSidebarItems.push({
      label: shortTitle,
      collapsed: true,
      items: [
        { label: 'Ficha bibliográfica e índice', link: `/manuals/${s.sourceId}/` },
        ...[...groupsMap.values()].map((g) => ({
          label: g.label,
          collapsed: true,
          items: g.items,
        })),
      ],
    });
  } else {
    manualSidebarItems.push({
      label: shortTitle,
      collapsed: true,
      items: [
        { label: 'Ficha bibliográfica e índice', link: `/manuals/${s.sourceId}/` },
        ...own.map((sec) => ({ label: sec.title, link: sec.webUrl })),
      ],
    });
  }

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

if (spec.includeCorpusManuals) {
  await write(
    path.join(docs, '.manuals-sidebar.json'),
    JSON.stringify({ label: 'Biblioteca de manuales', collapsed: true, items: manualSidebarItems }, null, 2) + '\n',
  );

  await write(
    path.join(docs, 'manuals/index.mdx'),
    mdxFrontmatter({
      title: 'Biblioteca de manuales y fuentes',
      description: 'Catálogo completo de manuales registrados en Probe Archive con acceso a secciones, páginas físicas y esquemas.',
      tableOfContents: false,
    }) +
      componentImport('ManualCatalogView') +
      `\n<ManualCatalogView sources={${JSON.stringify(registry.sources.filter((s) => isSourceAllowed(s.sourceId)))}} sections={${JSON.stringify(
        sections
          .filter((x) => x.kind === 'corpus_section')
          .map((x) => ({
            id: x.id,
            sourceId: x.sourceId,
            title: x.title,
            webUrl: x.webUrl,
            markdownUrl: x.markdownUrl,
            physicalPages: x.physicalPages,
            printedPages: x.printedPages,
            reviewStatus: x.reviewStatus,
            extractionStatus: x.extractionStatus,
            verificationStatus: x.verificationStatus,
            figureIds: x.figureIds,
            tableIds: x.tableIds,
          })),
      )}} covers={${JSON.stringify(coversBySource)}} manifest={${JSON.stringify(corpusManifest)}} profile={${JSON.stringify(profile)}} />\n`,
  );
}

const generatedIndices: Array<[string, string, string]> = [
  ['knowledge/index', 'Conocimiento por sistemas del vehículo', '/knowledge/'],
  ['projects/index', 'Proyectos e investigaciones', '/projects/'],
  ['projects/obd1-diagnostics/index', 'Diagnóstico OBD-I (MECS / EEC-IV)', '/projects/obd1-diagnostics/'],
];

for (const [route, title, prefix] of generatedIndices) {
  if (writtenMdxRoutes.has(`${route}.mdx`)) continue;
  const matching = sections.filter((s) => s.webUrl.startsWith(prefix));
  const list = matching.length
    ? matching.map((s) => `- [${s.title}](${s.webUrl}) — \`${s.domain ?? s.kind}\``).join('\n')
    : 'Todavía no hay documentos publicados en esta sección para el perfil activo.';
  await write(path.join(docs, `${route}.mdx`), mdxFrontmatter({ title }) + list + '\n');
}

const { records } = await loadTechnicalRecords({ repoRoot: root });
const baseFilteredTech: TechnicalRecord[] = filterTechnicalRecordsForProfile(records, spec);
const copiedOverrides = new Set<string>();
if (spec.includeCorpusManuals) {
  for (const rec of baseFilteredTech) {
    for (const asset of rec.evidenceAssets) {
      if (asset.relativePath.startsWith('overrides/')) {
        if (copiedOverrides.has(asset.relativePath)) continue;
        copiedOverrides.add(asset.relativePath);
        const srcAbs = path.join(root, asset.relativePath);
        if (existsSync(srcAbs)) {
          const dstAbs = path.join(pub, asset.relativePath);
          await fs.mkdir(path.dirname(dstAbs), { recursive: true });
          await fs.copyFile(srcAbs, dstAbs);
        }
      } else if (/^(corpus|knowledge)\//.test(asset.relativePath)) {
        await copyAsset(asset.relativePath);
      }
    }
  }
}

const filteredTech: TechnicalRecord[] = enrichTechnicalRecordsForExport({
  records: baseFilteredTech,
  includeCorpusManuals: spec.includeCorpusManuals,
  resolveMediaUrl: (relPath) => {
    const clean = normalizeMediaRelativePath(relPath);
    if (!mediaRegistry.has(clean) && !existsSync(path.join(root, clean))) {
      return undefined;
    }
    return assetUrl(clean);
  },
  resolveSectionUrl: (sourceId, physicalPage, pageIds) => {
    if (pageIds) {
      for (const pid of pageIds) {
        if (pageRoutesFull[pid]) return pageRoutesFull[pid]!.webUrl;
      }
    }
    const spHit = pageRoutesFull[`${sourceId}:${physicalPage}`];
    if (spHit) return spHit.webUrl;
    const padHit = pageRoutesFull[`page:${sourceId}:p${padPage(physicalPage)}`];
    return padHit?.webUrl;
  },
});

const manifest = buildTechnicalIndexManifest(filteredTech, profile);
await write(
  path.join(pub, 'index/chunks.jsonl'),
  chunkIndex.map((c) => JSON.stringify(c)).join('\n') + (chunkIndex.length ? '\n' : ''),
);
await write(path.join(pub, 'index/technical/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

for (const domain of TECHNICAL_DOMAINS) {
  const items = filteredTech.filter((r) => r.domain === domain);
  await write(
    path.join(pub, `index/technical/${domain}.jsonl`),
    items.map((r) => JSON.stringify(r)).join('\n') + (items.length ? '\n' : ''),
  );

  // Build minimal per-domain pageRoutes map for direct source deep links in private builds
  const domainPageRoutes: Record<string, { webUrl: string; printedPage: string; sectionTitle: string }> = {};
  if (spec.includeCorpusManuals) {
    for (const r of items) {
      for (const p of r.provenance) {
        for (const pid of p.pageIds ?? []) {
          if (pageRoutesFull[pid]) domainPageRoutes[pid] = pageRoutesFull[pid]!;
        }
        const spKey = `${p.sourceId}:${p.physicalPages.start}`;
        if (pageRoutesFull[spKey]) domainPageRoutes[spKey] = pageRoutesFull[spKey]!;
        const padKey = `page:${p.sourceId}:p${padPage(p.physicalPages.start)}`;
        if (pageRoutesFull[padKey]) domainPageRoutes[padKey] = pageRoutesFull[padKey]!;
      }
    }
  }

  await write(
    path.join(docs, `technical-index/${domain}.mdx`),
    mdxFrontmatter({
      title: TECHNICAL_DOMAIN_LABELS[domain].title,
      description: TECHNICAL_DOMAIN_LABELS[domain].description,
      tableOfContents: false,
    }) +
      componentImport('TechnicalIndexList') +
      `\n<div data-pagefind-filter=${JSON.stringify('tipo:Registro técnico')}></div>\n` +
      `<TechnicalIndexList records={${JSON.stringify(items)}} mediaBase={${JSON.stringify(mediaBase)}} domain=${JSON.stringify(domain)} pageRoutes={${JSON.stringify(domainPageRoutes)}} />\n\n[Descargar JSONL de este dominio](/index/technical/${domain}.jsonl)\n`,
  );
}

await write(
  path.join(docs, 'technical-index/index.mdx'),
  mdxFrontmatter({
    title: 'Referencia técnica estructurada',
    description: 'Índice técnico de 10 dominios del Ford Probe con separación por variante, preservación de discrepancias y descarga JSONL.',
    tableOfContents: false,
  }) +
    componentImport('TechnicalReferenceHub') +
    `\n<TechnicalReferenceHub manifest={${JSON.stringify(manifest)}} records={${JSON.stringify(filteredTech)}} domainDescriptions={${JSON.stringify(
      Object.fromEntries(TECHNICAL_DOMAINS.map((d) => [d, TECHNICAL_DOMAIN_LABELS[d].description])),
    )}} />\n`,
);

// Build lightweight search catalog JSON for client instant matching (zero full corpus in browser memory!)
const searchCatalogItems = [
  ...filteredTech.map((r) => ({
    id: r.recordId,
    recordId: r.recordId,
    domain: r.domain,
    title: r.title,
    codeOrIdentifier: r.codeOrIdentifier,
    componentName: r.componentName,
    pinOrTerminal: r.pinOrTerminal,
    locationText: r.locationText,
    system: r.system,
    contentType: 'Registro técnico',
    language: 'es',
    webUrl: `/technical-index/${r.domain}/#${r.recordId}`,
    markdownUrl: `/index/technical/${r.domain}.jsonl`,
    summary: r.summary,
    values: r.values,
    tags: r.tags,
    verificationStatus: r.verificationStatus,
    variantScope: r.variantScope,
    applicability: r.applicability,
    provenance: r.provenance.map((p) => ({
      sourceId: p.sourceId,
      physicalPages: p.physicalPages,
      printedPages: p.printedPages,
    })),
  })),
  ...parsedUnitTasks.map(({ u, webUrl, mdUrl, systemSlug, figs, tabs }) => ({
    id: u.id,
    kind: u.kind,
    sourceId: u.sourceId ?? 'curated',
    title: u.title,
    domain: u.domain ?? systemSlug,
    hierarchy: u.hierarchy,
    language: u.language,
    webUrl,
    markdownUrl: mdUrl,
    contentType:
      u.kind === 'corpus_section'
        ? 'Sección de manual'
        : u.kind === 'project_doc'
          ? 'Proyecto'
          : 'Conocimiento',
    hasFigures: figs.length > 0,
    figureCount: figs.length,
    hasTables: tabs.length > 0,
    tableCount: tabs.length,
    physicalPages: u.physicalPages,
    printedPages: u.printedPages,
    verificationStatus: u.verificationStatus ?? u.reviewStatus,
    reviewStatus: u.reviewStatus,
    extractionStatus: u.extractionStatus ?? u.extractionMethod,
    applicability: u.applicability,
    provenance: u.provenance.map((p) => ({
      sourceId: p.sourceId,
      physicalPages: p.physicalPages,
      printedPages: p.printedPages,
    })),
    tags: u.tags,
  })),
];

await write(
  path.join(pub, 'index/search-catalog.json'),
  JSON.stringify(
    {
      schemaVersion: '1.0.0',
      generatedAt: new Date().toISOString(),
      profile,
      count: searchCatalogItems.length,
      items: searchCatalogItems,
    },
    null,
    2,
  ) + '\n',
);

await write(
  path.join(pub, 'index/page-routes.json'),
  JSON.stringify(spec.includeCorpusManuals ? pageRoutesFull : {}, null, 2) + '\n',
);

const knowledgeTopicsCount = sections.filter((s) => s.kind === 'knowledge_topic').length;
const projectsCount = sections.filter((s) => s.kind === 'project_doc').length;
const corpusSectionsCount = sections.filter((s) => s.kind === 'corpus_section').length;
const overrideFilesList = (await walk(path.join(root, 'overrides'))).filter((f) => f.endsWith('.override.json'));
const overridesCount = overrideFilesList.length || multiAgentRaw?.totalOverrideFiles || multiAgentRaw?.totals?.overrides || 0;

const homeStats = {
  sourcesCount: registry.sources.length,
  pagesCount: spec.includeCorpusManuals ? (corpusManifest?.totalRecordedPages ?? pageRecords.length) : 0,
  figuresCount: spec.includeCorpusManuals ? (corpusManifest?.totalFigures ?? figures.size) : 0,
  tablesCount: spec.includeCorpusManuals ? (corpusManifest?.totalTables ?? tables.size) : 0,
  sectionsCount: sections.length,
  corpusSectionsCount,
  chunksCount: chunkIndex.length,
  technicalRecordsCount: manifest.totalRecords,
  technicalDomainsCount: manifest.domains.length,
  knowledgeTopicsCount,
  projectsCount,
  overridesCount: spec.includeCorpusManuals ? overridesCount : 0,
  reviewQueueCount: spec.includeCorpusManuals ? reviewQueueCount : 0,
};

await write(path.join(pub, 'index/site-stats.json'), JSON.stringify({ profile, includeCorpusManuals: spec.includeCorpusManuals, ...homeStats }, null, 2) + '\n');

const homeManualCards = spec.includeCorpusManuals
  ? registry.sources
      .filter((s) => isSourceAllowed(s.sourceId))
      .map((s) => ({
        sourceId: s.sourceId,
        title: s.title,
        edition: s.edition,
        publisher: s.publisher,
        languageLabel: s.languages.join(', ').toUpperCase(),
        pageCount: s.pageCount,
        sectionCount: sections.filter((x) => x.sourceId === s.sourceId).length,
        coverUrl: coversBySource[s.sourceId]?.webUrl,
        webUrl: `/manuals/${s.sourceId}/`,
        applicabilitySummary: formatApplicabilityLine(s.applicability),
      }))
  : [];

await write(
  path.join(docs, 'index.mdx'),
  mdxFrontmatter({
    title: `${SITE_BRAND.name} — ${SITE_BRAND.subtitle}`,
    description: SITE_BRAND.tagline,
    tableOfContents: false,
  }) +
    componentImport('HomePortal') +
    `\n<HomePortal profile={${JSON.stringify(profile)}} includeCorpusManuals={${JSON.stringify(spec.includeCorpusManuals)}} stats={${JSON.stringify(homeStats)}} manuals={${JSON.stringify(homeManualCards)}} systems={${JSON.stringify(VEHICLE_SYSTEMS)}} diagnosticShortcuts={${JSON.stringify(DIAGNOSTIC_SHORTCUTS)}} priorityQueries={${JSON.stringify(PRIORITY_SEARCH_QUERIES)}} />\n`,
);

await write(
  path.join(docs, 'search.mdx'),
  mdxFrontmatter({
    title: 'Buscador global',
    description: 'Búsqueda estática unificada por código, componente, sistema, manual, año, motor e idioma.',
    tableOfContents: false,
    pagefind: false,
  }) +
    componentImport('SearchExplorer') +
    `\n<SearchExplorer profile={${JSON.stringify(profile)}} includeCorpusManuals={${JSON.stringify(spec.includeCorpusManuals)}} />\n`,
);

// Resolve real verified section URLs for DiagnosticsHub when manuals are included
const diagnosticTargetIds = [
  'sec:ford-training-es:04-gestion-electronica-pcm-y-fig60',
  'sec:ford-training-es:05-diagnostico-obd1-y-transmision',
  'sec:ford-workshop-es:sec-03-03b',
  'sec:ford-workshop-es:sec-03-03a',
  'sec:ford-workshop-es:sec-18-01',
  'sec:ford-workshop-es:sec-18-04',
  'sec:haynes:ch06-chapter-6-emissions-and-engine-control-systems',
  'sec:haynes:ch12b-wiring-diagrams',
];
const diagManualLinks = spec.includeCorpusManuals
  ? diagnosticTargetIds
      .map((id) => sections.find((s) => s.id === id))
      .filter((s): s is SectionIndexItem => Boolean(s))
      .map((s) => ({
        sourceId: s.sourceId ?? 'curated',
        title: s.title,
        webUrl: s.webUrl,
        edition: sources.get(s.sourceId ?? '')?.edition,
      }))
  : [];

await write(
  path.join(docs, 'diagnostics-hub.mdx'),
  mdxFrontmatter({
    title: 'Electricidad y diagnóstico OBD-I',
    description: 'Conectores DLC/STAR, códigos MECS y EEC-IV, terminales PCM, cajas de fusibles y electroventiladores.',
    tableOfContents: false,
  }) +
    componentImport('DiagnosticsHub') +
    `\n<DiagnosticsHub profile={${JSON.stringify(profile)}} includeCorpusManuals={${JSON.stringify(spec.includeCorpusManuals)}} manualSections={${JSON.stringify(diagManualLinks)}} />\n`,
);

await write(
  path.join(docs, 'llms/index.mdx'),
  mdxFrontmatter({
    title: 'Acceso para LLMs y agentes',
    description: 'Interfaces planas llms.txt, Markdown autónomo, chunks semánticos e índices JSON/JSONL sin APIs externas.',
    tableOfContents: false,
  }) +
    componentImport('LlmsGuide') +
    `\n<LlmsGuide profile={${JSON.stringify(profile)}} includeCorpusManuals={${JSON.stringify(spec.includeCorpusManuals)}} mediaBase={${JSON.stringify(mediaBase)}} siteUrl={${JSON.stringify(siteUrl)}} stats={${JSON.stringify({
      documentsCount: documents.length,
      sectionsCount: sections.length,
      chunksCount: chunkIndex.length,
      technicalRecordsCount: manifest.totalRecords,
      technicalDomainsCount: manifest.domains.length,
    })}} />\n`,
);

const aboutSources = registry.sources.map((s) => ({
  sourceId: s.sourceId,
  title: s.title,
  edition: s.edition,
  publisher: s.publisher,
  publicationDate: s.publicationDate,
  languages: s.languages,
  pageCount: s.pageCount,
  publicationStatus: s.publicationStatus,
  sha256: s.sha256,
  copyrightNotes: s.copyrightNotes,
  applicabilitySummary: formatApplicabilityLine(s.applicability),
}));

await write(
  path.join(docs, 'about/index.mdx'),
  mdxFrontmatter({
    title: 'Sobre Probe Archive y sus fuentes',
    description: 'Propósito documental, alcance técnico Probe 2G / MX-6 / 626, fuentes registradas y perfiles de publicación.',
    tableOfContents: false,
  }) +
    componentImport('AboutArchive') +
    `\n<AboutArchive profile={${JSON.stringify(profile)}} includeCorpusManuals={${JSON.stringify(spec.includeCorpusManuals)}} sources={${JSON.stringify(aboutSources)}} stats={${JSON.stringify({
      ...homeStats,
      pagesCount: corpusManifest?.totalRecordedPages ?? pageRecords.length,
      figuresCount: corpusManifest?.totalFigures ?? figures.size,
      tablesCount: corpusManifest?.totalTables ?? tables.size,
      overridesCount,
      reviewQueueCount,
    })}} />\n`,
);

// Aggregate corpus totals for methodology transparency
const corpusExtractionCounts: Record<string, number> = {};
const corpusVerificationCounts: Record<string, number> = {};
if (corpusManifest) {
  for (const srcAcc of corpusManifest.sources) {
    for (const [k, v] of Object.entries(srcAcc.byExtractionStatus ?? {})) {
      corpusExtractionCounts[k] = (corpusExtractionCounts[k] ?? 0) + v;
    }
    for (const [k, v] of Object.entries(srcAcc.byVerificationStatus ?? {})) {
      corpusVerificationCounts[k] = (corpusVerificationCounts[k] ?? 0) + v;
    }
  }
}

await write(
  path.join(docs, 'about/methodology.mdx'),
  mdxFrontmatter({
    title: 'Metodología de digitalización y calidad documental',
    description: 'Pipeline determinista, estados de extracción y verificación, trazabilidad y política frente a errores OCR.',
    tableOfContents: false,
  }) +
    componentImport('MethodologyGuide') +
    `\n<MethodologyGuide profile={${JSON.stringify(profile)}} reviewQueueCount={${JSON.stringify(reviewQueueCount)}} overridesCount={${JSON.stringify(overridesCount)}} pagesCount={${JSON.stringify(corpusManifest?.totalRecordedPages ?? pageRecords.length)}} figuresCount={${JSON.stringify(corpusManifest?.totalFigures ?? figures.size)}} tablesCount={${JSON.stringify(corpusManifest?.totalTables ?? tables.size)}} technicalRecordsCount={${JSON.stringify(manifest.totalRecords)}} discrepancyCount={${JSON.stringify(manifest.discrepancyCount)}} humanVerifiedCount={${JSON.stringify(corpusVerificationCounts.human_verified ?? 0)}} verificationCounts={${JSON.stringify(corpusVerificationCounts)}} extractionCounts={${JSON.stringify(corpusExtractionCounts)}} />\n`,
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
    `# ${SITE_BRAND.name} (${SITE_BRAND.subtitle})`,
    '',
    `Documentación técnica del Ford Probe con trazabilidad verificable (páginas físicas PDF, páginas impresas, aplicabilidad y figuras). Perfil activo: ${profile}.`,
    '',
    '## Rutas humanas de referencia',
    '',
    '- [Portada](/index.html)',
    '- [Buscador estático con filtros](/search/)',
    '- [Hub eléctrico y diagnóstico OBD-I](/diagnostics-hub/)',
    '- [Guía de acceso para LLMs](/llms/)',
    '- [Sobre el archivo y fuentes](/about/)',
    '- [Metodología y estados de calidad](/about/methodology/)',
    '',
    '## Índices estructurados',
    '',
    '- [Índice Técnico](/technical-index/)',
    '- [Chunks](/index/chunks.jsonl)',
    '- [Manifiesto técnico](/index/technical/manifest.json)',
    '- [Catálogo de búsqueda compacto](/index/search-catalog.json)',
    '- [Estadísticas del sitio](/index/site-stats.json)',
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
    ...Object.entries(
      sections.reduce<Record<string, SectionIndexItem[]>>((groups, s) => {
        const key =
          s.kind === 'corpus_section'
            ? `Manuales / ${s.sourceId} / ${s.hierarchy[0] ?? 'sections'}`
            : s.kind === 'knowledge_topic'
              ? `Conocimiento / ${s.domain ?? 'otros'}`
              : 'Proyectos';
        (groups[key] ??= []).push(s);
        return groups;
      }, {}),
    ).flatMap(([group, items]) => [
      `### ${group}`,
      '',
      ...(items ?? []).map((s) => `- [${s.title}](${s.markdownUrl}) — \`${s.reviewStatus}\``),
      '',
    ]),
    '',
  ].join('\n'),
);

const tableIndex = [...tables.values()].map((t) =>
  TableIndexItemSchema.parse({
    ...t,
    rowCount: t.rows.length,
    columnCount: t.columns.length,
    visualFigureUrl: assetUrl(figures.get(t.visualReferenceFigureId)!.webAsset.path),
    markdownSectionUrl: sections.find((s) => s.id === t.sectionId)?.markdownUrl,
  }),
);
const pageIndex = pageRecords.map((p) =>
  PageIndexItemSchema.parse({
    ...p,
    anomalies: [...p.anomalies, ...p.warnings],
    pageWebUrl: p.pageImageWebPath ? assetUrl(p.pageImageWebPath) : undefined,
    pageMasterUrl: p.pageImageMasterPath ? assetUrl(p.pageImageMasterPath) : undefined,
    markdownSectionUrl: sections.find((s) => s.id === p.sectionId)?.markdownUrl,
  }),
);
for (const [name, items] of [
  ['tables', tableIndex],
  ['pages', pageIndex],
] as const) {
  await write(
    path.join(pub, `index/${name}.jsonl`),
    items.map((x) => JSON.stringify(x)).join('\n') + (items.length ? '\n' : ''),
  );
}

await write(
  path.join(docs, '404.mdx'),
  mdxFrontmatter({
    title: 'Página no encontrada (404)',
    description: 'La ruta solicitada no existe en esta edición de Probe Archive.',
    tableOfContents: false,
    pagefind: false,
  }) +
    [
      'La página solicitada no existe o corresponde a una sección no incluida en esta edición.',
      '',
      '- [Volver a la portada](/)' ,
      ...(spec.includeCorpusManuals ? ['- [Explorar la biblioteca de manuales](/manuals/)'] : []),
      '- [Abrir buscador global](/search/)',
      '- [Conocimiento por sistemas del vehículo](/knowledge/)',
      '- [Referencia técnica estructurada](/technical-index/)',
      '- [Acceso para asistentes y formatos planos](/llms/)',
      '',
    ].join('\n'),
);

await write(
  path.join(pub, 'robots.txt'),
  buildRobotsTxt(siteUrl, indexingPolicy),
);

await write(
  path.join(pub, '_headers'),
  buildCloudflareHeadersFile({ mediaBaseUrl: mediaBase, indexingPolicy }),
);

const emittedMediaList = [...emittedMedia.values()].sort((a, b) => a.mediaKey.localeCompare(b.mediaKey));
await write(
  path.join(astroMetaDir, 'media-manifest.json'),
  JSON.stringify(
    {
      schemaVersion: '1.0.0',
      generatedAt: new Date().toISOString(),
      profile,
      mediaVersioning,
      mediaBaseUrl: mediaBase,
      count: emittedMediaList.length,
      items: emittedMediaList,
    },
    null,
    2,
  ) + '\n',
);
await write(
  path.join(astroMetaDir, 'build-summary.json'),
  JSON.stringify(
    {
      schemaVersion: '1.0.0',
      generatedAt: new Date().toISOString(),
      profile,
      editionKind: spec.editionKind ?? (spec.includeCorpusManuals ? 'work_local' : 'curated_ci'),
      mediaVersioning,
      indexingPolicy,
      siteUrl,
      mediaBaseUrl: mediaBase,
      counts: {
        ...homeStats,
        mediaObjects: emittedMediaList.length,
      },
    },
    null,
    2,
  ) + '\n',
);

// Strict public profile privacy assertions
if (!spec.includeCorpusManuals) {
  for (const dir of [
    path.join(pub, 'media/corpus'),
    path.join(pub, 'md/manuals'),
    path.join(pub, 'md/chunks/manuals'),
    path.join(pub, 'overrides'),
    path.join(docs, 'manuals'),
    path.join(docs, '.manuals-sidebar.json'),
  ]) {
    try {
      await fs.access(dir);
      throw new Error(`Private path emitted: ${dir}`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
  if (chunkIndex.some((c) => c.publicationStatus !== 'public' || c.corpusLayer === 'corpus')) {
    throw new Error('Private chunk emitted');
  }
  if (
    filteredTech.some(
      (r) =>
        r.publicationStatus !== 'public' ||
        r.evidenceAssets.some(
          (a) =>
            a.publicationStatus !== 'public' ||
            a.relativePath.startsWith('corpus/') ||
            a.relativePath.startsWith('overrides/'),
        ),
    )
  ) {
    throw new Error('Private technical evidence emitted');
  }
  const catalogRaw = await fs.readFile(path.join(pub, 'index/search-catalog.json'), 'utf8');
  if (catalogRaw.includes('"corpus/') || catalogRaw.includes('"overrides/')) {
    throw new Error('Private asset reference leaked into search-catalog.json');
  }
}
