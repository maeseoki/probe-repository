import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  PageRecordSchema,
  padPageNumber,
  type PageRecord,
  type ReviewStatusSchema,
  type SourceRecord,
} from "@probe/core";
import type { z } from "zod";
import {
  loadOrCreateCheckpoint,
  markCheckpointItem,
  saveCheckpoint,
  shouldSkipCheckpointItem,
} from "../adapters/checkpoint.js";
import {
  runWithConcurrency,
  sha256Buffer,
  sha256File,
  writeJsonAtomic,
} from "../adapters/fs-atomic.js";
import { pdfimagesExtractBatchPng } from "../adapters/poppler.adapter.js";
import {
  generatePageWebDerivative,
  inspectImage,
  measureCentralInkRatio,
} from "../adapters/sharp.adapter.js";
import {
  detectTesseractOrientation,
  runTesseractOcr,
} from "../adapters/tesseract.adapter.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  computeOverridesDigestForPage,
  computeToolFingerprint,
  getCorpusPaths,
  inspectOverrideApprovals,
  loadInventoryManifest,
  loadPageOverride,
  loadSourceRegistry,
  resolveDualStatuses,
  resolveTargetPagesForSource,
  selectSources,
  type OverrideApprovalsIndex,
  type StageErrorItem,
  type StageRunSummary,
  type StageSelectionOptions,
} from "../shared.js";

type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

const WORKSHOP_HIGH_RES_OCR_PAGES = new Set([544, 1350, 1450, 1465, 1490, 1491, 1492, 1493]);

function classifyReviewStatus(options: {
  isBlank: boolean;
  meanConfidence: number | null;
  textLen: number;
  contentType: PageRecord["contentType"];
  anomalies: string[];
}): ReviewStatus {
  if (options.isBlank) {
    return "auto_extracted";
  }
  if (
    options.anomalies.includes("handwritten_markings") ||
    options.anomalies.includes("partial_crop") ||
    (options.meanConfidence !== null && options.meanConfidence < 45 && options.textLen > 20)
  ) {
    return "illegible_or_damaged";
  }
  if (
    options.contentType === "schematic" ||
    options.contentType === "table" ||
    options.anomalies.includes("dense_schematic") ||
    (options.meanConfidence !== null && options.meanConfidence < 75)
  ) {
    return "partially_recovered";
  }
  return "auto_extracted";
}

function groupIntoBatches<T>(items: T[], batchSize: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    out.push(items.slice(i, i + batchSize));
  }
  return out;
}

function findContiguousRanges(sortedPages: number[]): Array<{ start: number; end: number }> {
  if (sortedPages.length === 0) return [];
  const ranges: Array<{ start: number; end: number }> = [];
  let start = sortedPages[0]!;
  let prev = start;
  for (let i = 1; i < sortedPages.length; i++) {
    const cur = sortedPages[i]!;
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push({ start, end: prev });
      start = cur;
      prev = cur;
    }
  }
  ranges.push({ start, end: prev });
  return ranges;
}

async function resolveOcrPageCacheInput(options: {
  repoRoot: string;
  source: SourceRecord;
  page: number;
  pageId: string;
  ocrLang: string;
  toolFingerprint: string;
  overrideApprovals: OverrideApprovalsIndex;
}) {
  const pageKey = `p${padPageNumber(options.page)}`;
  const pageOverride = await loadPageOverride(
    options.repoRoot,
    options.source.sourceId,
    options.page,
  );
  const overridesDigest = await computeOverridesDigestForPage(
    options.repoRoot,
    options.source.sourceId,
    options.page,
  );
  const pageHumanApproved = pageOverride
    ? options.overrideApprovals.isPageApproved(
        pageOverride.relativePath,
        options.source.sourceId,
        options.pageId,
        options.page,
      )
    : false;
  const inputHash = sha256Buffer(
    `${options.source.sha256}:ocr:${pageKey}:${options.ocrLang}:${options.toolFingerprint}:${pageOverride?.relativePath ?? "none"}:${overridesDigest}${pageHumanApproved ? ":pgHuman=1" : ""}`,
  );
  return { pageOverride, pageHumanApproved, inputHash };
}

export async function runOcr(
  options: StageSelectionOptions = {},
): Promise<StageRunSummary[]> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const inventory = await loadInventoryManifest(repoRoot);
  const sources = selectSources(registry, options.sourceIds);
  const toolFingerprint = await computeToolFingerprint(repoRoot, "ocr");
  const overrideApprovals = await inspectOverrideApprovals(repoRoot);
  const concurrency = Math.max(1, Math.min(6, options.concurrency ?? 4));
  const batchSize = Math.max(10, options.batchSize ?? 50);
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
    const ocrLang = source.languages.includes("es") ? "spa" : "eng";

    const cp = await loadOrCreateCheckpoint({
      repoRoot,
      sourceId: source.sourceId,
      stage: "ocr",
      sourceSha256: source.sha256,
      toolVersionFingerprint: toolFingerprint,
    });

    const tmpOcrDir = path.join(repoRoot, "workspace", "cache", "ocr-input", source.sourceId);
    await fsp.mkdir(tmpOcrDir, { recursive: true });

    let processedItems = 0;
    let skippedCachedItems = 0;
    let failedItems = 0;
    const errors: StageErrorItem[] = [];

    const batches = groupIntoBatches(targetPages, batchSize);

    for (const batch of batches) {
      if (options.signal?.aborted) break;

      // Filter which pages in this batch actually need work
      const pendingPages: number[] = [];
      const existingByPage = new Map<number, PageRecord>();

      for (const page of batch) {
        const pageKey = `p${padPageNumber(page)}`;
        const pageJsonPath = paths.pageJson(page);
        if (!fs.existsSync(pageJsonPath)) {
          throw new Error(
            `Missing PageRecord ${pageJsonPath}. Run 'extract' stage before 'ocr'.`,
          );
        }
        const rec = PageRecordSchema.parse(
          JSON.parse(await fsp.readFile(pageJsonPath, "utf8")),
        );
        existingByPage.set(page, rec);

        const { pageOverride, pageHumanApproved, inputHash } =
          await resolveOcrPageCacheInput({
            repoRoot,
            source,
            page,
            pageId: rec.pageId,
            ocrLang,
            toolFingerprint,
            overrideApprovals,
          });
        const recClaimsHuman =
          rec.reviewStatus === "human_verified" ||
          rec.verificationStatus === "human_verified";
        const hasValidHumanCache =
          !recClaimsHuman ||
          (pageHumanApproved && rec.overrideApplied === pageOverride?.relativePath);

        if (
          hasValidHumanCache &&
          shouldSkipCheckpointItem(cp, pageKey, inputHash, repoRoot, Boolean(options.force))
        ) {
          skippedCachedItems++;
        } else {
          pendingPages.push(page);
        }
      }

      if (pendingPages.length === 0) continue;

      if (options.dryRun) {
        processedItems += pendingPages.length;
        continue;
      }

      // Batch-extract all missing master PNGs in contiguous ranges (single Poppler spawn per range!)
      const pagesNeedingMaster = pendingPages.filter(
        (p) => options.force || !fs.existsSync(paths.pageMasterPng(p)),
      );
      const contiguousRanges = findContiguousRanges(pagesNeedingMaster);
      for (const range of contiguousRanges) {
        const batchPrefix = path.join(
          tmpOcrDir,
          `batch-${padPageNumber(range.start)}-${padPageNumber(range.end)}`,
        );
        const extractedMap = await pdfimagesExtractBatchPng(
          pdfPath,
          range.start,
          range.end,
          batchPrefix,
          { repoRoot, signal: options.signal },
        );

        for (const [pNum, files] of extractedMap.entries()) {
          const masterOut = paths.pageMasterPng(pNum);
          await fsp.mkdir(path.dirname(masterOut), { recursive: true });
          const primaryFile = files[0];
          if (primaryFile && fs.existsSync(primaryFile)) {
            await fsp.rename(primaryFile, masterOut);
          }
          for (const extra of files.slice(1)) {
            await fsp.rm(extra, { force: true });
          }
        }
      }

      // Run web-derivative generation and Tesseract OCR across pending pages in bounded concurrency
      await runWithConcurrency(pendingPages, concurrency, async (page) => {
        if (options.signal?.aborted) return;

        const pageKey = `p${padPageNumber(page)}`;
        const pageJsonPath = paths.pageJson(page);
        const pageMasterPath = paths.pageMasterPng(page);
        const pageWebPath = paths.pageWebWebp(page);
        const ocrBase = paths.rawOcrBase(page);
        const txtPath = `${ocrBase}.txt`;
        const tsvPath = `${ocrBase}.tsv`;

        const existingRecord = existingByPage.get(page)!;
        const { pageOverride, pageHumanApproved, inputHash } =
          await resolveOcrPageCacheInput({
            repoRoot,
            source,
            page,
            pageId: existingRecord.pageId,
            ocrLang,
            toolFingerprint,
            overrideApprovals,
          });

        try {
          if (!fs.existsSync(pageMasterPath)) {
            throw new Error(`Master page image missing after extraction: ${pageMasterPath}`);
          }

          const [imgStats, masterSha, inkRatio] = await Promise.all([
            inspectImage(pageMasterPath),
            sha256File(pageMasterPath),
            measureCentralInkRatio(pageMasterPath),
          ]);

          const isBlankVerified =
            existingRecord.contentType === "blank_or_divider" && inkRatio < 0.0045;

          // If a suspected blank page actually contains real ink, unmark blank and run OCR
          let effectiveContentType = existingRecord.contentType;
          let ocrRequired = existingRecord.ocrRequired;
          const anomalies = new Set(existingRecord.anomalies);
          const warnings = [...existingRecord.warnings];

          if (existingRecord.contentType === "blank_or_divider" && !isBlankVerified) {
            effectiveContentType = "scanned_text";
            ocrRequired = true;
            anomalies.delete("blank_duplex");
            warnings.push(
              `Small stream page contained central ink ratio ${inkRatio}; OCR enabled automatically.`,
            );
          } else if (inkRatio < 0.0035 && source.sourceId === "ford-workshop-es") {
            effectiveContentType = "blank_or_divider";
            ocrRequired = false;
            anomalies.add("blank_duplex");
          }

          // Generate preserved page-level web derivative for every physical page
          const keepLosslessWeb =
            source.sourceId === "ford-workshop-es" ||
            effectiveContentType === "schematic" ||
            effectiveContentType === "table" ||
            effectiveContentType === "diagram" ||
            anomalies.has("dense_schematic");

          const webDeriv = await generatePageWebDerivative({
            masterPath: pageMasterPath,
            webPath: pageWebPath,
            maxWidthPx: source.sourceId === "ford-workshop-es" ? 2484 : imgStats.width,
            lossless: keepLosslessWeb,
          });

          if (imgStats.isInvertedDarkBackground) {
            anomalies.add("inverted_polarity");
            warnings.push(
              `Detected dark/inverted background on ${pageKey} (meanLuma=${imgStats.meanChannelBrightness}).`,
            );
          }

          const masterRel = path.relative(repoRoot, pageMasterPath).replace(/\\/g, "/");
          const webRel = path.relative(repoRoot, pageWebPath).replace(/\\/g, "/");
          const pageRel = path.relative(repoRoot, pageJsonPath).replace(/\\/g, "/");

          if (!ocrRequired || isBlankVerified) {
            let reviewStatus = pageOverride?.override.reviewStatus ?? "auto_extracted";
            if (reviewStatus === "human_verified" && !pageHumanApproved) {
              reviewStatus = "auto_extracted";
            }
            const explicitBlankVer =
              pageOverride?.override.validationStatus === "human_verified" &&
              !pageHumanApproved
                ? undefined
                : pageOverride?.override.validationStatus;
            const blankDual = resolveDualStatuses({
              extractionMethod: existingRecord.extractionMethod,
              reviewStatus,
              contentType: effectiveContentType,
              explicitExtractionStatus: pageOverride?.override.extractionStatus,
              explicitVerificationStatus: explicitBlankVer,
            });
            const safeBlankVer =
              blankDual.verificationStatus === "human_verified" && !pageHumanApproved
                ? "unverified"
                : blankDual.verificationStatus;
            const { overrideApplied: _prevOv, ...existingWithoutOv } = existingRecord;
            const updatedRecord = PageRecordSchema.parse({
              ...existingWithoutOv,
              contentType: effectiveContentType,
              ocrRequired: false,
              pageImageMasterPath: masterRel,
              pageImageMasterSha256: masterSha,
              pageWidthPx: imgStats.width,
              pageHeightPx: imgStats.height,
              pageImageWebPath: webRel,
              pageImageWebSha256: webDeriv.sha256,
              anomalies: [...anomalies],
              warnings,
              reviewStatus,
              extractionStatus: blankDual.extractionStatus,
              verificationStatus: safeBlankVer,
              ...(pageOverride ? { overrideApplied: pageOverride.relativePath } : {}),
            });
            await writeJsonAtomic(pageJsonPath, updatedRecord);
            markCheckpointItem(cp, pageKey, "skipped", inputHash, [pageRel, masterRel, webRel]);
            processedItems++;
            return;
          }

          // Choose optimal OCR input image and keep exact coordinate scale to master PNG
          let ocrInputImage = pageMasterPath;
          let ocrDpi: number | undefined;
          let sx = 1;
          let sy = 1;
          let tempRenderFile: string | undefined;

          if (source.sourceId === "ford-training-es") {
            const upPath = path.join(tmpOcrDir, `${pageKey}-2x.png`);
            await sharp(pageMasterPath, { limitInputPixels: false })
              .resize(imgStats.width * 2, imgStats.height * 2, { kernel: "lanczos3" })
              .png({ compressionLevel: 2 })
              .toFile(upPath);
            ocrInputImage = upPath;
            tempRenderFile = upPath;
            ocrDpi = 300;
            sx = 0.5;
            sy = 0.5;
          } else if (source.sourceId === "ford-workshop-es") {
            const useNative600 =
              WORKSHOP_HIGH_RES_OCR_PAGES.has(page) ||
              effectiveContentType === "table" ||
              effectiveContentType === "schematic" ||
              page >= 1478;
            if (useNative600) {
              ocrDpi = 600;
              sx = 1;
              sy = 1;
            } else {
              const downW = Math.round(imgStats.width / 2);
              const downH = Math.round(imgStats.height / 2);
              const downPath = path.join(tmpOcrDir, `${pageKey}-300dpi.png`);
              await sharp(pageMasterPath, { limitInputPixels: false })
                .resize(downW, downH, { kernel: "lanczos3" })
                .png({ compressionLevel: 2 })
                .toFile(downPath);
              ocrInputImage = downPath;
              tempRenderFile = downPath;
              ocrDpi = 300;
              sx = imgStats.width / downW;
              sy = imgStats.height / downH;
            }
          }

          let ocrRes = await runTesseractOcr({
            imagePath: ocrInputImage,
            outputBasePath: ocrBase,
            languages: ocrLang,
            psm: 3,
            oem: 1,
            dpi: ocrDpi,
            repoRoot,
            signal: options.signal,
            measure: false,
          });

          // Check OSD orientation if Haynes/training confidence is suspiciously low on non-schematic page
          if (
            ocrRes.meanConfidence !== null &&
            ocrRes.meanConfidence < 52 &&
            effectiveContentType !== "schematic" &&
            ocrRes.text.replace(/\s+/g, "").length > 30
          ) {
            const osd = await detectTesseractOrientation({
              imagePath: ocrInputImage,
              repoRoot,
              signal: options.signal,
            });
            if (
              osd.rotateDegrees !== 0 &&
              osd.orientationConfidence !== null &&
              osd.orientationConfidence >= 3
            ) {
              anomalies.add("rotated");
              warnings.push(
                `OSD detected ${osd.rotateDegrees}° rotation (conf=${osd.orientationConfidence}); ran rotated OCR while keeping master intact.`,
              );
              const rotPath = path.join(tmpOcrDir, `${pageKey}-rot.png`);
              await sharp(ocrInputImage, { limitInputPixels: false })
                .rotate(osd.rotateDegrees)
                .png({ compressionLevel: 2 })
                .toFile(rotPath);
              ocrRes = await runTesseractOcr({
                imagePath: rotPath,
                outputBasePath: ocrBase,
                languages: ocrLang,
                psm: 3,
                oem: 1,
                dpi: ocrDpi,
                repoRoot,
                signal: options.signal,
                measure: false,
              });
              await fsp.rm(rotPath, { force: true });
            }
          }

          if (tempRenderFile) {
            await fsp.rm(tempRenderFile, { force: true });
          }

          const nonWsTextLen = ocrRes.text.replace(/\s+/g, "").length;
          const anomalySet = new Set(anomalies);
          for (const extraAnom of pageOverride?.override.anomalies ?? []) {
            anomalySet.add(extraAnom);
          }
          const anomalyList = [...anomalySet];
          const baseReviewStatus = classifyReviewStatus({
            isBlank: false,
            meanConfidence: ocrRes.meanConfidence,
            textLen: nonWsTextLen,
            contentType: effectiveContentType,
            anomalies: anomalyList,
          });
          let effectiveReviewStatus = pageOverride?.override.reviewStatus ?? baseReviewStatus;
          if (effectiveReviewStatus === "human_verified" && !pageHumanApproved) {
            effectiveReviewStatus = baseReviewStatus;
          }
          const explicitOcrVer =
            pageOverride?.override.validationStatus === "human_verified" &&
            !pageHumanApproved
              ? undefined
              : pageOverride?.override.validationStatus;
          const dual = resolveDualStatuses({
            extractionMethod: existingRecord.extractionMethod,
            reviewStatus: effectiveReviewStatus,
            contentType: effectiveContentType,
            hasOverrideMarkdownOrLayout: Boolean(pageOverride?.override.markdown),
            explicitExtractionStatus: pageOverride?.override.extractionStatus,
            explicitVerificationStatus: explicitOcrVer,
          });
          const safeOcrVer =
            dual.verificationStatus === "human_verified" && !pageHumanApproved
              ? "unverified"
              : dual.verificationStatus;
          const { overrideApplied: _prevOv, ...existingWithoutOv } = existingRecord;

          const updatedRecord: PageRecord = PageRecordSchema.parse({
            ...existingWithoutOv,
            contentType: effectiveContentType,
            ocrLanguage: ocrLang,
            ocrMeanConfidence: ocrRes.meanConfidence,
            textLength: Math.max(existingRecord.textLength, nonWsTextLen),
            rawOcrTextPath: path.relative(repoRoot, txtPath).replace(/\\/g, "/"),
            rawOcrTsvPath: path.relative(repoRoot, tsvPath).replace(/\\/g, "/"),
            pageImageMasterPath: masterRel,
            pageImageMasterSha256: masterSha,
            pageWidthPx: imgStats.width,
            pageHeightPx: imgStats.height,
            pageImageWebPath: webRel,
            pageImageWebSha256: webDeriv.sha256,
            ocrCoordinateScale: { sx, sy },
            printedPage: pageOverride?.override.printedPage ?? existingRecord.printedPage,
            printedPageConfidence:
              pageOverride?.override.printedPageConfidence ??
              existingRecord.printedPageConfidence,
            anomalies: anomalyList,
            visualFallbackPreserved:
              baseReviewStatus === "partially_recovered" ||
              baseReviewStatus === "illegible_or_damaged",
            warnings: pageOverride?.override.verifiedNotes
              ? [...warnings, ...pageOverride.override.verifiedNotes]
              : warnings,
            reviewStatus: effectiveReviewStatus,
            extractionStatus: dual.extractionStatus,
            verificationStatus: safeOcrVer,
            ...(pageOverride ? { overrideApplied: pageOverride.relativePath } : {}),
          });

          await writeJsonAtomic(pageJsonPath, updatedRecord);
          markCheckpointItem(cp, pageKey, "completed", inputHash, [
            pageRel,
            masterRel,
            webRel,
            path.relative(repoRoot, txtPath).replace(/\\/g, "/"),
            path.relative(repoRoot, tsvPath).replace(/\\/g, "/"),
          ]);
          processedItems++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push({ item: pageKey, message: msg });
          markCheckpointItem(cp, pageKey, "failed", inputHash, [pageJsonPath], msg);
          failedItems++;
        }
      });

      await saveCheckpoint(repoRoot, cp);
    }

    summaries.push({
      stage: "ocr",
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
