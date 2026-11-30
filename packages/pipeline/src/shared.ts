import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import {
  InventoryManifestSchema,
  SourceRegistrySchema,
  padPageNumber,
  type InventoryManifest,
  type InventorySourceEntry,
  type SourceRecord,
  type SourceRegistry,
} from "@probe/core";
import {
  DEFAULT_REPO_ROOT,
  diagnoseEnvironment,
} from "./adapters/tool-resolver.js";

export interface StageSelectionOptions {
  repoRoot?: string;
  sourceIds?: string[];
  chapter?: string;
  pages?: number[];
  concurrency?: number;
  dryRun?: boolean;
  force?: boolean;
  resume?: boolean;
  signal?: AbortSignal;
}

export interface StageRunSummary {
  stage: string;
  sourceId: string;
  totalItems: number;
  processedItems: number;
  skippedCachedItems: number;
  failedItems: number;
  durationMs: number;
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
): number[] {
  const list =
    explicitPages && explicitPages.length > 0
      ? explicitPages
      : inventoryEntry && inventoryEntry.pilotSamplePages.length > 0
        ? inventoryEntry.pilotSamplePages.map((p) => p.page)
        : [1];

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
): Promise<string> {
  const diag = await diagnoseEnvironment(repoRoot);
  const parts = [
    `qpdf=${diag.tools.qpdf.version ?? "missing"}`,
    `poppler=${diag.tools.pdfinfo.version ?? "missing"}`,
    `tesseract=${diag.tools.tesseract.version ?? "missing"}`,
    `langs=${diag.tesseractLanguages.join(",")}`,
  ];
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
    figuresDir: path.join(base, "figures"),
    figureAssetsDir: path.join(base, "figures", "assets"),
    tablesDir: path.join(base, "tables"),
    sectionsDir: path.join(base, "sections"),
    pageJson: (page: number) => path.join(base, "pages", `p${padPageNumber(page)}.json`),
    pageMasterPng: (page: number) =>
      path.join(base, "pages", `p${padPageNumber(page)}.master.png`),
    rawExtractJson: (page: number) =>
      path.join(base, "raw", `p${padPageNumber(page)}.extract.json`),
    rawOcrBase: (page: number) =>
      path.join(base, "raw", `p${padPageNumber(page)}.ocr`),
  };
}
