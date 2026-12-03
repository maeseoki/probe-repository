import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installOfficialRclone, isOfficialRcloneVersionSupported } from "./install-rclone.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const toolsRoot = path.join(repoRoot, "workspace", ".tools");
const debsDir = path.join(toolsRoot, "debs");
const sysrootDir = path.join(toolsRoot, "sysroot");

const REQUIRED_BINS = ["qpdf", "pdfinfo", "pdftotext", "pdfimages", "pdftoppm", "pdftocairo", "tesseract"];
const REQUIRED_TESS_LANGS = ["spa", "eng", "osd"];
const ROOT_PACKAGES = [
  "qpdf",
  "poppler-utils",
  "tesseract-ocr",
  "tesseract-ocr-spa",
  "tesseract-ocr-eng",
  "tesseract-ocr-osd",
  "fonts-dejavu-core",
];

function commandInSystemPath(cmd) {
  try {
    const out = execFileSync("which", [cmd], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

function getSysrootEnv() {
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
  const tessdataDir = tessdataCandidates.find((d) => fs.existsSync(d));

  const existingPath = process.env.PATH ?? "";
  const sysrootBin = path.join(sysrootDir, "usr", "bin");
  const existingLd = process.env.LD_LIBRARY_PATH ?? "";

  return {
    ...process.env,
    PATH: fs.existsSync(sysrootBin) ? `${sysrootBin}:${existingPath}` : existingPath,
    LD_LIBRARY_PATH: [...libDirs, existingLd].filter(Boolean).join(":"),
    ...(tessdataDir ? { TESSDATA_PREFIX: tessdataDir } : {}),
  };
}

function checkToolsReady(env) {
  const missing = [];
  for (const bin of REQUIRED_BINS) {
    const sysPath = commandInSystemPath(bin);
    const localPath = path.join(sysrootDir, "usr", "bin", bin);
    const resolved = sysPath ?? (fs.existsSync(localPath) ? localPath : null);
    if (!resolved) {
      missing.push(bin);
      continue;
    }
    try {
      if (bin === "tesseract" || bin === "qpdf") {
        execFileSync(resolved, ["--version"], { env, stdio: "ignore" });
      } else {
        execFileSync(resolved, ["-v"], { env, stdio: "ignore" });
      }
    } catch {
      missing.push(bin);
    }
  }
  const sysRclone = commandInSystemPath("rclone");
  const localRclone = path.join(sysrootDir, "usr", "bin", "rclone");
  const rcloneReady = [sysRclone, fs.existsSync(localRclone) ? localRclone : null]
    .filter(Boolean)
    .some((bin) => {
      try {
        const out = execFileSync(bin, ["version"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        return isOfficialRcloneVersionSupported(out);
      } catch {
        return false;
      }
    });
  if (!rcloneReady) {
    missing.push("rclone>=1.76.0");
  }
  if (missing.length > 0) return { ready: false, missing, missingLangs: REQUIRED_TESS_LANGS };

  const tessBin = commandInSystemPath("tesseract") ?? path.join(sysrootDir, "usr", "bin", "tesseract");
  try {
    const langsOut = execFileSync(tessBin, ["--list-langs"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const langs = new Set(langsOut.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    const missingLangs = REQUIRED_TESS_LANGS.filter((l) => !langs.has(l));
    return { ready: missingLangs.length === 0, missing: [], missingLangs };
  } catch {
    return { ready: false, missing: ["tesseract"], missingLangs: REQUIRED_TESS_LANGS };
  }
}

function resolveMissingPackages() {
  const dpkgOut = execFileSync("dpkg-query", ["-W", "-f=${Package}\n"], { encoding: "utf8" });
  const installed = new Set(
    dpkgOut.split(/\r?\n/).map((s) => s.trim().split(":")[0]).filter(Boolean),
  );

  const queue = [...ROOT_PACKAGES];
  const visited = new Set();
  const missing = [];

  while (queue.length > 0) {
    const pkg = queue.shift();
    if (!pkg || visited.has(pkg) || installed.has(pkg)) continue;
    visited.add(pkg);
    missing.push(pkg);

    const out = execFileSync("apt-cache", ["depends", pkg], { encoding: "utf8" });
    const lines = out.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (/^ {2}Depends: /.test(line)) {
        const dep = line.replace(/^ {2}Depends:\s*/, "").trim().split(":")[0];
        if (dep && !dep.startsWith("<")) queue.push(dep);
      } else if (/^ \|Depends: /.test(line)) {
        const alts = [line.replace(/^ \|Depends:\s*/, "").trim().split(":")[0]];
        while (i + 1 < lines.length && (/^ \|Depends: /.test(lines[i + 1] ?? "") || /^ {2}Depends: /.test(lines[i + 1] ?? ""))) {
          i++;
          const nextLine = lines[i] ?? "";
          alts.push(nextLine.replace(/^ [| ]Depends:\s*/, "").trim().split(":")[0]);
          if (/^ {2}Depends: /.test(nextLine)) break;
        }
        const validAlts = alts.filter((a) => Boolean(a) && !a.startsWith("<"));
        if (!validAlts.some((a) => installed.has(a) || visited.has(a)) && validAlts[0]) {
          queue.push(validAlts[0]);
        }
      }
    }
  }
  return missing;
}

function verifySharedLibs(env) {
  const missingLibs = new Set();
  for (const bin of REQUIRED_BINS) {
    const localPath = path.join(sysrootDir, "usr", "bin", bin);
    if (!fs.existsSync(localPath)) continue;
    const out = execFileSync("ldd", [localPath], { env, encoding: "utf8" });
    for (const line of out.split(/\r?\n/)) {
      if (line.includes("=> not found")) {
        const lib = line.trim().split(/\s+/)[0];
        if (lib) missingLibs.add(lib);
      }
    }
  }
  return [...missingLibs];
}

async function main() {
  const force = process.argv.includes("--force");
  const initialCheck = checkToolsReady(getSysrootEnv());
  if (initialCheck.ready && !force) {
    console.log("Native tools (poppler-utils, tesseract spa/eng/osd, official rclone >= 1.76.0) are already ready.");
    return;
  }

  fs.mkdirSync(debsDir, { recursive: true });
  fs.mkdirSync(sysrootDir, { recursive: true });

  const packages = resolveMissingPackages();
  console.log(`Downloading ${packages.length} apt packages into ${debsDir}...`);
  if (packages.length > 0) {
    execFileSync("apt-get", ["download", ...packages], { cwd: debsDir, stdio: "inherit" });
  }

  const debs = fs.readdirSync(debsDir).filter((f) => f.endsWith(".deb")).sort();
  console.log(`Extracting ${debs.length} .deb archives into ${sysrootDir}...`);
  for (const deb of debs) {
    execFileSync("dpkg-deb", ["-x", path.join(debsDir, deb), sysrootDir], { stdio: "inherit" });
  }

  // Install official pinned rclone (>= 1.76.0, GPG + SHA-256 verified) instead of Ubuntu apt rclone 1.60.1-DEV
  await installOfficialRclone({ mode: "sysroot", sysrootDir, force });

  const env = getSysrootEnv();
  const missingLibs = verifySharedLibs(env);
  if (missingLibs.length > 0) {
    throw new Error(`Unresolved shared libraries in sysroot: ${missingLibs.join(", ")}`);
  }

  const finalCheck = checkToolsReady(env);
  if (!finalCheck.ready) {
    throw new Error(
      `Bootstrap incomplete. Missing bins: [${finalCheck.missing.join(", ")}], missing tessdata langs: [${finalCheck.missingLangs.join(", ")}]`,
    );
  }

  console.log("User-space native tools bootstrapped successfully in:", sysrootDir);
  console.log("TESSDATA_PREFIX:", env.TESSDATA_PREFIX);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
