import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  ChunkIndexItemSchema,
  DocumentIndexItemSchema,
  FigureIndexItemSchema,
  FigureRecordSchema,
  PageIndexItemSchema,
  PageRecordSchema,
  SectionIndexItemSchema,
  TableIndexItemSchema,
  TableRecordSchema,
  formatVersionedMediaPath,
  normalizeMediaRelativePath,
  parseMarkdownUnit,
  resolvePublicMediaUrl,
  serializeMarkdownUnit,
  slugify,
  type ChunkIndexItem,
  type DocumentIndexItem,
  type ExportProfileSpec,
  type FigureIndexItem,
  type FigureRecord,
  type MediaVersioningMode,
  type PageIndexItem,
  type PageRecord,
  type SectionUnitFrontmatter,
  type TableIndexItem,
  type TableRecord,
  type SectionIndexItem,
} from "@probe/core";
import { sha256Buffer, sha256File, writeFileAtomic, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { buildSemanticChunks, formatChunkMarkdownForExport } from "../chunking/index.js";
import { loadExportProfilesConfig, loadSourceRegistry } from "../shared.js";
import {
  TECHNICAL_DOMAINS,
  buildTechnicalIndexManifest,
  enrichTechnicalRecordsForExport,
  filterTechnicalRecordsForProfile,
  loadTechnicalRecords,
} from "../technical-index/index.js";

export type ExportProfile = string;

export interface ExportResult {
  profile: string;
  outputDir: string;
  mediaBaseUrl: string;
  documentCount: number;
  sectionCount: number;
  chunkCount: number;
  technicalRecordCount: number;
  figureCount: number;
  tableCount: number;
  pageCount: number;
  markdownFilesWritten: number;
  mediaFilesCopied: number;
}

async function walkFiles(dir: string): Promise<string[]> {
  if (!fs.existsSync(dir)) return [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walkFiles(full);
      if (entry.isFile()) return [full];
      return [];
    }),
  );
  return nested.flat().sort();
}

async function copyOrLinkMedia(
  srcAbs: string,
  targetAbs: string,
  seenTargets: Set<string>,
): Promise<boolean> {
  if (seenTargets.has(targetAbs) || !fs.existsSync(srcAbs)) return false;
  await fsp.mkdir(path.dirname(targetAbs), { recursive: true });
  try {
    await fsp.link(srcAbs, targetAbs);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      await fsp.unlink(targetAbs);
      await fsp.link(srcAbs, targetAbs);
    } else {
      await fsp.copyFile(srcAbs, targetAbs);
    }
  }
  seenTargets.add(targetAbs);
  return true;
}

export async function runExport(options: {
  repoRoot?: string;
  profile?: ExportProfile;
  outDir?: string;
  mediaBaseUrl?: string;
  mediaVersioning?: MediaVersioningMode;
} = {}): Promise<ExportResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const profilesCfg = await loadExportProfilesConfig(repoRoot);
  const profileName = options.profile ?? profilesCfg.defaultProfile;
  const profileSpec: ExportProfileSpec | undefined = profilesCfg.profiles[profileName];

  if (!profileSpec) {
    throw new Error(
      `Unsupported export profile '${profileName}'. Available profiles: ${Object.keys(
        profilesCfg.profiles,
      ).join(", ")}`,
    );
  }

  const outputDir =
    options.outDir ?? path.join(repoRoot, "workspace", "exports", profileName);
  const effectiveMediaBaseUrl = (
    options.mediaBaseUrl ??
    process.env.PUBLIC_MEDIA_BASE_URL ??
    profileSpec.mediaBaseUrl ??
    ""
  ).replace(/\/+$/, "");
  const rawVersioning =
    options.mediaVersioning ??
    (process.env.PROBE_MEDIA_VERSIONING as MediaVersioningMode | undefined) ??
    profileSpec.mediaVersioning ??
    "none";
  const mediaVersioning: MediaVersioningMode =
    rawVersioning === "content-hash" ? "content-hash" : "none";

  const allowedStatuses = new Set<string>(profileSpec.allowedPublicationStatuses);
  const isAllowedStatus = (status: string): boolean => allowedStatuses.has(status);

  const registry = await loadSourceRegistry(repoRoot);
  const sourcesById = new Map(registry.sources.map((s) => [s.sourceId, s]));
  const isSourceAllowed = (sourceId: string): boolean => {
    const src = sourcesById.get(sourceId);
    if (!src) return false;
    if (!isAllowedStatus(src.publicationStatus)) return false;
    if (
      profileSpec.includeSourceIds &&
      profileSpec.includeSourceIds.length > 0 &&
      !profileSpec.includeSourceIds.includes(sourceId)
    ) {
      return false;
    }
    if (profileSpec.excludeSourceIds.includes(sourceId)) return false;
    return true;
  };

  // Start clean so no artifacts from a prior profile ever leak
  await fsp.rm(outputDir, { recursive: true, force: true });
  await fsp.mkdir(outputDir, { recursive: true });

  const corpusFiles = await walkFiles(path.join(repoRoot, "corpus"));
  const figures = new Map<string, FigureRecord>();
  const tables = new Map<string, TableRecord>();
  const pagesBySourceAndNum = new Map<string, PageRecord>();

  if (profileSpec.includeCorpusManuals) {
    for (const file of corpusFiles.filter((f) => /\/pages\/p\d{4,}\.json$/.test(f))) {
      const pageRec = PageRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
      if (isSourceAllowed(pageRec.sourceId)) {
        pagesBySourceAndNum.set(`${pageRec.sourceId}:${pageRec.physicalPage}`, pageRec);
      }
    }

    for (const file of corpusFiles.filter((f) => /\/figures\/[^/]+\.json$/.test(f))) {
      const fig = FigureRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
      if (isAllowedStatus(fig.publicationStatus) && isSourceAllowed(fig.sourceId)) {
        figures.set(fig.figureId, fig);
      }
    }

    for (const file of corpusFiles.filter((f) => /\/tables\/[^/]+\.json$/.test(f))) {
      const tbl = TableRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
      if (
        isAllowedStatus(tbl.publicationStatus) &&
        isSourceAllowed(tbl.sourceId) &&
        figures.has(tbl.visualReferenceFigureId)
      ) {
        tables.set(tbl.tableId, tbl);
      }
    }
  }

  let mediaFilesCopied = 0;
  const seenMediaTargets = new Set<string>();
  const mediaShaByRelPath = new Map<string, string>();

  for (const fig of figures.values()) {
    for (const asset of [fig.masterAsset, fig.webAsset]) {
      mediaShaByRelPath.set(normalizeMediaRelativePath(asset.path), asset.sha256);
    }
  }
  for (const page of pagesBySourceAndNum.values()) {
    if (page.pageImageMasterPath && page.pageImageMasterSha256) {
      mediaShaByRelPath.set(normalizeMediaRelativePath(page.pageImageMasterPath), page.pageImageMasterSha256);
    }
    if (page.pageImageWebPath && page.pageImageWebSha256) {
      mediaShaByRelPath.set(normalizeMediaRelativePath(page.pageImageWebPath), page.pageImageWebSha256);
    }
  }

  async function ensureMediaSha(assetPath: string): Promise<string | undefined> {
    const clean = normalizeMediaRelativePath(assetPath);
    const cached = mediaShaByRelPath.get(clean);
    if (cached) return cached;
    const abs = path.join(repoRoot, clean);
    if (!fs.existsSync(abs)) return undefined;
    const digest = await sha256File(abs);
    mediaShaByRelPath.set(clean, digest);
    return digest;
  }

  function mediaRelUrl(assetPath: string): string {
    const clean = normalizeMediaRelativePath(assetPath);
    const sha = mediaShaByRelPath.get(clean);
    return formatVersionedMediaPath(clean, sha, mediaVersioning);
  }

  function mediaUrl(relPath: string): string {
    return resolvePublicMediaUrl(mediaRelUrl(relPath), effectiveMediaBaseUrl);
  }

  function rewriteMediaLinksInMarkdown(markdown: string): string {
    return markdown.replace(/\]\(\/media\/([^)\s]+)\)/g, (full, rawRel: string) => {
      try {
        return `](${mediaUrl(rawRel)})`;
      } catch {
        return full;
      }
    });
  }

  for (const fig of figures.values()) {
    for (const asset of [fig.masterAsset, fig.webAsset]) {
      await ensureMediaSha(asset.path);
      const target = path.join(outputDir, mediaRelUrl(asset.path).slice(1));
      if (await copyOrLinkMedia(path.join(repoRoot, asset.path), target, seenMediaTargets)) {
        mediaFilesCopied++;
      }
    }
  }

  for (const page of pagesBySourceAndNum.values()) {
    for (const relPath of [page.pageImageMasterPath, page.pageImageWebPath]) {
      if (!relPath) continue;
      await ensureMediaSha(relPath);
      const target = path.join(outputDir, mediaRelUrl(relPath).slice(1));
      if (await copyOrLinkMedia(path.join(repoRoot, relPath), target, seenMediaTargets)) {
        mediaFilesCopied++;
      }
    }
  }

  const documents: DocumentIndexItem[] = [];
  const sections: SectionIndexItem[] = [];
  const figureIndex: FigureIndexItem[] = [];
  const tableIndex: TableIndexItem[] = [];
  const pageIndex: PageIndexItem[] = [];
  const excludedTags = new Set(profileSpec.excludeTags);
  const excludedDomains = new Set(profileSpec.excludeDomains);
  let markdownFilesWritten = 0;

  const unitFiles = [
    ...(profileSpec.includeCorpusManuals
      ? corpusFiles.filter((f) => /\/sections\/[^/]+\.md$/.test(f))
      : []),
    ...(profileSpec.includeKnowledge
      ? (await walkFiles(path.join(repoRoot, "knowledge"))).filter((f) => f.endsWith(".md"))
      : []),
    ...(profileSpec.includeProjects
      ? (await walkFiles(path.join(repoRoot, "projects"))).filter((f) => f.endsWith(".md"))
      : []),
  ];

  const sectionMdUrlById = new Map<string, string>();
  const sectionWebUrlById = new Map<string, string>();
  const pageWebUrlBySourceAndPage = new Map<string, string>();
  const exportedUnitsById = new Map<string, SectionUnitFrontmatter>();
  const knowledgeLinksByDomain = new Map<string, string[]>();
  const projectLinks: string[] = [];
  const manualLinksBySource = new Map<string, Map<string, string[]>>();

  for (const file of unitFiles) {
    const raw = await fsp.readFile(file, "utf8");
    const { frontmatter: u, body } = parseMarkdownUnit(raw);

    if (!isAllowedStatus(u.publicationStatus)) continue;
    if (u.tags.some((t) => excludedTags.has(t))) continue;
    if (u.domain && excludedDomains.has(u.domain)) continue;

    if (u.kind === "corpus_section") {
      if (!profileSpec.includeCorpusManuals) continue;
      if (!u.sourceId || !isSourceAllowed(u.sourceId)) continue;
      if (u.provenance.some((p) => !isSourceAllowed(p.sourceId))) continue;
    } else {
      if (u.provenance.some((p) => !sourcesById.has(p.sourceId))) {
        throw new Error(`Unknown sourceId in provenance of ${file}`);
      }
      if (u.sourceId && !isSourceAllowed(u.sourceId)) continue;
      if (
        !profileSpec.allowBibliographicCitationsToExcludedSources &&
        u.provenance.some((p) => !isSourceAllowed(p.sourceId))
      ) {
        continue;
      }
    }

    const rel = path.relative(repoRoot, file).replace(/\\/g, "/");
    const parts = rel.split("/");
    let route: string;

    if (u.kind === "corpus_section") {
      const chapter = slugify(u.hierarchy[0] ?? "sections");
      route = `manuals/${u.sourceId}/${chapter}/${path.basename(file, ".md")}`;
    } else if (u.kind === "knowledge_topic" && parts[0] === "knowledge") {
      route = `knowledge/${parts.slice(1).join("/").replace(/\.md$/, "")}`;
    } else if (u.kind === "project_doc" && parts[0] === "projects") {
      route = `projects/${parts.slice(1).join("/").replace(/\.md$/, "")}`;
    } else {
      throw new Error(`Invalid unit path: ${rel}`);
    }

    const mdUrl = `/md/${route}.md`;
    const webRoute = route.replace(/(?:^|\/)index$/, "");
    const webUrl = webRoute ? `/${webRoute}/` : "/";
    sectionMdUrlById.set(u.id, mdUrl);
    sectionWebUrlById.set(u.id, webUrl);
    exportedUnitsById.set(u.id, u);

    const figs = u.figureIds
      .map((id) => figures.get(id))
      .filter((x): x is FigureRecord => Boolean(x));
    const tabs = u.tableIds
      .map((id) => tables.get(id))
      .filter((x): x is TableRecord => Boolean(x));

    const matchingPages: PageRecord[] = [];
    if (u.kind === "corpus_section" && u.sourceId && u.physicalPages) {
      for (let p = u.physicalPages.start; p <= u.physicalPages.end; p++) {
        const padded = String(p).padStart(4, "0");
        const anchoredUrl = `${webUrl}#page-p${padded}`;
        pageWebUrlBySourceAndPage.set(`${u.sourceId}:${p}`, anchoredUrl);
        pageWebUrlBySourceAndPage.set(`page:${u.sourceId}:p${padded}`, anchoredUrl);
        const rec = pagesBySourceAndNum.get(`${u.sourceId}:${p}`);
        if (rec) matchingPages.push(rec);
      }
    }

    const contextHeader = [
      "## Procedencia y aplicabilidad",
      "",
      ...u.provenance.map((p) => {
        const printed =
          p.printedPages === "unknown"
            ? "unknown"
            : `${p.printedPages.start}–${p.printedPages.end} (${p.printedPages.confidence})`;
        return `- Fuente: \`${p.sourceId}\` (${p.edition}) | Páginas PDF: ${p.physicalPages.start}–${p.physicalPages.end} | Páginas impresas: ${printed}`;
      }),
      `- Aplicabilidad: ${u.applicability.make} ${u.applicability.model} (${u.applicability.generation}), años: ${
        u.applicability.years === "unknown"
          ? "unknown"
          : `${u.applicability.years.from}–${u.applicability.years.to}`
      }, motores: ${u.applicability.engines.join(", ")}, mercados: ${u.applicability.markets.join(", ")}`,
      `- Extracción: \`${u.extractionMethod}\` | Revisión: \`${u.reviewStatus}\` | Publicación: \`${u.publicationStatus}\``,
      ...matchingPages
        .filter((p) => p.pageImageWebPath || p.pageImageMasterPath)
        .map((p) => {
          const web = p.pageImageWebPath ? `[web](${mediaUrl(p.pageImageWebPath)})` : "";
          const master = p.pageImageMasterPath
            ? `[maestro PNG](${mediaUrl(p.pageImageMasterPath)})`
            : "";
          return `- Evidencia visual página \`${p.pageId}\` (pág. impresa ${p.printedPage}): ${[web, master]
            .filter(Boolean)
            .join(" / ")}`;
        }),
      ...figs.map(
        (f) =>
          `- Figura \`${f.figureId}\`: [${f.title}](${mediaUrl(f.webAsset.path)}) ([maestro](${mediaUrl(f.masterAsset.path)}))`,
      ),
      ...tabs.map((t) => {
        const refFig = figures.get(t.visualReferenceFigureId)!;
        return `- Tabla \`${t.tableId}\`: ${t.title} ([referencia visual](${mediaUrl(refFig.webAsset.path)}))`;
      }),
      "",
    ].join("\n");

    const serializedMd = serializeMarkdownUnit(
      u,
      rewriteMediaLinksInMarkdown(`${contextHeader}\n${body}`),
    );
    await writeFileAtomic(path.join(outputDir, mdUrl.slice(1)), serializedMd);
    markdownFilesWritten++;

    sections.push(
      SectionIndexItemSchema.parse({
        ...u,
        figureIds: figs.map((f) => f.figureId),
        tableIds: tabs.map((t) => t.tableId),
        extractionStatus: u.extractionStatus,
        verificationStatus: u.verificationStatus,
        webUrl,
        markdownUrl: mdUrl,
        contentSha256: sha256Buffer(body),
      }),
    );

    if (u.kind !== "corpus_section") {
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

    const linkLine = `- [${u.title}](${mdUrl}) — \`${u.id}\` (\`${u.reviewStatus}\`)`;
    if (u.kind === "knowledge_topic") {
      const dom = u.domain ?? "general";
      const arr = knowledgeLinksByDomain.get(dom) ?? [];
      arr.push(linkLine);
      knowledgeLinksByDomain.set(dom, arr);
    } else if (u.kind === "project_doc") {
      projectLinks.push(linkLine);
    } else if (u.kind === "corpus_section" && u.sourceId) {
      const ch = u.hierarchy[0] ?? "general";
      let byChapter = manualLinksBySource.get(u.sourceId);
      if (!byChapter) {
        byChapter = new Map<string, string[]>();
        manualLinksBySource.set(u.sourceId, byChapter);
      }
      const arr = byChapter.get(ch) ?? [];
      const pgLabel = u.physicalPages
        ? `pp. PDF ${u.physicalPages.start}–${u.physicalPages.end}`
        : "";
      arr.push(`  - [${u.title}](${mdUrl}) (${pgLabel}, \`${u.reviewStatus}\`)`);
      byChapter.set(ch, arr);
    }
  }

  for (const fig of figures.values()) {
    figureIndex.push(
      FigureIndexItemSchema.parse({
        ...fig,
        webAssetUrl: mediaUrl(fig.webAsset.path),
        masterAssetUrl: mediaUrl(fig.masterAsset.path),
        markdownSectionUrl: fig.sectionId ? sectionMdUrlById.get(fig.sectionId) : undefined,
      }),
    );
  }

  for (const tbl of tables.values()) {
    const refFig = figures.get(tbl.visualReferenceFigureId);
    tableIndex.push(
      TableIndexItemSchema.parse({
        schemaVersion: tbl.schemaVersion,
        tableId: tbl.tableId,
        sourceId: tbl.sourceId,
        physicalPage: tbl.physicalPage,
        printedPage: tbl.printedPage,
        title: tbl.title,
        visualReferenceFigureId: tbl.visualReferenceFigureId,
        rowCount: tbl.rows.length,
        columnCount: tbl.columns.length,
        extractionMethod: tbl.extractionMethod,
        reviewStatus: tbl.reviewStatus,
        extractionStatus: tbl.extractionStatus,
        verificationStatus: tbl.verificationStatus,
        reconstructionQuality: tbl.reconstructionQuality,
        publicationStatus: tbl.publicationStatus,
        visualFigureUrl: refFig ? mediaUrl(refFig.webAsset.path) : undefined,
        markdownSectionUrl: tbl.sectionId ? sectionMdUrlById.get(tbl.sectionId) : undefined,
      }),
    );
  }

  for (const page of pagesBySourceAndNum.values()) {
    pageIndex.push(
      PageIndexItemSchema.parse({
        schemaVersion: page.schemaVersion,
        pageId: page.pageId,
        sourceId: page.sourceId,
        physicalPage: page.physicalPage,
        printedPage: page.printedPage,
        chapterId: page.chapterId,
        sectionId: page.sectionId,
        contentType: page.contentType,
        extractionMethod: page.extractionMethod,
        reviewStatus: page.reviewStatus,
        extractionStatus: page.extractionStatus,
        verificationStatus: page.verificationStatus,
        ocrMeanConfidence: page.ocrMeanConfidence,
        anomalies: page.anomalies,
        pageWebUrl: page.pageImageWebPath ? mediaUrl(page.pageImageWebPath) : undefined,
        pageMasterUrl: page.pageImageMasterPath ? mediaUrl(page.pageImageMasterPath) : undefined,
        markdownSectionUrl: page.sectionId ? sectionMdUrlById.get(page.sectionId) : undefined,
      }),
    );
  }

  if (profileSpec.includeCorpusManuals) {
    for (const src of registry.sources) {
      if (!isSourceAllowed(src.sourceId)) continue;
      const own = sections.filter((s) => s.sourceId === src.sourceId);
      const mdUrl = `/md/manuals/${src.sourceId}/index.md`;
      documents.push(
        DocumentIndexItemSchema.parse({
          schemaVersion: src.schemaVersion,
          id: src.sourceUrn,
          kind: "source_manual",
          sourceId: src.sourceId,
          title: src.title,
          language: src.languages[0] ?? "es",
          publicationStatus: src.publicationStatus,
          applicability: src.applicability,
          webUrl: `/manuals/${src.sourceId}/`,
          markdownUrl: mdUrl,
          sectionCount: own.length,
          figureCount: [...figures.values()].filter((f) => f.sourceId === src.sourceId)
            .length,
        }),
      );
      await writeFileAtomic(
        path.join(outputDir, mdUrl.slice(1)),
        `---\ntitle: ${JSON.stringify(src.title)}\nsourceId: ${JSON.stringify(src.sourceId)}\nedition: ${JSON.stringify(src.edition)}\n---\n\n${own.map((s) => `- [${s.title}](${s.markdownUrl})`).join("\n")}\n`,
      );
      markdownFilesWritten++;
    }
  }

  // Semantic chunks filtered strictly to units permitted by the active profile
  const builtChunks = await buildSemanticChunks({ repoRoot });
  const chunkIndex: ChunkIndexItem[] = [];
  for (const chunk of builtChunks.chunks) {
    const parentUnit = exportedUnitsById.get(chunk.parentUnitId);
    if (!parentUnit) continue;
    if (!isAllowedStatus(chunk.publicationStatus)) continue;
    if (chunk.corpusLayer === "corpus") {
      if (!profileSpec.includeCorpusManuals || !chunk.sourceId || !isSourceAllowed(chunk.sourceId)) {
        continue;
      }
    }
    const { bodyMarkdown: _ignoredBody, ...chunkMeta } = chunk;
    chunkIndex.push(
      ChunkIndexItemSchema.parse({
        ...chunkMeta,
        excerpt: rewriteMediaLinksInMarkdown(chunkMeta.excerpt),
      }),
    );
    await writeFileAtomic(
      path.join(outputDir, chunk.markdownUrl.slice(1)),
      rewriteMediaLinksInMarkdown(formatChunkMarkdownForExport(chunk, parentUnit)),
    );
    markdownFilesWritten++;
  }

  // 10-domain technical index filtered strictly for the active profile
  const loadedTech = await loadTechnicalRecords({ repoRoot });
  const baseFilteredTech = filterTechnicalRecordsForProfile(loadedTech.records, profileSpec);
  const copiedOverrides = new Set<string>();
  if (profileSpec.includeCorpusManuals) {
    for (const rec of baseFilteredTech) {
      for (const asset of rec.evidenceAssets) {
        if (asset.relativePath.startsWith("overrides/") && !copiedOverrides.has(asset.relativePath)) {
          copiedOverrides.add(asset.relativePath);
          const srcAbs = path.join(repoRoot, asset.relativePath);
          const dstAbs = path.join(outputDir, asset.relativePath);
          if (fs.existsSync(srcAbs)) {
            await fsp.mkdir(path.dirname(dstAbs), { recursive: true });
            await fsp.copyFile(srcAbs, dstAbs);
          }
        } else if (/^(corpus|knowledge)\//.test(asset.relativePath)) {
          await ensureMediaSha(asset.relativePath);
          const target = path.join(outputDir, mediaRelUrl(asset.relativePath).slice(1));
          if (await copyOrLinkMedia(path.join(repoRoot, asset.relativePath), target, seenMediaTargets)) {
            mediaFilesCopied++;
          }
        }
      }
    }
  }
  const filteredTech = enrichTechnicalRecordsForExport({
    records: baseFilteredTech,
    includeCorpusManuals: profileSpec.includeCorpusManuals,
    resolveMediaUrl: (relPath) => {
      const clean = normalizeMediaRelativePath(relPath);
      if (!mediaShaByRelPath.has(clean) && !fs.existsSync(path.join(repoRoot, clean))) {
        return undefined;
      }
      return mediaUrl(clean);
    },
    resolveSectionUrl: (sourceId, physicalPage, pageIds) => {
      if (pageIds) {
        for (const pid of pageIds) {
          const hit = pageWebUrlBySourceAndPage.get(pid);
          if (hit) return hit;
        }
      }
      return pageWebUrlBySourceAndPage.get(`${sourceId}:${physicalPage}`);
    },
  });
  const techManifest = buildTechnicalIndexManifest(filteredTech, profileName);

  await writeJsonAtomic(path.join(outputDir, "index", "documents.json"), documents);
  await writeFileAtomic(
    path.join(outputDir, "index", "sections.jsonl"),
    sections.map((x) => JSON.stringify(x)).join("\n") + (sections.length ? "\n" : ""),
  );
  await writeFileAtomic(
    path.join(outputDir, "index", "chunks.jsonl"),
    chunkIndex.map((x) => JSON.stringify(x)).join("\n") + (chunkIndex.length ? "\n" : ""),
  );
  await writeFileAtomic(
    path.join(outputDir, "index", "figures.jsonl"),
    figureIndex.map((x) => JSON.stringify(x)).join("\n") +
      (figureIndex.length ? "\n" : ""),
  );
  await writeFileAtomic(
    path.join(outputDir, "index", "tables.jsonl"),
    tableIndex.map((x) => JSON.stringify(x)).join("\n") + (tableIndex.length ? "\n" : ""),
  );
  await writeFileAtomic(
    path.join(outputDir, "index", "pages.jsonl"),
    pageIndex.map((x) => JSON.stringify(x)).join("\n") + (pageIndex.length ? "\n" : ""),
  );
  for (const domain of TECHNICAL_DOMAINS) {
    const domainRows = filteredTech.filter((r) => r.domain === domain);
    await writeFileAtomic(
      path.join(outputDir, "index", "technical", `${domain}.jsonl`),
      domainRows.map((x) => JSON.stringify(x)).join("\n") + (domainRows.length ? "\n" : ""),
    );
  }
  await writeJsonAtomic(path.join(outputDir, "index", "technical", "manifest.json"), techManifest);

  const llmsLines: string[] = [
    "# Ford Probe Knowledge Base",
    "",
    `Exportación estática para consulta por humanos y LLMs. Perfil activo: \`${profileName}\`.`,
    effectiveMediaBaseUrl ? `Prefijo externo de medios: \`${effectiveMediaBaseUrl}\`` : "",
    "",
    "## Índices estructurales",
    "",
    "- [Catálogo de documentos (JSON)](/index/documents.json)",
    "- [Secciones documentales (JSONL)](/index/sections.jsonl)",
    "- [Chunks semánticos de recuperación (JSONL)](/index/chunks.jsonl)",
    "- [Páginas físicas con trazabilidad y enlaces visuales (JSONL)](/index/pages.jsonl)",
    "- [Figuras y esquemas (JSONL)](/index/figures.jsonl)",
    "- [Tablas técnicas (JSONL)](/index/tables.jsonl)",
    "",
    "## Índice técnico especializado (10 dominios)",
    "",
    "- [Manifiesto del índice técnico (JSON)](/index/technical/manifest.json)",
    ...TECHNICAL_DOMAINS.map(
      (d) => `- [${d} (${filteredTech.filter((r) => r.domain === d).length} registros)](/index/technical/${d}.jsonl)`,
    ),
    "",
    "## Conocimiento técnico curado (`knowledge/`)",
    "",
  ];

  if (knowledgeLinksByDomain.size === 0) {
    llmsLines.push("_Sin unidades curadas en este perfil._", "");
  } else {
    for (const domain of [...knowledgeLinksByDomain.keys()].sort()) {
      llmsLines.push(`### ${domain}`, "", ...(knowledgeLinksByDomain.get(domain) ?? []), "");
    }
  }

  llmsLines.push("## Proyectos aplicados (`projects/`)", "");
  if (projectLinks.length === 0) {
    llmsLines.push("_Sin documentos de proyecto en este perfil._", "");
  } else {
    llmsLines.push(...projectLinks, "");
  }

  llmsLines.push("## Manuales técnicos extraídos (`corpus/`)", "");
  if (!profileSpec.includeCorpusManuals || manualLinksBySource.size === 0) {
    llmsLines.push(
      "_Excluidos en este perfil por restricciones editoriales o alcance de publicación._",
      "",
    );
  } else {
    for (const sourceId of [...manualLinksBySource.keys()].sort()) {
      const byChapter = manualLinksBySource.get(sourceId)!;
      llmsLines.push(`### [${sourceId}](/md/manuals/${sourceId}/index.md)`, "");
      for (const ch of [...byChapter.keys()].sort()) {
        llmsLines.push(`- **${ch}**`, ...(byChapter.get(ch) ?? []));
      }
      llmsLines.push("");
    }
  }

  await writeFileAtomic(
    path.join(outputDir, "llms.txt"),
    llmsLines.filter((line, idx, arr) => !(line === "" && arr[idx - 1] === "")).join("\n"),
  );

  // Strict post-export privacy assertion for public-only profiles
  const isStrictPublicProfile =
    !profileSpec.includeCorpusManuals ||
    profileSpec.allowedPublicationStatuses.every((s) => s === "public");
  if (isStrictPublicProfile) {
    const leakDirs = [
      path.join(outputDir, "media", "corpus"),
      path.join(outputDir, "md", "manuals"),
      path.join(outputDir, "md", "chunks", "manuals"),
      path.join(outputDir, "overrides"),
    ];
    for (const dir of leakDirs) {
      if (fs.existsSync(dir)) {
        throw new Error(`PRIVACY VIOLATION: Forbidden directory in public export: ${dir}`);
      }
    }
    if (sections.some((s) => s.publicationStatus !== "public")) {
      throw new Error("PRIVACY VIOLATION: Non-public section present in public export.");
    }
    if (chunkIndex.some((c) => c.publicationStatus !== "public" || c.corpusLayer === "corpus")) {
      throw new Error("PRIVACY VIOLATION: Non-public or corpus chunk present in public export.");
    }
    if (figureIndex.some((f) => f.publicationStatus !== "public")) {
      throw new Error("PRIVACY VIOLATION: Non-public figure present in public export.");
    }
    if (tableIndex.some((t) => t.publicationStatus !== "public")) {
      throw new Error("PRIVACY VIOLATION: Non-public table present in public export.");
    }
    if (
      filteredTech.some(
        (r) =>
          r.publicationStatus !== "public" ||
          r.evidenceAssets.some(
            (a) =>
              a.publicationStatus !== "public" ||
              a.relativePath.startsWith("corpus/") ||
              a.relativePath.startsWith("overrides/"),
          ),
      )
    ) {
      throw new Error("PRIVACY VIOLATION: Private corpus or override asset leaked in public technical index.");
    }
  }

  return {
    profile: profileName,
    outputDir,
    mediaBaseUrl: effectiveMediaBaseUrl,
    documentCount: documents.length,
    sectionCount: sections.length,
    chunkCount: chunkIndex.length,
    technicalRecordCount: filteredTech.length,
    figureCount: figureIndex.length,
    tableCount: tableIndex.length,
    pageCount: pageIndex.length,
    markdownFilesWritten,
    mediaFilesCopied,
  };
}

export async function runIndexing(options: {
  repoRoot?: string;
  mediaBaseUrl?: string;
} = {}): Promise<{ privateExport: ExportResult; publicExport: ExportResult }> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const privateExport = await runExport({
    repoRoot,
    profile: "private",
    mediaBaseUrl: options.mediaBaseUrl,
  });
  const publicExport = await runExport({
    repoRoot,
    profile: "public",
    mediaBaseUrl: options.mediaBaseUrl,
  });
  return { privateExport, publicExport };
}
