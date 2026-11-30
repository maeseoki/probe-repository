import fs from "node:fs";
import path from "node:path";
import {
  DocumentTreeSchema,
  SCHEMA_VERSION,
  slugify,
  type DocumentNodeInput,
  type DocumentTree,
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
  children?: BlueprintNode[];
}

const SOURCE_STRUCTURE_BLUEPRINTS: Record<string, BlueprintNode[]> = {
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
      title: "Chapter 3 General engine overhaul / cooling & heating",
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

function buildFallbackNodes(source: SourceRecord): BlueprintNode[] {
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
  const toolFingerprint = await computeToolFingerprint(repoRoot);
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

    const blueprints =
      SOURCE_STRUCTURE_BLUEPRINTS[source.sourceId] ?? buildFallbackNodes(source);
    const filteredBlueprints = options.chapter
      ? blueprints.filter(
          (b) =>
            b.id.includes(options.chapter!) ||
            slugify(b.title).includes(slugify(options.chapter!)),
        )
      : blueprints;

    const invEntry = inventory?.sources.find((s) => s.sourceId === source.sourceId);
    const pilotPages = new Set(
      (options.pages && options.pages.length > 0
        ? options.pages
        : invEntry?.pilotSamplePages.map((p) => p.page) ?? []),
    );

    const previousTree: DocumentTree | null = fs.existsSync(paths.structureJson)
      ? DocumentTreeSchema.parse(
          JSON.parse(await (await import("node:fs/promises")).default.readFile(paths.structureJson, "utf8")),
        )
      : null;

    let processedItems = 0;
    let skippedCachedItems = 0;
    let failedItems = 0;

    const treeNodes: DocumentNodeInput[] = [];

    for (const node of blueprints) {
      const clampedStart = Math.max(1, Math.min(source.pageCount, node.start));
      const clampedEnd = Math.max(clampedStart, Math.min(source.pageCount, node.end));

      // Extract bounded segment PDFs for chapters intersecting target pilot pages or selected chapter
      const intersectsTarget =
        filteredBlueprints.some((b) => b.id === node.id) &&
        (pilotPages.size === 0 ||
          [...pilotPages].some((p) => p >= clampedStart && p <= clampedEnd));

      const prevNode = previousTree?.nodes.find((n) => n.id === node.id);
      let segmentRelPath: string | undefined =
        prevNode?.segmentPdfPath &&
        fs.existsSync(path.join(repoRoot, prevNode.segmentPdfPath))
          ? prevNode.segmentPdfPath
          : undefined;
      if (intersectsTarget) {
        const segStart =
          options.pages && options.pages.length > 0
            ? clampedStart
            : node.pilotSliceStart ?? clampedStart;
        const segEnd =
          options.pages && options.pages.length > 0
            ? clampedEnd
            : node.pilotSliceEnd ?? clampedEnd;
        const boundedStart = Math.max(1, Math.min(source.pageCount, segStart));
        const boundedEnd = Math.max(boundedStart, Math.min(source.pageCount, segEnd));

        const segFilename = `${node.id}.p${String(boundedStart).padStart(4, "0")}-${String(boundedEnd).padStart(4, "0")}.pdf`;
        const segAbs = path.join(paths.segmentsDir, segFilename);
        segmentRelPath = path.relative(repoRoot, segAbs).replace(/\\/g, "/");

        const itemHash = sha256Buffer(
          `${source.sha256}:${node.id}:${boundedStart}-${boundedEnd}`,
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
