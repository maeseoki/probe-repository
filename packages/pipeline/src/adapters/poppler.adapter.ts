import fsp from "node:fs/promises";
import path from "node:path";
import { runCommand, runCommandMeasured } from "./process-runner.js";
import { buildToolEnv, resolveNativeBinary } from "./tool-resolver.js";

function requirePopplerTool(
  name: "pdfinfo" | "pdftotext" | "pdfimages" | "pdftoppm" | "pdftocairo",
  repoRoot?: string,
): string {
  const resolved = resolveNativeBinary(name, repoRoot);
  if (!resolved.path) {
    throw new Error(
      `Poppler tool '${name}' not found. Run 'pnpm bootstrap:tools' or install poppler-utils.`,
    );
  }
  return resolved.path;
}

export interface PdfInfoResult {
  pages: number;
  title?: string;
  author?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  modDate?: string;
  pdfVersion?: string;
  pageSize?: string;
  encrypted?: string;
  raw: Record<string, string>;
}

export async function pdfinfoInspect(
  pdfPath: string,
  repoRoot?: string,
): Promise<PdfInfoResult> {
  const bin = requirePopplerTool("pdfinfo", repoRoot);
  const res = await runCommand(bin, [pdfPath], { env: buildToolEnv(repoRoot) });
  const raw: Record<string, string> = {};
  for (const line of res.stdout.split(/\r?\n/)) {
    const sep = line.indexOf(":");
    if (sep <= 0) continue;
    const key = line.slice(0, sep).trim();
    const val = line.slice(sep + 1).trim();
    raw[key] = val;
  }
  const pages = Number.parseInt(raw.Pages ?? "0", 10);
  return {
    pages,
    title: raw.Title,
    author: raw.Author,
    creator: raw.Creator,
    producer: raw.Producer,
    creationDate: raw.CreationDate,
    modDate: raw.ModDate,
    pdfVersion: raw["PDF version"],
    pageSize: raw["Page size"],
    encrypted: raw.Encrypted,
    raw,
  };
}

export async function pdftotextPageRange(
  pdfPath: string,
  startPage: number,
  endPage: number,
  options: { layout?: boolean; repoRoot?: string; signal?: AbortSignal } = {},
): Promise<string> {
  const bin = requirePopplerTool("pdftotext", options.repoRoot);
  const args = ["-f", String(startPage), "-l", String(endPage)];
  if (options.layout) args.push("-layout");
  args.push(pdfPath, "-");
  const res = await runCommand(bin, args, {
    env: buildToolEnv(options.repoRoot),
    signal: options.signal,
  });
  return res.stdout;
}

export interface PdfImageEntry {
  page: number;
  num: number;
  type: string;
  width: number;
  height: number;
  color: string;
  comp: number;
  bpc: number;
  enc: string;
  interp: string;
  objectId: string;
  xPpi: number;
  yPpi: number;
  size: string;
  ratio: string;
}

export async function pdfimagesList(
  pdfPath: string,
  startPage: number,
  endPage: number,
  repoRoot?: string,
): Promise<PdfImageEntry[]> {
  const bin = requirePopplerTool("pdfimages", repoRoot);
  const res = await runCommand(
    bin,
    ["-list", "-f", String(startPage), "-l", String(endPage), pdfPath],
    { env: buildToolEnv(repoRoot) },
  );
  const entries: PdfImageEntry[] = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("page") || trimmed.startsWith("---")) {
      continue;
    }
    const cols = trimmed.split(/\s+/);
    if (cols.length < 16) continue;
    entries.push({
      page: Number.parseInt(cols[0] ?? "0", 10),
      num: Number.parseInt(cols[1] ?? "0", 10),
      type: cols[2] ?? "",
      width: Number.parseInt(cols[3] ?? "0", 10),
      height: Number.parseInt(cols[4] ?? "0", 10),
      color: cols[5] ?? "",
      comp: Number.parseInt(cols[6] ?? "0", 10),
      bpc: Number.parseInt(cols[7] ?? "0", 10),
      enc: cols[8] ?? "",
      interp: cols[9] ?? "",
      objectId: `${cols[10] ?? ""} ${cols[11] ?? ""}`.trim(),
      xPpi: Number.parseInt(cols[12] ?? "0", 10),
      yPpi: Number.parseInt(cols[13] ?? "0", 10),
      size: cols[14] ?? "",
      ratio: cols[15] ?? "",
    });
  }
  return entries;
}

export async function pdfimagesExtractPng(
  pdfPath: string,
  startPage: number,
  endPage: number,
  outputPrefix: string,
  options: { repoRoot?: string; signal?: AbortSignal; measure?: boolean } = {},
): Promise<{ files: string[]; durationMs: number; maxRssKb: number | null }> {
  const bin = requirePopplerTool("pdfimages", options.repoRoot);
  const dir = path.dirname(outputPrefix);
  await fsp.mkdir(dir, { recursive: true });
  const base = path.basename(outputPrefix);
  const args = [
    "-png",
    "-f",
    String(startPage),
    "-l",
    String(endPage),
    pdfPath,
    outputPrefix,
  ];
  const env = buildToolEnv(options.repoRoot);
  const res = options.measure
    ? await runCommandMeasured(bin, args, { env, signal: options.signal })
    : await runCommand(bin, args, { env, signal: options.signal });

  const all = await fsp.readdir(dir);
  const files = all
    .filter((f) => f.startsWith(`${base}-`) && f.endsWith(".png"))
    .sort()
    .map((f) => path.join(dir, f));
  return { files, durationMs: res.durationMs, maxRssKb: res.maxRssKb };
}

/**
 * Extract embedded PNGs across a page range in a single Poppler process invocation
 * using `-p` so every extracted file preserves its exact physical page number.
 */
export async function pdfimagesExtractBatchPng(
  pdfPath: string,
  startPage: number,
  endPage: number,
  outputPrefix: string,
  options: { repoRoot?: string; signal?: AbortSignal } = {},
): Promise<Map<number, string[]>> {
  const bin = requirePopplerTool("pdfimages", options.repoRoot);
  const dir = path.dirname(outputPrefix);
  await fsp.mkdir(dir, { recursive: true });
  const base = path.basename(outputPrefix);
  const args = [
    "-png",
    "-p",
    "-f",
    String(startPage),
    "-l",
    String(endPage),
    pdfPath,
    outputPrefix,
  ];
  await runCommand(bin, args, {
    env: buildToolEnv(options.repoRoot),
    signal: options.signal,
  });

  const all = await fsp.readdir(dir);
  const escapedBase = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escapedBase}-(\\d+)-(\\d+)\\.png$`);
  const byPage = new Map<number, string[]>();

  for (const fname of all.sort()) {
    const m = fname.match(pattern);
    if (!m) continue;
    const pageNum = Number.parseInt(m[1]!, 10);
    const fullPath = path.join(dir, fname);
    const existing = byPage.get(pageNum);
    if (existing) existing.push(fullPath);
    else byPage.set(pageNum, [fullPath]);
  }
  return byPage;
}

export async function pdftoppmRenderPng(
  pdfPath: string,
  startPage: number,
  endPage: number,
  outputPrefix: string,
  options: {
    dpi?: number;
    grayscale?: boolean;
    repoRoot?: string;
    signal?: AbortSignal;
    measure?: boolean;
  } = {},
): Promise<{ files: string[]; durationMs: number; maxRssKb: number | null }> {
  const bin = requirePopplerTool("pdftoppm", options.repoRoot);
  const dir = path.dirname(outputPrefix);
  await fsp.mkdir(dir, { recursive: true });
  const base = path.basename(outputPrefix);
  const args = ["-png", "-r", String(options.dpi ?? 300)];
  if (options.grayscale) args.push("-gray");
  args.push("-f", String(startPage), "-l", String(endPage), pdfPath, outputPrefix);
  const env = buildToolEnv(options.repoRoot);
  const res = options.measure
    ? await runCommandMeasured(bin, args, { env, signal: options.signal })
    : await runCommand(bin, args, { env, signal: options.signal });

  const all = await fsp.readdir(dir);
  const files = all
    .filter((f) => f.startsWith(`${base}-`) && f.endsWith(".png"))
    .sort()
    .map((f) => path.join(dir, f));
  return { files, durationMs: res.durationMs, maxRssKb: res.maxRssKb };
}

export async function pdftocairoRenderPng(
  pdfPath: string,
  startPage: number,
  endPage: number,
  outputPrefix: string,
  options: {
    dpi?: number;
    grayscale?: boolean;
    repoRoot?: string;
    signal?: AbortSignal;
    measure?: boolean;
  } = {},
): Promise<{ files: string[]; durationMs: number; maxRssKb: number | null }> {
  const bin = requirePopplerTool("pdftocairo", options.repoRoot);
  const dir = path.dirname(outputPrefix);
  await fsp.mkdir(dir, { recursive: true });
  const base = path.basename(outputPrefix);
  const args = ["-png", "-r", String(options.dpi ?? 300)];
  if (options.grayscale) args.push("-gray");
  args.push("-f", String(startPage), "-l", String(endPage), pdfPath, outputPrefix);
  const env = buildToolEnv(options.repoRoot);
  const res = options.measure
    ? await runCommandMeasured(bin, args, { env, signal: options.signal })
    : await runCommand(bin, args, { env, signal: options.signal });

  const all = await fsp.readdir(dir);
  const files = all
    .filter((f) => f.startsWith(`${base}-`) && f.endsWith(".png"))
    .sort()
    .map((f) => path.join(dir, f));
  return { files, durationMs: res.durationMs, maxRssKb: res.maxRssKb };
}
