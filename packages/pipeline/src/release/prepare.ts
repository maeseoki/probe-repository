import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  ReleaseManifestSchema,
  SCHEMA_VERSION,
  type ReleaseEnvironment,
  type ReleaseIndexingPolicy,
  type ReleaseManifest,
} from "@probe/core";
import { runCommand } from "../adapters/process-runner.js";
import {
  runWithConcurrency,
  sha256Buffer,
  sha256File,
  writeFileAtomic,
  writeJsonAtomic,
} from "../adapters/fs-atomic.js";
import {
  buildToolEnv,
  DEFAULT_REPO_ROOT,
  diagnoseEnvironment,
  diagnoseReleaseTools,
} from "../adapters/tool-resolver.js";
import { loadExportProfilesConfig, loadSourceRegistry } from "../shared.js";
import { runValidation } from "../validation/index.js";
import {
  assertReleaseConfigSafe,
  getReleasesRoot,
  redactSecrets,
  resolveReleaseConfig,
  walkDirRecursive,
  WORKERS_STATIC_MAX_FILE_BYTES,
  WORKERS_STATIC_MAX_FILES,
} from "./config.js";
import { buildReleaseApiBundle } from "./api-bundle.js";
import { formatByteCount, ProgressReporter } from "./progress.js";

export interface WebFileManifestItem {
  path: string;
  sizeBytes: number;
  sha256: string;
}

export interface MediaObjectManifestItem {
  mediaKey: string;
  sourceRelPath: string;
  sha256: string;
  sizeBytes: number;
  contentType: string;
  sourceId: string;
  kind: string;
}

export interface ReleasePrepareOptions {
  repoRoot?: string;
  releaseId?: string;
  profile?: string;
  environment?: ReleaseEnvironment;
  indexingPolicy?: ReleaseIndexingPolicy;
  mediaVersioning?: "none" | "content-hash";
  siteUrl?: string;
  mediaBaseUrl?: string;
  workerName?: string;
  r2BucketName?: string;
  allowLocalUrls?: boolean;
  allowReduced?: boolean;
  verifyOriginals?: boolean;
  skipCorpusValidation?: boolean;
}

export interface ReleasePrepareResult {
  releaseId: string;
  releaseDir: string;
  manifestPath: string;
  manifest: ReleaseManifest;
}

function buildDefaultReleaseId(profile: string, shortSha: string): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "z")
    .toLowerCase();
  const safeProfile = profile.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const safeSha = shortSha.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "nogit";
  return `${stamp}-${safeProfile}-${safeSha}`;
}

async function readGitState(repoRoot: string): Promise<{
  commitSha: string;
  shortSha: string;
  branch: string;
  dirty: boolean;
  dirtyFilesCount: number;
}> {
  const [shaRes, branchRes, statusRes] = await Promise.all([
    runCommand("git", ["rev-parse", "HEAD"], { cwd: repoRoot }).catch(() => ({
      stdout: "0000000",
    })),
    runCommand("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: repoRoot }).catch(() => ({
      stdout: "unknown",
    })),
    runCommand("git", ["status", "--short"], { cwd: repoRoot }).catch(() => ({ stdout: "" })),
  ]);
  const commitSha = shaRes.stdout.trim() || "0000000";
  const dirtyLines = statusRes.stdout.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return {
    commitSha,
    shortSha: commitSha.slice(0, 7),
    branch: branchRes.stdout.trim() || "unknown",
    dirty: dirtyLines.length > 0,
    dirtyFilesCount: dirtyLines.length,
  };
}

async function computeSchemasDigest(repoRoot: string): Promise<{ count: number; sha256: string }> {
  const schemasDir = path.join(repoRoot, "schemas", "v1");
  const files = (await walkDirRecursive(schemasDir)).filter((f) => f.endsWith(".json"));
  const parts: string[] = [];
  for (const file of files) {
    parts.push(`${path.basename(file)}:${await sha256File(file)}`);
  }
  return {
    count: files.length,
    sha256: sha256Buffer(parts.join("\n")),
  };
}

export async function runReleasePrepare(
  options: ReleasePrepareOptions = {},
): Promise<ReleasePrepareResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const cfg = await resolveReleaseConfig({
    repoRoot,
    profile: options.profile,
    environment: options.environment,
    indexingPolicy: options.indexingPolicy,
    mediaVersioning: options.mediaVersioning,
    siteUrl: options.siteUrl,
    mediaBaseUrl: options.mediaBaseUrl,
    workerName: options.workerName,
    r2BucketName: options.r2BucketName,
  });
  const configWarnings = await assertReleaseConfigSafe(cfg, {
    allowLocalUrls: options.allowLocalUrls,
    allowReduced: options.allowReduced,
  });

  const profilesCfg = await loadExportProfilesConfig(repoRoot);
  const profileSpec = profilesCfg.profiles[cfg.profile]!;
  const registry = await loadSourceRegistry(repoRoot);
  const gitState = await readGitState(repoRoot);

  // 1. Validate corpus and originals integrity
  console.log(`[prepare] Validating repository contracts (${cfg.profile} / ${cfg.environment})...`);
  const valReport = options.skipCorpusValidation
    ? { ok: true, errors: [], warnings: [] }
    : await runValidation({
        repoRoot,
        verifyOriginalHashes: Boolean(options.verifyOriginals),
      });
  if (!valReport.ok) {
    throw new Error(
      `Corpus validation failed (${valReport.errors.length} error(s)): ${valReport.errors[0]?.message ?? "unknown"}`,
    );
  }

  // 2. Inspect source originals on disk for provenance manifest
  const includedSources = registry.sources.filter(
    (s) =>
      profileSpec.allowedPublicationStatuses.some((st) => st === s.publicationStatus) &&
      (!profileSpec.includeSourceIds || profileSpec.includeSourceIds.includes(s.sourceId)) &&
      !profileSpec.excludeSourceIds.includes(s.sourceId),
  );
  const releaseSources = [];
  for (const s of includedSources) {
    const absOriginal = path.join(repoRoot, s.relativePath);
    const verified =
      fs.existsSync(absOriginal) && (await sha256File(absOriginal)) === s.sha256;
    releaseSources.push({
      sourceId: s.sourceId,
      title: s.title,
      edition: s.edition,
      publicationStatus: s.publicationStatus,
      sha256: s.sha256,
      sizeBytes: s.sizeBytes,
      pageCount: s.pageCount,
      originalVerifiedOnDisk: verified,
    });
  }

  // 3. Allocate isolated workspace/releases/<releaseId> directory
  const releaseId =
    options.releaseId ?? buildDefaultReleaseId(cfg.profile, gitState.shortSha);
  const releasesRoot = getReleasesRoot(repoRoot);
  const releaseDir = path.join(releasesRoot, releaseId);
  if (fs.existsSync(releaseDir)) {
    throw new Error(
      `Release directory already exists: ${releaseDir}. Releases are immutable; use a new releaseId.`,
    );
  }
  const webDir = path.join(releaseDir, "web");
  const mediaStageDir = path.join(releaseDir, "media-stage");
  const logsDir = path.join(releaseDir, "logs");
  await fsp.mkdir(webDir, { recursive: true });
  await fsp.mkdir(mediaStageDir, { recursive: true });
  await fsp.mkdir(logsDir, { recursive: true });

  // 4. Build @probe/site cleanly for this release profile + URLs
  console.log(
    `[prepare] Building static site -> SITE_URL=${cfg.siteUrl} | MEDIA=${cfg.mediaBaseUrl || "(local /media)"} | VERSIONING=${cfg.mediaVersioning}`,
  );
  const siteBuildEnv: NodeJS.ProcessEnv = {
    ...buildToolEnv(repoRoot),
    PROBE_PROFILE: cfg.profile,
    PROBE_ENV: cfg.environment,
    PROBE_INDEXING_POLICY: cfg.indexingPolicy,
    PROBE_MEDIA_VERSIONING: cfg.mediaVersioning,
    SITE_URL: cfg.siteUrl,
    PUBLIC_MEDIA_BASE_URL: cfg.mediaBaseUrl,
  };
  const buildRes = await runCommand("pnpm", ["--filter", "@probe/site", "build"], {
    cwd: repoRoot,
    env: siteBuildEnv,
    timeoutMs: 900_000,
  });
  await writeFileAtomic(
    path.join(logsDir, "site-build.log"),
    redactSecrets(`${buildRes.stdout}\n${buildRes.stderr}`),
  );

  // 5. Copy site/dist -> releaseDir/web/ (regular independent files, zero hardlinks in web/)
  const siteDistDir = path.join(repoRoot, "site", "dist");
  const distFiles = await walkDirRecursive(siteDistDir);
  const webStats = await Promise.all(distFiles.map((f) => fsp.stat(f)));
  const totalWebBytesEst = webStats.reduce((sum, st) => sum + st.size, 0);
  const webReporter = new ProgressReporter({
    stage: "stage-web",
    totalItems: distFiles.length,
    totalBytes: totalWebBytesEst,
  });

  const webItems: WebFileManifestItem[] = new Array(distFiles.length);
  await runWithConcurrency(
    distFiles.map((file, idx) => ({ file, idx })),
    8,
    async ({ file, idx }) => {
      const rel = path.relative(siteDistDir, file).replace(/\\/g, "/");
      const dst = path.join(webDir, rel);
      await fsp.mkdir(path.dirname(dst), { recursive: true });
      const buf = await fsp.readFile(file);
      await fsp.writeFile(dst, buf);
      const digest = sha256Buffer(buf);
      webItems[idx] = {
        path: rel,
        sizeBytes: buf.length,
        sha256: digest,
      };
      webReporter.tick(1, buf.length);
    },
  );
  webReporter.finish();

  if (cfg.mediaBaseUrl && fs.existsSync(path.join(webDir, "media", "corpus"))) {
    throw new Error(
      `Release build error: ${path.join(webDir, "media/corpus")} should not exist when PUBLIC_MEDIA_BASE_URL is external (${cfg.mediaBaseUrl}).`,
    );
  }

  // 6. Hardlink versioned media objects into releaseDir/media-stage/ (zero extra disk bytes)
  const siteMediaManifestPath = path.join(repoRoot, "site", ".astro", "media-manifest.json");
  const rawSiteMedia = fs.existsSync(siteMediaManifestPath)
    ? (JSON.parse(await fsp.readFile(siteMediaManifestPath, "utf8")) as {
        items?: MediaObjectManifestItem[];
      })
    : { items: [] };
  const mediaObjects: MediaObjectManifestItem[] = (rawSiteMedia.items ?? []).sort((a, b) =>
    a.mediaKey.localeCompare(b.mediaKey),
  );

  const totalMediaBytes = mediaObjects.reduce((s, item) => s + item.sizeBytes, 0);
  const mediaReporter = new ProgressReporter({
    stage: "stage-media",
    totalItems: mediaObjects.length,
    totalBytes: totalMediaBytes,
  });
  let linkedCount = 0;
  let copiedFallbackCount = 0;
  await runWithConcurrency(mediaObjects, 12, async (item) => {
    const srcAbs = path.join(repoRoot, item.sourceRelPath);
    const dstAbs = path.join(mediaStageDir, item.mediaKey);
    await fsp.mkdir(path.dirname(dstAbs), { recursive: true });
    try {
      await fsp.link(srcAbs, dstAbs);
      linkedCount++;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        await fsp.copyFile(srcAbs, dstAbs);
        copiedFallbackCount++;
      }
    }
    mediaReporter.tick(1, item.sizeBytes);
  });
  mediaReporter.finish(`hardlinked=${linkedCount}, copied=${copiedFallbackCount}`);

  // 7. Write JSONL manifests & Wrangler Workers Static Assets config for this immutable release
  const webJsonl = webItems.map((x) => JSON.stringify(x)).join("\n") + (webItems.length ? "\n" : "");
  const mediaJsonl =
    mediaObjects.map((x) => JSON.stringify(x)).join("\n") + (mediaObjects.length ? "\n" : "");
  await writeFileAtomic(path.join(releaseDir, "web-files.jsonl"), webJsonl);
  await writeFileAtomic(path.join(releaseDir, "media-objects.jsonl"), mediaJsonl);

  const wranglerConfig = {
    $schema: "../../../node_modules/wrangler/config-schema.json",
    name: cfg.cloudflareProjectName,
    compatibility_date: "2026-12-01",
    workers_dev: false,
    preview_urls: false,
    assets: {
      directory: "./web",
      html_handling: "auto-trailing-slash",
      not_found_handling: "404-page",
    },
  };
  await writeJsonAtomic(path.join(releaseDir, "wrangler.release.jsonc"), wranglerConfig);

  // 8. Compute exact accounting & limits against Workers Static Assets thresholds
  const buildSummaryPath = path.join(repoRoot, "site", ".astro", "build-summary.json");
  const buildSummary = fs.existsSync(buildSummaryPath)
    ? (JSON.parse(await fsp.readFile(buildSummaryPath, "utf8")) as {
        counts?: Record<string, number>;
      })
    : { counts: {} };

  let webTotalBytes = 0;
  let webMaxFileBytes = 0;
  let webMaxFilePath = "";
  let htmlPages = 0;
  let markdownFiles = 0;
  let chunkFiles = 0;
  let indexFiles = 0;

  for (const w of webItems) {
    webTotalBytes += w.sizeBytes;
    if (w.sizeBytes >= webMaxFileBytes) {
      webMaxFileBytes = w.sizeBytes;
      webMaxFilePath = w.path;
    }
    if (w.path.endsWith(".html")) htmlPages++;
    if (w.path.startsWith("md/") && w.path.endsWith(".md")) {
      markdownFiles++;
      if (w.path.startsWith("md/chunks/")) chunkFiles++;
    }
    if (w.path.startsWith("index/")) indexFiles++;
  }

  let mediaMasterPngs = 0;
  let mediaWebps = 0;
  let mediaMasterBytes = 0;
  let mediaWebpBytes = 0;
  for (const m of mediaObjects) {
    if (m.mediaKey.endsWith(".png")) {
      mediaMasterPngs++;
      mediaMasterBytes += m.sizeBytes;
    } else if (m.mediaKey.endsWith(".webp")) {
      mediaWebps++;
      mediaWebpBytes += m.sizeBytes;
    }
  }

  const [sitePkg, coreEnv, relTools, schemasDigest] = await Promise.all([
    fsp.readFile(path.join(repoRoot, "site", "package.json"), "utf8").then((s) => JSON.parse(s) as {
      dependencies?: Record<string, string>;
    }),
    diagnoseEnvironment(repoRoot),
    diagnoseReleaseTools(repoRoot),
    computeSchemasDigest(repoRoot),
  ]);
  const pnpmRes = await runCommand("pnpm", ["--version"], { cwd: repoRoot }).catch(() => ({
    stdout: "",
  }));

  const summaryCounts = buildSummary.counts ?? {};
  const withinLimits =
    webItems.length <= WORKERS_STATIC_MAX_FILES &&
    webMaxFileBytes <= WORKERS_STATIC_MAX_FILE_BYTES;

  const manifest: ReleaseManifest = ReleaseManifestSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    releaseId,
    createdAt: new Date().toISOString(),
    environment: cfg.environment,
    indexingPolicy: cfg.indexingPolicy,
    profile: cfg.profile,
    editionKind:
      profileSpec.editionKind ??
      (profileSpec.includeCorpusManuals ? "work_local" : "curated_ci"),
    mediaVersioning: cfg.mediaVersioning,
    git: {
      commitSha: gitState.commitSha,
      branch: gitState.branch,
      dirty: gitState.dirty,
      dirtyFilesCount: gitState.dirtyFilesCount,
    },
    urls: {
      siteUrl: cfg.siteUrl,
      mediaBaseUrl: cfg.mediaBaseUrl,
    },
    cloudflareTarget: {
      ...(cfg.cloudflareAccountId ? { accountId: cfg.cloudflareAccountId } : {}),
      workerName: cfg.cloudflareProjectName,
      r2BucketName: cfg.r2BucketName,
    },
    sources: releaseSources,
    toolVersions: {
      node: coreEnv.nodeVersion,
      ...(pnpmRes.stdout.trim() ? { pnpm: pnpmRes.stdout.trim() } : {}),
      ...(sitePkg.dependencies?.astro ? { astro: sitePkg.dependencies.astro } : {}),
      ...(sitePkg.dependencies?.["@astrojs/starlight"]
        ? { starlight: sitePkg.dependencies["@astrojs/starlight"] }
        : {}),
      ...(relTools.wrangler.version ? { wrangler: relTools.wrangler.version } : {}),
      ...(relTools.rclone.version ? { rclone: relTools.rclone.version } : {}),
    },
    contractVersions: {
      coreSchemaVersion: SCHEMA_VERSION,
      schemaCount: schemasDigest.count,
      schemasSha256: schemasDigest.sha256,
    },
    counts: {
      htmlPages,
      staticWebFiles: webItems.length,
      markdownFiles,
      chunkFiles,
      indexFiles,
      mediaObjects: mediaObjects.length,
      mediaMasterPngs,
      mediaWebps,
      sections: summaryCounts.sectionsCount ?? 0,
      figures: summaryCounts.figuresCount ?? 0,
      tables: summaryCounts.tablesCount ?? 0,
      technicalRecords: summaryCounts.technicalRecordsCount ?? 0,
      overridesApplied: summaryCounts.overridesCount ?? 0,
    },
    sizes: {
      webTotalBytes,
      webMaxFileBytes,
      webMaxFilePath: webMaxFilePath || "index.html",
      mediaTotalBytes: totalMediaBytes,
      mediaMasterBytes,
      mediaWebpBytes,
      combinedTotalBytes: webTotalBytes + totalMediaBytes,
    },
    cloudflareLimits: {
      workersStaticMaxFiles: WORKERS_STATIC_MAX_FILES,
      workersStaticMaxFileBytes: WORKERS_STATIC_MAX_FILE_BYTES,
      withinWorkersFreeLimits: withinLimits,
    },
    webArtifactsHash: sha256Buffer(webJsonl),
    mediaArtifactsHash: sha256Buffer(mediaJsonl),
    webManifestPath: "web-files.jsonl",
    mediaManifestPath: "media-objects.jsonl",
    validation: {
      ok: withinLimits,
      corpusValidationOk: valReport.ok,
      errors: withinLimits ? [] : ["Exceeded Workers Static Assets limits"],
      warnings: [
        ...configWarnings,
        ...(gitState.dirty
          ? [`Git working tree had ${gitState.dirtyFilesCount} uncommitted change(s) at release build time.`]
          : []),
      ],
    },
    deployment: {
      mediaUploaded: false,
      webDeployed: false,
      notes: [],
    },
  });

  const manifestPath = path.join(releaseDir, "release-manifest.json");
  await writeJsonAtomic(manifestPath, manifest);
  await writeJsonAtomic(path.join(releasesRoot, "latest.json"), {
    latestReleaseId: releaseId,
    updatedAt: manifest.createdAt,
  });

  // Also precompute the synchronized retrieval API bundle in workspace/api-bundles/<releaseId>/
  const apiBundleRes = await buildReleaseApiBundle({ repoRoot, releaseId });

  console.log(
    `[prepare] Release ${releaseId} ready: web=${webItems.length} files (${formatByteCount(webTotalBytes)}, max ${formatByteCount(webMaxFileBytes)}), media=${mediaObjects.length} objects (${formatByteCount(totalMediaBytes)}), apiBundle=${formatByteCount(apiBundleRes.manifest.bundleSizeBytes)}.`,
  );

  return { releaseId, releaseDir, manifestPath, manifest };
}
