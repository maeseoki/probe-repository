import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { listRetainedReleases, resolveReleaseConfig, resolveReleaseDir } from "./config.js";
import type { MediaObjectManifestItem } from "./prepare.js";
import { formatByteCount } from "./progress.js";
import { buildRcloneTargetSpec, rcloneListObjectsRecursive } from "./rclone.adapter.js";

export interface ReleaseMediaPlan {
  generatedAt: string;
  releaseId: string;
  target: string;
  compareMode: "r2_remote" | "local_dir" | "previous_release";
  totalObjects: number;
  totalBytes: number;
  newObjectsCount: number;
  newObjectsBytes: number;
  reusedObjectsCount: number;
  reusedObjectsBytes: number;
  sizeMismatchCount: number;
  estimatedClassAOps: number;
  estimatedMonthlyStorageUsd: number;
  estimatedIncrementalClassACostUsd: number;
  newMediaKeysSample: string[];
  sizeMismatchKeys: string[];
}

export async function runReleasePlan(options: {
  repoRoot?: string;
  releaseId?: string;
  targetDir?: string;
  remoteName?: string;
  bucketName?: string;
  againstPreviousRelease?: boolean;
} = {}): Promise<ReleaseMediaPlan> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const cfg = await resolveReleaseConfig({
    repoRoot,
    r2BucketName: options.bucketName,
    rcloneRemoteName: options.remoteName,
  });
  const { releaseId, releaseDir, manifest } = await resolveReleaseDir(repoRoot, options.releaseId);

  const mediaItems: MediaObjectManifestItem[] = (
    await fsp.readFile(path.join(releaseDir, manifest.mediaManifestPath), "utf8")
  )
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as MediaObjectManifestItem);

  const existingSizes = new Map<string, number>();
  let compareMode: ReleaseMediaPlan["compareMode"] = "previous_release";
  let targetLabel = "(none)";

  if (options.targetDir) {
    const spec = buildRcloneTargetSpec({ targetDir: options.targetDir });
    compareMode = "local_dir";
    targetLabel = spec.displayLabel;
    const remoteObjs = await rcloneListObjectsRecursive({
      repoRoot,
      target: spec.target,
      isLocalFilesystem: true,
    });
    for (const obj of remoteObjs) {
      existingSizes.set(obj.Path.replace(/\\/g, "/"), obj.Size);
    }
  } else if (!options.againstPreviousRelease && (options.remoteName || process.env.R2_USE_REMOTE_PLAN === "1")) {
    const spec = buildRcloneTargetSpec({
      remoteName: cfg.rcloneRemoteName,
      bucketName: cfg.r2BucketName,
    });
    compareMode = "r2_remote";
    targetLabel = spec.displayLabel;
    const remoteObjs = await rcloneListObjectsRecursive({
      repoRoot,
      target: spec.target,
      isLocalFilesystem: false,
    });
    for (const obj of remoteObjs) {
      existingSizes.set(obj.Path.replace(/\\/g, "/"), obj.Size);
    }
  } else {
    const retained = await listRetainedReleases(repoRoot);
    const prev = retained.find((r) => r.releaseId !== releaseId);
    compareMode = "previous_release";
    if (prev) {
      const prevDir = path.join(repoRoot, "workspace", "releases", prev.releaseId);
      const prevMediaPath = path.join(prevDir, prev.mediaManifestPath);
      if (fs.existsSync(prevMediaPath)) {
        targetLabel = `release:${prev.releaseId}`;
        for (const line of (await fsp.readFile(prevMediaPath, "utf8")).split(/\r?\n/).filter(Boolean)) {
          const item = JSON.parse(line) as MediaObjectManifestItem;
          existingSizes.set(item.mediaKey, item.sizeBytes);
        }
      }
    }
  }

  let newObjectsCount = 0;
  let newObjectsBytes = 0;
  let reusedObjectsCount = 0;
  let reusedObjectsBytes = 0;
  const sizeMismatchKeys: string[] = [];
  const newMediaKeysSample: string[] = [];

  for (const item of mediaItems) {
    const existingSize = existingSizes.get(item.mediaKey);
    if (existingSize === undefined) {
      newObjectsCount++;
      newObjectsBytes += item.sizeBytes;
      if (newMediaKeysSample.length < 20) newMediaKeysSample.push(item.mediaKey);
    } else if (existingSize !== item.sizeBytes) {
      sizeMismatchKeys.push(item.mediaKey);
    } else {
      reusedObjectsCount++;
      reusedObjectsBytes += item.sizeBytes;
    }
  }

  const totalBytes = mediaItems.reduce((sum, item) => sum + item.sizeBytes, 0);
  const decimalGb = totalBytes / 1_000_000_000;
  const billableGbBeyondFree = Math.max(0, decimalGb - 10);
  const estimatedMonthlyStorageUsd = Math.round(billableGbBeyondFree * 0.015 * 10000) / 10000;
  const estimatedClassAOps = newObjectsCount + 1;
  const billableClassAMillions = Math.max(0, (estimatedClassAOps - 1_000_000) / 1_000_000);
  const estimatedIncrementalClassACostUsd =
    Math.round(billableClassAMillions * 4.5 * 10000) / 10000;

  const plan: ReleaseMediaPlan = {
    generatedAt: new Date().toISOString(),
    releaseId,
    target: targetLabel,
    compareMode,
    totalObjects: mediaItems.length,
    totalBytes,
    newObjectsCount,
    newObjectsBytes,
    reusedObjectsCount,
    reusedObjectsBytes,
    sizeMismatchCount: sizeMismatchKeys.length,
    estimatedClassAOps,
    estimatedMonthlyStorageUsd,
    estimatedIncrementalClassACostUsd,
    newMediaKeysSample,
    sizeMismatchKeys,
  };

  await writeJsonAtomic(path.join(releaseDir, "media-plan.json"), plan);
  console.log(
    `[plan] Release ${releaseId} vs ${targetLabel}: total=${mediaItems.length} (${formatByteCount(totalBytes)}), new=${newObjectsCount} (${formatByteCount(newObjectsBytes)}), reused=${reusedObjectsCount} (${formatByteCount(reusedObjectsBytes)}), mismatch=${sizeMismatchKeys.length}.`,
  );
  return plan;
}
