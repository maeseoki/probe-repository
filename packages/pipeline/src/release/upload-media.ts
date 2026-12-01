import fsp from "node:fs/promises";
import path from "node:path";
import { writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { resolveReleaseConfig, resolveReleaseDir } from "./config.js";
import type { MediaObjectManifestItem } from "./prepare.js";
import { formatByteCount } from "./progress.js";
import {
  buildRcloneTargetSpec,
  rcloneCopyIncremental,
  rcloneListObjectsRecursive,
} from "./rclone.adapter.js";

export interface UploadMediaResult {
  releaseId: string;
  target: string;
  dryRun: boolean;
  totalObjects: number;
  newObjectsPlanned: number;
  reusedObjectsCount: number;
  verifiedRemoteCount: number;
  missingAfterUploadCount: number;
  sizeMismatchAfterUploadCount: number;
  durationMs: number;
  ok: boolean;
}

export async function runReleaseUploadMedia(options: {
  repoRoot?: string;
  releaseId?: string;
  targetDir?: string;
  remoteName?: string;
  bucketName?: string;
  transfers?: number;
  checkers?: number;
  retries?: number;
  dryRun?: boolean;
} = {}): Promise<UploadMediaResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const cfg = await resolveReleaseConfig({
    repoRoot,
    r2BucketName: options.bucketName,
    rcloneRemoteName: options.remoteName,
    transfers: options.transfers,
    checkers: options.checkers,
    retries: options.retries,
  });
  const { releaseId, releaseDir, manifest } = await resolveReleaseDir(repoRoot, options.releaseId);
  const mediaStageDir = path.join(releaseDir, "media-stage");

  const mediaItems: MediaObjectManifestItem[] = (
    await fsp.readFile(path.join(releaseDir, manifest.mediaManifestPath), "utf8")
  )
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as MediaObjectManifestItem);

  const spec = buildRcloneTargetSpec({
    targetDir: options.targetDir,
    remoteName: cfg.rcloneRemoteName,
    bucketName: cfg.r2BucketName,
  });

  if (!spec.isLocalFilesystem && !options.dryRun && !cfg.rcloneRemoteName) {
    throw new Error("Missing RCLONE_REMOTE_NAME or --target-dir for media upload.");
  }

  // Diff pre-upload for honest summary of new vs reused objects
  const preExisting = new Map<string, number>();
  for (const entry of await rcloneListObjectsRecursive({
    repoRoot,
    target: spec.target,
    isLocalFilesystem: spec.isLocalFilesystem,
  })) {
    preExisting.set(entry.Path.replace(/\\/g, "/"), entry.Size);
  }

  let newObjectsPlanned = 0;
  let reusedObjectsCount = 0;
  for (const item of mediaItems) {
    if (preExisting.get(item.mediaKey) === item.sizeBytes) {
      reusedObjectsCount++;
    } else {
      newObjectsPlanned++;
    }
  }

  const logFile = path.join(releaseDir, "logs", "rclone-upload.jsonl");
  console.log(
    `[upload-media] ${options.dryRun ? "DRY-RUN " : ""}rclone copy (--ignore-existing) -> ${spec.displayLabel} | total=${mediaItems.length}, new=${newObjectsPlanned}, reused=${reusedObjectsCount} (${formatByteCount(manifest.sizes.mediaTotalBytes)})`,
  );

  const copyRes = await rcloneCopyIncremental({
    repoRoot,
    sourceDir: mediaStageDir,
    target: spec.target,
    isLocalFilesystem: spec.isLocalFilesystem,
    transfers: cfg.transfers,
    checkers: cfg.checkers,
    retries: cfg.retries,
    dryRun: options.dryRun,
    logFilePath: logFile,
  });

  let verifiedRemoteCount = preExisting.size;
  let missingAfterUploadCount = 0;
  let sizeMismatchAfterUploadCount = 0;

  if (!options.dryRun) {
    // Post-upload verification checks key presence + exact sizeBytes (avoiding multipart ETag == MD5 fallacy)
    const afterMap = new Map<string, number>();
    for (const entry of await rcloneListObjectsRecursive({
      repoRoot,
      target: spec.target,
      isLocalFilesystem: spec.isLocalFilesystem,
    })) {
      afterMap.set(entry.Path.replace(/\\/g, "/"), entry.Size);
    }
    verifiedRemoteCount = afterMap.size;
    for (const item of mediaItems) {
      const remoteSize = afterMap.get(item.mediaKey);
      if (remoteSize === undefined) {
        missingAfterUploadCount++;
      } else if (remoteSize !== item.sizeBytes) {
        sizeMismatchAfterUploadCount++;
      }
    }

    if (missingAfterUploadCount === 0 && sizeMismatchAfterUploadCount === 0) {
      manifest.deployment.mediaUploaded = true;
      manifest.deployment.mediaTarget = spec.displayLabel;
      manifest.deployment.mediaUploadedAt = new Date().toISOString();
      manifest.deployment.mediaNewObjects = newObjectsPlanned;
      manifest.deployment.mediaReusedObjects = reusedObjectsCount;
      await writeJsonAtomic(path.join(releaseDir, "release-manifest.json"), manifest);
    }
  }

  const ok =
    copyRes.exitCode === 0 &&
    (Boolean(options.dryRun) ||
      (missingAfterUploadCount === 0 && sizeMismatchAfterUploadCount === 0));

  console.log(
    `[upload-media] Done (${copyRes.durationMs} ms): verified=${verifiedRemoteCount}, missing=${missingAfterUploadCount}, sizeMismatch=${sizeMismatchAfterUploadCount}, ok=${ok}`,
  );

  return {
    releaseId,
    target: spec.displayLabel,
    dryRun: Boolean(options.dryRun),
    totalObjects: mediaItems.length,
    newObjectsPlanned,
    reusedObjectsCount,
    verifiedRemoteCount,
    missingAfterUploadCount,
    sizeMismatchAfterUploadCount,
    durationMs: copyRes.durationMs,
    ok,
  };
}
