import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { writeJsonAtomic } from "./adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "./adapters/tool-resolver.js";
import { runConversion } from "./conversion/index.js";
import { runExtraction } from "./extraction/index.js";
import { runFigures } from "./figures/index.js";
import { runExport, runIndexing } from "./indexing/index.js";
import { runInventory } from "./inventory/index.js";
import { runOcr } from "./ocr/index.js";
import { runSegmentation } from "./segmentation/index.js";
import {
  type StageRunSummary,
  type StageSelectionOptions,
} from "./shared.js";
import { runValidation } from "./validation/index.js";

export interface PilotRunReport {
  generatedAt: string;
  totalDurationMs: number;
  stages: StageRunSummary[];
  storageBytes: Record<string, number>;
  validationOk: boolean;
}

async function computeDirSizeBytes(dir: string): Promise<number> {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) total += await computeDirSizeBytes(full);
    else if (e.isFile()) total += (await fsp.stat(full)).size;
  }
  return total;
}

export async function runPilot(
  options: StageSelectionOptions = {},
): Promise<PilotRunReport> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const startedAt = performance.now();

  if (!fs.existsSync(path.join(repoRoot, "reports", "inventory.json"))) {
    await runInventory({ repoRoot, sourceIds: options.sourceIds });
  }

  const stageSummaries: StageRunSummary[] = [];
  stageSummaries.push(...(await runSegmentation(options)));
  stageSummaries.push(...(await runExtraction(options)));
  stageSummaries.push(...(await runOcr(options)));
  stageSummaries.push(...(await runFigures(options)));
  stageSummaries.push(...(await runConversion(options)));

  let validationOk = true;
  if (!options.dryRun) {
    const validation = await runValidation({ repoRoot });
    validationOk = validation.ok;
    if (!validation.ok) {
      throw new Error(
        `Validation failed after pilot conversion:\n${validation.errors
          .map((e) => `- [${e.file}] ${e.message}`)
          .join("\n")}`,
      );
    }
    await runIndexing({ repoRoot });
    await runExport({ repoRoot, profile: "private" });
    await runExport({ repoRoot, profile: "public" });
  }

  const storageBytes: Record<string, number> = {
    "corpus/ford-training-es": await computeDirSizeBytes(
      path.join(repoRoot, "corpus", "ford-training-es"),
    ),
    "corpus/ford-workshop-es": await computeDirSizeBytes(
      path.join(repoRoot, "corpus", "ford-workshop-es"),
    ),
    "corpus/haynes": await computeDirSizeBytes(
      path.join(repoRoot, "corpus", "haynes"),
    ),
    "workspace/exports/private": await computeDirSizeBytes(
      path.join(repoRoot, "workspace", "exports", "private"),
    ),
    "workspace/exports/public": await computeDirSizeBytes(
      path.join(repoRoot, "workspace", "exports", "public"),
    ),
  };

  const report: PilotRunReport = {
    generatedAt: new Date().toISOString(),
    totalDurationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    stages: stageSummaries,
    storageBytes,
    validationOk,
  };

  const totalProcessed = stageSummaries.reduce((sum, s) => sum + s.processedItems, 0);
  if (!options.dryRun) {
    const metricsFilename =
      totalProcessed > 0 ? "pilot-metrics.json" : "pilot-idempotency-check.json";
    await writeJsonAtomic(
      path.join(repoRoot, "reports", metricsFilename),
      report,
    );
  }

  return report;
}
