import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import {
  ExportProfilesConfigSchema,
  InventoryManifestSchema,
  SourceRegistrySchema,
  padPageNumber,
  type ExportProfilesConfig,
  type InventoryManifest,
  type InventorySourceEntry,
  type ReviewStatusSchema,
  type SourceRecord,
  type SourceRegistry,
} from "@probe/core";
import type { z } from "zod";
import {
  DEFAULT_REPO_ROOT,
  diagnoseEnvironment,
} from "./adapters/tool-resolver.js";

export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

/**
 * Explicit stage algorithm versions included in checkpoint fingerprints so any
 * parser/layout/OCR change automatically invalidates affected checkpoints.
 */
export const PIPELINE_STAGE_VERSIONS = {
  inventory: "2.0.0",
  segment: "2.1.0",
  extract: "2.0.0",
  ocr: "2.1.0",
  figures: "2.2.0",
  convert: "2.3.0",
  index: "2.1.0",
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
  columns?: string[];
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
  verifiedNotes?: string[];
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
  const parsed = JSON.parse(await fsp.readFile(abs, "utf8")) as TableOverrideSpec;
  return {
    override: parsed,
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
  const parsed = JSON.parse(await fsp.readFile(abs, "utf8")) as PageOverrideSpec;
  return {
    override: parsed,
    relativePath: path.relative(repoRoot, abs).replace(/\\/g, "/"),
  };
}
