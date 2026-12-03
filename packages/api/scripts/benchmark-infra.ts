import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { SCHEMA_VERSION } from "@probe/core";
import { ProbeRetrievalService, type RetrievalBundle } from "@probe/retrieval";
import {
  buildReleaseApiBundle,
  runExport,
} from "../../pipeline/src/index.js";
import {
  loadRetrievalBundleFromFile,
  startNodeApiServer,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const RELEASE_ID = "20261202t153507z-complete-63007ed";

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return Number(sorted[idx]!.toFixed(3));
}

function summarizeLatency(samplesMs: number[]) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    count: sorted.length,
    minMs: sorted.length ? Number(sorted[0]!.toFixed(2)) : 0,
    meanMs: sorted.length ? Number((sum / sorted.length).toFixed(2)) : 0,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99),
    maxMs: sorted.length ? Number(sorted[sorted.length - 1]!.toFixed(2)) : 0,
  };
}

async function runHttpConcurrencyBatch(
  origin: string,
  headers: Record<string, string>,
  concurrency: number,
  totalRequests: number,
  publicOnly = false,
) {
  const urls: Array<{ method: string; path: string; body?: string }> = publicOnly
    ? [
        { method: "GET", path: "/v1/search?q=DTC+16+EGR+KL-DE&limit=5" },
        { method: "GET", path: "/v1/search?q=par+de+apriete+volante+motor&engine=KL-DE&limit=5" },
        { method: "GET", path: "/v1/search?q=electroventilador+2.0L+FS-DE&domain=cooling_system&limit=5" },
        {
          method: "POST",
          path: "/v1/search",
          body: JSON.stringify({ q: "PCM 1F STO DiagBox 1993", filters: { year: 1993 }, limit: 5 }),
        },
        { method: "GET", path: "/v1/technical/tightening_torque?limit=10" },
        { method: "GET", path: "/v1/manifest" },
        { method: "GET", path: "/v1/sources" },
      ]
    : [
        { method: "GET", path: "/v1/search?q=DTC+16+EGR+KL-DE&limit=5" },
        { method: "GET", path: "/v1/search?q=par+de+apriete+volante+motor&engine=KL-DE&limit=5" },
        { method: "GET", path: "/v1/search?q=electroventilador+2.0L+FS-DE&domain=cooling_system&limit=5" },
        {
          method: "POST",
          path: "/v1/search",
          body: JSON.stringify({ q: "PCM 1F STO DiagBox 1993", filters: { year: 1993 }, limit: 5 }),
        },
        { method: "GET", path: "/v1/technical/tightening_torque?limit=10" },
        { method: "GET", path: "/v1/chunks/chk%3Aford-training-es%3A04-gestion-electronica-pcm-y-fig60%3A001" },
        { method: "GET", path: "/v1/tables/tbl%3Aford-training-es%3Ap0004-01" },
      ];

  const latencies: number[] = [];
  let okCount = 0;
  let errorCount = 0;
  let nextIdx = 0;
  const batchStart = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) return;
      const spec = urls[idx % urls.length]!;
      const t0 = performance.now();
      try {
        const res = await fetch(`${origin}${spec.path}`, {
          method: spec.method,
          headers: {
            ...headers,
            ...(spec.body ? { "Content-Type": "application/json" } : {}),
          },
          body: spec.body,
        });
        await res.arrayBuffer();
        latencies.push(performance.now() - t0);
        if (res.ok) okCount++;
        else errorCount++;
      } catch {
        latencies.push(performance.now() - t0);
        errorCount++;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const totalWallMs = performance.now() - batchStart;
  return {
    concurrency,
    totalRequests,
    okCount,
    errorCount,
    totalWallMs: Number(totalWallMs.toFixed(2)),
    throughputRps: Number(((okCount / totalWallMs) * 1000).toFixed(1)),
    latency: summarizeLatency(latencies),
  };
}

async function measurePublicBundleSize(tmpRoot: string) {
  const pubExportDir = path.join(tmpRoot, "public-export");
  const pubRes = await runExport({
    repoRoot: REPO_ROOT,
    profile: "public",
    outDir: pubExportDir,
  });

  const relId = "20261203t203000z-public-bench";
  const relDir = path.join(tmpRoot, "workspace", "releases", relId);
  await fsp.mkdir(path.join(relDir, "web"), { recursive: true });
  await fsp.mkdir(path.join(tmpRoot, "sources"), { recursive: true });
  await fsp.cp(pubExportDir, path.join(relDir, "web"), { recursive: true });
  await fsp.copyFile(
    path.join(REPO_ROOT, "sources", "registry.yaml"),
    path.join(tmpRoot, "sources", "registry.yaml"),
  );
  await fsp.copyFile(
    path.join(REPO_ROOT, "sources", "export-profiles.yaml"),
    path.join(tmpRoot, "sources", "export-profiles.yaml"),
  );
  await fsp.writeFile(
    path.join(relDir, "release-manifest.json"),
    JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      releaseId: relId,
      createdAt: new Date().toISOString(),
      environment: "production-public",
      indexingPolicy: "allow",
      profile: "public",
      editionKind: "curated_ci",
      mediaVersioning: "none",
      git: { commitSha: "1df1f80", branch: "main", dirty: false, dirtyFilesCount: 0 },
      urls: { siteUrl: "https://probearchive.org", mediaBaseUrl: "" },
      cloudflareTarget: { workerName: "probe-archive" },
      sources: [],
      toolVersions: { node: process.version },
      contractVersions: { coreSchemaVersion: SCHEMA_VERSION, schemaCount: 18, schemasSha256: "a".repeat(64) },
      counts: {
        htmlPages: 34,
        staticWebFiles: 158,
        markdownFiles: pubRes.markdownFilesWritten,
        chunkFiles: pubRes.chunkCount,
        indexFiles: 20,
        mediaObjects: 0,
        mediaMasterPngs: 0,
        mediaWebps: 0,
        sections: pubRes.sectionCount,
        figures: pubRes.figureCount,
        tables: pubRes.tableCount,
        technicalRecords: pubRes.technicalRecordCount,
        overridesApplied: 0,
      },
      sizes: {
        webTotalBytes: 1000000,
        webMaxFileBytes: 100000,
        webMaxFilePath: "index.html",
        mediaTotalBytes: 0,
        mediaMasterBytes: 0,
        mediaWebpBytes: 0,
        combinedTotalBytes: 1000000,
      },
      cloudflareLimits: {
        workersStaticMaxFiles: 20000,
        workersStaticMaxFileBytes: 26214400,
        withinWorkersFreeLimits: true,
      },
      webArtifactsHash: "b".repeat(64),
      mediaArtifactsHash: "c".repeat(64),
      webManifestPath: "web-files.jsonl",
      mediaManifestPath: "media-objects.jsonl",
      validation: { ok: true, corpusValidationOk: true, errors: [], warnings: [] },
      deployment: { mediaUploaded: false, webDeployed: false, notes: [] },
    }),
  );

  const built = await buildReleaseApiBundle({
    repoRoot: tmpRoot,
    releaseId: relId,
    outDir: path.join(tmpRoot, "public-bundle"),
  });
  return {
    bundleJsonPath: built.bundleJsonPath,
    bundleBytes: built.manifest.bundleSizeBytes,
    bundleGzipBytes: built.manifest.bundleGzipSizeBytes ?? 0,
    counts: built.manifest.counts,
  };
}

async function measureWranglerBundleAndWorkerd(publicBundleJsonPath: string, tmpRoot: string) {
  const dryOut = path.join(tmpRoot, "wrangler-dry");
  await fsp.mkdir(dryOut, { recursive: true });
  let scriptRawBytes = 0;
  let scriptGzipBytes = 0;
  let wranglerDryRunOk = false;
  let dryRunNotes = "";

  try {
    const out = execFileSync(
      "npx",
      ["wrangler", "deploy", "--config", "packages/api/wrangler.api.jsonc", "--dry-run", "--outdir", dryOut],
      { cwd: REPO_ROOT, encoding: "utf8", timeout: 60_000 },
    );
    dryRunNotes = out.trim();
    const files = (await fsp.readdir(dryOut)).filter((f) => f.endsWith(".js"));
    if (files.length > 0) {
      const buf = await fsp.readFile(path.join(dryOut, files[0]!));
      scriptRawBytes = buf.length;
      scriptGzipBytes = zlib.gzipSync(buf, { level: 9 }).length;
      wranglerDryRunOk = true;
    }
  } catch (err) {
    dryRunNotes = err instanceof Error ? err.message : String(err);
  }

  // Test real workerd locally using the public profile bundle (complete 24.99 MiB / 137-188 MiB RSS & 278 ms CPU exceeds Workers Free 10 ms CPU & 128 MB RAM limits)
  const workerdAssetDir = path.join(tmpRoot, "workerd-public-assets");
  await fsp.mkdir(workerdAssetDir, { recursive: true });
  await fsp.copyFile(publicBundleJsonPath, path.join(workerdAssetDir, "retrieval-bundle.json"));
  const workerdConfigPath = path.join(REPO_ROOT, "packages", "api", ".wrangler-bench.tmp.jsonc");
  await fsp.writeFile(
    workerdConfigPath,
    JSON.stringify({
      name: "probe-archive-api-bench",
      main: "dist/worker.js",
      compatibility_date: "2026-12-01",
      assets: {
        directory: workerdAssetDir,
        binding: "ASSETS",
      },
      vars: {
        PROBE_API_ACCESS_MODE: "open",
        PROBE_API_RATE_LIMIT_MAX: "5000",
      },
    }),
  );

  let workerdTest: Record<string, unknown> = { executed: false };
  const devPort = 14389;
  const child = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--config",
      workerdConfigPath,
      "--port",
      String(devPort),
      "--ip",
      "127.0.0.1",
      "--local",
    ],
    { cwd: path.join(REPO_ROOT, "packages", "api"), stdio: ["ignore", "pipe", "pipe"], detached: true },
  );

  try {
    const startT = performance.now();
    let ready = false;
    while (performance.now() - startT < 25_000) {
      try {
        const res = await fetch(`http://127.0.0.1:${devPort}/health`);
        if (res.ok) {
          ready = true;
          break;
        }
      } catch {
        // wait
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    const coldReadyMs = Number((performance.now() - startT).toFixed(2));
    if (ready) {
      const c1 = await runHttpConcurrencyBatch(`http://127.0.0.1:${devPort}`, {}, 1, 20, true);
      const c10 = await runHttpConcurrencyBatch(`http://127.0.0.1:${devPort}`, {}, 10, 40, true);
      workerdTest = {
        executed: true,
        profileTested: "public",
        coldReadyMs,
        concurrency1: c1,
        concurrency10: c10,
      };
    } else {
      workerdTest = { executed: false, reason: "wrangler dev timeout" };
    }
  } finally {
    if (child.pid) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 400));
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // ignore
      }
    }
    await fsp.rm(workerdConfigPath, { force: true });
  }

  return {
    wranglerDryRunOk,
    scriptRawBytes,
    scriptGzipBytes,
    dryRunNotes: dryRunNotes.split("\n").slice(-6).join("\n"),
    workerdLocalPublicTest: workerdTest,
  };
}

async function main() {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p6-bench-"));
  const completeBundleDir = path.join(REPO_ROOT, "workspace", "api-bundles", RELEASE_ID);
  const completeJsonPath = path.join(completeBundleDir, "retrieval-bundle.json");
  const completeGzPath = path.join(completeBundleDir, "retrieval-bundle.json.gz");

  try {
    const completeStat = await fsp.stat(completeJsonPath);
    const completeGzStat = await fsp.stat(completeGzPath);
    const completeManifest = JSON.parse(
      await fsp.readFile(path.join(completeBundleDir, "retrieval-bundle-manifest.json"), "utf8"),
    );

    const publicInfo = await measurePublicBundleSize(tmpRoot);

    // 1. Measure pure Node.js cold load & per-query CPU time in isolated runs
    const memBefore = process.memoryUsage();
    const tLoadStart = performance.now();
    const cpuLoadStart = process.cpuUsage();
    const bundle: RetrievalBundle = await loadRetrievalBundleFromFile(completeJsonPath);
    const service = new ProbeRetrievalService(bundle);
    const cpuLoadDelta = process.cpuUsage(cpuLoadStart);
    const loadWallMs = Number((performance.now() - tLoadStart).toFixed(2));
    const memAfter = process.memoryUsage();

    const sampleQueries = [
      "¿Dónde está el conector DLC en el Probe 24V europeo 1993 STAR VPWR?",
      "tightening torque flywheel vs driveplate KL-DE 2.5L V6",
      "cooling fan PA18480-D relays 2.5L",
      "electroventilador 2.0L FS-DE EQ4008-C",
      "DTC 16 EGR PCM 2J 1993 1994",
      "capacidad aceite motor KL-DE filtro FL 822",
      "fusible interior F/P INJ 30A vs 36A",
      "blower resistor 1993 vs 1994 Probe",
      "brake fluid ESA-M6C25-A wheel lug nuts",
      "PATS transponder key programming 1996 1997",
    ];

    const perQueryCpuMs: number[] = [];
    const perQueryWallMs: number[] = [];
    for (let i = 0; i < 100; i++) {
      const q = sampleQueries[i % sampleQueries.length]!;
      const c0 = process.cpuUsage();
      const w0 = performance.now();
      service.search({ query: q, mode: "hybrid", limit: 5 });
      const w1 = performance.now();
      const cDelta = process.cpuUsage(c0);
      perQueryCpuMs.push((cDelta.user + cDelta.system) / 1000);
      perQueryWallMs.push(w1 - w0);
    }

    // 2. Measure live Node.js 24 HTTP server under concurrency 1, 10, 50, 100
    const srv = await startNodeApiServer({
      bundlePath: completeJsonPath,
      host: "127.0.0.1",
      port: 0,
      accessMode: "bearer-token",
      bearerToken: "bench-secret-token-0123456789abcdef",
      rateLimitMax: 100_000,
      rateLimitWindowMs: 60_000,
      quietLogs: true,
    });
    let nodeHttpResults: Record<string, unknown> = {};
    try {
      const authHeaders = { Authorization: "Bearer bench-secret-token-0123456789abcdef" };
      const c1 = await runHttpConcurrencyBatch(srv.origin, authHeaders, 1, 50);
      const c10 = await runHttpConcurrencyBatch(srv.origin, authHeaders, 10, 100);
      const c50 = await runHttpConcurrencyBatch(srv.origin, authHeaders, 50, 200);
      const c100 = await runHttpConcurrencyBatch(srv.origin, authHeaders, 100, 200);
      const peakMem = process.memoryUsage();
      nodeHttpResults = {
        coldStartMs: srv.coldStartMs,
        memoryMB: {
          rssBeforeLoad: Number((memBefore.rss / 1048576).toFixed(1)),
          rssAfterLoad: Number((memAfter.rss / 1048576).toFixed(1)),
          heapUsedAfterLoad: Number((memAfter.heapUsed / 1048576).toFixed(1)),
          rssPeakAfterConcurrency: Number((peakMem.rss / 1048576).toFixed(1)),
        },
        c1,
        c10,
        c50,
        c100,
      };
    } finally {
      await srv.close();
    }

    // 3. Measure Cloudflare Workers / workerd baseline
    const workersEval = await measureWranglerBundleAndWorkerd(publicInfo.bundleJsonPath, tmpRoot);

    // 4. Build and benchmark real Node.js 24 Docker container (Deploy Target B: Coolify)
    let dockerResults: Record<string, unknown> = { executed: false };
    const dockerCheck = spawnSync("docker", ["info"], { encoding: "utf8" });
    if (dockerCheck.status === 0) {
      const imageTag = "probe-archive-api:bench";
      const containerName = `probe-api-bench-${Date.now()}`;
      const buildStart = performance.now();
      execFileSync(
        "docker",
        ["build", "-f", "deploy/api/Dockerfile", "-t", imageTag, "."],
        { cwd: REPO_ROOT, stdio: "inherit", timeout: 300_000 },
      );
      const dockerBuildMs = Number((performance.now() - buildStart).toFixed(0));
      const imageBytes = Number.parseInt(
        execFileSync("docker", ["image", "inspect", imageTag, "--format", "{{.Size}}"], {
          encoding: "utf8",
        }).trim(),
        10,
      );

      const containerPort = 14380;
      const runStart = performance.now();
      execFileSync(
        "docker",
        [
          "run",
          "-d",
          "--rm",
          "--name",
          containerName,
          "--read-only",
          "--cap-drop",
          "ALL",
          "--security-opt",
          "no-new-privileges:true",
          "--tmpfs",
          "/tmp:noexec,nosuid,size=16m",
          "--memory",
          "512m",
          "-p",
          `127.0.0.1:${containerPort}:4380`,
          "-e",
          "PROBE_API_HOST=0.0.0.0",
          "-e",
          "PROBE_API_PORT=4380",
          "-e",
          "PROBE_API_ACCESS_MODE=bearer-token",
          "-e",
          "PROBE_API_BEARER_TOKEN=bench-docker-token-0123456789abcdef",
          "-e",
          "PROBE_API_BUNDLE_PATH=/data/api-bundle/retrieval-bundle.json.gz",
          "-e",
          "PROBE_API_RATE_LIMIT_MAX=100000",
          "-v",
          `${completeBundleDir}:/data/api-bundle:ro`,
          imageTag,
        ],
        { encoding: "utf8" },
      );

      try {
        let ready = false;
        while (performance.now() - runStart < 25_000) {
          try {
            const res = await fetch(`http://127.0.0.1:${containerPort}/health`);
            if (res.ok) {
              ready = true;
              break;
            }
          } catch {
            // wait
          }
          await new Promise((r) => setTimeout(r, 150));
        }
        const containerColdReadyMs = Number((performance.now() - runStart).toFixed(2));
        if (ready) {
          const authHeaders = { Authorization: "Bearer bench-docker-token-0123456789abcdef" };
          const statsIdle = execFileSync(
            "docker",
            ["stats", "--no-stream", "--format", "{{.MemUsage}}|{{.CPUPerc}}", containerName],
            { encoding: "utf8" },
          ).trim();
          const c1 = await runHttpConcurrencyBatch(`http://127.0.0.1:${containerPort}`, authHeaders, 1, 50);
          const c10 = await runHttpConcurrencyBatch(`http://127.0.0.1:${containerPort}`, authHeaders, 10, 100);
          const c50 = await runHttpConcurrencyBatch(`http://127.0.0.1:${containerPort}`, authHeaders, 50, 200);
          const c100 = await runHttpConcurrencyBatch(`http://127.0.0.1:${containerPort}`, authHeaders, 100, 200);
          const statsAfter = execFileSync(
            "docker",
            ["stats", "--no-stream", "--format", "{{.MemUsage}}|{{.CPUPerc}}", containerName],
            { encoding: "utf8" },
          ).trim();
          dockerResults = {
            executed: true,
            imageTag,
            imageSizeBytes: imageBytes,
            imageSizeMiB: Number((imageBytes / 1048576).toFixed(2)),
            dockerBuildMs,
            containerColdReadyMs,
            dockerStatsIdle: statsIdle,
            dockerStatsAfterLoad: statsAfter,
            c1,
            c10,
            c50,
            c100,
          };
        }
      } finally {
        try {
          execFileSync("docker", ["stop", containerName], { stdio: "ignore" });
        } catch {
          // ignore
        }
      }
    }

    const report = {
      schemaVersion: "1.0.0",
      generatedAt: new Date().toISOString(),
      environment: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        cpuModel: os.cpus()[0]?.model ?? "unknown",
        cpuCores: os.cpus().length,
        totalRamMB: Number((os.totalmem() / 1048576).toFixed(0)),
      },
      artifacts: {
        complete: {
          releaseId: RELEASE_ID,
          bundleJsonBytes: completeStat.size,
          bundleJsonMiB: Number((completeStat.size / 1048576).toFixed(2)),
          bundleGzipBytes: completeGzStat.size,
          bundleGzipMiB: Number((completeGzStat.size / 1048576).toFixed(2)),
          counts: completeManifest.counts,
        },
        public: {
          bundleJsonBytes: publicInfo.bundleBytes,
          bundleGzipBytes: publicInfo.bundleGzipBytes,
          counts: publicInfo.counts,
        },
      },
      engineMicrobenchmark: {
        loadWallMs,
        loadCpuMs: Number(((cpuLoadDelta.user + cpuLoadDelta.system) / 1000).toFixed(2)),
        search100QueriesCpuMs: summarizeLatency(perQueryCpuMs),
        search100QueriesWallMs: summarizeLatency(perQueryWallMs),
      },
      targetA_cloudflareWorkers: {
        publishedFreeLimits: {
          cpuMsPerInvocation: 10,
          isolateMemoryMB: 128,
          compressedScriptLimitBytes: 3 * 1024 * 1024,
          staticAssetSingleFileLimitBytes: 25 * 1024 * 1024,
        },
        ...workersEval,
      },
      targetB_nodeDockerCoolify: {
        vpsAvailableDiskBytes: 8 * 1024 * 1024 * 1024,
        hostNodeHttp: nodeHttpResults,
        dockerContainer: dockerResults,
      },
    };

    const outPath = path.join(REPO_ROOT, "reports", "phase6-api-benchmark.json");
    await fsp.writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log("Wrote benchmark report to", outPath);
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
