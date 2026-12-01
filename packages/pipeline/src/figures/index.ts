import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  FigureRecordSchema,
  PageRecordSchema,
  SCHEMA_VERSION,
  TableRecordSchema,
  makeFigureId,
  makeTableId,
  padPageNumber,
  type FigureRecord,
  type PageRecord,
  type TableRecord,
} from "@probe/core";
import {
  loadOrCreateCheckpoint,
  markCheckpointItem,
  saveCheckpoint,
  shouldSkipCheckpointItem,
} from "../adapters/checkpoint.js";
import {
  runWithConcurrency,
  sha256Buffer,
  writeJsonAtomic,
} from "../adapters/fs-atomic.js";
import {
  cropAndExportFigureAssets,
  type FigureKind,
} from "../adapters/sharp.adapter.js";
import { parseTesseractTsv, type TesseractToken } from "../adapters/tesseract.adapter.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  computeOverridesDigestForPage,
  computeToolFingerprint,
  getCorpusPaths,
  inspectOverrideApprovals,
  loadFigureOverride,
  loadInventoryManifest,
  loadPageOverride,
  loadSourceRegistry,
  loadTableOverride,
  resolveDualStatuses,
  resolveTargetPagesForSource,
  selectSources,
  type StageErrorItem,
  type StageRunSummary,
  type StageSelectionOptions,
} from "../shared.js";
import { detectVisualRegionsOnPage } from "./region-detector.js";
import {
  assessTableReconstructionQuality,
  detectStructuredTableRegionsOnPage,
} from "./table-detector.js";
import { extractMultiBlockTableFromTsv } from "./table-extractor.js";

interface FigureCropBlueprint {
  title: string;
  caption: string;
  figureKind: FigureKind;
  normBox: [number, number, number, number];
  extractionMode: "embedded_image" | "page_region_render" | "full_page_extract";
  isTableVisual?: boolean;
  tableTitle?: string;
}

const PILOT_FIGURE_BLUEPRINTS: Record<string, Record<number, FigureCropBlueprint[]>> = {
  "ford-training-es": {
    4: [
      {
        title: "Tabla de dimensiones del vehículo (Ford Probe 24V)",
        caption: "Tabla de cotas exteriores e interiores en mm (pág. impresa 2).",
        figureKind: "specification_table",
        normBox: [0.11, 0.15, 0.92, 0.40],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "Dimensiones del vehículo (Ford Probe 24V, mm)",
      },
    ],
    7: [
      {
        title: "Decodificación del número de identificación del vehículo (VIN 1FD)",
        caption: "Estructura de 17 dígitos VIN para mercado europeo Ford Probe 24V.",
        figureKind: "mechanical_diagram",
        normBox: [0.10, 0.12, 0.92, 0.88],
        extractionMode: "page_region_render",
      },
    ],
    12: [
      {
        title: "Fig. 4 — Sistema de servodirección con cotas numeradas",
        caption: "Esquema general del circuito hidráulico de servodirección.",
        figureKind: "mechanical_diagram",
        normBox: [0.10, 0.12, 0.92, 0.88],
        extractionMode: "page_region_render",
      },
    ],
    22: [
      {
        title: "Fig. 15 — Vista en perspectiva del motor 2.5L DOHC 24V V6 (KL-DE)",
        caption: "Conjunto completo del motor V6 24V transversal.",
        figureKind: "mechanical_diagram",
        normBox: [0.10, 0.12, 0.92, 0.88],
        extractionMode: "page_region_render",
      },
    ],
    39: [
      {
        title: "Fig. 39 y 40 — Distribuidor y orden de encendido V6 2.5L",
        caption: "Ubicación del distribuidor y correspondencia de salidas A–F con cilindros 1–6.",
        figureKind: "mechanical_diagram",
        normBox: [0.10, 0.12, 0.92, 0.88],
        extractionMode: "page_region_render",
      },
    ],
    45: [
      {
        title: "Fig. 48 — Despiece del sistema de escape 2.5L V6",
        caption: "Colectores, catalizador y silenciadores del sistema de escape.",
        figureKind: "exploded_view",
        normBox: [0.10, 0.12, 0.92, 0.88],
        extractionMode: "page_region_render",
      },
    ],
    55: [
      {
        title: "Fig. 58 — Sensor TPS con interruptor de ralentí integrado y pinout",
        caption: "Esquema eléctrico interno y clavija de 4 pines del TPS (pág. impresa 53).",
        figureKind: "pinout_connector",
        normBox: [0.12, 0.25, 0.93, 0.52],
        extractionMode: "page_region_render",
      },
    ],
    60: [
      {
        title: "Fig. 60 — Diagrama completo del circuito de control del motor (PCM)",
        caption: "Esquema eléctrico PCM pines 1A–3Z (pág. impresa 57; microtexto requiere revisión).",
        figureKind: "electrical_schematic",
        normBox: [0.15, 0.06, 0.96, 0.92],
        extractionMode: "full_page_extract",
      },
    ],
    65: [
      {
        title: "Fig. 61 — Ubicación del conector de diagnóstico DLC junto a batería",
        caption: "Localización física del conector DLC en el vano motor.",
        figureKind: "mechanical_diagram",
        normBox: [0.52, 0.11, 0.92, 0.30],
        extractionMode: "page_region_render",
      },
      {
        title: "Fig. 62 — Conector DLC y cables adaptadores del probador STAR",
        caption: "Pinout DLC (VPWR, PCM STI, ABS STO, SML, GND, PCM STO, ABS STI) y adaptadores 1682085 / 0132084.",
        figureKind: "pinout_connector",
        normBox: [0.52, 0.37, 0.92, 0.79],
        extractionMode: "page_region_render",
      },
    ],
    89: [
      {
        title: "Tabla de especificaciones de lubricantes y refrigerantes Ford",
        caption: "Especificaciones oficiales Ford para Probe 24V (pág. impresa 86).",
        figureKind: "specification_table",
        normBox: [0.11, 0.17, 0.92, 0.92],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "Especificaciones de lubricantes y refrigerantes (Ford Probe 24V)",
      },
    ],
  },

  "ford-workshop-es": {
    390: [
      {
        title: "EA21572-A — Soportes de montaje del motor 2.0L",
        caption: "Diagrama técnico de desmontaje y montaje de soportes en motor 2.0L (03-01A-37).",
        figureKind: "mechanical_diagram",
        normBox: [0.105, 0.21, 0.935, 0.758],
        extractionMode: "page_region_render",
      },
    ],
    485: [
      {
        title: "A16586-B — Secuencia de apriete de tornillos del volante 2.5L V6",
        caption: "Orden numerado 1–8 y herramienta 21-135 (61–67 Nm, pág. 03-01B-40).",
        figureKind: "mechanical_diagram",
        normBox: [0.44, 0.10, 0.89, 0.30],
        extractionMode: "page_region_render",
      },
      {
        title: "A16588-C / PA19609-A — Montaje de embrague y alineador 21-044A",
        caption: "Instalación de disco/plato de presión (18–26 Nm) y sujeción de volante.",
        figureKind: "mechanical_diagram",
        normBox: [0.03, 0.30, 0.89, 0.94],
        extractionMode: "page_region_render",
      },
    ],
    515: [
      {
        title: "A16550-B / A17142-B / PA18492-A — Calado de correa de distribución 2.5L V6",
        caption: "Marcas de calado en cigüeñal y árboles de levas izq./der. + tensor automático (03-01B-72).",
        figureKind: "mechanical_diagram",
        normBox: [0.03, 0.07, 0.90, 0.91],
        extractionMode: "page_region_render",
      },
    ],
    544: [
      {
        title: "Tabla maestra de pares de apriete — Motor 2.5L V6 (Nm)",
        caption: "Especificaciones de par en Nm para motor 2.5L y periféricos (03-01B-101).",
        figureKind: "specification_table",
        normBox: [0.09, 0.07, 0.95, 0.90],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "Pares de apriete Motor 2,5L (Manual de taller 12/93, 03-01B-101)",
      },
    ],
    649: [
      {
        title: "A20165-A / A20166-A — Inspección de correas de transmisión 2.0L",
        caption: "Criterios visuales de desgaste y grietas en correas Poly-V (03-05A-6).",
        figureKind: "mechanical_diagram",
        normBox: [0.02, 0.03, 0.96, 0.97],
        extractionMode: "page_region_render",
      },
    ],
    1350: [
      {
        title: "Cuadro de inspección visual y diagnóstico de faros (17-01-19)",
        caption: "Tabla de comprobación previa y síntomas de alumbrado exterior.",
        figureKind: "diagnostic_flowchart",
        normBox: [0.06, 0.06, 0.94, 0.92],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "Cuadro de diagnóstico de faros (17-01-19)",
      },
    ],
    1450: [
      {
        title: "Pruebas entre terminales IE14–IE17 (Iluminación de acceso)",
        caption: "Tabla de diagnóstico en 3 columnas con pines, colores de cable y ohmios (17-02B-9).",
        figureKind: "specification_table",
        normBox: [0.07, 0.06, 0.93, 0.94],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "Pruebas entre terminales IE14–IE17 (17-02B-9)",
      },
    ],
    1465: [
      {
        title: "PA19782-A — Caja de fusibles interior y etiqueta de tapa",
        caption: "Disposición física de la caja de empalmes interior y leyenda de tapa (18-01-6).",
        figureKind: "electrical_schematic",
        normBox: [0.48, 0.07, 0.90, 0.40],
        extractionMode: "page_region_render",
      },
      {
        title: "PA19487-C — Numeración de posiciones 1–15 de la caja de fusibles interior",
        caption: "Esquema frontal de numeración de fusibles 1 a 15.",
        figureKind: "pinout_connector",
        normBox: [0.06, 0.405, 0.90, 0.515],
        extractionMode: "page_region_render",
      },
      {
        title: "Tabla de fusibles interiores 1–15 (capacidad, color y circuitos)",
        caption: "Asignación completa de los 15 fusibles del panel interior (18-01-6).",
        figureKind: "specification_table",
        normBox: [0.055, 0.52, 0.90, 0.955],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "Panel de fusibles interior 1–15 (18-01-6)",
      },
    ],
  },

  haynes: {
    50: [
      {
        title: "Fig. 22.7 — Idle speed screw location on throttle body",
        caption: "V6 throttle body idle speed adjustment screw (four-cylinder similar).",
        figureKind: "photograph",
        normBox: [0.01, 0.09, 0.31, 0.34],
        extractionMode: "page_region_render",
      },
      {
        title: "Fig. 23.5 — Timing check tools (vacuum plugs, timing light, wrench)",
        caption: "Tools required for checking and adjusting ignition timing.",
        figureKind: "photograph",
        normBox: [0.32, 0.09, 0.64, 0.33],
        extractionMode: "page_region_render",
      },
      {
        title: "Fig. 23.10 — Data Link Connector (DLC) GND and TEN jumper diagram",
        caption: "Photo and pinout showing jumper wire between GND and TEN terminals (1-23).",
        figureKind: "pinout_connector",
        normBox: [0.32, 0.75, 0.97, 0.97],
        extractionMode: "page_region_render",
      },
    ],
    63: [
      {
        title: "2.0L Four-cylinder timing belt and pulley photo sequence (2A-6)",
        caption: "Step-by-step mechanical photographs for 2.0L camshaft/timing alignment.",
        figureKind: "photograph",
        normBox: [0.02, 0.08, 0.97, 0.94],
        extractionMode: "page_region_render",
      },
    ],
    74: [
      {
        title: "Chapter 2B V6 Engine general specifications & distributor firing order",
        caption: "2.5L V6 cylinder numbering, distributor terminal sequence 93–97 vs 98+ (2B-1).",
        figureKind: "mechanical_diagram",
        normBox: [0.02, 0.08, 0.97, 0.94],
        extractionMode: "page_region_render",
      },
    ],
    75: [
      {
        title: "V6 Engine oil pump clearances and torque specifications table (2B-2)",
        caption: "Imperial torque specs (Ft-lbs / in-lbs) and oil pump clearances for 2.5L V6.",
        figureKind: "specification_table",
        normBox: [0.02, 0.09, 0.97, 0.68],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "2.5L V6 Oil Pump Clearances and Torque Specifications (Haynes 2B-2)",
      },
    ],
    157: [
      {
        title: "Fig. 2.1 & 2.2 — Digital multimeter and OBD-I/OBD-II scan tools",
        caption: "High-impedance 10 MOhm digital multimeter and Actron/AutoXray scan tool.",
        figureKind: "photograph",
        normBox: [0.03, 0.11, 0.96, 0.41],
        extractionMode: "page_region_render",
      },
      {
        title: "Fig. 2.6a — 4-cyl ATX EEC-IV diagnostic connector (3-digit codes)",
        caption: "STI, STO and GND jumper pins on 4-cylinder automatic transaxle EEC-IV DLC (6-3).",
        figureKind: "pinout_connector",
        normBox: [0.34, 0.81, 0.66, 0.98],
        extractionMode: "page_region_render",
      },
      {
        title: "Fig. 2.6b — 2-digit OBD-I diagnostic connector (STI and GND bridge)",
        caption: "Bridge STI and GND terminals to read 2-digit OBD-I flash codes (6-3).",
        figureKind: "pinout_connector",
        normBox: [0.66, 0.81, 0.96, 0.98],
        extractionMode: "page_region_render",
      },
    ],
    158: [
      {
        title: "OBD-I trouble codes (two-digit codes table, 6-4)",
        caption: "Two-digit flash code index (02 through 67) for MECS / OBD-I.",
        figureKind: "specification_table",
        normBox: [0.02, 0.11, 0.96, 0.55],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "OBD-I Two-Digit Trouble Codes (Haynes 6-4)",
      },
      {
        title: "OBD-I trouble codes (three-digit codes table, 6-4)",
        caption: "Three-digit flash code index (111 through 536) for EEC-IV / OBD-I.",
        figureKind: "specification_table",
        normBox: [0.02, 0.555, 0.96, 0.99],
        extractionMode: "page_region_render",
        isTableVisual: true,
        tableTitle: "OBD-I Three-Digit Trouble Codes (Haynes 6-4)",
      },
    ],
    212: [
      {
        title: "Rear brake assembly photo sequence (9-11)",
        caption: "Seven halftone photographs showing rear caliper/shoe disassembly.",
        figureKind: "photograph",
        normBox: [0.02, 0.08, 0.97, 0.94],
        extractionMode: "page_region_render",
      },
    ],
    298: [
      {
        title: "Engine control system schematic — V6 1998+ (12-42)",
        caption: "Dense full-page wiring schematic (low effective DPI; human verification required).",
        figureKind: "electrical_schematic",
        normBox: [0.02, 0.08, 0.97, 0.95],
        extractionMode: "full_page_extract",
      },
    ],
    320: [
      {
        title: "Cruise control system schematic — 1993 and 1994 models (12-64)",
        caption: "Full-page schematic containing handwritten marker annotations from original scan.",
        figureKind: "electrical_schematic",
        normBox: [0.02, 0.08, 0.97, 0.96],
        extractionMode: "full_page_extract",
      },
    ],
    330: [
      {
        title: "HVAC heating and air conditioning schematic — 1994–1997 4-cyl (12-74)",
        caption: "Full-page HVAC wiring schematic.",
        figureKind: "electrical_schematic",
        normBox: [0.02, 0.08, 0.97, 0.96],
        extractionMode: "full_page_extract",
      },
    ],
  },
};

export async function runFigures(
  options: StageSelectionOptions = {},
): Promise<StageRunSummary[]> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const inventory = await loadInventoryManifest(repoRoot);
  const sources = selectSources(registry, options.sourceIds);
  const toolFingerprint = await computeToolFingerprint(repoRoot, "figures");
  const overrideApprovals = await inspectOverrideApprovals(repoRoot);
  const concurrency = Math.max(1, Math.min(6, options.concurrency ?? 4));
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
      stage: "figures",
      sourceSha256: source.sha256,
      toolVersionFingerprint: toolFingerprint,
    });

    let processedItems = 0;
    let skippedCachedItems = 0;
    let failedItems = 0;
    const errors: StageErrorItem[] = [];

    await runWithConcurrency(targetPages, concurrency, async (page) => {
      if (options.signal?.aborted) return;

      const pageKey = `p${padPageNumber(page)}`;
      const pageJsonPath = paths.pageJson(page);
      if (!fs.existsSync(pageJsonPath)) {
        throw new Error(`Missing PageRecord ${pageJsonPath}. Run 'extract' and 'ocr' first.`);
      }

      const pageRecord: PageRecord = PageRecordSchema.parse(
        JSON.parse(await fsp.readFile(pageJsonPath, "utf8")),
      );

      if (pageRecord.contentType === "blank_or_divider" || !pageRecord.pageImageMasterPath) {
        return;
      }

      const curatedBlueprints = PILOT_FIGURE_BLUEPRINTS[source.sourceId]?.[page];
      const masterSourceAbs = path.join(repoRoot, pageRecord.pageImageMasterPath);
      const overrideHint = curatedBlueprints
        ? JSON.stringify(curatedBlueprints)
        : `auto:${pageRecord.contentType}`;
      const overridesDigest = await computeOverridesDigestForPage(
        repoRoot,
        source.sourceId,
        page,
      );
      const pageApprovalTag = overrideApprovals.getPageApprovalTag(source.sourceId, page);
      const pageOvForRec = await loadPageOverride(repoRoot, source.sourceId, page);
      const pageRecHumanApproved = pageOvForRec
        ? overrideApprovals.isPageApproved(
            pageOvForRec.relativePath,
            source.sourceId,
            pageRecord.pageId,
            page,
          )
        : false;
      const inputHash = sha256Buffer(
        `${source.sha256}:figures:${pageKey}:${toolFingerprint}:${overrideHint}:${overridesDigest}${pageApprovalTag}`,
      );

      let canSkipCached = shouldSkipCheckpointItem(
        cp,
        pageKey,
        inputHash,
        repoRoot,
        Boolean(options.force),
      );
      if (canSkipCached) {
        const pageClaimsHuman =
          pageRecord.reviewStatus === "human_verified" ||
          pageRecord.verificationStatus === "human_verified";
        if (
          pageClaimsHuman &&
          (!pageRecHumanApproved || pageRecord.overrideApplied !== pageOvForRec?.relativePath)
        ) {
          canSkipCached = false;
        }
      }
      if (canSkipCached) {
        const recordRelPaths = new Set<string>();
        for (const outPath of cp.items[pageKey]?.outputPaths ?? []) {
          const normOut = outPath.replace(/\\/g, "/");
          if (/\/(?:figures|tables)\/[^/]+\.json$/.test(normOut)) {
            recordRelPaths.add(normOut);
          }
        }
        for (const fid of pageRecord.figureIds) {
          recordRelPaths.add(
            path
              .relative(repoRoot, path.join(paths.figuresDir, `${fid.replace(/:/g, "_")}.json`))
              .replace(/\\/g, "/"),
          );
        }
        for (const tid of pageRecord.tableIds) {
          recordRelPaths.add(
            path
              .relative(repoRoot, path.join(paths.tablesDir, `${tid.replace(/:/g, "_")}.json`))
              .replace(/\\/g, "/"),
          );
        }
        for (const relRec of recordRelPaths) {
          const absRec = path.join(repoRoot, relRec);
          if (!fs.existsSync(absRec)) {
            canSkipCached = false;
            break;
          }
          try {
            const rawRec = await fsp.readFile(absRec, "utf8");
            if (!rawRec.includes("human_verified")) continue;
            if (relRec.includes("/figures/")) {
              const figParsed = FigureRecordSchema.parse(JSON.parse(rawRec));
              if (
                figParsed.legibilityReview === "human_verified" ||
                figParsed.verificationStatus === "human_verified"
              ) {
                const ovCand = `overrides/${figParsed.sourceId}/figures/${figParsed.figureId.replace(/:/g, "_")}.override.json`;
                if (
                  !overrideApprovals.isFigureApproved(
                    ovCand,
                    figParsed.sourceId,
                    figParsed.figureId,
                    figParsed.physicalPage,
                  )
                ) {
                  canSkipCached = false;
                  break;
                }
              }
            } else if (relRec.includes("/tables/")) {
              const tblParsed = TableRecordSchema.parse(JSON.parse(rawRec));
              if (
                tblParsed.reviewStatus === "human_verified" ||
                tblParsed.verificationStatus === "human_verified"
              ) {
                if (
                  !tblParsed.overrideApplied ||
                  !overrideApprovals.isTableApproved(
                    tblParsed.overrideApplied,
                    tblParsed.sourceId,
                    tblParsed.tableId,
                    tblParsed.physicalPage,
                  )
                ) {
                  canSkipCached = false;
                  break;
                }
              }
            }
          } catch {
            canSkipCached = false;
            break;
          }
        }
      }

      if (canSkipCached) {
        skippedCachedItems++;
        return;
      }

      if (options.dryRun) {
        processedItems++;
        return;
      }

      const outputPaths: string[] = [
        path.relative(repoRoot, pageJsonPath).replace(/\\/g, "/"),
      ];

      try {
        const meta = await sharp(masterSourceAbs, { limitInputPixels: false }).metadata();
        const pageW = meta.width ?? 1000;
        const pageH = meta.height ?? 1000;

        let tsvTokens: TesseractToken[] = [];
        if (pageRecord.rawOcrTsvPath) {
          const tsvAbs = path.join(repoRoot, pageRecord.rawOcrTsvPath);
          if (fs.existsSync(tsvAbs)) {
            tsvTokens = parseTesseractTsv(await fsp.readFile(tsvAbs, "utf8")).tokens;
          }
        }

        const regions: Array<{
          title: string;
          caption: string;
          captionSource?: "below" | "above" | "inline" | "override" | "fallback";
          figureKind: FigureKind;
          crop: { x: number; y: number; width: number; height: number };
          extractionMode: "embedded_image" | "page_region_render" | "full_page_extract";
          isTableVisual?: boolean;
          tableTitle?: string;
          tableCategory?: string;
        }> = [];

        if (curatedBlueprints && curatedBlueprints.length > 0) {
          for (const bp of curatedBlueprints) {
            const [x0, y0, x1, y1] = bp.normBox;
            regions.push({
              title: bp.title,
              caption: bp.caption,
              captionSource: "override",
              figureKind: bp.figureKind,
              crop: {
                x: Math.round(x0 * pageW),
                y: Math.round(y0 * pageH),
                width: Math.max(16, Math.round((x1 - x0) * pageW)),
                height: Math.max(16, Math.round((y1 - y0) * pageH)),
              },
              extractionMode: bp.extractionMode,
              isTableVisual: bp.isTableVisual,
              tableTitle: bp.tableTitle,
              tableCategory: bp.isTableVisual ? "specification" : undefined,
            });
          }
        } else {
          const detected = await detectVisualRegionsOnPage({
            imagePath: masterSourceAbs,
            pageWidthPx: pageW,
            pageHeightPx: pageH,
            tokens: tsvTokens,
            ocrScale: pageRecord.ocrCoordinateScale ?? { sx: 1, sy: 1 },
            sourceId: source.sourceId,
            physicalPage: page,
            printedPage: pageRecord.printedPage,
            contentTypeHint: pageRecord.contentType,
          });
          regions.push(...detected);

          const structuredTables = detectStructuredTableRegionsOnPage({
            tokens: tsvTokens,
            ocrScale: pageRecord.ocrCoordinateScale ?? { sx: 1, sy: 1 },
            pageWidthPx: pageW,
            pageHeightPx: pageH,
            sourceId: source.sourceId,
            physicalPage: page,
            printedPage: pageRecord.printedPage,
            contentTypeHint: pageRecord.contentType,
          });

          const calcOverlapMin = (
            a: { x: number; y: number; width: number; height: number },
            b: { x: number; y: number; width: number; height: number },
          ) => {
            const ix0 = Math.max(a.x, b.x);
            const iy0 = Math.max(a.y, b.y);
            const ix1 = Math.min(a.x + a.width, b.x + b.width);
            const iy1 = Math.min(a.y + a.height, b.y + b.height);
            if (ix1 <= ix0 || iy1 <= iy0) return 0;
            const inter = (ix1 - ix0) * (iy1 - iy0);
            const minArea = Math.max(1, Math.min(a.width * a.height, b.width * b.height));
            return inter / minArea;
          };

          for (const tblCand of structuredTables) {
            const overlapping = regions.find(
              (r) => calcOverlapMin(r.crop, tblCand.crop) >= 0.45,
            );
            if (overlapping) {
              overlapping.isTableVisual = true;
              overlapping.figureKind = "specification_table";
              overlapping.tableTitle = tblCand.title;
              overlapping.tableCategory = tblCand.category;
            } else {
              regions.push({
                title: tblCand.title,
                caption: tblCand.caption,
                captionSource: "inline",
                figureKind: "specification_table",
                crop: tblCand.crop,
                extractionMode: tblCand.extractionMode,
                isTableVisual: true,
                tableTitle: tblCand.title,
                tableCategory: tblCand.category,
              });
            }
          }

          regions.sort((a, b) => a.crop.y - b.crop.y || a.crop.x - b.crop.x);
          if (regions.length > 6) {
            regions.length = 6;
          }
        }

        const pageFigureIds: string[] = [];
        const pageTableIds: string[] = [];
        let hasMultiBlockTable = false;
        let nextRegionNumber = 1;

        for (let i = 0; i < regions.length; i++) {
          const reg = regions[i]!;
          const figNum = nextRegionNumber++;
          const figId = makeFigureId(source.sourceId, page, figNum);
          const figOverride = await loadFigureOverride(repoRoot, source.sourceId, figId, page);
          if (figOverride?.override.suppress) {
            continue;
          }
          const figHumanApproved = figOverride
            ? overrideApprovals.isFigureApproved(
                figOverride.relativePath,
                source.sourceId,
                figId,
                page,
              )
            : false;

          const effectiveTitle = figOverride?.override.title ?? reg.title;
          const effectiveCaption = figOverride?.override.caption ?? reg.caption;
          const effectiveKind = figOverride?.override.figureKind ?? reg.figureKind;
          const effectiveCaptionSource = figOverride
            ? "override"
            : (reg.captionSource ?? "fallback");
          const effectiveIsTable = figOverride?.override.isTableVisual ?? reg.isTableVisual;
          const effectiveTableTitle = figOverride?.override.tableTitle ?? reg.tableTitle;

          const safeSlug = figId.replace(/:/g, "_");
          const figJsonPath = path.join(paths.figuresDir, `${safeSlug}.json`);
          const masterOut = path.join(paths.figureAssetsDir, `${safeSlug}.master.png`);
          const webOut = path.join(paths.figureAssetsDir, `${safeSlug}.web.webp`);

          const cropped = await cropAndExportFigureAssets({
            sourceImagePath: masterSourceAbs,
            crop: reg.crop,
            masterPath: masterOut,
            webPath: webOut,
            figureKind: effectiveKind,
            ensureWhiteBackground: source.sourceId === "ford-workshop-es",
            repoRoot,
          });

          const fallbackPageReview =
            pageRecord.reviewStatus === "human_verified"
              ? "pending_review"
              : pageRecord.reviewStatus;
          let figLegibility =
            figOverride?.override.reviewStatus ??
            (effectiveKind === "electrical_schematic" ||
            fallbackPageReview === "partially_recovered"
              ? "partially_recovered"
              : fallbackPageReview === "illegible_or_damaged"
                ? "illegible_or_damaged"
                : "pending_review");
          if (figLegibility === "human_verified" && !figHumanApproved) {
            figLegibility = "pending_review";
          }
          const explicitFigVer =
            figOverride?.override.validationStatus === "human_verified" && !figHumanApproved
              ? "unverified"
              : figOverride?.override.validationStatus;

          const figDual = resolveDualStatuses({
            extractionMethod: pageRecord.extractionMethod,
            reviewStatus: figLegibility,
            explicitExtractionStatus: figOverride?.override.extractionStatus,
            explicitVerificationStatus: explicitFigVer,
          });
          const safeFigVer =
            figDual.verificationStatus === "human_verified" && !figHumanApproved
              ? "unverified"
              : figDual.verificationStatus;

          const figRecord: FigureRecord = FigureRecordSchema.parse({
            schemaVersion: SCHEMA_VERSION,
            figureId: figId,
            sourceId: source.sourceId,
            physicalPage: page,
            printedPage: pageRecord.printedPage,
            title: effectiveTitle,
            caption: effectiveCaption,
            captionSource: effectiveCaptionSource,
            figureKind: effectiveKind,
            crop: {
              coordinateSystem: "pixel_top_left",
              pageWidthPx: cropped.pageWidthPx,
              pageHeightPx: cropped.pageHeightPx,
              x: cropped.clampedCrop.x,
              y: cropped.clampedCrop.y,
              width: cropped.clampedCrop.width,
              height: cropped.clampedCrop.height,
            },
            extractionMode: reg.extractionMode,
            masterAsset: cropped.masterAsset,
            webAsset: cropped.webAsset,
            legibilityReview: figLegibility,
            extractionStatus: figDual.extractionStatus,
            verificationStatus: safeFigVer,
            publicationStatus: source.publicationStatus,
            ...(figOverride?.override.notes ? { notes: figOverride.override.notes } : {}),
          });

          await writeJsonAtomic(figJsonPath, figRecord);
          outputPaths.push(
            path.relative(repoRoot, figJsonPath).replace(/\\/g, "/"),
            cropped.masterAsset.path,
            cropped.webAsset.path,
          );
          pageFigureIds.push(figId);

          if (effectiveIsTable) {
            const tblId = makeTableId(source.sourceId, page, figNum);
            const tableOverride = await loadTableOverride(repoRoot, source.sourceId, tblId, page);
            if (tableOverride?.override.suppress) {
              continue;
            }
            const tblHumanApproved = tableOverride
              ? overrideApprovals.isTableApproved(
                  tableOverride.relativePath,
                  source.sourceId,
                  tblId,
                  page,
                )
              : false;

            const safeTbl = tblId.replace(/:/g, "_");
            const tblJsonPath = path.join(paths.tablesDir, `${safeTbl}.json`);
            const parsedTable = extractMultiBlockTableFromTsv(
              tsvTokens,
              cropped.clampedCrop,
              cropped.pageWidthPx,
              cropped.pageHeightPx,
            );
            if (parsedTable.blockCount > 1) hasMultiBlockTable = true;

            let columns = parsedTable.columns;
            let rows = parsedTable.rows;
            let title = effectiveTableTitle ?? effectiveTitle;
            let reviewStatus: TableRecord["reviewStatus"] = "pending_review";
            let overrideApplied: string | undefined;
            const warnings = [...parsedTable.warnings];

            if (tableOverride) {
              const ov = tableOverride.override;
              if (ov.title) title = ov.title;
              if (ov.columns) columns = ov.columns;
              if (ov.rows) rows = ov.rows;
              if (ov.rowPatches) {
                for (const patch of ov.rowPatches) {
                  const rowIdx = rows.findIndex((r) =>
                    r.some((cell) => cell.includes(patch.matchIncludes)),
                  );
                  if (rowIdx >= 0) {
                    const patched = [...patch.row];
                    while (patched.length < columns.length) patched.push("");
                    rows[rowIdx] = patched.slice(0, columns.length);
                  }
                }
              }
              if (ov.reviewStatus) reviewStatus = ov.reviewStatus;
              overrideApplied = tableOverride.relativePath;
              warnings.push(`Aplicado override verificado: ${tableOverride.relativePath}`);
              if (ov.notes) warnings.push(ov.notes);
            }

            // Normalize every row length to columns.length (pop trailing empty padding first)
            rows = rows.map((r) => {
              const trimmed = [...r];
              while (trimmed.length > columns.length && trimmed[trimmed.length - 1] === "") {
                trimmed.pop();
              }
              if (trimmed.length === columns.length) return trimmed;
              if (trimmed.length > columns.length) {
                if (columns.length === 1) return [trimmed.join(" ").trim()];
                const tailCount = columns.length - 1;
                const headMerged = trimmed
                  .slice(0, trimmed.length - tailCount)
                  .filter(Boolean)
                  .join(" ")
                  .trim();
                return [headMerged, ...trimmed.slice(trimmed.length - tailCount)];
              }
              while (trimmed.length < columns.length) trimmed.push("");
              return trimmed;
            });

            if (reviewStatus === "human_verified" && !tblHumanApproved) {
              reviewStatus = "pending_review";
            }
            const explicitTblVer =
              tableOverride?.override.validationStatus === "human_verified" && !tblHumanApproved
                ? "unverified"
                : tableOverride?.override.validationStatus;
            const tblDual = resolveDualStatuses({
              extractionMethod: pageRecord.extractionMethod,
              reviewStatus,
              hasOverrideMarkdownOrLayout: Boolean(
                tableOverride?.override.columns ||
                  tableOverride?.override.rows ||
                  tableOverride?.override.rowPatches,
              ),
              explicitExtractionStatus: tableOverride?.override.extractionStatus,
              explicitVerificationStatus: explicitTblVer,
            });
            const safeTblVer =
              tblDual.verificationStatus === "human_verified" && !tblHumanApproved
                ? "unverified"
                : tblDual.verificationStatus;
            const quality = assessTableReconstructionQuality({
              columns,
              rows,
              hasOverride: Boolean(tableOverride),
              isHumanVerified: safeTblVer === "human_verified",
              lowConfWarningCount: parsedTable.lowConfCount,
            });

            const tableRecord: TableRecord = TableRecordSchema.parse({
              schemaVersion: SCHEMA_VERSION,
              tableId: tblId,
              sourceId: source.sourceId,
              physicalPage: page,
              printedPage: pageRecord.printedPage,
              title,
              visualReferenceFigureId: figId,
              columns,
              rows,
              extractionMethod: pageRecord.extractionMethod,
              reviewStatus,
              extractionStatus:
                quality.reconstructionQuality === "visual_only" && !tableOverride
                  ? "visual_only"
                  : tblDual.extractionStatus,
              verificationStatus: safeTblVer,
              reconstructionQuality: quality.reconstructionQuality,
              tableCategory: reg.tableCategory,
              qualityMetrics: quality.metrics,
              publicationStatus: source.publicationStatus,
              ...(overrideApplied ? { overrideApplied } : {}),
              warnings,
            });

            await writeJsonAtomic(tblJsonPath, tableRecord);
            outputPaths.push(path.relative(repoRoot, tblJsonPath).replace(/\\/g, "/"));
            pageTableIds.push(tblId);
          }
        }

        // Remove stale per-page figure/table artifacts left behind by earlier runs with more regions
        const keptFigSet = new Set(pageFigureIds);
        const keptTblSet = new Set(pageTableIds);
        for (let k = 1; k <= 12; k++) {
          const candFig = makeFigureId(source.sourceId, page, k);
          if (!keptFigSet.has(candFig)) {
            const slug = candFig.replace(/:/g, "_");
            await Promise.all([
              fsp.rm(path.join(paths.figuresDir, `${slug}.json`), { force: true }),
              fsp.rm(path.join(paths.figureAssetsDir, `${slug}.master.png`), { force: true }),
              fsp.rm(path.join(paths.figureAssetsDir, `${slug}.web.webp`), { force: true }),
            ]);
          }
          const candTbl = makeTableId(source.sourceId, page, k);
          if (!keptTblSet.has(candTbl)) {
            const tblSlug = candTbl.replace(/:/g, "_");
            await fsp.rm(path.join(paths.tablesDir, `${tblSlug}.json`), { force: true });
          }
        }

        const updatedAnomalies = new Set(pageRecord.anomalies);
        if (hasMultiBlockTable) updatedAnomalies.add("multi_block_table");

        const pageClaimsHuman =
          pageRecord.reviewStatus === "human_verified" ||
          pageRecord.verificationStatus === "human_verified";
        const downgradeStalePageHuman =
          pageClaimsHuman &&
          (!pageRecHumanApproved || pageRecord.overrideApplied !== pageOvForRec?.relativePath);
        const { overrideApplied: _stalePageOv, ...pageRecordWithoutOv } = pageRecord;
        const pageBase = downgradeStalePageHuman
          ? {
              ...pageRecordWithoutOv,
              reviewStatus: "pending_review" as const,
              verificationStatus: "unverified" as const,
            }
          : pageRecord;

        const updatedPage = PageRecordSchema.parse({
          ...pageBase,
          figureIds: pageFigureIds,
          tableIds: pageTableIds,
          anomalies: [...updatedAnomalies],
          visualFallbackPreserved:
            pageRecord.visualFallbackPreserved ||
            regions.some((r) => r.extractionMode === "full_page_extract"),
        });
        await writeJsonAtomic(pageJsonPath, updatedPage);

        markCheckpointItem(cp, pageKey, "completed", inputHash, outputPaths);
        processedItems++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push({ item: pageKey, message: msg });
        markCheckpointItem(cp, pageKey, "failed", inputHash, outputPaths, msg);
        failedItems++;
      }
    });

    if (!options.dryRun) {
      await saveCheckpoint(repoRoot, cp);
    }

    summaries.push({
      stage: "figures",
      sourceId: source.sourceId,
      totalItems: targetPages.length,
      processedItems,
      skippedCachedItems,
      failedItems,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      ...(errors.length > 0 ? { errors } : {}),
    });
  }

  return summaries;
}
