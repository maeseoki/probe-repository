import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  DocumentTreeSchema,
  PageRecordSchema,
  SCHEMA_VERSION,
  padPageNumber,
  slugify,
  type DocumentNodeInput,
  type DocumentTree,
  type PageRecord,
  type SourceRecord,
} from "@probe/core";
import {
  loadOrCreateCheckpoint,
  markCheckpointItem,
  saveCheckpoint,
  shouldSkipCheckpointItem,
} from "../adapters/checkpoint.js";
import { sha256Buffer, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { qpdfExtractPageRange } from "../adapters/qpdf.adapter.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  computeToolFingerprint,
  getCorpusPaths,
  loadInventoryManifest,
  loadSourceRegistry,
  selectSources,
  type StageRunSummary,
  type StageSelectionOptions,
} from "../shared.js";

interface BlueprintNode {
  id: string;
  title: string;
  start: number;
  end: number;
  printedStart: string;
  printedEnd: string;
  printedConfidence: "verified" | "inferred" | "unknown";
  pilotSliceStart?: number;
  pilotSliceEnd?: number;
}

const PILOT_BLUEPRINTS: Record<string, BlueprintNode[]> = {
  "ford-training-es": [
    {
      id: "00-portada-y-generalidades",
      title: "00 Portada, mapa documental y generalidades del Ford Probe 24V",
      start: 1,
      end: 11,
      printedStart: "cover",
      printedEnd: "9",
      printedConfidence: "verified",
      pilotSliceStart: 1,
      pilotSliceEnd: 7,
    },
    {
      id: "01-chasis-y-direccion",
      title: "01 Chasis, suspensión y servodirección",
      start: 12,
      end: 21,
      printedStart: "10",
      printedEnd: "19",
      printedConfidence: "verified",
      pilotSliceStart: 12,
      pilotSliceEnd: 12,
    },
    {
      id: "02-motor-25-v6-klde",
      title: "02 Motor 2.5L DOHC 24V V6 (KL-DE) y escape",
      start: 22,
      end: 50,
      printedStart: "20",
      printedEnd: "48",
      printedConfidence: "verified",
      pilotSliceStart: 22,
      pilotSliceEnd: 45,
    },
    {
      id: "03-gestion-electronica-pcm-y-obd1",
      title: "03 Gestión electrónica PCM, TPS, esquemas y diagnóstico OBD-I STAR",
      start: 51,
      end: 72,
      printedStart: "49",
      printedEnd: "69",
      printedConfidence: "verified",
      pilotSliceStart: 55,
      pilotSliceEnd: 65,
    },
    {
      id: "04-mantenimiento-lubricantes-y-colofon",
      title: "04 Lubricantes, refrigerantes y colofón editorial",
      start: 73,
      end: 99,
      printedStart: "70",
      printedEnd: "legal_colophon",
      printedConfidence: "verified",
      pilotSliceStart: 89,
      pilotSliceEnd: 99,
    },
  ],

  "ford-workshop-es": [
    {
      id: "00-preliminares-e-indices",
      title: "00 Portada de grupos, índice general, legal e instrucciones GG-SS-P",
      start: 1,
      end: 10,
      printedStart: "cover",
      printedEnd: "intro",
      printedConfidence: "verified",
      pilotSliceStart: 1,
      pilotSliceEnd: 10,
    },
    {
      id: "01-informacion-general",
      title: "Grupo 01 Información general y mantenimiento",
      start: 11,
      end: 75,
      printedStart: "01-00-1",
      printedEnd: "01-00-last",
      printedConfidence: "inferred",
      pilotSliceStart: 59,
      pilotSliceEnd: 59,
    },
    {
      id: "03-01a-motor-20l",
      title: "Grupo 03-01A Motor 2.0L DOHC 16V (FS)",
      start: 354,
      end: 445,
      printedStart: "03-01A-1",
      printedEnd: "03-01A-end",
      printedConfidence: "inferred",
      pilotSliceStart: 390,
      pilotSliceEnd: 390,
    },
    {
      id: "03-01b-motor-25l-v6",
      title: "Grupo 03-01B Motor 2.5L DOHC 24V V6 (KL-DE)",
      start: 446,
      end: 560,
      printedStart: "03-01B-1",
      printedEnd: "03-01B-last",
      printedConfidence: "inferred",
      pilotSliceStart: 485,
      pilotSliceEnd: 544,
    },
    {
      id: "03-05a-correas-motor-20l",
      title: "Grupo 03-05A Correas de transmisión 2.0L (FS)",
      start: 640,
      end: 660,
      printedStart: "03-05A-1",
      printedEnd: "03-05A-end",
      printedConfidence: "inferred",
      pilotSliceStart: 649,
      pilotSliceEnd: 649,
    },
    {
      id: "17-alumbrado-y-diagnostico",
      title: "Grupo 17 Alumbrado exterior e instrumentación",
      start: 1330,
      end: 1458,
      printedStart: "17-01-1",
      printedEnd: "17-02B-end",
      printedConfidence: "inferred",
      pilotSliceStart: 1350,
      pilotSliceEnd: 1450,
    },
    {
      id: "18-distribucion-electrica-e-indice",
      title: "Grupo 18 Caja de fusibles e índice alfabético",
      start: 1459,
      end: 1493,
      printedStart: "18-01-1",
      printedEnd: "Indice-16",
      printedConfidence: "verified",
      pilotSliceStart: 1465,
      pilotSliceEnd: 1493,
    },
  ],

  haynes: [
    {
      id: "ch00-frontmatter-and-contents",
      title: "Chapter 0 Cover, Title Page and Contents",
      start: 1,
      end: 27,
      printedStart: "cover",
      printedEnd: "0-27",
      printedConfidence: "verified",
      pilotSliceStart: 1,
      pilotSliceEnd: 3,
    },
    {
      id: "ch01-tune-up-and-routine-maintenance",
      title: "Chapter 1 Tune-up and routine maintenance",
      start: 28,
      end: 57,
      printedStart: "1-1",
      printedEnd: "1-30",
      printedConfidence: "verified",
      pilotSliceStart: 50,
      pilotSliceEnd: 50,
    },
    {
      id: "ch02a-four-cylinder-engine",
      title: "Chapter 2 Part A 2.0L Four-cylinder engine",
      start: 58,
      end: 73,
      printedStart: "2A-1",
      printedEnd: "2A-16",
      printedConfidence: "verified",
      pilotSliceStart: 63,
      pilotSliceEnd: 63,
    },
    {
      id: "ch02b-v6-engine",
      title: "Chapter 2 Part B 2.5L V6 engine",
      start: 74,
      end: 91,
      printedStart: "2B-1",
      printedEnd: "2B-18",
      printedConfidence: "verified",
      pilotSliceStart: 74,
      pilotSliceEnd: 75,
    },
    {
      id: "ch03-cooling-heating-ac",
      title: "Chapter 3 Cooling, heating and air conditioning systems",
      start: 115,
      end: 132,
      printedStart: "3-1",
      printedEnd: "3-18",
      printedConfidence: "verified",
      pilotSliceStart: 132,
      pilotSliceEnd: 132,
    },
    {
      id: "ch06-emissions-and-obd1",
      title: "Chapter 6 Emissions and engine control systems (EEC-IV / MECS OBD-I)",
      start: 155,
      end: 172,
      printedStart: "6-1",
      printedEnd: "6-18",
      printedConfidence: "verified",
      pilotSliceStart: 157,
      pilotSliceEnd: 158,
    },
    {
      id: "ch09-brakes",
      title: "Chapter 9 Brakes",
      start: 202,
      end: 219,
      printedStart: "9-1",
      printedEnd: "9-18",
      printedConfidence: "inferred",
      pilotSliceStart: 212,
      pilotSliceEnd: 212,
    },
    {
      id: "ch12-chassis-electrical-and-wiring",
      title: "Chapter 12 Chassis electrical system and wiring diagrams",
      start: 257,
      end: 335,
      printedStart: "12-1",
      printedEnd: "12-79",
      printedConfidence: "verified",
      pilotSliceStart: 298,
      pilotSliceEnd: 330,
    },
  ],
};

const WORKSHOP_GROUP_TITLES: Record<string, string> = {
  "00": "Grupo 00 Información general de servicio",
  "01": "Grupo 01 Carrocería",
  "02": "Grupo 02 Bastidor y montaje",
  "03": "Grupo 03 Motor",
  "04": "Grupo 04 Suspensión",
  "05": "Grupo 05 Transmisión",
  "06": "Grupo 06 Sistema de frenos",
  "07": "Grupo 07 Caja de cambios y diferencial",
  "08": "Grupo 08 Sistema de embrague",
  "09": "Grupo 09 Sistema de escape",
  "10": "Grupo 10 Sistema de alimentación de combustible",
  "11": "Grupo 11 Sistema de dirección",
  "12": "Grupo 12 Sistema de climatización",
  "13": "Grupo 13 Sistemas de instrumentación y aviso",
  "14": "Grupo 14 Batería y sistema de carga",
  "15": "Grupo 15 Equipo de sonido",
  "17": "Grupo 17 Alumbrado",
  "18": "Grupo 18 Distribución eléctrica",
};

const HAYNES_CHAPTER_TITLES: Record<string, string> = {
  "0": "Chapter 0 Introductory pages & reference tables",
  "1": "Chapter 1 Tune-up and routine maintenance",
  "2A": "Chapter 2 Part A 2.0L Four-cylinder engine",
  "2B": "Chapter 2 Part B 2.5L V6 engine",
  "2C": "Chapter 2 Part C General engine overhaul procedures",
  "3": "Chapter 3 Cooling, heating and air conditioning systems",
  "4": "Chapter 4 Fuel and exhaust systems",
  "5": "Chapter 5 Engine electrical systems",
  "6": "Chapter 6 Emissions and engine control systems",
  "7A": "Chapter 7 Part A Manual transaxle",
  "7B": "Chapter 7 Part B Automatic transaxle",
  "8": "Chapter 8 Clutch and driveaxles",
  "9": "Chapter 9 Brakes",
  "10": "Chapter 10 Suspension and steering systems",
  "11": "Chapter 11 Body",
  "12": "Chapter 12 Chassis electrical system",
};

async function loadExistingPagesByNum(pagesDir: string): Promise<Map<number, PageRecord>> {
  const map = new Map<number, PageRecord>();
  if (!fs.existsSync(pagesDir)) return map;
  const files = (await fsp.readdir(pagesDir))
    .filter((f) => /^p\d{4,}\.json$/.test(f))
    .sort();
  for (const file of files) {
    const rec = PageRecordSchema.parse(
      JSON.parse(await fsp.readFile(path.join(pagesDir, file), "utf8")),
    );
    map.set(rec.physicalPage, rec);
  }
  return map;
}

/**
 * Derive a complete, disjoint partition of 1..pageCount from verified printed codes
 * extracted into PageRecords (or fall back cleanly to contiguous structural blocks).
 */
async function buildFullBlueprintsForSource(
  source: SourceRecord,
  pagesDir: string,
): Promise<BlueprintNode[]> {
  if (source.sourceId === "ford-training-es") {
    return [
      { id: "00-portada-mapa-y-prologo", title: "00 Portada, mapa documental y generalidades", start: 1, end: 11, printedStart: "cover", printedEnd: "9", printedConfidence: "verified" },
      { id: "01-chasis-frenos-y-direccion", title: "01 Chasis, suspensión, frenos y servodirección", start: 12, end: 21, printedStart: "10", printedEnd: "19", printedConfidence: "verified" },
      { id: "02-motor-25l-v6-mecanica", title: "02 Motor 2.5L DOHC 24V V6 (KL-DE) — mecánica y distribución", start: 22, end: 36, printedStart: "20", printedEnd: "34", printedConfidence: "verified" },
      { id: "03-encendido-admision-y-escape", title: "03 Encendido, admisión VRIS y sistema de escape V6", start: 37, end: 50, printedStart: "35", printedEnd: "48", printedConfidence: "verified" },
      { id: "04-gestion-electronica-pcm-y-fig60", title: "04 Control electrónico PCM, sensores y diagrama completo (Fig. 60)", start: 51, end: 64, printedStart: "49", printedEnd: "61", printedConfidence: "verified" },
      { id: "05-diagnostico-obd1-y-transmision", title: "05 Diagnóstico OBD-I STAR, DLC y transmisión", start: 65, end: 80, printedStart: "62", printedEnd: "77", printedConfidence: "verified" },
      { id: "06-carroceria-electricidad-y-mantenimiento", title: "06 Carrocería, electricidad, lubricantes y colofón", start: 81, end: 99, printedStart: "78", printedEnd: "legal_colophon", printedConfidence: "verified" },
    ];
  }

  const pageMap = await loadExistingPagesByNum(pagesDir);

  if (source.sourceId === "ford-workshop-es") {
    // Assign every physical page 1..1493 to its group/section bucket without gaps
    const pageGroupKey = new Array<string>(source.pageCount + 1);
    let lastSection = "00-01";
    for (let p = 1; p <= source.pageCount; p++) {
      if (p <= 10) {
        pageGroupKey[p] = "00-preliminares";
      } else if (p >= 1472 && p <= 1477) {
        pageGroupKey[p] = "19-glosario";
      } else if (p >= 1478) {
        pageGroupKey[p] = "20-indice-alfabetico";
      } else {
        const rec = pageMap.get(p);
        const match = rec?.printedPage.match(/^(\d{2}-\d{2}[A-Za-z]?)-/);
        if (match) {
          lastSection = match[1]!.toUpperCase();
        } else if (rec?.rawOcrTextPath) {
          // Inspect OCR edge text directly when conversion hasn't updated printedPage yet
          const rawTxt = fs.existsSync(rec.rawOcrTextPath)
            ? fs.readFileSync(rec.rawOcrTextPath, "utf8")
            : "";
          const edgeMatch = rawTxt.match(/\b(\d{2}-\d{2}[A-Za-z]?)-\d{1,3}\b/);
          if (edgeMatch) lastSection = edgeMatch[1]!.toUpperCase();
        }
        pageGroupKey[p] = lastSection;
      }
    }

    // Group contiguous pages sharing the same section prefix (merging tiny 1-2 page islands only if needed)
    const nodes: BlueprintNode[] = [];
    let runStart = 1;
    let curKey = pageGroupKey[1]!;

    const pushRun = (key: string, start: number, end: number) => {
      let id: string;
      let title: string;
      if (key === "00-preliminares") {
        id = "00-preliminares-e-indices";
        title = "00 Portada de grupos, índice general, legal e instrucciones";
      } else if (key === "19-glosario") {
        id = "19-glosario";
        title = "Glosario técnico oficial";
      } else if (key === "20-indice-alfabetico") {
        id = "20-indice-alfabetico";
        title = "Índice alfabético";
      } else {
        const grp = key.slice(0, 2);
        const grpLabel = WORKSHOP_GROUP_TITLES[grp] ?? `Grupo ${grp}`;
        id = `sec-${slugify(key)}`;
        title = `${grpLabel} · Sección ${key}`;
      }
      const pStartRec = pageMap.get(start);
      const pEndRec = pageMap.get(end);
      nodes.push({
        id,
        title,
        start,
        end,
        printedStart: pStartRec?.printedPage ?? "unknown",
        printedEnd: pEndRec?.printedPage ?? "unknown",
        printedConfidence:
          pStartRec?.printedPage && pStartRec.printedPage !== "unknown" ? "inferred" : "unknown",
      });
    };

    for (let p = 2; p <= source.pageCount; p++) {
      const k = pageGroupKey[p]!;
      if (k !== curKey) {
        pushRun(curKey, runStart, p - 1);
        runStart = p;
        curKey = k;
      }
    }
    pushRun(curKey, runStart, source.pageCount);

    // Ensure unique node IDs even if a manual returns temporarily to an earlier section tag
    const seenIds = new Map<string, number>();
    for (const node of nodes) {
      const count = (seenIds.get(node.id) ?? 0) + 1;
      seenIds.set(node.id, count);
      if (count > 1) {
        node.id = `${node.id}-part-${count}`;
      }
    }
    return nodes;
  }

  if (source.sourceId === "haynes") {
    const rawDir = path.join(path.dirname(pagesDir), "raw");
    const pageChapterKey = new Array<string>(source.pageCount + 1);
    let lastChap = "0";
    for (let p = 1; p <= source.pageCount; p++) {
      if (p <= 27) {
        pageChapterKey[p] = "0";
      } else if (p >= 336 && p <= 342) {
        pageChapterKey[p] = "IND";
      } else if (p === 343) {
        pageChapterKey[p] = "BACK";
      } else {
        const ocrTxtPath = path.join(rawDir, `p${padPageNumber(p)}.ocr.txt`);
        let headerChap: string | undefined;
        if (fs.existsSync(ocrTxtPath)) {
          const firstLines = (await fsp.readFile(ocrTxtPath, "utf8"))
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 3)
            .join(" ");
          const hdrMatch = firstLines.match(
            /(?<!See\s+)\bChapter\s*(\d{1,2})\s*(?:Part\s*([ABC]))?\b/i,
          );
          if (hdrMatch) {
            const candidate = `${hdrMatch[1]}${(hdrMatch[2] ?? "").toUpperCase()}`;
            if (Object.prototype.hasOwnProperty.call(HAYNES_CHAPTER_TITLES, candidate)) {
              headerChap = candidate;
            }
          }
        }
        const rec = pageMap.get(p);
        const match = rec?.printedPage.match(/^((?:0|1|2[ABC]|3|4|5|6|7[AB]|8|9|10|11|12))-\d+/i);
        const printedChap =
          match && Object.prototype.hasOwnProperty.call(HAYNES_CHAPTER_TITLES, match[1]!.toUpperCase())
            ? match[1]!.toUpperCase()
            : undefined;
        if (headerChap) {
          lastChap = headerChap;
        } else if (printedChap) {
          lastChap = printedChap;
        } else if (p >= 279 && p <= 335) {
          lastChap = "12-WIRING";
        }
        if (lastChap === "12" && p >= 279) {
          pageChapterKey[p] = "12-WIRING";
        } else {
          pageChapterKey[p] = lastChap;
        }
      }
    }

    const nodes: BlueprintNode[] = [];
    let runStart = 1;
    let curKey = pageChapterKey[1]!;
    const pushHaynes = (key: string, start: number, end: number) => {
      let id: string;
      let title: string;
      if (key === "IND") {
        id = "ch13-alphabetical-index";
        title = "Alphabetical Index (IND-1..IND-7)";
      } else if (key === "BACK") {
        id = "ch14-spark-plug-visual-guide";
        title = "Spark plug condition visual guide (back cover)";
      } else if (key === "12-WIRING") {
        id = "ch12b-wiring-diagrams";
        title = "Chapter 12 Wiring diagrams (12-23..12-79)";
      } else {
        id = `ch${key.toLowerCase().padStart(2, "0")}-${slugify(HAYNES_CHAPTER_TITLES[key] ?? key)}`;
        title = HAYNES_CHAPTER_TITLES[key] ?? `Chapter ${key}`;
      }
      const pStartRec = pageMap.get(start);
      const pEndRec = pageMap.get(end);
      nodes.push({
        id,
        title,
        start,
        end,
        printedStart: pStartRec?.printedPage ?? "unknown",
        printedEnd: pEndRec?.printedPage ?? "unknown",
        printedConfidence: "inferred",
      });
    };

    for (let p = 2; p <= source.pageCount; p++) {
      const k = pageChapterKey[p]!;
      if (k !== curKey) {
        pushHaynes(curKey, runStart, p - 1);
        runStart = p;
        curKey = k;
      }
    }
    pushHaynes(curKey, runStart, source.pageCount);

    const seenIds = new Map<string, number>();
    for (const node of nodes) {
      const count = (seenIds.get(node.id) ?? 0) + 1;
      seenIds.set(node.id, count);
      if (count > 1) {
        node.id = `${node.id}-part-${count}`;
      }
    }
    return nodes;
  }

  return [
    {
      id: "01-full-document",
      title: source.title,
      start: 1,
      end: source.pageCount,
      printedStart: "unknown",
      printedEnd: "unknown",
      printedConfidence: "unknown",
    },
  ];
}

export async function runSegmentation(
  options: StageSelectionOptions = {},
): Promise<StageRunSummary[]> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registry = await loadSourceRegistry(repoRoot);
  const inventory = await loadInventoryManifest(repoRoot);
  const sources = selectSources(registry, options.sourceIds);
  const toolFingerprint = await computeToolFingerprint(repoRoot, "segment");
  const summaries: StageRunSummary[] = [];

  for (const source of sources) {
    const startedAt = performance.now();
    const paths = getCorpusPaths(repoRoot, source.sourceId);
    const pdfPath = path.join(repoRoot, source.relativePath);
    const cp = await loadOrCreateCheckpoint({
      repoRoot,
      sourceId: source.sourceId,
      stage: "segment",
      sourceSha256: source.sha256,
      toolVersionFingerprint: toolFingerprint,
    });

    const isFull =
      Boolean(options.fullMode) ||
      (options.pages !== undefined && options.pages.length >= source.pageCount);

    const blueprints = isFull
      ? await buildFullBlueprintsForSource(source, paths.pagesDir)
      : PILOT_BLUEPRINTS[source.sourceId] ??
        (await buildFullBlueprintsForSource(source, paths.pagesDir));

    const filteredBlueprints = options.chapter
      ? blueprints.filter(
          (b) =>
            b.id.includes(options.chapter!) ||
            slugify(b.title).includes(slugify(options.chapter!)),
        )
      : blueprints;

    const invEntry = inventory?.sources.find((s) => s.sourceId === source.sourceId);
    const targetPages = new Set(
      isFull
        ? Array.from({ length: source.pageCount }, (_, i) => i + 1)
        : options.pages && options.pages.length > 0
          ? options.pages
          : invEntry?.pilotSamplePages.map((p) => p.page) ?? [],
    );

    const previousTree: DocumentTree | null = fs.existsSync(paths.structureJson)
      ? DocumentTreeSchema.parse(
          JSON.parse(await fsp.readFile(paths.structureJson, "utf8")),
        )
      : null;

    let processedItems = 0;
    let skippedCachedItems = 0;
    let failedItems = 0;

    const treeNodes: DocumentNodeInput[] = [];

    for (const node of blueprints) {
      if (options.signal?.aborted) break;

      const clampedStart = Math.max(1, Math.min(source.pageCount, node.start));
      const clampedEnd = Math.max(clampedStart, Math.min(source.pageCount, node.end));

      const intersectsTarget =
        filteredBlueprints.some((b) => b.id === node.id) &&
        (targetPages.size === 0 ||
          [...targetPages].some((p) => p >= clampedStart && p <= clampedEnd));

      const prevNode = previousTree?.nodes.find((n) => n.id === node.id);
      let segmentRelPath: string | undefined =
        prevNode?.segmentPdfPath &&
        fs.existsSync(path.join(repoRoot, prevNode.segmentPdfPath))
          ? prevNode.segmentPdfPath
          : undefined;

      if (intersectsTarget) {
        const segStart = isFull
          ? clampedStart
          : options.pages && options.pages.length > 0
            ? clampedStart
            : node.pilotSliceStart ?? clampedStart;
        const segEnd = isFull
          ? clampedEnd
          : options.pages && options.pages.length > 0
            ? clampedEnd
            : node.pilotSliceEnd ?? clampedEnd;
        const boundedStart = Math.max(1, Math.min(source.pageCount, segStart));
        const boundedEnd = Math.max(boundedStart, Math.min(source.pageCount, segEnd));

        const segFilename = `${node.id}.p${String(boundedStart).padStart(4, "0")}-${String(boundedEnd).padStart(4, "0")}.pdf`;
        const segAbs = path.join(paths.segmentsDir, segFilename);
        segmentRelPath = path.relative(repoRoot, segAbs).replace(/\\/g, "/");

        const itemHash = sha256Buffer(
          `${source.sha256}:segment:${node.id}:${boundedStart}-${boundedEnd}:${toolFingerprint}`,
        );

        if (
          shouldSkipCheckpointItem(cp, node.id, itemHash, repoRoot, Boolean(options.force))
        ) {
          skippedCachedItems++;
        } else if (!options.dryRun) {
          try {
            await qpdfExtractPageRange(pdfPath, boundedStart, boundedEnd, segAbs, {
              repoRoot,
              signal: options.signal,
            });
            markCheckpointItem(cp, node.id, "completed", itemHash, [segmentRelPath]);
            await saveCheckpoint(repoRoot, cp);
            processedItems++;
          } catch (err) {
            markCheckpointItem(
              cp,
              node.id,
              "failed",
              itemHash,
              [segmentRelPath],
              err instanceof Error ? err.message : String(err),
            );
            await saveCheckpoint(repoRoot, cp);
            failedItems++;
            throw err;
          }
        } else {
          processedItems++;
        }
      }

      treeNodes.push({
        id: node.id,
        title: node.title,
        level: 1,
        physicalPages: { start: clampedStart, end: clampedEnd },
        printedPages:
          node.printedStart === "unknown"
            ? "unknown"
            : {
                start: node.printedStart,
                end: node.printedEnd,
                confidence: node.printedConfidence,
              },
        ...(segmentRelPath ? { segmentPdfPath: segmentRelPath } : {}),
      });
    }

    const tree: DocumentTree = DocumentTreeSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      sourceId: source.sourceId,
      sourceUrn: source.sourceUrn,
      title: source.title,
      pageCount: source.pageCount,
      generatedAt: new Date().toISOString(),
      nodes: treeNodes,
    });

    if (!options.dryRun) {
      await writeJsonAtomic(paths.structureJson, tree);
    }

    summaries.push({
      stage: "segment",
      sourceId: source.sourceId,
      totalItems: filteredBlueprints.length,
      processedItems,
      skippedCachedItems,
      failedItems,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    });
  }

  return summaries;
}
