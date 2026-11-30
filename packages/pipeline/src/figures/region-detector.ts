import sharp from "sharp";
import type { TesseractToken } from "../adapters/tesseract.adapter.js";
import type { FigureKind } from "../adapters/sharp.adapter.js";

export interface DetectedVisualRegion {
  title: string;
  caption: string;
  captionSource?: "below" | "above" | "inline" | "override" | "fallback";
  figureKind: FigureKind;
  crop: { x: number; y: number; width: number; height: number };
  extractionMode: "embedded_image" | "page_region_render" | "full_page_extract";
  isTableVisual?: boolean;
  tableTitle?: string;
  tableCategory?: string;
}

interface TextLineBox {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  wordCount: number;
}

function buildTextLinesFromTsv(
  tokens: TesseractToken[],
  sx: number,
  sy: number,
): TextLineBox[] {
  const byLine = new Map<string, TesseractToken[]>();
  for (const t of tokens) {
    if (t.level !== 5 || !t.text.trim()) continue;
    const key = `${t.blockNum}:${t.parNum}:${t.lineNum}`;
    const list = byLine.get(key);
    if (list) list.push(t);
    else byLine.set(key, [t]);
  }
  const lines: TextLineBox[] = [];
  for (const group of byLine.values()) {
    group.sort((a, b) => a.left - b.left);
    const x0 = Math.min(...group.map((w) => Math.round(w.left * sx)));
    const y0 = Math.min(...group.map((w) => Math.round(w.top * sy)));
    const x1 = Math.max(...group.map((w) => Math.round((w.left + w.width) * sx)));
    const y1 = Math.max(...group.map((w) => Math.round((w.top + w.height) * sy)));
    lines.push({
      text: group.map((w) => w.text).join(" ").trim(),
      x0,
      y0,
      x1,
      y1,
      wordCount: group.length,
    });
  }
  return lines;
}

function findNearestCaption(
  region: { x0: number; y0: number; x1: number; y1: number },
  lines: TextLineBox[],
  pageHeightPx: number,
  pageWidthPx: number,
): { caption: string; captionSource: "below" | "above" | "fallback" } {
  const maxSearchDist = Math.round(pageHeightPx * 0.085);
  const captionPattern =
    /^(Fig\.?|Figura|Illustration|Tabla|Cuadro|Esquema|Diagrama|Despiece|Vista|Tolerancias|Especificaciones|Pares\s+de\s+apriete|Specifications|Torque|[A-Z]{1,2}\d{4,5}[-\w]*|\d+\.\d+[a-z]?)\b/i;

  const isEligibleHoriz = (l: TextLineBox) =>
    Math.min(l.x1, region.x1 + 40) - Math.max(l.x0, region.x0 - 40) >
    Math.min(40, (region.x1 - region.x0) * 0.25);

  const belowCandidates = lines.filter((l) => {
    const below = l.y0 >= region.y1 - 26 && l.y0 <= region.y1 + maxSearchDist;
    return isEligibleHoriz(l) && below && (captionPattern.test(l.text) || l.wordCount <= 14);
  });

  const strictBelow = belowCandidates.filter((l) => captionPattern.test(l.text));
  if (strictBelow.length > 0) {
    strictBelow.sort((a, b) => a.y0 - b.y0);
    const picked = [strictBelow[0]!.text];
    let prevY1 = strictBelow[0]!.y1;
    // Join up to 3 consecutive caption lines below a diagram/photo
    const nearbyLines = lines
      .filter((l) => l.y0 >= strictBelow[0]!.y0 && isEligibleHoriz(l) && l !== strictBelow[0]!)
      .sort((a, b) => a.y0 - b.y0);
    for (const cand of nearbyLines) {
      if (picked.length >= 3) break;
      if (cand.y0 - prevY1 <= Math.round(pageHeightPx * 0.026) && cand.y0 > strictBelow[0]!.y0) {
        picked.push(cand.text);
        prevY1 = cand.y1;
      } else if (cand.y0 - prevY1 > Math.round(pageHeightPx * 0.026)) {
        break;
      }
    }
    return { caption: picked.join(" ").trim(), captionSource: "below" };
  }

  // Only accept explicit caption lines above (exclude top 8% running headers & body prose)
  const aboveCandidates = lines.filter((l) => {
    const above =
      l.y0 > pageHeightPx * 0.08 &&
      l.y1 <= region.y0 + 14 &&
      l.y1 >= region.y0 - maxSearchDist;
    return isEligibleHoriz(l) && above && captionPattern.test(l.text);
  });

  if (aboveCandidates.length > 0) {
    aboveCandidates.sort((a, b) => b.y1 - a.y1);
    return { caption: aboveCandidates[0]!.text.trim(), captionSource: "above" };
  }

  if (belowCandidates.length > 0) {
    belowCandidates.sort((a, b) => a.y0 - b.y0);
    return { caption: belowCandidates[0]!.text.trim(), captionSource: "below" };
  }

  return { caption: "", captionSource: "fallback" };
}

function classifyRegionFigureKind(options: {
  sourceId: string;
  contentTypeHint: string;
  caption: string;
  regionGraySamples: { midGrayRatio: number; meanLum: number };
}): FigureKind {
  const { sourceId, contentTypeHint, caption, regionGraySamples } = options;
  if (contentTypeHint === "photograph") return "photograph";
  // Check Haynes halftone texture BEFORE lexical connector/wiring matches in prose
  if (
    sourceId === "haynes" &&
    regionGraySamples.midGrayRatio >= 0.3 &&
    regionGraySamples.meanLum < 212 &&
    !/wiring|circuit|exploded/i.test(caption)
  ) {
    return "photograph";
  }
  if (/despiece|exploded|conjunto\s+de\s+componentes/i.test(caption)) return "exploded_view";
  if (/pinout|terminales?\s+del?\s+(?:ecu|pcm|m[óo]dulo)|conector\s+[cC]?\d+|caja\s+de\s+fusibles|fuse\s+box/i.test(caption)) {
    return "pinout_connector";
  }
  if (/diagrama\s+de\s+flujo|flowchart|pinpoint|autodiagn[óo]stico/i.test(caption)) {
    return "diagnostic_flowchart";
  }
  if (/esquema\s+el[ée]ctric|wiring\s+diagram|circuit/i.test(caption)) {
    return "electrical_schematic";
  }
  if (/^(tabla|table|cuadro)\b|specifications|torque\s+spec|pares\s+de\s+apriete/i.test(caption)) {
    return "specification_table";
  }
  return "mechanical_diagram";
}

/**
 * Geometric non-text visual region detector:
 * Samples a page image onto a coarse grid, masks out prose-only TSV lines, and extracts
 * large coherent visual bounding boxes (diagrams, photos, schematics, tables) with nearby captions.
 */
export async function detectVisualRegionsOnPage(options: {
  imagePath: string;
  pageWidthPx: number;
  pageHeightPx: number;
  tokens: TesseractToken[];
  ocrScale: { sx: number; sy: number };
  sourceId: string;
  physicalPage: number;
  printedPage: string;
  contentTypeHint: string;
}): Promise<DetectedVisualRegion[]> {
  const {
    imagePath,
    pageWidthPx,
    pageHeightPx,
    tokens,
    ocrScale,
    sourceId,
    physicalPage,
    printedPage,
    contentTypeHint,
  } = options;

  const lines = buildTextLinesFromTsv(tokens, ocrScale.sx, ocrScale.sy);

  // Full-page schematics / dense tables are preserved as high-res full-content regions
  if (
    contentTypeHint === "schematic" ||
    contentTypeHint === "table"
  ) {
    const figKind: FigureKind =
      contentTypeHint === "schematic" ? "electrical_schematic" : "specification_table";
    const marginX = Math.round(pageWidthPx * 0.025);
    const marginY = Math.round(pageHeightPx * 0.03);
    const fullBox = {
      x0: marginX,
      y0: marginY,
      x1: pageWidthPx - marginX,
      y1: pageHeightPx - marginY,
    };
    const found = findNearestCaption(fullBox, lines, pageHeightPx, pageWidthPx);
    return [
      {
        title:
          found.caption ||
          `Página ${sourceId} PDF ${physicalPage} (${printedPage})`,
        caption:
          found.caption ||
          `Captura visual completa preservada (${contentTypeHint}, página ${printedPage}).`,
        captionSource: found.caption ? found.captionSource : "fallback",
        figureKind: figKind,
        crop: {
          x: fullBox.x0,
          y: fullBox.y0,
          width: fullBox.x1 - fullBox.x0,
          height: fullBox.y1 - fullBox.y0,
        },
        extractionMode: "full_page_extract",
        isTableVisual: contentTypeHint === "table",
        tableTitle:
          contentTypeHint === "table"
            ? `Tabla ${sourceId} PDF ${physicalPage} (${printedPage})`
            : undefined,
      },
    ];
  }

  // Downsample onto a 60x84 analysis grid (~1.6% resolution cells)
  const gridW = 60;
  const gridH = 84;
  const { data } = await sharp(imagePath, { limitInputPixels: false })
    .grayscale()
    .resize(gridW, gridH, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Estimate paper background luminance (75th percentile inside safe central grid)
  const samples: number[] = [];
  for (let gy = 4; gy < gridH - 4; gy++) {
    for (let gx = 3; gx < gridW - 2; gx++) {
      samples.push(data[gy * gridW + gx] ?? 255);
    }
  }
  samples.sort((a, b) => a - b);
  const bgLum = samples.length > 0 ? samples[Math.floor(samples.length * 0.75)]! : 255;
  const darkThreshold = Math.max(125, Math.min(220, bgLum - 32));
  const strongDarkThreshold = Math.max(95, bgLum - 52);

  // Mark cells covered by prose lines (>= 2 words, normal text height < 5% of page)
  const textGrid = new Uint8Array(gridW * gridH);
  for (const l of lines) {
    const lineH = l.y1 - l.y0;
    const isProseLine = l.wordCount >= 2 && lineH < pageHeightPx * 0.05;
    if (!isProseLine) continue;
    const expandX = l.wordCount >= 4 ? 1 : 0;
    const gx0 = Math.max(0, Math.floor((l.x0 / pageWidthPx) * gridW) - expandX);
    const gx1 = Math.min(gridW - 1, Math.floor((l.x1 / pageWidthPx) * gridW) + expandX);
    const gy0 = Math.max(0, Math.floor((l.y0 / pageHeightPx) * gridH));
    const gy1 = Math.min(gridH - 1, Math.floor((l.y1 / pageHeightPx) * gridH));
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        textGrid[gy * gridW + gx] = 1;
      }
    }
  }

  // Active non-prose dark cells inside central safe margin (avoid binder holes x < 5% or x > 96%)
  const active = new Uint8Array(gridW * gridH);
  const strongDark = new Uint8Array(gridW * gridH);
  for (let gy = 4; gy < gridH - 4; gy++) {
    for (let gx = 3; gx < gridW - 2; gx++) {
      const idx = gy * gridW + gx;
      const lum = data[idx] ?? 255;
      if (lum < darkThreshold && textGrid[idx] === 0) {
        active[idx] = 1;
        if (lum < strongDarkThreshold) {
          strongDark[idx] = 1;
        }
      }
    }
  }

  // Connected components with 8-neighbor flood fill (bridging 1-cell gaps inside drawings)
  const visited = new Uint8Array(gridW * gridH);
  const rawBoxes: Array<{ gx0: number; gy0: number; gx1: number; gy1: number; area: number }> = [];

  for (let sy = 4; sy < gridH - 4; sy++) {
    for (let sx = 3; sx < gridW - 2; sx++) {
      const startIdx = sy * gridW + sx;
      if (!active[startIdx] || visited[startIdx]) continue;

      const queue: Array<[number, number]> = [[sx, sy]];
      visited[startIdx] = 1;
      let gx0 = sx;
      let gx1 = sx;
      let gy0 = sy;
      let gy1 = sy;
      let cells = 0;
      let strongDarkCells = 0;

      while (queue.length > 0) {
        const [cx, cy] = queue.pop()!;
        cells++;
        if (strongDark[cy * gridW + cx]) strongDarkCells++;
        if (cx < gx0) gx0 = cx;
        if (cx > gx1) gx1 = cx;
        if (cy < gy0) gy0 = cy;
        if (cy > gy1) gy1 = cy;

        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 3 || nx >= gridW - 2 || ny < 4 || ny >= gridH - 4) continue;
            const nIdx = ny * gridW + nx;
            if (active[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              queue.push([nx, ny]);
            }
          }
        }
      }

      const spanW = gx1 - gx0 + 1;
      const spanH = gy1 - gy0 + 1;
      // Keep meaningful visual blocks (at least ~18% width, ~11% height, and >=14% strong ink)
      if (
        spanW >= 11 &&
        spanH >= 9 &&
        cells >= 18 &&
        strongDarkCells >= Math.max(8, Math.round(cells * 0.14))
      ) {
        rawBoxes.push({ gx0, gy0, gx1, gy1, area: spanW * spanH });
      }
    }
  }

  if (rawBoxes.length === 0) {
    return [];
  }

  rawBoxes.sort((a, b) => a.gy0 - b.gy0 || a.gx0 - b.gx0);
  const regions: DetectedVisualRegion[] = [];
  const padX = Math.round(pageWidthPx * 0.015);
  const padY = Math.round(pageHeightPx * 0.015);

  for (const box of rawBoxes.slice(0, 4)) {
    const x0 = Math.max(0, Math.round((box.gx0 / gridW) * pageWidthPx) - padX);
    const y0 = Math.max(0, Math.round((box.gy0 / gridH) * pageHeightPx) - padY);
    const x1 = Math.min(pageWidthPx, Math.round(((box.gx1 + 1) / gridW) * pageWidthPx) + padX);
    const y1 = Math.min(pageHeightPx, Math.round(((box.gy1 + 1) / gridH) * pageHeightPx) + padY);
    const found = findNearestCaption({ x0, y0, x1, y1 }, lines, pageHeightPx, pageWidthPx);

    let midGrayCount = 0;
    let totalGridCells = 0;
    let lumSum = 0;
    for (let gy = box.gy0; gy <= box.gy1; gy++) {
      for (let gx = box.gx0; gx <= box.gx1; gx++) {
        const lum = data[gy * gridW + gx] ?? 255;
        lumSum += lum;
        totalGridCells++;
        if (lum >= 45 && lum <= 210) midGrayCount++;
      }
    }
    const midGrayRatio = totalGridCells > 0 ? midGrayCount / totalGridCells : 0;
    const meanLum = totalGridCells > 0 ? lumSum / totalGridCells : 255;

    const figureKind = classifyRegionFigureKind({
      sourceId,
      contentTypeHint,
      caption: found.caption,
      regionGraySamples: { midGrayRatio, meanLum },
    });

    regions.push({
      title:
        found.caption ||
        `Figura detectada ${sourceId} PDF ${physicalPage} (${printedPage})`,
      caption:
        found.caption ||
        `Región visual detectada geométricamente en página ${printedPage}.`,
      captionSource: found.caption ? found.captionSource : "fallback",
      figureKind,
      crop: {
        x: x0,
        y: y0,
        width: Math.max(24, x1 - x0),
        height: Math.max(24, y1 - y0),
      },
      extractionMode: "page_region_render",
    });
  }

  return regions;
}
