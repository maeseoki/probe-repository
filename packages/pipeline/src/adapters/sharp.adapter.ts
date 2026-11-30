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
