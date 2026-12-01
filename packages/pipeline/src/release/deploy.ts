import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { ReleaseManifest } from "@probe/core";
import { writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { getReleasesRoot, resolveReleaseDir } from "./config.js";
import { runReleaseValidate } from "./validate.js";
import { wranglerDeployStaticAssets } from "./wrangler.adapter.js";

export interface DeploymentLedgerEntry {
  timestamp: string;
  action: string;
  releaseId: string;
  environment?: string;
  profile?: string;
  gitCommitSha?: string;
  siteUrl?: string;
  mediaBaseUrl?: string;
  deployedUrl?: string;
  rolledBackFromReleaseId?: string;
  verifiedMediaObjects?: number;
  reuploadsRequired?: number;
  durationMs?: number;
}

export interface ReleaseDeployResult {
  releaseId: string;
  environment: string;
  dryRun: boolean;
  wranglerCommand: string;
  deployedUrl?: string;
  durationMs: number;
  ok: boolean;
}

export function manifestHasNonPublicSources(manifest: ReleaseManifest): boolean {
  return manifest.sources.some((s) => s.publicationStatus !== "public");
}

export function isRemoteR2MediaTarget(mediaTarget?: string): boolean {
  if (!mediaTarget) return false;
  if (path.isAbsolute(mediaTarget) || /^[A-Za-z]:[\\/]/.test(mediaTarget)) {
    return false;
  }
  const colonIdx = mediaTarget.indexOf(":");
  return colonIdx > 0 && colonIdx < mediaTarget.length - 1;
}

export async function readDeploymentLedger(repoRoot: string): Promise<DeploymentLedgerEntry[]> {
  const ledgerPath = path.join(getReleasesRoot(repoRoot), "deployments.jsonl");
  if (!fs.existsSync(ledgerPath)) return [];
  const raw = await fsp.readFile(ledgerPath, "utf8");
  const out: DeploymentLedgerEntry[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed) as DeploymentLedgerEntry);
    } catch {
      // Ignore malformed trailing lines without crashing ledger queries
    }
  }
  return out;
}

export async function appendDeploymentLedger(
  repoRoot: string,
  entry: Record<string, unknown>,
): Promise<void> {
  const ledgerPath = path.join(getReleasesRoot(repoRoot), "deployments.jsonl");
  await fsp.mkdir(path.dirname(ledgerPath), { recursive: true });
  await fsp.appendFile(ledgerPath, `${JSON.stringify(entry)}\n`, "utf8");
}

export async function runReleaseDeploy(options: {
  repoRoot?: string;
  releaseId?: string;
  dryRun?: boolean;
  allowLocalUrls?: boolean;
  skipMediaCheck?: boolean;
  tag?: string;
  message?: string;
} = {}): Promise<ReleaseDeployResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const { releaseId, releaseDir, manifest } = await resolveReleaseDir(repoRoot, options.releaseId);

  const val = await runReleaseValidate({
    repoRoot,
    releaseId,
    allowLocalUrls: options.allowLocalUrls,
  });
  if (!val.ok) {
    throw new Error(
      `Release validation failed for ${releaseId}: ${val.errors.slice(0, 3).join("; ")}`,
    );
  }

  if (!options.dryRun && manifestHasNonPublicSources(manifest) && manifest.environment !== "production-access") {
    throw new Error(
      `Refusing live deployment of non-public sources (${releaseId}, env='${manifest.environment}'). Only 'production-access' behind Cloudflare Access is permitted.`,
    );
  }

  if (!options.dryRun && !options.skipMediaCheck && manifest.counts.mediaObjects > 0) {
    if (!manifest.deployment.mediaUploaded) {
      throw new Error(
        `Refusing deploy for ${releaseId}: media objects (${manifest.counts.mediaObjects}) have not been uploaded & verified yet. Run 'pnpm release:upload-media' first.`,
      );
    }
    if (!isRemoteR2MediaTarget(manifest.deployment.mediaTarget)) {
      throw new Error(
        `Refusing deploy for ${releaseId}: recorded mediaTarget '${manifest.deployment.mediaTarget ?? "none"}' is local/non-remote. Upload media to Cloudflare R2 first.`,
      );
    }
  }

  const wranglerConfigPath = path.join(releaseDir, "wrangler.release.jsonc");
  if (!fs.existsSync(wranglerConfigPath)) {
    throw new Error(`Missing wrangler config: ${wranglerConfigPath}`);
  }

  const res = await wranglerDeployStaticAssets({
    repoRoot,
    configPath: wranglerConfigPath,
    cwd: releaseDir,
    dryRun: options.dryRun,
    tag: options.tag ?? releaseId,
    message: options.message ?? `Probe Archive release ${releaseId} (${manifest.profile})`,
  });

  if (!options.dryRun) {
    manifest.deployment.webDeployed = true;
    manifest.deployment.webDeployedAt = new Date().toISOString();
    manifest.deployment.webDeploymentUrl = res.deployedUrl ?? manifest.urls.siteUrl;
    await writeJsonAtomic(path.join(releaseDir, "release-manifest.json"), manifest);
  }

  await appendDeploymentLedger(repoRoot, {
    timestamp: new Date().toISOString(),
    action: options.dryRun ? "deploy_dry_run" : "deploy",
    releaseId,
    environment: manifest.environment,
    profile: manifest.profile,
    gitCommitSha: manifest.git.commitSha,
    siteUrl: manifest.urls.siteUrl,
    mediaBaseUrl: manifest.urls.mediaBaseUrl,
    deployedUrl: res.deployedUrl ?? manifest.urls.siteUrl,
    durationMs: res.durationMs,
  });

  console.log(
    `[deploy] ${options.dryRun ? "DRY-RUN " : ""}Workers Static Assets deploy ${res.exitCode === 0 ? "OK" : "FAILED"} (${releaseId}, ${res.durationMs} ms).`,
  );

  return {
    releaseId,
    environment: manifest.environment,
    dryRun: Boolean(options.dryRun),
    wranglerCommand: res.command,
    deployedUrl: res.deployedUrl,
    durationMs: res.durationMs,
    ok: res.exitCode === 0,
  };
}
