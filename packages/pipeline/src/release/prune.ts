import fsp from "node:fs/promises";
import path from "node:path";
import type { ReleaseManifest } from "@probe/core";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { listRetainedReleases, resolveReleaseConfig } from "./config.js";
import { readDeploymentLedger } from "./deploy.js";
import type { MediaObjectManifestItem } from "./prepare.js";
import { formatByteCount } from "./progress.js";
import {
  buildRcloneTargetSpec,
  rcloneDeleteSingleObject,
  rcloneListObjectsRecursive,
} from "./rclone.adapter.js";

export interface PruneMediaPlan {
  target: string;
  dryRun: boolean;
  retainedReleasesCount: number;
  retainedReleaseIds: string[];
  referencedMediaKeysCount: number;
  targetObjectsCount: number;
  unreferencedObjectsCount: number;
  reclaimableBytes: number;
  unreferencedSample: string[];
  deletedCount: number;
}

export async function runReleasePruneMedia(options: {
  repoRoot?: string;
  keepLast?: number;
  targetDir?: string;
  remoteName?: string;
  bucketName?: string;
  dryRun?: boolean;
  executeDelete?: boolean;
  confirmTarget?: string;
} = {}): Promise<PruneMediaPlan> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const keepLast = Math.max(1, options.keepLast ?? 5);
  const cfg = await resolveReleaseConfig({
    repoRoot,
    r2BucketName: options.bucketName,
    rcloneRemoteName: options.remoteName,
  });
  const spec = buildRcloneTargetSpec({
    targetDir: options.targetDir,
    remoteName: cfg.rcloneRemoteName,
    bucketName: cfg.r2BucketName,
  });
  const mediaListSpec = buildRcloneTargetSpec({
    targetDir: options.targetDir,
    remoteName: cfg.rcloneRemoteName,
    bucketName: cfg.r2BucketName,
    prefix: "media",
  });

  const allReleases = await listRetainedReleases(repoRoot);
  if (allReleases.length === 0) {
    throw new Error("Refusing prune-media: zero retained release manifests found.");
  }

  const protectedById = new Map<string, ReleaseManifest>();
  const protect = (rel: ReleaseManifest | undefined): void => {
    if (rel && !protectedById.has(rel.releaseId)) {
      protectedById.set(rel.releaseId, rel);
    }
  };

  for (const rel of allReleases.slice(0, keepLast)) {
    protect(rel);
  }
  for (const rel of allReleases) {
    if (rel.deployment.webDeployed) protect(rel);
  }
  const ledger = await readDeploymentLedger(repoRoot);
  const latestLiveDeploy = [...ledger]
    .reverse()
    .find((entry) => entry.action === "deploy" || entry.action === "rollback");
  if (latestLiveDeploy) {
    protect(allReleases.find((r) => r.releaseId === latestLiveDeploy.releaseId));
  }
  for (const envName of ["production-access", "production-public", "staging"] as const) {
    protect(allReleases.find((r) => r.environment === envName));
  }

  const retained = [...protectedById.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const referencedKeys = new Set<string>();
  for (const rel of retained) {
    const manifestPath = path.join(
      repoRoot,
      "workspace",
      "releases",
      rel.releaseId,
      rel.mediaManifestPath,
    );
    const raw = await fsp.readFile(manifestPath, "utf8");
    for (const line of raw.split(/\r?\n/).filter(Boolean)) {
      const item = JSON.parse(line) as MediaObjectManifestItem;
      referencedKeys.add(item.mediaKey);
    }
  }

  const remoteObjs = await rcloneListObjectsRecursive({
    repoRoot,
    target: mediaListSpec.target,
    isLocalFilesystem: mediaListSpec.isLocalFilesystem,
  });
  const toMediaKey = (objPath: string): string => {
    const norm = objPath.replace(/\\/g, "/").replace(/^\/+/, "");
    return norm.startsWith("media/") ? norm : `media/${norm}`;
  };

  const unreferenced = remoteObjs.filter((obj) => !referencedKeys.has(toMediaKey(obj.Path)));
  const reclaimableBytes = unreferenced.reduce((s, obj) => s + obj.Size, 0);

  const isDryRun = options.dryRun !== false && !options.executeDelete;
  let deletedCount = 0;

  if (!isDryRun) {
    if (options.confirmTarget !== spec.displayLabel) {
      throw new Error(
        `Safety check: pass --confirm-target "${spec.displayLabel}" along with --execute-delete to delete unreferenced media objects.`,
      );
    }
    for (const obj of unreferenced) {
      await rcloneDeleteSingleObject({
        repoRoot,
        target: spec.target,
        relativeKey: toMediaKey(obj.Path),
      });
      deletedCount++;
    }
  }

  console.log(
    `[prune-media] ${isDryRun ? "DRY-RUN " : ""}target=${spec.displayLabel}: retainedReleases=${retained.length}, referencedKeys=${referencedKeys.size}, targetObjects=${remoteObjs.length}, unreferenced=${unreferenced.length} (${formatByteCount(reclaimableBytes)}), deleted=${deletedCount}.`,
  );

  return {
    target: spec.displayLabel,
    dryRun: isDryRun,
    retainedReleasesCount: retained.length,
    retainedReleaseIds: retained.map((r) => r.releaseId),
    referencedMediaKeysCount: referencedKeys.size,
    targetObjectsCount: remoteObjs.length,
    unreferencedObjectsCount: unreferenced.length,
    reclaimableBytes,
    unreferencedSample: unreferenced.slice(0, 25).map((o) => toMediaKey(o.Path)),
    deletedCount,
  };
}
