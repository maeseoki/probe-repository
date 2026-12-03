import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RCLONE_VERSION = "1.76.0";
export const RCLONE_DEB = `rclone-v${RCLONE_VERSION}-linux-amd64.deb`;
export const RCLONE_DEB_SHA256 =
  "9db7ee9b725bce7cdd195b9183449a4c6fb93cad3e6578e70b87c0bc7f6062e9";
export const RCLONE_GPG_FINGERPRINT = "FBF737ECE9F8AB18604BD2AC93935E02FF3B54FA";
export const RCLONE_KEYS_URL = "https://rclone.org/KEYS";
export const RCLONE_RELEASE_BASES = [
  `https://github.com/rclone/rclone/releases/download/v${RCLONE_VERSION}`,
  `https://downloads.rclone.org/v${RCLONE_VERSION}`,
];

export function parseRcloneVersion(versionOutput) {
  const firstLine = versionOutput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!firstLine) return null;
  const match = firstLine.match(/^rclone\s+v?(\d+)\.(\d+)\.(\d+)([^\s]*)/i);
  if (!match) return null;
  return {
    raw: firstLine,
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    suffix: match[4] ?? "",
    isDev: /-dev\b/i.test(match[4] ?? ""),
  };
}

export function isOfficialRcloneVersionSupported(versionOutput, minMajor = 1, minMinor = 76) {
  const parsed = parseRcloneVersion(versionOutput);
  if (!parsed || parsed.isDev) return false;
  if (parsed.major !== minMajor) return parsed.major > minMajor;
  return parsed.minor >= minMinor;
}

export function parseSha256SumsLine(sha256SumsText, filename) {
  for (const rawLine of sha256SumsText.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (!match) continue;
    if (match[2].trim() === filename) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

export function verifyGpgStatusOutput(statusText, expectedFingerprint = RCLONE_GPG_FINGERPRINT) {
  const targetFp = expectedFingerprint.toUpperCase();
  let hasGoodSig = false;
  let validSigMatchesFp = false;

  for (const line of statusText.split(/\r?\n/)) {
    if (line.startsWith("[GNUPG:] GOODSIG ")) {
      hasGoodSig = true;
    } else if (line.startsWith("[GNUPG:] VALIDSIG ")) {
      const tokens = line.trim().split(/\s+/);
      const signingFp = (tokens[2] ?? "").toUpperCase();
      const primaryFp = (tokens[tokens.length - 1] ?? "").toUpperCase();
      if (signingFp === targetFp || primaryFp === targetFp) {
        validSigMatchesFp = true;
      }
    }
  }
  return hasGoodSig && validSigMatchesFp;
}

export function sha256FileSync(filePath) {
  const buf = fs.readFileSync(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

function downloadWithFallback(relPath, destPath) {
  let lastErr;
  for (const base of RCLONE_RELEASE_BASES) {
    const url = `${base}/${relPath}`;
    try {
      execFileSync(
        "curl",
        ["-fsSL", "--retry", "3", "--retry-delay", "2", "-A", "probe-repository-rclone-installer/1.0", "-o", destPath, url],
        { stdio: "pipe" },
      );
      return url;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Failed to download ${relPath} from official rclone mirrors: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

export async function verifyAndPrepareOfficialRcloneDeb(tmpDir) {
  const keysPath = path.join(tmpDir, "KEYS");
  const sumsPath = path.join(tmpDir, "SHA256SUMS");
  const debPath = path.join(tmpDir, RCLONE_DEB);
  const gpgHome = path.join(tmpDir, "gnupg");

  await fsp.mkdir(gpgHome, { recursive: true, mode: 0o700 });
  await fsp.chmod(gpgHome, 0o700);

  execFileSync(
    "curl",
    ["-fsSL", "--retry", "3", "--retry-delay", "2", "-A", "probe-repository-rclone-installer/1.0", "-o", keysPath, RCLONE_KEYS_URL],
    { stdio: "pipe" },
  );
  const sumsSource = downloadWithFallback("SHA256SUMS", sumsPath);
  const debSource = downloadWithFallback(RCLONE_DEB, debPath);

  const gpgEnv = { ...process.env, GNUPGHOME: gpgHome };
  execFileSync("gpg", ["--batch", "--quiet", "--import", keysPath], { env: gpgEnv, stdio: "pipe" });

  const fpOut = execFileSync("gpg", ["--batch", "--with-colons", "--fingerprint"], {
    env: gpgEnv,
    encoding: "utf8",
  });
  if (!fpOut.toUpperCase().includes(RCLONE_GPG_FINGERPRINT)) {
    throw new Error(`Imported KEYS did not contain expected rclone GPG fingerprint ${RCLONE_GPG_FINGERPRINT}.`);
  }

  const verifyOut = execFileSync("gpg", ["--batch", "--status-fd", "1", "--verify", sumsPath], {
    env: gpgEnv,
    encoding: "utf8",
  });
  if (!verifyGpgStatusOutput(verifyOut, RCLONE_GPG_FINGERPRINT)) {
    throw new Error(`GPG signature verification failed for SHA256SUMS against fingerprint ${RCLONE_GPG_FINGERPRINT}.`);
  }

  const sumsRaw = await fsp.readFile(sumsPath, "utf8");
  const listedSha = parseSha256SumsLine(sumsRaw, RCLONE_DEB);
  if (listedSha !== RCLONE_DEB_SHA256) {
    throw new Error(
      `SHA256SUMS mismatch for ${RCLONE_DEB}: expected pinned ${RCLONE_DEB_SHA256}, found ${listedSha ?? "missing"}.`,
    );
  }

  const actualSha = sha256FileSync(debPath);
  if (actualSha !== RCLONE_DEB_SHA256) {
    throw new Error(
      `Downloaded ${RCLONE_DEB} SHA-256 mismatch: expected ${RCLONE_DEB_SHA256}, computed ${actualSha}.`,
    );
  }

  return {
    debPath,
    sumsSource,
    debSource,
    sha256: actualSha,
    fingerprint: RCLONE_GPG_FINGERPRINT,
  };
}

function readInstalledRcloneVersion(binPath) {
  try {
    return execFileSync(binPath, ["version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    return null;
  }
}

export async function installOfficialRclone(options = {}) {
  const mode = options.mode ?? "sysroot";
  const repoRoot = path.resolve(options.repoRoot ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
  const sysrootDir = path.resolve(options.sysrootDir ?? path.join(repoRoot, "workspace", ".tools", "sysroot"));
  const force = Boolean(options.force);

  if (mode === "system" && !force) {
    const existing = readInstalledRcloneVersion("rclone");
    if (existing && isOfficialRcloneVersionSupported(existing)) {
      return { installed: false, mode, path: "rclone", version: parseRcloneVersion(existing)?.raw ?? RCLONE_VERSION, skippedAlreadyInstalled: true };
    }
  }
  if (mode === "sysroot" && !force) {
    const localBin = path.join(sysrootDir, "usr", "bin", "rclone");
    const existing = fs.existsSync(localBin) ? readInstalledRcloneVersion(localBin) : null;
    if (existing && isOfficialRcloneVersionSupported(existing)) {
      return { installed: false, mode, path: localBin, version: parseRcloneVersion(existing)?.raw ?? RCLONE_VERSION, skippedAlreadyInstalled: true };
    }
  }

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-rclone-install-"));
  try {
    const verified = await verifyAndPrepareOfficialRcloneDeb(tmpDir);
    if (mode === "verify-only") {
      return { installed: false, mode, ...verified };
    }

    if (mode === "system") {
      const isRoot = typeof process.getuid === "function" && process.getuid() === 0;
      if (isRoot) {
        execFileSync("dpkg", ["-i", verified.debPath], { stdio: "inherit" });
      } else {
        execFileSync("sudo", ["dpkg", "-i", verified.debPath], { stdio: "inherit" });
      }
      const out = readInstalledRcloneVersion("/usr/bin/rclone") ?? readInstalledRcloneVersion("rclone");
      if (!out || !isOfficialRcloneVersionSupported(out)) {
        throw new Error(`Installed system rclone did not verify as >= v${RCLONE_VERSION}: ${out ?? "missing"}`);
      }
      return {
        installed: true,
        mode,
        path: "/usr/bin/rclone",
        version: parseRcloneVersion(out)?.raw ?? `rclone v${RCLONE_VERSION}`,
        sha256: verified.sha256,
        fingerprint: verified.fingerprint,
      };
    }

    await fsp.mkdir(sysrootDir, { recursive: true });
    execFileSync("dpkg-deb", ["-x", verified.debPath, sysrootDir], { stdio: "inherit" });
    const localBin = path.join(sysrootDir, "usr", "bin", "rclone");
    const out = readInstalledRcloneVersion(localBin);
    if (!out || !isOfficialRcloneVersionSupported(out)) {
      throw new Error(`Extracted sysroot rclone did not verify as >= v${RCLONE_VERSION}: ${out ?? "missing"}`);
    }
    return {
      installed: true,
      mode,
      path: localBin,
      version: parseRcloneVersion(out)?.raw ?? `rclone v${RCLONE_VERSION}`,
      sha256: verified.sha256,
      fingerprint: verified.fingerprint,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const mode = argv.includes("--verify-only")
    ? "verify-only"
    : argv.includes("--system")
      ? "system"
      : "sysroot";
  const force = argv.includes("--force");
  const sysrootFlagIdx = argv.indexOf("--sysroot");
  const sysrootDir =
    sysrootFlagIdx >= 0 && argv[sysrootFlagIdx + 1] ? argv[sysrootFlagIdx + 1] : undefined;

  const result = await installOfficialRclone({ mode, force, sysrootDir });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
