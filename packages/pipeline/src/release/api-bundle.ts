import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import {
  ChunkIndexItemSchema,
  DocumentIndexItemSchema,
  FigureIndexItemSchema,
  FigureRecordSchema,
  PageIndexItemSchema,
  RetrievalBundleManifestSchema,
  SCHEMA_VERSION,
  SectionIndexItemSchema,
  TableIndexItemSchema,
  TableRecordSchema,
  TechnicalDomainSchema,
  TechnicalRecordSchema,
  parseMarkdownUnit,
  type ChunkIndexItem,
  type DocumentIndexItem,
  type ExportProfileSpec,
  type FigureIndexItem,
  type PageIndexItem,
  type RetrievalBundleManifest,
  type SectionIndexItem,
  type TableIndexItem,
  type TechnicalRecord,
} from "@probe/core";
import {
  RetrievalBundleSchema,
  buildPrecomputedIndex,
  chunkEntryToBuildableDoc,
  extractUnitsFromText,
  inferSystemForDomainOrSection,
  sectionEntryToBuildableDoc,
  technicalRecordToBuildableDoc,
  type ApiChunkEntry,
  type ApiFigureEntry,
  type ApiPageEntry,
  type ApiSectionEntry,
  type ApiSourceEntry,
  type ApiTableEntry,
  type RetrievalBundle,
} from "@probe/retrieval";
import { sha256Buffer, writeFileAtomic, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { loadExportProfilesConfig, loadSourceRegistry } from "../shared.js";
import { resolveReleaseDir } from "./config.js";

export interface BuildApiBundleOptions {
  repoRoot?: string;
  releaseId?: string;
  outDir?: string;
  apiUrl?: string;
  createdAt?: string;
}

export interface BuildApiBundleResult {
  releaseId: string;
  bundleDir: string;
  bundleJsonPath: string;
  bundleGzipPath: string;
  bundleManifestPath: string;
  manifest: RetrievalBundleManifest;
}

export function getApiBundlesRoot(repoRoot: string): string {
  return path.join(repoRoot, "workspace", "api-bundles");
}

function readJsonlFile<T>(filePath: string, parseFn: (obj: unknown) => T): T[] {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return lines.map((line) => parseFn(JSON.parse(line) as unknown));
}

function stripExportContextHeader(body: string): string {
  // Remove auto-generated chunkMeta comment from formatted chunk markdown
  let clean = body.replace(/^<!--\s*chunkMeta:[\s\S]*?-->\s*/u, "");
  // Remove auto-generated export provenance block on sections
  clean = clean.replace(/^## Procedencia y aplicabilidad[\s\S]*?(?=\n## |\n# |\n*$)/u, "").trim();
  return clean || body.trim();
}

export function computeBundlePayloadSha256(bundlePayload: {
  releaseId: string;
  sources: ApiSourceEntry[];
  documents: DocumentIndexItem[];
  sections: ApiSectionEntry[];
  chunks: ApiChunkEntry[];
  technicalRecords: TechnicalRecord[];
  pages: ApiPageEntry[];
  figures: ApiFigureEntry[];
  tables: ApiTableEntry[];
  indices: RetrievalBundle["indices"];
}): string {
  return sha256Buffer(JSON.stringify(bundlePayload));
}

export async function buildReleaseApiBundle(
  options: BuildApiBundleOptions = {},
): Promise<BuildApiBundleResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const { releaseId, releaseDir, manifest: relManifest } = await resolveReleaseDir(
    repoRoot,
    options.releaseId,
  );

  const webDir = path.join(releaseDir, "web");
  const webIndexDir = path.join(webDir, "index");
  if (!fs.existsSync(webIndexDir)) {
    throw new Error(`Release '${releaseId}' does not contain web/index/ at ${webIndexDir}`);
  }

  const profilesCfg = await loadExportProfilesConfig(repoRoot);
  const profileSpec: ExportProfileSpec | undefined = profilesCfg.profiles[relManifest.profile];
  if (!profileSpec) {
    throw new Error(`Unknown export profile '${relManifest.profile}' in release '${releaseId}'`);
  }

  const registry = await loadSourceRegistry(repoRoot);
  const allowedStatuses = new Set<string>(profileSpec.allowedPublicationStatuses);
  const isAllowedStatus = (st: string): boolean => allowedStatuses.has(st);
  const isSourceAllowed = (sourceId: string): boolean => {
    const src = registry.sources.find((s) => s.sourceId === sourceId);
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

  // 1. Read immutable release JSON/JSONL indices
  const documents = (
    JSON.parse(await fsp.readFile(path.join(webIndexDir, "documents.json"), "utf8")) as unknown[]
  ).map((d) => DocumentIndexItemSchema.parse(d));
  const docBySourceId = new Map(
    documents.filter((d) => d.sourceId).map((d) => [d.sourceId!, d]),
  );

  const rawSections = readJsonlFile(path.join(webIndexDir, "sections.jsonl"), (x) =>
    SectionIndexItemSchema.parse(x),
  );
  const rawChunks = readJsonlFile(path.join(webIndexDir, "chunks.jsonl"), (x) =>
    ChunkIndexItemSchema.parse(x),
  );
  const rawFigures = readJsonlFile(path.join(webIndexDir, "figures.jsonl"), (x) =>
    FigureIndexItemSchema.parse(x),
  );
  const rawTables = readJsonlFile(path.join(webIndexDir, "tables.jsonl"), (x) =>
    TableIndexItemSchema.parse(x),
  );
  const rawPages = readJsonlFile(path.join(webIndexDir, "pages.jsonl"), (x) =>
    PageIndexItemSchema.parse(x),
  );

  const technicalRecords: TechnicalRecord[] = [];
  for (const domain of TechnicalDomainSchema.options) {
    const tf = path.join(webIndexDir, "technical", `${domain}.jsonl`);
    technicalRecords.push(...readJsonlFile(tf, (x) => TechnicalRecordSchema.parse(x)));
  }

  // 2. Hydrate section metadata & bodies from web/md/ inside the release directory
  const sectionBodiesById = new Map<string, string>();
  const sections: ApiSectionEntry[] = [];
  const sectionByMdUrl = new Map<string, ApiSectionEntry>();
  const sectionById = new Map<string, ApiSectionEntry>();

  for (const sec of rawSections) {
    if (!isAllowedStatus(sec.publicationStatus)) continue;
    let provenance: ApiSectionEntry["provenance"] = [];
    let discrepancies: string[] = [];
    let pendingQuestions: string[] = [];
    let tags: string[] = [];

    const mdAbs = path.join(webDir, sec.markdownUrl.replace(/^\/+/, ""));
    if (fs.existsSync(mdAbs)) {
      const parsed = parseMarkdownUnit(await fsp.readFile(mdAbs, "utf8"));
      provenance = parsed.frontmatter.provenance;
      discrepancies = parsed.frontmatter.discrepancies;
      pendingQuestions = parsed.frontmatter.pendingQuestions;
      tags = parsed.frontmatter.tags;
      sectionBodiesById.set(sec.id, stripExportContextHeader(parsed.body));
    } else {
      sectionBodiesById.set(sec.id, sec.summary ?? sec.title);
    }

    const entry: ApiSectionEntry = {
      ...sec,
      provenance,
      discrepancies,
      pendingQuestions,
      tags,
      system: inferSystemForDomainOrSection(sec.domain, sec.title, sec.hierarchy),
    };
    sections.push(entry);
    sectionById.set(entry.id, entry);
    sectionByMdUrl.set(entry.markdownUrl, entry);
  }

  // 3. Hydrate semantic chunks from web/md/chunks/ inside the release directory
  const chunks: ApiChunkEntry[] = [];
  for (const chk of rawChunks) {
    if (!isAllowedStatus(chk.publicationStatus)) continue;
    if (
      chk.corpusLayer === "corpus" &&
      (!profileSpec.includeCorpusManuals || !chk.sourceId || !isSourceAllowed(chk.sourceId))
    ) {
      continue;
    }

    const parentSec = sectionById.get(chk.parentUnitId);
    let bodyMarkdown = chk.excerpt;
    let language = parentSec?.language ?? "es";
    let provenance: ApiChunkEntry["provenance"] = parentSec?.provenance ?? [];
    let discrepancies: string[] = parentSec?.discrepancies ?? [];
    let pendingQuestions: string[] = parentSec?.pendingQuestions ?? [];
    let extractionMethod: ApiChunkEntry["extractionMethod"] = parentSec?.extractionMethod ?? "unknown";
    let reviewStatus: ApiChunkEntry["reviewStatus"] = parentSec?.reviewStatus ?? "unreviewed";
    let domain = parentSec?.domain;

    const mdAbs = path.join(webDir, chk.markdownUrl.replace(/^\/+/, ""));
    if (fs.existsSync(mdAbs)) {
      const parsed = parseMarkdownUnit(await fsp.readFile(mdAbs, "utf8"));
      bodyMarkdown = stripExportContextHeader(parsed.body);
      language = parsed.frontmatter.language;
      provenance = parsed.frontmatter.provenance;
      discrepancies = parsed.frontmatter.discrepancies;
      pendingQuestions = parsed.frontmatter.pendingQuestions;
      extractionMethod = parsed.frontmatter.extractionMethod;
      reviewStatus = parsed.frontmatter.reviewStatus;
      domain = parsed.frontmatter.domain ?? domain;
    }

    const documentKind: ApiChunkEntry["documentKind"] =
      chk.corpusLayer === "corpus"
        ? "corpus_section"
        : chk.corpusLayer === "project"
          ? "project_doc"
          : "knowledge_topic";

    chunks.push({
      schemaVersion: SCHEMA_VERSION,
      chunkId: chk.chunkId,
      parentUnitId: chk.parentUnitId,
      corpusLayer: chk.corpusLayer,
      documentKind,
      sourceId: chk.sourceId,
      title: chk.title,
      sectionTitle: chk.sectionTitle,
      headingPath: chk.headingPath,
      domain,
      system: inferSystemForDomainOrSection(domain, chk.title, chk.headingPath),
      language,
      chunkIndex: chk.chunkIndex,
      chunkCount: chk.chunkCount,
      tokenEstimate: chk.tokenEstimate,
      charCount: chk.charCount,
      physicalPages: chk.physicalPages,
      printedPages: chk.printedPages,
      containsTable: chk.containsTable,
      containsProcedure: chk.containsProcedure,
      figureIds: chk.figureIds,
      tableIds: chk.tableIds,
      applicability: chk.applicability,
      extractionMethod,
      reviewStatus,
      extractionStatus: chk.extractionStatus,
      verificationStatus: chk.verificationStatus,
      publicationStatus: chk.publicationStatus,
      keywords: chk.keywords,
      excerpt: chk.excerpt,
      bodyMarkdown,
      provenance,
      discrepancies,
      pendingQuestions,
      detectedUnits: extractUnitsFromText(bodyMarkdown),
      markdownUrl: chk.markdownUrl,
      htmlUrl: chk.htmlUrl,
    });
  }

  // 4. Hydrate figures, tables (enriching crop/rows from build-time corpus/<sourceId>/ when profile includes corpus manuals; never shipped at runtime), and pages
  const figures: ApiFigureEntry[] = [];
  const figureById = new Map<string, ApiFigureEntry>();
  for (const fig of rawFigures) {
    if (!isAllowedStatus(fig.publicationStatus) || !isSourceAllowed(fig.sourceId)) continue;
    const parentSec = fig.markdownSectionUrl ? sectionByMdUrl.get(fig.markdownSectionUrl) : undefined;
    let crop: ApiFigureEntry["crop"];
    let sectionId = parentSec?.id;

    if (profileSpec.includeCorpusManuals) {
      const figJsonPath = path.join(repoRoot, "corpus", fig.sourceId, "figures", `${fig.figureId.replace(/:/g, "_")}.json`);
      // Try exact naming or standard fig_source_pXXXX-XX.json
      const figCandidates = [
        figJsonPath,
        path.join(repoRoot, "corpus", fig.sourceId, "figures", `${fig.figureId}.json`),
      ];
      for (const cand of figCandidates) {
        if (fs.existsSync(cand)) {
          const parsedFig = FigureRecordSchema.parse(JSON.parse(await fsp.readFile(cand, "utf8")));
          crop = parsedFig.crop;
          sectionId = parsedFig.sectionId ?? sectionId;
          break;
        }
      }
    }

    const entry: ApiFigureEntry = {
      figureId: fig.figureId,
      sourceId: fig.sourceId,
      physicalPage: fig.physicalPage,
      printedPage: fig.printedPage,
      ...(sectionId ? { sectionId } : {}),
      title: fig.title,
      caption: fig.caption,
      figureKind: fig.figureKind,
      legibilityReview: fig.legibilityReview,
      extractionStatus: fig.extractionStatus,
      verificationStatus: fig.verificationStatus,
      publicationStatus: fig.publicationStatus,
      ...(crop ? { crop } : {}),
      webAssetUrl: fig.webAssetUrl,
      masterAssetUrl: fig.masterAssetUrl,
      ...(parentSec ? { sectionWebUrl: parentSec.webUrl } : {}),
      ...(fig.markdownSectionUrl ? { markdownSectionUrl: fig.markdownSectionUrl } : {}),
    };
    figures.push(entry);
    figureById.set(entry.figureId, entry);
  }

  // Load corpus tables by tableId if corpus manuals are included in profile
  const structuredTablesById = new Map<string, ReturnType<typeof TableRecordSchema.parse>>();
  if (profileSpec.includeCorpusManuals) {
    for (const src of registry.sources) {
      if (!isSourceAllowed(src.sourceId)) continue;
      const tblDir = path.join(repoRoot, "corpus", src.sourceId, "tables");
      if (!fs.existsSync(tblDir)) continue;
      for (const name of (await fsp.readdir(tblDir)).sort()) {
        if (!name.endsWith(".json")) continue;
        const parsed = TableRecordSchema.parse(
          JSON.parse(await fsp.readFile(path.join(tblDir, name), "utf8")),
        );
        if (isAllowedStatus(parsed.publicationStatus)) {
          structuredTablesById.set(parsed.tableId, parsed);
        }
      }
    }
  }

  const tables: ApiTableEntry[] = [];
  for (const tbl of rawTables) {
    if (!isAllowedStatus(tbl.publicationStatus) || !isSourceAllowed(tbl.sourceId)) continue;
    const parentSec = tbl.markdownSectionUrl ? sectionByMdUrl.get(tbl.markdownSectionUrl) : undefined;
    const refFig = figureById.get(tbl.visualReferenceFigureId);
    const full = structuredTablesById.get(tbl.tableId);
    const entry: ApiTableEntry = {
      tableId: tbl.tableId,
      sourceId: tbl.sourceId,
      physicalPage: tbl.physicalPage,
      printedPage: tbl.printedPage,
      ...(full?.sectionId ?? parentSec?.id ? { sectionId: full?.sectionId ?? parentSec?.id } : {}),
      title: tbl.title,
      visualReferenceFigureId: tbl.visualReferenceFigureId,
      rowCount: tbl.rowCount,
      columnCount: tbl.columnCount,
      columns: full?.columns ?? [],
      rows: full?.rows ?? [],
      units: full?.units ?? [],
      extractionMethod: tbl.extractionMethod,
      reviewStatus: tbl.reviewStatus,
      extractionStatus: tbl.extractionStatus,
      verificationStatus: tbl.verificationStatus,
      reconstructionQuality: tbl.reconstructionQuality,
      ...(full?.qualityMetrics ? { qualityMetrics: full.qualityMetrics } : {}),
      warnings: full?.warnings ?? [],
      publicationStatus: tbl.publicationStatus,
      visualFigureWebUrl: tbl.visualFigureUrl ?? refFig?.webAssetUrl,
      visualFigureMasterUrl: refFig?.masterAssetUrl,
      ...(parentSec ? { sectionWebUrl: parentSec.webUrl } : {}),
      ...(tbl.markdownSectionUrl ? { markdownSectionUrl: tbl.markdownSectionUrl } : {}),
    };
    tables.push(entry);
  }

  // Hydrate pages map (index pages.jsonl + page figureIds/tableIds if available)
  const pageFigIds = new Map<string, Set<string>>();
  const pageTblIds = new Map<string, Set<string>>();
  for (const fig of figures) {
    const key = `${fig.sourceId}:${fig.physicalPage}`;
    const set = pageFigIds.get(key) ?? new Set<string>();
    set.add(fig.figureId);
    pageFigIds.set(key, set);
  }
  for (const tbl of tables) {
    const key = `${tbl.sourceId}:${tbl.physicalPage}`;
    const set = pageTblIds.get(key) ?? new Set<string>();
    set.add(tbl.tableId);
    pageTblIds.set(key, set);
  }

  const pages: ApiPageEntry[] = [];
  if (profileSpec.includeCorpusManuals) {
    for (const pg of rawPages) {
      if (!isSourceAllowed(pg.sourceId)) continue;
      const src = registry.sources.find((s) => s.sourceId === pg.sourceId)!;
      if (!isAllowedStatus(src.publicationStatus)) continue;
      const parentSec = pg.sectionId
        ? sectionById.get(pg.sectionId)
        : pg.markdownSectionUrl
          ? sectionByMdUrl.get(pg.markdownSectionUrl)
          : undefined;
      const key = `${pg.sourceId}:${pg.physicalPage}`;
      pages.push({
        pageId: pg.pageId,
        sourceId: pg.sourceId,
        physicalPage: pg.physicalPage,
        printedPage: pg.printedPage,
        ...(pg.chapterId ? { chapterId: pg.chapterId } : {}),
        ...(pg.sectionId ? { sectionId: pg.sectionId } : {}),
        contentType: pg.contentType,
        extractionMethod: pg.extractionMethod,
        reviewStatus: pg.reviewStatus,
        extractionStatus: pg.extractionStatus,
        verificationStatus: pg.verificationStatus,
        publicationStatus: src.publicationStatus,
        ocrMeanConfidence: pg.ocrMeanConfidence,
        anomalies: pg.anomalies,
        figureIds: [...(pageFigIds.get(key) ?? [])].sort(),
        tableIds: [...(pageTblIds.get(key) ?? [])].sort(),
        ...(pg.pageWebUrl ? { pageWebUrl: pg.pageWebUrl } : {}),
        ...(pg.pageMasterUrl ? { pageMasterUrl: pg.pageMasterUrl } : {}),
        ...(parentSec ? { sectionWebUrl: `${parentSec.webUrl}#page-p${String(pg.physicalPage).padStart(4, "0")}` } : {}),
        ...(pg.markdownSectionUrl ? { markdownSectionUrl: pg.markdownSectionUrl } : {}),
      });
    }
  }

  // 5. Build sources catalog filtered strictly to profile access policy
  const sources: ApiSourceEntry[] = registry.sources
    .filter((s) => isSourceAllowed(s.sourceId))
    .map((s) => {
      const doc = docBySourceId.get(s.sourceId);
      return {
        sourceId: s.sourceId,
        sourceUrn: s.sourceUrn,
        title: s.title,
        edition: s.edition,
        publisher: s.publisher,
        publicationDate: s.publicationDate,
        languages: s.languages,
        applicability: s.applicability,
        publicationStatus: s.publicationStatus,
        copyrightNotes: s.copyrightNotes,
        pageCount: s.pageCount,
        sectionCount: doc?.sectionCount ?? sections.filter((sec) => sec.sourceId === s.sourceId).length,
        figureCount: figures.filter((f) => f.sourceId === s.sourceId).length,
        tableCount: tables.filter((t) => t.sourceId === s.sourceId).length,
        ...(doc ? { webUrl: doc.webUrl, markdownUrl: doc.markdownUrl } : {}),
        ...(s.notes ? { notes: s.notes } : {}),
      };
    });

  // 6. Strict zero-leak assertion for public-only profiles
  const isStrictPublicProfile =
    !profileSpec.includeCorpusManuals ||
    profileSpec.allowedPublicationStatuses.every((st) => st === "public");

  if (isStrictPublicProfile) {
    if (sources.some((s) => s.publicationStatus !== "public")) {
      throw new Error("PRIVACY VIOLATION: Non-public source included in public API bundle.");
    }
    if (pages.length > 0 || figures.some((f) => f.publicationStatus !== "public") || tables.some((t) => t.publicationStatus !== "public")) {
      throw new Error("PRIVACY VIOLATION: Non-public pages/figures/tables leaked into public API bundle.");
    }
    if (chunks.some((c) => c.publicationStatus !== "public" || c.corpusLayer === "corpus")) {
      throw new Error("PRIVACY VIOLATION: Private corpus chunk leaked into public API bundle.");
    }
    if (
      technicalRecords.some(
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
      throw new Error("PRIVACY VIOLATION: Private technical asset leaked into public API bundle.");
    }
  }

  // 7. Precompute BM25 inverted indices at build time
  const techBuildDocs = technicalRecords.map(technicalRecordToBuildableDoc);
  const chunkBuildDocs = chunks.map(chunkEntryToBuildableDoc);
  const sectionBuildDocs = sections.map((s) =>
    sectionEntryToBuildableDoc(s, sectionBodiesById.get(s.id) ?? s.summary ?? s.title),
  );

  const indices: RetrievalBundle["indices"] = {
    hybrid: buildPrecomputedIndex([...techBuildDocs, ...chunkBuildDocs]),
    sections: buildPrecomputedIndex(sectionBuildDocs),
  };

  const payload = {
    releaseId,
    sources,
    documents,
    sections,
    chunks,
    technicalRecords,
    pages,
    figures,
    tables,
    indices,
  };
  const payloadSha256 = computeBundlePayloadSha256(payload);
  const overridesCount = fs.existsSync(path.join(webDir, "overrides"))
    ? relManifest.counts.overridesApplied
    : 0;

  const hasRestrictedSources =
    sources.some((s) => s.publicationStatus !== "public") ||
    chunks.some((c) => c.publicationStatus !== "public") ||
    figures.some((f) => f.publicationStatus !== "public") ||
    pages.length > 0;

  const provisionalManifest: RetrievalBundleManifest = RetrievalBundleManifestSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    bundleFormatVersion: "1.0.0",
    releaseId,
    createdAt: options.createdAt ?? relManifest.createdAt,
    profile: relManifest.profile,
    editionKind: relManifest.editionKind,
    environment: relManifest.environment,
    indexingPolicy: relManifest.indexingPolicy,
    accessRecommendation:
      profileSpec.accessRecommendation ??
      (hasRestrictedSources ? "authenticated_or_authorized" : "open_public"),
    hasRestrictedSources,
    allowedPublicationStatuses: profileSpec.allowedPublicationStatuses,
    urls: {
      siteUrl: relManifest.urls.siteUrl,
      mediaBaseUrl: relManifest.urls.mediaBaseUrl,
      ...(options.apiUrl ? { apiUrl: options.apiUrl } : {}),
    },
    gitCommitSha: relManifest.git.commitSha,
    contractVersions: relManifest.contractVersions,
    webArtifactsHash: relManifest.webArtifactsHash,
    mediaArtifactsHash: relManifest.mediaArtifactsHash,
    bundleSha256: payloadSha256,
    bundleSizeBytes: 0,
    sourceIds: sources.map((s) => s.sourceId),
    counts: {
      sources: sources.length,
      documents: documents.length,
      sections: sections.length,
      chunks: chunks.length,
      technicalRecords: technicalRecords.length,
      pages: pages.length,
      figures: figures.length,
      tables: tables.length,
      overrides: overridesCount,
      indexedTerms: Object.keys(indices.hybrid.postings).length,
      postings: Object.values(indices.hybrid.postings).reduce((acc, arr) => acc + arr.length, 0),
    },
  });

  const bundle: RetrievalBundle = RetrievalBundleSchema.parse({
    manifest: provisionalManifest,
    ...payload,
  });

  const bundleDir = options.outDir ?? path.join(getApiBundlesRoot(repoRoot), releaseId);
  await fsp.mkdir(bundleDir, { recursive: true });

  const bundleJsonText = JSON.stringify(bundle);
  const bundleJsonBuf = Buffer.from(bundleJsonText, "utf8");
  const bundleGzipBuf = zlib.gzipSync(bundleJsonBuf, { level: 9 });
  const fileSha256 = crypto.createHash("sha256").update(bundleJsonBuf).digest("hex");

  const finalManifest: RetrievalBundleManifest = RetrievalBundleManifestSchema.parse({
    ...provisionalManifest,
    bundleSizeBytes: bundleJsonBuf.length,
    bundleGzipSizeBytes: bundleGzipBuf.length,
  });

  const bundleJsonPath = path.join(bundleDir, "retrieval-bundle.json");
  const bundleGzipPath = path.join(bundleDir, "retrieval-bundle.json.gz");
  const bundleManifestPath = path.join(bundleDir, "retrieval-bundle-manifest.json");
  const bundleShaPath = path.join(bundleDir, "retrieval-bundle.json.sha256");

  await writeFileAtomic(bundleJsonPath, bundleJsonText);
  await fsp.writeFile(bundleGzipPath, bundleGzipBuf);
  await writeFileAtomic(bundleShaPath, `${fileSha256}  retrieval-bundle.json\n`);
  await writeJsonAtomic(bundleManifestPath, finalManifest);

  return {
    releaseId,
    bundleDir,
    bundleJsonPath,
    bundleGzipPath,
    bundleManifestPath,
    manifest: finalManifest,
  };
}
