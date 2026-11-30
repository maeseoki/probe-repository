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
import { sha256Buffer, writeFileAtomic } from "../adapters/fs-atomic.js";
import {
  parseTesseractTsv,
  type TesseractToken,
} from "../adapters/tesseract.adapter.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  computeToolFingerprint,
  getCorpusPaths,
  loadInventoryManifest,
  loadSourceRegistry,
  resolveTargetPagesForSource,
  selectSources,
  type StageRunSummary,
  type StageSelectionOptions,
} from "../shared.js";

interface TextLine {
  blockNum: number;
  parNum: number;
  lineNum: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  text: string;
  meanConf: number;
  lowConfNumbers: string[];
}

/**
 * Reconstruct reading order from Tesseract TSV tokens.
 * Splits multi-column regions vertically when clear X-column bands exist
 * instead of interleaving columns across the page horizontally.
 */
export function reconstructReadingOrderFromTsv(tsv: string): {
  markdown: string;
  lowConfidenceNumericTokens: string[];
} {
  const { tokens } = parseTesseractTsv(tsv);
  const lineMap = new Map<string, TesseractToken[]>();
  const lowConfidenceNumericTokens: string[] = [];

  for (const t of tokens) {
    if (t.level !== 5 || !t.text) continue;
    const key = `${t.blockNum}:${t.parNum}:${t.lineNum}`;
    const list = lineMap.get(key);
    if (list) list.push(t);
    else lineMap.set(key, [t]);

    if (t.conf >= 0 && t.conf < 75 && /\d/.test(t.text)) {
      lowConfidenceNumericTokens.push(`${t.text} (${Math.round(t.conf)}%)`);
    }
  }

  const lines: TextLine[] = [];
  for (const [, wordList] of lineMap.entries()) {
    wordList.sort((a, b) => a.left - b.left);
    const first = wordList[0]!;
    const left = Math.min(...wordList.map((w) => w.left));
    const top = Math.min(...wordList.map((w) => w.top));
    const right = Math.max(...wordList.map((w) => w.left + w.width));
    const bottom = Math.max(...wordList.map((w) => w.top + w.height));
    const confs = wordList.map((w) => w.conf).filter((c) => c >= 0);
    const meanConf =
      confs.length > 0 ? confs.reduce((a, b) => a + b, 0) / confs.length : 100;
    const text = wordList
      .map((w) => w.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    if (!text) continue;
    lines.push({
      blockNum: first.blockNum,
      parNum: first.parNum,
      lineNum: first.lineNum,
      left,
      top,
      right,
      bottom,
      text,
      meanConf,
      lowConfNumbers: wordList
        .filter((w) => w.conf >= 0 && w.conf < 75 && /\d/.test(w.text))
        .map((w) => w.text),
    });
  }

  if (lines.length === 0) {
    return {
      markdown: "_[Página sin texto OCR extraíble; consultar imagen original]_",
      lowConfidenceNumericTokens: [],
    };
  }

  const minX = Math.min(...lines.map((l) => l.left));
  const maxX = Math.max(...lines.map((l) => l.right));
  const spanX = Math.max(1, maxX - minX);

  // Classify lines into full-width headers/banners vs narrow column lines
  const fullWidthLines: TextLine[] = [];
  const columnLines: TextLine[] = [];
  for (const line of lines) {
    const lineW = line.right - line.left;
    if (lineW > spanX * 0.62) {
      fullWidthLines.push(line);
    } else {
      columnLines.push(line);
    }
  }

  // Group narrow lines into 1-3 columns based on left X start
  const colBuckets: TextLine[][] = [];
  const colTolerance = spanX * 0.22;
  const sortedByLeft = [...columnLines].sort((a, b) => a.left - b.left);
  for (const line of sortedByLeft) {
    const existing = colBuckets.find(
      (b) => Math.abs((b[0]?.left ?? 0) - line.left) <= colTolerance,
    );
    if (existing) existing.push(line);
    else colBuckets.push([line]);
  }
  colBuckets.sort((a, b) => (a[0]?.left ?? 0) - (b[0]?.left ?? 0));

  const ordered: TextLine[] = [
    ...fullWidthLines.filter((l) => l.top < (columnLines[0]?.top ?? Infinity)).sort((a, b) => a.top - b.top),
  ];

  // If columns exist cleanly (<= 3 narrow columns), emit column by column; else top-to-bottom
  if (colBuckets.length >= 2 && colBuckets.length <= 3) {
    for (const bucket of colBuckets) {
      bucket.sort((a, b) => a.top - b.top || a.left - b.left);
      ordered.push(...bucket);
    }
    const remainingFull = fullWidthLines
      .filter((l) => l.top >= (columnLines[0]?.top ?? Infinity))
      .sort((a, b) => a.top - b.top);
    ordered.push(...remainingFull);
  } else {
    lines.sort((a, b) => a.top - b.top || a.left - b.left);
    ordered.length = 0;
    ordered.push(...lines);
  }

  // Format lines into paragraphs, headings, and numbered/bulleted items
  const mdLines: string[] = [];
  let prevBottom = -1;
  for (const line of ordered) {
    const text = line.text;
    const isNumberedStep = /^\d{1,3}[.)]\s+/.test(text);
    const isBullet = /^[•\-*]\s+/.test(text);
    const isUpperHeading =
      text.length >= 4 &&
      text.length <= 72 &&
      text === text.toUpperCase() &&
      /[A-ZÁÉÍÓÚÑ]{3,}/.test(text);

    if (prevBottom >= 0 && line.top - prevBottom > 24) {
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
  };
}

export async function runConversion(
  options: StageSelectionOptions = {},
): Promise<StageRunSummary[]> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const inventory = await loadInventoryManifest(repoRoot);
  const sources = selectSources(registry, options.sourceIds);
  const toolFingerprint = await computeToolFingerprint(repoRoot);
  const summaries: StageRunSummary[] = [];

  for (const source of sources) {
    const startedAt = performance.now();
    const paths = getCorpusPaths(repoRoot, source.sourceId);
    const invEntry = inventory?.sources.find((s) => s.sourceId === source.sourceId);
    const targetPages = resolveTargetPagesForSource(source, invEntry, options.pages);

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

    // Group target pages by their DocumentTree chapter node (or one default node)
    // and merge cumulatively with any existing PageRecords inside each touched node
    // so partial `--pages` runs never drop sibling pages already processed.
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

    const chapterBuckets = new Map<
      string,
      { nodeTitle: string; pages: PageRecord[] }
    >();
    for (const [nodeId, meta] of touchedNodes.entries()) {
      const pagesInNode = allExistingPages.filter(
        (p) => p.physicalPage >= meta.start && p.physicalPage <= meta.end,
      );
      if (pagesInNode.length > 0) {
        chapterBuckets.set(nodeId, { nodeTitle: meta.nodeTitle, pages: pagesInNode });
      }
    }

    let processedItems = 0;
    let skippedCachedItems = 0;
    let failedItems = 0;

    for (const [nodeId, bucket] of chapterBuckets.entries()) {
      bucket.pages.sort((a, b) => a.physicalPage - b.physicalPage);
      const sectionSlug = `${nodeId}-piloto`;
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
        pageHashParts.push(
          `${p.pageId}:${p.printedPage}:${p.textLength}:${p.ocrMeanConfidence ?? "na"}:${ocrHash}:${p.figureIds.join(",")}:${p.tableIds.join(",")}`,
        );
      }
      const inputHash = sha256Buffer(`${source.sha256}:convert:${nodeId}:${pageHashParts.join("|")}`);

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

          // Update sectionId on linked FigureRecords if present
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
            }
          }

          if (pageRec.contentType === "blank_or_divider") {
            pageBlocks.push(
              [
                `### Página física PDF ${pageRec.physicalPage} (Impresa: \`${pageRec.printedPage}\`)`,
                "",
                `_[Reverso en blanco / separador de escaneo dúplex detectado automáticamente (` +
                  `\`${pageRec.pageId}\`); OCR omitido para evitar ruido.]_`,
              ].join("\n"),
            );
            continue;
          }

          let bodyContent = "_[Sin texto OCR disponible]_";
          if (pageRec.rawOcrTsvPath) {
            const tsvAbs = path.join(repoRoot, pageRec.rawOcrTsvPath);
            if (fs.existsSync(tsvAbs)) {
              const reconstructed = reconstructReadingOrderFromTsv(
                await fsp.readFile(tsvAbs, "utf8"),
              );
              bodyContent = reconstructed.markdown;
              if (reconstructed.lowConfidenceNumericTokens.length > 0) {
                allPendingQuestions.push(
                  `Pág. PDF ${pageRec.physicalPage} (${pageRec.printedPage}): verificar cifras con baja confianza OCR -> ${reconstructed.lowConfidenceNumericTokens.slice(0, 6).join(", ")}`,
                );
              }
            }
          } else if (pageRec.rawOcrTextPath) {
            const txtAbs = path.join(repoRoot, pageRec.rawOcrTextPath);
            if (fs.existsSync(txtAbs)) {
              bodyContent = (await fsp.readFile(txtAbs, "utf8")).trim();
            }
          }

          const pilotMeta = invEntry?.pilotSamplePages.find(
            (p) => p.page === pageRec.physicalPage,
          );

          pageBlocks.push(
            [
              `### Página física PDF ${pageRec.physicalPage} — Pág. impresa: \`${pageRec.printedPage}\``,
              "",
              `- **Tipo de página**: \`${pageRec.contentType}\` | **Confianza media OCR**: ${
                pageRec.ocrMeanConfidence === null
                  ? "N/A"
                  : `${pageRec.ocrMeanConfidence}%`
              }`,
              pilotMeta ? `- **Motivo en muestra piloto**: ${pilotMeta.rationale}` : "",
              pageRec.figureIds.length > 0
                ? `- **Figuras extraídas**: ${pageRec.figureIds.map((id) => `\`${id}\``).join(", ")}`
                : "",
              pageRec.tableIds.length > 0
                ? `- **Tablas vinculadas**: ${pageRec.tableIds.map((id) => `\`${id}\``).join(", ")}`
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

        const minPhys = bucket.pages[0]!.physicalPage;
        const maxPhys = bucket.pages[bucket.pages.length - 1]!.physicalPage;
        const firstPrinted = bucket.pages[0]!.printedPage;
        const lastPrinted = bucket.pages[bucket.pages.length - 1]!.printedPage;
        const avgOcrConf =
          confValues.length > 0
            ? Math.round(
                (confValues.reduce((a, b) => a + b, 0) / confValues.length) * 100,
              ) / 100
            : null;

        const frontmatter: SectionUnitFrontmatter = {
          schemaVersion: SCHEMA_VERSION,
          id: sectionId,
          kind: "corpus_section",
          title: `${bucket.nodeTitle} (Muestra piloto)`,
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
                  confidence: "verified",
                },
          applicability: source.applicability,
          extractionMethod: "ocr_tesseract",
          reviewStatus: "pending_review",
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
                      confidence: "verified",
                    },
              pageIds: bucket.pages.map((p) => p.pageId),
            },
          ],
          discrepancies: [],
          pendingQuestions: allPendingQuestions,
          tags: ["pilot", source.sourceId],
          ocrMeanConfidence: avgOcrConf,
        };

        const body = [
          `> **Nota de fidelidad del corpus**: Esta unidad contiene texto extraído fielmente de \`${source.sourceId}\` en su idioma original (\`${source.languages[0] ?? "es"}\`) sobre las páginas seleccionadas del piloto. Ningún valor numérico ni especificación ha sido editado ni completado manualmente; contrastar cualquier cifra dudosa con las figuras visuales enlazadas.`,
          "",
          pageBlocks.join("\n\n---\n\n"),
        ].join("\n");

        const serialized = serializeMarkdownUnit(frontmatter, body);
        await writeFileAtomic(sectionPath, serialized);

        markCheckpointItem(cp, nodeId, "completed", inputHash, [sectionRel]);
        await saveCheckpoint(repoRoot, cp);
        processedItems++;
      } catch (err) {
        markCheckpointItem(
          cp,
          nodeId,
          "failed",
          inputHash,
          [sectionRel],
          err instanceof Error ? err.message : String(err),
        );
        await saveCheckpoint(repoRoot, cp);
        failedItems++;
        throw err;
      }
    }

    summaries.push({
      stage: "convert",
      sourceId: source.sourceId,
      totalItems: chapterBuckets.size,
      processedItems,
      skippedCachedItems,
      failedItems,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    });
  }

  return summaries;
}
