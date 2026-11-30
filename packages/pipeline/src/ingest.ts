import fs from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "./adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "./adapters/tool-resolver.js";
import { runConversion } from "./conversion/index.js";
import { runExtraction } from "./extraction/index.js";
import { runFigures } from "./figures/index.js";
import { runIndexing } from "./indexing/index.js";
import { runInventory } from "./inventory/index.js";
import { runOcr } from "./ocr/index.js";
import { generateCorpusManifest, generateReviewQueue } from "./review/index.js";
import { runSegmentation } from "./segmentation/index.js";
import { type StageRunSummary, type StageSelectionOptions } from "./shared.js";
import { runValidation } from "./validation/index.js";

export interface IngestReport {
  generatedAt: string;
  totalDurationMs: number;
  stages: StageRunSummary[];
  validationOk: boolean;
  validationErrorsCount: number;
  manifestComplete: boolean;
  totalExpectedPages: number;
  totalRecordedPages: number;
  reviewQueueItems: number;
  aborted: boolean;
}

export async function runIngest(
  options: StageSelectionOptions = {},
): Promise<IngestReport> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const fullOptions: StageSelectionOptions = {
    ...options,
    repoRoot,
    fullMode: true,
    concurrency: options.concurrency ?? 4,
    batchSize: options.batchSize ?? 100,
  };
  const startedAt = performance.now();

  if (!fs.existsSync(path.join(repoRoot, "reports", "inventory.json"))) {
    await runInventory({ repoRoot, sourceIds: fullOptions.sourceIds });
  }

  const stageSummaries: StageRunSummary[] = [];
  const checkSystemicFailure = (summaries: StageRunSummary[]) => {
    for (const s of summaries) {
      if (s.totalItems > 0 && s.failedItems === s.totalItems) {
        throw new Error(
          `Systemic stage failure in ${s.stage} (${s.sourceId}): all ${s.totalItems} items failed.`,
        );
      }
    }
  };

  stageSummaries.push(...(await runSegmentation(fullOptions)));
  checkSystemicFailure(stageSummaries);

  if (!fullOptions.signal?.aborted) {
    const ext = await runExtraction(fullOptions);
    stageSummaries.push(...ext);
    checkSystemicFailure(ext);
  }
  if (!fullOptions.signal?.aborted) {
    const ocr = await runOcr(fullOptions);
    stageSummaries.push(...ocr);
    checkSystemicFailure(ocr);
  }
  if (!fullOptions.signal?.aborted) {
    const fig = await runFigures(fullOptions);
    stageSummaries.push(...fig);
    checkSystemicFailure(fig);
  }
  if (!fullOptions.signal?.aborted) {
    const conv = await runConversion(fullOptions);
    stageSummaries.push(...conv);
    checkSystemicFailure(conv);
  }

  let validationOk = true;
  let validationErrorsCount = 0;
  let manifestComplete = false;
  let totalExpectedPages = 0;
  let totalRecordedPages = 0;
  let reviewQueueItems = 0;

  if (!fullOptions.dryRun && !fullOptions.signal?.aborted) {
    const validation = await runValidation({ repoRoot });
    validationOk = validation.ok;
    validationErrorsCount = validation.errors.length;

    await runIndexing({ repoRoot });

    const manifestRes = await generateCorpusManifest({ repoRoot });
    manifestComplete = manifestRes.manifest.complete;
    totalExpectedPages = manifestRes.manifest.totalExpectedPages;
    totalRecordedPages = manifestRes.manifest.totalRecordedPages;

    const rqRes = await generateReviewQueue({ repoRoot });
    reviewQueueItems = rqRes.items.length;
  }

  const report: IngestReport = {
    generatedAt: new Date().toISOString(),
    totalDurationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    stages: stageSummaries,
    validationOk,
    validationErrorsCount,
    manifestComplete,
    totalExpectedPages,
    totalRecordedPages,
    reviewQueueItems,
    aborted: Boolean(fullOptions.signal?.aborted),
  };

  if (!fullOptions.dryRun) {
    await writeJsonAtomic(
      path.join(repoRoot, "reports", "full-ingestion-metrics.json"),
      report,
    );
  }

  return report;
}
