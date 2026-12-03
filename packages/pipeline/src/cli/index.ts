#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import path from "node:path";
import { Command } from "commander";
import {
  DEFAULT_REPO_ROOT,
  diagnoseEnvironment,
  diagnoseReleaseTools,
  isSupportedOfficialRcloneVersion,
} from "../adapters/tool-resolver.js";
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
import {
  listRetainedReleases,
  runBackupManifest,
  runBackupVerify,
  runReleaseDeploy,
  runReleasePlan,
  runReleasePrepare,
  runReleasePruneMedia,
  runReleaseRollback,
  runReleaseUploadMedia,
  runReleaseValidate,
  runReleaseVerify,
  buildReleaseApiBundle,
  startTwoOriginPreviewServers,
} from "../release/index.js";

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
    .description("Check OS, WSL2, Node.js, qpdf, Poppler, Tesseract, OCR language models, and release tools")
    .option("--require-release-tools", "Fail if official rclone (>= 1.76.0, non-DEV) or wrangler is missing")
    .action(async (flags: { requireReleaseTools?: boolean }) => {
      const diag = await diagnoseEnvironment(DEFAULT_REPO_ROOT);
      const releaseTools = await diagnoseReleaseTools(DEFAULT_REPO_ROOT);
      console.log(JSON.stringify({ ...diag, releaseTools }, null, 2));

      const requiredTools = Object.values(diag.tools);
      const missingTools = requiredTools.filter((t) => !t.available);
      const requiredLangs = ["spa", "eng", "osd"];
      const missingLangs = requiredLangs.filter(
        (l) => !diag.tesseractLanguages.includes(l),
      );
      const releaseIssues: string[] = [];
      if (flags.requireReleaseTools) {
        if (!releaseTools.wrangler.available) {
          releaseIssues.push("wrangler missing");
        }
        if (!releaseTools.rclone.available || !isSupportedOfficialRcloneVersion(releaseTools.rclone.version)) {
          releaseIssues.push(
            `rclone must be official >= 1.76.0 (found: ${releaseTools.rclone.version ?? "missing"})`,
          );
        }
      }

      if (missingTools.length > 0 || missingLangs.length > 0 || releaseIssues.length > 0) {
        console.error("\nEnvironment check FAILED.");
        if (missingTools.length > 0) {
          console.error(
            `Missing tools: ${missingTools.map((t) => t.name).join(", ")}`,
          );
        }
        if (missingLangs.length > 0) {
          console.error(`Missing Tesseract languages: ${missingLangs.join(", ")}`);
        }
        if (releaseIssues.length > 0) {
          console.error(`Release tool requirements failed: ${releaseIssues.join("; ")}`);
        }
        console.error(
          "Fix via user-space bootstrap (`pnpm bootstrap:tools`) or `node scripts/install-rclone.mjs --system` + system packages.",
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
    .description("Run automotive retrieval evaluation (Sections vs Chunks vs Hybrid Technical Index)")
    .option("--benchmark <path>", "Custom benchmark JSON file relative to repo root", "benchmarks/queries-v1.json")
    .option("--out-prefix <name>", "Output report filename prefix under reports/", "query-evaluation")
    .action(async (flags: { benchmark: string; outPrefix: string }) => {
      const res = await runQueryEvaluation({
        repoRoot: DEFAULT_REPO_ROOT,
        benchmarkPath: flags.benchmark,
        reportBasename: flags.outPrefix,
      });
      console.log(JSON.stringify({
        benchmarkPath: res.report.benchmarkPath,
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
              meanCompatibleVariantPrecisionAt3: v.meanCompatibleVariantPrecisionAt3,
              boundaryHonestyRate: v.boundaryHonestyRate,
              meanTop3Tokens: v.meanTop3Tokens,
            },
          ]),
        ),
        reportPath: res.outputMarkdownPath,
      }, null, 2));
    });

  const releaseCmd = program
    .command("release")
    .description("Reproducible release staging, validation, two-origin preview, R2 media upload, deploy, verify & rollback");

  releaseCmd
    .command("prepare")
    .description("Prepare an immutable release workspace with web bundle, hardlinked versioned media & manifest")
    .option("--release-id <id>", "Custom release identifier")
    .option("--profile <profile>", "Export profile (complete, public, private)")
    .option("--env <env>", "Target environment (local-preview, staging, production-access, production-public)")
    .option("--indexing <policy>", "Indexing policy (noindex, allow)")
    .option("--media-versioning <mode>", "Media versioning mode (content-hash, none)")
    .option("--site-url <url>", "Canonical SITE_URL")
    .option("--media-base-url <url>", "Canonical PUBLIC_MEDIA_BASE_URL")
    .option("--allow-local-urls", "Allow loopback/provisional URLs explicitly")
    .option("--allow-reduced", "Allow reduced curated profile explicitly in production")
    .option("--verify-originals", "Verify SHA-256 of original PDFs on disk")
    .option("--skip-corpus-validation", "Skip corpus validation (only for quick pre-validated rebuilds)")
    .action(async (flags: {
      releaseId?: string;
      profile?: string;
      env?: "local-preview" | "staging" | "production-access" | "production-public";
      indexing?: "noindex" | "allow";
      mediaVersioning?: "none" | "content-hash";
      siteUrl?: string;
      mediaBaseUrl?: string;
      allowLocalUrls?: boolean;
      allowReduced?: boolean;
      verifyOriginals?: boolean;
      skipCorpusValidation?: boolean;
    }) => {
      const res = await runReleasePrepare({
        repoRoot: DEFAULT_REPO_ROOT,
        releaseId: flags.releaseId,
        profile: flags.profile,
        environment: flags.env,
        indexingPolicy: flags.indexing,
        mediaVersioning: flags.mediaVersioning,
        siteUrl: flags.siteUrl,
        mediaBaseUrl: flags.mediaBaseUrl,
        allowLocalUrls: Boolean(flags.allowLocalUrls),
        allowReduced: Boolean(flags.allowReduced),
        verifyOriginals: Boolean(flags.verifyOriginals),
        skipCorpusValidation: Boolean(flags.skipCorpusValidation),
      });
      console.log(JSON.stringify({
        releaseId: res.releaseId,
        releaseDir: res.releaseDir,
        manifestPath: res.manifestPath,
        counts: res.manifest.counts,
        sizes: res.manifest.sizes,
        cloudflareLimits: res.manifest.cloudflareLimits,
      }, null, 2));
    });

  releaseCmd
    .command("validate")
    .description("Verify release manifest, file hashes, Workers limits, CSP/SEO headers & media references")
    .option("--release-id <id>", "Release ID (defaults to latest)")
    .option("--media-root <dir>", "Media root override")
    .option("--allow-local-urls", "Allow local/provisional URLs")
    .option("--quick", "Check sizes and media refs without re-hashing every web file")
    .action(async (flags: {
      releaseId?: string;
      mediaRoot?: string;
      allowLocalUrls?: boolean;
      quick?: boolean;
    }) => {
      const res = await runReleaseValidate({
        repoRoot: DEFAULT_REPO_ROOT,
        releaseId: flags.releaseId,
        mediaRoot: flags.mediaRoot,
        allowLocalUrls: Boolean(flags.allowLocalUrls),
        quickHashCheck: Boolean(flags.quick),
      });
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
    });

  releaseCmd
    .command("preview")
    .description("Launch two-origin local preview servers (web + media) matching Cloudflare Workers + R2")
    .option("--release-id <id>", "Release ID (defaults to latest)")
    .option("--media-root <dir>", "Optional simulated R2 directory (defaults to release media-stage)")
    .option("--host <host>", "Bind address", "127.0.0.1")
    .option("--web-port <port>", "Web server port", "4321")
    .option("--media-port <port>", "Media server port", "4322")
    .action(async (flags: {
      releaseId?: string;
      mediaRoot?: string;
      host: string;
      webPort: string;
      mediaPort: string;
    }) => {
      const handle = await startTwoOriginPreviewServers({
        repoRoot: DEFAULT_REPO_ROOT,
        releaseId: flags.releaseId,
        mediaRoot: flags.mediaRoot,
        host: flags.host,
        webPort: Number.parseInt(flags.webPort, 10),
        mediaPort: Number.parseInt(flags.mediaPort, 10),
      });
      console.log(`Two-origin preview running for ${handle.releaseId}:`);
      console.log(`  Web origin  : ${handle.webOrigin} (dir: ${handle.webDir})`);
      console.log(`  Media origin: ${handle.mediaOrigin} (dir: ${handle.mediaRoot})`);
      console.log("Press Ctrl+C to stop.");
      await new Promise<void>((resolve) => {
        const stop = async () => {
          await handle.close();
          resolve();
        };
        process.once("SIGINT", () => void stop());
        process.once("SIGTERM", () => void stop());
      });
    });

  releaseCmd
    .command("plan")
    .description("Compute incremental R2 media upload diff, reuse stats & cost/quota estimates")
    .option("--release-id <id>", "Release ID (defaults to latest)")
    .option("--target-dir <dir>", "Local directory simulating an R2 bucket")
    .option("--remote <name>", "rclone remote name")
    .option("--bucket <name>", "R2 bucket name")
    .option("--prev", "Compare against previous local release manifest")
    .action(async (flags: {
      releaseId?: string;
      targetDir?: string;
      remote?: string;
      bucket?: string;
      prev?: boolean;
    }) => {
      const plan = await runReleasePlan({
        repoRoot: DEFAULT_REPO_ROOT,
        releaseId: flags.releaseId,
        targetDir: flags.targetDir,
        remoteName: flags.remote,
        bucketName: flags.bucket,
        againstPreviousRelease: Boolean(flags.prev),
      });
      console.log(JSON.stringify(plan, null, 2));
    });

  releaseCmd
    .command("upload-media")
    .description("Upload new/changed versioned media objects via incremental rclone copy (never sync)")
    .option("--release-id <id>", "Release ID (defaults to latest)")
    .option("--target-dir <dir>", "Local directory simulating R2 bucket")
    .option("--remote <name>", "rclone remote name")
    .option("--bucket <name>", "R2 bucket name")
    .option("--transfers <n>", "Concurrent transfers")
    .option("--checkers <n>", "Concurrent checkers")
    .option("--retries <n>", "Retry attempts")
    .option("--dry-run", "Simulate rclone copy without transferring bytes")
    .action(async (flags: {
      releaseId?: string;
      targetDir?: string;
      remote?: string;
      bucket?: string;
      transfers?: string;
      checkers?: string;
      retries?: string;
      dryRun?: boolean;
    }) => {
      const res = await runReleaseUploadMedia({
        repoRoot: DEFAULT_REPO_ROOT,
        releaseId: flags.releaseId,
        targetDir: flags.targetDir,
        remoteName: flags.remote,
        bucketName: flags.bucket,
        transfers: flags.transfers ? Number.parseInt(flags.transfers, 10) : undefined,
        checkers: flags.checkers ? Number.parseInt(flags.checkers, 10) : undefined,
        retries: flags.retries ? Number.parseInt(flags.retries, 10) : undefined,
        dryRun: Boolean(flags.dryRun),
      });
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
    });

  releaseCmd
    .command("deploy")
    .description("Validate release + media readiness and deploy Workers Static Assets via Wrangler")
    .option("--release-id <id>", "Release ID (defaults to latest)")
    .option("--dry-run", "Validate bundle with Wrangler without deploying externally")
    .option("--allow-local-urls", "Allow local preview URLs during dry-run validation")
    .option("--skip-media-check", "Bypass pre-deploy mediaUploaded flag check")
    .option("--tag <tag>", "Optional Cloudflare deployment version tag")
    .option("--message <msg>", "Optional deployment message")
    .action(async (flags: {
      releaseId?: string;
      dryRun?: boolean;
      allowLocalUrls?: boolean;
      skipMediaCheck?: boolean;
      tag?: string;
      message?: string;
    }) => {
      const res = await runReleaseDeploy({
        repoRoot: DEFAULT_REPO_ROOT,
        releaseId: flags.releaseId,
        dryRun: Boolean(flags.dryRun),
        allowLocalUrls: Boolean(flags.allowLocalUrls),
        skipMediaCheck: Boolean(flags.skipMediaCheck),
        tag: flags.tag,
        message: flags.message,
      });
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
    });

  releaseCmd
    .command("verify")
    .description("Verify deployed or local two-origin HTTP routes, headers, indices & media resolution")
    .option("--release-id <id>", "Release ID (defaults to latest)")
    .option("--site-url <url>", "Live/preview web origin URL")
    .option("--media-base-url <url>", "Live/preview media origin URL")
    .option("--media-root <dir>", "Media root for --spawn-local")
    .option("--spawn-local", "Automatically spawn ephemeral local web + media servers for verification")
    .option("--cf-access-client-id <id>", "Cloudflare Access service token Client ID (secret via CF_ACCESS_CLIENT_SECRET)")
    .action(async (flags: {
      releaseId?: string;
      siteUrl?: string;
      mediaBaseUrl?: string;
      mediaRoot?: string;
      spawnLocal?: boolean;
      cfAccessClientId?: string;
    }) => {
      const report = await runReleaseVerify({
        repoRoot: DEFAULT_REPO_ROOT,
        releaseId: flags.releaseId,
        siteUrl: flags.siteUrl,
        mediaBaseUrl: flags.mediaBaseUrl,
        mediaRoot: flags.mediaRoot,
        spawnLocal: Boolean(flags.spawnLocal),
        cfAccessClientId: flags.cfAccessClientId,
      });
      console.log(JSON.stringify({
        releaseId: report.releaseId,
        webOrigin: report.webOrigin,
        mediaOrigin: report.mediaOrigin,
        totalChecks: report.totalChecks,
        passedChecks: report.passedChecks,
        failedChecks: report.failedChecks,
        failedDetails: report.checks.filter((c) => !c.ok),
        ok: report.ok,
      }, null, 2));
      if (!report.ok) process.exitCode = 1;
    });

  releaseCmd
    .command("rollback")
    .description("Rollback Cloudflare Workers Static Assets to a previous verified release without re-uploading media")
    .option("--to <releaseId>", "Target releaseId (or 'previous')", "previous")
    .option("--target-dir <dir>", "Optional local R2 dir to verify versioned media intact")
    .option("--remote <name>", "rclone remote name")
    .option("--bucket <name>", "R2 bucket name")
    .option("--allow-local-urls", "Allow local preview URLs")
    .option("--dry-run", "Simulate rollback with Wrangler dry-run")
    .action(async (flags: {
      to: string;
      targetDir?: string;
      remote?: string;
      bucket?: string;
      allowLocalUrls?: boolean;
      dryRun?: boolean;
    }) => {
      const res = await runReleaseRollback({
        repoRoot: DEFAULT_REPO_ROOT,
        toReleaseId: flags.to,
        targetDir: flags.targetDir,
        remoteName: flags.remote,
        bucketName: flags.bucket,
        allowLocalUrls: Boolean(flags.allowLocalUrls),
        dryRun: Boolean(flags.dryRun),
      });
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
    });

  releaseCmd
    .command("prune-media")
    .description("Simulate or prune unreferenced media objects not used by retained releases (dry-run by default)")
    .option("--keep-last <n>", "Number of latest releases whose media keys are retained", "5")
    .option("--target-dir <dir>", "Local directory simulating R2 bucket")
    .option("--remote <name>", "rclone remote name")
    .option("--bucket <name>", "R2 bucket name")
    .option("--dry-run", "Simulate without deleting (default)", true)
    .option("--execute-delete", "Actually delete unreferenced objects (requires --confirm-target)")
    .option("--confirm-target <target>", "Exact target label required when passing --execute-delete")
    .action(async (flags: {
      keepLast: string;
      targetDir?: string;
      remote?: string;
      bucket?: string;
      dryRun?: boolean;
      executeDelete?: boolean;
      confirmTarget?: string;
    }) => {
      const res = await runReleasePruneMedia({
        repoRoot: DEFAULT_REPO_ROOT,
        keepLast: Number.parseInt(flags.keepLast, 10),
        targetDir: flags.targetDir,
        remoteName: flags.remote,
        bucketName: flags.bucket,
        dryRun: !flags.executeDelete,
        executeDelete: Boolean(flags.executeDelete),
        confirmTarget: flags.confirmTarget,
      });
      console.log(JSON.stringify(res, null, 2));
    });

  releaseCmd
    .command("build-api-bundle")
    .description("Build an immutable precomputed retrieval bundle artifact under workspace/api-bundles/<releaseId>/")
    .option("--release-id <id>", "Release ID (defaults to latest)")
    .option("--out-dir <dir>", "Custom output directory for the API retrieval bundle")
    .option("--api-url <url>", "Planned canonical API base URL metadata")
    .action(async (flags: { releaseId?: string; outDir?: string; apiUrl?: string }) => {
      const res = await buildReleaseApiBundle({
        repoRoot: DEFAULT_REPO_ROOT,
        releaseId: flags.releaseId,
        outDir: flags.outDir,
        apiUrl: flags.apiUrl,
      });
      console.log(JSON.stringify({
        releaseId: res.releaseId,
        bundleDir: res.bundleDir,
        bundleJsonPath: res.bundleJsonPath,
        bundleManifestPath: res.bundleManifestPath,
        profile: res.manifest.profile,
        hasRestrictedSources: res.manifest.hasRestrictedSources,
        bundleSizeBytes: res.manifest.bundleSizeBytes,
        bundleGzipSizeBytes: res.manifest.bundleGzipSizeBytes,
        counts: res.manifest.counts,
      }, null, 2));
    });

  releaseCmd
    .command("list")
    .description("List retained release manifests under workspace/releases/")
    .action(async () => {
      const items = await listRetainedReleases(DEFAULT_REPO_ROOT);
      console.log(JSON.stringify(
        items.map((r) => ({
          releaseId: r.releaseId,
          createdAt: r.createdAt,
          profile: r.profile,
          environment: r.environment,
          gitCommitSha: r.git.commitSha.slice(0, 7),
          webFiles: r.counts.staticWebFiles,
          webBytes: r.sizes.webTotalBytes,
          mediaObjects: r.counts.mediaObjects,
          mediaBytes: r.sizes.mediaTotalBytes,
          mediaUploaded: r.deployment.mediaUploaded,
          webDeployed: r.deployment.webDeployed,
        })),
        null,
        2,
      ));
    });

  const backupCmd = program
    .command("backup")
    .description("Generate and verify disaster-recovery cryptographic manifests across repository tiers");

  backupCmd
    .command("manifest")
    .description("Compute SHA-256 recovery manifest across Tier 1 (irreplaceable) and Tier 2 (costly) assets")
    .option("--out <path>", "Output manifest path")
    .action(async (flags: { out?: string }) => {
      const res = await runBackupManifest({
        repoRoot: DEFAULT_REPO_ROOT,
        outPath: flags.out,
      });
      console.log(JSON.stringify({ manifestPath: res.manifestPath, tierSummary: res.manifest.tierSummary }, null, 2));
    });

  backupCmd
    .command("verify")
    .description("Verify disk files against workspace/backups/recovery-manifest.json")
    .option("--manifest <path>", "Custom manifest path")
    .option("--tier1-only", "Only verify Tier 1 irreplaceable files")
    .action(async (flags: { manifest?: string; tier1Only?: boolean }) => {
      const res = await runBackupVerify({
        repoRoot: DEFAULT_REPO_ROOT,
        manifestPath: flags.manifest,
        tier1Only: Boolean(flags.tier1Only),
      });
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
    });

  await program.parseAsync(process.argv);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
