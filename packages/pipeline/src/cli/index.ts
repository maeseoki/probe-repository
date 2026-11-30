#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import path from "node:path";
import { Command } from "commander";
import { diagnoseEnvironment, DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { runBenchmark } from "../benchmark/index.js";
import { runConversion } from "../conversion/index.js";
import { EXTENDED_EVALUATION_SAMPLE_PAGES, runEvaluation } from "../evaluation/index.js";
import { runChunking } from "../chunking/index.js";
import { runExtraction } from "../extraction/index.js";
import { runFigures } from "../figures/index.js";
import { runExport, runIndexing, type ExportProfile } from "../indexing/index.js";
import { runIngest } from "../ingest.js";
import { runInventory } from "../inventory/index.js";
import { runOcr } from "../ocr/index.js";
import { runPilot } from "../pilot.js";
import { runQueryEvaluation } from "../query-eval/index.js";
import { generateCorpusManifest, generateReviewQueue } from "../review/index.js";
import { runSegmentation } from "../segmentation/index.js";
import { parsePageListArg, type StageSelectionOptions } from "../shared.js";
import { runValidation } from "../validation/index.js";

interface CommonCliFlags {
  source?: string;
  chapter?: string;
  pages?: string;
  full?: boolean;
  batchSize?: string;
  concurrency?: string;
  dryRun?: boolean;
  force?: boolean;
  resume?: boolean;
}

function buildStageOptions(
  flags: CommonCliFlags,
  signal: AbortSignal,
): StageSelectionOptions {
  const concurrency = flags.concurrency
    ? Number.parseInt(flags.concurrency, 10)
    : undefined;
  const batchSize = flags.batchSize
    ? Number.parseInt(flags.batchSize, 10)
    : undefined;
  return {
    repoRoot: DEFAULT_REPO_ROOT,
    sourceIds: flags.source
      ? flags.source
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined,
    chapter: flags.chapter,
    pages: parsePageListArg(flags.pages),
    fullMode: Boolean(flags.full),
    batchSize: batchSize && batchSize > 0 ? batchSize : undefined,
    concurrency: concurrency && concurrency > 0 ? concurrency : undefined,
    dryRun: Boolean(flags.dryRun),
    force: Boolean(flags.force),
    resume: Boolean(flags.resume),
    signal,
  };
}

function printSummaries(
  label: string,
  summaries: Array<{
    stage: string;
    sourceId: string;
    totalItems: number;
    processedItems: number;
    skippedCachedItems: number;
    failedItems: number;
    durationMs: number;
  }>,
): void {
  console.log(`\n=== ${label} ===`);
  for (const s of summaries) {
    console.log(
      `[${s.stage}] ${s.sourceId}: total=${s.totalItems}, processed=${s.processedItems}, cached=${s.skippedCachedItems}, failed=${s.failedItems} (${s.durationMs} ms)`,
    );
  }
}

function addCommonStageOptions(cmd: Command): Command {
  return cmd
    .option("--source <ids>", "Comma-separated sourceId list")
    .option("--chapter <slug>", "Filter chapter/segment slug")
    .option("--pages <range>", "Page list or range (e.g. 1,4,59-65)")
    .option("--full", "Process all pages (1..pageCount) and partition entire book")
    .option("--batch-size <n>", "Batch size for extraction/checkpoint flushing (default 100)")
    .option("--concurrency <n>", "Bounded worker concurrency (default 2, recommended 4 for full)")
    .option("--dry-run", "Simulate work without writing artifacts")
    .option("--force", "Ignore checkpoints and reprocess items")
    .option("--resume", "Resume from existing stage checkpoints (default behavior)");
}

async function main(): Promise<void> {
  const abortController = new AbortController();
  const handleSignal = (sig: NodeJS.Signals) => {
    console.error(`\nReceived ${sig}; aborting gracefully after current atomic write...`);
    abortController.abort();
  };
  process.on("SIGINT", handleSignal);
  process.on("SIGTERM", handleSignal);

  const program = new Command();
  program
    .name("probe")
    .description("Ford Probe Knowledge Base archival & publishing pipeline CLI")
    .version("0.2.0");

  program
    .command("bootstrap-tools")
    .description("Install poppler-utils and tesseract-ocr (spa/eng/osd) into user-space sysroot")
    .option("--force", "Re-download and re-extract packages")
    .action((opts: { force?: boolean }) => {
      const scriptPath = path.join(DEFAULT_REPO_ROOT, "scripts", "bootstrap-native-tools.mjs");
      const args = [scriptPath, ...(opts.force ? ["--force"] : [])];
      execFileSync(process.execPath, args, { stdio: "inherit" });
    });

  program
    .command("doctor")
    .description("Check OS, WSL2, Node.js, qpdf, Poppler, Tesseract, and OCR language models")
    .action(async () => {
      const diag = await diagnoseEnvironment(DEFAULT_REPO_ROOT);
      console.log(JSON.stringify(diag, null, 2));

      const requiredTools = Object.values(diag.tools);
      const missingTools = requiredTools.filter((t) => !t.available);
      const requiredLangs = ["spa", "eng", "osd"];
      const missingLangs = requiredLangs.filter(
        (l) => !diag.tesseractLanguages.includes(l),
      );

      if (missingTools.length > 0 || missingLangs.length > 0) {
        console.error("\nEnvironment check FAILED.");
        if (missingTools.length > 0) {
          console.error(
            `Missing tools: ${missingTools.map((t) => t.name).join(", ")}`,
          );
        }
        if (missingLangs.length > 0) {
          console.error(`Missing Tesseract languages: ${missingLangs.join(", ")}`);
        }
        console.error(
          "Fix via user-space bootstrap (`pnpm bootstrap:tools`) or system packages (`sudo apt install qpdf poppler-utils tesseract-ocr tesseract-ocr-spa tesseract-ocr-eng`).",
        );
        process.exitCode = 1;
        return;
      }

      console.log("\nEnvironment check PASSED: all native binaries and OCR languages ready.");
    });

  program
    .command("inventory")
    .description("Inspect PDF originals and generate reports/inventory.{json,md}")
    .option("--source <ids>", "Comma-separated sourceId list")
    .action(async (flags: { source?: string }) => {
      const res = await runInventory({
        repoRoot: DEFAULT_REPO_ROOT,
        sourceIds: flags.source
          ? flags.source.split(",").map((s) => s.trim()).filter(Boolean)
          : undefined,
      });
      console.log(
        `Inventory generated: ${res.outputJsonPath} and ${res.outputMarkdownPath} (${res.manifest.sources.length} sources)`,
      );
    });

  program
    .command("benchmark")
    .description("Run empirical comparison of qpdf, pdf-lib, Poppler, pdfjs-dist, and Tesseract")
    .action(async () => {
      const res = await runBenchmark({ repoRoot: DEFAULT_REPO_ROOT });
      console.log(
        `Benchmark completed: ${res.outputJsonPath} and ${res.outputMarkdownPath}`,
      );
    });

  program
    .command("evaluate")
    .description("Evaluate OCR, table, and layout quality on problem/verified pages")
    .option("--source <ids>", "Comma-separated sourceId list")
    .action(async (flags: { source?: string }) => {
      const sourceIds = flags.source
        ? flags.source.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined;
      const res = await runEvaluation({
        repoRoot: DEFAULT_REPO_ROOT,
        sourceIds,
        pagesBySource: EXTENDED_EVALUATION_SAMPLE_PAGES,
      });
      console.log(
        `Quality evaluation completed: ${res.outputJsonPath} and ${res.outputMarkdownPath} (${res.report.totalEvaluatedPages} pages, ${res.report.totalVisuallyVerifiedPages} visually verified)`,
      );
    });

  addCommonStageOptions(
    program.command("segment").description("Build DocumentTree and split PDF chapter segments"),
  ).action(async (flags: CommonCliFlags) => {
    const summaries = await runSegmentation(buildStageOptions(flags, abortController.signal));
    printSummaries("Segmentation", summaries);
  });

  addCommonStageOptions(
    program.command("extract").description("Inspect digital text vs scanned image pages"),
  ).action(async (flags: CommonCliFlags) => {
    const summaries = await runExtraction(buildStageOptions(flags, abortController.signal));
    printSummaries("Extraction", summaries);
  });

  addCommonStageOptions(
    program.command("ocr").description("Run selective Tesseract OCR and preserve page PNG + WebP"),
  ).action(async (flags: CommonCliFlags) => {
    const summaries = await runOcr(buildStageOptions(flags, abortController.signal));
    printSummaries("OCR", summaries);
  });

  addCommonStageOptions(
    program.command("figures").description("Crop figures/schematics/tables into lossless PNG + WebP"),
  ).action(async (flags: CommonCliFlags) => {
    const summaries = await runFigures(buildStageOptions(flags, abortController.signal));
    printSummaries("Figures", summaries);
  });

  addCommonStageOptions(
    program.command("convert").description("Reconstruct reading order and emit canonical Markdown sections"),
  ).action(async (flags: CommonCliFlags) => {
    const summaries = await runConversion(buildStageOptions(flags, abortController.signal));
    printSummaries("Conversion", summaries);
  });

  addCommonStageOptions(
    program.command("pilot").description("Run incremental pipeline across sample or selected pages"),
  ).action(async (flags: CommonCliFlags) => {
    const report = await runPilot(buildStageOptions(flags, abortController.signal));
    printSummaries("Pilot Complete", report.stages);
    console.log(`Total pilot duration: ${report.totalDurationMs} ms`);
    console.log("Storage footprint (bytes):", JSON.stringify(report.storageBytes));
  });

  addCommonStageOptions(
    program.command("ingest").description("Run full-corpus ingestion (1..pageCount), manifest, review queue, and exports"),
  ).action(async (flags: CommonCliFlags) => {
    const report = await runIngest(buildStageOptions(flags, abortController.signal));
    printSummaries("Full Ingest Complete", report.stages);
    console.log(JSON.stringify(report, null, 2));
    if (!report.validationOk || report.aborted) {
      process.exitCode = 1;
    }
  });

  program
    .command("manifest")
    .description("Generate reports/corpus-manifest.{json,md} accounting for all expected pages and artifacts")
    .action(async () => {
      const res = await generateCorpusManifest({ repoRoot: DEFAULT_REPO_ROOT });
      console.log(
        `Corpus manifest generated: ${res.outputJsonPath} and ${res.outputMarkdownPath} (${res.manifest.totalRecordedPages}/${res.manifest.totalExpectedPages} pages)`,
      );
    });

  program
    .command("review-queue")
    .description("Generate prioritized reports/review-queue.jsonl and reports/review-queue-summary.md")
    .action(async () => {
      const res = await generateReviewQueue({ repoRoot: DEFAULT_REPO_ROOT });
      console.log(
        `Review queue generated: ${res.outputJsonlPath} and ${res.summaryMarkdownPath} (${res.items.length} items)`,
      );
    });

  program
    .command("validate")
    .description("Validate schemas, Markdown ASTs, SHA-256 assets, and cross-references")
    .option("--verify-originals", "Verify SHA-256 of original PDFs in sources/originals/")
    .action(async (flags: { verifyOriginals?: boolean }) => {
      const report = await runValidation({
        repoRoot: DEFAULT_REPO_ROOT,
        verifyOriginalHashes: Boolean(flags.verifyOriginals),
      });
      console.log(JSON.stringify(report, null, 2));
      if (!report.ok) {
        process.exitCode = 1;
      }
    });

  program
    .command("index")
    .description("Generate JSON/JSONL indices and llms.txt exports for private and public profiles")
    .option("--media-base-url <url>", "External media prefix URL (overrides PUBLIC_MEDIA_BASE_URL)")
    .action(async (flags: { mediaBaseUrl?: string }) => {
      const res = await runIndexing({
        repoRoot: DEFAULT_REPO_ROOT,
        mediaBaseUrl: flags.mediaBaseUrl,
      });
      console.log(JSON.stringify(res, null, 2));
    });

  program
    .command("export")
    .description("Build static Markdown, media, and LLM index export for any configured profile")
    .option("--profile <profile>", "Publication profile from sources/export-profiles.yaml", "public")
    .option("--out-dir <path>", "Custom output directory")
    .option("--media-base-url <url>", "External media prefix URL (overrides PUBLIC_MEDIA_BASE_URL)")
    .action(async (flags: { profile: string; outDir?: string; mediaBaseUrl?: string }) => {
      const res = await runExport({
        repoRoot: DEFAULT_REPO_ROOT,
        profile: flags.profile as ExportProfile,
        outDir: flags.outDir,
        mediaBaseUrl: flags.mediaBaseUrl,
      });
      console.log(JSON.stringify(res, null, 2));
    });

  program
    .command("chunk")
    .description("Build semantic retrieval chunks (500-2000 target tokens) and write reports/chunk-distribution.{json,md}")
    .action(async () => {
      const res = await runChunking({ repoRoot: DEFAULT_REPO_ROOT });
      console.log(
        `Semantic chunks built: ${res.totalChunks} chunks from ${res.totalUnits} units -> ${res.reportJsonPath}`,
      );
    });

  program
    .command("eval-queries")
    .description("Run 20-query automotive retrieval evaluation (Sections vs Chunks vs Hybrid Technical Index)")
    .action(async () => {
      const res = await runQueryEvaluation({ repoRoot: DEFAULT_REPO_ROOT });
      console.log(JSON.stringify({
        queryCount: res.report.queryCount,
        corpusSizes: res.report.corpusSizes,
        modes: Object.fromEntries(
          Object.entries(res.report.modes).map(([k, v]) => [
            k,
            {
              hitAt1: v.hitAt1,
              hitAt3: v.hitAt3,
              mrrAt5: v.mrrAt5,
              meanKeywordRecallAt3: v.meanKeywordRecallAt3,
              meanVariantPrecisionAt3: v.meanVariantPrecisionAt3,
              boundaryHonestyRate: v.boundaryHonestyRate,
              meanTop3Tokens: v.meanTop3Tokens,
            },
          ]),
        ),
        reportPath: res.outputMarkdownPath,
      }, null, 2));
    });

  await program.parseAsync(process.argv);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
