import path from "node:path";
import fsp from "node:fs/promises";
import { runCommand } from "../adapters/process-runner.js";
import { buildToolEnv, DEFAULT_REPO_ROOT, resolveReleaseBinary } from "../adapters/tool-resolver.js";
import { redactSecrets } from "./config.js";

export interface RcloneObjectEntry {
  Path: string;
  Name: string;
  Size: number;
  MimeType?: string;
  ModTime?: string;
  IsDir: boolean;
}

export function getRclonePathOrThrow(repoRoot: string = DEFAULT_REPO_ROOT): string {
  const resolved = resolveReleaseBinary("rclone", repoRoot);
  if (!resolved.path) {
    throw new Error(
      "Official rclone (>= 1.76.0, non-DEV) not found in PATH or workspace/.tools/sysroot. Run 'pnpm bootstrap:tools' or 'node scripts/install-rclone.mjs --system'.",
    );
  }
  return resolved.path;
}

export function buildRcloneTargetSpec(options: {
  targetDir?: string;
  remoteName?: string;
  bucketName?: string;
  prefix?: string;
}): { target: string; isLocalFilesystem: boolean; displayLabel: string } {
  const prefix = (options.prefix ?? "").replace(/^\/+|\/+$/g, "");
  if (options.targetDir) {
    const abs = path.resolve(options.targetDir);
    const full = prefix ? path.join(abs, prefix) : abs;
    return {
      target: full,
      isLocalFilesystem: true,
      displayLabel: full,
    };
  }
  const remote = options.remoteName ?? "r2-probe";
  const bucket = options.bucketName ?? "probe-archive-media";
  const target = prefix ? `${remote}:${bucket}/${prefix}` : `${remote}:${bucket}`;
  return {
    target,
    isLocalFilesystem: false,
    displayLabel: target,
  };
}

export async function rcloneListObjectsRecursive(options: {
  repoRoot?: string;
  target: string;
  isLocalFilesystem: boolean;
}): Promise<RcloneObjectEntry[]> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  if (options.isLocalFilesystem) {
    try {
      await fsp.access(options.target);
    } catch {
      return [];
    }
  }
  const rclone = getRclonePathOrThrow(repoRoot);
  const res = await runCommand(
    rclone,
    ["lsjson", "--recursive", "--files-only", "--no-mimetype", "--no-modtime", options.target],
    { env: buildToolEnv(repoRoot), timeoutMs: 300_000 },
  ).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    if (/directory not found|not found/i.test(msg) && options.isLocalFilesystem) {
      return { stdout: "[]", stderr: "", exitCode: 0, durationMs: 0 };
    }
    throw err;
  });

  const parsed = JSON.parse(res.stdout || "[]") as RcloneObjectEntry[];
  return parsed.filter((item) => !item.IsDir);
}

export async function rcloneCopyIncremental(options: {
  repoRoot?: string;
  sourceDir: string;
  target: string;
  isLocalFilesystem: boolean;
  transfers?: number;
  checkers?: number;
  retries?: number;
  dryRun?: boolean;
  logFilePath?: string;
}): Promise<{ command: string; exitCode: number; stdout: string; stderr: string; durationMs: number }> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const rclone = getRclonePathOrThrow(repoRoot);
  const transfers = Math.max(1, Math.min(64, options.transfers ?? 16));
  const checkers = Math.max(1, Math.min(64, options.checkers ?? 32));
  const retries = Math.max(1, Math.min(20, options.retries ?? 5));

  const args: string[] = [
    "copy",
    options.sourceDir,
    options.target,
    "--ignore-existing",
    "--transfers",
    String(transfers),
    "--checkers",
    String(checkers),
    "--retries",
    String(retries),
    "--stats",
    "5s",
    "--stats-one-line",
  ];

  if (!options.isLocalFilesystem) {
    args.push(
      "--fast-list",
      "--s3-no-check-bucket",
      "--header-upload",
      "Cache-Control: public, max-age=31536000, immutable",
    );
  }
  if (options.dryRun) {
    args.push("--dry-run");
  }
  if (options.logFilePath) {
    await fsp.mkdir(path.dirname(options.logFilePath), { recursive: true });
    args.push("--use-json-log", "--log-level", "INFO", "--log-file", options.logFilePath);
  }

  const res = await runCommand(rclone, args, {
    env: buildToolEnv(repoRoot),
    timeoutMs: 3_600_000,
  });

  return {
    command: redactSecrets(`${rclone} ${args.join(" ")}`),
    exitCode: res.exitCode,
    stdout: redactSecrets(res.stdout),
    stderr: redactSecrets(res.stderr),
    durationMs: res.durationMs,
  };
}

export async function rcloneDeleteSingleObject(options: {
  repoRoot?: string;
  target: string;
  relativeKey: string;
}): Promise<void> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const rclone = getRclonePathOrThrow(repoRoot);
  const cleanTarget = options.target.replace(/\/+$/, "");
  const cleanKey = options.relativeKey.replace(/^\/+/, "");
  const objectUri = cleanTarget.includes(":")
    ? `${cleanTarget}/${cleanKey}`
    : path.join(cleanTarget, cleanKey);
  await runCommand(rclone, ["deletefile", objectUri], {
    env: buildToolEnv(repoRoot),
    timeoutMs: 60_000,
  });
}
