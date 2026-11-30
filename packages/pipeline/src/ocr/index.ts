import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  PageRecordSchema,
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
import { pdfimagesExtractPng } from "../adapters/poppler.adapter.js";
import { inspectImage } from "../adapters/sharp.adapter.js";
import { runTesseractOcr } from "../adapters/tesseract.adapter.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  computeToolFingerprint,
  getCorpusPaths,
  loadInventoryManifest,
  loadSourceRegistry,
  resolveTargetPagesForSource,
  selectSources,
  type StageRunSummary,
  type StageSelectionOptions,
} from "../shared.js";

export async function runOcr(
  options: StageSelectionOptions = {},
): Promise<StageRunSummary[]> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const inventory = await loadInventoryManifest(repoRoot);
  const sources = selectSources(registry, options.sourceIds);
  const toolFingerprint = await computeToolFingerprint(repoRoot);
  const concurrency = Math.max(1, Math.min(2, options.concurrency ?? 2));
  const summaries: StageRunSummary[] = [];

  for (const source of sources) {
    const startedAt = performance.now();
    const paths = getCorpusPaths(repoRoot, source.sourceId);
    const pdfPath = path.join(repoRoot, source.relativePath);
    const invEntry = inventory?.sources.find((s) => s.sourceId === source.sourceId);
    const targetPages = resolveTargetPagesForSource(source, invEntry, options.pages);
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

    await runWithConcurrency(targetPages, concurrency, async (page) => {
      const pageKey = `p${padPageNumber(page)}`;
      const pageJsonPath = paths.pageJson(page);
      const pageMasterPath = paths.pageMasterPng(page);
      const ocrBase = paths.rawOcrBase(page);
      const txtPath = `${ocrBase}.txt`;
      const tsvPath = `${ocrBase}.tsv`;

      const outRel = [
        path.relative(repoRoot, pageJsonPath).replace(/\\/g, "/"),
        path.relative(repoRoot, pageMasterPath).replace(/\\/g, "/"),
        path.relative(repoRoot, txtPath).replace(/\\/g, "/"),
        path.relative(repoRoot, tsvPath).replace(/\\/g, "/"),
      ];

      if (!fs.existsSync(pageJsonPath)) {
        throw new Error(
          `Missing PageRecord ${pageJsonPath}. Run 'extract' stage before 'ocr'.`,
        );
      }

      const existingRecord: PageRecord = PageRecordSchema.parse(
        JSON.parse(await fsp.readFile(pageJsonPath, "utf8")),
      );

      if (!existingRecord.ocrRequired) {
        // Still extract master PNG if not blank so visual inspection works consistently
        const skipRel = [path.relative(repoRoot, pageJsonPath).replace(/\\/g, "/")];
        const skipHash = sha256Buffer(`${source.sha256}:ocr-skip:${pageKey}`);
        if (
          shouldSkipCheckpointItem(cp, pageKey, skipHash, repoRoot, Boolean(options.force))
        ) {
          skippedCachedItems++;
          return;
        }
        if (!options.dryRun) {
          const extPrefix = path.join(tmpOcrDir, `${pageKey}-skip`);
          const extracted = await pdfimagesExtractPng(pdfPath, page, page, extPrefix, {
            repoRoot,
            signal: options.signal,
          });
          if (extracted.files[0]) {
            await fsp.mkdir(path.dirname(pageMasterPath), { recursive: true });
            await fsp.rename(extracted.files[0], pageMasterPath);
            existingRecord.pageImageMasterPath = path
              .relative(repoRoot, pageMasterPath)
              .replace(/\\/g, "/");
            await writeJsonAtomic(pageJsonPath, existingRecord);
          }
          markCheckpointItem(cp, pageKey, "skipped", skipHash, skipRel);
          await saveCheckpoint(repoRoot, cp);
        }
        processedItems++;
        return;
      }

      const inputHash = sha256Buffer(
        `${source.sha256}:ocr:${pageKey}:${ocrLang}:${toolFingerprint}`,
      );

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
        // 1. Always extract native lossless embedded image as archival page master
        const masterExtractPrefix = path.join(tmpOcrDir, `${pageKey}-master`);
        const extracted = await pdfimagesExtractPng(pdfPath, page, page, masterExtractPrefix, {
          repoRoot,
          signal: options.signal,
        });
        const firstExtracted = extracted.files[0];
        if (!firstExtracted) {
          throw new Error(`No embedded raster found on page ${page} of ${source.sourceId}`);
        }
        await fsp.mkdir(path.dirname(pageMasterPath), { recursive: true });
        await fsp.rename(firstExtracted, pageMasterPath);

        const imgStats = await inspectImage(pageMasterPath);
        if (imgStats.isInvertedDarkBackground) {
          existingRecord.warnings.push(
            `Detected dark/inverted background on ${pageKey} (meanLuma=${imgStats.meanChannelBrightness}).`,
          );
        }

        // 2. Optimal OCR input resolution verified in benchmark:
        //    - ford-training-es: 2x upscale of native master (~2358x3244, ~300 DPI equivalent)
        //      maximizes recall while keeping 1:1 coordinate alignment with master PNG
        //    - ford-workshop-es: native 600 DPI 1-bit preserves torque tables & reading order
        //    - haynes: native ~1180x1555 preserves dotted leader tables without rescale artifacts
        let ocrInputImage = pageMasterPath;
        let ocrDpi: number | undefined;
        let tempRenderFile: string | undefined;

        if (source.sourceId === "ford-training-es") {
          const sharp = (await import("sharp")).default;
          const upPath = path.join(tmpOcrDir, `${pageKey}-2x.png`);
          await sharp(pageMasterPath, { limitInputPixels: false })
            .resize(imgStats.width * 2, imgStats.height * 2, { kernel: "lanczos3" })
            .png({ compressionLevel: 4 })
            .toFile(upPath);
          ocrInputImage = upPath;
          tempRenderFile = upPath;
          ocrDpi = 300;
        } else if (source.sourceId === "ford-workshop-es") {
          ocrDpi = 600;
        }

        const ocrRes = await runTesseractOcr({
          imagePath: ocrInputImage,
          outputBasePath: ocrBase,
          languages: ocrLang,
          psm: 3,
          oem: 1,
          dpi: ocrDpi,
          repoRoot,
          signal: options.signal,
          measure: true,
        });

        if (tempRenderFile) {
          await fsp.rm(tempRenderFile, { force: true });
        }

        const nonWsTextLen = ocrRes.text.replace(/\s+/g, "").length;
        const updatedRecord: PageRecord = PageRecordSchema.parse({
          ...existingRecord,
          ocrLanguage: ocrLang,
          ocrMeanConfidence: ocrRes.meanConfidence,
          textLength: Math.max(existingRecord.textLength, nonWsTextLen),
          rawOcrTextPath: path.relative(repoRoot, txtPath).replace(/\\/g, "/"),
          rawOcrTsvPath: path.relative(repoRoot, tsvPath).replace(/\\/g, "/"),
          pageImageMasterPath: path.relative(repoRoot, pageMasterPath).replace(/\\/g, "/"),
          reviewStatus:
            ocrRes.meanConfidence !== null && ocrRes.meanConfidence < 75
              ? "pending_review"
              : "auto_extracted",
        });

        await writeJsonAtomic(pageJsonPath, updatedRecord);
        markCheckpointItem(cp, pageKey, "completed", inputHash, outRel);
        await saveCheckpoint(repoRoot, cp);
        processedItems++;
      } catch (err) {
        markCheckpointItem(
          cp,
          pageKey,
          "failed",
          inputHash,
          outRel,
          err instanceof Error ? err.message : String(err),
        );
        await saveCheckpoint(repoRoot, cp);
        failedItems++;
        throw err;
      }
    });

    summaries.push({
      stage: "ocr",
      sourceId: source.sourceId,
      totalItems: targetPages.length,
      processedItems,
      skippedCachedItems,
      failedItems,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    });
  }

  return summaries;
}
