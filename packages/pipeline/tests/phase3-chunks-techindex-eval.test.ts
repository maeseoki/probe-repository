import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { QueryBenchmarkItemSchema, serializeMarkdownUnit } from "@probe/core";
import {
  TECHNICAL_DOMAINS,
  buildSemanticChunks,
  chunkUnit,
  computeOverridesDigestForPage,
  computeToolFingerprint,
  filterTechnicalRecordsForProfile,
  isVariantClean,
  loadExportProfilesConfig,
  loadOrCreateCheckpoint,
  loadTechnicalRecords,
  markCheckpointItem,
  refineChunkApplicability,
  runConversion,
  runExport,
  runFigures,
  runOcr,
  runQueryEvaluation,
  runValidation,
  saveCheckpoint,
  type SearchDoc,
} from "../src/index.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

describe("Phase 3 semantic chunks, 10-domain technical index & 20-query eval", () => {
  it("keeps Markdown tables unbroken across chunks and refines applicability boundaries", () => {
    const tableRows = Array.from({ length: 40 }, (_, i) => `| Pin ${i + 1} | ${i + 10} | verde | Señal ${i + 1} |`).join("\n");
    const longProse = "Verificación de circuito eléctrico en el Probe 2.5L V6 KL-DE. ".repeat(120);
    const body = [
      "## Diagnóstico KL-DE 2.5L V6",
      "",
      longProse,
      "",
      "| Conector PCM | Pin | Color | Finalidad |",
      "| --- | --- | --- | --- |",
      tableRows,
      "",
      "## Esquema 1998 and later (Mazda 626)",
      "",
      "Charging diagram 1998 and later models only (IG KEY 30A).",
      "",
    ].join("\n");

    const chunks = chunkUnit(
      {
        file: "corpus/haynes/sections/sample.md",
        corpusLayer: "corpus",
        route: "manuals/haynes/ch12/sample",
        webUrl: "/manuals/haynes/ch12/sample/",
        scope: "haynes",
        unitSlug: "sample",
        frontmatter: {
          schemaVersion: "1.0.0",
          id: "sec:haynes:sample",
          kind: "corpus_section",
          title: "Sample Multi-Variant Section",
          sourceId: "haynes",
          hierarchy: ["Chapter 12"],
          language: "en",
          physicalPages: { start: 1, end: 5 },
          applicability: {
            make: "Ford",
            model: "Probe",
            generation: "2G (1993-1997)",
            years: "unknown",
            engines: ["FS-DE 2.0L I4", "KL-DE 2.5L V6"],
            transmissions: ["unknown"],
            markets: ["US/Canada"],
          },
          extractionMethod: "ocr_tesseract",
          reviewStatus: "auto_extracted",
          publicationStatus: "private_only",
          figureIds: [],
          tableIds: [],
          provenance: [
            {
              sourceId: "haynes",
              edition: "No. 61042",
              physicalPages: { start: 1, end: 5 },
              printedPages: "unknown",
            },
          ],
          discrepancies: [],
          pendingQuestions: [],
          tags: [],
        },
        body,
      },
      new Map(),
      new Map(),
      new Map(),
    );

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    const tableChunk = chunks.find((c) => c.containsTable);
    expect(tableChunk).toBeDefined();
    expect(tableChunk!.bodyMarkdown).toContain("| Pin 1 |");
    expect(tableChunk!.bodyMarkdown).toContain("| Pin 40 |");
    expect(tableChunk!.applicability.engines).toEqual(["KL-DE 2.5L V6"]);

    const mazdaRefined = refineChunkApplicability(
      chunks[0]!.applicability,
      "Charging circuit 1998 and later models only",
      ["Mazda 626"],
    );
    expect(mazdaRefined.model).toBe("626");
    expect(mazdaRefined.years).toEqual({ from: 1998, to: 2001 });
  });

  it("keeps outer-pipeless GFM tables and long procedure blocks intact during chunking", () => {
    const pipelessRows = Array.from({ length: 35 }, (_, i) => `Pin ${i + 1} | C-${i + 10} | Rojo | Circuito ${i + 1}`).join("\n");
    const longStepContinuations = Array.from(
      { length: 18 },
      (_, i) => `   Verificación adicional ${i + 1}: mida la tensión entre terminal ${i + 1} del conector PCM y masa con el encendido en ON. `.repeat(6),
    ).join("\n");
    const body = [
      "## Diagnóstico paso a paso",
      "",
      `1. Desconecte el conector del sensor CKP en el motor 2.5L KL-DE.\n${longStepContinuations}`,
      "",
      "Terminal | Conector | Color | Función",
      "--- | --- | --- | ---",
      pipelessRows,
      "",
    ].join("\n");

    const chunks = chunkUnit(
      {
        file: "knowledge/diagnostics/pipeless-and-proc.md",
        corpusLayer: "knowledge",
        route: "diagnostics/pipeless-and-proc",
        webUrl: "/diagnostics/pipeless-and-proc/",
        scope: "diagnostics",
        unitSlug: "pipeless-and-proc",
        frontmatter: {
          schemaVersion: "1.0.0",
          id: "kb:diagnostics:pipeless-proc",
          kind: "knowledge_topic",
          title: "Pipeless Table and Long Procedure",
          domain: "diagnostics",
          language: "es",
          applicability: {
            make: "Ford",
            model: "Probe",
            generation: "2G (1993-1997)",
            years: { from: 1993, to: 1997 },
            engines: ["KL-DE 2.5L V6"],
            transmissions: ["unknown"],
            markets: ["Europe"],
          },
          extractionMethod: "manual_curation",
          reviewStatus: "agent_reviewed",
          verificationStatus: "agent_reviewed",
          publicationStatus: "public",
          figureIds: [],
          tableIds: [],
          provenance: [
            {
              sourceId: "haynes",
              edition: "No. 61042",
              physicalPages: { start: 10, end: 11 },
              printedPages: "unknown",
            },
          ],
          discrepancies: [],
          pendingQuestions: [],
          tags: [],
        },
        body,
      },
      new Map(),
      new Map(),
      new Map(),
    );

    const procChunk = chunks.find((c) => c.bodyMarkdown.includes("1. Desconecte el conector del sensor CKP"));
    expect(procChunk).toBeDefined();
    expect(procChunk!.bodyMarkdown).toContain("Verificación adicional 1:");
    expect(procChunk!.bodyMarkdown).toContain("Verificación adicional 18:");

    const tableChunk = chunks.find((c) => c.containsTable);
    expect(tableChunk).toBeDefined();
    expect(tableChunk!.bodyMarkdown).toContain("Pin 1 | C-10");
    expect(tableChunk!.bodyMarkdown).toContain("Pin 35 | C-44");
  });

  it("loads all 10 technical domains and strips private corpus and override assets in public profile", async () => {
    const { records, byDomain } = await loadTechnicalRecords({ repoRoot: REPO_ROOT });
    expect(records.length).toBeGreaterThanOrEqual(50);
    for (const domain of TECHNICAL_DOMAINS) {
      expect(byDomain.get(domain)!.length).toBeGreaterThan(0);
    }
    expect(records.some((r) => r.verificationStatus === "human_verified")).toBe(false);

    const cfg = await loadExportProfilesConfig(REPO_ROOT);
    const pubRecords = filterTechnicalRecordsForProfile(records, cfg.profiles.public!);
    const privRecords = filterTechnicalRecordsForProfile(records, cfg.profiles.private!);

    expect(pubRecords.length).toBe(records.length);
    for (const r of pubRecords) {
      expect(r.publicationStatus).toBe("public");
      for (const asset of r.evidenceAssets) {
        expect(asset.publicationStatus).toBe("public");
        expect(asset.relativePath.startsWith("corpus/")).toBe(false);
        expect(asset.relativePath.startsWith("overrides/")).toBe(false);
      }
    }
    expect(
      privRecords.some((r) => r.evidenceAssets.some((a) => a.relativePath.startsWith("corpus/"))),
    ).toBe(true);
  });

  it("validates 20-query benchmark and runs public/private exports without privacy leaks", async () => {
    const rawBench = JSON.parse(
      await fsp.readFile(path.join(REPO_ROOT, "benchmarks", "queries-v1.json"), "utf8"),
    ) as unknown[];
    expect(rawBench).toHaveLength(20);
    const parsedBench = rawBench.map((q) => QueryBenchmarkItemSchema.parse(q));
    expect(parsedBench.filter((q) => q.expectUnanswerableOrPartial)).toHaveLength(2);

    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p3-export-"));
    try {
      await fsp.mkdir(path.join(tmpRoot, "sources"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "knowledge", "diagnostics"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "knowledge", "_technical-index"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "sections"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "benchmarks"), { recursive: true });
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "registry.yaml"),
        path.join(tmpRoot, "sources", "registry.yaml"),
      );
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "export-profiles.yaml"),
        path.join(tmpRoot, "sources", "export-profiles.yaml"),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "knowledge", "diagnostics", "sample.md"),
        serializeMarkdownUnit(
          {
            schemaVersion: "1.0.0",
            id: "kb:diagnostics:sample",
            kind: "knowledge_topic",
            title: "DLC TEN-GND KL-DE",
            domain: "diagnostics",
            language: "es",
            applicability: {
              make: "Ford",
              model: "Probe",
              generation: "2G (1993-1997)",
              years: { from: 1993, to: 1994 },
              engines: ["KL-DE 2.5L V6"],
              transmissions: ["unknown"],
              markets: ["Europe"],
            },
            extractionMethod: "manual_curation",
            reviewStatus: "agent_reviewed",
            verificationStatus: "agent_reviewed",
            publicationStatus: "public",
            figureIds: [],
            tableIds: [],
            provenance: [
              {
                sourceId: "haynes",
                edition: "No. 61042",
                physicalPages: { start: 50, end: 50 },
                printedPages: "unknown",
              },
            ],
            discrepancies: [],
            pendingQuestions: [],
            tags: [],
          },
          "Puente TEN-GND para avance base 10 grados en V6 KL-DE 2.5L.\n",
        ),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "corpus", "haynes", "sections", "priv.md"),
        serializeMarkdownUnit(
          {
            schemaVersion: "1.0.0",
            id: "sec:haynes:priv",
            kind: "corpus_section",
            title: "Private Manual Section",
            sourceId: "haynes",
            hierarchy: ["Chapter 1"],
            language: "en",
            physicalPages: { start: 1, end: 2 },
            applicability: {
              make: "Ford",
              model: "Probe",
              generation: "2G (1993-1997)",
              years: "unknown",
              engines: ["KL-DE 2.5L V6"],
              transmissions: ["unknown"],
              markets: ["US/Canada"],
            },
            extractionMethod: "ocr_tesseract",
            reviewStatus: "auto_extracted",
            publicationStatus: "private_only",
            figureIds: [],
            tableIds: [],
            provenance: [
              {
                sourceId: "haynes",
                edition: "No. 61042",
                physicalPages: { start: 1, end: 2 },
                printedPages: "unknown",
              },
            ],
            discrepancies: [],
            pendingQuestions: [],
            tags: [],
          },
          "Private copyrighted body.\n",
        ),
      );

      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "pages"), { recursive: true });
      await fsp.writeFile(
        path.join(tmpRoot, "overrides", "haynes", "pages", "p0050.override.json"),
        JSON.stringify({ dummy: "private-ocr-payload" }),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "knowledge", "_technical-index", "diagnostic_connector.yaml"),
        `- schemaVersion: "1.0.0"
  recordId: "tech:diagnostic_connector:dlc-test"
  domain: "diagnostic_connector"
  title: "DLC TEN-GND Test"
  summary: "Puente TEN-GND 2.5L KL-DE."
  codeOrIdentifier: "TEN-GND"
  componentName: "DLC"
  system: "OBD-I"
  values: []
  symptoms: []
  diagnosticProcedure: []
  applicability:
    make: "Ford"
    model: "Probe"
    generation: "2G (1993-1997)"
    years: { from: 1993, to: 1994 }
    engines: ["KL-DE 2.5L V6"]
    transmissions: ["unknown"]
    markets: ["Europe"]
  variantScope: "cross_year_93_94_conditional"
  discrepancies: []
  uncertainties: ["Requiere comprobación en mazo real."]
  provenance:
    - sourceId: "haynes"
      edition: "No. 61042"
      physicalPages: { start: 50, end: 50 }
      printedPages: "unknown"
  evidenceAssets:
    - kind: "page"
      sourceId: "haynes"
      physicalPage: 50
      relativePath: "corpus/haynes/pages/p0050.master.png"
      publicationStatus: "private_only"
    - kind: "override"
      sourceId: "haynes"
      physicalPage: 50
      relativePath: "overrides/haynes/pages/p0050.override.json"
      publicationStatus: "private_only"
  verificationStatus: "agent_reviewed"
  publicationStatus: "public"
  tags: ["ten", "gnd"]
`,
      );

      const pubOut = path.join(tmpRoot, "out-pub");
      const pubRes = await runExport({ repoRoot: tmpRoot, profile: "public", outDir: pubOut });
      expect(pubRes.chunkCount).toBe(1);
      expect(pubRes.technicalRecordCount).toBe(1);
      expect(fs.existsSync(path.join(pubOut, "md", "chunks", "manuals"))).toBe(false);
      expect(fs.existsSync(path.join(pubOut, "overrides"))).toBe(false);
      const techJsonl = await fsp.readFile(
        path.join(pubOut, "index", "technical", "diagnostic_connector.jsonl"),
        "utf8",
      );
      expect(techJsonl).not.toContain("corpus/");
      expect(techJsonl).not.toContain("overrides/");

      const privOut = path.join(tmpRoot, "out-priv");
      await runExport({ repoRoot: tmpRoot, profile: "private", outDir: privOut });
      expect(
        fs.existsSync(path.join(privOut, "overrides", "haynes", "pages", "p0050.override.json")),
      ).toBe(true);
      const privTechJsonl = await fsp.readFile(
        path.join(privOut, "index", "technical", "diagnostic_connector.jsonl"),
        "utf8",
      );
      expect(privTechJsonl).toContain("overrides/");

      await fsp.writeFile(
        path.join(tmpRoot, "benchmarks", "queries-v1.json"),
        JSON.stringify([
          {
            schemaVersion: "1.0.0",
            id: "q01-test-ten-gnd",
            category: "diagnostic_connector",
            language: "es",
            query: "Puente TEN GND KL-DE",
            applicabilityTarget: { years: ["1993"], engines: ["KL-DE 2.5L V6"] },
            expectedDomains: ["diagnostic_connector", "diagnostics"],
            expectedKeywords: ["TEN", "GND", "KL-DE"],
            expectedSourceIds: ["haynes"],
            expectedPagesOrIds: ["tech:diagnostic_connector:dlc-test", "kb:diagnostics:sample"],
            expectUnanswerableOrPartial: false,
          },
        ]),
      );

      const evalRes = await runQueryEvaluation({ repoRoot: tmpRoot });
      expect(evalRes.report.modes.hybrid_technical_plus_chunks.hitAt1).toBe(1);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("rejects Markdown units claiming human_verified without a human-signed override", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p3-human-guard-"));
    try {
      await fsp.mkdir(path.join(tmpRoot, "sources"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "knowledge", "diagnostics"), { recursive: true });
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "registry.yaml"),
        path.join(tmpRoot, "sources", "registry.yaml"),
      );
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "export-profiles.yaml"),
        path.join(tmpRoot, "sources", "export-profiles.yaml"),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "knowledge", "diagnostics", "claimed-human.md"),
        serializeMarkdownUnit(
          {
            schemaVersion: "1.0.0",
            id: "kb:diagnostics:claimed-human",
            kind: "knowledge_topic",
            title: "Improper Human Verified Claim",
            domain: "diagnostics",
            language: "es",
            applicability: {
              make: "Ford",
              model: "Probe",
              generation: "2G (1993-1997)",
              years: { from: 1993, to: 1997 },
              engines: ["KL-DE 2.5L V6"],
              transmissions: ["unknown"],
              markets: ["Europe"],
            },
            extractionMethod: "manual_curation",
            reviewStatus: "human_verified",
            verificationStatus: "human_verified",
            publicationStatus: "public",
            figureIds: [],
            tableIds: [],
            provenance: [
              {
                sourceId: "haynes",
                edition: "No. 61042",
                physicalPages: { start: 50, end: 50 },
                printedPages: "unknown",
              },
            ],
            discrepancies: [],
            pendingQuestions: [],
            tags: [],
          },
          "Contenido sin firma humana.\n",
        ),
      );

      const valRes = await runValidation({ repoRoot: tmpRoot });
      expect(valRes.ok).toBe(false);
      expect(
        valRes.errors.some(
          (e) => e.file.includes("claimed-human.md") && e.message.includes("human_verified"),
        ),
      ).toBe(true);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("keeps GFM tables with a pipe-free single-cell row intact and preserves precise applicability bounds", () => {
    const mixedPipeRows = Array.from({ length: 35 }, (_, i) =>
      i === 17 ? "Single cell row 18 without pipe" : `Pin ${i + 1} | C-${i + 10} | verde`,
    ).join("\n");
    const tableBody = [
      "## Tabla GFM con fila de celda única",
      "",
      "Terminal | Conector | Color",
      "--- | --- | ---",
      mixedPipeRows,
      "",
    ].join("\n");

    const chunks = chunkUnit(
      {
        file: "knowledge/diagnostics/gfm-single-cell.md",
        corpusLayer: "knowledge",
        route: "diagnostics/gfm-single-cell",
        webUrl: "/diagnostics/gfm-single-cell/",
        scope: "diagnostics",
        unitSlug: "gfm-single-cell",
        frontmatter: {
          schemaVersion: "1.0.0",
          id: "kb:diagnostics:gfm-single-cell",
          kind: "knowledge_topic",
          title: "GFM Single Cell Table",
          domain: "diagnostics",
          language: "en",
          applicability: {
            make: "Ford",
            model: "Probe",
            generation: "2G (1993-1997)",
            years: { from: 1993, to: 1997 },
            engines: ["KL-DE 2.5L V6"],
            transmissions: ["unknown"],
            markets: ["US/Canada"],
          },
          extractionMethod: "manual_curation",
          reviewStatus: "agent_reviewed",
          verificationStatus: "agent_reviewed",
          publicationStatus: "public",
          figureIds: [],
          tableIds: [],
          provenance: [
            {
              sourceId: "haynes",
              edition: "No. 61042",
              physicalPages: { start: 10, end: 11 },
              printedPages: "unknown",
            },
          ],
          discrepancies: [],
          pendingQuestions: [],
          tags: [],
        },
        body: tableBody,
      },
      new Map(),
      new Map(),
      new Map(),
    );

    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.containsTable).toBe(true);
    expect(chunks[0]!.bodyMarkdown).toContain("Pin 1 | C-10 | verde");
    expect(chunks[0]!.bodyMarkdown).toContain("Single cell row 18 without pipe");
    expect(chunks[0]!.bodyMarkdown).toContain("Pin 35 | C-44 | verde");

    const fordSec0303b = refineChunkApplicability(
      {
        make: "Ford",
        model: "Probe",
        generation: "2G (1993-1997)",
        years: { from: 1993, to: 1994 },
        engines: ["FS-DE 2.0L I4", "KL-DE 2.5L V6"],
        transmissions: ["G25M-R 5MT"],
        markets: ["Europe", "Spain/ES"],
      },
      "Ford Probe Motor 2,5L. No aplica al motor 2,0L ni especifica equivalencias Mazda 626/MX-6 en esta página.",
      ["Grupo 03 Motor · Sección 03-03B", "PA18480-D"],
    );
    expect(fordSec0303b.make).toBe("Ford");
    expect(fordSec0303b.model).toBe("Probe");
    expect(fordSec0303b.engines).toEqual(["KL-DE 2.5L V6"]);

    const haynes2cMixed = refineChunkApplicability(
      {
        make: "Ford",
        model: "Probe / MX-6",
        generation: "2G (1993-1997)",
        years: { from: 1993, to: 1997 },
        engines: ["FS-DE 2.0L I4", "KL-DE 2.5L V6"],
        transmissions: ["G25M-R 5MT", "F4A-EL 4AT", "CD4E 4AT"],
        markets: ["US/Canada"],
        notes: "cubre Ford Probe 1993-1997, Mazda MX-6 1993-1997 y Mazda 626 1993-2001",
      },
      "Lifter diameter | 1.1795 inch\nValve clearance (engine cold, 1998 and later only) | 0.0097 inch",
      ["Chapter 2 Part C General engine overhaul procedures", "V6 engine: Camshafts and lifters"],
    );
    expect(haynes2cMixed.model).toBe("Probe / MX-6 / 626");
    expect(haynes2cMixed.years).toEqual({ from: 1993, to: 2001 });
    expect(haynes2cMixed.engines).toEqual(["KL-DE 2.5L V6"]);

    const haynesCh12Airbag = refineChunkApplicability(
      {
        make: "Ford",
        model: "Probe / MX-6",
        generation: "2G (1993-1997)",
        years: { from: 1993, to: 1997 },
        engines: ["FS-DE 2.0L I4", "KL-DE 2.5L V6"],
        transmissions: ["unknown"],
        markets: ["US/Canada"],
      },
      "28.2 The airbag diagnostic module is mounted on top of the tunnel on 1995 and later models - on earlier models, under the dashboard.",
      ["Chapter 12 Chassis electrical system"],
    );
    expect(haynesCh12Airbag.years).toEqual({ from: 1993, to: 1997 });
  });

  it("rejects incompatible model, market and uncertainty-exempted cross-variant pairs in isVariantClean", () => {
    const baseDoc: SearchDoc = {
      id: "doc:test",
      kind: "technical",
      title: "Test doc",
      searchHeader: "Test",
      body: "Body",
      tokens: ["test"],
      headerTokens: new Set(["test"]),
      tokenEstimate: 10,
      sourceIds: ["ford-workshop-es"],
      engines: ["KL-DE 2.5L V6"],
      transmissions: ["G25M-R 5MT"],
      markets: ["Europe"],
      model: "Probe",
      years: { from: 1993, to: 1994 },
      hasUncertaintiesOrDiscrepancies: true,
    };

    const q626Only = QueryBenchmarkItemSchema.parse({
      id: "q99-mazda-626-only",
      category: "sensor_actuator",
      language: "es",
      query: "Interruptor elevalunas Mazda 626 24.12c",
      applicabilityTarget: { years: ["1993"], engines: ["KL-DE 2.5L V6"] },
      expectedDomains: ["sensor_actuator"],
      expectedKeywords: ["626"],
      expectedSourceIds: ["haynes"],
      expectedPagesOrIds: ["doc:test"],
      expectUnanswerableOrPartial: false,
    });
    expect(isVariantClean(baseDoc, q626Only)).toBe(false);

    const qMx6Only = QueryBenchmarkItemSchema.parse({
      id: "q98-mx6-only",
      category: "sensor_actuator",
      language: "es",
      query: "Esquema MX-6 1994",
      applicabilityTarget: { years: ["1994"], engines: ["KL-DE 2.5L V6"] },
      expectedDomains: ["sensor_actuator"],
      expectedKeywords: ["MX-6"],
      expectedSourceIds: ["haynes"],
      expectedPagesOrIds: ["doc:test"],
      expectUnanswerableOrPartial: false,
    });
    expect(isVariantClean({ ...baseDoc, model: "626" }, qMx6Only)).toBe(false);

    const qUsdmBoundary = QueryBenchmarkItemSchema.parse({
      id: "q97-usdm-boundary",
      category: "diagnostic_connector",
      language: "es",
      query: "Pinout USDM Probe 1993",
      applicabilityTarget: { years: ["1993"], engines: ["KL-DE 2.5L V6"] },
      expectedDomains: ["diagnostic_connector"],
      expectedKeywords: ["USDM"],
      expectedSourceIds: ["haynes"],
      expectedPagesOrIds: ["doc:test"],
      expectUnanswerableOrPartial: true,
    });
    expect(isVariantClean(baseDoc, qUsdmBoundary)).toBe(false);
  });

  it("rejects mismatched targetKind/targetId overrides attempting to authorize human_verified across pages, tables, figures, markdown and specs", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p3-m01-binding-"));
    try {
      await fsp.mkdir(path.join(tmpRoot, "sources"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "pages"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "figures"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "tables"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "tables"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "figures"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "knowledge", "diagnostics"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "knowledge", "_technical-index"), { recursive: true });

      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "registry.yaml"),
        path.join(tmpRoot, "sources", "registry.yaml"),
      );
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "export-profiles.yaml"),
        path.join(tmpRoot, "sources", "export-profiles.yaml"),
      );

      const dummyBytes = Buffer.from("png-placeholder");
      const dummySha = crypto.createHash("sha256").update(dummyBytes).digest("hex");
      const dummyPagePath = "corpus/haynes/pages/p0004.png";
      const dummyFigPath = "corpus/haynes/figures/fig_haynes_p0004-01.png";
      await fsp.writeFile(path.join(tmpRoot, dummyPagePath), dummyBytes);
      await fsp.writeFile(path.join(tmpRoot, dummyFigPath), dummyBytes);

      const otherTableOverride = {
        schemaVersion: "1.0.0",
        overrideId: "ovr:haynes:p0005",
        targetKind: "table",
        targetId: "tbl:haynes:p0005-01",
        sourceId: "haynes",
        physicalPage: 5,
        suppress: false,
        reviewer: {
          id: "reviewer-1",
          reviewerType: "human",
          timestamp: "2026-12-01T00:00:00Z",
        },
        validationStatus: "human_verified",
        visualEvidence: [dummyPagePath],
        originalExtractedContent: {},
        correctedContent: { reviewStatus: "human_verified" },
        correctionReason: "Synthetic foreign table sign-off",
      };
      const otherOvRel = "overrides/haynes/tables/tbl_haynes_p0005-01.override.json";
      await fsp.writeFile(path.join(tmpRoot, otherOvRel), JSON.stringify(otherTableOverride));
      await fsp.writeFile(
        path.join(tmpRoot, "overrides/haynes/figures/fig_haynes_p0004-01.override.json"),
        JSON.stringify({ ...otherTableOverride, overrideId: "ovr:haynes:p0004" }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "overrides/haynes/tables/wrong-kind-for-md.override.json"),
        JSON.stringify({
          ...otherTableOverride,
          overrideId: "ovr:haynes:p0006",
          targetKind: "table",
          targetId: "kb:diagnostics:claimed-human",
          physicalPage: 6,
        }),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/pages/p0004.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          pageId: "page:haynes:p0004",
          sourceId: "haynes",
          physicalPage: 4,
          printedPage: "4",
          printedPageConfidence: "verified",
          contentType: "scanned_text",
          extractionMethod: "ocr_tesseract",
          ocrRequired: true,
          textLength: 100,
          figureIds: ["fig:haynes:p0004-01"],
          tableIds: ["tbl:haynes:p0004-01"],
          reviewStatus: "human_verified",
          verificationStatus: "human_verified",
          overrideApplied: otherOvRel,
        }),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/figures/fig_haynes_p0004-01.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          figureId: "fig:haynes:p0004-01",
          sourceId: "haynes",
          physicalPage: 4,
          printedPage: "4",
          title: "Fig 4",
          figureKind: "photograph",
          crop: {
            coordinateSystem: "pixel_top_left",
            pageWidthPx: 100,
            pageHeightPx: 100,
            x: 0,
            y: 0,
            width: 50,
            height: 50,
          },
          extractionMode: "page_region_render",
          masterAsset: {
            path: dummyFigPath,
            format: "png",
            lossless: true,
            widthPx: 50,
            heightPx: 50,
            sizeBytes: dummyBytes.length,
            sha256: dummySha,
          },
          webAsset: {
            path: dummyFigPath,
            format: "png",
            lossless: true,
            widthPx: 50,
            heightPx: 50,
            sizeBytes: dummyBytes.length,
            sha256: dummySha,
          },
          legibilityReview: "human_verified",
          verificationStatus: "human_verified",
        }),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/tables/tbl_haynes_p0004-01.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          tableId: "tbl:haynes:p0004-01",
          sourceId: "haynes",
          physicalPage: 4,
          printedPage: "4",
          title: "Table 4",
          visualReferenceFigureId: "fig:haynes:p0004-01",
          columns: ["A", "B"],
          rows: [["1", "2"]],
          extractionMethod: "ocr_tesseract",
          reviewStatus: "human_verified",
          verificationStatus: "human_verified",
          overrideApplied: otherOvRel,
        }),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "knowledge/diagnostics/claimed-human.md"),
        serializeMarkdownUnit(
          {
            schemaVersion: "1.0.0",
            id: "kb:diagnostics:claimed-human",
            kind: "knowledge_topic",
            title: "Mismatched Override Kind Claim",
            domain: "diagnostics",
            language: "es",
            applicability: {
              make: "Ford",
              model: "Probe",
              generation: "2G (1993-1997)",
              years: { from: 1993, to: 1997 },
              engines: ["KL-DE 2.5L V6"],
              transmissions: ["unknown"],
              markets: ["Europe"],
            },
            extractionMethod: "manual_curation",
            reviewStatus: "human_verified",
            verificationStatus: "human_verified",
            publicationStatus: "public",
            figureIds: [],
            tableIds: [],
            provenance: [
              {
                sourceId: "haynes",
                edition: "No. 61042",
                physicalPages: { start: 50, end: 50 },
                printedPages: "unknown",
              },
            ],
            discrepancies: [],
            pendingQuestions: [],
            tags: [],
          },
          "Contenido con override de targetKind distinto.\n",
        ),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "knowledge/_technical-index/diagnostic_connector.yaml"),
        `- schemaVersion: "1.0.0"
  recordId: "tech:diagnostic_connector:dlc-forged"
  domain: "diagnostic_connector"
  title: "Forged Spec Human Verified"
  summary: "Registro con human_verified sin override spec."
  componentName: "DLC"
  system: "OBD-I"
  applicability:
    make: "Ford"
    model: "Probe"
    generation: "2G (1993-1997)"
    years: { from: 1993, to: 1994 }
    engines: ["KL-DE 2.5L V6"]
    transmissions: ["unknown"]
    markets: ["Europe"]
  variantScope: "cross_year_93_94_conditional"
  provenance:
    - sourceId: "haynes"
      edition: "No. 61042"
      physicalPages: { start: 50, end: 50 }
      printedPages: "unknown"
  evidenceAssets: []
  verificationStatus: "human_verified"
  publicationStatus: "public"
`,
      );

      const valRes = await runValidation({ repoRoot: tmpRoot });
      expect(valRes.ok).toBe(false);
      expect(valRes.errors.some((e) => e.message.includes("PageRecord claims human_verified"))).toBe(true);
      expect(valRes.errors.some((e) => e.message.includes("TableRecord claims human_verified"))).toBe(true);
      expect(valRes.errors.some((e) => e.message.includes("FigureRecord claims human_verified"))).toBe(true);
      expect(valRes.errors.some((e) => e.message.includes("Markdown unit 'kb:diagnostics:claimed-human' claims human_verified"))).toBe(true);
      expect(valRes.errors.some((e) => e.message.includes("TechnicalRecord claims human_verified"))).toBe(true);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("rejects disputed cross-checks with human primary reviewer and rejects Markdown page/source provenance mismatches", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p3-m01-disputed-"));
    try {
      await fsp.mkdir(path.join(tmpRoot, "sources"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "pages"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "figures"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "tables"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "pages"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "tables"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "figures"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "sections"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "specs"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "ford-training-es", "sections"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "knowledge", "diagnostics"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "knowledge", "_technical-index"), { recursive: true });

      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "registry.yaml"),
        path.join(tmpRoot, "sources", "registry.yaml"),
      );
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "export-profiles.yaml"),
        path.join(tmpRoot, "sources", "export-profiles.yaml"),
      );

      const dummyBytes = Buffer.from("png-placeholder");
      const dummySha = crypto.createHash("sha256").update(dummyBytes).digest("hex");
      const dummyPagePath = "corpus/haynes/pages/p0004.png";
      const dummyFigPath = "corpus/haynes/figures/fig_haynes_p0004-01.png";
      await fsp.writeFile(path.join(tmpRoot, dummyPagePath), dummyBytes);
      await fsp.writeFile(path.join(tmpRoot, dummyFigPath), dummyBytes);

      const disputedHumanOv = (targetKind: "page" | "table" | "figure" | "section" | "spec", targetId: string) => ({
        schemaVersion: "1.0.0",
        overrideId: `ovr:haynes:${targetKind}-p0004`,
        targetKind,
        targetId,
        sourceId: "haynes",
        physicalPage: 4,
        suppress: false,
        reviewer: { id: "human-1", reviewerType: "human", timestamp: "2026-12-01T00:00:00Z" },
        crossCheck: {
          checkedBy: "sol",
          reviewerType: "multimodal_agent",
          agreement: "disputed",
          timestamp: "2026-12-01T00:05:00Z",
        },
        validationStatus: "human_verified",
        visualEvidence: [dummyPagePath],
        originalExtractedContent: {},
        correctedContent: { reviewStatus: "human_verified" },
        correctionReason: "Human review disputed in cross-check",
      });

      const pageOvRel = "overrides/haynes/pages/p0004.override.json";
      const tableOvRel = "overrides/haynes/tables/tbl_haynes_p0004-01.override.json";
      const figOvRel = "overrides/haynes/figures/fig_haynes_p0004-01.override.json";
      const secOvRel = "overrides/haynes/sections/sec-disputed.override.json";
      const specOvRel = "overrides/haynes/specs/spec-disputed.override.json";

      await fsp.writeFile(path.join(tmpRoot, pageOvRel), JSON.stringify(disputedHumanOv("page", "page:haynes:p0004")));
      await fsp.writeFile(path.join(tmpRoot, tableOvRel), JSON.stringify(disputedHumanOv("table", "tbl:haynes:p0004-01")));
      await fsp.writeFile(path.join(tmpRoot, figOvRel), JSON.stringify(disputedHumanOv("figure", "fig:haynes:p0004-01")));
      await fsp.writeFile(path.join(tmpRoot, secOvRel), JSON.stringify(disputedHumanOv("section", "kb:diagnostics:disputed-sec")));
      await fsp.writeFile(path.join(tmpRoot, specOvRel), JSON.stringify(disputedHumanOv("spec", "tech:diagnostic_connector:dlc-disputed")));

      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/pages/p0004.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          pageId: "page:haynes:p0004",
          sourceId: "haynes",
          physicalPage: 4,
          printedPage: "4",
          printedPageConfidence: "verified",
          contentType: "scanned_text",
          extractionMethod: "ocr_tesseract",
          ocrRequired: true,
          textLength: 100,
          figureIds: ["fig:haynes:p0004-01"],
          tableIds: ["tbl:haynes:p0004-01"],
          reviewStatus: "human_verified",
          verificationStatus: "human_verified",
          overrideApplied: pageOvRel,
        }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/figures/fig_haynes_p0004-01.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          figureId: "fig:haynes:p0004-01",
          sourceId: "haynes",
          physicalPage: 4,
          printedPage: "4",
          title: "Fig 4",
          figureKind: "photograph",
          crop: { coordinateSystem: "pixel_top_left", pageWidthPx: 100, pageHeightPx: 100, x: 0, y: 0, width: 50, height: 50 },
          extractionMode: "page_region_render",
          masterAsset: { path: dummyFigPath, format: "png", lossless: true, widthPx: 50, heightPx: 50, sizeBytes: dummyBytes.length, sha256: dummySha },
          webAsset: { path: dummyFigPath, format: "png", lossless: true, widthPx: 50, heightPx: 50, sizeBytes: dummyBytes.length, sha256: dummySha },
          legibilityReview: "human_verified",
          verificationStatus: "human_verified",
        }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/tables/tbl_haynes_p0004-01.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          tableId: "tbl:haynes:p0004-01",
          sourceId: "haynes",
          physicalPage: 4,
          printedPage: "4",
          title: "Table 4",
          visualReferenceFigureId: "fig:haynes:p0004-01",
          columns: ["A", "B"],
          rows: [["1", "2"]],
          extractionMethod: "ocr_tesseract",
          reviewStatus: "human_verified",
          verificationStatus: "human_verified",
          overrideApplied: tableOvRel,
        }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "knowledge/diagnostics/disputed-sec.md"),
        serializeMarkdownUnit(
          {
            schemaVersion: "1.0.0",
            id: "kb:diagnostics:disputed-sec",
            kind: "knowledge_topic",
            title: "Disputed Section",
            domain: "diagnostics",
            language: "es",
            applicability: { make: "Ford", model: "Probe", generation: "2G (1993-1997)", years: { from: 1993, to: 1997 }, engines: ["KL-DE 2.5L V6"], transmissions: ["unknown"], markets: ["Europe"] },
            extractionMethod: "manual_curation",
            reviewStatus: "human_verified",
            verificationStatus: "human_verified",
            publicationStatus: "public",
            figureIds: [],
            tableIds: [],
            provenance: [{ sourceId: "haynes", edition: "No. 61042", physicalPages: { start: 4, end: 4 }, printedPages: "unknown" }],
            discrepancies: [],
            pendingQuestions: [],
            tags: [],
          },
          "Disputed section body.\n",
        ),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "knowledge/_technical-index/diagnostic_connector.yaml"),
        `- schemaVersion: "1.0.0"
  recordId: "tech:diagnostic_connector:dlc-disputed"
  domain: "diagnostic_connector"
  title: "Disputed Spec"
  summary: "Registro disputado."
  componentName: "DLC"
  system: "OBD-I"
  applicability:
    make: "Ford"
    model: "Probe"
    generation: "2G (1993-1997)"
    years: { from: 1993, to: 1994 }
    engines: ["KL-DE 2.5L V6"]
    transmissions: ["unknown"]
    markets: ["Europe"]
  variantScope: "cross_year_93_94_conditional"
  provenance:
    - sourceId: "haynes"
      edition: "No. 61042"
      physicalPages: { start: 4, end: 4 }
      printedPages: "unknown"
  evidenceAssets: []
  verificationStatus: "human_verified"
  publicationStatus: "public"
`,
      );

      // Markdown provenance boundary test: missing top-level sourceId + wrong physicalPage / wrong sourceId
      await fsp.writeFile(
        path.join(tmpRoot, "overrides/haynes/sections/wrong-page.override.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:p0051",
          targetKind: "section",
          targetId: "kb:diagnostics:prov-mismatch",
          sourceId: "haynes",
          physicalPage: 51,
          suppress: false,
          reviewer: { id: "human-1", reviewerType: "human", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "human_verified",
          visualEvidence: [dummyPagePath],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "human_verified" },
          correctionReason: "Wrong physical page 51 for provenance 50..50",
        }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "overrides/ford-training-es/sections/wrong-source.override.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:ford-training-es:p0050",
          targetKind: "section",
          targetId: "kb:diagnostics:prov-mismatch",
          sourceId: "ford-training-es",
          physicalPage: 50,
          suppress: false,
          reviewer: { id: "human-1", reviewerType: "human", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "human_verified",
          visualEvidence: [dummyPagePath],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "human_verified" },
          correctionReason: "Wrong sourceId ford-training-es vs haynes provenance",
        }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "knowledge/diagnostics/prov-mismatch.md"),
        serializeMarkdownUnit(
          {
            schemaVersion: "1.0.0",
            id: "kb:diagnostics:prov-mismatch",
            kind: "knowledge_topic",
            title: "Provenance Mismatch Section",
            domain: "diagnostics",
            language: "es",
            applicability: { make: "Ford", model: "Probe", generation: "2G (1993-1997)", years: { from: 1993, to: 1997 }, engines: ["KL-DE 2.5L V6"], transmissions: ["unknown"], markets: ["Europe"] },
            extractionMethod: "manual_curation",
            reviewStatus: "human_verified",
            verificationStatus: "human_verified",
            publicationStatus: "public",
            figureIds: [],
            tableIds: [],
            provenance: [{ sourceId: "haynes", edition: "No. 61042", physicalPages: { start: 50, end: 50 }, printedPages: "unknown" }],
            discrepancies: [],
            pendingQuestions: [],
            tags: [],
          },
          "Provenance mismatch body.\n",
        ),
      );

      const res = await runValidation({ repoRoot: tmpRoot });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.message.includes("PageRecord claims human_verified"))).toBe(true);
      expect(res.errors.some((e) => e.message.includes("TableRecord claims human_verified"))).toBe(true);
      expect(res.errors.some((e) => e.message.includes("FigureRecord claims human_verified"))).toBe(true);
      expect(res.errors.some((e) => e.message.includes("Markdown unit 'kb:diagnostics:disputed-sec' claims human_verified"))).toBe(true);
      expect(res.errors.some((e) => e.message.includes("TechnicalRecord claims human_verified"))).toBe(true);
      expect(res.errors.some((e) => e.message.includes("Markdown unit 'kb:diagnostics:prov-mismatch' claims human_verified"))).toBe(true);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("rejects unsigned human_verified table, figure, and page records even when followed by a zz-copy.json duplicate ID", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p3-m01-dup-zz-"));
    try {
      await fsp.mkdir(path.join(tmpRoot, "sources"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "pages"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "figures"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "tables"), { recursive: true });

      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "registry.yaml"),
        path.join(tmpRoot, "sources", "registry.yaml"),
      );
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "export-profiles.yaml"),
        path.join(tmpRoot, "sources", "export-profiles.yaml"),
      );

      const dummyBytes = Buffer.from("png-placeholder");
      const dummySha = crypto.createHash("sha256").update(dummyBytes).digest("hex");
      const dummyFigPath = "corpus/haynes/figures/fig_haynes_p0004-01.png";
      await fsp.writeFile(path.join(tmpRoot, dummyFigPath), dummyBytes);

      const unsignedPage = {
        schemaVersion: "1.0.0",
        pageId: "page:haynes:p0004",
        sourceId: "haynes",
        physicalPage: 4,
        printedPage: "4",
        printedPageConfidence: "verified",
        contentType: "scanned_text",
        extractionMethod: "ocr_tesseract",
        ocrRequired: true,
        textLength: 100,
        figureIds: ["fig:haynes:p0004-01"],
        tableIds: ["tbl:haynes:p0004-01"],
        reviewStatus: "human_verified",
        verificationStatus: "human_verified",
      };
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/pages/p0004.json"),
        JSON.stringify(unsignedPage),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/pages/zz-copy.json"),
        JSON.stringify({ ...unsignedPage, reviewStatus: "auto_extracted", verificationStatus: "unverified" }),
      );

      const unsignedFig = {
        schemaVersion: "1.0.0",
        figureId: "fig:haynes:p0004-01",
        sourceId: "haynes",
        physicalPage: 4,
        printedPage: "4",
        title: "Fig 4",
        figureKind: "photograph",
        crop: { coordinateSystem: "pixel_top_left", pageWidthPx: 100, pageHeightPx: 100, x: 0, y: 0, width: 50, height: 50 },
        extractionMode: "page_region_render",
        masterAsset: { path: dummyFigPath, format: "png", lossless: true, widthPx: 50, heightPx: 50, sizeBytes: dummyBytes.length, sha256: dummySha },
        webAsset: { path: dummyFigPath, format: "png", lossless: true, widthPx: 50, heightPx: 50, sizeBytes: dummyBytes.length, sha256: dummySha },
        legibilityReview: "human_verified",
        verificationStatus: "human_verified",
      };
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/figures/fig_haynes_p0004-01.json"),
        JSON.stringify(unsignedFig),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/figures/zz-copy.json"),
        JSON.stringify({ ...unsignedFig, legibilityReview: "pending_review", verificationStatus: "unverified" }),
      );

      const unsignedTbl = {
        schemaVersion: "1.0.0",
        tableId: "tbl:haynes:p0004-01",
        sourceId: "haynes",
        physicalPage: 4,
        printedPage: "4",
        title: "Table 4",
        visualReferenceFigureId: "fig:haynes:p0004-01",
        columns: ["A", "B"],
        rows: [["1", "2"]],
        extractionMethod: "ocr_tesseract",
        reviewStatus: "human_verified",
        verificationStatus: "human_verified",
      };
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/tables/tbl_haynes_p0004-01.json"),
        JSON.stringify(unsignedTbl),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/tables/zz-copy.json"),
        JSON.stringify({ ...unsignedTbl, reviewStatus: "pending_review", verificationStatus: "unverified" }),
      );

      const res = await runValidation({ repoRoot: tmpRoot });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.file.endsWith("p0004.json") && e.message.includes("PageRecord claims human_verified"))).toBe(true);
      expect(res.errors.some((e) => e.file.endsWith("tbl_haynes_p0004-01.json") && e.message.includes("TableRecord claims human_verified"))).toBe(true);
      expect(res.errors.some((e) => e.file.endsWith("fig_haynes_p0004-01.json") && e.message.includes("FigureRecord claims human_verified"))).toBe(true);
      expect(res.errors.some((e) => e.message.includes("Duplicate pageId 'page:haynes:p0004'"))).toBe(true);
      expect(res.errors.some((e) => e.message.includes("Duplicate tableId 'tbl:haynes:p0004-01'"))).toBe(true);
      expect(res.errors.some((e) => e.message.includes("Duplicate figureId 'fig:haynes:p0004-01'"))).toBe(true);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("does not promote converted sections or chunks to human_verified from page overrides alone, and promotes cleanly when a valid section override exists", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p3-m01-convert-"));
    try {
      await fsp.mkdir(path.join(tmpRoot, "sources"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "pages"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus", "haynes", "raw"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "pages"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides", "haynes", "sections"), { recursive: true });

      const dummyBytes = Buffer.from("png-placeholder");
      await fsp.writeFile(path.join(tmpRoot, "corpus/haynes/pages/p0004.png"), dummyBytes);
      await fsp.writeFile(path.join(tmpRoot, "corpus/haynes/raw/p0004.ocr.txt"), "Haynes sample page 4.\n");

      await fsp.writeFile(
        path.join(tmpRoot, "sources/registry.yaml"),
        `schemaVersion: "1.0.0"
updatedAt: "2026-12-01"
sources:
  - schemaVersion: "1.0.0"
    sourceId: "haynes"
    sourceUrn: "src:haynes"
    title: "Haynes Test"
    originalFilename: "haynes.pdf"
    relativePath: "sources/originals/haynes.pdf"
    sha256: "${"b".repeat(64)}"
    sizeBytes: 100
    pageCount: 10
    pdfVersion: "1.7"
    languages: ["en"]
    applicability: {}
    publicationStatus: "private_only"
    copyrightNotes: "Synthetic test fixture"
    hasBookmarks: false
    hasPageLabels: false
    hasEmbeddedDigitalText: false
    ocrStatus: "unknown"
`,
      );
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "export-profiles.yaml"),
        path.join(tmpRoot, "sources", "export-profiles.yaml"),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/structure.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          sourceId: "haynes",
          sourceUrn: "src:haynes",
          title: "Haynes Test",
          pageCount: 10,
          generatedAt: "2026-12-01T00:00:00Z",
          nodes: [
            {
              id: "r6",
              title: "R6 Piloto",
              level: 1,
              physicalPages: { start: 4, end: 4 },
              printedPages: "unknown",
            },
          ],
        }),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/pages/p0004.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          pageId: "page:haynes:p0004",
          sourceId: "haynes",
          physicalPage: 4,
          printedPage: "4",
          printedPageConfidence: "verified",
          contentType: "scanned_text",
          extractionMethod: "ocr_tesseract",
          ocrRequired: true,
          ocrMeanConfidence: 95,
          textLength: 21,
          rawOcrTextPath: "corpus/haynes/raw/p0004.ocr.txt",
          figureIds: [],
          tableIds: [],
          reviewStatus: "human_verified",
          extractionStatus: "ocr_fallback",
          verificationStatus: "human_verified",
          overrideApplied: "overrides/haynes/pages/p0004.override.json",
        }),
      );

      await fsp.writeFile(
        path.join(tmpRoot, "overrides/haynes/pages/p0004.override.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:p0004",
          targetKind: "page",
          targetId: "page:haynes:p0004",
          sourceId: "haynes",
          physicalPage: 4,
          suppress: false,
          reviewer: { id: "human-1", reviewerType: "human", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "human_verified",
          visualEvidence: ["corpus/haynes/pages/p0004.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "human_verified" },
          correctionReason: "Human page review",
        }),
      );

      const preVal = await runValidation({ repoRoot: tmpRoot });
      expect(preVal.ok).toBe(true);

      await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      const secPath = path.join(tmpRoot, "corpus/haynes/sections/r6-piloto.md");
      const secMd1 = await fsp.readFile(secPath, "utf8");
      expect(secMd1).not.toContain('verificationStatus: "human_verified"');
      expect(secMd1).not.toContain('reviewStatus: "human_verified"');
      const chunks1 = await buildSemanticChunks({ repoRoot: tmpRoot });
      expect(chunks1.chunks.filter((c) => c.parentUnitId === "sec:haynes:r6-piloto")[0]?.verificationStatus).toBe("agent_reviewed");

      const conv1Cached = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(conv1Cached[0]!.skippedCachedItems).toBe(1);

      const postVal1 = await runValidation({ repoRoot: tmpRoot });
      expect(postVal1.ok).toBe(true);
      expect(postVal1.errors).toEqual([]);

      // Add a valid human section override inside a nested subdirectory and confirm incremental re-conversion promotes cleanly
      const nestedDir = path.join(tmpRoot, "overrides/haynes/sections/reviews");
      await fsp.mkdir(nestedDir, { recursive: true });
      const nestedOvPath = path.join(nestedDir, "sec-r6-piloto.override.json");
      await fsp.writeFile(
        nestedOvPath,
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:sec-r6-piloto",
          targetKind: "section",
          targetId: "sec:haynes:r6-piloto",
          sourceId: "haynes",
          physicalPage: 4,
          suppress: false,
          reviewer: { id: "human-1", reviewerType: "human", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "human_verified",
          visualEvidence: ["corpus/haynes/pages/p0004.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "human_verified" },
          correctionReason: "Human section sign-off",
        }),
      );

      const conv2 = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(conv2[0]!.processedItems).toBe(1);
      const secMd2 = await fsp.readFile(secPath, "utf8");
      expect(secMd2).toContain('verificationStatus: "human_verified"');
      expect(secMd2).toContain('reviewStatus: "human_verified"');
      const chunks2 = await buildSemanticChunks({ repoRoot: tmpRoot });
      expect(chunks2.chunks.filter((c) => c.parentUnitId === "sec:haynes:r6-piloto")[0]?.verificationStatus).toBe("human_verified");

      const conv2Cached = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(conv2Cached[0]!.skippedCachedItems).toBe(1);

      const postVal2 = await runValidation({ repoRoot: tmpRoot });
      expect(postVal2.ok).toBe(true);
      expect(postVal2.errors).toEqual([]);

      // Add a nested duplicate overrideId with a DIFFERENT targetId: must invalidate BOTH targets in validation & conversion without --force
      const dupDir = path.join(tmpRoot, "overrides/haynes/sections/zz-review");
      await fsp.mkdir(dupDir, { recursive: true });
      const dupOvPath = path.join(dupDir, "zz-copy.override.json");
      await fsp.writeFile(
        dupOvPath,
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:sec-r6-piloto",
          targetKind: "section",
          targetId: "sec:haynes:other",
          sourceId: "haynes",
          physicalPage: 4,
          suppress: false,
          reviewer: { id: "agent-1", reviewerType: "multimodal_agent", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "agent_reviewed",
          visualEvidence: ["corpus/haynes/pages/p0004.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "agent_reviewed" },
          correctionReason: "Duplicate overrideId targeting different section",
        }),
      );

      const preConvDupVal = await runValidation({ repoRoot: tmpRoot });
      expect(preConvDupVal.ok).toBe(false);
      expect(preConvDupVal.errors.length).toBe(2);
      expect(preConvDupVal.errors.some((e) => e.message.includes("Duplicate overrideId"))).toBe(true);
      expect(
        preConvDupVal.errors.some((e) => e.message.includes("claims human_verified without a matching human-signed section override")),
      ).toBe(true);

      const conv3 = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(conv3[0]!.processedItems).toBe(1);
      const secMd3 = await fsp.readFile(secPath, "utf8");
      expect(secMd3).not.toContain('verificationStatus: "human_verified"');
      expect(secMd3).not.toContain('reviewStatus: "human_verified"');
      const chunks3 = await buildSemanticChunks({ repoRoot: tmpRoot });
      expect(chunks3.chunks.filter((c) => c.parentUnitId === "sec:haynes:r6-piloto")[0]?.verificationStatus).toBe("agent_reviewed");

      const postVal3 = await runValidation({ repoRoot: tmpRoot });
      expect(postVal3.ok).toBe(false);
      expect(postVal3.errors.length).toBe(1);
      expect(postVal3.errors[0]!.message).toContain("Duplicate overrideId");

      // Remove duplicate, re-promote cleanly, verify cache, then remove the sole nested override and verify downgrade without --force
      await fsp.rm(dupOvPath);
      const conv4 = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(conv4[0]!.processedItems).toBe(1);
      const conv4Cached = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(conv4Cached[0]!.skippedCachedItems).toBe(1);

      await fsp.rm(nestedOvPath);
      const conv5 = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(conv5[0]!.processedItems).toBe(1);
      const secMd5 = await fsp.readFile(secPath, "utf8");
      expect(secMd5).not.toContain('verificationStatus: "human_verified"');
      expect(secMd5).not.toContain('reviewStatus: "human_verified"');
      const chunks5 = await buildSemanticChunks({ repoRoot: tmpRoot });
      expect(chunks5.chunks.filter((c) => c.parentUnitId === "sec:haynes:r6-piloto")[0]?.verificationStatus).toBe("agent_reviewed");

      const postVal5 = await runValidation({ repoRoot: tmpRoot });
      expect(postVal5.ok).toBe(true);
      expect(postVal5.errors).toEqual([]);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("revokes human_verified in runOcr on global duplicates/disputes and invalidates legacy Commit 552159e checkpoints in convert and figures without --force", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p3-r8-"));
    try {
      await fsp.mkdir(path.join(tmpRoot, "sources/originals"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus/haynes/pages"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus/haynes/figures/assets"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus/haynes/tables"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus/haynes/sections"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "corpus/haynes/raw"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides/haynes/pages"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides/haynes/figures"), { recursive: true });
      await fsp.mkdir(path.join(tmpRoot, "overrides/haynes/tables"), { recursive: true });

      const dummyPdf = Buffer.from("%PDF-1.7\n%synthetic\n");
      const pdfSha = crypto.createHash("sha256").update(dummyPdf).digest("hex");
      await fsp.writeFile(path.join(tmpRoot, "sources/originals/haynes.pdf"), dummyPdf);
      await fsp.writeFile(path.join(tmpRoot, "sources/originals/other.pdf"), dummyPdf);

      await fsp.writeFile(
        path.join(tmpRoot, "sources/registry.yaml"),
        `schemaVersion: "1.0.0"
updatedAt: "2026-12-01"
sources:
  - schemaVersion: "1.0.0"
    sourceId: "haynes"
    sourceUrn: "src:haynes"
    title: "Haynes Test"
    originalFilename: "haynes.pdf"
    relativePath: "sources/originals/haynes.pdf"
    sha256: "${pdfSha}"
    sizeBytes: ${dummyPdf.length}
    pageCount: 100
    pdfVersion: "1.7"
    languages: ["en"]
    applicability: {}
    publicationStatus: "private_only"
    copyrightNotes: "Synthetic test fixture"
    hasBookmarks: false
    hasPageLabels: false
    hasEmbeddedDigitalText: false
    ocrStatus: "unknown"
  - schemaVersion: "1.0.0"
    sourceId: "other"
    sourceUrn: "src:other"
    title: "Other Test"
    originalFilename: "other.pdf"
    relativePath: "sources/originals/other.pdf"
    sha256: "${pdfSha}"
    sizeBytes: ${dummyPdf.length}
    pageCount: 10
    pdfVersion: "1.7"
    languages: ["en"]
    applicability: {}
    publicationStatus: "private_only"
    copyrightNotes: "Synthetic test fixture"
    hasBookmarks: false
    hasPageLabels: false
    hasEmbeddedDigitalText: false
    ocrStatus: "unknown"
`,
      );
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources/export-profiles.yaml"),
        path.join(tmpRoot, "sources/export-profiles.yaml"),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/structure.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          sourceId: "haynes",
          sourceUrn: "src:haynes",
          title: "Haynes Test",
          pageCount: 100,
          generatedAt: "2026-12-01T00:00:00Z",
          nodes: [
            {
              id: "r6",
              title: "R6 Piloto",
              level: 1,
              physicalPages: { start: 4, end: 4 },
              printedPages: "unknown",
            },
          ],
        }),
      );

      // Render real crisp test PNG images with text for runOcr & runFigures
      const p4PngBuf = await sharp(
        Buffer.from(
          `<svg width="600" height="800" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="800" fill="#ffffff"/><text x="60" y="140" font-size="36" fill="#000000">Haynes sample page 4 torque 18 Nm</text></svg>`,
        ),
      )
        .png()
        .toBuffer();
      const p4PngSha = crypto.createHash("sha256").update(p4PngBuf).digest("hex");
      await fsp.writeFile(path.join(tmpRoot, "corpus/haynes/pages/p0004.master.png"), p4PngBuf);
      await fsp.writeFile(path.join(tmpRoot, "corpus/haynes/pages/p0004.png"), p4PngBuf);

      const p75PngBuf = await sharp(
        Buffer.from(
          `<svg width="800" height="1000" xmlns="http://www.w3.org/2000/svg"><rect width="800" height="1000" fill="#ffffff"/><rect x="40" y="110" width="700" height="400" stroke="#000000" fill="none"/><text x="60" y="180" font-size="28" fill="#000000">Oil pump torque 14 to 18 ft-lbs</text></svg>`,
        ),
      )
        .png()
        .toBuffer();
      const p75PngSha = crypto.createHash("sha256").update(p75PngBuf).digest("hex");
      await fsp.writeFile(path.join(tmpRoot, "corpus/haynes/pages/p0075.master.png"), p75PngBuf);
      await fsp.writeFile(path.join(tmpRoot, "corpus/haynes/pages/p0075.png"), p75PngBuf);

      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/pages/p0004.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          pageId: "page:haynes:p0004",
          sourceId: "haynes",
          physicalPage: 4,
          printedPage: "4",
          printedPageConfidence: "verified",
          contentType: "scanned_text",
          extractionMethod: "ocr_tesseract",
          ocrRequired: true,
          ocrMeanConfidence: null,
          textLength: 0,
          figureIds: [],
          tableIds: [],
          reviewStatus: "unreviewed",
        }),
      );

      // Valid human page override + cross-source duplicate overrideId
      const p4OvPath = path.join(tmpRoot, "overrides/haynes/pages/p0004.override.json");
      await fsp.writeFile(
        p4OvPath,
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:p0004",
          targetKind: "page",
          targetId: "page:haynes:p0004",
          sourceId: "haynes",
          physicalPage: 4,
          suppress: false,
          reviewer: { id: "human-1", reviewerType: "human", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "human_verified",
          visualEvidence: ["corpus/haynes/pages/p0004.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "human_verified" },
          correctionReason: "Human page review",
        }),
      );
      const crossDupDir = path.join(tmpRoot, "overrides/other/pages/reviews");
      await fsp.mkdir(crossDupDir, { recursive: true });
      const crossDupPath = path.join(crossDupDir, "zz-copy.override.json");
      await fsp.writeFile(
        crossDupPath,
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:p0004",
          targetKind: "page",
          targetId: "page:other:p0004",
          sourceId: "other",
          physicalPage: 4,
          suppress: false,
          reviewer: { id: "agent-1", reviewerType: "multimodal_agent", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "agent_reviewed",
          visualEvidence: ["corpus/haynes/pages/p0004.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "agent_reviewed" },
          correctionReason: "Cross-source duplicate overrideId",
        }),
      );

      // 1a. runOcr must NOT emit human_verified when page approval is globally revoked by cross-source duplicate
      const ocr1 = await runOcr({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(ocr1[0]!.processedItems).toBe(1);
      const p4AfterOcr1 = JSON.parse(
        await fsp.readFile(path.join(tmpRoot, "corpus/haynes/pages/p0004.json"), "utf8"),
      );
      expect(p4AfterOcr1.reviewStatus).not.toBe("human_verified");
      expect(p4AfterOcr1.verificationStatus).not.toBe("human_verified");
      const valAfterOcr1 = await runValidation({ repoRoot: tmpRoot });
      expect(valAfterOcr1.errors.length).toBe(1);
      expect(valAfterOcr1.errors[0]!.message).toContain("Duplicate overrideId");

      // 1b. Remove duplicate -> runOcr without --force promotes cleanly and validates with 0 errors
      await fsp.rm(crossDupPath);
      const ocr2 = await runOcr({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(ocr2[0]!.processedItems).toBe(1);
      const p4AfterOcr2 = JSON.parse(
        await fsp.readFile(path.join(tmpRoot, "corpus/haynes/pages/p0004.json"), "utf8"),
      );
      expect(p4AfterOcr2.reviewStatus).toBe("human_verified");
      expect(p4AfterOcr2.verificationStatus).toBe("human_verified");
      expect((await runValidation({ repoRoot: tmpRoot })).errors).toEqual([]);

      // Cache hit while valid
      const ocr2Cached = await runOcr({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(ocr2Cached[0]!.skippedCachedItems).toBe(1);

      // 1c. Reintroduce cross-source duplicate OR nested dispute -> runOcr without --force invalidates cache and downgrades
      await fsp.writeFile(
        crossDupPath,
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:p0004",
          targetKind: "page",
          targetId: "page:other:p0004",
          sourceId: "other",
          physicalPage: 4,
          suppress: false,
          reviewer: { id: "agent-1", reviewerType: "multimodal_agent", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "agent_reviewed",
          visualEvidence: ["corpus/haynes/pages/p0004.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "agent_reviewed" },
          correctionReason: "Reintroduced duplicate",
        }),
      );
      const ocr3 = await runOcr({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(ocr3[0]!.processedItems).toBe(1);
      const p4AfterOcr3 = JSON.parse(
        await fsp.readFile(path.join(tmpRoot, "corpus/haynes/pages/p0004.json"), "utf8"),
      );
      expect(p4AfterOcr3.reviewStatus).not.toBe("human_verified");
      expect(p4AfterOcr3.verificationStatus).not.toBe("human_verified");

      // Nested dispute check in runOcr
      await fsp.rm(crossDupPath);
      await runOcr({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      const nestedDisputeDir = path.join(tmpRoot, "overrides/haynes/pages/reviews");
      await fsp.mkdir(nestedDisputeDir, { recursive: true });
      const nestedDisputePath = path.join(nestedDisputeDir, "p0004-dispute.override.json");
      await fsp.writeFile(
        nestedDisputePath,
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:p0004-dispute",
          targetKind: "page",
          targetId: "page:haynes:p0004",
          sourceId: "haynes",
          physicalPage: 4,
          suppress: false,
          reviewer: { id: "agent-1", reviewerType: "multimodal_agent", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "disputed",
          visualEvidence: ["corpus/haynes/pages/p0004.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "disputed" },
          correctionReason: "Nested dispute on page",
        }),
      );
      const ocr4 = await runOcr({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(ocr4[0]!.processedItems).toBe(1);
      const p4AfterOcr4 = JSON.parse(
        await fsp.readFile(path.join(tmpRoot, "corpus/haynes/pages/p0004.json"), "utf8"),
      );
      expect(p4AfterOcr4.reviewStatus).not.toBe("human_verified");
      expect(p4AfterOcr4.verificationStatus).not.toBe("human_verified");

      // 2. Legacy Commit 552159e checkpoint invalidation in runConversion (page + section human_verified without section override while page revoked)
      await fsp.rm(nestedDisputePath);
      await runOcr({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      const secPath = path.join(tmpRoot, "corpus/haynes/sections/r6-piloto.md");
      await fsp.writeFile(
        secPath,
        serializeMarkdownUnit(
          {
            schemaVersion: "1.0.0",
            id: "sec:haynes:r6-piloto",
            kind: "corpus_section",
            title: "R6 Piloto (Muestra piloto)",
            sourceId: "haynes",
            hierarchy: ["R6 Piloto"],
            language: "en",
            physicalPages: { start: 4, end: 4 },
            printedPages: { start: "4", end: "4" },
            applicability: {
              make: "Ford",
              model: "Probe",
              generation: "2G (1993-1997)",
              years: { from: 1993, to: 1997 },
              engines: ["FS-DE 2.0L I4"],
              transmissions: ["unknown"],
              markets: ["US/Canada"],
              notes: "legacy test",
            },
            extractionMethod: "ocr_tesseract",
            reviewStatus: "human_verified",
            extractionStatus: "ocr_fallback",
            verificationStatus: "human_verified",
            publicationStatus: "private_only",
            provenance: [
              {
                sourceId: "haynes",
                edition: "No. 61042",
                physicalPages: { start: 4, end: 4 },
                printedPages: { start: "4", end: "4" },
              },
            ],
            discrepancies: [],
            tags: ["pilot"],
            figureIds: [],
            tableIds: [],
            pendingQuestions: [],
          },
          "## R6 Piloto\n\nContenido heredado de prueba.\n",
        ),
      );
      const p4ForLegacyConv = JSON.parse(
        await fsp.readFile(path.join(tmpRoot, "corpus/haynes/pages/p0004.json"), "utf8"),
      );
      const p4TsvAbs = path.join(tmpRoot, p4ForLegacyConv.rawOcrTsvPath);
      const p4OcrHash = crypto.createHash("sha256").update(await fsp.readFile(p4TsvAbs)).digest("hex");
      const p4OvDigest = await computeOverridesDigestForPage(tmpRoot, "haynes", 4);
      const convToolFp = await computeToolFingerprint(tmpRoot, "convert");
      const legacyPagePart = `${p4ForLegacyConv.pageId}:${p4ForLegacyConv.printedPage}:${p4ForLegacyConv.textLength}:${p4ForLegacyConv.ocrMeanConfidence ?? "na"}:${p4OcrHash}:${p4ForLegacyConv.figureIds.join(",")}:${p4ForLegacyConv.tableIds.join(",")}:${p4ForLegacyConv.reviewStatus}:${p4ForLegacyConv.extractionStatus ?? ""}:${p4ForLegacyConv.verificationStatus ?? ""}:${p4OvDigest}`;
      const legacyConvHash = crypto
        .createHash("sha256")
        .update(`${pdfSha}:convert:r6-piloto:${convToolFp}:${legacyPagePart}`)
        .digest("hex");
      const convCp = await loadOrCreateCheckpoint({
        repoRoot: tmpRoot,
        sourceId: "haynes",
        stage: "convert",
        sourceSha256: pdfSha,
        toolVersionFingerprint: convToolFp,
      });
      markCheckpointItem(convCp, "r6", "completed", legacyConvHash, ["corpus/haynes/sections/r6-piloto.md"]);
      await saveCheckpoint(tmpRoot, convCp);

      // Reintroduce duplicate overriding p0004 -> pHumanPre=false, allowSectionHumanPre=false, inputHash === legacyConvHash!
      await fsp.writeFile(
        crossDupPath,
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:p0004",
          targetKind: "page",
          targetId: "page:other:p0004",
          sourceId: "other",
          physicalPage: 4,
          suppress: false,
          reviewer: { id: "agent-1", reviewerType: "multimodal_agent", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "agent_reviewed",
          visualEvidence: ["corpus/haynes/pages/p0004.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "agent_reviewed" },
          correctionReason: "Duplicate revoking page while legacy checkpoint exists",
        }),
      );

      const convLegacy = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(convLegacy[0]!.processedItems).toBe(1);
      expect(convLegacy[0]!.skippedCachedItems).toBe(0);
      const secAfterLegacy = await fsp.readFile(secPath, "utf8");
      expect(secAfterLegacy).not.toContain('verificationStatus: "human_verified"');
      expect(secAfterLegacy).not.toContain('reviewStatus: "human_verified"');
      const convLegacyCached = await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      expect(convLegacyCached[0]!.skippedCachedItems).toBe(1);
      await fsp.rm(crossDupPath);

      // 3. Legacy Commit 552159e checkpoint invalidation in runFigures (physicalPage: 76 mismatch cached under page 75)
      await fsp.writeFile(path.join(tmpRoot, "corpus/haynes/raw/p0075.ocr.txt"), "Oil pump torque 14 to 18 ft-lbs\n");
      const p75TsvPath = path.join(tmpRoot, "corpus/haynes/raw/p0075.ocr.tsv");
      await fsp.writeFile(
        p75TsvPath,
        [
          "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
          "1\t1\t0\t0\t0\t0\t0\t0\t800\t1000\t-1\t",
          "5\t1\t1\t1\t1\t1\t80\t180\t120\t20\t95\tOil",
          "5\t1\t1\t1\t1\t2\t500\t180\t120\t20\t95\t14",
        ].join("\n"),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "overrides/haynes/figures/fig_haynes_p0075-01.override.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:fig-p0075-01",
          targetKind: "figure",
          targetId: "fig:haynes:p0075-01",
          sourceId: "haynes",
          physicalPage: 76,
          suppress: false,
          reviewer: { id: "human-1", reviewerType: "human", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "human_verified",
          visualEvidence: ["corpus/haynes/pages/p0075.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "human_verified" },
          correctionReason: "Wrong physicalPage 76 targeting page 75 figure",
        }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "overrides/haynes/tables/tbl_haynes_p0075-01.override.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          overrideId: "ovr:haynes:tbl-p0075-01",
          targetKind: "table",
          targetId: "tbl:haynes:p0075-01",
          sourceId: "haynes",
          physicalPage: 76,
          suppress: false,
          reviewer: { id: "human-1", reviewerType: "human", timestamp: "2026-12-01T00:00:00Z" },
          validationStatus: "human_verified",
          visualEvidence: ["corpus/haynes/pages/p0075.png"],
          originalExtractedContent: {},
          correctedContent: { reviewStatus: "human_verified" },
          correctionReason: "Wrong physicalPage 76 targeting page 75 table",
        }),
      );
      const figMasterPath = path.join(tmpRoot, "corpus/haynes/figures/assets/fig_haynes_p0075-01.master.png");
      const figWebPath = path.join(tmpRoot, "corpus/haynes/figures/assets/fig_haynes_p0075-01.web.webp");
      await fsp.writeFile(figMasterPath, p75PngBuf);
      await fsp.writeFile(figWebPath, p75PngBuf);
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/figures/fig_haynes_p0075-01.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          figureId: "fig:haynes:p0075-01",
          sourceId: "haynes",
          physicalPage: 75,
          printedPage: "2B-2",
          title: "Legacy fig",
          caption: "Legacy fig",
          figureKind: "specification_table",
          crop: { coordinateSystem: "pixel_top_left", pageWidthPx: 800, pageHeightPx: 1000, x: 16, y: 90, width: 760, height: 590 },
          extractionMode: "page_region_render",
          masterAsset: { path: "corpus/haynes/figures/assets/fig_haynes_p0075-01.master.png", format: "png", lossless: true, widthPx: 800, heightPx: 1000, sizeBytes: p75PngBuf.length, sha256: p75PngSha },
          webAsset: { path: "corpus/haynes/figures/assets/fig_haynes_p0075-01.web.webp", format: "png", lossless: true, widthPx: 800, heightPx: 1000, sizeBytes: p75PngBuf.length, sha256: p75PngSha },
          legibilityReview: "human_verified",
          extractionStatus: "ocr_fallback",
          verificationStatus: "human_verified",
          publicationStatus: "private_only",
        }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/tables/tbl_haynes_p0075-01.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          tableId: "tbl:haynes:p0075-01",
          sourceId: "haynes",
          physicalPage: 75,
          printedPage: "2B-2",
          title: "Legacy tbl",
          visualReferenceFigureId: "fig:haynes:p0075-01",
          columns: ["Item", "Torque"],
          rows: [["Oil", "14"]],
          extractionMethod: "ocr_tesseract",
          reviewStatus: "human_verified",
          extractionStatus: "layout_reconstructed",
          verificationStatus: "human_verified",
          publicationStatus: "private_only",
          overrideApplied: "overrides/haynes/tables/tbl_haynes_p0075-01.override.json",
          warnings: [],
        }),
      );
      await fsp.writeFile(
        path.join(tmpRoot, "corpus/haynes/pages/p0075.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          pageId: "page:haynes:p0075",
          sourceId: "haynes",
          physicalPage: 75,
          printedPage: "2B-2",
          printedPageConfidence: "verified",
          contentType: "table",
          extractionMethod: "ocr_tesseract",
          ocrRequired: true,
          ocrMeanConfidence: 95,
          textLength: 32,
          rawOcrTextPath: "corpus/haynes/raw/p0075.ocr.txt",
          rawOcrTsvPath: "corpus/haynes/raw/p0075.ocr.tsv",
          pageImageMasterPath: "corpus/haynes/pages/p0075.master.png",
          pageImageMasterSha256: p75PngSha,
          pageImageWebPath: "corpus/haynes/pages/p0075.png",
          pageImageWebSha256: p75PngSha,
          pageWidthPx: 800,
          pageHeightPx: 1000,
          figureIds: ["fig:haynes:p0075-01"],
          tableIds: ["tbl:haynes:p0075-01"],
          reviewStatus: "auto_extracted",
          extractionStatus: "ocr_fallback",
          verificationStatus: "unverified",
        }),
      );

      // Compute exact Commit 552159e figures@3.1.0 checkpoint hash (no pageApprovalTag)
      const figToolFp = await computeToolFingerprint(tmpRoot, "figures");
      const p75Blueprint = JSON.stringify([
        {
          title: "V6 Engine oil pump clearances and torque specifications table (2B-2)",
          caption: "Imperial torque specs (Ft-lbs / in-lbs) and oil pump clearances for 2.5L V6.",
          figureKind: "specification_table",
          normBox: [0.02, 0.09, 0.97, 0.68],
          extractionMode: "page_region_render",
          isTableVisual: true,
          tableTitle: "2.5L V6 Oil Pump Clearances and Torque Specifications (Haynes 2B-2)",
        },
      ]);
      const p75OvDigest = await computeOverridesDigestForPage(tmpRoot, "haynes", 75);
      const legacyFigHash = crypto
        .createHash("sha256")
        .update(`${pdfSha}:figures:p0075:${figToolFp}:${p75Blueprint}:${p75OvDigest}`)
        .digest("hex");
      const figCp = await loadOrCreateCheckpoint({
        repoRoot: tmpRoot,
        sourceId: "haynes",
        stage: "figures",
        sourceSha256: pdfSha,
        toolVersionFingerprint: figToolFp,
      });
      markCheckpointItem(figCp, "p0075", "completed", legacyFigHash, [
        "corpus/haynes/pages/p0075.json",
        "corpus/haynes/figures/fig_haynes_p0075-01.json",
        "corpus/haynes/figures/assets/fig_haynes_p0075-01.master.png",
        "corpus/haynes/figures/assets/fig_haynes_p0075-01.web.webp",
        "corpus/haynes/tables/tbl_haynes_p0075-01.json",
      ]);
      await saveCheckpoint(tmpRoot, figCp);

      const preFigVal = await runValidation({ repoRoot: tmpRoot });
      expect(preFigVal.ok).toBe(false);
      expect(preFigVal.errors.some((e) => e.message.includes("FigureRecord claims human_verified"))).toBe(true);
      expect(preFigVal.errors.some((e) => e.message.includes("TableRecord claims human_verified"))).toBe(true);

      const figRes1 = await runFigures({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [75] });
      expect(figRes1[0]!.processedItems).toBe(1);
      expect(figRes1[0]!.skippedCachedItems).toBe(0);
      const figOut = JSON.parse(
        await fsp.readFile(path.join(tmpRoot, "corpus/haynes/figures/fig_haynes_p0075-01.json"), "utf8"),
      );
      const tblOut = JSON.parse(
        await fsp.readFile(path.join(tmpRoot, "corpus/haynes/tables/tbl_haynes_p0075-01.json"), "utf8"),
      );
      expect(figOut.legibilityReview).not.toBe("human_verified");
      expect(figOut.verificationStatus).not.toBe("human_verified");
      expect(tblOut.reviewStatus).not.toBe("human_verified");
      expect(tblOut.verificationStatus).not.toBe("human_verified");

      const figResCached = await runFigures({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [75] });
      expect(figResCached[0]!.skippedCachedItems).toBe(1);

      // Reset p0004 to unverified page without human override to assert full validation cleanliness after legacy cleanup
      await fsp.rm(p4OvPath);
      await runOcr({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      await runConversion({ repoRoot: tmpRoot, sourceIds: ["haynes"], pages: [4] });
      const finalVal = await runValidation({ repoRoot: tmpRoot, verifyOriginalHashes: true });
      expect(finalVal.errors).toEqual([]);
      expect(finalVal.ok).toBe(true);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
