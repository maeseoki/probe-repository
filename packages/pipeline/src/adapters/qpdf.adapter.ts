import path from "node:path";
import fsp from "node:fs/promises";
import { runCommand, runCommandMeasured } from "./process-runner.js";
import { buildToolEnv, resolveNativeBinary } from "./tool-resolver.js";

function getQpdfPath(repoRoot?: string): string {
  const resolved = resolveNativeBinary("qpdf", repoRoot);
  if (!resolved.path) {
    throw new Error("qpdf binary not found in PATH or sysroot");
  }
  return resolved.path;
}

export async function qpdfPageCount(
  pdfPath: string,
  repoRoot?: string,
): Promise<number> {
  const bin = getQpdfPath(repoRoot);
  const res = await runCommand(bin, ["--show-npages", pdfPath], {
    env: buildToolEnv(repoRoot),
  });
  const parsed = Number.parseInt(res.stdout.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid qpdf page count for ${pdfPath}: ${res.stdout}`);
  }
  return parsed;
}

export async function qpdfExtractPageRange(
  pdfPath: string,
  startPage: number,
  endPage: number,
  outputPath: string,
  options: { repoRoot?: string; signal?: AbortSignal; measure?: boolean } = {},
): Promise<{ durationMs: number; maxRssKb: number | null }> {
  const bin = getQpdfPath(options.repoRoot);
  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  const tmpPath = `${outputPath}.tmp-${process.pid}-${Date.now()}.pdf`;
  const args = [
    "--empty",
    "--pages",
    pdfPath,
    `${startPage}-${endPage}`,
    "--",
    tmpPath,
  ];
  const env = buildToolEnv(options.repoRoot);
  const res = options.measure
    ? await runCommandMeasured(bin, args, { env, signal: options.signal })
    : await runCommand(bin, args, { env, signal: options.signal });
  await fsp.rename(tmpPath, outputPath);
  return { durationMs: res.durationMs, maxRssKb: res.maxRssKb };
}

export async function qpdfCheck(
  pdfPath: string,
  repoRoot?: string,
): Promise<{ ok: boolean; output: string }> {
  const bin = getQpdfPath(repoRoot);
  try {
    const res = await runCommand(bin, ["--check", pdfPath], {
      env: buildToolEnv(repoRoot),
    });
    return { ok: true, output: `${res.stdout}\n${res.stderr}`.trim() };
  } catch (err) {
    return {
      ok: false,
      output: err instanceof Error ? err.message : String(err),
    };
  }
}
