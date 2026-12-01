import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { runWithConcurrency, sha256File, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { walkDirRecursive } from "./config.js";
import { formatByteCount, ProgressReporter } from "./progress.js";

export interface BackupManifestEntry {
  tier: "tier1_irreplaceable" | "tier2_costly_regenerable";
  relativePath: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupRecoveryManifest {
  schemaVersion: "1.0.0";
  generatedAt: string;
  tierSummary: {
    tier1Irreplaceable: { files: number; bytes: number };
    tier2CostlyRegenerable: { files: number; bytes: number };
    tier3FastRegenerable: { files: number; bytes: number };
    totalWorkspaceBytes: number;
  };
  entries: BackupManifestEntry[];
}

const TIER1_DIRS = [
  "sources",
  "overrides",
  "knowledge",
  "projects",
  "benchmarks",
  "schemas",
  "packages",
  "docs",
  "scripts",
  "tests",
  ".github",
  "site/src/components",
  "site/src/config",
  "site/src/lib",
  "site/src/styles",
  "site/scripts",
];

const TIER1_ROOT_FILES = [
  "AGENTS.md",
  "README.md",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.base.json",
  "vitest.config.ts",
  "wrangler.jsonc",
  ".env.example",
  ".gitignore",
  "site/package.json",
  "site/tsconfig.json",
  "site/astro.config.mjs",
  "site/src/content.config.ts",
  "site/public/favicon.svg",
  "site/public/.assetsignore",
];

const TIER2_DIRS = ["corpus", "reports"];
const TIER3_DIRS = [
  "node_modules",
  "packages/core/node_modules",
  "packages/pipeline/node_modules",
  "site/node_modules",
  "site/dist",
  "site/.astro",
  "workspace",
];

async function measureTier3(repoRoot: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  for (const rel of TIER3_DIRS) {
    const abs = path.join(repoRoot, rel);
    const list = await walkDirRecursive(abs);
    files += list.length;
    const stats = await Promise.all(list.map((f) => fsp.stat(f)));
    bytes += stats.reduce((s, st) => s + st.size, 0);
  }
  return { files, bytes };
}

export async function runBackupManifest(options: {
  repoRoot?: string;
  outPath?: string;
} = {}): Promise<{ manifestPath: string; manifest: BackupRecoveryManifest }> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const manifestPath =
    options.outPath ?? path.join(repoRoot, "workspace", "backups", "recovery-manifest.json");

  const targets: Array<{ tier: BackupManifestEntry["tier"]; absPath: string; relPath: string }> = [];

  for (const rel of TIER1_ROOT_FILES) {
    const abs = path.join(repoRoot, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      targets.push({ tier: "tier1_irreplaceable", absPath: abs, relPath: rel });
    }
  }
  for (const dir of TIER1_DIRS) {
    const absDir = path.join(repoRoot, dir);
    for (const f of await walkDirRecursive(absDir)) {
      if (
        f.includes(`${path.sep}dist${path.sep}`) ||
        f.includes(`${path.sep}node_modules${path.sep}`) ||
        f.includes(`${path.sep}.astro${path.sep}`)
      ) {
        continue;
      }
      targets.push({
        tier: "tier1_irreplaceable",
        absPath: f,
        relPath: path.relative(repoRoot, f).replace(/\\/g, "/"),
      });
    }
  }
  for (const dir of TIER2_DIRS) {
    const absDir = path.join(repoRoot, dir);
    for (const f of await walkDirRecursive(absDir)) {
      targets.push({
        tier: "tier2_costly_regenerable",
        absPath: f,
        relPath: path.relative(repoRoot, f).replace(/\\/g, "/"),
      });
    }
  }

  const statList = await Promise.all(targets.map((t) => fsp.stat(t.absPath)));
  const totalHashBytes = statList.reduce((s, st) => s + st.size, 0);
  const reporter = new ProgressReporter({
    stage: "backup-hash",
    totalItems: targets.length,
    totalBytes: totalHashBytes,
  });

  const entries: BackupManifestEntry[] = new Array(targets.length);
  await runWithConcurrency(
    targets.map((t, idx) => ({ t, idx, size: statList[idx]!.size })),
    12,
    async ({ t, idx, size }) => {
      const digest = await sha256File(t.absPath);
      entries[idx] = {
        tier: t.tier,
        relativePath: t.relPath,
        sizeBytes: size,
        sha256: digest,
      };
      reporter.tick(1, size);
    },
  );
  reporter.finish();

  const tier1Entries = entries.filter((e) => e.tier === "tier1_irreplaceable");
  const tier2Entries = entries.filter((e) => e.tier === "tier2_costly_regenerable");
  const tier1Bytes = tier1Entries.reduce((s, e) => s + e.sizeBytes, 0);
  const tier2Bytes = tier2Entries.reduce((s, e) => s + e.sizeBytes, 0);
  const tier3 = await measureTier3(repoRoot);

  const manifest: BackupRecoveryManifest = {
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    tierSummary: {
      tier1Irreplaceable: { files: tier1Entries.length, bytes: tier1Bytes },
      tier2CostlyRegenerable: { files: tier2Entries.length, bytes: tier2Bytes },
      tier3FastRegenerable: tier3,
      totalWorkspaceBytes: tier1Bytes + tier2Bytes + tier3.bytes,
    },
    entries,
  };

  await writeJsonAtomic(manifestPath, manifest);
  console.log(
    `[backup] Recovery manifest written -> ${manifestPath}: Tier1=${tier1Entries.length} (${formatByteCount(tier1Bytes)}), Tier2=${tier2Entries.length} (${formatByteCount(tier2Bytes)}), Tier3=${tier3.files} (${formatByteCount(tier3.bytes)})`,
  );
  return { manifestPath, manifest };
}

export async function runBackupVerify(options: {
  repoRoot?: string;
  manifestPath?: string;
  tier1Only?: boolean;
} = {}): Promise<{ ok: boolean; checked: number; mismatches: string[]; missing: string[] }> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const manifestPath =
    options.manifestPath ?? path.join(repoRoot, "workspace", "backups", "recovery-manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing backup manifest at ${manifestPath}. Run 'pnpm backup:manifest' first.`);
  }
  const manifest = JSON.parse(await fsp.readFile(manifestPath, "utf8")) as BackupRecoveryManifest;
  const targetEntries = options.tier1Only
    ? manifest.entries.filter((e) => e.tier === "tier1_irreplaceable")
    : manifest.entries;

  const totalBytes = targetEntries.reduce((s, e) => s + e.sizeBytes, 0);
  const reporter = new ProgressReporter({
    stage: "backup-verify",
    totalItems: targetEntries.length,
    totalBytes,
  });

  const mismatches: string[] = [];
  const missing: string[] = [];

  await runWithConcurrency(targetEntries, 12, async (entry) => {
    const abs = path.join(repoRoot, entry.relativePath);
    if (!fs.existsSync(abs)) {
      missing.push(entry.relativePath);
      reporter.tick(1, 0, 1);
      return;
    }
    const st = await fsp.stat(abs);
    if (st.size !== entry.sizeBytes) {
      mismatches.push(`${entry.relativePath} (size mismatch)`);
      reporter.tick(1, st.size, 1);
      return;
    }
    const digest = await sha256File(abs);
    if (digest !== entry.sha256) {
      mismatches.push(`${entry.relativePath} (sha256 mismatch)`);
      reporter.tick(1, st.size, 1);
      return;
    }
    reporter.tick(1, st.size);
  });
  reporter.finish();

  const ok = missing.length === 0 && mismatches.length === 0;
  console.log(
    `[backup-verify] checked=${targetEntries.length}, missing=${missing.length}, mismatches=${mismatches.length}, ok=${ok}`,
  );
  return { ok, checked: targetEntries.length, mismatches, missing };
}
