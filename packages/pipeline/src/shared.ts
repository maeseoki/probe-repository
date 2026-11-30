import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import {
  DeclarativeOverrideSchema,
  ExportProfilesConfigSchema,
  InventoryManifestSchema,
  SourceRegistrySchema,
  padPageNumber,
  type ExtractionMethodSchema,
  type ExtractionStatus,
  type ExportProfilesConfig,
  type InventoryManifest,
  type InventorySourceEntry,
  type ReviewStatusSchema,
  type SourceRecord,
  type SourceRegistry,
  type VerificationStatus,
} from "@probe/core";
import type { z } from "zod";
import type { FigureKind } from "./adapters/sharp.adapter.js";
import {
  DEFAULT_REPO_ROOT,
  diagnoseEnvironment,
} from "./adapters/tool-resolver.js";

export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;
export type ExtractionMethod = z.infer<typeof ExtractionMethodSchema>;

/**
 * Explicit stage algorithm versions included in checkpoint fingerprints so any
 * parser/layout/OCR change automatically invalidates affected checkpoints.
 */
export const PIPELINE_STAGE_VERSIONS = {
  inventory: "2.0.0",
  segment: "2.1.0",
  extract: "2.0.0",
  ocr: "2.1.0",
  figures: "3.1.0",
  convert: "3.1.0",
  index: "3.0.0",
} as const;

export interface StageSelectionOptions {
  repoRoot?: string;
  sourceIds?: string[];
  chapter?: string;
  pages?: number[];
  fullMode?: boolean;
  batchSize?: number;
  concurrency?: number;
  dryRun?: boolean;
  force?: boolean;
  resume?: boolean;
  signal?: AbortSignal;
}

export interface StageErrorItem {
  item: string;
  message: string;
}

export interface StageRunSummary {
  stage: string;
  sourceId: string;
  totalItems: number;
  processedItems: number;
  skippedCachedItems: number;
  failedItems: number;
  durationMs: number;
  errors?: StageErrorItem[];
  notes?: string;
}

export interface TableOverrideSpec {
  tableId: string;
  verifiedBy: string;
  verifiedAt: string;
  evidenceFigureId?: string;
  reviewStatus?: ReviewStatus;
  validationStatus?: VerificationStatus;
  extractionStatus?: ExtractionStatus;
  reviewerType?: "human" | "multimodal_agent" | "pipeline_heuristic";
  suppress?: boolean;
  title?: string;
  columns?: string[];
  rows?: string[][];
  rowPatches?: Array<{
    matchIncludes: string;
    row: string[];
  }>;
  notes?: string;
}

export interface PageOverrideSpec {
  pageId: string;
  verifiedBy: string;
  verifiedAt: string;
  printedPage?: string;
  printedPageConfidence?: "verified" | "inferred" | "unknown";
  reviewStatus?: ReviewStatus;
  validationStatus?: VerificationStatus;
  extractionStatus?: ExtractionStatus;
  reviewerType?: "human" | "multimodal_agent" | "pipeline_heuristic";
  verifiedNotes?: string[];
  anomalies?: string[];
  markdown?: string;
  pendingUncertainties?: string[];
}

export interface FigureOverrideSpec {
  figureId: string;
  verifiedBy: string;
  verifiedAt: string;
  suppress?: boolean;
  title?: string;
  caption?: string;
  figureKind?: FigureKind;
  isTableVisual?: boolean;
  tableTitle?: string;
  reviewStatus?: ReviewStatus;
  validationStatus?: VerificationStatus;
  extractionStatus?: ExtractionStatus;
  reviewerType?: "human" | "multimodal_agent" | "pipeline_heuristic";
  notes?: string;
}

export async function loadSourceRegistry(
  repoRoot: string = DEFAULT_REPO_ROOT,
): Promise<SourceRegistry> {
  const regPath = path.join(repoRoot, "sources", "registry.yaml");
  const raw = await fsp.readFile(regPath, "utf8");
  return SourceRegistrySchema.parse(YAML.parse(raw));
}

export async function loadInventoryManifest(
  repoRoot: string = DEFAULT_REPO_ROOT,
): Promise<InventoryManifest | null> {
  const invPath = path.join(repoRoot, "reports", "inventory.json");
  if (!fs.existsSync(invPath)) return null;
  const raw = JSON.parse(await fsp.readFile(invPath, "utf8"));
  return InventoryManifestSchema.parse(raw);
}

export async function loadExportProfilesConfig(
  repoRoot: string = DEFAULT_REPO_ROOT,
): Promise<ExportProfilesConfig> {
  const cfgPath = path.join(repoRoot, "sources", "export-profiles.yaml");
  if (!fs.existsSync(cfgPath)) {
    return ExportProfilesConfigSchema.parse({
      schemaVersion: "1.0.0",
      defaultProfile: "public",
      profiles: {
        public: {
          description: "Default safe public profile",
          allowedPublicationStatuses: ["public"],
          includeCorpusManuals: false,
          includeKnowledge: true,
          includeProjects: true,
          excludeSourceIds: [],
          excludeTags: ["personal_note", "do_not_publish"],
          excludeDomains: [],
          mediaBaseUrl: "",
          allowBibliographicCitationsToExcludedSources: true,
        },
        private: {
          description: "Default full private profile",
          allowedPublicationStatuses: ["public", "private_only", "restricted_unknown"],
          includeCorpusManuals: true,
          includeKnowledge: true,
          includeProjects: true,
          excludeSourceIds: [],
          excludeTags: ["do_not_publish"],
          excludeDomains: [],
          mediaBaseUrl: "",
          allowBibliographicCitationsToExcludedSources: true,
        },
      },
    });
  }
  const raw = YAML.parse(await fsp.readFile(cfgPath, "utf8"));
  return ExportProfilesConfigSchema.parse(raw);
}

export function selectSources(
  registry: SourceRegistry,
  sourceIds?: string[],
): SourceRecord[] {
  if (!sourceIds || sourceIds.length === 0) {
    return registry.sources;
  }
  const wanted = new Set(sourceIds);
  const selected = registry.sources.filter((s) => wanted.has(s.sourceId));
  if (selected.length === 0) {
    throw new Error(`No matching sources for: ${sourceIds.join(", ")}`);
  }
  return selected;
}

export function parsePageListArg(raw?: string): number[] | undefined {
  if (!raw || !raw.trim()) return undefined;
  const pages = new Set<number>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const rangeMatch = trimmed.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1]!, 10);
      const end = Number.parseInt(rangeMatch[2]!, 10);
      if (start > end || start < 1) {
        throw new Error(`Invalid page range: ${trimmed}`);
      }
      for (let p = start; p <= end; p++) pages.add(p);
    } else if (/^\d+$/.test(trimmed)) {
      const p = Number.parseInt(trimmed, 10);
      if (p < 1) throw new Error(`Invalid page number: ${trimmed}`);
      pages.add(p);
    } else {
      throw new Error(`Invalid page specification: ${trimmed}`);
    }
  }
  return [...pages].sort((a, b) => a - b);
}

export function resolveTargetPagesForSource(
  source: SourceRecord,
  inventoryEntry: InventorySourceEntry | undefined,
  explicitPages?: number[],
  fullMode?: boolean,
): number[] {
  let list: number[];
  if (explicitPages && explicitPages.length > 0) {
    list = explicitPages;
  } else if (fullMode) {
    list = Array.from({ length: source.pageCount }, (_, i) => i + 1);
  } else if (inventoryEntry && inventoryEntry.pilotSamplePages.length > 0) {
    list = inventoryEntry.pilotSamplePages.map((p) => p.page);
  } else {
    list = [1];
  }

  const valid = [...new Set(list)]
    .filter((p) => p >= 1 && p <= source.pageCount)
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    throw new Error(
      `No valid target pages in range 1..${source.pageCount} for ${source.sourceId}`,
    );
  }
  return valid;
}

export async function computeToolFingerprint(
  repoRoot: string = DEFAULT_REPO_ROOT,
  stage?: keyof typeof PIPELINE_STAGE_VERSIONS,
): Promise<string> {
  const diag = await diagnoseEnvironment(repoRoot);
  const parts = [
    `qpdf=${diag.tools.qpdf.version ?? "missing"}`,
    `poppler=${diag.tools.pdfinfo.version ?? "missing"}`,
    `tesseract=${diag.tools.tesseract.version ?? "missing"}`,
    `langs=${diag.tesseractLanguages.join(",")}`,
  ];
  if (stage) {
    parts.push(`stage=${stage}@${PIPELINE_STAGE_VERSIONS[stage]}`);
  }
  return parts.join("|");
}

export function getCorpusPaths(repoRoot: string, sourceId: string) {
  const base = path.join(repoRoot, "corpus", sourceId);
  return {
    base,
    structureJson: path.join(base, "structure.json"),
    segmentsDir: path.join(base, "segments"),
    rawDir: path.join(base, "raw"),
    pagesDir: path.join(base, "pages"),
    pagesWebDir: path.join(base, "pages", "web"),
    figuresDir: path.join(base, "figures"),
    figureAssetsDir: path.join(base, "figures", "assets"),
    tablesDir: path.join(base, "tables"),
    sectionsDir: path.join(base, "sections"),
    pageJson: (page: number) => path.join(base, "pages", `p${padPageNumber(page)}.json`),
    pageMasterPng: (page: number) =>
      path.join(base, "pages", `p${padPageNumber(page)}.master.png`),
    pageWebWebp: (page: number) =>
      path.join(base, "pages", "web", `p${padPageNumber(page)}.web.webp`),
    rawExtractJson: (page: number) =>
      path.join(base, "raw", `p${padPageNumber(page)}.extract.json`),
    rawOcrBase: (page: number) =>
      path.join(base, "raw", `p${padPageNumber(page)}.ocr`),
  };
}

function normalizeTableOverride(raw: Record<string, unknown>): TableOverrideSpec {
  const parsed = DeclarativeOverrideSchema.safeParse(raw);
  if (parsed.success) {
    const d = parsed.data;
    const cc = d.correctedContent;
    const rev = d.crossCheck
      ? `${d.reviewer.id} + ${d.crossCheck.checkedBy}`
      : d.reviewer.id;
    return {
      tableId: d.targetId,
      verifiedBy: rev,
      verifiedAt: d.crossCheck?.timestamp ?? d.reviewer.timestamp,
      evidenceFigureId: typeof cc.evidenceFigureId === "string" ? cc.evidenceFigureId : undefined,
      reviewStatus:
        (typeof cc.reviewStatus === "string" ? (cc.reviewStatus as ReviewStatus) : undefined) ??
        (d.validationStatus === "human_verified"
          ? "human_verified"
          : d.validationStatus === "unresolved_illegible"
            ? "illegible_or_damaged"
            : d.validationStatus === "disputed"
              ? "disputed"
              : d.validationStatus === "multi_agent_cross_checked"
                ? "multi_agent_cross_checked"
                : "agent_reviewed"),
      validationStatus: d.validationStatus,
      extractionStatus: d.extractionStatus,
      reviewerType: d.reviewer.reviewerType,
      suppress: d.suppress,
      title: typeof cc.title === "string" ? cc.title : undefined,
      columns: Array.isArray(cc.columns) ? (cc.columns as string[]) : undefined,
      rows: Array.isArray(cc.rows) ? (cc.rows as string[][]) : undefined,
      rowPatches: Array.isArray(cc.rowPatches)
        ? (cc.rowPatches as TableOverrideSpec["rowPatches"])
        : undefined,
      notes: typeof cc.notes === "string" ? cc.notes : d.correctionReason,
    };
  }
  return raw as unknown as TableOverrideSpec;
}

function normalizePageOverride(raw: Record<string, unknown>): PageOverrideSpec {
  const parsed = DeclarativeOverrideSchema.safeParse(raw);
  if (parsed.success) {
    const d = parsed.data;
    const cc = d.correctedContent;
    const rev = d.crossCheck
      ? `${d.reviewer.id} + ${d.crossCheck.checkedBy}`
      : d.reviewer.id;
    return {
      pageId: d.targetId,
      verifiedBy: rev,
      verifiedAt: d.crossCheck?.timestamp ?? d.reviewer.timestamp,
      printedPage:
        typeof cc.printedPage === "string"
          ? cc.printedPage
          : d.printedPage,
      printedPageConfidence:
        (cc.printedPageConfidence as PageOverrideSpec["printedPageConfidence"]) ??
        (d.printedPage ? "verified" : undefined),
      reviewStatus:
        (typeof cc.reviewStatus === "string" ? (cc.reviewStatus as ReviewStatus) : undefined) ??
        (d.validationStatus === "human_verified"
          ? "human_verified"
          : d.validationStatus === "unresolved_illegible"
            ? "illegible_or_damaged"
            : d.validationStatus === "disputed"
              ? "disputed"
              : d.validationStatus === "multi_agent_cross_checked"
                ? "multi_agent_cross_checked"
                : "agent_reviewed"),
      validationStatus: d.validationStatus,
      extractionStatus: d.extractionStatus,
      reviewerType: d.reviewer.reviewerType,
      verifiedNotes: Array.isArray(cc.verifiedNotes)
        ? (cc.verifiedNotes as string[])
        : d.correctionReason
          ? [d.correctionReason]
          : undefined,
      anomalies: Array.isArray(cc.anomalies) ? (cc.anomalies as string[]) : undefined,
      markdown: typeof cc.markdown === "string" ? cc.markdown : undefined,
      pendingUncertainties: d.pendingUncertainties,
    };
  }
  return raw as unknown as PageOverrideSpec;
}

function normalizeFigureOverride(raw: Record<string, unknown>): FigureOverrideSpec {
  const parsed = DeclarativeOverrideSchema.safeParse(raw);
  if (parsed.success) {
    const d = parsed.data;
    const cc = d.correctedContent;
    const rev = d.crossCheck
      ? `${d.reviewer.id} + ${d.crossCheck.checkedBy}`
      : d.reviewer.id;
    return {
      figureId: d.targetId,
      verifiedBy: rev,
      verifiedAt: d.crossCheck?.timestamp ?? d.reviewer.timestamp,
      suppress: d.suppress,
      title: typeof cc.title === "string" ? cc.title : undefined,
      caption: typeof cc.caption === "string" ? cc.caption : undefined,
      figureKind: typeof cc.figureKind === "string" ? (cc.figureKind as FigureKind) : undefined,
      isTableVisual: typeof cc.isTableVisual === "boolean" ? cc.isTableVisual : undefined,
      tableTitle: typeof cc.tableTitle === "string" ? cc.tableTitle : undefined,
      reviewStatus:
        (typeof cc.reviewStatus === "string" ? (cc.reviewStatus as ReviewStatus) : undefined) ??
        (d.validationStatus === "human_verified"
          ? "human_verified"
          : d.validationStatus === "unresolved_illegible"
            ? "illegible_or_damaged"
            : d.validationStatus === "disputed"
              ? "disputed"
              : d.validationStatus === "multi_agent_cross_checked"
                ? "multi_agent_cross_checked"
                : "agent_reviewed"),
      validationStatus: d.validationStatus,
      extractionStatus: d.extractionStatus,
      reviewerType: d.reviewer.reviewerType,
      notes: typeof cc.notes === "string" ? cc.notes : d.correctionReason,
    };
  }
  return raw as unknown as FigureOverrideSpec;
}

export async function loadTableOverride(
  repoRoot: string,
  sourceId: string,
  tableId: string,
): Promise<{ override: TableOverrideSpec; relativePath: string } | null> {
  const safeSlug = tableId.replace(/:/g, "_");
  const abs = path.join(
    repoRoot,
    "overrides",
    sourceId,
    "tables",
    `${safeSlug}.override.json`,
  );
  if (!fs.existsSync(abs)) return null;
  const parsed = JSON.parse(await fsp.readFile(abs, "utf8")) as Record<string, unknown>;
  return {
    override: normalizeTableOverride(parsed),
    relativePath: path.relative(repoRoot, abs).replace(/\\/g, "/"),
  };
}

export async function loadPageOverride(
  repoRoot: string,
  sourceId: string,
  physicalPage: number,
): Promise<{ override: PageOverrideSpec; relativePath: string } | null> {
  const abs = path.join(
    repoRoot,
    "overrides",
    sourceId,
    "pages",
    `p${padPageNumber(physicalPage)}.override.json`,
  );
  if (!fs.existsSync(abs)) return null;
  const parsed = JSON.parse(await fsp.readFile(abs, "utf8")) as Record<string, unknown>;
  return {
    override: normalizePageOverride(parsed),
    relativePath: path.relative(repoRoot, abs).replace(/\\/g, "/"),
  };
}

export async function loadFigureOverride(
  repoRoot: string,
  sourceId: string,
  figureId: string,
): Promise<{ override: FigureOverrideSpec; relativePath: string } | null> {
  const safeSlug = figureId.replace(/:/g, "_");
  const abs = path.join(
    repoRoot,
    "overrides",
    sourceId,
    "figures",
    `${safeSlug}.override.json`,
  );
  if (!fs.existsSync(abs)) return null;
  const parsed = JSON.parse(await fsp.readFile(abs, "utf8")) as Record<string, unknown>;
  return {
    override: normalizeFigureOverride(parsed),
    relativePath: path.relative(repoRoot, abs).replace(/\\/g, "/"),
  };
}

/**
 * Compute a deterministic SHA-256 digest over all live override files matching a
 * specific source and physical page so checkpoint invalidation reacts immediately
 * when any page/table/figure override is created, edited, or deleted.
 */
export async function computeOverridesDigestForPage(
  repoRoot: string,
  sourceId: string,
  physicalPage: number,
): Promise<string> {
  const pageTag = `p${padPageNumber(physicalPage)}`;
  const subdirs = ["pages", "tables", "figures", "specs"];
  const hash = crypto.createHash("sha256");
  const matched: Array<{ rel: string; raw: Buffer }> = [];

  for (const sub of subdirs) {
    const dirAbs = path.join(repoRoot, "overrides", sourceId, sub);
    if (!fs.existsSync(dirAbs)) continue;
    const entries = (await fsp.readdir(dirAbs)).sort();
    for (const entry of entries) {
      if (!entry.endsWith(".override.json")) continue;
      if (!entry.includes(pageTag)) continue;
      const full = path.join(dirAbs, entry);
      const raw = await fsp.readFile(full);
      matched.push({ rel: path.relative(repoRoot, full).replace(/\\/g, "/"), raw });
    }
  }

  if (matched.length === 0) return "no-overrides";
  for (const m of matched) {
    hash.update(m.rel);
    hash.update("\0");
    hash.update(m.raw);
    hash.update("\0");
  }
  return hash.digest("hex");
}

/**
 * Derive orthogonal extractionStatus and verificationStatus from pipeline metadata
 * and any applied override while honoring legacy reviewStatus values cleanly.
 */
export function resolveDualStatuses(options: {
  extractionMethod: ExtractionMethod;
  reviewStatus: ReviewStatus;
  contentType?: string;
  hasOverrideMarkdownOrLayout?: boolean;
  explicitExtractionStatus?: ExtractionStatus;
  explicitVerificationStatus?: VerificationStatus;
}): {
  extractionStatus: ExtractionStatus;
  verificationStatus: VerificationStatus;
} {
  let extractionStatus: ExtractionStatus;
  if (options.explicitExtractionStatus) {
    extractionStatus = options.explicitExtractionStatus;
  } else if (options.contentType === "blank_or_divider") {
    extractionStatus = "blank_or_divider";
  } else if (options.reviewStatus === "illegible_or_damaged") {
    extractionStatus = "illegible_or_damaged";
  } else if (options.reviewStatus === "partially_recovered") {
    extractionStatus = "partially_recovered";
  } else if (options.hasOverrideMarkdownOrLayout) {
    extractionStatus = "layout_reconstructed";
  } else if (options.extractionMethod === "ocr_tesseract") {
    extractionStatus = "ocr_fallback";
  } else {
    extractionStatus = "auto_extracted";
  }

  let verificationStatus: VerificationStatus;
  if (options.explicitVerificationStatus) {
    verificationStatus = options.explicitVerificationStatus;
  } else if (options.reviewStatus === "human_verified") {
    verificationStatus = "human_verified";
  } else if (options.reviewStatus === "multi_agent_cross_checked") {
    verificationStatus = "multi_agent_cross_checked";
  } else if (
    options.reviewStatus === "agent_reviewed" ||
    options.reviewStatus === "reviewed"
  ) {
    verificationStatus = "agent_reviewed";
  } else if (options.reviewStatus === "disputed") {
    verificationStatus = "disputed";
  } else if (options.reviewStatus === "unresolved_illegible") {
    verificationStatus = "unresolved_illegible";
  } else {
    verificationStatus = "unverified";
  }

  return { extractionStatus, verificationStatus };
}
