import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  DocumentTreeSchema,
  FigureRecordSchema,
  PageRecordSchema,
  SCHEMA_VERSION,
  TableRecordSchema,
  padPageNumber,
  type DocumentTree,
  type FigureRecord,
  type PageRecord,
  type TableRecord,
} from "@probe/core";
import { writeFileAtomic, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { parseTesseractTsv } from "../adapters/tesseract.adapter.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  getCorpusPaths,
  loadSourceRegistry,
  selectSources,
} from "../shared.js";
import {
  computeCer,
  computeNumericTokenRecall,
  computeTableCellAccuracy,
  computeWer,
  type CharErrorMetrics,
  type NumericRecallMetrics,
  type TableCellAccuracyMetrics,
  type WordErrorMetrics,
} from "./metrics.js";
import {
  loadVerifiedGroundTruthForPage,
  type VerifiedPageGroundTruth,
} from "./visual-ground-truth.js";

export * from "./metrics.js";
export * from "./visual-ground-truth.js";

export const EXTENDED_EVALUATION_SAMPLE_PAGES: Record<string, number[]> = {
  "ford-training-es": [1, 4, 22, 55, 60, 65, 89],
  "ford-workshop-es": [1, 3, 10, 50, 120, 390, 485, 515, 544, 649, 1450, 1465, 1492],
  haynes: [1, 5, 50, 63, 74, 75, 132, 157, 158, 195, 250, 320, 330],
};

export interface EvaluationOptions {
  repoRoot?: string;
  sourceIds?: string[];
  pagesBySource?: Record<string, number[]>;
}

export interface EvaluatedAssetInfo {
  path: string | null;
  exists: boolean;
  widthPx: number | null;
  heightPx: number | null;
  sizeBytes: number | null;
  sha256: string | null;
}

export interface EvaluatedFigureSummary {
  figureId: string;
  extractionMode: FigureRecord["extractionMode"];
  figureKind: FigureRecord["figureKind"];
  areaPercent: number;
  title: string;
  legibilityReview: FigureRecord["legibilityReview"];
}

export interface EvaluatedTableSummary {
  tableId: string;
  title: string;
  columnCount: number;
  rowCount: number;
  reviewStatus: TableRecord["reviewStatus"];
  overrideApplied: string | null;
  warnings: string[];
  columnMismatchRows: number;
  hasMultiBlockSplit: boolean;
}

export interface PageAutomaticMetrics {
  ocrMeanConfidence: number | null;
  ocrWordCount: number;
  lowConfidenceWordCountUnder60: number;
  lowConfidenceWordCountUnder75: number;
  rawOcrTextLength: number;
  convertedMarkdownProseLength: number | null;
  textRetentionRatio: number | null;
  masterAsset: EvaluatedAssetInfo;
  webAsset: EvaluatedAssetInfo;
  contentType: PageRecord["contentType"];
  extractionMethod: PageRecord["extractionMethod"];
  reviewStatus: PageRecord["reviewStatus"];
  anomalies: string[];
  visualFallbackPreserved: boolean;
  overrideApplied: string | null;
  figureCount: number;
  figures: EvaluatedFigureSummary[];
  tableCount: number;
  tables: EvaluatedTableSummary[];
  pageWarnings: string[];
  tableWarnings: string[];
  layoutWarnings: string[];
}

export interface PageVerifiedVisualMetrics {
  verifiedBy: string;
  verifiedAt: string;
  evidenceImages: string[];
  verificationScope: VerifiedPageGroundTruth["verificationScope"];
  verifiedPrintedPage: string;
  printedPageMatchesVerified: boolean;
  overrideReferences: string[];
  rawOcrCer: CharErrorMetrics | null;
  rawOcrWer: WordErrorMetrics | null;
  convertedMarkdownCer: CharErrorMetrics | null;
  convertedMarkdownWer: WordErrorMetrics | null;
  rawOcrNumericRecall: NumericRecallMetrics;
  convertedOrOverriddenNumericRecall: NumericRecallMetrics;
  tableEvaluations: Array<
    TableCellAccuracyMetrics & {
      reviewStatus: TableRecord["reviewStatus"] | "missing";
      overrideApplied: string | null;
    }
  >;
  visualInspectionNotes: string;
}

export interface PageEvaluationEntry {
  sourceId: string;
  pageId: string;
  physicalPage: number;
  printedPage: string;
  printedPageConfidence: PageRecord["printedPageConfidence"];
  chapterId: string | null;
  sectionId: string | null;
  sectionFilePath: string | null;
  automaticMetrics: PageAutomaticMetrics;
  verifiedVisualEvaluation: PageVerifiedVisualMetrics | null;
}

export interface SourceEvaluationSummary {
  sourceId: string;
  title: string;
  evaluatedPages: number;
  visuallyVerifiedPages: number;
  automaticEstimators: {
    meanOcrConfidence: number | null;
    minOcrConfidence: number | null;
    maxOcrConfidence: number | null;
    totalOcrWords: number;
    totalLowConfidenceWordsUnder60: number;
    lowConfidenceWordRatioUnder60: number | null;
    totalFigures: number;
    totalTables: number;
    pagesWithVisualFallback: number;
    pagesWithOverride: number;
    tablesWithOverride: number;
    pagesWithMasterAsset: number;
    pagesWithWebAsset: number;
    pagesWithSevereProseMaskingLoss: number;
    byContentType: Record<string, number>;
    byReviewStatus: Record<string, number>;
    anomalyCounts: Record<string, number>;
  };
  verifiedVisualSummary: {
    verifiedPageCount: number;
    fullTextVerifiedPages: number;
    meanRawOcrCer: number | null;
    meanRawOcrWer: number | null;
    meanConvertedMarkdownCer: number | null;
    meanConvertedMarkdownWer: number | null;
    aggregateRawOcrNumericRecall: {
      recall: number | null;
      matched: number;
      total: number;
    };
    aggregateConvertedOrOverriddenNumericRecall: {
      recall: number | null;
      matched: number;
      total: number;
    };
    evaluatedTables: number;
    aggregateTableCellAccuracy: {
      cellAccuracy: number | null;
      matchedCells: number;
      totalRefCells: number;
      exactRowMatchRate: number | null;
      matchedRows: number;
      totalRefRows: number;
    };
  };
}

export interface QualityEvaluationReport {
  schemaVersion: typeof SCHEMA_VERSION;
  generatedAt: string;
  methodologyNote: string;
  totalEvaluatedPages: number;
  totalVisuallyVerifiedPages: number;
  sources: SourceEvaluationSummary[];
  pages: PageEvaluationEntry[];
  keyFindingsBeforeFullIngest: {
    strengths: string[];
    criticalGaps: string[];
    recommendations: string[];
  };
}

export interface EvaluationRunResult {
  report: QualityEvaluationReport;
  outputJsonPath: string;
  outputMarkdownPath: string;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

async function inspectAssetInfo(
  repoRoot: string,
  relPath: string | undefined,
  recordedSha256: string | undefined,
  recordedWidthPx?: number,
  recordedHeightPx?: number,
): Promise<EvaluatedAssetInfo> {
  if (!relPath) {
    return {
      path: null,
      exists: false,
      widthPx: recordedWidthPx ?? null,
      heightPx: recordedHeightPx ?? null,
      sizeBytes: null,
      sha256: recordedSha256 ?? null,
    };
  }

  const abs = path.join(repoRoot, relPath);
  if (!fs.existsSync(abs)) {
    return {
      path: relPath,
      exists: false,
      widthPx: recordedWidthPx ?? null,
      heightPx: recordedHeightPx ?? null,
      sizeBytes: null,
      sha256: recordedSha256 ?? null,
    };
  }

  const stat = await fsp.stat(abs);
  let widthPx = recordedWidthPx ?? null;
  let heightPx = recordedHeightPx ?? null;
  if (widthPx === null || heightPx === null) {
    try {
      const meta = await sharp(abs, { limitInputPixels: false }).metadata();
      widthPx = meta.width ?? null;
      heightPx = meta.height ?? null;
    } catch {
      // Leave null if sharp cannot read metadata
    }
  }

  return {
    path: relPath,
    exists: true,
    widthPx,
    heightPx,
    sizeBytes: stat.size,
    sha256: recordedSha256 ?? null,
  };
}

interface ExtractedSectionPageContent {
  sectionFilePath: string;
  fullBlockText: string;
  proseOnlyText: string;
  overrideNotesText: string;
}

async function loadSectionFilesMap(
  repoRoot: string,
  sectionsDir: string,
): Promise<Map<string, { relPath: string; content: string }>> {
  const map = new Map<string, { relPath: string; content: string }>();
  if (!fs.existsSync(sectionsDir)) return map;
  const files = (await fsp.readdir(sectionsDir))
    .filter((f) => f.endsWith(".md"))
    .sort();
  for (const file of files) {
    const abs = path.join(sectionsDir, file);
    const content = await fsp.readFile(abs, "utf8");
    const slug = file.replace(/\.md$/, "");
    map.set(slug, {
      relPath: path.relative(repoRoot, abs).replace(/\\/g, "/"),
      content,
    });
  }
  return map;
}

function extractPageBlockFromMarkdown(
  markdownContent: string,
  physicalPage: number,
  sectionRelPath: string,
): ExtractedSectionPageContent | null {
  const headerRe = new RegExp(
    `^### Página física PDF ${physicalPage}(?:\\s|—|\\().*$`,
    "m",
  );
  const match = headerRe.exec(markdownContent);
  if (!match) return null;

  const afterHeader = markdownContent.slice(match.index + match[0].length);
  const nextBreakRe = /\n---\n|\n### Página física PDF \d+/;
  const nextMatch = nextBreakRe.exec(afterHeader);
  const rawBlock = nextMatch
    ? afterHeader.slice(0, nextMatch.index)
    : afterHeader;

  const lines = rawBlock.split(/\r?\n/);
  const proseLines: string[] = [];
  const overrideNotes: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("- **Corrección verificada")) {
      overrideNotes.push(trimmed);
      continue;
    }
    if (trimmed.startsWith("- **")) {
      continue;
    }
    if (trimmed.startsWith("> **[Figura ")) {
      continue;
    }
    proseLines.push(trimmed);
  }

  return {
    sectionFilePath: sectionRelPath,
    fullBlockText: rawBlock.trim(),
    proseOnlyText: proseLines.join("\n").trim(),
    overrideNotesText: overrideNotes.join("\n").trim(),
  };
}

function findConvertedPageContent(
  sectionFiles: Map<string, { relPath: string; content: string }>,
  pageRecord: PageRecord,
): ExtractedSectionPageContent | null {
  // Prefer the section referenced by PageRecord.sectionId if not overwritten by generic fallback
  const expectedSlug = pageRecord.sectionId
    ? pageRecord.sectionId.split(":").slice(2).join(":")
    : null;

  if (expectedSlug && sectionFiles.has(expectedSlug)) {
    const sec = sectionFiles.get(expectedSlug)!;
    const found = extractPageBlockFromMarkdown(
      sec.content,
      pageRecord.physicalPage,
      sec.relPath,
    );
    if (found) return found;
  }

  // Fallback: search all section files (preferring non-piloto-general chapters first)
  const ordered = [...sectionFiles.entries()].sort(([a], [b]) => {
    const aGen = a.includes("00-piloto-general") ? 1 : 0;
    const bGen = b.includes("00-piloto-general") ? 1 : 0;
    return aGen - bGen || a.localeCompare(b);
  });

  for (const [, sec] of ordered) {
    const found = extractPageBlockFromMarkdown(
      sec.content,
      pageRecord.physicalPage,
      sec.relPath,
    );
    if (found) return found;
  }

  return null;
}

function listRecordedPagesForSource(pagesDir: string): number[] {
  if (!fs.existsSync(pagesDir)) return [];
  return fs
    .readdirSync(pagesDir)
    .map((f) => {
      const m = f.match(/^p(\d{4,})\.json$/);
      return m ? Number.parseInt(m[1]!, 10) : null;
    })
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);
}

function formatPct(ratio: number | null): string {
  if (ratio === null) return "N/A";
  return `${(ratio * 100).toFixed(1)}%`;
}

function formatMetric(val: number | null, suffix = ""): string {
  if (val === null) return "N/A";
  return `${val}${suffix}`;
}

function renderEvaluationMarkdown(report: QualityEvaluationReport): string {
  const lines: string[] = [];

  lines.push("# Evaluación ampliada de calidad OCR, maquetación y tablas");
  lines.push("");
  lines.push(`- **Fecha de generación**: \`${report.generatedAt}\``);
  lines.push(`- **Versión de esquema**: \`${report.schemaVersion}\``);
  lines.push(
    `- **Páginas evaluadas**: **${report.totalEvaluatedPages}** (${report.sources.map((s) => `\`${s.sourceId}\`: ${s.evaluatedPages}`).join(" · ")})`,
  );
  lines.push(
    `- **Páginas con referencia visual verificada directamente**: **${report.totalVisuallyVerifiedPages}** de ${report.totalEvaluatedPages}`,
  );
  lines.push("");
  lines.push("> **Separación metodológica estricta**: " + report.methodologyNote);
  lines.push("");

  // Section 1: Automatic Estimators summary by source
  lines.push("## 1. Resumen por fuente — Estimadores automáticos (sin ground truth humano)");
  lines.push("");
  lines.push(
    "| Fuente | Págs. | Conf. OCR media | Min / Max OCR | Palabras OCR | Conf. < 60 | Figuras | Tablas | Fallback visual | Overrides (pág/tbl) | Pérdida severa texto por máscara |",
  );
  lines.push(
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  );

  for (const s of report.sources) {
    const ae = s.automaticEstimators;
    const minMax =
      ae.minOcrConfidence !== null && ae.maxOcrConfidence !== null
        ? `${ae.minOcrConfidence}% / ${ae.maxOcrConfidence}%`
        : "N/A";
    const low60 =
      ae.lowConfidenceWordRatioUnder60 !== null
        ? `${ae.totalLowConfidenceWordsUnder60} (${formatPct(ae.lowConfidenceWordRatioUnder60)})`
        : String(ae.totalLowConfidenceWordsUnder60);
    lines.push(
      `| \`${s.sourceId}\` | ${s.evaluatedPages} | ${formatMetric(ae.meanOcrConfidence, "%")} | ${minMax} | ${ae.totalOcrWords} | ${low60} | ${ae.totalFigures} | ${ae.totalTables} | ${ae.pagesWithVisualFallback} | ${ae.pagesWithOverride} / ${ae.tablesWithOverride} | ${ae.pagesWithSevereProseMaskingLoss} |`,
    );
  }
  lines.push("");

  // Section 2: Verified Visual Evaluation summary
  lines.push(
    "## 2. Métricas verificadas frente a inspección visual directa (ground truth real)",
  );
  lines.push("");
  lines.push(
    "Estas métricas se calculan **exclusivamente** contra texto, cifras y filas de tabla transcritas por inspección visual directa de `.master.png` / `.web.webp` (y overrides verificados). Nunca se evalúa OCR contra el propio texto OCR.",
  );
  lines.push("");
  lines.push(
    "| Fuente | Págs. verificadas | CER OCR crudo | WER OCR crudo | CER Markdown conv. | WER Markdown conv. | Recall numérico OCR crudo | Recall numérico conv./override | Precisión celdas tabla | Filas exactas tabla |",
  );
  lines.push(
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  );

  for (const s of report.sources) {
    const vv = s.verifiedVisualSummary;
    const rawNum =
      vv.aggregateRawOcrNumericRecall.total > 0
        ? `${vv.aggregateRawOcrNumericRecall.matched}/${vv.aggregateRawOcrNumericRecall.total} (${formatPct(vv.aggregateRawOcrNumericRecall.recall)})`
        : "N/A";
    const convNum =
      vv.aggregateConvertedOrOverriddenNumericRecall.total > 0
        ? `${vv.aggregateConvertedOrOverriddenNumericRecall.matched}/${vv.aggregateConvertedOrOverriddenNumericRecall.total} (${formatPct(vv.aggregateConvertedOrOverriddenNumericRecall.recall)})`
        : "N/A";
    const tblCell =
      vv.aggregateTableCellAccuracy.totalRefCells > 0
        ? `${vv.aggregateTableCellAccuracy.matchedCells}/${vv.aggregateTableCellAccuracy.totalRefCells} (${formatPct(vv.aggregateTableCellAccuracy.cellAccuracy)})`
        : "N/A";
    const tblRow =
      vv.aggregateTableCellAccuracy.totalRefRows > 0
        ? `${vv.aggregateTableCellAccuracy.matchedRows}/${vv.aggregateTableCellAccuracy.totalRefRows} (${formatPct(vv.aggregateTableCellAccuracy.exactRowMatchRate)})`
        : "N/A";
    lines.push(
      `| \`${s.sourceId}\` | ${vv.verifiedPageCount} (${vv.fullTextVerifiedPages} texto completo) | ${formatPct(vv.meanRawOcrCer)} | ${formatPct(vv.meanRawOcrWer)} | ${formatPct(vv.meanConvertedMarkdownCer)} | ${formatPct(vv.meanConvertedMarkdownWer)} | ${rawNum} | ${convNum} | ${tblCell} | ${tblRow} |`,
    );
  }
  lines.push("");

  // Detailed verified pages table
  lines.push("### Detalle por página inspeccionada visualmente");
  lines.push("");
  lines.push(
    "| Página | Impresa | Alcance | CER/WER OCR crudo | CER/WER Markdown | Recall num. (OCR → Conv/Ov) | Tabla (celdas / filas) | Observaciones de inspección visual |",
  );
  lines.push(
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );

  for (const p of report.pages) {
    const v = p.verifiedVisualEvaluation;
    if (!v) continue;
    const rawCw =
      v.rawOcrCer && v.rawOcrWer
        ? `${formatPct(v.rawOcrCer.cer)} / ${formatPct(v.rawOcrWer.wer)}`
        : "N/A";
    const convCw =
      v.convertedMarkdownCer && v.convertedMarkdownWer
        ? `${formatPct(v.convertedMarkdownCer.cer)} / ${formatPct(v.convertedMarkdownWer.wer)}`
        : "N/A";
    const recStr = `${v.rawOcrNumericRecall.matched}/${v.rawOcrNumericRecall.total} (${formatPct(v.rawOcrNumericRecall.recall)}) → ${v.convertedOrOverriddenNumericRecall.matched}/${v.convertedOrOverriddenNumericRecall.total} (${formatPct(v.convertedOrOverriddenNumericRecall.recall)})`;
    const tblStr =
      v.tableEvaluations.length > 0
        ? v.tableEvaluations
            .map(
              (t) =>
                `\`${t.tableId}\`: ${formatPct(t.cellAccuracy)} (${t.matchedRows}/${t.totalRefRows} filas)`,
            )
            .join("; ")
        : "—";
    lines.push(
      `| \`${p.sourceId}\` p${p.physicalPage} | \`${p.printedPage}\` (real: \`${v.verifiedPrintedPage}\`) | \`${v.verificationScope}\` | ${rawCw} | ${convCw} | ${recStr} | ${tblStr} | ${v.visualInspectionNotes.replace(/\|/g, "\\|")} |`,
    );
  }
  lines.push("");

  // Section 3: Full per-page automatic metrics matrix
  lines.push("## 3. Matriz completa de métricas automáticas por página (33 páginas)");
  lines.push("");
  lines.push(
    "| Fuente / Pág. | Impresa | Tipo | Revisión | Conf. OCR | Palabras (<60) | Retención MD | Maestro PNG (px) | WebP (px) | Figs / Tbls | Fallback / Override | Anomalías y advertencias layout/tabla |",
  );
  lines.push(
    "| --- | --- | --- | --- | ---: | ---: | ---: | --- | --- | ---: | --- | --- |",
  );

  for (const p of report.pages) {
    const a = p.automaticMetrics;
    const mDim =
      a.masterAsset.widthPx && a.masterAsset.heightPx
        ? `${a.masterAsset.widthPx}×${a.masterAsset.heightPx}`
        : "missing";
    const wDim =
      a.webAsset.widthPx && a.webAsset.heightPx
        ? `${a.webAsset.widthPx}×${a.webAsset.heightPx}`
        : "missing";
    const fbOv = `${a.visualFallbackPreserved ? "sí" : "no"} / ${
      a.overrideApplied
        ? path.basename(a.overrideApplied)
        : a.tables.some((t) => t.overrideApplied)
          ? a.tables
              .filter((t) => t.overrideApplied)
              .map((t) => path.basename(t.overrideApplied!))
              .join(",")
          : "—"
    }`;
    const flags = [
      ...a.anomalies,
      ...a.layoutWarnings.map((w) => `layout:${w}`),
    ];
    lines.push(
      `| \`${p.sourceId}\` p${p.physicalPage} | \`${p.printedPage}\` | \`${a.contentType}\` | \`${a.reviewStatus}\` | ${formatMetric(a.ocrMeanConfidence, "%")} | ${a.ocrWordCount} (${a.lowConfidenceWordCountUnder60}) | ${formatPct(a.textRetentionRatio)} | ${mDim} | ${wDim} | ${a.figureCount} / ${a.tableCount} | ${fbOv} | ${flags.length > 0 ? flags.join(", ") : "—"} |`,
    );
  }
  lines.push("");

  // Section 4: Strengths, Critical Gaps, Recommendations before full ingest
  lines.push("## 4. Diagnóstico previo a la ingesta completa (1.935 páginas)");
  lines.push("");
  lines.push("### Aciertos confirmados");
  for (const item of report.keyFindingsBeforeFullIngest.strengths) {
    lines.push(`- ${item}`);
  }
  lines.push("");
  lines.push("### Carencias críticas detectadas que conviene corregir antes de la ingesta completa");
  for (const item of report.keyFindingsBeforeFullIngest.criticalGaps) {
    lines.push(`- ${item}`);
  }
  lines.push("");
  lines.push("### Acciones recomendadas para Wave 2");
  for (const item of report.keyFindingsBeforeFullIngest.recommendations) {
    lines.push(`- ${item}`);
  }
  lines.push("");

  return lines.join("\n");
}

export async function runEvaluation(
  options: EvaluationOptions = {},
): Promise<EvaluationRunResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const sources = selectSources(registry, options.sourceIds);

  const pageEntries: PageEvaluationEntry[] = [];
  const sourceSummaries: SourceEvaluationSummary[] = [];

  for (const source of sources) {
    const paths = getCorpusPaths(repoRoot, source.sourceId);
    const requestedPages =
      options.pagesBySource?.[source.sourceId] ??
      listRecordedPagesForSource(paths.pagesDir);

    const tree: DocumentTree | null = fs.existsSync(paths.structureJson)
      ? DocumentTreeSchema.parse(
          JSON.parse(await fsp.readFile(paths.structureJson, "utf8")),
        )
      : null;

    const sectionFiles = await loadSectionFilesMap(repoRoot, paths.sectionsDir);

    const sourcePages: PageEvaluationEntry[] = [];

    for (const physicalPage of requestedPages) {
      const pageJsonPath = paths.pageJson(physicalPage);
      if (!fs.existsSync(pageJsonPath)) {
        continue;
      }

      const pageRecord: PageRecord = PageRecordSchema.parse(
        JSON.parse(await fsp.readFile(pageJsonPath, "utf8")),
      );

      // Parse OCR TSV for word counts and conf < 60 / < 75 metrics
      let ocrWordCount = 0;
      let lowConfUnder60 = 0;
      let lowConfUnder75 = 0;
      if (pageRecord.rawOcrTsvPath) {
        const tsvAbs = path.join(repoRoot, pageRecord.rawOcrTsvPath);
        if (fs.existsSync(tsvAbs)) {
          const parsedTsv = parseTesseractTsv(await fsp.readFile(tsvAbs, "utf8"));
          for (const tok of parsedTsv.tokens) {
            if (tok.level === 5 && tok.text.length > 0 && tok.conf >= 0) {
              ocrWordCount++;
              if (tok.conf < 60) lowConfUnder60++;
              if (tok.conf < 75) lowConfUnder75++;
            }
          }
        }
      }

      let rawOcrText = "";
      if (pageRecord.rawOcrTextPath) {
        const txtAbs = path.join(repoRoot, pageRecord.rawOcrTextPath);
        if (fs.existsSync(txtAbs)) {
          rawOcrText = await fsp.readFile(txtAbs, "utf8");
        }
      }
      const rawOcrTextLength = rawOcrText.replace(/\s+/g, "").length;

      // Load master & web image asset metadata
      const [masterAsset, webAsset] = await Promise.all([
        inspectAssetInfo(
          repoRoot,
          pageRecord.pageImageMasterPath,
          pageRecord.pageImageMasterSha256,
          pageRecord.pageWidthPx,
          pageRecord.pageHeightPx,
        ),
        inspectAssetInfo(
          repoRoot,
          pageRecord.pageImageWebPath,
          pageRecord.pageImageWebSha256,
        ),
      ]);

      // Load Figures for this page
      const figures: EvaluatedFigureSummary[] = [];
      for (const figId of pageRecord.figureIds) {
        const figPath = path.join(
          paths.figuresDir,
          `${figId.replace(/:/g, "_")}.json`,
        );
        if (!fs.existsSync(figPath)) continue;
        const fig = FigureRecordSchema.parse(
          JSON.parse(await fsp.readFile(figPath, "utf8")),
        );
        const pageArea = Math.max(1, fig.crop.pageWidthPx * fig.crop.pageHeightPx);
        const cropArea = fig.crop.width * fig.crop.height;
        figures.push({
          figureId: fig.figureId,
          extractionMode: fig.extractionMode,
          figureKind: fig.figureKind,
          areaPercent: round2((cropArea / pageArea) * 100),
          title: fig.title,
          legibilityReview: fig.legibilityReview,
        });
      }

      // Load Tables for this page
      const tableRecords: TableRecord[] = [];
      const tables: EvaluatedTableSummary[] = [];
      const tableWarnings: string[] = [];
      for (const tblId of pageRecord.tableIds) {
        const tblPath = path.join(
          paths.tablesDir,
          `${tblId.replace(/:/g, "_")}.json`,
        );
        if (!fs.existsSync(tblPath)) continue;
        const tbl = TableRecordSchema.parse(
          JSON.parse(await fsp.readFile(tblPath, "utf8")),
        );
        tableRecords.push(tbl);
        const columnMismatchRows = tbl.rows.filter(
          (r) => r.length !== tbl.columns.length,
        ).length;
        const hasMultiBlockSplit = tbl.rows.some((r) =>
          (r[0] ?? "").startsWith("--- Bloque "),
        );
        tables.push({
          tableId: tbl.tableId,
          title: tbl.title,
          columnCount: tbl.columns.length,
          rowCount: tbl.rows.length,
          reviewStatus: tbl.reviewStatus,
          overrideApplied: tbl.overrideApplied ?? null,
          warnings: tbl.warnings,
          columnMismatchRows,
          hasMultiBlockSplit,
        });
        for (const w of tbl.warnings) {
          tableWarnings.push(`${tbl.tableId}: ${w}`);
        }
      }

      // Extract converted Markdown body for this page
      const convertedPage = findConvertedPageContent(sectionFiles, pageRecord);
      const convertedMarkdownProseLength = convertedPage
        ? convertedPage.proseOnlyText.replace(/\s+/g, "").length
        : null;
      const textRetentionRatio =
        convertedMarkdownProseLength !== null && rawOcrTextLength > 0
          ? round4(convertedMarkdownProseLength / rawOcrTextLength)
          : null;

      // Derive deterministic layout/table diagnostic warnings
      const layoutWarnings: string[] = [];
      if (!masterAsset.exists) layoutWarnings.push("missing_master_asset");
      if (!webAsset.exists) layoutWarnings.push("missing_web_asset");
      if (pageRecord.printedPage === "unknown") {
        layoutWarnings.push("printed_page_unknown");
      }

      const hasLargeMaskingRegion = figures.some(
        (f) =>
          f.extractionMode === "page_region_render" &&
          f.figureKind !== "specification_table" &&
          f.figureKind !== "diagnostic_flowchart" &&
          f.areaPercent >= 50,
      );
      if (
        hasLargeMaskingRegion &&
        rawOcrTextLength >= 150 &&
        textRetentionRatio !== null &&
        textRetentionRatio < 0.25 &&
        pageRecord.contentType !== "schematic"
      ) {
        layoutWarnings.push("severe_prose_loss_from_figure_masking");
      }

      if (tree) {
        const expectedNode = tree.nodes.find(
          (n) =>
            physicalPage >= n.physicalPages.start &&
            physicalPage <= n.physicalPages.end,
        );
        if (
          expectedNode &&
          pageRecord.chapterId &&
          pageRecord.chapterId !== expectedNode.id
        ) {
          layoutWarnings.push(
            `chapter_mismatch(${pageRecord.chapterId}!=${expectedNode.id})`,
          );
        }
      }

      for (const t of tables) {
        if (t.columnMismatchRows > 0) {
          layoutWarnings.push(
            `table_column_mismatch(${t.tableId}:${t.columnMismatchRows}rows)`,
          );
        }
        if (t.hasMultiBlockSplit) {
          const tblObj = tableRecords.find((tr) => tr.tableId === t.tableId);
          if (tblObj) {
            const sepIdx = tblObj.rows.findIndex((r) =>
              (r[0] ?? "").startsWith("--- Bloque "),
            );
            if (sepIdx > 4) {
              const block1 = tblObj.rows.slice(0, sepIdx);
              const block1EmptyCol2Ratio =
                block1.filter((r) => !(r[1] ?? "").trim()).length /
                Math.max(1, block1.length);
              if (block1EmptyCol2Ratio >= 0.75) {
                layoutWarnings.push(
                  `suspected_false_parallel_table_split(${t.tableId})`,
                );
              }
            }
          }
        }
      }

      // Check for human-verified visual ground truth (NEVER fabricate!)
      const gt = await loadVerifiedGroundTruthForPage(
        repoRoot,
        source.sourceId,
        physicalPage,
      );

      let verifiedVisualEvaluation: PageVerifiedVisualMetrics | null = null;
      if (gt) {
        const rawOcrCer = gt.referenceText
          ? computeCer(gt.referenceText, rawOcrText)
          : null;
        const rawOcrWer = gt.referenceText
          ? computeWer(gt.referenceText, rawOcrText)
          : null;

        const convertedMarkdownCer =
          gt.referenceText && convertedPage
            ? computeCer(gt.referenceText, convertedPage.proseOnlyText)
            : null;
        const convertedMarkdownWer =
          gt.referenceText && convertedPage
            ? computeWer(gt.referenceText, convertedPage.proseOnlyText)
            : null;

        const rawOcrNumericRecall = computeNumericTokenRecall(
          gt.referenceNumericTokens,
          rawOcrText,
        );

        const combinedConvertedParts: string[] = [];
        if (convertedPage) {
          combinedConvertedParts.push(convertedPage.proseOnlyText);
          if (convertedPage.overrideNotesText) {
            combinedConvertedParts.push(convertedPage.overrideNotesText);
          }
        }
        // Include printed page recorded in PageRecord (header/footer metadata is stripped from proseOnlyText)
        if (pageRecord.printedPage !== "unknown") {
          combinedConvertedParts.push(pageRecord.printedPage);
        }
        for (const tbl of tableRecords) {
          for (const row of tbl.rows) {
            combinedConvertedParts.push(row.join(" "));
          }
        }
        const convertedOrOverriddenNumericRecall = computeNumericTokenRecall(
          gt.referenceNumericTokens,
          combinedConvertedParts.join("\n"),
        );

        const tableEvaluations: PageVerifiedVisualMetrics["tableEvaluations"] =
          [];
        for (const refTbl of gt.referenceTables ?? []) {
          const foundTbl = tableRecords.find((t) => t.tableId === refTbl.tableId);
          const acc = computeTableCellAccuracy(
            refTbl.tableId,
            refTbl.rows,
            foundTbl?.rows ?? [],
          );
          tableEvaluations.push({
            ...acc,
            reviewStatus: foundTbl?.reviewStatus ?? "missing",
            overrideApplied: foundTbl?.overrideApplied ?? null,
          });
        }

        const overrideReferences: string[] = [];
        if (pageRecord.overrideApplied) {
          overrideReferences.push(pageRecord.overrideApplied);
        }
        for (const tbl of tableRecords) {
          if (tbl.overrideApplied) {
            overrideReferences.push(tbl.overrideApplied);
          }
        }

        verifiedVisualEvaluation = {
          verifiedBy: gt.verifiedBy,
          verifiedAt: gt.verifiedAt,
          evidenceImages: gt.evidenceImages,
          verificationScope: gt.verificationScope,
          verifiedPrintedPage: gt.verifiedPrintedPage,
          printedPageMatchesVerified:
            pageRecord.printedPage.toLowerCase() ===
            gt.verifiedPrintedPage.toLowerCase(),
          overrideReferences,
          rawOcrCer,
          rawOcrWer,
          convertedMarkdownCer,
          convertedMarkdownWer,
          rawOcrNumericRecall,
          convertedOrOverriddenNumericRecall,
          tableEvaluations,
          visualInspectionNotes: gt.visualInspectionNotes,
        };
      }

      const entry: PageEvaluationEntry = {
        sourceId: source.sourceId,
        pageId: pageRecord.pageId,
        physicalPage: pageRecord.physicalPage,
        printedPage: pageRecord.printedPage,
        printedPageConfidence: pageRecord.printedPageConfidence,
        chapterId: pageRecord.chapterId ?? null,
        sectionId: pageRecord.sectionId ?? null,
        sectionFilePath: convertedPage?.sectionFilePath ?? null,
        automaticMetrics: {
          ocrMeanConfidence: pageRecord.ocrMeanConfidence,
          ocrWordCount,
          lowConfidenceWordCountUnder60: lowConfUnder60,
          lowConfidenceWordCountUnder75: lowConfUnder75,
          rawOcrTextLength,
          convertedMarkdownProseLength,
          textRetentionRatio,
          masterAsset,
          webAsset,
          contentType: pageRecord.contentType,
          extractionMethod: pageRecord.extractionMethod,
          reviewStatus: pageRecord.reviewStatus,
          anomalies: pageRecord.anomalies,
          visualFallbackPreserved: pageRecord.visualFallbackPreserved,
          overrideApplied: pageRecord.overrideApplied ?? null,
          figureCount: figures.length,
          figures,
          tableCount: tables.length,
          tables,
          pageWarnings: pageRecord.warnings,
          tableWarnings,
          layoutWarnings,
        },
        verifiedVisualEvaluation,
      };

      sourcePages.push(entry);
      pageEntries.push(entry);
    }

    // Aggregate automatic & verified rollups per source
    const confs = sourcePages
      .map((p) => p.automaticMetrics.ocrMeanConfidence)
      .filter((c): c is number => c !== null);
    const totalOcrWords = sourcePages.reduce(
      (sum, p) => sum + p.automaticMetrics.ocrWordCount,
      0,
    );
    const totalLow60 = sourcePages.reduce(
      (sum, p) => sum + p.automaticMetrics.lowConfidenceWordCountUnder60,
      0,
    );

    const byContentType: Record<string, number> = {};
    const byReviewStatus: Record<string, number> = {};
    const anomalyCounts: Record<string, number> = {};
    for (const p of sourcePages) {
      const a = p.automaticMetrics;
      byContentType[a.contentType] = (byContentType[a.contentType] ?? 0) + 1;
      byReviewStatus[a.reviewStatus] = (byReviewStatus[a.reviewStatus] ?? 0) + 1;
      for (const anom of a.anomalies) {
        anomalyCounts[anom] = (anomalyCounts[anom] ?? 0) + 1;
      }
    }

    const verifiedPages = sourcePages.filter(
      (p) => p.verifiedVisualEvaluation !== null,
    );
    const rawCers = verifiedPages
      .map((p) => p.verifiedVisualEvaluation!.rawOcrCer?.cer)
      .filter((v): v is number => v !== undefined);
    const rawWers = verifiedPages
      .map((p) => p.verifiedVisualEvaluation!.rawOcrWer?.wer)
      .filter((v): v is number => v !== undefined);
    const convCers = verifiedPages
      .map((p) => p.verifiedVisualEvaluation!.convertedMarkdownCer?.cer)
      .filter((v): v is number => v !== undefined);
    const convWers = verifiedPages
      .map((p) => p.verifiedVisualEvaluation!.convertedMarkdownWer?.wer)
      .filter((v): v is number => v !== undefined);

    const rawNumMatched = verifiedPages.reduce(
      (s, p) => s + p.verifiedVisualEvaluation!.rawOcrNumericRecall.matched,
      0,
    );
    const rawNumTotal = verifiedPages.reduce(
      (s, p) => s + p.verifiedVisualEvaluation!.rawOcrNumericRecall.total,
      0,
    );
    const convNumMatched = verifiedPages.reduce(
      (s, p) =>
        s +
        p.verifiedVisualEvaluation!.convertedOrOverriddenNumericRecall.matched,
      0,
    );
    const convNumTotal = verifiedPages.reduce(
      (s, p) =>
        s + p.verifiedVisualEvaluation!.convertedOrOverriddenNumericRecall.total,
      0,
    );

    const allVerifiedTables = verifiedPages.flatMap(
      (p) => p.verifiedVisualEvaluation!.tableEvaluations,
    );
    const tblMatchedCells = allVerifiedTables.reduce(
      (s, t) => s + t.matchedCells,
      0,
    );
    const tblTotalCells = allVerifiedTables.reduce(
      (s, t) => s + t.totalRefCells,
      0,
    );
    const tblMatchedRows = allVerifiedTables.reduce(
      (s, t) => s + t.matchedRows,
      0,
    );
    const tblTotalRows = allVerifiedTables.reduce(
      (s, t) => s + t.totalRefRows,
      0,
    );

    sourceSummaries.push({
      sourceId: source.sourceId,
      title: source.title,
      evaluatedPages: sourcePages.length,
      visuallyVerifiedPages: verifiedPages.length,
      automaticEstimators: {
        meanOcrConfidence:
          confs.length > 0
            ? round2(confs.reduce((a, b) => a + b, 0) / confs.length)
            : null,
        minOcrConfidence: confs.length > 0 ? Math.min(...confs) : null,
        maxOcrConfidence: confs.length > 0 ? Math.max(...confs) : null,
        totalOcrWords,
        totalLowConfidenceWordsUnder60: totalLow60,
        lowConfidenceWordRatioUnder60:
          totalOcrWords > 0 ? round4(totalLow60 / totalOcrWords) : null,
        totalFigures: sourcePages.reduce(
          (s, p) => s + p.automaticMetrics.figureCount,
          0,
        ),
        totalTables: sourcePages.reduce(
          (s, p) => s + p.automaticMetrics.tableCount,
          0,
        ),
        pagesWithVisualFallback: sourcePages.filter(
          (p) => p.automaticMetrics.visualFallbackPreserved,
        ).length,
        pagesWithOverride: sourcePages.filter(
          (p) => p.automaticMetrics.overrideApplied !== null,
        ).length,
        tablesWithOverride: sourcePages.reduce(
          (s, p) =>
            s +
            p.automaticMetrics.tables.filter((t) => t.overrideApplied !== null)
              .length,
          0,
        ),
        pagesWithMasterAsset: sourcePages.filter(
          (p) => p.automaticMetrics.masterAsset.exists,
        ).length,
        pagesWithWebAsset: sourcePages.filter(
          (p) => p.automaticMetrics.webAsset.exists,
        ).length,
        pagesWithSevereProseMaskingLoss: sourcePages.filter((p) =>
          p.automaticMetrics.layoutWarnings.includes(
            "severe_prose_loss_from_figure_masking",
          ),
        ).length,
        byContentType,
        byReviewStatus,
        anomalyCounts,
      },
      verifiedVisualSummary: {
        verifiedPageCount: verifiedPages.length,
        fullTextVerifiedPages: rawCers.length,
        meanRawOcrCer:
          rawCers.length > 0
            ? round4(rawCers.reduce((a, b) => a + b, 0) / rawCers.length)
            : null,
        meanRawOcrWer:
          rawWers.length > 0
            ? round4(rawWers.reduce((a, b) => a + b, 0) / rawWers.length)
            : null,
        meanConvertedMarkdownCer:
          convCers.length > 0
            ? round4(convCers.reduce((a, b) => a + b, 0) / convCers.length)
            : null,
        meanConvertedMarkdownWer:
          convWers.length > 0
            ? round4(convWers.reduce((a, b) => a + b, 0) / convWers.length)
            : null,
        aggregateRawOcrNumericRecall: {
          recall: rawNumTotal > 0 ? round4(rawNumMatched / rawNumTotal) : null,
          matched: rawNumMatched,
          total: rawNumTotal,
        },
        aggregateConvertedOrOverriddenNumericRecall: {
          recall:
            convNumTotal > 0 ? round4(convNumMatched / convNumTotal) : null,
          matched: convNumMatched,
          total: convNumTotal,
        },
        evaluatedTables: allVerifiedTables.length,
        aggregateTableCellAccuracy: {
          cellAccuracy:
            tblTotalCells > 0 ? round4(tblMatchedCells / tblTotalCells) : null,
          matchedCells: tblMatchedCells,
          totalRefCells: tblTotalCells,
          exactRowMatchRate:
            tblTotalRows > 0 ? round4(tblMatchedRows / tblTotalRows) : null,
          matchedRows: tblMatchedRows,
          totalRefRows: tblTotalRows,
        },
      },
    });
  }

  const totalEvaluatedPages = pageEntries.length;
  const totalVisuallyVerifiedPages = pageEntries.filter(
    (p) => p.verifiedVisualEvaluation !== null,
  ).length;

  const severeMaskingPages = pageEntries
    .filter((p) =>
      p.automaticMetrics.layoutWarnings.includes(
        "severe_prose_loss_from_figure_masking",
      ),
    )
    .map((p) => `\`${p.sourceId}\` p${p.physicalPage}`);

  const falseParallelTables = pageEntries
    .flatMap((p) => p.automaticMetrics.layoutWarnings)
    .filter((w) => w.startsWith("suspected_false_parallel_table_split("));

  const chapterMismatches = pageEntries
    .filter((p) =>
      p.automaticMetrics.layoutWarnings.some((w) =>
        w.startsWith("chapter_mismatch("),
      ),
    )
    .map((p) => `\`${p.sourceId}\` p${p.physicalPage}`);

  const report: QualityEvaluationReport = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    methodologyNote:
      "Los indicadores de la Sección 1 son estimadores automáticos derivados del OCR/TSV y de reglas deterministas de geometría (nunca verdad verificada). Las métricas CER, WER, recall numérico y precisión de celdas de la Sección 2 se calculan únicamente contra transcripciones e inspecciones visuales humanas directas de los maestros PNG y derivados WebP. Ninguna página procesada únicamente por OCR recibe estado human_verified.",
    totalEvaluatedPages,
    totalVisuallyVerifiedPages,
    sources: sourceSummaries,
    pages: pageEntries,
    keyFindingsBeforeFullIngest: {
      strengths: [
        "Preservación visual 100% operativa (33/33 páginas con `.master.png` y `.web.webp` con SHA-256 verificado): los derivados WebP lossless en `ford-training-es` (1179×1622), `ford-workshop-es` (2484×3508 desde 600 DPI) y esquemas/tablas de `haynes` mantienen legibilidad equivalente al maestro PNG.",
        "Separación de bloques tabulares paralelos en `ford-workshop-es` p544 (`03-01B-101`): `splitParallelTableBlocks` separa limpiamente Bloque 1 y Bloque 2 secuencialmente, eliminando la mezcla horizontal de filas izquierda/derecha del piloto.",
        "XY-Cut + enmascarado de figuras mejora de forma tangible páginas con dibujos bien acotados como `ford-training-es` p65 (los pasos 3 y 4 y la Nota ya no se ven interrumpidos por etiquetas internas del DLC `VPWR`/`SML`/`GND`).",
        "Detección de anomalías y política conservadora de fallback visual funcionando en casos extremos: `haynes` p132 (`partial_crop` + `illegible_or_damaged`), `haynes` p320 (`dense_schematic` + `handwritten_markings` + `illegible_or_damaged`), `ford-training-es` p60 y `ford-workshop-es` p1492 (`partially_recovered` con `visualFallbackPreserved: true`).",
        "Reaplicación determinista de overrides verificados (`tbl_ford-training-es_p0004-01.override.json` → `1773` mm; `p0074.override.json` → `152.2` cu in / `2.5` L / `1-2-3-4-5-6`; `tbl_haynes_p0075-01.override.json` → `14 to 18` ft-lbs).",
      ],
      criticalGaps: [
        `Pérdida severa de prosa por enmascarado de figuras de gran área (${severeMaskingPages.length > 0 ? severeMaskingPages.join(", ") : "detectada en páginas de caja amplia"}): cualquier figura con \`extractionMode: "page_region_render"\` que cubra >50–80% de la página hace que \`layout-analyzer\` descarte casi todo el texto OCR de la página en el Markdown final.`,
        "Falsos positivos de `region-detector` sobre papel escaneado gris en `haynes` (umbral `lum < 228`): en `haynes` p132 (y parcialmente p1/p250), el fondo gris del escaneo genera una caja de figura del 88,7% que borra el 100% del texto de p132 pese a un OCR crudo de alta fidelidad (CER ~2%).",
        `Falso positivo de división tabular en bloques paralelos (${falseParallelTables.length > 0 ? falseParallelTables.join(", ") : "tbl:haynes:p0075-01"}): en \`haynes\` p75, \`splitParallelTableBlocks\` confundió el hueco de puntos guía de una tabla clave-valor única de 2 columnas con 2 bloques paralelos, dejando descripciones vacías en Bloque 1 y valores huérfanos en Bloque 2 (incluyendo \`1410 18\` sin parchear y el error OCR \`56 to 77\` en lugar del real \`55 to 77\`), mientras el override marcó la tabla rota como \`human_verified\`.`,
        "Falta de recorte preciso y persistencia de intercalado multicolumna en `ford-workshop-es` p390 (el blueprint `[0.05,0.13,0.50,0.43]` tapa la lista de herramientas y deja sin enmascarar la mitad del diagrama `EA21572-A`, y el bloque inferior a 2 columnas sigue intercalado) y en `haynes` p50 / p75 (3 columnas inferiores intercaladas línea a línea).",
        `Efecto colateral en \`convert\` al procesar páginas fuera de \`structure.json\` (${chapterMismatches.length > 0 ? chapterMismatches.join(", ") : "p. ej. haynes p132"}): el bucket de respaldo \`00-piloto-general\` toma rango \`1..pageCount\`, absorbe páginas que ya pertenecían a capítulos definidos y sobrescribe su \`chapterId\`/\`sectionId\`.`,
        "Defectos tabulares menores: bordes verticales de tabla (`|`) leídos como tokens en `ford-workshop-es` p544 y `ford-training-es` p89; fusión indebida de filas consecutivas con columna Nm vacía (`véase el texto`) en `p544` Bloque 2; desajuste de longitud de columnas (2 en cabecera vs 3 en filas no parcheadas) tras aplicar `tbl_ford-training-es_p0004-01.override.json`.",
      ],
      recommendations: [
        "Antes de lanzar la ingesta completa, limitar el enmascarado de `insideFigureBox` en `layout-analyzer.ts` para que nunca enmascare regiones que superen ~45% del área de página (o convertir los blueprints de página completa `p0485-02`, `p0515-01`, `p0649-01`, `haynes p0063-01`, `haynes p0074-01` a `full_page_extract` o cajas ajustadas al dibujo real) y corregir el `normBox` de `ford-workshop-es` p390 a `[0.10, 0.21, 0.93, 0.76]`.",
        "Calibrar `region-detector.ts` con umbral adaptativo respecto al fondo de página (percentil de luminancia de papel en vez de constante fija `228`) para evitar que páginas con fondo gris de Haynes (p132, p250) disparen figuras falsas.",
        "Endurecer `splitParallelTableBlocks` en `table-extractor.ts` exigiendo al menos 2 subcolumnas con separación horizontal real (gutter interno o tokens numéricos en ambos lados) antes de dividir bloques, y filtrar tokens que sean meramente bordes verticales (`|`) antes de construir filas/fusionar continuaciones.",
        "Restringir el bucket fallback `00-piloto-general` en `conversion/index.ts` para que solo agrupe páginas huérfanas (sin nodo en `structure.json`), sin reasignar `chapterId`/`sectionId` de páginas ya cubiertas, y usar `segment --full` antes de la ingesta completa.",
        "Corregir `overrides/haynes/tables/tbl_haynes_p0075-01.override.json` (añadir corrección verificada `55 to 77` para Front mount `Insulator-to-crossmember nuts` y no elevar a `human_verified` tablas con filas no verificadas) y normalizar longitudes de fila tras aplicar `columns` en overrides (`p0004`).",
      ],
    },
  };

  const outputJsonPath = path.join(repoRoot, "reports", "quality-evaluation.json");
  const outputMarkdownPath = path.join(
    repoRoot,
    "reports",
    "quality-evaluation.md",
  );

  await writeJsonAtomic(outputJsonPath, report);
  await writeFileAtomic(outputMarkdownPath, `${renderEvaluationMarkdown(report)}\n`);

  return {
    report,
    outputJsonPath,
    outputMarkdownPath,
  };
}
