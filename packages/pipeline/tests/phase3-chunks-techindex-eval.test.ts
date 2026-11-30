import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { QueryBenchmarkItemSchema, serializeMarkdownUnit } from "@probe/core";
import {
  TECHNICAL_DOMAINS,
  chunkUnit,
  filterTechnicalRecordsForProfile,
  loadExportProfilesConfig,
  loadTechnicalRecords,
  refineChunkApplicability,
  runExport,
  runQueryEvaluation,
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
    expect(mazdaRefined.years).toEqual({ from: 1998, to: 2002 });
  });

  it("loads all 10 technical domains and strips private corpus assets in public profile", async () => {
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
      const techJsonl = await fsp.readFile(
        path.join(pubOut, "index", "technical", "diagnostic_connector.jsonl"),
        "utf8",
      );
      expect(techJsonl).not.toContain("corpus/");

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
});
