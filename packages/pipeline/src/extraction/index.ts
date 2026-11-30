import path from "node:path";
import {
  PageRecordSchema,
  SCHEMA_VERSION,
  makePageId,
  padPageNumber,
  type PageRecord,
} from "@probe/core";
import {
  loadOrCreateCheckpoint,
  markCheckpointItem,
  saveCheckpoint,
  shouldSkipCheckpointItem,
} from "../adapters/checkpoint.js";
import {
  runWithConcurrency,
  sha256Buffer,
  writeJsonAtomic,
} from "../adapters/fs-atomic.js";
import { pdfimagesList, pdftotextPageRange } from "../adapters/poppler.adapter.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  computeToolFingerprint,
  getCorpusPaths,
  loadInventoryManifest,
  loadSourceRegistry,
  resolveTargetPagesForSource,
  selectSources,
  type StageErrorItem,
  type StageRunSummary,
  type StageSelectionOptions,
} from "../shared.js";

function parseImageSizeBytes(sizeLabel: string): number | null {
  const m = sizeLabel.trim().match(/^([\d.]+)([KMG]?)$/i);
  if (!m) return null;
  const val = Number.parseFloat(m[1]!);
  const unit = (m[2] ?? "").toUpperCase();
  if (!Number.isFinite(val)) return null;
  if (unit === "K") return Math.round(val * 1024);
  if (unit === "M") return Math.round(val * 1024 * 1024);
  if (unit === "G") return Math.round(val * 1024 * 1024 * 1024);
  return Math.round(val);
}

export async function runExtraction(
  options: StageSelectionOptions = {},
): Promise<StageRunSummary[]> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const inventory = await loadInventoryManifest(repoRoot);
  const sources = selectSources(registry, options.sourceIds);
  const toolFingerprint = await computeToolFingerprint(repoRoot, "extract");
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const summaries: StageRunSummary[] = [];

  for (const source of sources) {
    const startedAt = performance.now();
    const paths = getCorpusPaths(repoRoot, source.sourceId);
    const pdfPath = path.join(repoRoot, source.relativePath);
    const invEntry = inventory?.sources.find((s) => s.sourceId === source.sourceId);
    const targetPages = resolveTargetPagesForSource(
      source,
      invEntry,
      options.pages,
      options.fullMode,
    );

    const cp = await loadOrCreateCheckpoint({
      repoRoot,
      sourceId: source.sourceId,
      stage: "extract",
      sourceSha256: source.sha256,
      toolVersionFingerprint: toolFingerprint,
    });

    let processedItems = 0;
    let skippedCachedItems = 0;
    let failedItems = 0;
    const errors: StageErrorItem[] = [];

    await runWithConcurrency(targetPages, concurrency, async (page) => {
      if (options.signal?.aborted) return;

      const pageKey = `p${padPageNumber(page)}`;
      const pageJsonPath = paths.pageJson(page);
      const rawExtractPath = paths.rawExtractJson(page);
      const outRel = [
        path.relative(repoRoot, pageJsonPath).replace(/\\/g, "/"),
        path.relative(repoRoot, rawExtractPath).replace(/\\/g, "/"),
      ];
      const inputHash = sha256Buffer(`${source.sha256}:extract:${pageKey}`);

      if (
        shouldSkipCheckpointItem(cp, pageKey, inputHash, repoRoot, Boolean(options.force))
      ) {
        skippedCachedItems++;
        return;
      }

      if (options.dryRun) {
        processedItems++;
        return;
      }

      try {
        const [rawText, images] = await Promise.all([
          pdftotextPageRange(pdfPath, page, page, {
            layout: true,
            repoRoot,
            signal: options.signal,
          }),
          pdfimagesList(pdfPath, page, page, repoRoot),
        ]);

        const nonWhitespaceChars = rawText.replace(/\s+/g, "").length;
        const pilotMeta = invEntry?.pilotSamplePages.find((p) => p.page === page);
        const categories = pilotMeta?.categories ?? [];
        const imgBytes = images.reduce(
          (sum, img) => sum + (parseImageSizeBytes(img.size) ?? 0),
          0,
        );
        const primaryImg = images[0];

        const isBlankCandidate =
          categories.includes("blank_or_divider") ||
          (source.sourceId === "ford-workshop-es" &&
            nonWhitespaceChars === 0 &&
            imgBytes > 0 &&
            imgBytes < 58000);

        const anomalies: string[] = [];
        const warnings: string[] = [];

        const hasEmptyFontAnomaly =
          invEntry?.anomalies.some(
            (a) => a.page === page && a.kind === "empty_font_layer",
          ) ?? false;
        if (hasEmptyFontAnomaly) {
          anomalies.push("empty_font_layer");
          warnings.push(
            "PDF page declares /Font layer containing only whitespace tokens; OCR required.",
          );
        }

        if (isBlankCandidate) {
          anomalies.push("blank_duplex");
          warnings.push("Candidate duplex blank or divider page; verified by ink check in OCR stage.");
        }

        if (source.sourceId === "haynes" && primaryImg && primaryImg.height < 1100) {
          anomalies.push("partial_crop");
          warnings.push(
            `Partial-height scanned image (${primaryImg.width}x${primaryImg.height} px) inside synthetic MediaBox.`,
          );
        }

        if (source.sourceId === "haynes" && page >= 279 && page <= 335) {
          anomalies.push("dense_schematic");
        }
        if (source.sourceId === "ford-training-es" && page === 60) {
          anomalies.push("dense_schematic");
        }
        if (source.sourceId === "haynes" && page === 320) {
          anomalies.push("handwritten_markings");
        }

        let contentType: PageRecord["contentType"] = "scanned_text";
        if (isBlankCandidate) contentType = "blank_or_divider";
        else if (
          categories.some((c) => c.includes("schematic")) ||
          (source.sourceId === "haynes" && page >= 279 && page <= 335) ||
          (source.sourceId === "ford-training-es" && page === 60)
        ) {
          contentType = "schematic";
        } else if (categories.some((c) => c.includes("table"))) {
          contentType = "table";
        } else if (categories.some((c) => c.includes("photograph"))) {
          contentType = "photograph";
        } else if (categories.some((c) => c.includes("diagram") || c.includes("pinout"))) {
          contentType = "diagram";
        } else if (nonWhitespaceChars >= 40 && images.length > 0) {
          contentType = "mixed";
        } else if (nonWhitespaceChars >= 40) {
          contentType = "digital_text";
        }

        const ocrRequired = !isBlankCandidate && nonWhitespaceChars < 40;

        const rawPayload = {
          page,
          extractedAt: new Date().toISOString(),
          digitalText: rawText,
          nonWhitespaceChars,
          images,
        };

        let printedPage = pilotMeta?.printedPage ?? "unknown";
        let printedPageConfidence: "verified" | "inferred" | "unknown" =
          printedPage === "unknown" ? "unknown" : "verified";

        if (source.sourceId === "ford-training-es" && printedPage === "unknown") {
          if (page === 1) {
            printedPage = "cover";
            printedPageConfidence = "verified";
          } else if (page === 2 || page === 59) {
            printedPage = "unnumbered";
            printedPageConfidence = "verified";
          } else if (page === 99) {
            printedPage = "legal_colophon";
            printedPageConfidence = "verified";
          } else if (page >= 3 && page <= 58) {
            printedPage = String(page - 2);
            printedPageConfidence = "inferred";
          } else if (page >= 60 && page <= 98) {
            printedPage = String(page - 3);
            printedPageConfidence = "inferred";
          }
        }

        const pageRecord: PageRecord = PageRecordSchema.parse({
          schemaVersion: SCHEMA_VERSION,
          pageId: makePageId(source.sourceId, page),
          sourceId: source.sourceId,
          physicalPage: page,
          printedPage,
          printedPageConfidence,
          contentType,
          extractionMethod: ocrRequired ? "ocr_tesseract" : "digital_pdf",
          ocrRequired,
          ocrMeanConfidence: null,
          textLength: nonWhitespaceChars,
          rawDigitalTextPath: path.relative(repoRoot, rawExtractPath).replace(/\\/g, "/"),
          pageWidthPx: primaryImg?.width,
          pageHeightPx: primaryImg?.height,
          figureIds: [],
          tableIds: [],
          reviewStatus: "unreviewed",
          anomalies,
          visualFallbackPreserved: false,
          warnings,
        });

        await writeJsonAtomic(rawExtractPath, rawPayload);
        await writeJsonAtomic(pageJsonPath, pageRecord);

        markCheckpointItem(cp, pageKey, "completed", inputHash, outRel);
        processedItems++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push({ item: pageKey, message: msg });
        markCheckpointItem(cp, pageKey, "failed", inputHash, outRel, msg);
        failedItems++;
      }
    });

    if (!options.dryRun) {
      await saveCheckpoint(repoRoot, cp);
    }

    summaries.push({
      stage: "extract",
      sourceId: source.sourceId,
      totalItems: targetPages.length,
      processedItems,
      skippedCachedItems,
      failedItems,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      ...(errors.length > 0 ? { errors } : {}),
    });
  }

  return summaries;
}
