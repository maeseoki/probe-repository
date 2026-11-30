import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { AssetReferenceSchema, FigureKindSchema } from "@probe/core";
import type { z } from "zod";
import { sha256File } from "./fs-atomic.js";

export type AssetRef = z.infer<typeof AssetReferenceSchema>;
export type FigureKind = z.infer<typeof FigureKindSchema>;

const LOSSLESS_WEB_KINDS = new Set<FigureKind>([
  "electrical_schematic",
  "mechanical_diagram",
  "exploded_view",
  "specification_table",
  "diagnostic_flowchart",
  "pinout_connector",
  "full_page_scan",
]);

export interface ImageInspectionResult {
  width: number;
  height: number;
  channels: number;
  format: string;
  meanChannelBrightness: number;
  isInvertedDarkBackground: boolean;
}

export async function inspectImage(imagePath: string): Promise<ImageInspectionResult> {
  const img = sharp(imagePath, { limitInputPixels: false });
  const [meta, stats] = await Promise.all([img.metadata(), img.stats()]);
  const firstChannelMean = stats.channels[0]?.mean ?? 255;
  const meanBrightness =
    stats.channels.reduce((acc, c) => acc + c.mean, 0) /
    Math.max(1, stats.channels.length);

  return {
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    channels: meta.channels ?? 1,
    format: meta.format ?? "unknown",
    meanChannelBrightness: Math.round((firstChannelMean || meanBrightness) * 100) / 100,
    // Standard manual pages have white paper background (mean > 150)
    isInvertedDarkBackground: meanBrightness < 80,
  };
}

export async function normalizePolarityIfNeeded(
  inputPath: string,
  outputPath: string,
): Promise<{ invertedCorrected: boolean; width: number; height: number }> {
  const info = await inspectImage(inputPath);
  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  const tmpPath = `${outputPath}.tmp-${process.pid}-${Date.now()}.png`;
  let pipeline = sharp(inputPath, { limitInputPixels: false });
  if (info.isInvertedDarkBackground) {
    pipeline = pipeline.negate({ alpha: false });
  }
  await pipeline.png({ compressionLevel: 9 }).toFile(tmpPath);
  await fsp.rename(tmpPath, outputPath);
  return {
    invertedCorrected: info.isInvertedDarkBackground,
    width: info.width,
    height: info.height,
  };
}

export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function cropAndExportFigureAssets(options: {
  sourceImagePath: string;
  crop: CropRegion;
  masterPath: string;
  webPath: string;
  figureKind: FigureKind;
  ensureWhiteBackground?: boolean;
  repoRoot: string;
}): Promise<{
  pageWidthPx: number;
  pageHeightPx: number;
  clampedCrop: CropRegion;
  masterAsset: AssetRef;
  webAsset: AssetRef;
}> {
  const inspection = await inspectImage(options.sourceImagePath);
  const pageWidthPx = inspection.width;
  const pageHeightPx = inspection.height;

  const left = Math.max(0, Math.min(pageWidthPx - 1, Math.round(options.crop.x)));
  const top = Math.max(0, Math.min(pageHeightPx - 1, Math.round(options.crop.y)));
  const width = Math.max(
    1,
    Math.min(pageWidthPx - left, Math.round(options.crop.width)),
  );
  const height = Math.max(
    1,
    Math.min(pageHeightPx - top, Math.round(options.crop.height)),
  );
  const clampedCrop: CropRegion = { x: left, y: top, width, height };

  await fsp.mkdir(path.dirname(options.masterPath), { recursive: true });
  await fsp.mkdir(path.dirname(options.webPath), { recursive: true });

  let basePipeline = sharp(options.sourceImagePath, { limitInputPixels: false }).extract({
    left,
    top,
    width,
    height,
  });

  if (options.ensureWhiteBackground && inspection.isInvertedDarkBackground) {
    basePipeline = basePipeline.negate({ alpha: false });
  }

  const masterTmp = `${options.masterPath}.tmp-${process.pid}-${Date.now()}.png`;
  await basePipeline.clone().png({ compressionLevel: 9 }).toFile(masterTmp);
  await fsp.rename(masterTmp, options.masterPath);

  const losslessWeb = LOSSLESS_WEB_KINDS.has(options.figureKind);
  const webTmp = `${options.webPath}.tmp-${process.pid}-${Date.now()}.webp`;
  if (losslessWeb) {
    await basePipeline.clone().webp({ lossless: true, effort: 4 }).toFile(webTmp);
  } else {
    await basePipeline.clone().webp({ quality: 88, effort: 4 }).toFile(webTmp);
  }
  await fsp.rename(webTmp, options.webPath);

  const [masterStat, webStat, masterSha, webSha, masterMeta, webMeta] =
    await Promise.all([
      fsp.stat(options.masterPath),
      fsp.stat(options.webPath),
      sha256File(options.masterPath),
      sha256File(options.webPath),
      sharp(options.masterPath, { limitInputPixels: false }).metadata(),
      sharp(options.webPath, { limitInputPixels: false }).metadata(),
    ]);

  return {
    pageWidthPx,
    pageHeightPx,
    clampedCrop,
    masterAsset: {
      path: path.relative(options.repoRoot, options.masterPath).replace(/\\/g, "/"),
      format: "png",
      lossless: true,
      widthPx: masterMeta.width ?? width,
      heightPx: masterMeta.height ?? height,
      sizeBytes: masterStat.size,
      sha256: masterSha,
    },
    webAsset: {
      path: path.relative(options.repoRoot, options.webPath).replace(/\\/g, "/"),
      format: "webp",
      lossless: losslessWeb,
      widthPx: webMeta.width ?? width,
      heightPx: webMeta.height ?? height,
      sizeBytes: webStat.size,
      sha256: webSha,
    },
  };
}

/**
 * Compute central-region dark ink ratio (ignoring outer 10% margins where binder punch holes live)
 * so duplex blank pages can be verified pixel-by-pixel rather than solely by byte size.
 */
export async function measureCentralInkRatio(imagePath: string): Promise<number> {
  const sampleW = 240;
  const sampleH = 340;
  const { data, info } = await sharp(imagePath, { limitInputPixels: false })
    .grayscale()
    .resize(sampleW, sampleH, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const x0 = Math.floor(info.width * 0.12);
  const x1 = Math.ceil(info.width * 0.88);
  const y0 = Math.floor(info.height * 0.08);
  const y1 = Math.ceil(info.height * 0.92);

  let total = 0;
  let dark = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const val = data[y * info.width + x] ?? 255;
      total++;
      if (val < 180) dark++;
    }
  }
  return total > 0 ? Math.round((dark / total) * 10000) / 10000 : 0;
}

/**
 * Generate an optimized web derivative of a full manual page while keeping
 * `masterPath` untouched as archival ground truth.
 */
export async function generatePageWebDerivative(options: {
  masterPath: string;
  webPath: string;
  maxWidthPx?: number;
  lossless?: boolean;
}): Promise<{
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  sha256: string;
}> {
  await fsp.mkdir(path.dirname(options.webPath), { recursive: true });
  const meta = await sharp(options.masterPath, { limitInputPixels: false }).metadata();
  const srcW = meta.width ?? 1200;
  const maxW = options.maxWidthPx ?? srcW;

  let pipeline = sharp(options.masterPath, { limitInputPixels: false });
  if (srcW > maxW) {
    pipeline = pipeline.resize({ width: maxW, withoutEnlargement: true });
  }

  const tmpPath = `${options.webPath}.tmp-${process.pid}-${Date.now()}.webp`;
  if (options.lossless ?? true) {
    await pipeline.webp({ lossless: true, effort: 3 }).toFile(tmpPath);
  } else {
    await pipeline.webp({ quality: 84, effort: 4 }).toFile(tmpPath);
  }
  await fsp.rename(tmpPath, options.webPath);

  const [stat, sha, outMeta] = await Promise.all([
    fsp.stat(options.webPath),
    sha256File(options.webPath),
    sharp(options.webPath, { limitInputPixels: false }).metadata(),
  ]);

  return {
    widthPx: outMeta.width ?? Math.min(srcW, maxW),
    heightPx: outMeta.height ?? (meta.height ?? 1600),
    sizeBytes: stat.size,
    sha256: sha,
  };
}

export interface ScanCorruptionBand {
  startRatio: number;
  endRatio: number;
  reason: "flat_gray_band" | "vertical_streak_smear";
}

export interface ScanCorruptionResult {
  corrupted: boolean;
  bandFraction: number;
  bands: ScanCorruptionBand[];
}

/**
 * Detect internal horizontal scan-band corruption (flat gray blocks or vertical streak smears)
 * inside a rasterized page while ignoring white paper margins and normal line drawings.
 */
export async function detectScanCorruptionBands(
  imagePath: string,
): Promise<ScanCorruptionResult> {
  const sampleW = 160;
  const sampleH = 220;
  const { data, info } = await sharp(imagePath, { limitInputPixels: false })
    .grayscale()
    .resize(sampleW, sampleH, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const x0 = Math.floor(info.width * 0.1);
  const x1 = Math.ceil(info.width * 0.9);
  const colCount = Math.max(1, x1 - x0);
  const yStart = Math.floor(info.height * 0.04);
  const yEnd = Math.ceil(info.height * 0.96);

  const rowStats: Array<{
    y: number;
    mean: number;
    stddev: number;
    rowDelta: number;
  }> = [];

  for (let y = yStart; y < yEnd; y++) {
    let sum = 0;
    let deltaSum = 0;
    for (let x = x0; x < x1; x++) {
      const val = data[y * info.width + x] ?? 255;
      sum += val;
      if (y > yStart) {
        const prev = data[(y - 1) * info.width + x] ?? 255;
        deltaSum += Math.abs(val - prev);
      }
    }
    const mean = sum / colCount;
    let sq = 0;
    for (let x = x0; x < x1; x++) {
      const val = data[y * info.width + x] ?? 255;
      const diff = val - mean;
      sq += diff * diff;
    }
    const stddev = Math.sqrt(sq / colCount);
    const rowDelta = y > yStart ? deltaSum / colCount : 999;
    rowStats.push({ y, mean, stddev, rowDelta });
  }

  const sortedMeans = [...rowStats.map((r) => r.mean)].sort((a, b) => a - b);
  const paperLum = sortedMeans[Math.floor(sortedMeans.length * 0.85)] ?? 220;
  // Dark full-bleed covers (e.g. Haynes glossy front cover) are not paper-margin scan defects
  if (paperLum < 185) {
    return {
      corrupted: false,
      bandFraction: 0,
      bands: [],
    };
  }
  const maxBandLum = Math.min(195, paperLum - 22);

  const minRunRows = Math.max(16, Math.round(info.height * 0.08));
  const minStreakRows = Math.max(20, Math.round(info.height * 0.1));
  const bands: ScanCorruptionBand[] = [];

  const collectRuns = (
    predicate: (r: (typeof rowStats)[number]) => boolean,
    thresholdRows: number,
    reason: ScanCorruptionBand["reason"],
  ) => {
    let runStart: number | null = null;
    for (let i = 0; i < rowStats.length; i++) {
      const row = rowStats[i]!;
      if (predicate(row)) {
        if (runStart === null) runStart = row.y;
      } else if (runStart !== null) {
        const prevY = rowStats[i - 1]!.y;
        if (prevY - runStart + 1 >= thresholdRows) {
          bands.push({
            startRatio: Math.round((runStart / info.height) * 1000) / 1000,
            endRatio: Math.round(((prevY + 1) / info.height) * 1000) / 1000,
            reason,
          });
        }
        runStart = null;
      }
    }
    if (runStart !== null) {
      const lastY = rowStats[rowStats.length - 1]!.y;
      if (lastY - runStart + 1 >= thresholdRows) {
        bands.push({
          startRatio: Math.round((runStart / info.height) * 1000) / 1000,
          endRatio: Math.round(((lastY + 1) / info.height) * 1000) / 1000,
          reason,
        });
      }
    }
  };

  collectRuns(
    (r) => r.mean >= 35 && r.mean <= maxBandLum && r.stddev < 6.0,
    minRunRows,
    "flat_gray_band",
  );
  collectRuns(
    (r) => r.mean >= 35 && r.mean <= maxBandLum && r.rowDelta < 1.2 && r.stddev >= 6.0 && r.stddev < 35,
    minStreakRows,
    "vertical_streak_smear",
  );

  // Merge overlapping ratio intervals for accurate fraction calculation
  const sorted = [...bands].sort((a, b) => a.startRatio - b.startRatio);
  const merged: Array<{ start: number; end: number }> = [];
  for (const b of sorted) {
    const last = merged[merged.length - 1];
    if (!last || b.startRatio > last.end) {
      merged.push({ start: b.startRatio, end: b.endRatio });
    } else {
      last.end = Math.max(last.end, b.endRatio);
    }
  }
  const bandFraction =
    Math.round(merged.reduce((acc, m) => acc + (m.end - m.start), 0) * 1000) / 1000;

  return {
    corrupted: bands.length > 0,
    bandFraction,
    bands,
  };
}
