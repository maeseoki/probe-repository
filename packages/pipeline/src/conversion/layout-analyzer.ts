import type { FigureRecord } from "@probe/core";
import { parseTesseractTsv, type TesseractToken } from "../adapters/tesseract.adapter.js";

export interface PrintedPageExtraction {
  printedPage: string;
  confidence: "verified" | "inferred" | "unknown";
  headerText: string;
  footerText: string;
}

export interface ScaledLine {
  left: number;
  top: number;
  right: number;
  bottom: number;
  text: string;
  lowConfNumericTokens: string[];
}

export interface LayoutReconstructionResult {
  markdown: string;
  lowConfidenceNumericTokens: string[];
  printedPageGuess: PrintedPageExtraction;
  detectedColumns: number;
  maskedFigureWords: number;
  isMultiColumn: boolean;
}

function insideFigureBox(
  word: { x0: number; y0: number; x1: number; y1: number },
  figures: FigureRecord[],
  masterW: number,
  masterH: number,
): FigureRecord | null {
  const cx = (word.x0 + word.x1) / 2;
  const cy = (word.y0 + word.y1) / 2;
  const pageArea = Math.max(1, masterW * masterH);
  for (const fig of figures) {
    // Only mask localized diagram/photo/pinout regions or full-page schematics.
    // Composite blueprints (>50% page area) share the canvas with prose/steps and must NOT wipe prose.
    if (fig.extractionMode === "full_page_extract" && fig.figureKind !== "electrical_schematic") {
      continue;
    }
    if (fig.figureKind === "specification_table" || fig.figureKind === "diagnostic_flowchart") {
      continue;
    }
    const areaRatio = (fig.crop.width * fig.crop.height) / pageArea;
    if (fig.extractionMode !== "full_page_extract" && areaRatio > 0.5) {
      continue;
    }
    const pad = 6;
    if (
      cx >= fig.crop.x - pad &&
      cx <= fig.crop.x + fig.crop.width + pad &&
      cy >= fig.crop.y - pad &&
      cy <= fig.crop.y + fig.crop.height + pad
    ) {
      return fig;
    }
  }
  return null;
}

export function extractPrintedPageFromEdges(options: {
  sourceId: string;
  physicalPage: number;
  headerLines: ScaledLine[];
  footerLines: ScaledLine[];
}): PrintedPageExtraction {
  const normalizeDashes = (raw: string) =>
    raw.replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D—–]+/g, "-");
  const headerText = options.headerLines.map((l) => l.text).join(" | ").trim();
  const footerText = options.footerLines.map((l) => l.text).join(" | ").trim();
  const combined = normalizeDashes(`${headerText} ${footerText}`.trim());

  if (options.sourceId === "ford-workshop-es") {
    if (options.physicalPage >= 1472 && options.physicalPage <= 1477) {
      return {
        printedPage: `Glosario-${options.physicalPage - 1471}`,
        confidence: "inferred",
        headerText,
        footerText,
      };
    }
    if (options.physicalPage >= 1478) {
      return {
        printedPage: `Indice-${options.physicalPage - 1477}`,
        confidence: "inferred",
        headerText,
        footerText,
      };
    }
    const codeMatch = combined.match(/\b(\d{2}-\d{2}[A-Za-z]?-\d{1,3})\b/);
    if (codeMatch) {
      return {
        printedPage: codeMatch[1]!.toUpperCase(),
        confidence: "inferred",
        headerText,
        footerText,
      };
    }
  } else if (options.sourceId === "haynes") {
    const normalizedHaynes = combined.replace(/\b[T7]A-(\d{1,2})\b/g, "7A-$1");
    const indexMatch = normalizedHaynes.match(/\b(IND-\d{1,2})\b/i);
    if (indexMatch) {
      return {
        printedPage: indexMatch[1]!.toUpperCase(),
        confidence: "inferred",
        headerText,
        footerText,
      };
    }
    const chMatch = normalizedHaynes.match(
      /\b((?:0|1|2[ABC]|3|4|5|6|7[AB]|8|9|10|11|12)-\d{1,3})\b/i,
    );
    if (chMatch) {
      return {
        printedPage: chMatch[1]!.toUpperCase(),
        confidence: "inferred",
        headerText,
        footerText,
      };
    }
  } else if (options.sourceId === "ford-training-es") {
    if (options.physicalPage === 1) {
      return { printedPage: "cover", confidence: "verified", headerText, footerText };
    }
    if (options.physicalPage === 99) {
      return { printedPage: "legal_colophon", confidence: "verified", headerText, footerText };
    }
    const numMatch = footerText.match(/\b(\d{1,2})\b/);
    if (numMatch) {
      const n = Number.parseInt(numMatch[1]!, 10);
      if (n >= 1 && n <= 96) {
        return {
          printedPage: String(n),
          confidence: "inferred",
          headerText,
          footerText,
        };
      }
    }
  }

  return {
    printedPage: "unknown",
    confidence: "unknown",
    headerText,
    footerText,
  };
}

/**
 * Recursive XY-Cut layout analyzer:
 * 1. Separates page headers/footers to extract printed folio numbers cleanly.
 * 2. Masks out OCR tokens inside non-table figure crops so internal drawing labels
 *    do not interleave with prose columns.
 * 3. Alternates horizontal cuts (full-width banners/tables) and vertical column cuts
 *    (1, 2 or 3 columns separated by clear vertical whitespace gutters), then inserts
 *    figure callout anchors in reading order.
 */
export function analyzeAndOrderLayoutFromTsv(options: {
  tsv: string;
  sourceId: string;
  physicalPage: number;
  pageWidthPx?: number;
  pageHeightPx?: number;
  ocrScale?: { sx: number; sy: number };
  figures?: FigureRecord[];
}): LayoutReconstructionResult {
  const { tokens } = parseTesseractTsv(options.tsv);
  const pageTok = tokens.find((t) => t.level === 1 && t.width > 0 && t.height > 0);
  const tsvW = pageTok?.width ?? options.pageWidthPx ?? 1200;
  const tsvH = pageTok?.height ?? options.pageHeightPx ?? 1600;
  const masterW = options.pageWidthPx ?? tsvW;
  const masterH = options.pageHeightPx ?? tsvH;
  const sx = options.ocrScale?.sx ?? masterW / tsvW;
  const sy = options.ocrScale?.sy ?? masterH / tsvH;

  const figures = options.figures ?? [];
  const lineMap = new Map<string, TesseractToken[]>();
  const lowConfidenceNumericTokens: string[] = [];
  let maskedFigureWords = 0;

  for (const t of tokens) {
    if (t.level !== 5 || !t.text.trim()) continue;
    const x0 = Math.round(t.left * sx);
    const y0 = Math.round(t.top * sy);
    const x1 = Math.round((t.left + t.width) * sx);
    const y1 = Math.round((t.top + t.height) * sy);

    if (figures.length > 0 && insideFigureBox({ x0, y0, x1, y1 }, figures, masterW, masterH)) {
      maskedFigureWords++;
      continue;
    }

    const key = `${t.blockNum}:${t.parNum}:${t.lineNum}`;
    const list = lineMap.get(key);
    if (list) list.push(t);
    else lineMap.set(key, [t]);

    if (t.conf >= 0 && t.conf < 75 && /\d/.test(t.text)) {
      lowConfidenceNumericTokens.push(`${t.text} (${Math.round(t.conf)}%)`);
    }
  }

  const allLines: ScaledLine[] = [];
  const columnSplitGap = Math.max(22, Math.round(masterW * 0.022));
  for (const wordList of lineMap.values()) {
    wordList.sort((a, b) => a.left - b.left);

    // Split horizontal Tesseract PSM 3 merged baselines when large column gaps appear
    const subLines: TesseractToken[][] = [];
    let currentSub: TesseractToken[] = [];
    let prevRightPx = -1;
    for (const w of wordList) {
      const wLeftPx = Math.round(w.left * sx);
      const wRightPx = Math.round((w.left + w.width) * sx);
      if (currentSub.length > 0 && prevRightPx >= 0 && wLeftPx - prevRightPx > columnSplitGap) {
        subLines.push(currentSub);
        currentSub = [w];
      } else {
        currentSub.push(w);
      }
      prevRightPx = Math.max(prevRightPx, wRightPx);
    }
    if (currentSub.length > 0) subLines.push(currentSub);

    for (const sub of subLines) {
      const left = Math.min(...sub.map((w) => Math.round(w.left * sx)));
      const top = Math.min(...sub.map((w) => Math.round(w.top * sy)));
      const right = Math.max(...sub.map((w) => Math.round((w.left + w.width) * sx)));
      const bottom = Math.max(...sub.map((w) => Math.round((w.top + w.height) * sy)));
      const text = sub
        .map((w) => w.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (!text) continue;

      allLines.push({
        left,
        top,
        right,
        bottom,
        text,
        lowConfNumericTokens: sub
          .filter((w) => w.conf >= 0 && w.conf < 75 && /\d/.test(w.text))
          .map((w) => w.text),
      });
    }
  }

  const headerLimitY = masterH * 0.072;
  const footerLimitY = masterH * 0.925;
  const headerLines = allLines.filter((l) => l.bottom <= headerLimitY);
  const footerLines = allLines.filter((l) => l.top >= footerLimitY);
  const bodyLines = allLines.filter(
    (l) => l.bottom > headerLimitY && l.top < footerLimitY,
  );

  const printedPageGuess = extractPrintedPageFromEdges({
    sourceId: options.sourceId,
    physicalPage: options.physicalPage,
    headerLines,
    footerLines,
  });

  if (bodyLines.length === 0 && figures.length === 0) {
    return {
      markdown: "_[Página sin texto OCR extraíble; consultar imagen preservada]_",
      lowConfidenceNumericTokens: [],
      printedPageGuess,
      detectedColumns: 1,
      maskedFigureWords,
      isMultiColumn: false,
    };
  }

  // Recursive XY-Cut: find horizontal split bands vs vertical column gutters
  const contentMinX = bodyLines.length > 0 ? Math.min(...bodyLines.map((l) => l.left)) : 0;
  const contentMaxX =
    bodyLines.length > 0 ? Math.max(...bodyLines.map((l) => l.right)) : masterW;
  const contentSpanX = Math.max(1, contentMaxX - contentMinX);

  type BlockItem =
    | { kind: "line"; line: ScaledLine; y: number; x: number }
    | { kind: "figure"; fig: FigureRecord; y: number; x: number };

  const items: BlockItem[] = [
    ...bodyLines.map((line) => ({ kind: "line" as const, line, y: line.top, x: line.left })),
    ...figures
      .filter((f) => f.extractionMode !== "full_page_extract")
      .map((fig) => ({ kind: "figure" as const, fig, y: fig.crop.y, x: fig.crop.x })),
  ];

  // Segment items into horizontal bands by checking whether lines are full-width or column-bounded
  // Any vertical whitespace gutter spanning >= 2.5% of contentSpanX inside a Y-slice splits columns cleanly
  function xyCut(slice: BlockItem[], depth = 0): BlockItem[] {
    if (slice.length <= 1 || depth > 6) {
      return [...slice].sort((a, b) => a.y - b.y || a.x - b.x);
    }

    const sliceMinX = Math.min(
      ...slice.map((it) => (it.kind === "line" ? it.line.left : it.fig.crop.x)),
    );
    const sliceMaxX = Math.max(
      ...slice.map((it) =>
        it.kind === "line" ? it.line.right : it.fig.crop.x + it.fig.crop.width,
      ),
    );
    const sliceSpanX = Math.max(1, sliceMaxX - sliceMinX);

    // Check if there is a vertical X gutter separating left and right groups cleanly inside this slice
    const xBins = 100;
    const binW = sliceSpanX / xBins;
    const occ = new Uint8Array(xBins);
    for (const item of slice) {
      const x0 = item.kind === "line" ? item.line.left : item.fig.crop.x;
      const x1 = item.kind === "line" ? item.line.right : item.fig.crop.x + item.fig.crop.width;
      const b0 = Math.max(0, Math.floor((x0 - sliceMinX) / binW));
      const b1 = Math.min(xBins - 1, Math.floor((x1 - sliceMinX) / binW));
      for (let b = b0; b <= b1; b++) occ[b] = 1;
    }

    // Search for widest clean vertical gutter in 12%..88% (handles both 2-col ~50% and 3-col ~33%/~66%)
    let bestGutterStart = -1;
    let bestGutterLen = 0;
    let curStart = -1;
    for (let b = 12; b <= 88; b++) {
      if (occ[b] === 0) {
        if (curStart < 0) curStart = b;
      } else {
        if (curStart >= 0 && b - curStart > bestGutterLen) {
          bestGutterStart = curStart;
          bestGutterLen = b - curStart;
        }
        curStart = -1;
      }
    }
    if (curStart >= 0 && 89 - curStart > bestGutterLen) {
      bestGutterStart = curStart;
      bestGutterLen = 89 - curStart;
    }

    if (bestGutterLen >= 2) {
      const splitX = sliceMinX + (bestGutterStart + bestGutterLen / 2) * binW;
      const leftItems = slice.filter((it) => {
        const cx =
          it.kind === "line"
            ? (it.line.left + it.line.right) / 2
            : it.fig.crop.x + it.fig.crop.width / 2;
        return cx < splitX;
      });
      const rightItems = slice.filter((it) => !leftItems.includes(it));
      if (leftItems.length > 0 && rightItems.length > 0) {
        return [...xyCut(leftItems, depth + 1), ...xyCut(rightItems, depth + 1)];
      }
    }

    // Otherwise try horizontal Y cut (separates full-width titles/tables from multi-column regions below!)
    const sortedY = [...slice].sort((a, b) => a.y - b.y);
    let maxGap = 0;
    let splitIdx = -1;
    let runningMaxBottom = -1;
    for (let i = 0; i < sortedY.length - 1; i++) {
      const it = sortedY[i]!;
      const bottom =
        it.kind === "line" ? it.line.bottom : it.fig.crop.y + it.fig.crop.height;
      if (bottom > runningMaxBottom) runningMaxBottom = bottom;
      const nextTop = sortedY[i + 1]!.y;
      const gap = nextTop - runningMaxBottom;
      if (gap > maxGap) {
        maxGap = gap;
        splitIdx = i + 1;
      }
    }

    if (splitIdx > 0 && maxGap >= Math.max(18, masterH * 0.012)) {
      return [
        ...xyCut(sortedY.slice(0, splitIdx), depth + 1),
        ...xyCut(sortedY.slice(splitIdx), depth + 1),
      ];
    }

    return sortedY;
  }

  // First separate clearly full-width header/table lines (> 64% span) so they induce horizontal cuts cleanly
  const sortedAllY = [...items].sort((a, b) => a.y - b.y);
  const bands: BlockItem[][] = [];
  let currentColBand: BlockItem[] = [];
  for (const item of sortedAllY) {
    const w =
      item.kind === "line"
        ? item.line.right - item.line.left
        : item.fig.crop.width;
    if (item.kind === "line" && w > contentSpanX * 0.64) {
      if (currentColBand.length > 0) {
        bands.push(currentColBand);
        currentColBand = [];
      }
      bands.push([item]);
    } else {
      currentColBand.push(item);
    }
  }
  if (currentColBand.length > 0) bands.push(currentColBand);

  const ordered: BlockItem[] = [];
  let maxColsDetected = 1;
  for (const band of bands) {
    if (band.length === 1) {
      ordered.push(band[0]!);
      continue;
    }
    const cut = xyCut(band, 0);
    // Estimate columns in this band by counting distinct left-x starts of lines
    const bandLines = band.filter((b): b is Extract<BlockItem, { kind: "line" }> => b.kind === "line");
    const colStarts: number[] = [];
    for (const l of bandLines) {
      if (!colStarts.some((sxVal) => Math.abs(sxVal - l.line.left) < contentSpanX * 0.22)) {
        colStarts.push(l.line.left);
      }
    }
    if (colStarts.length > maxColsDetected) maxColsDetected = Math.min(3, colStarts.length);
    ordered.push(...cut);
  }

  const mdLines: string[] = [];
  for (const fig of figures.filter((f) => f.extractionMode === "full_page_extract")) {
    mdLines.push(
      `> **[Figura página completa \`${fig.figureId}\`]** ${fig.title}${
        fig.caption ? ` — *${fig.caption}*` : ""
      }`,
      "",
    );
  }
  let prevBottom = -1;
  for (const item of ordered) {
    if (item.kind === "figure") {
      if (mdLines.length > 0 && mdLines[mdLines.length - 1] !== "") mdLines.push("");
      mdLines.push(
        `> **[Figura \`${item.fig.figureId}\`]** ${item.fig.title}${
          item.fig.caption ? ` — *${item.fig.caption}*` : ""
        }`,
      );
      mdLines.push("");
      prevBottom = item.fig.crop.y + item.fig.crop.height;
      continue;
    }

    const line = item.line;
    const text = line.text;
    const isNumberedStep = /^\d{1,3}[.)]\s+/.test(text);
    const isBullet = /^[•\-*]\s+/.test(text);
    const isUpperHeading =
      text.length >= 4 &&
      text.length <= 72 &&
      text === text.toUpperCase() &&
      /[A-ZÁÉÍÓÚÑ]{3,}/.test(text);

    if (prevBottom >= 0 && (line.top - prevBottom > 24 || line.top < prevBottom - 50)) {
      mdLines.push("");
    }

    if (isUpperHeading && !isNumberedStep) {
      mdLines.push(`#### ${text}`);
    } else if (isBullet) {
      mdLines.push(`- ${text.replace(/^[•\-*]\s+/, "")}`);
    } else {
      mdLines.push(text);
    }
    prevBottom = line.bottom;
  }

  return {
    markdown: mdLines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    lowConfidenceNumericTokens: [...new Set(lowConfidenceNumericTokens)],
    printedPageGuess,
    detectedColumns: maxColsDetected,
    maskedFigureWords,
    isMultiColumn: maxColsDetected >= 2,
  };
}
