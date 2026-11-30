import fsp from "node:fs/promises";
import path from "node:path";
import { runCommand, runCommandMeasured } from "./process-runner.js";
import { buildToolEnv, resolveNativeBinary } from "./tool-resolver.js";

export interface TesseractToken {
  level: number;
  pageNum: number;
  blockNum: number;
  parNum: number;
  lineNum: number;
  wordNum: number;
  left: number;
  top: number;
  width: number;
  height: number;
  conf: number;
  text: string;
}

export interface TesseractOcrResult {
  txtPath: string;
  tsvPath: string;
  text: string;
  tsv: string;
  tokens: TesseractToken[];
  meanConfidence: number | null;
  lowConfidenceTokens: Array<{
    text: string;
    conf: number;
    left: number;
    top: number;
  }>;
  durationMs: number;
  maxRssKb: number | null;
}

export function parseTesseractTsv(tsv: string): {
  tokens: TesseractToken[];
  meanConfidence: number | null;
  lowConfidenceTokens: Array<{ text: string; conf: number; left: number; top: number }>;
} {
  const lines = tsv.split(/\r?\n/);
  const tokens: TesseractToken[] = [];
  const wordConfs: number[] = [];
  const lowConfidenceTokens: Array<{ text: string; conf: number; left: number; top: number }> = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split("\t");
    if (cols.length < 12) continue;
    const text = cols.slice(11).join("\t").trim();
    const level = Number.parseInt(cols[0] ?? "0", 10);
    const conf = Number.parseFloat(cols[10] ?? "-1");
    const left = Number.parseInt(cols[6] ?? "0", 10);
    const top = Number.parseInt(cols[7] ?? "0", 10);
    const token: TesseractToken = {
      level,
      pageNum: Number.parseInt(cols[1] ?? "1", 10),
      blockNum: Number.parseInt(cols[2] ?? "0", 10),
      parNum: Number.parseInt(cols[3] ?? "0", 10),
      lineNum: Number.parseInt(cols[4] ?? "0", 10),
      wordNum: Number.parseInt(cols[5] ?? "0", 10),
      left,
      top,
      width: Number.parseInt(cols[8] ?? "0", 10),
      height: Number.parseInt(cols[9] ?? "0", 10),
      conf,
      text,
    };
    tokens.push(token);

    if (level === 5 && text.length > 0 && conf >= 0) {
      wordConfs.push(conf);
      if (conf < 75 && /[A-Za-z0-9]/.test(text)) {
        lowConfidenceTokens.push({ text, conf, left, top });
      }
    }
  }

  const meanConfidence =
    wordConfs.length > 0
      ? Math.round((wordConfs.reduce((a, b) => a + b, 0) / wordConfs.length) * 100) / 100
      : null;

  return { tokens, meanConfidence, lowConfidenceTokens };
}

export async function runTesseractOcr(options: {
  imagePath: string;
  outputBasePath: string;
  languages: string;
  psm?: number;
  oem?: number;
  dpi?: number;
  repoRoot?: string;
  signal?: AbortSignal;
  measure?: boolean;
}): Promise<TesseractOcrResult> {
  const resolved = resolveNativeBinary("tesseract", options.repoRoot);
  if (!resolved.path) {
    throw new Error("tesseract binary not found in PATH or sysroot");
  }

  await fsp.mkdir(path.dirname(options.outputBasePath), { recursive: true });

  const args = [
    options.imagePath,
    options.outputBasePath,
    "-l",
    options.languages,
    "--psm",
    String(options.psm ?? 3),
    "--oem",
    String(options.oem ?? 1),
  ];
  if (options.dpi && options.dpi > 0) {
    args.push("--dpi", String(Math.round(options.dpi)));
  }
  args.push("txt", "tsv");

  const env = buildToolEnv(options.repoRoot);
  const res = options.measure
    ? await runCommandMeasured(resolved.path, args, { env, signal: options.signal })
    : await runCommand(resolved.path, args, { env, signal: options.signal });

  const txtPath = `${options.outputBasePath}.txt`;
  const tsvPath = `${options.outputBasePath}.tsv`;
  const [text, tsv] = await Promise.all([
    fsp.readFile(txtPath, "utf8"),
    fsp.readFile(tsvPath, "utf8"),
  ]);

  const parsed = parseTesseractTsv(tsv);
  return {
    txtPath,
    tsvPath,
    text,
    tsv,
    tokens: parsed.tokens,
    meanConfidence: parsed.meanConfidence,
    lowConfidenceTokens: parsed.lowConfidenceTokens,
    durationMs: res.durationMs,
    maxRssKb: res.maxRssKb,
  };
}

export interface OsDetectionResult {
  rotateDegrees: 0 | 90 | 180 | 270;
  orientationConfidence: number | null;
}

export async function detectTesseractOrientation(options: {
  imagePath: string;
  repoRoot?: string;
  signal?: AbortSignal;
}): Promise<OsDetectionResult> {
  const resolved = resolveNativeBinary("tesseract", options.repoRoot);
  if (!resolved.path) {
    return { rotateDegrees: 0, orientationConfidence: null };
  }
  try {
    const res = await runCommand(
      resolved.path,
      [options.imagePath, "stdout", "--psm", "0", "-l", "osd"],
      {
        env: buildToolEnv(options.repoRoot),
        signal: options.signal,
        timeoutMs: 15000,
      },
    );
    const output = `${res.stdout}\n${res.stderr}`;
    const rotMatch = output.match(/Rotate:\s*(\d+)/i);
    const confMatch = output.match(/Orientation confidence:\s*([\d.]+)/i);
    const deg = rotMatch ? Number.parseInt(rotMatch[1]!, 10) : 0;
    const conf = confMatch ? Number.parseFloat(confMatch[1]!) : null;
    const validDeg: 0 | 90 | 180 | 270 =
      deg === 90 || deg === 180 || deg === 270 ? deg : 0;
    return {
      rotateDegrees: validDeg,
      orientationConfidence: conf !== null && Number.isFinite(conf) ? conf : null,
    };
  } catch {
    return { rotateDegrees: 0, orientationConfidence: null };
  }
}
