import type { TesseractToken } from "../adapters/tesseract.adapter.js";

export interface ScaledWord {
  text: string;
  conf: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TableExtractionResult {
  columns: string[];
  rows: string[][];
  blockCount: number;
  lowConfCount: number;
  warnings: string[];
}

function sanitizeTableToken(raw: string): string {
  return raw
    .replace(/^[|¦]+|[|¦]+$/g, "")
    .replace(/[.·…]{2,}$/g, "")
    .trim();
}

function scaleWordsInsideCrop(
  tokens: TesseractToken[],
  crop: { x: number; y: number; width: number; height: number },
  pageWidthPx: number,
  pageHeightPx: number,
): ScaledWord[] {
  const pageTok = tokens.find((t) => t.level === 1 && t.width > 0 && t.height > 0);
  const scaleX = pageTok ? pageWidthPx / pageTok.width : 1;
  const scaleY = pageTok ? pageHeightPx / pageTok.height : 1;

  return tokens
    .filter((t) => t.level === 5 && t.text.length > 0)
    .map((t) => ({
      text: sanitizeTableToken(t.text),
      conf: t.conf,
      x: Math.round(t.left * scaleX),
      y: Math.round(t.top * scaleY),
      w: Math.round(t.width * scaleX),
      h: Math.round(t.height * scaleY),
    }))
    .filter(
      (w) =>
        w.text.length > 0 &&
        !/^[|¦!¡.·…-]+$/.test(w.text) &&
        w.x + w.w * 0.5 >= crop.x - 8 &&
        w.x + w.w * 0.5 <= crop.x + crop.width + 8 &&
        w.y + w.h * 0.5 >= crop.y - 8 &&
        w.y + w.h * 0.5 <= crop.y + crop.height + 8,
    );
}

/**
 * Detect side-by-side independent table blocks (e.g. left and right torque blocks on
 * ford-workshop-es p544) by projecting token X intervals onto horizontal bins and
 * splitting only at true vertical whitespace gutters that span >45% of the table height.
 */
function splitParallelTableBlocks(
  words: ScaledWord[],
  crop: { x: number; y: number; width: number; height: number },
): Array<{ xStart: number; xEnd: number; words: ScaledWord[] }> {
  if (words.length < 16 || crop.width < 120) {
    return [{ xStart: crop.x, xEnd: crop.x + crop.width, words }];
  }

  const bins = 100;
  const binWidth = crop.width / bins;
  const binCounts = new Array<number>(bins).fill(0);

  for (const w of words) {
    const startBin = Math.max(0, Math.floor((w.x - crop.x) / binWidth));
    const endBin = Math.min(bins - 1, Math.floor((w.x + w.w - crop.x) / binWidth));
    for (let b = startBin; b <= endBin; b++) {
      binCounts[b] = (binCounts[b] ?? 0) + 1;
    }
  }

  // Look for wide empty vertical gutters in the central 20%..80% X region
  const minEmptyBins = 3; // >= 3% of crop width completely empty of OCR tokens
  const gutters: number[] = [];
  let runStart = -1;
  for (let b = 20; b <= 80; b++) {
    if ((binCounts[b] ?? 0) === 0) {
      if (runStart < 0) runStart = b;
    } else {
      if (runStart >= 0 && b - runStart >= minEmptyBins) {
        const midBin = (runStart + b) / 2;
        gutters.push(crop.x + midBin * binWidth);
      }
      runStart = -1;
    }
  }

  if (gutters.length === 0) {
    return [{ xStart: crop.x, xEnd: crop.x + crop.width, words }];
  }

  // Verify splitting at splitX produces two genuine multi-column tables on left and right
  // (distinguishes true 2-block parallel tables from single 2-column tables with dotted leaders)
  const validSplits: number[] = [];
  for (const splitX of gutters) {
    const leftWords = words.filter((w) => w.x + w.w / 2 < splitX);
    const rightWords = words.filter((w) => w.x + w.w / 2 >= splitX);
    if (leftWords.length < 8 || rightWords.length < 8) continue;

    const leftExtracted = extractSingleBlockRows(leftWords, splitX - crop.x, crop.height);
    const rightExtracted = extractSingleBlockRows(
      rightWords,
      crop.x + crop.width - splitX,
      crop.height,
    );
    const leftMultiColRows = leftExtracted.rows.filter((r) => r.length >= 2).length;
    const rightMultiColRows = rightExtracted.rows.filter((r) => r.length >= 2).length;
    if (leftMultiColRows < 4 || rightMultiColRows < 4) continue;

    const leftLabelRatio =
      leftExtracted.rows.filter((r) => /^[A-Za-zÁÉÍÓÚÑ]/.test(r[0] ?? "")).length /
      Math.max(1, leftExtracted.rows.length);
    const rightLabelRatio =
      rightExtracted.rows.filter((r) => /^[A-Za-zÁÉÍÓÚÑ]/.test(r[0] ?? "")).length /
      Math.max(1, rightExtracted.rows.length);

    if (leftLabelRatio >= 0.5 && rightLabelRatio >= 0.5) {
      validSplits.push(splitX);
    }
  }

  if (validSplits.length === 0) {
    return [{ xStart: crop.x, xEnd: crop.x + crop.width, words }];
  }

  // Build disjoint X blocks
  const bounds = [crop.x, ...validSplits, crop.x + crop.width];
  const blocks: Array<{ xStart: number; xEnd: number; words: ScaledWord[] }> = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const xStart = bounds[i]!;
    const xEnd = bounds[i + 1]!;
    const blockWords = words.filter((w) => {
      const cx = w.x + w.w / 2;
      return i === bounds.length - 2 ? cx >= xStart && cx <= xEnd : cx >= xStart && cx < xEnd;
    });
    if (blockWords.length > 0) {
      blocks.push({ xStart, xEnd, words: blockWords });
    }
  }
  return blocks.length > 0 ? blocks : [{ xStart: crop.x, xEnd: crop.x + crop.width, words }];
}

function extractSingleBlockRows(
  blockWords: ScaledWord[],
  blockWidth: number,
  cropHeight: number,
): { rows: string[][]; lowConfWarnings: string[] } {
  const sorted = [...blockWords].sort((a, b) => a.y - b.y || a.x - b.x);
  const yTolerance = Math.max(7, Math.round(cropHeight * 0.008));
  const rowBands: ScaledWord[][] = [];

  for (const w of sorted) {
    const last = rowBands[rowBands.length - 1];
    if (!last) {
      rowBands.push([w]);
      continue;
    }
    const bandY = last.reduce((s, item) => s + item.y, 0) / last.length;
    if (Math.abs(w.y - bandY) <= yTolerance) {
      last.push(w);
    } else {
      rowBands.push([w]);
    }
  }

  const gapThreshold = Math.max(16, Math.round(blockWidth * 0.04));
  const rawRows: Array<{ cells: string[]; yTop: number; yBottom: number }> = [];
  const lowConfWarnings: string[] = [];

  for (const band of rowBands) {
    band.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let currentWords: string[] = [];
    let prevRight = -1;

    for (const w of band) {
      if (w.conf >= 0 && w.conf < 75 && /[A-Za-z0-9]/.test(w.text)) {
        lowConfWarnings.push(`${w.text} (${Math.round(w.conf)}%)`);
      }
      if (prevRight >= 0 && w.x - prevRight > gapThreshold) {
        cells.push(currentWords.join(" ").trim());
        currentWords = [w.text];
      } else {
        currentWords.push(w.text);
      }
      prevRight = Math.max(prevRight, w.x + w.w);
    }
    if (currentWords.length > 0) {
      cells.push(currentWords.join(" ").trim());
    }
    if (cells.some((c) => c.length > 0)) {
      rawRows.push({
        cells,
        yTop: Math.min(...band.map((w) => w.y)),
        yBottom: Math.max(...band.map((w) => w.y + w.h)),
      });
    }
  }

  // Merge obvious wrapped 2-line descriptions when column 2+ is empty on continuation row
  const mergedRows: string[][] = [];
  for (let i = 0; i < rawRows.length; i++) {
    const curr = rawRows[i]!;
    const prev = rawRows[i - 1];
    const currIsContinuation =
      curr.cells.length === 1 &&
      mergedRows.length > 0 &&
      prev !== undefined &&
      curr.yTop - prev.yBottom <= yTolerance * 2.4 &&
      (/^[a-záéíóúñ(/]/.test(curr.cells[0] ?? "") ||
        /^(de|del|en|para|con|y|o|al|las|los|to|or|and|with|for|in|on)\b/i.test(
          curr.cells[0] ?? "",
        )) &&
      !/^\d/.test(curr.cells[0] ?? "") &&
      (mergedRows[mergedRows.length - 1]!.length >= 2 ||
        /^(de|del|en|para|con|y|o|al|las|los)\b/i.test(curr.cells[0] ?? ""));

    if (currIsContinuation) {
      const targetRow = mergedRows[mergedRows.length - 1]!;
      targetRow[0] = `${targetRow[0]} ${curr.cells[0]}`.replace(/\s+/g, " ").trim();
    } else {
      mergedRows.push([...curr.cells]);
    }
  }

  return { rows: mergedRows, lowConfWarnings };
}

/**
 * Reconstruct table columns and rows deterministically from Tesseract TSV inside `crop`.
 * Automatically separates parallel vertical table blocks (e.g. 2-block torque tables)
 * so left-block and right-block items are never mixed across the same output row.
 */
export function extractMultiBlockTableFromTsv(
  tokens: TesseractToken[],
  crop: { x: number; y: number; width: number; height: number },
  pageWidthPx: number,
  pageHeightPx: number,
): TableExtractionResult {
  const words = scaleWordsInsideCrop(tokens, crop, pageWidthPx, pageHeightPx);
  if (words.length === 0) {
    return {
      columns: ["Campo OCR", "Valor / Referencia visual"],
      rows: [["Sin texto OCR estructurable en la región", "Consultar imagen visual adjunta"]],
      blockCount: 1,
      lowConfCount: 0,
      warnings: ["OCR produced zero word tokens inside table crop region."],
    };
  }

  const blocks = splitParallelTableBlocks(words, crop);
  const allRows: string[][] = [];
  const allLowConf: string[] = [];

  for (let idx = 0; idx < blocks.length; idx++) {
    const block = blocks[idx]!;
    const extracted = extractSingleBlockRows(
      block.words,
      block.xEnd - block.xStart,
      crop.height,
    );
    allLowConf.push(...extracted.lowConfWarnings);
    if (blocks.length > 1 && idx > 0 && extracted.rows.length > 0) {
      // Clear separator between parallel blocks
      allRows.push([`--- Bloque ${idx + 1} ---`]);
    }
    allRows.push(...extracted.rows);
  }

  const maxCols = Math.min(6, Math.max(2, ...allRows.map((r) => r.length)));
  const normalizedRows = allRows.map((r) => {
    const trimmed =
      r.length > maxCols
        ? [...r.slice(0, maxCols - 1), r.slice(maxCols - 1).join(" ")]
        : [...r];
    while (trimmed.length < maxCols) trimmed.push("");
    return trimmed;
  });

  const columns = Array.from({ length: maxCols }, (_, i) => `Columna ${i + 1}`);
  const warnings: string[] = [
    "Tabla extraída automáticamente desde OCR TSV; verificar cifras y encabezados frente al recorte visual original.",
  ];
  if (blocks.length > 1) {
    warnings.push(
      `Detectados ${blocks.length} bloques tabulares paralelos; procesados secuencialmente por bloque.`,
    );
  }
  if (allLowConf.length > 0) {
    warnings.push(
      `Tokens con baja confianza (<75%): ${[...new Set(allLowConf)].slice(0, 10).join(", ")}`,
    );
  }

  return {
    columns,
    rows: normalizedRows,
    blockCount: blocks.length,
    lowConfCount: allLowConf.length,
    warnings,
  };
}
