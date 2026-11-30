import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  DocumentTreeSchema,
  FigureRecordSchema,
  PageRecordSchema,
  SCHEMA_VERSION,
  makeSectionId,
  padPageNumber,
  serializeMarkdownUnit,
  type DocumentTree,
  type FigureRecord,
  type PageRecord,
  type SectionUnitFrontmatter,
} from "@probe/core";
import {
  loadOrCreateCheckpoint,
  markCheckpointItem,
  saveCheckpoint,
  shouldSkipCheckpointItem,
} from "../adapters/checkpoint.js";
import { sha256Buffer, writeFileAtomic, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { detectScanCorruptionBands } from "../adapters/sharp.adapter.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  computeOverridesDigestForPage,
  computeToolFingerprint,
  getCorpusPaths,
  loadInventoryManifest,
  loadPageOverride,
  loadSourceRegistry,
  resolveDualStatuses,
  resolveTargetPagesForSource,
  selectSources,
  type StageErrorItem,
  type StageRunSummary,
  type StageSelectionOptions,
} from "../shared.js";
import { analyzeAndOrderLayoutFromTsv } from "./layout-analyzer.js";

/**
 * Backward-compatible re-export for unit tests while using the full
 * XY-Cut + figure-masking layout analyzer across the pipeline.
 */
export function reconstructReadingOrderFromTsv(
  tsv: string,
  sourceId: string = "haynes",
  physicalPage: number = 1,
) {
  return analyzeAndOrderLayoutFromTsv({
    tsv,
    sourceId,
    physicalPage,
  });
}

function resolveSectionReviewStatus(pages: PageRecord[]): SectionUnitFrontmatter["reviewStatus"] {
  if (pages.every((p) => p.reviewStatus === "human_verified")) return "human_verified";
  if (pages.some((p) => p.reviewStatus === "disputed")) return "disputed";
  if (pages.some((p) => p.reviewStatus === "illegible_or_damaged")) return "illegible_or_damaged";
  if (pages.some((p) => p.reviewStatus === "partially_recovered")) return "partially_recovered";
  if (pages.some((p) => p.reviewStatus === "pending_review")) return "pending_review";
  if (pages.every((p) => p.reviewStatus === "multi_agent_cross_checked")) {
    return "multi_agent_cross_checked";
  }
  if (pages.some((p) => p.reviewStatus === "agent_reviewed")) return "agent_reviewed";
  if (pages.some((p) => p.reviewStatus === "reviewed")) return "reviewed";
  return "pending_review";
}

function resolveSectionDualStatuses(pages: PageRecord[]): {
  extractionStatus: NonNullable<SectionUnitFrontmatter["extractionStatus"]>;
  verificationStatus: NonNullable<SectionUnitFrontmatter["verificationStatus"]>;
} {
  const ext = pages.map((p) => p.extractionStatus).filter(Boolean);
  const ver = pages.map((p) => p.verificationStatus).filter(Boolean);

  let extractionStatus: NonNullable<SectionUnitFrontmatter["extractionStatus"]> = "auto_extracted";
  if (ext.some((e) => e === "illegible_or_damaged")) extractionStatus = "illegible_or_damaged";
  else if (ext.some((e) => e === "partially_recovered")) extractionStatus = "partially_recovered";
  else if (ext.some((e) => e === "layout_reconstructed")) extractionStatus = "layout_reconstructed";
  else if (ext.some((e) => e === "ocr_fallback")) extractionStatus = "ocr_fallback";

  let verificationStatus: NonNullable<SectionUnitFrontmatter["verificationStatus"]> = "unverified";
  if (pages.every((p) => p.verificationStatus === "human_verified")) {
    verificationStatus = "human_verified";
  } else if (ver.some((v) => v === "disputed")) {
    verificationStatus = "disputed";
  } else if (
    pages.every(
      (p) =>
        p.verificationStatus === "multi_agent_cross_checked" ||
        p.verificationStatus === "human_verified",
    )
  ) {
    verificationStatus = "multi_agent_cross_checked";
  } else if (ver.some((v) => v === "agent_reviewed" || v === "multi_agent_cross_checked")) {
    verificationStatus = "agent_reviewed";
  } else if (ver.some((v) => v === "unresolved_illegible")) {
    verificationStatus = "unresolved_illegible";
  }

  return { extractionStatus, verificationStatus };
}

export async function runConversion(
  options: StageSelectionOptions = {},
): Promise<StageRunSummary[]> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const inventory = await loadInventoryManifest(repoRoot);
  const sources = selectSources(registry, options.sourceIds);
  const toolFingerprint = await computeToolFingerprint(repoRoot, "convert");
  const summaries: StageRunSummary[] = [];

  for (const source of sources) {
    const startedAt = performance.now();
    const paths = getCorpusPaths(repoRoot, source.sourceId);
    const invEntry = inventory?.sources.find((s) => s.sourceId === source.sourceId);
    const targetPages = resolveTargetPagesForSource(
      source,
      invEntry,
      options.pages,
      options.fullMode,
    );

    const cp = await loadOrCreateCheckpoint({
      repoRoot,
      sourceId: source.sourceId,
      stage: "convert",
      sourceSha256: source.sha256,
      toolVersionFingerprint: toolFingerprint,
    });

    const tree: DocumentTree | null = fs.existsSync(paths.structureJson)
      ? DocumentTreeSchema.parse(
          JSON.parse(await fsp.readFile(paths.structureJson, "utf8")),
        )
      : null;

    const isFullCorpusTree =
      tree !== null &&
      tree.nodes.reduce(
        (count, n) => count + (n.physicalPages.end - n.physicalPages.start + 1),
        0,
      ) >= source.pageCount;

    const touchedNodes = new Map<
      string,
      { nodeTitle: string; start: number; end: number }
    >();

    for (const page of targetPages) {
      const pageJsonPath = paths.pageJson(page);
      if (!fs.existsSync(pageJsonPath)) {
        throw new Error(`Missing PageRecord ${pageJsonPath}. Run 'extract' and 'ocr' first.`);
      }
      const node =
        tree?.nodes.find(
          (n) => page >= n.physicalPages.start && page <= n.physicalPages.end,
        ) ?? {
          id: "00-piloto-general",
          title: source.title,
          physicalPages: { start: 1, end: source.pageCount },
        };

      if (!touchedNodes.has(node.id)) {
        touchedNodes.set(node.id, {
          nodeTitle: node.title,
          start: node.physicalPages.start,
          end: node.physicalPages.end,
        });
      }
    }

    const allPageFiles = fs.existsSync(paths.pagesDir)
      ? (await fsp.readdir(paths.pagesDir))
          .filter((f) => /^p\d{4,}\.json$/.test(f))
          .sort()
      : [];
    const allExistingPages: PageRecord[] = [];
    for (const file of allPageFiles) {
      allExistingPages.push(
        PageRecordSchema.parse(
          JSON.parse(await fsp.readFile(path.join(paths.pagesDir, file), "utf8")),
        ),
      );
    }

    const coveredPages = new Set<number>();
    if (tree) {
      for (const n of tree.nodes) {
        for (let p = n.physicalPages.start; p <= n.physicalPages.end; p++) {
          coveredPages.add(p);
        }
      }
    }

    const chapterBuckets = new Map<
      string,
      { nodeTitle: string; pages: PageRecord[] }
    >();
    for (const [nodeId, meta] of touchedNodes.entries()) {
      const pagesInNode =
        nodeId === "00-piloto-general"
          ? allExistingPages.filter((p) => !coveredPages.has(p.physicalPage))
          : allExistingPages.filter(
              (p) => p.physicalPage >= meta.start && p.physicalPage <= meta.end,
            );
      if (pagesInNode.length > 0) {
        chapterBuckets.set(nodeId, { nodeTitle: meta.nodeTitle, pages: pagesInNode });
      }
    }

    let processedItems = 0;
    let skippedCachedItems = 0;
    let failedItems = 0;
    const errors: StageErrorItem[] = [];

    for (const [nodeId, bucket] of chapterBuckets.entries()) {
      if (options.signal?.aborted) break;

      bucket.pages.sort((a, b) => a.physicalPage - b.physicalPage);
      const sectionSlug = isFullCorpusTree ? nodeId : `${nodeId}-piloto`;
      const sectionId = makeSectionId(source.sourceId, sectionSlug);
      const sectionPath = path.join(paths.sectionsDir, `${sectionSlug}.md`);
      const sectionRel = path.relative(repoRoot, sectionPath).replace(/\\/g, "/");

      const pageHashParts: string[] = [];
      for (const p of bucket.pages) {
        let ocrHash = "none";
        const ocrPath = p.rawOcrTsvPath ?? p.rawOcrTextPath;
        if (ocrPath) {
          const abs = path.join(repoRoot, ocrPath);
          if (fs.existsSync(abs)) {
            ocrHash = sha256Buffer(await fsp.readFile(abs));
          }
        }
        const overridesDigest = await computeOverridesDigestForPage(
          repoRoot,
          source.sourceId,
          p.physicalPage,
        );
        pageHashParts.push(
          `${p.pageId}:${p.printedPage}:${p.textLength}:${p.ocrMeanConfidence ?? "na"}:${ocrHash}:${p.figureIds.join(",")}:${p.tableIds.join(",")}:${p.reviewStatus}:${p.extractionStatus ?? ""}:${p.verificationStatus ?? ""}:${overridesDigest}`,
        );
      }
      const inputHash = sha256Buffer(
        `${source.sha256}:convert:${sectionSlug}:${toolFingerprint}:${pageHashParts.join("|")}`,
      );

      if (
        shouldSkipCheckpointItem(cp, nodeId, inputHash, repoRoot, Boolean(options.force))
      ) {
        skippedCachedItems++;
        continue;
      }

      if (options.dryRun) {
        processedItems++;
        continue;
      }

      try {
        const allFigIds: string[] = [];
        const allTblIds: string[] = [];
        const allPendingQuestions: string[] = [];
        const confValues: number[] = [];
        const pageBlocks: string[] = [];

        for (const pageRec of bucket.pages) {
          allFigIds.push(...pageRec.figureIds);
          allTblIds.push(...pageRec.tableIds);
          if (pageRec.ocrMeanConfidence !== null) {
            confValues.push(pageRec.ocrMeanConfidence);
          }

          const pageFigures: FigureRecord[] = [];
          for (const figId of pageRec.figureIds) {
            const safeSlug = figId.replace(/:/g, "_");
            const figPath = path.join(paths.figuresDir, `${safeSlug}.json`);
            if (fs.existsSync(figPath)) {
              const figObj: FigureRecord = FigureRecordSchema.parse(
                JSON.parse(await fsp.readFile(figPath, "utf8")),
              );
              if (figObj.sectionId !== sectionId) {
                figObj.sectionId = sectionId;
                await writeFileAtomic(figPath, `${JSON.stringify(figObj, null, 2)}\n`);
              }
              pageFigures.push(figObj);
            }
          }

          const pageOverride = await loadPageOverride(
            repoRoot,
            source.sourceId,
            pageRec.physicalPage,
          );

          if (pageRec.contentType === "blank_or_divider") {
            const blankDual = resolveDualStatuses({
              extractionMethod: pageRec.extractionMethod,
              reviewStatus: pageOverride?.override.reviewStatus ?? pageRec.reviewStatus,
              contentType: pageRec.contentType,
              explicitExtractionStatus: pageOverride?.override.extractionStatus,
              explicitVerificationStatus: pageOverride?.override.validationStatus,
            });
            const updatedPage = PageRecordSchema.parse({
              ...pageRec,
              chapterId: nodeId,
              sectionId,
              extractionStatus: blankDual.extractionStatus,
              verificationStatus: blankDual.verificationStatus,
              ...(pageOverride ? { overrideApplied: pageOverride.relativePath } : {}),
            });
            await writeJsonAtomic(paths.pageJson(pageRec.physicalPage), updatedPage);
            pageBlocks.push(
              [
                `### Página física PDF ${pageRec.physicalPage} (Impresa: \`${pageRec.printedPage}\`)`,
                "",
                `_[Reverso en blanco / separador de escaneo dúplex contabilizado (\`${pageRec.pageId}\`); OCR omitido para evitar ruido. Evidencia visual preservada.]_`,
                pageRec.pageImageWebPath
                  ? `- **Página visual web**: [\`${pageRec.pageImageWebPath}\`](/media/${pageRec.pageImageWebPath}) · **Máster sin pérdida**: [\`${pageRec.pageImageMasterPath}\`](/media/${pageRec.pageImageMasterPath})`
                  : "",
              ]
                .filter(Boolean)
                .join("\n"),
            );
            continue;
          }

          let bodyContent = "_[Sin texto OCR disponible; consultar evidencia visual de página]_";
          let printedPage = pageRec.printedPage;
          let printedConf = pageRec.printedPageConfidence;
          let updatedAnomalies = new Set(pageRec.anomalies);

          if (pageRec.pageImageMasterPath) {
            const masterAbs = path.join(repoRoot, pageRec.pageImageMasterPath);
            if (fs.existsSync(masterAbs)) {
              const bandCheck = await detectScanCorruptionBands(masterAbs);
              if (bandCheck.corrupted) {
                updatedAnomalies.add("scan_band_corruption");
              } else if (!pageOverride?.override.anomalies?.includes("scan_band_corruption")) {
                updatedAnomalies.delete("scan_band_corruption");
              }
            }
          }
          for (const extraAnom of pageOverride?.override.anomalies ?? []) {
            updatedAnomalies.add(extraAnom);
          }

          if (pageOverride?.override.markdown) {
            bodyContent = pageOverride.override.markdown.trim();
          } else if (pageRec.rawOcrTsvPath) {
            const tsvAbs = path.join(repoRoot, pageRec.rawOcrTsvPath);
            if (fs.existsSync(tsvAbs)) {
              const layout = analyzeAndOrderLayoutFromTsv({
                tsv: await fsp.readFile(tsvAbs, "utf8"),
                sourceId: source.sourceId,
                physicalPage: pageRec.physicalPage,
                pageWidthPx: pageRec.pageWidthPx,
                pageHeightPx: pageRec.pageHeightPx,
                ocrScale: pageRec.ocrCoordinateScale,
                figures: pageFigures,
              });
              bodyContent = layout.markdown;
              if (layout.isMultiColumn) {
                updatedAnomalies.add("multi_column_layout");
              }
              if (layout.maskedFigureWords > 0) {
                updatedAnomalies.add("interleaved_figures");
              }
              if (
                printedPage === "unknown" ||
                (source.sourceId === "ford-workshop-es" &&
                  pageRec.physicalPage >= 1472 &&
                  printedConf !== "verified")
              ) {
                if (layout.printedPageGuess.printedPage !== "unknown") {
                  printedPage = layout.printedPageGuess.printedPage;
                  printedConf = layout.printedPageGuess.confidence;
                }
              } else if (
                source.sourceId === "haynes" &&
                printedConf !== "verified" &&
                !/^(cover|0|1|2[ABC]|3|4|5|6|7[AB]|8|9|10|11|12|IND)-\d+$/i.test(printedPage) &&
                printedPage !== "cover"
              ) {
                printedPage = layout.printedPageGuess.printedPage;
                printedConf = layout.printedPageGuess.confidence;
              }
              if (layout.lowConfidenceNumericTokens.length > 0) {
                allPendingQuestions.push(
                  `Pág. PDF ${pageRec.physicalPage} (${printedPage}): verificar cifras con baja confianza OCR -> ${layout.lowConfidenceNumericTokens.slice(0, 6).join(", ")}`,
                );
              }
            }
          } else if (pageRec.rawOcrTextPath) {
            const txtAbs = path.join(repoRoot, pageRec.rawOcrTextPath);
            if (fs.existsSync(txtAbs)) {
              bodyContent = (await fsp.readFile(txtAbs, "utf8")).trim();
            }
          }

          if (pageOverride?.override.printedPage) {
            printedPage = pageOverride.override.printedPage;
            printedConf = pageOverride.override.printedPageConfidence ?? "verified";
          }
          if (pageOverride?.override.pendingUncertainties?.length) {
            for (const q of pageOverride.override.pendingUncertainties) {
              allPendingQuestions.push(`Pág. PDF ${pageRec.physicalPage} (${printedPage}): ${q}`);
            }
          }

          const effectiveReviewStatus =
            pageOverride?.override.reviewStatus ??
            (updatedAnomalies.has("scan_band_corruption")
              ? "illegible_or_damaged"
              : pageRec.reviewStatus);
          const pageDual = resolveDualStatuses({
            extractionMethod: pageRec.extractionMethod,
            reviewStatus: effectiveReviewStatus,
            contentType: pageRec.contentType,
            hasOverrideMarkdownOrLayout: Boolean(
              pageOverride?.override.markdown || pageFigures.length > 0,
            ),
            explicitExtractionStatus: pageOverride?.override.extractionStatus,
            explicitVerificationStatus: pageOverride?.override.validationStatus,
          });
          const updatedPage = PageRecordSchema.parse({
            ...pageRec,
            chapterId: nodeId,
            sectionId,
            printedPage,
            printedPageConfidence: printedConf,
            reviewStatus: effectiveReviewStatus,
            extractionStatus: pageDual.extractionStatus,
            verificationStatus: pageDual.verificationStatus,
            visualFallbackPreserved:
              pageRec.visualFallbackPreserved || updatedAnomalies.has("scan_band_corruption"),
            ...(pageOverride ? { overrideApplied: pageOverride.relativePath } : {}),
            anomalies: [...updatedAnomalies],
          });
          await writeJsonAtomic(paths.pageJson(pageRec.physicalPage), updatedPage);

          const pilotMeta = invEntry?.pilotSamplePages.find(
            (p) => p.page === pageRec.physicalPage,
          );

          pageBlocks.push(
            [
              `### Página física PDF ${pageRec.physicalPage} — Pág. impresa: \`${printedPage}\``,
              "",
              `- **Tipo de página**: \`${pageRec.contentType}\` | **Extracción**: \`${pageDual.extractionStatus}\` | **Verificación**: \`${pageDual.verificationStatus}\` | **Confianza media OCR**: ${
                pageRec.ocrMeanConfidence === null
                  ? "N/A"
                  : `${pageRec.ocrMeanConfidence}%`
              }`,
              pageRec.pageImageWebPath
                ? `- **Evidencia de página completa**: [Imagen web](/media/${pageRec.pageImageWebPath}) · [Máster sin pérdida](/media/${pageRec.pageImageMasterPath})`
                : "",
              pilotMeta ? `- **Nota de muestra piloto**: ${pilotMeta.rationale}` : "",
              pageRec.figureIds.length > 0
                ? `- **Figuras extraídas**: ${pageRec.figureIds.map((id) => `\`${id}\``).join(", ")}`
                : "",
              pageRec.tableIds.length > 0
                ? `- **Tablas vinculadas**: ${pageRec.tableIds.map((id) => `\`${id}\``).join(", ")}`
                : "",
              pageOverride?.override.verifiedNotes?.length
                ? `- **Corrección verificada (${pageOverride.relativePath})**: ${pageOverride.override.verifiedNotes.join(" ")}`
                : "",
              pageRec.warnings.length > 0
                ? `- **Advertencias**: ${pageRec.warnings.join(" | ")}`
                : "",
              "",
              bodyContent,
            ]
              .filter((line) => line !== "")
              .join("\n"),
          );
        }

        const refreshedPages = bucket.pages.map((p) =>
          PageRecordSchema.parse(
            JSON.parse(fs.readFileSync(paths.pageJson(p.physicalPage), "utf8")),
          ),
        );

        const minPhys = refreshedPages[0]!.physicalPage;
        const maxPhys = refreshedPages[refreshedPages.length - 1]!.physicalPage;
        const firstPrinted = refreshedPages[0]!.printedPage;
        const lastPrinted = refreshedPages[refreshedPages.length - 1]!.printedPage;
        const avgOcrConf =
          confValues.length > 0
            ? Math.round(
                (confValues.reduce((a, b) => a + b, 0) / confValues.length) * 100,
              ) / 100
            : null;
        const sectionReviewStatus = resolveSectionReviewStatus(refreshedPages);
        const sectionDual = resolveSectionDualStatuses(refreshedPages);

        const frontmatter: SectionUnitFrontmatter = {
          schemaVersion: SCHEMA_VERSION,
          id: sectionId,
          kind: "corpus_section",
          title: isFullCorpusTree ? bucket.nodeTitle : `${bucket.nodeTitle} (Muestra piloto)`,
          originalTitle: bucket.nodeTitle,
          sourceId: source.sourceId,
          hierarchy: [bucket.nodeTitle],
          language: source.languages[0] ?? "es",
          physicalPages: { start: minPhys, end: maxPhys },
          printedPages:
            firstPrinted === "unknown" && lastPrinted === "unknown"
              ? "unknown"
              : {
                  start: firstPrinted,
                  end: lastPrinted,
                  confidence:
                    refreshedPages[0]!.printedPageConfidence === "verified" &&
                    refreshedPages[refreshedPages.length - 1]!.printedPageConfidence === "verified"
                      ? "verified"
                      : "inferred",
                },
          applicability: source.applicability,
          extractionMethod: "ocr_tesseract",
          reviewStatus: sectionReviewStatus,
          extractionStatus: sectionDual.extractionStatus,
          verificationStatus: sectionDual.verificationStatus,
          publicationStatus: source.publicationStatus,
          figureIds: [...new Set(allFigIds)],
          tableIds: [...new Set(allTblIds)],
          provenance: [
            {
              sourceId: source.sourceId,
              sourceUrn: source.sourceUrn,
              edition: source.edition,
              physicalPages: { start: minPhys, end: maxPhys },
              printedPages:
                firstPrinted === "unknown" && lastPrinted === "unknown"
                  ? "unknown"
                  : {
                      start: firstPrinted,
                      end: lastPrinted,
                      confidence: "inferred",
                    },
              pageIds: refreshedPages.map((p) => p.pageId),
            },
          ],
          discrepancies: [],
          pendingQuestions: allPendingQuestions,
          tags: [isFullCorpusTree ? "full_corpus" : "pilot", source.sourceId],
          ocrMeanConfidence: avgOcrConf,
        };

        const body = [
          `> **Nota de fidelidad del corpus**: Esta unidad conserva la extracción fiel de \`${source.sourceId}\` en su idioma original (\`${source.languages[0] ?? "es"}\`). Ningún valor numérico técnico ha sido inventado; las cifras o esquemas dudosos permanecen en estado \`${sectionReviewStatus}\` con acceso directo a las páginas originales preservadas.`,
          "",
          pageBlocks.join("\n\n---\n\n"),
        ].join("\n");

        const serialized = serializeMarkdownUnit(frontmatter, body);
        await writeFileAtomic(sectionPath, serialized);

        markCheckpointItem(cp, nodeId, "completed", inputHash, [sectionRel]);
        processedItems++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push({ item: nodeId, message: msg });
        markCheckpointItem(cp, nodeId, "failed", inputHash, [sectionRel], msg);
        failedItems++;
      }
    }

    if (!options.dryRun) {
      await saveCheckpoint(repoRoot, cp);
    }

    summaries.push({
      stage: "convert",
      sourceId: source.sourceId,
      totalItems: chapterBuckets.size,
      processedItems,
      skippedCachedItems,
      failedItems,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      ...(errors.length > 0 ? { errors } : {}),
    });
  }

  return summaries;
}
