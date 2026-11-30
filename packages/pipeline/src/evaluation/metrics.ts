export interface CharErrorMetrics {
  cer: number;
  editDistance: number;
  refChars: number;
  hypChars: number;
}

export interface WordErrorMetrics {
  wer: number;
  editDistance: number;
  refWords: number;
  hypWords: number;
}

export interface NumericRecallMetrics {
  recall: number;
  matched: number;
  total: number;
  matchedTokens: string[];
  missingTokens: string[];
}

export interface TableRowMismatch {
  expected: string[];
  bestExtractedRow: string[] | null;
  matchedCells: number;
}

export interface TableCellAccuracyMetrics {
  tableId: string;
  cellAccuracy: number;
  exactRowMatchRate: number;
  matchedCells: number;
  totalRefCells: number;
  matchedRows: number;
  totalRefRows: number;
  mismatchedRows: TableRowMismatch[];
}

/**
 * Normalize text for fair character/word/token comparison without inventing content:
 * - Unicode NFC
 * - Unify typographic dashes (en-dash, em-dash, minus) to ASCII hyphen '-'
 * - Unify curly quotes to ASCII quotes
 * - Collapse whitespace runs to a single space
 */
export function normalizeTextForComparison(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeWords(text: string): string[] {
  const norm = normalizeTextForComparison(text);
  if (!norm) return [];
  return norm.split(" ").filter(Boolean);
}

/**
 * Memory-efficient Levenshtein edit distance (O(min(m, n)) space).
 */
export function computeLevenshteinDistance<T>(
  ref: readonly T[],
  hyp: readonly T[],
): number {
  const m = ref.length;
  const n = hyp.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Uint32Array(n + 1);
  let curr = new Uint32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const rItem = ref[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = rItem === hyp[j - 1] ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[n] ?? 0;
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

export function computeCer(reference: string, hypothesis: string): CharErrorMetrics {
  const refChars = [...normalizeTextForComparison(reference)];
  const hypChars = [...normalizeTextForComparison(hypothesis)];
  const editDistance = computeLevenshteinDistance(refChars, hypChars);
  const cer = refChars.length > 0 ? round4(editDistance / refChars.length) : 0;
  return {
    cer,
    editDistance,
    refChars: refChars.length,
    hypChars: hypChars.length,
  };
}

export function computeWer(reference: string, hypothesis: string): WordErrorMetrics {
  const refWords = tokenizeWords(reference);
  const hypWords = tokenizeWords(hypothesis);
  const editDistance = computeLevenshteinDistance(refWords, hypWords);
  const wer = refWords.length > 0 ? round4(editDistance / refWords.length) : 0;
  return {
    wer,
    editDistance,
    refWords: refWords.length,
    hypWords: hypWords.length,
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compute recall of visually verified technical numeric/code tokens against a text corpus.
 * Uses boundary-aware matching so e.g. "2" does not spuriously match inside "20" or "25".
 */
export function computeNumericTokenRecall(
  referenceTokens: readonly string[],
  hypothesisText: string,
): NumericRecallMetrics {
  const normHyp = normalizeTextForComparison(hypothesisText).toLowerCase();
  const matchedTokens: string[] = [];
  const missingTokens: string[] = [];

  for (const rawTok of referenceTokens) {
    const normTok = normalizeTextForComparison(rawTok).toLowerCase();
    if (!normTok) continue;
    const pattern = new RegExp(
      `(?<![a-z0-9])${escapeRegExp(normTok)}(?![a-z0-9])`,
      "i",
    );
    if (pattern.test(normHyp)) {
      matchedTokens.push(rawTok);
    } else {
      missingTokens.push(rawTok);
    }
  }

  const total = matchedTokens.length + missingTokens.length;
  const recall = total > 0 ? round4(matchedTokens.length / total) : 1;
  return {
    recall,
    matched: matchedTokens.length,
    total,
    matchedTokens,
    missingTokens,
  };
}

function normalizeCellForComparison(cell: string): string {
  return normalizeTextForComparison(cell)
    .replace(/^\|+\s*|\s*\|+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function cellMatches(expectedCell: string, extractedCell: string): boolean {
  const exp = normalizeCellForComparison(expectedCell);
  const ext = normalizeCellForComparison(extractedCell);
  if (!exp && !ext) return true;
  if (!exp || !ext) return false;
  if (exp === ext) return true;
  // For numeric/range value cells, require exact normalized match (no sloppy partial hits)
  if (/^\d/.test(exp)) {
    return exp === ext;
  }
  // For descriptive text cells, allow minor trailing punctuation differences (e.g. periods/asterisks)
  const stripPunct = (s: string) => s.replace(/[.,;:*'"`]+$/g, "").trim();
  return stripPunct(exp) === stripPunct(ext);
}

/**
 * Evaluate extracted TableRecord rows against visually verified reference rows.
 * Computes optimal greedy 1-to-1 matching prioritizing exact full-row matches first,
 * then highest cell match count, then column-0 lexical overlap, so partial matches
 * never steal an exact match from another reference row.
 */
export function computeTableCellAccuracy(
  tableId: string,
  referenceRows: readonly (readonly string[])[],
  extractedRows: readonly (readonly string[])[],
): TableCellAccuracyMetrics {
  const candidates: Array<{
    refIdx: number;
    extIdx: number;
    exact: boolean;
    hits: number;
    overlap: number;
  }> = [];

  for (let r = 0; r < referenceRows.length; r++) {
    const refRow = referenceRows[r]!;
    const expWords = new Set(
      normalizeCellForComparison(refRow[0] ?? "")
        .split(/\W+/)
        .filter((w) => w.length >= 3),
    );
    for (let e = 0; e < extractedRows.length; e++) {
      const extRow = extractedRows[e]!;
      let hits = 0;
      for (let c = 0; c < refRow.length; c++) {
        if (cellMatches(refRow[c] ?? "", extRow[c] ?? "")) {
          hits++;
        }
      }
      const extWords = new Set(
        normalizeCellForComparison(extRow[0] ?? "")
          .split(/\W+/)
          .filter((w) => w.length >= 3),
      );
      let overlap = 0;
      for (const w of expWords) {
        if (extWords.has(w)) overlap++;
      }
      if (hits > 0 || overlap > 0) {
        candidates.push({
          refIdx: r,
          extIdx: e,
          exact: hits === refRow.length,
          hits,
          overlap,
        });
      }
    }
  }

  candidates.sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1;
    if (a.hits !== b.hits) return b.hits - a.hits;
    if (a.overlap !== b.overlap) return b.overlap - a.overlap;
    return a.refIdx - b.refIdx || a.extIdx - b.extIdx;
  });

  const matchedRef = new Map<number, { extIdx: number; hits: number }>();
  const usedExtracted = new Set<number>();

  for (const cand of candidates) {
    if (matchedRef.has(cand.refIdx) || usedExtracted.has(cand.extIdx)) continue;
    matchedRef.set(cand.refIdx, { extIdx: cand.extIdx, hits: cand.hits });
    usedExtracted.add(cand.extIdx);
  }

  let totalRefCells = 0;
  let matchedCells = 0;
  let matchedRows = 0;
  const mismatchedRows: TableRowMismatch[] = [];

  for (let r = 0; r < referenceRows.length; r++) {
    const refRow = referenceRows[r]!;
    totalRefCells += refRow.length;
    const assigned = matchedRef.get(r);
    const rowHits = assigned?.hits ?? 0;
    const chosen = assigned ? extractedRows[assigned.extIdx]! : null;
    matchedCells += rowHits;
    if (rowHits === refRow.length) {
      matchedRows++;
    } else {
      mismatchedRows.push({
        expected: [...refRow],
        bestExtractedRow: chosen ? [...chosen] : null,
        matchedCells: rowHits,
      });
    }
  }

  const totalRefRows = referenceRows.length;
  return {
    tableId,
    cellAccuracy: totalRefCells > 0 ? round4(matchedCells / totalRefCells) : 1,
    exactRowMatchRate: totalRefRows > 0 ? round4(matchedRows / totalRefRows) : 1,
    matchedCells,
    totalRefCells,
    matchedRows,
    totalRefRows,
    mismatchedRows,
  };
}
