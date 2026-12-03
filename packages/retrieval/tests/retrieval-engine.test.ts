import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION } from "../../core/src/index.js";
import {
  ProbeRetrievalService,
  assessApplicability,
  buildPrecomputedIndex,
  chunkEntryToBuildableDoc,
  expandAutomotiveQuery,
  inferEngineFromString,
  inferVariantIntent,
  technicalRecordToBuildableDoc,
  tokenize,
  type RetrievalBundle,
} from "../src/index.js";

function makeSyntheticBundle(): RetrievalBundle {
  const recV6 = {
    schemaVersion: SCHEMA_VERSION,
    recordId: "tech:tightening_torque:klde-flywheel",
    domain: "tightening_torque" as const,
    title: "Pares de apriete de volante motor KL-DE 2.5L V6",
    summary: "Tornillos de volante motor caja manual G25M-R: 96-103 Nm según Ford Capacitación 1993.",
    codeOrIdentifier: "KL-DE-FW",
    componentName: "Volante motor (flywheel)",
    system: "engine",
    values: [
      { label: "Volante motor", value: "96-103", unit: "Nm", condition: "5MT", sourceId: "ford-training-es" },
    ],
    pinOrTerminal: undefined,
    locationText: undefined,
    symptoms: [],
    diagnosticProcedure: [],
    applicability: {
      make: "Ford" as const,
      model: "Probe" as const,
      generation: "2G (1993-1997)" as const,
      years: { from: 1993, to: 1993 },
      engines: ["KL-DE 2.5L V6" as const],
      transmissions: ["G25M-R 5MT" as const],
      markets: ["Europe" as const, "Spain/ES" as const],
    },
    variantScope: "ford_es_93_manual" as const,
    discrepancies: [
      {
        topic: "Volante 5MT vs plato conductor 4AT",
        positions: [
          { sourceId: "ford-training-es", statement: "96-103 Nm (manual)" },
          { sourceId: "haynes", statement: "71 ft-lbs (96 Nm)" },
        ],
        resolutionNote: "No mezclar plato conductor 4AT.",
      },
    ],
    uncertainties: ["Verificar bloqueo roscado en pernos usados."],
    provenance: [
      {
        sourceId: "ford-training-es",
        edition: "00/219",
        physicalPages: { start: 18, end: 18 },
        printedPages: { start: "16", end: "16", confidence: "verified" as const },
      },
    ],
    evidenceAssets: [
      {
        kind: "page" as const,
        sourceId: "ford-training-es",
        physicalPage: 18,
        relativePath: "corpus/ford-training-es/pages/p0018.master.png",
        publicationStatus: "public" as const,
        webUrl: "https://media.probearchive.org/media/p0018.web.webp",
        masterUrl: "https://media.probearchive.org/media/p0018.master.png",
        sectionUrl: "/manuals/ford-training-es/sec-02/#page-p0018",
      },
    ],
    webUrl: "/technical-index/tightening_torque/#tech:tightening_torque:klde-flywheel",
    verificationStatus: "multi_agent_cross_checked" as const,
    publicationStatus: "public" as const,
    tags: ["torque", "klde", "flywheel"],
  };

  const recI4 = {
    schemaVersion: SCHEMA_VERSION,
    recordId: "tech:cooling_system:fsde-fan",
    domain: "cooling_system" as const,
    title: "Electroventilador FS-DE 2.0L I4 EQ4008-C",
    summary: "Circuito de ventilador de refrigeración exclusivo para motor 2.0L I4 FS-DE.",
    codeOrIdentifier: "EQ4008-C",
    componentName: "Cooling fan",
    system: "cooling",
    values: [{ label: "Fusible principal", value: "30", unit: "A", sourceId: "ford-workshop-es" }],
    symptoms: [],
    diagnosticProcedure: [],
    applicability: {
      make: "Ford" as const,
      model: "Probe" as const,
      generation: "2G (1993-1997)" as const,
      years: { from: 1993, to: 1994 },
      engines: ["FS-DE 2.0L I4" as const],
      transmissions: ["unknown" as const],
      markets: ["Europe" as const],
    },
    variantScope: "cross_year_93_94_conditional" as const,
    discrepancies: [],
    uncertainties: [],
    provenance: [
      {
        sourceId: "ford-workshop-es",
        edition: "12/93",
        physicalPages: { start: 120, end: 120 },
        printedPages: "unknown" as const,
      },
    ],
    evidenceAssets: [],
    webUrl: "/technical-index/cooling_system/#tech:cooling_system:fsde-fan",
    verificationStatus: "agent_reviewed" as const,
    publicationStatus: "public" as const,
    tags: ["fsde", "cooling"],
  };

  const chunk626 = {
    schemaVersion: SCHEMA_VERSION,
    chunkId: "chk:haynes:ch12:001",
    parentUnitId: "sec:haynes:ch12",
    corpusLayer: "knowledge" as const,
    documentKind: "knowledge_topic" as const,
    sourceId: "haynes",
    title: "Window switch",
    sectionTitle: "Mazda 626 1998-2001",
    headingPath: ["Chapter 12", "24.12c Mazda 626 only"],
    domain: "electrical",
    system: "electrical",
    language: "en",
    chunkIndex: 1,
    chunkCount: 1,
    tokenEstimate: 520,
    charCount: 2080,
    physicalPages: { start: 290, end: 291 },
    printedPages: ["12-20"],
    containsTable: false,
    containsProcedure: false,
    figureIds: [],
    tableIds: [],
    applicability: {
      make: "Mazda" as const,
      model: "626" as const,
      generation: "unknown" as const,
      years: { from: 1998, to: 2001 },
      engines: ["FS-DE 2.0L I4" as const],
      transmissions: ["unknown" as const],
      markets: ["US/Canada" as const],
    },
    extractionMethod: "manual_curation" as const,
    reviewStatus: "reviewed" as const,
    extractionStatus: "auto_extracted" as const,
    verificationStatus: "agent_reviewed" as const,
    publicationStatus: "public" as const,
    keywords: ["626", "window switch"],
    excerpt: "Mazda 626 1998-2001 power window switch wiring.",
    bodyMarkdown: "Only applies to 1998-2001 Mazda 626 24.12c.",
    provenance: [
      {
        sourceId: "haynes",
        edition: "61042",
        physicalPages: { start: 290, end: 291 },
        printedPages: "unknown" as const,
      },
    ],
    discrepancies: [],
    pendingQuestions: [],
    detectedUnits: [],
    markdownUrl: "/md/knowledge/electrical/window.md",
    htmlUrl: "/knowledge/electrical/window/",
  };

  const hybrid = buildPrecomputedIndex([
    technicalRecordToBuildableDoc(recV6),
    technicalRecordToBuildableDoc(recI4),
    chunkEntryToBuildableDoc(chunk626),
  ]);
  const chunksIdx = buildPrecomputedIndex([chunkEntryToBuildableDoc(chunk626)]);
  const sectionsIdx = buildPrecomputedIndex([]);

  return {
    manifest: {
      schemaVersion: SCHEMA_VERSION,
      bundleFormatVersion: "1.0.0",
      releaseId: "20261203t000000z-public-abc1234",
      createdAt: "2026-12-03T00:00:00Z",
      profile: "public",
      editionKind: "curated_ci",
      environment: "local-preview",
      indexingPolicy: "noindex",
      accessRecommendation: "open_public",
      hasRestrictedSources: false,
      allowedPublicationStatuses: ["public"],
      urls: {
        siteUrl: "https://probearchive.org",
        mediaBaseUrl: "https://media.probearchive.org",
        apiUrl: "https://api.probearchive.org",
      },
      gitCommitSha: "abc1234",
      contractVersions: {
        coreSchemaVersion: SCHEMA_VERSION,
        schemaCount: 18,
        schemasSha256: "a".repeat(64),
      },
      webArtifactsHash: "b".repeat(64),
      mediaArtifactsHash: "c".repeat(64),
      bundleSha256: "d".repeat(64),
      bundleSizeBytes: 4096,
      sourceIds: ["ford-training-es"],
      counts: {
        sources: 1,
        documents: 0,
        sections: 0,
        chunks: 1,
        technicalRecords: 2,
        pages: 0,
        figures: 0,
        tables: 0,
        overrides: 0,
        indexedTerms: Object.keys(hybrid.postings).length,
        postings: 10,
      },
    },
    sources: [
      {
        sourceId: "ford-training-es",
        sourceUrn: "src:ford-training-es",
        title: "Capacitación Técnica",
        edition: "00/219",
        publisher: "Ford",
        publicationDate: "1992-09",
        languages: ["es"],
        applicability: {
          make: "Ford",
          model: "Probe",
          generation: "2G (1993-1997)",
          years: { from: 1993, to: 1993 },
          engines: ["KL-DE 2.5L V6"],
          transmissions: ["G25M-R 5MT"],
          markets: ["Europe"],
        },
        publicationStatus: "public",
        copyrightNotes: "Synthetic unit test source",
        pageCount: 99,
        sectionCount: 0,
        figureCount: 0,
        tableCount: 0,
      },
    ],
    documents: [],
    sections: [],
    chunks: [chunk626],
    technicalRecords: [recV6, recI4],
    pages: [],
    figures: [],
    tables: [],
    indices: {
      hybrid,
      chunks: chunksIdx,
      sections: sectionsIdx,
    },
  };
}

describe("@probe/retrieval core engine", () => {
  it("tokenizes bilingual accents, decimal commas, and technical codes cleanly", () => {
    expect(tokenize("PA18480-D KL-DE 2,5L bujía")).toEqual(
      expect.arrayContaining(["pa18480-d", "pa18480", "kl-de", "klde", "kl", "de", "2.5l", "bujia"]),
    );
  });

  it("expands general ES/EN automotive terms transparently without benchmark coupling", () => {
    const exp = expandAutomotiveQuery("cooling fan wiring diagram for Probe GT");
    expect(exp.expandedTerms).toEqual(
      expect.arrayContaining(["electroventilador", "esquema"]),
    );
    expect(exp.appliedAliases.length).toBeGreaterThanOrEqual(2);
  });

  it("infers Probe GT as KL-DE 2.5L V6 and preserves unknown applicability explicitly", () => {
    const intent = inferVariantIntent("Probe GT cooling fan 1994");
    expect(intent.engines).toEqual(["KL-DE 2.5L V6"]);
    expect(intent.years).toEqual([1994]);

    const res = assessApplicability(
      {
        make: "Ford",
        model: "Probe",
        generation: "2G (1993-1997)",
        years: { from: 1993, to: 1994 },
        engines: ["FS-DE 2.0L I4"],
        transmissions: ["unknown"],
        markets: ["Europe"],
      },
      intent,
    );
    expect(res.status).toBe("incompatible");
    expect(res.unknownDimensions).toEqual(["transmissions"]);
  });

  it("retrieves cross-lingual queries, separates score from humanVerified, and resolves absolute URLs", () => {
    const service = new ProbeRetrievalService(makeSyntheticBundle());
    const res = service.search({
      query: "flywheel tightening torque 1993 KL-DE",
      mode: "hybrid",
    });

    expect(res.releaseId).toBe("20261203t000000z-public-abc1234");
    expect(res.results[0]?.id).toBe("tech:tightening_torque:klde-flywheel");
    expect(res.results[0]?.retrieval.score).toBeGreaterThan(0);
    expect(res.results[0]?.verification.verificationStatus).toBe("multi_agent_cross_checked");
    expect(res.results[0]?.verification.humanVerified).toBe(false);
    expect(res.results[0]?.originalUnits).toContain("Nm");
    expect(res.results[0]?.discrepancies).toHaveLength(1);
    expect(res.results[0]?.evidenceAssets[0]?.webpUrl).toContain("https://media.probearchive.org/");
    expect(res.results[0]?.evidenceAssets[0]?.pngUrl).toContain("https://media.probearchive.org/");
    expect(res.results[0]?.evidenceAssets[0]?.sectionUrl).toBe(
      "https://probearchive.org/manuals/ford-training-es/sec-02/#page-p0018",
    );

    // Explicit incompatible filter removes FS-DE when KL-DE requested
    const strictFilter = service.search({
      query: "cooling fan",
      filters: { engine: "KL-DE", includeUnknownVariants: false },
    });
    expect(strictFilter.results.every((r) => !r.id.includes("fsde-fan"))).toBe(true);
    expect(strictFilter.diagnostics.hasIncompatibleOnlyMatches).toBe(true);

    // B1 regression: queries containing Object.prototype property names like "constructor" must never crash
    const constructorRes = service.search({
      query: "flywheel torque recommended by constructor toString valueOf",
      mode: "hybrid",
    });
    expect(constructorRes.results[0]?.id).toBe("tech:tightening_torque:klde-flywheel");

    // B2 regression: unrecognized explicit filter must never silently return unfiltered results
    const invalidEngineRes = service.search({
      query: "flywheel torque",
      filters: { engine: "V8 5.0L" },
    });
    expect(invalidEngineRes.results).toHaveLength(0);
    expect(invalidEngineRes.diagnostics.totalMatches).toBe(0);
    expect(invalidEngineRes.diagnostics.hasIncompatibleOnlyMatches).toBe(true);
    expect(invalidEngineRes.diagnostics.boundaryWarnings[0]).toContain("engine=V8 5.0L");

    // NB14 regression: Vulcan V6 & F2 2.2L I4 do not cross-contaminate KL-DE / FS-DE
    expect(inferEngineFromString("3.0L V6 Vulcan")).toEqual(["3.0L Vulcan V6"]);
    expect(inferEngineFromString("2.2L I4 F2")).toEqual(["F2 2.2L I4"]);
    expect(inferEngineFromString("Probe GT 2.5L V6")).toEqual(["KL-DE 2.5L V6"]);
  });
});
