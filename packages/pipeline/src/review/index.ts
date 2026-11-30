import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  CorpusManifestSchema,
  FigureRecordSchema,
  PageRecordSchema,
  ReviewQueueItemSchema,
  SCHEMA_VERSION,
  TableRecordSchema,
  padPageNumber,
  parseMarkdownUnit,
  type CorpusManifest,
  type CorpusSourceAccounting,
  type FigureRecord,
  type PageRecord,
  type ReviewQueueItem,
  type TableRecord,
} from "@probe/core";
import { writeFileAtomic, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  getCorpusPaths,
  loadSourceRegistry,
  resolveDualStatuses,
} from "../shared.js";

async function walkFiles(dir: string): Promise<string[]> {
  if (!fs.existsSync(dir)) return [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walkFiles(full);
      if (entry.isFile()) return [full];
      return [];
    }),
  );
  return nested.flat().sort();
}

async function computeDirBytes(dir: string): Promise<number> {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) total += await computeDirBytes(full);
    else if (e.isFile()) total += (await fsp.stat(full)).size;
  }
  return total;
}

async function measureSourceArtifacts(
  repoRoot: string,
  sourceId: string,
  originalRelPath: string,
): Promise<Record<string, number>> {
  const corpusPaths = getCorpusPaths(repoRoot, sourceId);
  const origAbs = path.join(repoRoot, originalRelPath);
  const originals = fs.existsSync(origAbs) ? (await fsp.stat(origAbs)).size : 0;
  const segments = await computeDirBytes(corpusPaths.segmentsDir);
  const figures = await computeDirBytes(corpusPaths.figureAssetsDir);
  const rawOcr = await computeDirBytes(corpusPaths.rawDir);
  const markdown = await computeDirBytes(corpusPaths.sectionsDir);
  const pageWeb = await computeDirBytes(corpusPaths.pagesWebDir);

  let pageMasters = 0;
  let metadata = 0;

  if (fs.existsSync(corpusPaths.pagesDir)) {
    for (const entry of await fsp.readdir(corpusPaths.pagesDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const sz = (await fsp.stat(path.join(corpusPaths.pagesDir, entry.name))).size;
      if (entry.name.endsWith(".master.png")) pageMasters += sz;
      else if (entry.name.endsWith(".json")) metadata += sz;
    }
  }
  if (fs.existsSync(corpusPaths.structureJson)) {
    metadata += (await fsp.stat(corpusPaths.structureJson)).size;
  }
  if (fs.existsSync(corpusPaths.figuresDir)) {
    for (const entry of await fsp.readdir(corpusPaths.figuresDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".json")) {
        metadata += (await fsp.stat(path.join(corpusPaths.figuresDir, entry.name))).size;
      }
    }
  }
  if (fs.existsSync(corpusPaths.tablesDir)) {
    for (const entry of await fsp.readdir(corpusPaths.tablesDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".json")) {
        metadata += (await fsp.stat(path.join(corpusPaths.tablesDir, entry.name))).size;
      }
    }
  }

  let checkpoints = await computeDirBytes(
    path.join(repoRoot, "workspace", "checkpoints", sourceId),
  );
  const cpDir = path.join(repoRoot, "workspace", "checkpoints");
  if (fs.existsSync(cpDir)) {
    for (const entry of await fsp.readdir(cpDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith(`${sourceId}.`)) {
        checkpoints += (await fsp.stat(path.join(cpDir, entry.name))).size;
      }
    }
  }

  return {
    originals,
    segments,
    pageMasters,
    pageWeb,
    figures,
    rawOcr,
    markdown,
    metadata,
    checkpoints,
    caches: 0,
    exports: 0,
  };
}

async function loadSourceRecords(repoRoot: string, sourceId: string): Promise<{
  pages: PageRecord[];
  figures: FigureRecord[];
  tables: TableRecord[];
  sectionFiles: Array<{ relPath: string; id: string }>;
}> {
  const paths = getCorpusPaths(repoRoot, sourceId);
  const pages: PageRecord[] = [];
  if (fs.existsSync(paths.pagesDir)) {
    for (const entry of (await fsp.readdir(paths.pagesDir)).sort()) {
      if (!/^p\d{4,}\.json$/.test(entry)) continue;
      pages.push(
        PageRecordSchema.parse(
          JSON.parse(await fsp.readFile(path.join(paths.pagesDir, entry), "utf8")),
        ),
      );
    }
  }

  const figures: FigureRecord[] = [];
  if (fs.existsSync(paths.figuresDir)) {
    for (const entry of (await fsp.readdir(paths.figuresDir)).sort()) {
      if (!entry.endsWith(".json")) continue;
      figures.push(
        FigureRecordSchema.parse(
          JSON.parse(await fsp.readFile(path.join(paths.figuresDir, entry), "utf8")),
        ),
      );
    }
  }

  const tables: TableRecord[] = [];
  if (fs.existsSync(paths.tablesDir)) {
    for (const entry of (await fsp.readdir(paths.tablesDir)).sort()) {
      if (!entry.endsWith(".json")) continue;
      tables.push(
        TableRecordSchema.parse(
          JSON.parse(await fsp.readFile(path.join(paths.tablesDir, entry), "utf8")),
        ),
      );
    }
  }

  const sectionFiles: Array<{ relPath: string; id: string }> = [];
  if (fs.existsSync(paths.sectionsDir)) {
    for (const abs of (await walkFiles(paths.sectionsDir)).filter((f) => f.endsWith(".md"))) {
      const parsed = parseMarkdownUnit(await fsp.readFile(abs, "utf8"));
      sectionFiles.push({
        relPath: path.relative(repoRoot, abs).replace(/\\/g, "/"),
        id: parsed.frontmatter.id,
      });
    }
  }

  return { pages, figures, tables, sectionFiles };
}

function isTorqueOrSpecPage(
  page: PageRecord,
  tables: TableRecord[],
  textSample: string,
): boolean {
  if (tables.length === 0 && page.contentType !== "table") return false;
  const hasSpecCategory = tables.some(
    (t) =>
      t.tableCategory === "torque" ||
      t.tableCategory === "specification" ||
      t.tableCategory === "capacity" ||
      t.tableCategory === "diagnostic",
  );
  if (hasSpecCategory) return true;
  const hay = `${tables.map((t) => t.title).join(" ")} ${textSample}`.toLowerCase();
  return /(torque|par de apriete|ft-?lbs|ft[·\s-]?lbf|nm\b|specs|especificaci[oó]n|clearance|holgura|firing order|orden de encendido)/.test(
    hay,
  );
}

function isDiagnosticProcedurePage(page: PageRecord, textSample: string): boolean {
  const hay = `${page.chapterId ?? ""} ${textSample}`.toLowerCase();
  return /(diagn[oó]st|dtc|self-test|autodiagn|c[oó]digo|eec-?iv|mecs|star tester|pinpoint|diagrama de flujo)/.test(
    hay,
  );
}

export async function buildReviewQueueItems(
  repoRoot: string = DEFAULT_REPO_ROOT,
): Promise<ReviewQueueItem[]> {
  const registry = await loadSourceRegistry(repoRoot);
  const items: ReviewQueueItem[] = [];
  const seenIssueKeys = new Set<string>();

  const pushItem = (candidate: ReviewQueueItem) => {
    const key = `${candidate.sourceId}:${candidate.physicalPage}:${candidate.issueType}`;
    if (seenIssueKeys.has(key)) return;
    seenIssueKeys.add(key);
    items.push(ReviewQueueItemSchema.parse(candidate));
  };

  for (const src of registry.sources) {
    const { pages, figures, tables, sectionFiles } = await loadSourceRecords(
      repoRoot,
      src.sourceId,
    );
    const paths = getCorpusPaths(repoRoot, src.sourceId);
    const sectionPathById = new Map(sectionFiles.map((s) => [s.id, s.relPath]));
    const figsByPage = new Map<number, FigureRecord[]>();
    for (const fig of figures) {
      const arr = figsByPage.get(fig.physicalPage) ?? [];
      arr.push(fig);
      figsByPage.set(fig.physicalPage, arr);
    }
    const tablesByPage = new Map<number, TableRecord[]>();
    for (const tbl of tables) {
      const arr = tablesByPage.get(tbl.physicalPage) ?? [];
      arr.push(tbl);
      tablesByPage.set(tbl.physicalPage, arr);
    }

    const pagesByNum = new Map(pages.map((p) => [p.physicalPage, p]));
    if (pages.length > 0) {
      for (let p = 1; p <= src.pageCount; p++) {
        if (!pagesByNum.has(p)) {
          pushItem({
            schemaVersion: SCHEMA_VERSION,
            issueId: `rq_${src.sourceId}_p${padPageNumber(p)}_missing`,
            sourceId: src.sourceId,
            physicalPage: p,
            printedPage: "unknown",
            chapterId: "missing",
            issueType: "empty_or_unrecognized_page",
            region: "full_page",
            priority: "critical",
            evidence: {
              figureIds: [],
              tableIds: [],
            },
            extractionMethod: "manual_transcription",
            reviewStatus: "pending_review",
            ocrMeanConfidence: null,
            description: `Falta PageRecord físico para la página ${p} de ${src.sourceId}.`,
          });
        }
      }
    }

    for (const page of pages) {
      const pageFigs = figsByPage.get(page.physicalPage) ?? [];
      const pageTables = tablesByPage.get(page.physicalPage) ?? [];
      const chapterId = page.chapterId ?? page.segmentId ?? "unassigned";
      const sectionPath = page.sectionId ? sectionPathById.get(page.sectionId) : undefined;

      let textSample = "";
      if (page.rawOcrTextPath) {
        const ocrAbs = path.join(repoRoot, page.rawOcrTextPath);
        if (fs.existsSync(ocrAbs)) {
          textSample = (await fsp.readFile(ocrAbs, "utf8")).slice(0, 1200);
        }
      } else if (page.rawDigitalTextPath) {
        const digAbs = path.join(repoRoot, page.rawDigitalTextPath);
        if (fs.existsSync(digAbs)) {
          textSample = (await fsp.readFile(digAbs, "utf8")).slice(0, 1200);
        }
      }

      const evidence = {
        pageMasterPath: page.pageImageMasterPath,
        pageWebPath: page.pageImageWebPath,
        figureIds: pageFigs.map((f) => f.figureId),
        tableIds: pageTables.map((t) => t.tableId),
        rawOcrTextPath:
          page.rawOcrTextPath && fs.existsSync(path.join(repoRoot, page.rawOcrTextPath))
            ? page.rawOcrTextPath
            : undefined,
        markdownSectionPath: sectionPath,
      };

      const pageDual = resolveDualStatuses({
        extractionMethod: page.extractionMethod,
        reviewStatus: page.reviewStatus,
        contentType: page.contentType,
        explicitExtractionStatus: page.extractionStatus,
        explicitVerificationStatus: page.verificationStatus,
      });

      const isResolvedReview =
        pageDual.verificationStatus === "human_verified" ||
        pageDual.verificationStatus === "multi_agent_cross_checked" ||
        (Boolean(page.overrideApplied) &&
          pageDual.verificationStatus === "unresolved_illegible");

      const isAlreadyAgentReviewed =
        isResolvedReview || pageDual.verificationStatus === "agent_reviewed";

      const isBlankNormal =
        page.contentType === "blank_or_divider" &&
        !page.anomalies.includes("zero_text_unexpected");

      if (isBlankNormal && (isResolvedReview || page.reviewStatus === "human_verified" || page.reviewStatus === "reviewed")) continue;

      if (page.anomalies.includes("scan_band_corruption") && !isResolvedReview) {
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_band`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType: "scan_band_corruption",
          region: "full_page",
          priority: "critical",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `Banda gris o estriado horizontal corrupto detectado en la imagen original (${page.anomalies.join(", ")}).`,
        });
      }

      if (
        (page.anomalies.some((a) => /cropped|low_ink/i.test(a)) ||
          page.reviewStatus === "illegible_or_damaged") &&
        !isResolvedReview
      ) {
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_crop`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType:
            page.reviewStatus === "illegible_or_damaged"
              ? "handwritten_or_damaged"
              : "cropped_or_partial_page",
          region: "full_page",
          priority: "critical",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `Página potencialmente recortada, dañada o con tinta insuficiente (${page.anomalies.join(", ") || page.reviewStatus}).`,
        });
      }

      if (page.anomalies.some((a) => /rotat|skew/i.test(a)) && !isResolvedReview) {
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_rot`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType: "rotated_page",
          region: "full_page",
          priority: "high",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `Rotación detectada o advertida en la página (${page.anomalies.join(", ")}).`,
        });
      }

      if (
        page.contentType === "schematic" ||
        pageFigs.some(
          (f) =>
            f.figureKind === "electrical_schematic" ||
            f.figureKind === "pinout_connector",
        )
      ) {
        const lowConf = page.ocrMeanConfidence === null || page.ocrMeanConfidence < 75;
        if (!isResolvedReview && (!isAlreadyAgentReviewed || lowConf)) {
          pushItem({
            schemaVersion: SCHEMA_VERSION,
            issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_schem`,
            sourceId: src.sourceId,
            physicalPage: page.physicalPage,
            printedPage: page.printedPage,
            chapterId,
            sectionId: page.sectionId,
            issueType: "electrical_schematic_low_ocr",
            region: "schematic_or_pinout",
            priority: lowConf ? "critical" : "medium",
            evidence,
            extractionMethod: page.extractionMethod,
            reviewStatus: page.reviewStatus,
            extractionStatus: pageDual.extractionStatus,
            verificationStatus: pageDual.verificationStatus,
            ocrMeanConfidence: page.ocrMeanConfidence,
            description: `Esquema eléctrico o diagrama de pines requiere cotejo visual (${page.ocrMeanConfidence ?? "N/A"}% confianza OCR).`,
          });
        }
      }

      const unverifiedTables = pageTables.filter(
        (t) =>
          t.reviewStatus !== "human_verified" &&
          t.verificationStatus !== "human_verified" &&
          t.verificationStatus !== "multi_agent_cross_checked",
      );
      if (isTorqueOrSpecPage(page, pageTables, textSample) && (!isResolvedReview || unverifiedTables.length > 0)) {
        const hasWarnings = unverifiedTables.some(
          (t) => t.warnings.length > 0 || t.reconstructionQuality === "visual_only",
        );
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_torque`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType: "torque_or_spec_verification",
          region: pageTables.map((t) => t.tableId).join(",") || "spec_table",
          priority: hasWarnings || (page.ocrMeanConfidence ?? 0) < 75 ? "critical" : "high",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `Tabla de pares de apriete o especificaciones críticas (${unverifiedTables.length} tabla(s) sin verificación cruzada completa).`,
        });
      } else if (
        unverifiedTables.some(
          (t) =>
            t.reconstructionQuality === "visual_only" ||
            t.reconstructionQuality === "structured_low",
        )
      ) {
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_tblrec`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType: "table_reconstruction_needed",
          region: unverifiedTables.map((t) => t.tableId).join(","),
          priority: "high",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `Tabla detectada con baja calidad estructural o marcada visual_only; reconstrucción recomendada.`,
        });
      } else if (
        unverifiedTables.some(
          (t) =>
            t.warnings.length > 0 ||
            t.reviewStatus === "partially_recovered",
        )
      ) {
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_tbl`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType: "multi_block_table_alignment",
          region: unverifiedTables.map((t) => t.tableId).join(","),
          priority: "high",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `Alineación o celdas de tabla con baja confianza o múltiples bloques paralelos.`,
        });
      }

      if (
        !isResolvedReview &&
        isDiagnosticProcedurePage(page, textSample) &&
        ((page.ocrMeanConfidence ?? 100) < 80 ||
          page.reviewStatus === "partially_recovered" ||
          page.warnings.length > 0)
      ) {
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_diag`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType: "diagnostic_procedure_review",
          region: "diagnostic_steps",
          priority: "high",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `Procedimiento de diagnóstico o autodiagnóstico OBD-I/DTC con revisión pendiente o confianza OCR < 80%.`,
        });
      }

      if (
        !isResolvedReview &&
        ((page.anomalies.includes("multi_column_layout") &&
          ((page.ocrMeanConfidence ?? 100) < 84 ||
            page.anomalies.includes("interleaved_figures"))) ||
          page.warnings.some((w) => /column|layout|mask|multi-?col/i.test(w)))
      ) {
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_col`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType: "multi_column_reading_order",
          region: "page_layout",
          priority: "medium",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `Diseño multicolumna o solapamiento texto/figura; validar orden de lectura en Markdown.`,
        });
      }

      const fallbackNeeded =
        !isResolvedReview &&
        !isBlankNormal &&
        (page.anomalies.includes("zero_text_unexpected") ||
          page.reviewStatus === "pending_review" ||
          page.reviewStatus === "partially_recovered" ||
          (page.ocrMeanConfidence !== null && page.ocrMeanConfidence < 75));

      const isBlankUnknownFolio =
        !isResolvedReview &&
        page.contentType !== "blank_or_divider" &&
        page.printedPage === "unknown" &&
        page.physicalPage > 2;

      if (
        (fallbackNeeded || isBlankUnknownFolio) &&
        !seenIssueKeys.has(`${src.sourceId}:${page.physicalPage}:electrical_schematic_low_ocr`) &&
        !seenIssueKeys.has(`${src.sourceId}:${page.physicalPage}:torque_or_spec_verification`) &&
        !seenIssueKeys.has(`${src.sourceId}:${page.physicalPage}:table_reconstruction_needed`) &&
        !seenIssueKeys.has(`${src.sourceId}:${page.physicalPage}:diagnostic_procedure_review`) &&
        !seenIssueKeys.has(`${src.sourceId}:${page.physicalPage}:cropped_or_partial_page`) &&
        !seenIssueKeys.has(`${src.sourceId}:${page.physicalPage}:scan_band_corruption`) &&
        !seenIssueKeys.has(`${src.sourceId}:${page.physicalPage}:handwritten_or_damaged`)
      ) {
        const isZeroText = page.anomalies.includes("zero_text_unexpected");
        const lowConf = page.ocrMeanConfidence !== null && page.ocrMeanConfidence < 45;
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${src.sourceId}_p${padPageNumber(page.physicalPage)}_other`,
          sourceId: src.sourceId,
          physicalPage: page.physicalPage,
          printedPage: page.printedPage,
          chapterId,
          sectionId: page.sectionId,
          issueType: isZeroText ? "empty_or_unrecognized_page" : "other",
          region: isBlankUnknownFolio && !fallbackNeeded ? "header_footer_folio" : "full_page",
          priority: isZeroText || lowConf ? "high" : "low",
          evidence,
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: pageDual.extractionStatus,
          verificationStatus: pageDual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: isZeroText
            ? `Página sin texto recuperado inesperado (${page.anomalies.join(", ")}).`
            : isBlankUnknownFolio && !fallbackNeeded
              ? `Folio impreso no identificado (printedPage: "unknown"); requiere verificación o patrón de cabecera/pie.`
              : `Revisión pendiente (${page.reviewStatus}, confianza OCR=${page.ocrMeanConfidence ?? "N/A"}).`,
        });
      }

      void paths;
    }
  }

  // Merge audited false negatives from Wave 1 report when page lacks an override
  const fnAuditPath = path.join(repoRoot, "reports", "false-negatives-audit.json");
  if (fs.existsSync(fnAuditPath)) {
    try {
      const fnReport = JSON.parse(await fsp.readFile(fnAuditPath, "utf8")) as {
        newlyDiscoveredIssues?: Array<{
          sourceId: string;
          physicalPage: number;
          issueType?: string;
          priority?: string;
          reason?: string;
          defectOrigin?: string;
        }>;
      };
      for (const discovered of fnReport.newlyDiscoveredIssues ?? []) {
        const paths = getCorpusPaths(repoRoot, discovered.sourceId);
        const pagePath = paths.pageJson(discovered.physicalPage);
        if (!fs.existsSync(pagePath)) continue;
        const page = PageRecordSchema.parse(JSON.parse(await fsp.readFile(pagePath, "utf8")));
        const dual = resolveDualStatuses({
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          contentType: page.contentType,
          explicitExtractionStatus: page.extractionStatus,
          explicitVerificationStatus: page.verificationStatus,
        });
        if (
          dual.verificationStatus === "human_verified" ||
          dual.verificationStatus === "multi_agent_cross_checked"
        ) {
          continue;
        }
        const prio: ReviewQueueItem["priority"] =
          discovered.priority === "critical" ||
          discovered.priority === "high" ||
          discovered.priority === "medium" ||
          discovered.priority === "low"
            ? discovered.priority
            : "medium";
        pushItem({
          schemaVersion: SCHEMA_VERSION,
          issueId: `rq_${discovered.sourceId}_p${padPageNumber(discovered.physicalPage)}_fn`,
          sourceId: discovered.sourceId,
          physicalPage: discovered.physicalPage,
          printedPage: page.printedPage,
          chapterId: page.chapterId ?? page.segmentId ?? "unassigned",
          sectionId: page.sectionId,
          issueType: "false_negative_recovery",
          region: discovered.issueType ?? "page",
          priority: prio,
          evidence: {
            pageMasterPath: page.pageImageMasterPath,
            pageWebPath: page.pageImageWebPath,
            figureIds: page.figureIds,
            tableIds: page.tableIds,
            rawOcrTextPath: page.rawOcrTextPath,
          },
          extractionMethod: page.extractionMethod,
          reviewStatus: page.reviewStatus,
          extractionStatus: dual.extractionStatus,
          verificationStatus: dual.verificationStatus,
          ocrMeanConfidence: page.ocrMeanConfidence,
          description: `[Auditoría falsos negativos / ${discovered.defectOrigin ?? "pipeline"}] ${discovered.reason ?? discovered.issueType ?? "Recuperar contenido omitido"}`,
        });
      }
    } catch {
      // Ignore malformed optional audit files during synthetic tests
    }
  }

  const priorityRank: Record<ReviewQueueItem["priority"], number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  };
  items.sort((a, b) => {
    const pDiff = priorityRank[a.priority] - priorityRank[b.priority];
    if (pDiff !== 0) return pDiff;
    const sDiff = a.sourceId.localeCompare(b.sourceId);
    if (sDiff !== 0) return sDiff;
    return a.physicalPage - b.physicalPage;
  });

  return items;
}

export async function generateReviewQueue(options: {
  repoRoot?: string;
} = {}): Promise<{
  items: ReviewQueueItem[];
  outputJsonlPath: string;
  summaryMarkdownPath: string;
}> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const items = await buildReviewQueueItems(repoRoot);
  const outputJsonlPath = path.join(repoRoot, "reports", "review-queue.jsonl");
  const summaryMarkdownPath = path.join(repoRoot, "reports", "review-queue-summary.md");

  await writeFileAtomic(
    outputJsonlPath,
    items.map((x) => JSON.stringify(x)).join("\n") + (items.length ? "\n" : ""),
  );

  const byPriority: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  const byIssueType: Record<string, number> = {};
  const bySource: Record<string, number> = {};

  for (const item of items) {
    byPriority[item.priority] = (byPriority[item.priority] ?? 0) + 1;
    byIssueType[item.issueType] = (byIssueType[item.issueType] ?? 0) + 1;
    bySource[item.sourceId] = (bySource[item.sourceId] ?? 0) + 1;
  }

  const mdLines = [
    "# Cola Priorizada de Revisión Humana (`review-queue`)",
    "",
    `Generado: \`${new Date().toISOString()}\` | Total de ítems: **${items.length}**`,
    "",
    "## Conteo por prioridad",
    "",
    "| Prioridad | Ítems |",
    "| :--- | ---: |",
    ...Object.entries(byPriority).map(([p, c]) => `| \`${p}\` | ${c} |`),
    "",
    "## Conteo por tipo de incidencia",
    "",
    "| Tipo (`issueType`) | Ítems |",
    "| :--- | ---: |",
    ...Object.entries(byIssueType)
      .sort((a, b) => b[1] - a[1])
      .map(([t, c]) => `| \`${t}\` | ${c} |`),
    "",
    "## Conteo por fuente",
    "",
    "| Fuente (`sourceId`) | Ítems |",
    "| :--- | ---: |",
    ...Object.entries(bySource).map(([s, c]) => `| \`${s}\` | ${c} |`),
    "",
    "## Primeros 40 ítems prioritarios (`critical` / `high`)",
    "",
    "| Prioridad | Fuente | Pág. PDF | Pág. impresa | Tipo | Estado | Descripción |",
    "| :--- | :--- | ---: | :--- | :--- | :--- | :--- |",
    ...items.slice(0, 40).map(
      (i) =>
        `| \`${i.priority}\` | \`${i.sourceId}\` | ${i.physicalPage} | ${i.printedPage} | \`${i.issueType}\` | \`${i.reviewStatus}\` | ${i.description.replace(/\|/g, "\\|")} |`,
    ),
    "",
  ];

  await writeFileAtomic(summaryMarkdownPath, mdLines.join("\n"));

  return {
    items,
    outputJsonlPath,
    summaryMarkdownPath,
  };
}

function formatMiB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export async function generateCorpusManifest(options: {
  repoRoot?: string;
} = {}): Promise<{
  manifest: CorpusManifest;
  outputJsonPath: string;
  outputMarkdownPath: string;
}> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const reviewItems = await buildReviewQueueItems(repoRoot);
  const reviewCountBySource = new Map<string, number>();
  for (const r of reviewItems) {
    reviewCountBySource.set(r.sourceId, (reviewCountBySource.get(r.sourceId) ?? 0) + 1);
  }

  const sources: CorpusSourceAccounting[] = [];
  const totalsByReviewStatus: Record<string, number> = {};
  const totalsByExtractionStatus: Record<string, number> = {};
  const totalsByVerificationStatus: Record<string, number> = {};
  const totalsByContentType: Record<string, number> = {};
  const globalStorage: Record<string, number> = {
    originals: 0,
    segments: 0,
    pageMasters: 0,
    pageWeb: 0,
    figures: 0,
    rawOcr: 0,
    markdown: 0,
    metadata: 0,
    checkpoints: 0,
    caches: 0,
    exports: 0,
  };

  let totalExpectedPages = 0;
  let totalRecordedPages = 0;
  let totalFigures = 0;
  let totalTables = 0;
  let totalSections = 0;

  for (const src of registry.sources) {
    const { pages, figures, tables, sectionFiles } = await loadSourceRecords(
      repoRoot,
      src.sourceId,
    );
    const recordedNums = new Set(pages.map((p) => p.physicalPage));
    const missingPhysicalPages: number[] = [];
    for (let p = 1; p <= src.pageCount; p++) {
      if (!recordedNums.has(p)) missingPhysicalPages.push(p);
    }

    const byContentType: Record<string, number> = {};
    const byReviewStatus: Record<string, number> = {};
    const byExtractionStatus: Record<string, number> = {};
    const byVerificationStatus: Record<string, number> = {};
    let blankOrDividerPages = 0;
    let pagesWithMasterImage = 0;
    let pagesWithWebImage = 0;
    let pagesWithOcrText = 0;

    for (const p of pages) {
      const dual = resolveDualStatuses({
        extractionMethod: p.extractionMethod,
        reviewStatus: p.reviewStatus,
        contentType: p.contentType,
        explicitExtractionStatus: p.extractionStatus,
        explicitVerificationStatus: p.verificationStatus,
      });
      byContentType[p.contentType] = (byContentType[p.contentType] ?? 0) + 1;
      byReviewStatus[p.reviewStatus] = (byReviewStatus[p.reviewStatus] ?? 0) + 1;
      byExtractionStatus[dual.extractionStatus] =
        (byExtractionStatus[dual.extractionStatus] ?? 0) + 1;
      byVerificationStatus[dual.verificationStatus] =
        (byVerificationStatus[dual.verificationStatus] ?? 0) + 1;
      totalsByContentType[p.contentType] = (totalsByContentType[p.contentType] ?? 0) + 1;
      totalsByReviewStatus[p.reviewStatus] = (totalsByReviewStatus[p.reviewStatus] ?? 0) + 1;
      totalsByExtractionStatus[dual.extractionStatus] =
        (totalsByExtractionStatus[dual.extractionStatus] ?? 0) + 1;
      totalsByVerificationStatus[dual.verificationStatus] =
        (totalsByVerificationStatus[dual.verificationStatus] ?? 0) + 1;

      if (p.contentType === "blank_or_divider") blankOrDividerPages++;
      if (p.pageImageMasterPath && fs.existsSync(path.join(repoRoot, p.pageImageMasterPath))) {
        pagesWithMasterImage++;
      }
      if (p.pageImageWebPath && fs.existsSync(path.join(repoRoot, p.pageImageWebPath))) {
        pagesWithWebImage++;
      }
      if (p.rawOcrTextPath && fs.existsSync(path.join(repoRoot, p.rawOcrTextPath))) {
        pagesWithOcrText++;
      }
    }

    const srcStorage = await measureSourceArtifacts(
      repoRoot,
      src.sourceId,
      src.relativePath,
    );
    for (const [k, v] of Object.entries(srcStorage)) {
      globalStorage[k] = (globalStorage[k] ?? 0) + v;
    }

    totalExpectedPages += src.pageCount;
    totalRecordedPages += pages.length;
    totalFigures += figures.length;
    totalTables += tables.length;
    totalSections += sectionFiles.length;

    sources.push({
      sourceId: src.sourceId,
      expectedPageCount: src.pageCount,
      recordedPageCount: pages.length,
      missingPhysicalPages,
      blankOrDividerPages,
      pagesWithMasterImage,
      pagesWithWebImage,
      pagesWithOcrText,
      sectionCount: sectionFiles.length,
      figureCount: figures.length,
      tableCount: tables.length,
      reviewQueueCount: reviewCountBySource.get(src.sourceId) ?? 0,
      byContentType,
      byReviewStatus,
      byExtractionStatus,
      byVerificationStatus,
      storageBytesByArtifact: srcStorage,
    });
  }

  globalStorage.markdown =
    (globalStorage.markdown ?? 0) +
    (await computeDirBytes(path.join(repoRoot, "knowledge"))) +
    (await computeDirBytes(path.join(repoRoot, "projects")));
  globalStorage.caches =
    (await computeDirBytes(path.join(repoRoot, "workspace", "cache"))) +
    (await computeDirBytes(path.join(repoRoot, "workspace", "tmp"))) +
    (await computeDirBytes(path.join(repoRoot, "workspace", "inspection")));
  globalStorage.exports = await computeDirBytes(path.join(repoRoot, "workspace", "exports"));

  const complete = sources.every((s) => s.missingPhysicalPages.length === 0);

  const manifest = CorpusManifestSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    totalExpectedPages,
    totalRecordedPages,
    complete,
    sources,
    totalsByReviewStatus,
    totalsByExtractionStatus,
    totalsByVerificationStatus,
    totalsByContentType,
    totalFigures,
    totalTables,
    totalSections,
    totalReviewQueueItems: reviewItems.length,
    storageBytes: globalStorage,
  });

  const outputJsonPath = path.join(repoRoot, "reports", "corpus-manifest.json");
  const outputMarkdownPath = path.join(repoRoot, "reports", "corpus-manifest.md");
  await writeJsonAtomic(outputJsonPath, manifest);

  const totalBytesAll = Object.values(manifest.storageBytes).reduce((a, b) => a + b, 0);
  const md = [
    "# Manifiesto Maestro del Corpus (`corpus-manifest`)",
    "",
    `- Generado: \`${manifest.generatedAt}\``,
    `- Cobertura física global: **${manifest.totalRecordedPages} / ${manifest.totalExpectedPages}** páginas (${manifest.complete ? "COMPLETO" : "INCOMPLETO"})`,
    `- Totales: **${manifest.totalSections}** secciones, **${manifest.totalFigures}** figuras, **${manifest.totalTables}** tablas, **${manifest.totalReviewQueueItems}** ítems en \`review-queue\``,
    `- Almacenamiento total medido (11 categorías): **${formatMiB(totalBytesAll)}** (${(totalBytesAll / (1024 * 1024 * 1024)).toFixed(2)} GiB)`,
    "",
    "## Contabilidad por fuente",
    "",
    "| Fuente | Esperadas | Registradas | Faltantes | Blancas/Div | Maestros PNG | WebP | OCR TXT | Secciones | Figuras | Tablas | Review Queue |",
    "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...manifest.sources.map(
      (s) =>
        `| \`${s.sourceId}\` | ${s.expectedPageCount} | ${s.recordedPageCount} | ${s.missingPhysicalPages.length} | ${s.blankOrDividerPages} | ${s.pagesWithMasterImage} | ${s.pagesWithWebImage} | ${s.pagesWithOcrText} | ${s.sectionCount} | ${s.figureCount} | ${s.tableCount} | ${s.reviewQueueCount} |`,
    ),
    "",
    "## Estados de revisión (`totalsByReviewStatus`)",
    "",
    "| Estado | Páginas |",
    "| :--- | ---: |",
    ...Object.entries(manifest.totalsByReviewStatus).map(([k, v]) => `| \`${k}\` | ${v} |`),
    "",
    "## Estados de extracción (`totalsByExtractionStatus`)",
    "",
    "| Estado | Páginas |",
    "| :--- | ---: |",
    ...Object.entries(manifest.totalsByExtractionStatus ?? {}).map(([k, v]) => `| \`${k}\` | ${v} |`),
    "",
    "## Estados de verificación (`totalsByVerificationStatus`)",
    "",
    "| Estado | Páginas |",
    "| :--- | ---: |",
    ...Object.entries(manifest.totalsByVerificationStatus ?? {}).map(([k, v]) => `| \`${k}\` | ${v} |`),
    "",
    "## Tipos de contenido (`totalsByContentType`)",
    "",
    "| Tipo | Páginas |",
    "| :--- | ---: |",
    ...Object.entries(manifest.totalsByContentType).map(([k, v]) => `| \`${k}\` | ${v} |`),
    "",
    "## Desglose de almacenamiento por categoría (11 categorías)",
    "",
    "| Categoría | Bytes | Tamaño legible |",
    "| :--- | ---: | ---: |",
    ...Object.entries(manifest.storageBytes).map(
      ([k, v]) => `| \`${k}\` | ${v} | ${formatMiB(v)} |`,
    ),
    "",
  ].join("\n");

  await writeFileAtomic(outputMarkdownPath, md);

  return {
    manifest,
    outputJsonPath,
    outputMarkdownPath,
  };
}
