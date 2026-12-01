import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { listRetainedReleases, resolveReleaseConfig, resolveReleaseDir } from "./config.js";
import {
  appendDeploymentLedger,
  manifestHasNonPublicSources,
  readDeploymentLedger,
} from "./deploy.js";
import type { MediaObjectManifestItem } from "./prepare.js";
import { buildRcloneTargetSpec, rcloneListObjectsRecursive } from "./rclone.adapter.js";
import { runReleaseValidate } from "./validate.js";
import { wranglerDeployStaticAssets } from "./wrangler.adapter.js";

export interface RollbackResult {
  targetReleaseId: string;
  previousLatestReleaseId?: string;
  dryRun: boolean;
  verifiedMediaObjects: number;
  missingMediaObjects: number;
  reuploadsRequired: 0;
  wranglerCommand: string;
  ok: boolean;
}

export async function runReleaseRollback(options: {
  repoRoot?: string;
  toReleaseId?: string;
  targetDir?: string;
  remoteName?: string;
  bucketName?: string;
  allowLocalUrls?: boolean;
  dryRun?: boolean;
} = {}): Promise<RollbackResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const retained = await listRetainedReleases(repoRoot);
  if (retained.length === 0) {
    throw new Error("No releases available for rollback.");
  }

  const current = await resolveReleaseDir(repoRoot).catch(() => null);
  const retainedIds = new Set(retained.map((r) => r.releaseId));
  const ledger = await readDeploymentLedger(repoRoot);
  const liveEntries = ledger.filter(
    (e) => (e.action === "deploy" || e.action === "rollback") && retainedIds.has(e.releaseId),
  );
  const latestDeployedId = liveEntries.at(-1)?.releaseId;
  const activeReferenceId = latestDeployedId ?? current?.releaseId;

  let targetId = options.toReleaseId;
  if (!targetId || targetId === "previous") {
    const prevFromLedger = latestDeployedId
      ? [...liveEntries].reverse().find((e) => e.releaseId !== latestDeployedId)
      : undefined;
    if (prevFromLedger) {
      targetId = prevFromLedger.releaseId;
    } else {
      const prevRetained = retained.find((r) => r.releaseId !== activeReferenceId);
      if (!prevRetained) {
        throw new Error(
          "No distinct previous release available for rollback (only one release exists).",
        );
      }
      targetId = prevRetained.releaseId;
    }
  }

  const { releaseDir: targetDir, manifest: targetManifest } = await resolveReleaseDir(
    repoRoot,
    targetId,
  );
  const cfg = await resolveReleaseConfig({
    repoRoot,
    r2BucketName: options.bucketName ?? targetManifest.cloudflareTarget.r2BucketName,
    rcloneRemoteName: options.remoteName,
  });

  if (
    !options.dryRun &&
    manifestHasNonPublicSources(targetManifest) &&
    targetManifest.environment !== "production-access"
  ) {
    throw new Error(
      `Refusing live rollback of non-public sources (${targetId}, env='${targetManifest.environment}'). Only 'production-access' behind Cloudflare Access is permitted.`,
    );
  }

  const val = await runReleaseValidate({
    repoRoot,
    releaseId: targetId,
    allowLocalUrls: options.allowLocalUrls ?? targetManifest.environment === "local-preview",
  });
  if (!val.ok) {
    throw new Error(
      `Cannot rollback to invalid release '${targetId}': ${val.errors.slice(0, 3).join("; ")}`,
    );
  }

  const mediaItems: MediaObjectManifestItem[] = (
    await fsp.readFile(path.join(targetDir, targetManifest.mediaManifestPath), "utf8")
  )
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as MediaObjectManifestItem);

  let verifiedMediaObjects = 0;
  let missingMediaObjects = 0;

  const verifyRemoteBucket = Boolean(
    options.targetDir ||
      options.remoteName ||
      !options.dryRun ||
      (targetManifest.environment.startsWith("production-") && !options.allowLocalUrls),
  );

  if (verifyRemoteBucket) {
    const spec = buildRcloneTargetSpec({
      targetDir: options.targetDir,
      remoteName: cfg.rcloneRemoteName,
      bucketName: cfg.r2BucketName,
    });
    const remoteObjs = await rcloneListObjectsRecursive({
      repoRoot,
      target: spec.target,
      isLocalFilesystem: spec.isLocalFilesystem,
    });
    const remoteSizes = new Map(remoteObjs.map((o) => [o.Path.replace(/\\/g, "/"), o.Size]));
    for (const m of mediaItems) {
      if (remoteSizes.get(m.mediaKey) === m.sizeBytes) verifiedMediaObjects++;
      else missingMediaObjects++;
    }
  } else {
    for (const m of mediaItems) {
      const staged = path.join(targetDir, "media-stage", m.mediaKey);
      if (fs.existsSync(staged) && (await fsp.stat(staged)).size === m.sizeBytes) {
        verifiedMediaObjects++;
      } else {
        missingMediaObjects++;
      }
    }
  }

  if (missingMediaObjects > 0) {
    throw new Error(
      `Rollback integrity check failed: ${missingMediaObjects} versioned media object(s) missing for ${targetId}.`,
    );
  }

  const deployRes = await wranglerDeployStaticAssets({
    repoRoot,
    configPath: path.join(targetDir, "wrangler.release.jsonc"),
    cwd: targetDir,
    dryRun: options.dryRun,
    tag: `${targetId}-rollback`,
    message: `Rollback Probe Archive to ${targetId}`,
  });

  if (!options.dryRun) {
    targetManifest.deployment.webDeployed = true;
    targetManifest.deployment.webDeployedAt = new Date().toISOString();
    targetManifest.deployment.rolledBackFromReleaseId = activeReferenceId;
    await writeJsonAtomic(path.join(targetDir, "release-manifest.json"), targetManifest);
  }

  await appendDeploymentLedger(repoRoot, {
    timestamp: new Date().toISOString(),
    action: options.dryRun ? "rollback_dry_run" : "rollback",
    releaseId: targetId,
    rolledBackFromReleaseId: activeReferenceId,
    verifiedMediaObjects,
    reuploadsRequired: 0,
    durationMs: deployRes.durationMs,
  });

  console.log(
    `[rollback] ${options.dryRun ? "DRY-RUN " : ""}Target=${targetId}: verifiedMedia=${verifiedMediaObjects}/${mediaItems.length}, reuploadsRequired=0 (immutable hash keys preserved).`,
  );

  return {
    targetReleaseId: targetId,
    previousLatestReleaseId: activeReferenceId,
    dryRun: Boolean(options.dryRun),
    verifiedMediaObjects,
    missingMediaObjects,
    reuploadsRequired: 0,
    wranglerCommand: deployRes.command,
    ok: deployRes.exitCode === 0 && missingMediaObjects === 0,
  };
}
