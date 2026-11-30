import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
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
import { sha256Buffer, writeJsonAtomic } from "../adapters/fs-atomic.js";
import {
  cropAndExportFigureAssets,
  type FigureKind,
} from "../adapters/sharp.adapter.js";
import { parseTesseractTsv, type TesseractToken } from "../adapters/tesseract.adapter.js";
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

interface FigureCropBlueprint {
  title: string;
  caption: string;
  figureKind: FigureKind;
  /** Normalized [x0, y0, x1, y1] in 0..1 */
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
        extractionMode: "page_region_render",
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
        normBox: [0.05, 0.06, 0.94, 0.92],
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

function buildTableRowsFromTsvRegion(
  tokens: TesseractToken[],
  crop: { x: number; y: number; width: number; height: number },
  pageWidthPx: number,
  pageHeightPx: number,
): { columns: string[]; rows: string[][]; warnings: string[] } {
  const pageToken = tokens.find((t) => t.level === 1 && t.width > 0 && t.height > 0);
  const scaleX = pageToken ? pageWidthPx / pageToken.width : 1;
  const scaleY = pageToken ? pageHeightPx / pageToken.height : 1;

  const words = tokens
    .filter((t) => t.level === 5 && t.text.length > 0)
    .map((t) => ({
      ...t,
      sx: Math.round(t.left * scaleX),
      sy: Math.round(t.top * scaleY),
      sw: Math.round(t.width * scaleX),
      sh: Math.round(t.height * scaleY),
    }))
    .filter(
      (w) =>
        w.sx >= crop.x - 10 &&
        w.sx <= crop.x + crop.width + 10 &&
        w.sy >= crop.y - 10 &&
        w.sy <= crop.y + crop.height + 10,
    );

  if (words.length === 0) {
    return {
      columns: ["Campo OCR", "Valor / Referencia visual"],
      rows: [["Sin texto OCR estructurable en la región", "Consultar imagen visual adjunta"]],
      warnings: ["OCR produced zero word tokens inside table crop region."],
    };
  }

  // Group into horizontal bands by Y center
  words.sort((a, b) => a.sy - b.sy || a.sx - b.sx);
  const yTolerance = Math.max(8, Math.round(crop.height * 0.012));
  const rowBands: Array<typeof words> = [];
  for (const w of words) {
    const lastBand = rowBands[rowBands.length - 1];
    if (!lastBand) {
      rowBands.push([w]);
      continue;
    }
    const bandY =
      lastBand.reduce((acc, item) => acc + item.sy, 0) / lastBand.length;
    if (Math.abs(w.sy - bandY) <= yTolerance) {
      lastBand.push(w);
    } else {
      rowBands.push([w]);
    }
  }

  // Split each row band into column cells whenever horizontal gap exceeds threshold
  const gapThreshold = Math.max(18, Math.round(crop.width * 0.035));
  const splitRows: string[][] = [];
  const lowConfWarnings: string[] = [];

  for (const band of rowBands) {
    band.sort((a, b) => a.sx - b.sx);
    const cells: string[] = [];
    let currentWords: string[] = [];
    let prevRight = -1;

    for (const w of band) {
      if (w.conf >= 0 && w.conf < 75 && /[A-Za-z0-9]/.test(w.text)) {
        lowConfWarnings.push(`${w.text} (conf=${w.conf}%)`);
      }
      if (prevRight >= 0 && w.sx - prevRight > gapThreshold) {
        cells.push(currentWords.join(" ").trim());
        currentWords = [w.text];
      } else {
        currentWords.push(w.text);
      }
      prevRight = Math.max(prevRight, w.sx + w.sw);
    }
    if (currentWords.length > 0) {
      cells.push(currentWords.join(" ").trim());
    }
    if (cells.some((c) => c.length > 0)) {
      splitRows.push(cells);
    }
  }

  const maxCols = Math.min(6, Math.max(2, ...splitRows.map((r) => r.length)));
  const normalizedRows = splitRows.map((r) => {
    const trimmed =
      r.length > maxCols
        ? [...r.slice(0, maxCols - 1), r.slice(maxCols - 1).join(" ")]
        : [...r];
    while (trimmed.length < maxCols) trimmed.push("");
    return trimmed;
  });

  const columns = Array.from({ length: maxCols }, (_, idx) => `Columna ${idx + 1}`);
  const warnings: string[] = [
    "Tabla extraída automáticamente desde OCR TSV; verificar cifras y encabezados frente al recorte visual original.",
  ];
  if (lowConfWarnings.length > 0) {
    warnings.push(
      `Tokens con baja confianza (<75%): ${lowConfWarnings.slice(0, 8).join(", ")}`,
    );
  }

  return { columns, rows: normalizedRows, warnings };
}

export async function runFigures(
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
      stage: "figures",
      sourceSha256: source.sha256,
      toolVersionFingerprint: toolFingerprint,
    });

    let processedItems = 0;
    let skippedCachedItems = 0;
    let failedItems = 0;

    for (const page of targetPages) {
      const pageKey = `p${padPageNumber(page)}`;
      const pageJsonPath = paths.pageJson(page);
      if (!fs.existsSync(pageJsonPath)) {
        throw new Error(`Missing PageRecord ${pageJsonPath}. Run 'extract' and 'ocr' first.`);
      }

      const pageRecord: PageRecord = PageRecordSchema.parse(
        JSON.parse(await fsp.readFile(pageJsonPath, "utf8")),
      );

      if (pageRecord.contentType === "blank_or_divider" || !pageRecord.pageImageMasterPath) {
        continue;
      }

      const curatedBlueprints = PILOT_FIGURE_BLUEPRINTS[source.sourceId]?.[page];
      let blueprints: FigureCropBlueprint[] | undefined = curatedBlueprints;
      if (!blueprints || blueprints.length === 0) {
        const fallbackKinds: Partial<Record<PageRecord["contentType"], FigureKind>> = {
          schematic: "electrical_schematic",
          diagram: "mechanical_diagram",
          photograph: "photograph",
          table: "specification_table",
        };
        const fallbackKind = fallbackKinds[pageRecord.contentType];
        if (!fallbackKind) {
          continue;
        }
        blueprints = [
          {
            title: `Página completa ${source.sourceId} PDF ${page} (${pageRecord.printedPage})`,
            caption: `Captura visual de página completa generada automáticamente (${pageRecord.contentType}).`,
            figureKind: fallbackKind,
            normBox: [0.02, 0.02, 0.98, 0.98],
            extractionMode: "full_page_extract",
            isTableVisual: pageRecord.contentType === "table",
            tableTitle:
              pageRecord.contentType === "table"
                ? `Tabla ${source.sourceId} pág. ${page} (${pageRecord.printedPage})`
                : undefined,
          },
        ];
      }

      const masterSourceAbs = path.join(repoRoot, pageRecord.pageImageMasterPath);
      const expectedOutputs: string[] = [
        path.relative(repoRoot, pageJsonPath).replace(/\\/g, "/"),
      ];

      for (let i = 0; i < blueprints.length; i++) {
        const bp = blueprints[i]!;
        const figId = makeFigureId(source.sourceId, page, i + 1);
        const safeSlug = figId.replace(/:/g, "_");
        expectedOutputs.push(
          path.relative(repoRoot, path.join(paths.figuresDir, `${safeSlug}.json`)).replace(/\\/g, "/"),
          path.relative(repoRoot, path.join(paths.figureAssetsDir, `${safeSlug}.master.png`)).replace(/\\/g, "/"),
          path.relative(repoRoot, path.join(paths.figureAssetsDir, `${safeSlug}.web.webp`)).replace(/\\/g, "/"),
        );
        if (bp.isTableVisual) {
          const tblId = makeTableId(source.sourceId, page, i + 1);
          const safeTbl = tblId.replace(/:/g, "_");
          expectedOutputs.push(
            path.relative(repoRoot, path.join(paths.tablesDir, `${safeTbl}.json`)).replace(/\\/g, "/"),
          );
        }
      }

      const inputHash = sha256Buffer(
        `${source.sha256}:figures:${pageKey}:${JSON.stringify(blueprints)}`,
      );

      if (
        shouldSkipCheckpointItem(cp, pageKey, inputHash, repoRoot, Boolean(options.force))
      ) {
        skippedCachedItems++;
        continue;
      }

      if (options.dryRun) {
        processedItems++;
        continue;
      }

      try {
        const sharp = (await import("sharp")).default;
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

        const pageFigureIds: string[] = [];
        const pageTableIds: string[] = [];

        for (let i = 0; i < blueprints.length; i++) {
          const bp = blueprints[i]!;
          const figId = makeFigureId(source.sourceId, page, i + 1);
          const safeSlug = figId.replace(/:/g, "_");
          const figJsonPath = path.join(paths.figuresDir, `${safeSlug}.json`);
          const masterOut = path.join(paths.figureAssetsDir, `${safeSlug}.master.png`);
          const webOut = path.join(paths.figureAssetsDir, `${safeSlug}.web.webp`);

          const [x0, y0, x1, y1] = bp.normBox;
          const cropReq = {
            x: Math.round(x0 * pageW),
            y: Math.round(y0 * pageH),
            width: Math.max(16, Math.round((x1 - x0) * pageW)),
            height: Math.max(16, Math.round((y1 - y0) * pageH)),
          };

          const cropped = await cropAndExportFigureAssets({
            sourceImagePath: masterSourceAbs,
            crop: cropReq,
            masterPath: masterOut,
            webPath: webOut,
            figureKind: bp.figureKind,
            ensureWhiteBackground: source.sourceId === "ford-workshop-es",
            repoRoot,
          });

          const figRecord: FigureRecord = FigureRecordSchema.parse({
            schemaVersion: SCHEMA_VERSION,
            figureId: figId,
            sourceId: source.sourceId,
            physicalPage: page,
            printedPage: pageRecord.printedPage,
            title: bp.title,
            caption: bp.caption,
            figureKind: bp.figureKind,
            crop: {
              coordinateSystem: "pixel_top_left",
              pageWidthPx: cropped.pageWidthPx,
              pageHeightPx: cropped.pageHeightPx,
              x: cropped.clampedCrop.x,
              y: cropped.clampedCrop.y,
              width: cropped.clampedCrop.width,
              height: cropped.clampedCrop.height,
            },
            extractionMode: bp.extractionMode,
            masterAsset: cropped.masterAsset,
            webAsset: cropped.webAsset,
            legibilityReview: "pending_review",
            publicationStatus: source.publicationStatus,
          });

          await writeJsonAtomic(figJsonPath, figRecord);
          pageFigureIds.push(figId);

          if (bp.isTableVisual) {
            const tblId = makeTableId(source.sourceId, page, i + 1);
            const safeTbl = tblId.replace(/:/g, "_");
            const tblJsonPath = path.join(paths.tablesDir, `${safeTbl}.json`);
            const parsedTable = buildTableRowsFromTsvRegion(
              tsvTokens,
              cropped.clampedCrop,
              cropped.pageWidthPx,
              cropped.pageHeightPx,
            );

            const tableRecord: TableRecord = TableRecordSchema.parse({
              schemaVersion: SCHEMA_VERSION,
              tableId: tblId,
              sourceId: source.sourceId,
              physicalPage: page,
              printedPage: pageRecord.printedPage,
              title: bp.tableTitle ?? bp.title,
              visualReferenceFigureId: figId,
              columns: parsedTable.columns,
              rows: parsedTable.rows,
              extractionMethod: pageRecord.extractionMethod,
              reviewStatus: "pending_review",
              publicationStatus: source.publicationStatus,
              warnings: parsedTable.warnings,
            });

            await writeJsonAtomic(tblJsonPath, tableRecord);
            pageTableIds.push(tblId);
          }
        }

        const updatedPage = PageRecordSchema.parse({
          ...pageRecord,
          figureIds: pageFigureIds,
          tableIds: pageTableIds,
        });
        await writeJsonAtomic(pageJsonPath, updatedPage);

        markCheckpointItem(cp, pageKey, "completed", inputHash, expectedOutputs);
        await saveCheckpoint(repoRoot, cp);
        processedItems++;
      } catch (err) {
        markCheckpointItem(
          cp,
          pageKey,
          "failed",
          inputHash,
          expectedOutputs,
          err instanceof Error ? err.message : String(err),
        );
        await saveCheckpoint(repoRoot, cp);
        failedItems++;
        throw err;
      }
    }

    summaries.push({
      stage: "figures",
      sourceId: source.sourceId,
      totalItems: targetPages.length,
      processedItems,
      skippedCachedItems,
      failedItems,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    });
  }

  return summaries;
}
