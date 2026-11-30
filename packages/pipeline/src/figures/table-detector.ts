import type { ReconstructionQuality } from "@probe/core";
import type { TesseractToken } from "../adapters/tesseract.adapter.js";
import type { CropRegion } from "../adapters/sharp.adapter.js";

export type DetectedTableCategory =
  | "torque"
  | "specification"
  | "capacity"
  | "diagnostic"
  | "tool"
  | "wiring_legend"
  | "general";

export interface DetectedTableCandidate {
  title: string;
  caption: string;
  category: DetectedTableCategory;
  crop: CropRegion;
  confidenceScore: number;
  extractionMode: "page_region_render" | "full_page_extract";
  isAlignedKeyValue: boolean;
}

export interface TableQualityAssessment {
  reconstructionQuality: ReconstructionQuality;
  metrics: {
    emptyCellRatio: number;
    rowConsistency: number;
    numericColumnAlignment: number;
    headerRowPresent: boolean;
  };
}

interface ScaledLine {
  yTop: number;
  yBottom: number;
  xLeft: number;
  xRight: number;
  text: string;
  segments: Array<{ x0: number; x1: number; text: string }>;
}

const TABLE_HEADING_REGEX =
  /\b(specifications?|torque\s+specifications?|pares\s+de\s+apriete|especificaciones|datos\s+t[ée]cnicos|capacidades|capacities|tabla\s+de\s+diagn[óo]stico|cuadro\s+de\s+diagn[óo]stico|cuadro\s+de\s+inspecci[óo]n|tabla\s+de\s+s[íi]ntomas|funcionamiento\s+del\s+\w+|condiciones\s+de\s+funcionamiento|herramientas\s+especiales|special\s+tools|trouble\s+code|circuit\s+or\s+system|ref\.?\s+descripci[óo]n|switch\s+position|at\s+terminal|continuity\s+table|c[óo]digos?\s+(?:de\s+)?(?:aver[íi]a|falla|dtc)|connector\s+(?:pin|terminal)|terminales?\s+(?:del\s+)?ecu|lubricant\s+and\s+fluid|tabla\s+de\s+b[úu]squeda|tabla\s+de\s+asignaci[óo]n|wiring\s+diagram\s+key|color\s+codes?)\b/i;

const PROSE_REF_FALSE_HEADING_REGEX =
  /\b(listed\s+in|refer\s+to|tighten\s+the|this\s+chapter|seg[úu]n\s+se\s+indica|ver\s+especificaciones|apretar\s+al\s+par|make\s+sure)\b/i;

function isTableHeadingLine(text: string): boolean {
  if (!TABLE_HEADING_REGEX.test(text)) return false;
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 9 && PROSE_REF_FALSE_HEADING_REGEX.test(text)) return false;
  if (PROSE_REF_FALSE_HEADING_REGEX.test(text) && !/\b(specs?|specifications?|trouble\s+code|ref\.?\s+descripci[óo]n|switch\s+position)\b/i.test(text)) {
    return false;
  }
  return true;
}

// Require unambiguous technical units/ranges or OBD/DTC codes; avoid matching Ford tool numbers (21-155) or bare Spanish "a".
const MEASUREMENT_VALUE_REGEX =
  /(\b\d+(?:[.,/]\d+)?(?:\s*(?:[-–]|to)\s*\d+(?:[.,/]\d+)?)?\s*(?:mm|cm|in(?:ch(?:es)?)?|nm|n[·.]m|ft[-·\s]?lbs?|in[-·\s]?lbs?|lb[-·\s]?pie|kg[·.\s]?m|kgf|psi|kpa|bar|mpa|°c|°f|mv|kv|ma|ohm|kohm|ω|liters?|litros|qt|quarts?|ml|cc|oz|rpm|%|hz)\b|\b\d+(?:[.,/]\d+)?\s*(?:V|A|L)\b(?=\s|$|[,.;)])|\b\d+(?:[.,]\d+)?\s+to\s+\d+(?:[.,]\d+)?\b|\b\d+\.\d+\s*[-–]\s*\d+\.\d+\b|\b(?:[PBCU]\d{4}|PO[S0-9]{3}|DTC\s*\d{2,4})\b|\.{3,}\s*\S+$)/;

const STEP_LIST_PREFIX_REGEX = /^\d{1,2}[.)]?$/;

function buildScaledLines(
  tokens: TesseractToken[],
  sx: number,
  sy: number,
  pageWidthPx: number,
  pageHeightPx: number,
): ScaledLine[] {
  const words = tokens
    .filter((t) => t.level === 5 && t.conf >= 0 && t.text.trim().length > 0)
    .map((t) => ({
      text: t.text.trim(),
      x0: Math.round(t.left * sx),
      y0: Math.round(t.top * sy),
      x1: Math.round((t.left + t.width) * sx),
      y1: Math.round((t.top + t.height) * sy),
    }))
    .filter((w) => w.y0 > pageHeightPx * 0.03 && w.y1 < pageHeightPx * 0.96);

  if (words.length === 0) return [];
  words.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  const yTolerance = Math.max(6, Math.round(pageHeightPx * 0.0075));
  const rawBands: typeof words[] = [];
  for (const w of words) {
    const last = rawBands[rawBands.length - 1];
    if (!last) {
      rawBands.push([w]);
      continue;
    }
    const bandMidY = last.reduce((s, item) => s + (item.y0 + item.y1) / 2, 0) / last.length;
    const wMidY = (w.y0 + w.y1) / 2;
    if (Math.abs(wMidY - bandMidY) <= yTolerance) {
      last.push(w);
    } else {
      rawBands.push([w]);
    }
  }

  const gapThreshold = Math.max(24, Math.round(pageWidthPx * 0.024));
  return rawBands.map((band) => {
    band.sort((a, b) => a.x0 - b.x0);
    const segments: ScaledLine["segments"] = [];
    let curWords: string[] = [];
    let segX0 = band[0]!.x0;
    let prevX1 = -1;

    for (const w of band) {
      if (prevX1 >= 0 && w.x0 - prevX1 > gapThreshold) {
        if (curWords.length > 0) {
          segments.push({ x0: segX0, x1: prevX1, text: curWords.join(" ").trim() });
        }
        curWords = [w.text];
        segX0 = w.x0;
      } else {
        curWords.push(w.text);
      }
      prevX1 = Math.max(prevX1, w.x1);
    }
    if (curWords.length > 0) {
      segments.push({ x0: segX0, x1: prevX1, text: curWords.join(" ").trim() });
    }

    return {
      yTop: Math.min(...band.map((w) => w.y0)),
      yBottom: Math.max(...band.map((w) => w.y1)),
      xLeft: Math.min(...band.map((w) => w.x0)),
      xRight: Math.max(...band.map((w) => w.x1)),
      text: band.map((w) => w.text).join(" ").trim(),
      segments,
    };
  });
}

function classifyTableCategory(text: string): DetectedTableCategory {
  if (/torque|apriete|ft[-·\s]?lbs?|in[-·\s]?lbs?|nm\b|lb[-·\s]?pie|kgm/i.test(text)) {
    return "torque";
  }
  if (/\b(capacit\w*|capacidad\w*|fluid(?:o|os|s)?|lubricant\w*|aceite|coolant|refrigerante|quarts?)\b/i.test(text)) {
    return "capacity";
  }
  if (/diagn[óo]st|s[íi]ntoma|causa|remedy|remedio|c[óo]digo|dtc|trouble/i.test(text)) {
    return "diagnostic";
  }
  if (/herramienta|special\s+tool/i.test(text)) {
    return "tool";
  }
  if (/pin|terminal|connector|conector|color\s+code|c[óo]digo\s+de\s+color|fusible|fuse/i.test(text)) {
    return "wiring_legend";
  }
  if (/spec|especificaci|clearance|holgura|tolerancia|dimension|firing\s+order/i.test(text)) {
    return "specification";
  }
  return "general";
}

function isStepListBand(bandLines: ScaledLine[]): boolean {
  let numberedSteps = 0;
  let longProseSeg2WithDigitCol0 = 0;
  let twoSegLines = 0;
  for (const line of bandLines) {
    if (line.segments.length === 2) {
      twoSegLines++;
      const s0 = line.segments[0]!.text.trim();
      const s1 = line.segments[1]!.text.trim();
      const isStepCol0 = STEP_LIST_PREFIX_REGEX.test(s0) || /^[-•*]$/.test(s0);
      if (isStepCol0 && s1.split(/\s+/).length >= 4) {
        numberedSteps++;
      }
      if (isStepCol0 && s1.split(/\s+/).length >= 6 && !MEASUREMENT_VALUE_REGEX.test(s1)) {
        longProseSeg2WithDigitCol0++;
      }
    }
  }
  if (twoSegLines >= 3 && numberedSteps >= Math.max(2, Math.floor(twoSegLines * 0.45))) {
    return true;
  }
  if (twoSegLines >= 4 && longProseSeg2WithDigitCol0 >= Math.ceil(twoSegLines * 0.7)) {
    return true;
  }
  return false;
}

function isPureMultiColumnProse(bandLines: ScaledLine[], pageWidthPx: number): boolean {
  let twoCenterCols = 0;
  let denseProseSegs = 0;
  let measurementSegs = 0;
  let totalSegs = 0;

  for (const line of bandLines) {
    for (const seg of line.segments) {
      totalSegs++;
      const wc = seg.text.split(/\s+/).filter(Boolean).length;
      if (wc >= 5 && !MEASUREMENT_VALUE_REGEX.test(seg.text)) {
        denseProseSegs++;
      }
      if (MEASUREMENT_VALUE_REGEX.test(seg.text) || /\d+(?:\.\d+)?$/.test(seg.text)) {
        measurementSegs++;
      }
    }
    if (
      line.segments.length === 2 &&
      line.segments[0]!.x1 < pageWidthPx * 0.54 &&
      line.segments[1]!.x0 > pageWidthPx * 0.44
    ) {
      const wc0 = line.segments[0]!.text.split(/\s+/).length;
      const wc1 = line.segments[1]!.text.split(/\s+/).length;
      if (wc0 >= 4 && wc1 >= 4) twoCenterCols++;
    }
  }

  if (totalSegs === 0) return false;
  const proseRatio = denseProseSegs / totalSegs;
  const measRatio = measurementSegs / totalSegs;
  return (twoCenterCols >= Math.ceil(bandLines.length * 0.55) && measRatio < 0.2) ||
    (proseRatio >= 0.65 && measRatio < 0.16);
}

/**
 * Reject 2-column numbered figure callout legends (e.g. "1 Servofreno | 8 Rotor del sensor").
 */
function isFigureCalloutLegend(bandLines: ScaledLine[]): boolean {
  let totalSegs = 0;
  let numberedCalloutSegs = 0;
  let measLines = 0;
  const calloutRegex = /^\d{1,2}\s+[A-Za-záéíóúñÁÉÍÓÚÑ]/;

  for (const line of bandLines) {
    if (MEASUREMENT_VALUE_REGEX.test(line.text)) measLines++;
    for (const seg of line.segments) {
      totalSegs++;
      if (calloutRegex.test(seg.text.trim())) numberedCalloutSegs++;
    }
  }
  if (totalSegs === 0) return false;
  const bandText = bandLines.map((l) => l.text).join(" ");
  // Explicit Ref./Descripción parts/component index tables are valid structured tables
  if (/\bref\.?\s+descripci[óo]n\b/i.test(bandText)) return false;
  if (isTableHeadingLine(bandText) && measLines >= 2) return false;
  return (
    numberedCalloutSegs / totalSegs >= 0.42 &&
    measLines / Math.max(1, bandLines.length) < 0.25
  );
}

/**
 * Reject Table of Contents / manual index pages (e.g. "toc-1", "Sección Número", dotted refs).
 */
function isTableOfContentsBand(bandLines: ScaledLine[], printedPage: string): boolean {
  if (/^(toc|ind)-/i.test(printedPage.trim())) return true;
  const fullText = bandLines.map((l) => l.text).join(" ");
  if (
    /\b(secci[óo]n\s+n[úu]mero|table\s+of\s+contents|introductory\s+pages|contents\s+section)\b/i.test(
      fullText,
    ) ||
    /\bContents\b.*\bChapter\s+1\b/i.test(fullText)
  ) {
    return true;
  }
  const refEndingRegex =
    /(?:\b\d{1,2}[A-Z]?-\d{1,2}(?:-\d{1,2})?\b|\.\s*\.\s*\d{1,3})$/i;
  const refHits = bandLines.filter((l) => refEndingRegex.test(l.text.trim())).length;
  return refHits >= Math.max(3, Math.ceil(bandLines.length * 0.35));
}

/**
 * Detect structured and borderless/aligned technical tables (torques, specs, capacities,
 * diagnostic charts, special tools) from OCR TSV tokens while rejecting multi-column prose
 * and numbered procedural step lists.
 */
export function detectStructuredTableRegionsOnPage(options: {
  tokens: TesseractToken[];
  ocrScale: { sx: number; sy: number };
  pageWidthPx: number;
  pageHeightPx: number;
  sourceId: string;
  physicalPage: number;
  printedPage: string;
  contentTypeHint: string;
}): DetectedTableCandidate[] {
  const {
    tokens,
    ocrScale,
    pageWidthPx,
    pageHeightPx,
    sourceId,
    physicalPage,
    printedPage,
    contentTypeHint,
  } = options;

  const lines = buildScaledLines(tokens, ocrScale.sx, ocrScale.sy, pageWidthPx, pageHeightPx);
  if (lines.length < 4) return [];

  // Score each line as table-like vs prose-like
  const lineTableScore = lines.map((line, idx) => {
    const hasHeading = isTableHeadingLine(line.text);
    const hasLeaderOrMeas = MEASUREMENT_VALUE_REGEX.test(line.text);
    const segCount = line.segments.length;
    const avgWordsPerSeg =
      segCount > 0
        ? line.segments.reduce((s, seg) => s + seg.text.split(/\s+/).filter(Boolean).length, 0) /
          segCount
        : 99;
    const isShortNumberPrefix =
      segCount === 2 && STEP_LIST_PREFIX_REGEX.test(line.segments[0]!.text.trim());

    let score = 0;
    if (segCount >= 3 && avgWordsPerSeg <= 4.8) score += 2;
    else if (
      segCount === 2 &&
      (!isShortNumberPrefix ||
        (idx > 0 && /\bref\.?\s+descripci[óo]n\b/i.test(lines.slice(Math.max(0, idx - 8), idx).map((l) => l.text).join(" ")))) &&
      (hasLeaderOrMeas || avgWordsPerSeg <= 4.2 || /^\s*(?:[PBCU]\d{4}|PO\d{3}|\d{1,3})\s*$/i.test(line.segments[0]!.text))
    ) {
      score += hasLeaderOrMeas ? 2 : 1;
    } else if (/\.{3,}|…/.test(line.text) && hasLeaderOrMeas) {
      score += 2;
    }
    if (hasLeaderOrMeas) score += 1;
    if (hasHeading) score += 2;

    // Context boost from preceding table heading within 5 lines
    const hasNearbyHeading = [1, 2, 3, 4, 5].some(
      (k) => idx - k >= 0 && isTableHeadingLine(lines[idx - k]!.text),
    );
    if (hasNearbyHeading && segCount >= 2 && !isShortNumberPrefix) score += 1;

    return { line, idx, score, hasHeading, hasLeaderOrMeas };
  });

  // Group contiguous table-like runs (allowing at most 1 non-table continuation line gap inside)
  const rawBands: Array<{ startIdx: number; endIdx: number }> = [];
  let curStart: number | null = null;
  let gapLines = 0;
  const maxLineGapPx = Math.max(28, Math.round(pageHeightPx * 0.045));

  for (let i = 0; i < lineTableScore.length; i++) {
    const item = lineTableScore[i]!;
    const prevLine = i > 0 ? lines[i - 1]! : null;
    const verticalBreak = prevLine !== null && item.line.yTop - prevLine.yBottom > maxLineGapPx;

    if (verticalBreak && curStart !== null) {
      rawBands.push({ startIdx: curStart, endIdx: i - 1 });
      curStart = null;
      gapLines = 0;
    }

    if (item.score >= 2) {
      if (curStart === null) curStart = i;
      gapLines = 0;
    } else if (curStart !== null) {
      if (gapLines === 0 && item.line.segments.length <= 2 && item.line.text.length < 75) {
        gapLines++;
      } else {
        rawBands.push({ startIdx: curStart, endIdx: i - 1 - gapLines });
        curStart = null;
        gapLines = 0;
      }
    }
  }
  if (curStart !== null) {
    rawBands.push({ startIdx: curStart, endIdx: lines.length - 1 - gapLines });
  }

  // Merge adjacent bands if they are separated by <= 2.5% page height
  const mergedBands: typeof rawBands = [];
  for (const band of rawBands) {
    if (band.endIdx - band.startIdx + 1 < 4) continue;
    const prev = mergedBands[mergedBands.length - 1];
    if (
      prev &&
      lines[band.startIdx]!.yTop - lines[prev.endIdx]!.yBottom <= pageHeightPx * 0.028
    ) {
      prev.endIdx = band.endIdx;
    } else {
      mergedBands.push({ ...band });
    }
  }

  const candidates: DetectedTableCandidate[] = [];
  const padX = Math.round(pageWidthPx * 0.018);
  const padY = Math.round(pageHeightPx * 0.014);

  for (const band of mergedBands) {
    // Expand up by 1 line if a clear table heading sits immediately above
    let startIdx = band.startIdx;
    if (
      startIdx > 0 &&
      lines[startIdx]!.yTop - lines[startIdx - 1]!.yBottom <= pageHeightPx * 0.032 &&
      isTableHeadingLine(lines[startIdx - 1]!.text)
    ) {
      startIdx--;
    }

    const slice = lines.slice(startIdx, band.endIdx + 1);
    if (slice.length < 4) continue;

    // Anti-prose, anti-step-list, anti-callout-legend & anti-TOC guards
    if (isTableOfContentsBand(slice, printedPage)) continue;
    if (isFigureCalloutLegend(slice)) continue;
    if (isStepListBand(slice)) continue;
    if (isPureMultiColumnProse(slice, pageWidthPx)) continue;

    // On full-page electrical schematics, skip noisy tiny wire-label clusters unless explicit key/legend heading
    const bandText = slice.map((l) => l.text).join(" ");
    const hasExplicitHeading = isTableHeadingLine(bandText);
    const multiSegCount = slice.filter((l) => l.segments.length >= 2).length;
    const measCount = slice.filter((l) => MEASUREMENT_VALUE_REGEX.test(l.text)).length;

    if (
      contentTypeHint === "schematic" &&
      !hasExplicitHeading &&
      !(multiSegCount >= 5 && measCount >= 3)
    ) {
      continue;
    }

    // Require either explicit table heading + >=3 multi-segment rows OR strong measurement density
    if (multiSegCount < 3 && !(hasExplicitHeading && slice.length >= 4)) continue;
    if (!hasExplicitHeading && measCount < Math.max(3, Math.ceil(slice.length * 0.35))) continue;

    const x0 = Math.max(0, Math.min(...slice.map((l) => l.xLeft)) - padX);
    const y0 = Math.max(0, slice[0]!.yTop - padY);
    const x1 = Math.min(pageWidthPx, Math.max(...slice.map((l) => l.xRight)) + padX);
    const y1 = Math.min(pageHeightPx, slice[slice.length - 1]!.yBottom + padY);
    const w = x1 - x0;
    const h = y1 - y0;

    if (w < pageWidthPx * 0.25 || h < pageHeightPx * 0.07) continue;

    const category = classifyTableCategory(bandText);
    const headingLine = slice.find((l) => TABLE_HEADING_REGEX.test(l.text))?.text;
    const title = headingLine
      ? `${headingLine.slice(0, 72)} (${sourceId} p.${printedPage !== "unknown" ? printedPage : `PDF ${physicalPage}`})`
      : `Tabla ${category} — ${sourceId} PDF ${physicalPage} (${printedPage})`;

    const coversNearlyFullPage = h >= pageHeightPx * 0.78 && w >= pageWidthPx * 0.72;
    const avgScore =
      lineTableScore
        .slice(startIdx, band.endIdx + 1)
        .reduce((acc, r) => acc + r.score, 0) / slice.length;

    candidates.push({
      title,
      caption: `Tabla detectada por alineación columnar y léxico (${category}, ${slice.length} líneas).`,
      category,
      crop: { x: x0, y: y0, width: w, height: h },
      confidenceScore: Math.round(avgScore * 100) / 100,
      extractionMode: coversNearlyFullPage ? "full_page_extract" : "page_region_render",
      isAlignedKeyValue: measCount >= Math.ceil(slice.length * 0.35),
    });
  }

  return candidates.slice(0, 3);
}

/**
 * Compute empirical reconstruction quality and normalized structural metrics
 * for an extracted table (`TableRecord`).
 */
export function assessTableReconstructionQuality(options: {
  columns: string[];
  rows: string[][];
  hasOverride: boolean;
  isHumanVerified: boolean;
  lowConfWarningCount?: number;
}): TableQualityAssessment {
  const { columns, rows, hasOverride, isHumanVerified, lowConfWarningCount = 0 } = options;
  const colCount = Math.max(1, columns.length);
  const dataRows = rows.filter(
    (r) => !(r.length > 0 && /^---\s*Bloque\s+\d+\s*---$/.test(r[0]?.trim() ?? "")),
  );

  if (dataRows.length === 0 || (dataRows.length === 1 && /Sin texto OCR/i.test(dataRows[0]?.join(" ") ?? ""))) {
    return {
      reconstructionQuality: "visual_only",
      metrics: {
        emptyCellRatio: 1,
        rowConsistency: 0,
        numericColumnAlignment: 0,
        headerRowPresent: false,
      },
    };
  }

  let totalCells = 0;
  let emptyCells = 0;
  let consistentRows = 0;
  for (const r of dataRows) {
    totalCells += colCount;
    const emptyInRow = r.slice(0, colCount).filter((c) => c.trim().length === 0).length;
    emptyCells += emptyInRow;
    if (r.length === colCount && emptyInRow <= Math.floor(colCount / 2)) {
      consistentRows++;
    }
  }

  const emptyCellRatio = totalCells > 0 ? Math.round((emptyCells / totalCells) * 1000) / 1000 : 1;
  const rowConsistency =
    dataRows.length > 0 ? Math.round((consistentRows / dataRows.length) * 1000) / 1000 : 0;

  let numericCols = 0;
  for (let c = 1; c < colCount; c++) {
    const colVals = dataRows.map((r) => (r[c] ?? "").trim()).filter(Boolean);
    const numHits = colVals.filter((v) => /\d/.test(v)).length;
    if (colVals.length > 0 && numHits / colVals.length >= 0.45) numericCols++;
  }
  const numericColumnAlignment =
    colCount > 1 ? Math.round((numericCols / (colCount - 1)) * 1000) / 1000 : 0;

  const headerRowPresent = columns.some((c) => !/^Columna\s+\d+$/i.test(c.trim()));

  let reconstructionQuality: ReconstructionQuality;
  if (isHumanVerified) {
    reconstructionQuality = "structured_verified";
  } else if (hasOverride) {
    reconstructionQuality = "structured_high";
  } else if (
    rowConsistency >= 0.8 &&
    emptyCellRatio <= 0.22 &&
    headerRowPresent &&
    lowConfWarningCount === 0 &&
    dataRows.length >= 3
  ) {
    reconstructionQuality = "structured_medium";
  } else if (dataRows.length >= 2 && emptyCellRatio < 0.75) {
    reconstructionQuality = "structured_low";
  } else {
    reconstructionQuality = "visual_only";
  }

  return {
    reconstructionQuality,
    metrics: {
      emptyCellRatio,
      rowConsistency,
      numericColumnAlignment,
      headerRowPresent,
    },
  };
}
