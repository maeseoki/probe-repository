import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCommand } from "./process-runner.js";

export type NativeToolName =
  | "qpdf"
  | "pdfinfo"
  | "pdftotext"
  | "pdfimages"
  | "pdftoppm"
  | "pdftocairo"
  | "tesseract";

export interface ResolvedTool {
  name: NativeToolName;
  available: boolean;
  path: string | null;
  source: "system_path" | "local_sysroot" | "missing";
  version: string | null;
}

export interface EnvironmentDiagnostics {
  platform: string;
  release: string;
  isWsl: boolean;
  arch: string;
  nodeVersion: string;
  cpuCount: number;
  sysrootDir: string;
  sysrootActive: boolean;
  tessdataPrefix: string | null;
  tesseractLanguages: string[];
  tools: Record<NativeToolName, ResolvedTool>;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");

export type ReleaseToolName = "rclone" | "wrangler";

export function isSupportedOfficialRcloneVersion(versionOutput: string | null | undefined): boolean {
  if (!versionOutput) return false;
  const firstLine = versionOutput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!firstLine) return false;
  const match = firstLine.match(/^rclone\s+v?(\d+)\.(\d+)\.(\d+)([^\s]*)/i);
  if (!match) return false;
  const major = Number.parseInt(match[1]!, 10);
  const minor = Number.parseInt(match[2]!, 10);
  const suffix = match[4] ?? "";
  if (/-dev\b/i.test(suffix)) return false;
  return major > 1 || (major === 1 && minor >= 76);
}

export function getSysrootPaths(repoRoot: string = DEFAULT_REPO_ROOT) {
  const localSysroot = path.join(repoRoot, "workspace", ".tools", "sysroot");
  const defaultSysroot = path.join(DEFAULT_REPO_ROOT, "workspace", ".tools", "sysroot");
  const sysrootDir =
    repoRoot !== DEFAULT_REPO_ROOT && !fs.existsSync(localSysroot) && fs.existsSync(defaultSysroot)
      ? defaultSysroot
      : localSysroot;
  const binDir = path.join(sysrootDir, "usr", "bin");
  const libDirs = [
    path.join(sysrootDir, "usr", "lib", "x86_64-linux-gnu"),
    path.join(sysrootDir, "usr", "lib"),
    path.join(sysrootDir, "lib", "x86_64-linux-gnu"),
    path.join(sysrootDir, "lib"),
  ].filter((d) => fs.existsSync(d));

  const tessdataCandidates = [
    path.join(sysrootDir, "usr", "share", "tesseract-ocr", "5", "tessdata"),
    path.join(sysrootDir, "usr", "share", "tesseract-ocr", "4.00", "tessdata"),
    path.join(sysrootDir, "usr", "share", "tesseract-ocr", "tessdata"),
  ];
  const tessdataPrefix = tessdataCandidates.find((d) => fs.existsSync(d)) ?? null;

  return { sysrootDir, binDir, libDirs, tessdataPrefix };
}

function findInPath(binary: string): string | null {
  const pathEnv = process.env.PATH ?? "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, binary);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // continue searching
    }
  }
  return null;
}

export function buildToolEnv(repoRoot: string = DEFAULT_REPO_ROOT): NodeJS.ProcessEnv {
  const { binDir, libDirs, tessdataPrefix } = getSysrootPaths(repoRoot);
  const existingPath = process.env.PATH ?? "";
  const existingLd = process.env.LD_LIBRARY_PATH ?? "";

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: fs.existsSync(binDir) ? `${existingPath}:${binDir}` : existingPath,
    LD_LIBRARY_PATH: [...libDirs, existingLd].filter(Boolean).join(":"),
    OMP_THREAD_LIMIT: process.env.OMP_THREAD_LIMIT ?? "1",
  };
  if (tessdataPrefix && !process.env.TESSDATA_PREFIX) {
    env.TESSDATA_PREFIX = tessdataPrefix;
  }
  return env;
}

export function resolveNativeBinary(
  name: NativeToolName,
  repoRoot: string = DEFAULT_REPO_ROOT,
): { path: string | null; source: "system_path" | "local_sysroot" | "missing" } {
  const sysPath = findInPath(name);
  if (sysPath) {
    return { path: sysPath, source: "system_path" };
  }
  const { binDir } = getSysrootPaths(repoRoot);
  const localPath = path.join(binDir, name);
  if (fs.existsSync(localPath)) {
    return { path: localPath, source: "local_sysroot" };
  }
  return { path: null, source: "missing" };
}

export function resolveReleaseBinary(
  name: ReleaseToolName,
  repoRoot: string = DEFAULT_REPO_ROOT,
): { path: string | null; source: "workspace_bin" | "system_path" | "local_sysroot" | "missing" } {
  if (name === "wrangler") {
    for (const root of [repoRoot, DEFAULT_REPO_ROOT]) {
      const localBin = path.join(root, "node_modules", ".bin", "wrangler");
      if (fs.existsSync(localBin)) {
        return { path: localBin, source: "workspace_bin" };
      }
    }
  }
  const sysPath = findInPath(name);
  const { binDir } = getSysrootPaths(repoRoot);
  const localPath = path.join(binDir, name);
  const hasLocal = fs.existsSync(localPath);
  if (name === "rclone") {
    const isGood = (bin: string): boolean => {
      try {
        const out = execFileSync(bin, ["version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        return isSupportedOfficialRcloneVersion(out);
      } catch {
        return false;
      }
    };
    if (sysPath && isGood(sysPath)) {
      return { path: sysPath, source: "system_path" };
    }
    if (hasLocal && isGood(localPath)) {
      return { path: localPath, source: "local_sysroot" };
    }
    return { path: null, source: "missing" };
  }
  if (sysPath) {
    return { path: sysPath, source: "system_path" };
  }
  if (hasLocal) {
    return { path: localPath, source: "local_sysroot" };
  }
  return { path: null, source: "missing" };
}

export async function diagnoseReleaseTools(
  repoRoot: string = DEFAULT_REPO_ROOT,
): Promise<
  Record<
    ReleaseToolName,
    { name: ReleaseToolName; available: boolean; path: string | null; source: string; version: string | null }
  >
> {
  const env = buildToolEnv(repoRoot);
  const out = {} as Record<
    ReleaseToolName,
    { name: ReleaseToolName; available: boolean; path: string | null; source: string; version: string | null }
  >;
  for (const name of ["rclone", "wrangler"] as const) {
    const resolved = resolveReleaseBinary(name, repoRoot);
    let version: string | null = null;
    if (resolved.path) {
      try {
        const res = await runCommand(
          resolved.path,
          name === "rclone" ? ["version"] : ["--version"],
          { env, timeoutMs: 8000 },
        );
        version = `${res.stdout}\n${res.stderr}`.split(/\r?\n/).find((l) => l.trim())?.trim() ?? null;
      } catch {
        version = null;
      }
    }
    out[name] = {
      name,
      available: Boolean(resolved.path && version),
      path: resolved.path,
      source: resolved.source,
      version,
    };
  }
  return out;
}

async function detectVersion(
  name: NativeToolName,
  binPath: string,
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  try {
    const args = name === "qpdf" || name === "tesseract" ? ["--version"] : ["-v"];
    // Note: poppler -v writes version to stderr
    const res = await runCommand(binPath, args, { env, timeoutMs: 5000 }).catch(
      (err: unknown) => {
        if (err && typeof err === "object" && "result" in err) {
          return (err as { result: { stdout: string; stderr: string } }).result;
        }
        return null;
      },
    );
    if (!res) return null;
    const text = `${res.stdout}\n${res.stderr}`.trim();
    const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? null;
    return firstLine ? firstLine.trim() : null;
  } catch {
    return null;
  }
}

export async function diagnoseEnvironment(
  repoRoot: string = DEFAULT_REPO_ROOT,
): Promise<EnvironmentDiagnostics> {
  const env = buildToolEnv(repoRoot);
  const { sysrootDir, tessdataPrefix } = getSysrootPaths(repoRoot);
  const toolNames: NativeToolName[] = [
    "qpdf",
    "pdfinfo",
    "pdftotext",
    "pdfimages",
    "pdftoppm",
    "pdftocairo",
    "tesseract",
  ];

  const tools = {} as Record<NativeToolName, ResolvedTool>;
  for (const name of toolNames) {
    const resolved = resolveNativeBinary(name, repoRoot);
    const version = resolved.path ? await detectVersion(name, resolved.path, env) : null;
    tools[name] = {
      name,
      available: Boolean(resolved.path && version),
      path: resolved.path,
      source: resolved.source,
      version,
    };
  }

  let tesseractLanguages: string[] = [];
  if (tools.tesseract.available && tools.tesseract.path) {
    try {
      const langRes = await runCommand(tools.tesseract.path, ["--list-langs"], {
        env,
        timeoutMs: 5000,
      });
      const combined = `${langRes.stdout}\n${langRes.stderr}`;
      tesseractLanguages = combined
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith("List of available languages"));
    } catch {
      tesseractLanguages = [];
    }
  }

  const release = os.release();
  const isWsl =
    release.toLowerCase().includes("microsoft") ||
    Boolean(process.env.WSL_DISTRO_NAME);

  return {
    platform: os.platform(),
    release,
    isWsl,
    arch: os.arch(),
    nodeVersion: process.version,
    cpuCount: os.cpus().length,
    sysrootDir,
    sysrootActive: fs.existsSync(sysrootDir),
    tessdataPrefix: env.TESSDATA_PREFIX ?? tessdataPrefix,
    tesseractLanguages,
    tools,
  };
}
