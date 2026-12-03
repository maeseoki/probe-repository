import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION } from "../../core/src/index.js";
import {
  ProbeRetrievalService,
  buildPrecomputedIndex,
  chunkEntryToBuildableDoc,
  technicalRecordToBuildableDoc,
  type RetrievalBundle,
} from "../../retrieval/src/index.js";
import { createApiApp } from "../src/index.js";

function buildFixtureService(): ProbeRetrievalService {
  const techRec = {
    schemaVersion: SCHEMA_VERSION,
    recordId: "tech:ecu_terminal:pcm-1f-sto",
    domain: "ecu_terminal" as const,
    title: "PCM 1F (STO) / DiagBox 17",
    summary: "Salida de autodiagnóstico MECS hacia conector STAR y LED.",
    codeOrIdentifier: "1F",
    componentName: "PCM STO",
    system: "diagnostics",
    values: [{ label: "Tensión en reposo", value: "12", unit: "V", sourceId: "ford-training-es" }],
    pinOrTerminal: "1F",
    symptoms: [],
    diagnosticProcedure: [],
    applicability: {
      make: "Ford" as const,
      model: "Probe" as const,
      generation: "2G (1993-1997)" as const,
      years: { from: 1993, to: 1993 },
      engines: ["KL-DE 2.5L V6" as const],
      transmissions: ["unknown" as const],
      markets: ["Europe" as const],
    },
    variantScope: "ford_es_93_manual" as const,
    discrepancies: [],
    uncertainties: [],
    provenance: [
      {
        sourceId: "ford-training-es",
        edition: "00/219",
        physicalPages: { start: 61, end: 61 },
        printedPages: { start: "58", end: "58", confidence: "verified" as const },
      },
    ],
    evidenceAssets: [
      {
        kind: "page" as const,
        sourceId: "ford-training-es",
        physicalPage: 61,
        relativePath: "corpus/ford-training-es/pages/p0061.master.png",
        publicationStatus: "public" as const,
        webUrl: "https://media.probearchive.org/media/p0061.web.webp",
        masterUrl: "https://media.probearchive.org/media/p0061.master.png",
        sectionUrl: "/manuals/ford-training-es/sec-04/#page-p0061",
      },
    ],
    webUrl: "/technical-index/ecu_terminal/#tech:ecu_terminal:pcm-1f-sto",
    verificationStatus: "agent_reviewed" as const,
    publicationStatus: "public" as const,
    tags: ["pcm", "sto", "1f"],
  };

  const chunkEntry = {
    schemaVersion: SCHEMA_VERSION,
    chunkId: "chk:ford-training-es:sec-04:001",
    parentUnitId: "sec:ford-training-es:sec-04",
    corpusLayer: "knowledge" as const,
    documentKind: "knowledge_topic" as const,
    sourceId: "ford-training-es",
    title: "Gestión electrónica PCM",
    sectionTitle: "Caja de diagnósticos",
    headingPath: ["04 PCM", "Caja de diagnósticos"],
    domain: "diagnostics",
    system: "diagnostics",
    language: "es",
    chunkIndex: 1,
    chunkCount: 1,
    tokenEstimate: 550,
    charCount: 2200,
    physicalPages: { start: 61, end: 62 },
    printedPages: ["58-59"],
    containsTable: true,
    containsProcedure: false,
    figureIds: ["fig:ford-training-es:p0061-01"],
    tableIds: ["tbl:ford-training-es:p0061-01"],
    applicability: {
      make: "Ford" as const,
      model: "Probe" as const,
      generation: "2G (1993-1997)" as const,
      years: { from: 1993, to: 1993 },
      engines: ["KL-DE 2.5L V6" as const],
      transmissions: ["G25M-R 5MT" as const],
      markets: ["Europe" as const],
    },
    extractionMethod: "ocr_tesseract" as const,
    reviewStatus: "agent_reviewed" as const,
    extractionStatus: "ocr_fallback" as const,
    verificationStatus: "agent_reviewed" as const,
    publicationStatus: "public" as const,
    keywords: ["PCM", "1F", "STO"],
    excerpt: "Terminal 1F del PCM hacia patilla 17 de la caja de diagnósticos.",
    bodyMarkdown: "Terminal 1F del PCM hacia patilla 17 (par 12 Nm, 12 V).",
    provenance: [
      {
        sourceId: "ford-training-es",
        edition: "00/219",
        physicalPages: { start: 61, end: 62 },
        printedPages: { start: "58", end: "59", confidence: "verified" as const },
      },
    ],
    discrepancies: [],
    pendingQuestions: [],
    detectedUnits: ["Nm", "V"],
    markdownUrl: "/md/knowledge/diagnostics/sec-04.md",
    htmlUrl: "/knowledge/diagnostics/sec-04/",
  };

  const hybrid = buildPrecomputedIndex([
    technicalRecordToBuildableDoc(techRec),
    chunkEntryToBuildableDoc(chunkEntry),
  ]);

  const bundle: RetrievalBundle = {
    manifest: {
      schemaVersion: SCHEMA_VERSION,
      bundleFormatVersion: "1.0.0",
      releaseId: "20261203t120000z-public-def5678",
      createdAt: "2026-12-03T12:00:00Z",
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
      gitCommitSha: "def5678",
      contractVersions: {
        coreSchemaVersion: SCHEMA_VERSION,
        schemaCount: 18,
        schemasSha256: "a".repeat(64),
      },
      webArtifactsHash: "b".repeat(64),
      mediaArtifactsHash: "c".repeat(64),
      bundleSha256: "e".repeat(64),
      bundleSizeBytes: 2048,
      sourceIds: ["ford-training-es"],
      counts: {
        sources: 1,
        documents: 0,
        sections: 1,
        chunks: 1,
        technicalRecords: 1,
        pages: 1,
        figures: 1,
        tables: 1,
        overrides: 0,
        indexedTerms: Object.keys(hybrid.postings).length,
        postings: 12,
      },
    },
    sources: [
      {
        sourceId: "ford-training-es",
        sourceUrn: "src:ford-training-es",
        title: "Capacitación Técnica 24V",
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
        copyrightNotes: "Synthetic",
        pageCount: 99,
        sectionCount: 1,
        figureCount: 1,
        tableCount: 1,
      },
    ],
    documents: [],
    sections: [
      {
        schemaVersion: SCHEMA_VERSION,
        id: "sec:ford-training-es:sec-04",
        kind: "knowledge_topic",
        sourceId: "ford-training-es",
        title: "Gestión electrónica PCM",
        hierarchy: ["04 PCM"],
        domain: "diagnostics",
        system: "diagnostics",
        language: "es",
        publicationStatus: "public",
        reviewStatus: "agent_reviewed",
        extractionStatus: "ocr_fallback",
        verificationStatus: "agent_reviewed",
        extractionMethod: "ocr_tesseract",
        applicability: {
          make: "Ford",
          model: "Probe",
          generation: "2G (1993-1997)",
          years: { from: 1993, to: 1993 },
          engines: ["KL-DE 2.5L V6"],
          transmissions: ["G25M-R 5MT"],
          markets: ["Europe"],
        },
        figureIds: ["fig:ford-training-es:p0061-01"],
        tableIds: ["tbl:ford-training-es:p0061-01"],
        webUrl: "/knowledge/diagnostics/sec-04/",
        markdownUrl: "/md/knowledge/diagnostics/sec-04.md",
        contentSha256: "f".repeat(64),
        provenance: [],
        discrepancies: [],
        pendingQuestions: [],
        tags: [],
      },
    ],
    chunks: [chunkEntry],
    technicalRecords: [techRec],
    pages: [
      {
        pageId: "page:ford-training-es:p0061",
        sourceId: "ford-training-es",
        physicalPage: 61,
        printedPage: "58",
        sectionId: "sec:ford-training-es:sec-04",
        contentType: "mixed",
        extractionMethod: "ocr_tesseract",
        reviewStatus: "agent_reviewed",
        extractionStatus: "ocr_fallback",
        verificationStatus: "agent_reviewed",
        publicationStatus: "public",
        ocrMeanConfidence: 87.5,
        anomalies: [],
        figureIds: ["fig:ford-training-es:p0061-01"],
        tableIds: ["tbl:ford-training-es:p0061-01"],
        pageWebUrl: "https://media.probearchive.org/media/p0061.web.webp",
        pageMasterUrl: "https://media.probearchive.org/media/p0061.master.png",
        sectionWebUrl: "/knowledge/diagnostics/sec-04/#page-p0061",
      },
    ],
    figures: [
      {
        figureId: "fig:ford-training-es:p0061-01",
        sourceId: "ford-training-es",
        physicalPage: 61,
        printedPage: "58",
        sectionId: "sec:ford-training-es:sec-04",
        title: "Caja de diagnósticos",
        caption: "Esquema 60 pines",
        figureKind: "electrical_schematic",
        legibilityReview: "agent_reviewed",
        extractionStatus: "layout_reconstructed",
        verificationStatus: "agent_reviewed",
        publicationStatus: "public",
        webAssetUrl: "https://media.probearchive.org/media/fig61.web.webp",
        masterAssetUrl: "https://media.probearchive.org/media/fig61.master.png",
        sectionWebUrl: "/knowledge/diagnostics/sec-04/",
      },
    ],
    tables: [
      {
        tableId: "tbl:ford-training-es:p0061-01",
        sourceId: "ford-training-es",
        physicalPage: 61,
        printedPage: "58",
        sectionId: "sec:ford-training-es:sec-04",
        title: "Tabla PCM STO",
        visualReferenceFigureId: "fig:ford-training-es:p0061-01",
        rowCount: 1,
        columnCount: 2,
        columns: ["PCM", "Función"],
        rows: [["1F", "STO"]],
        units: ["V"],
        extractionMethod: "ocr_tesseract",
        reviewStatus: "agent_reviewed",
        extractionStatus: "layout_reconstructed",
        verificationStatus: "agent_reviewed",
        reconstructionQuality: "structured_high",
        warnings: [],
        publicationStatus: "public",
        visualFigureWebUrl: "https://media.probearchive.org/media/fig61.web.webp",
        visualFigureMasterUrl: "https://media.probearchive.org/media/fig61.master.png",
        sectionWebUrl: "/knowledge/diagnostics/sec-04/",
      },
    ],
    indices: {
      hybrid,
      chunks: buildPrecomputedIndex([chunkEntryToBuildableDoc(chunkEntry)]),
      sections: buildPrecomputedIndex([]),
    },
  };
  return new ProbeRetrievalService(bundle);
}

describe("@probe/api routes, OpenAPI 3.1 contract, ETag & deterministic pagination", () => {
  it("serves all /v1 routes, OpenAPI spec, ETag 304, HEAD, and GET/POST search identically", async () => {
    const app = createApiApp({
      service: buildFixtureService(),
      securityPolicy: { accessMode: "open", corsAllowedOrigins: ["*"] },
      logSink: () => {},
    });

    const paths = [
      "/health",
      "/v1/openapi.json",
      "/v1/manifest",
      "/v1/sources",
      "/v1/sources/ford-training-es",
      "/v1/search?q=PCM+1F+STO&limit=1&offset=0",
      "/v1/chunks/chk%3Aford-training-es%3Asec-04%3A001",
      "/v1/technical",
      "/v1/technical/ecu_terminal",
      "/v1/technical/records/tech%3Aecu_terminal%3Apcm-1f-sto",
      "/v1/pages/ford-training-es/61",
      "/v1/figures/fig%3Aford-training-es%3Ap0061-01",
      "/v1/tables/tbl%3Aford-training-es%3Ap0061-01",
    ];

    for (const p of paths) {
      const res = await app.handleRequest(new Request(`http://127.0.0.1:4380${p}`));
      expect(res.status, p).toBe(200);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("x-probe-release-id")).toBe("20261203t120000z-public-def5678");
    }

    // OpenAPI 3.1 contract validation
    const oapiRes = await app.handleRequest(new Request("http://127.0.0.1:4380/v1/openapi.json"));
    const oapi = (await oapiRes.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(oapi.openapi).toBe("3.1.0");
    expect(Object.keys(oapi.paths)).toEqual(
      expect.arrayContaining([
        "/health",
        "/v1/openapi.json",
        "/v1/manifest",
        "/v1/sources",
        "/v1/sources/{sourceId}",
        "/v1/search",
        "/v1/chunks/{chunkId}",
        "/v1/technical",
        "/v1/technical/{domain}",
        "/v1/technical/records/{recordId}",
        "/v1/pages/{sourceId}/{page}",
        "/v1/figures/{figureId}",
        "/v1/tables/{tableId}",
      ]),
    );

    // ETag + 304 + HEAD verification
    const firstSearch = await app.handleRequest(
      new Request("http://127.0.0.1:4380/v1/search?q=PCM+1F&limit=1&offset=0"),
    );
    const etag = firstSearch.headers.get("etag");
    expect(etag).toBeTruthy();

    const cachedSearch = await app.handleRequest(
      new Request("http://127.0.0.1:4380/v1/search?q=PCM+1F&limit=1&offset=0", {
        headers: { "If-None-Match": etag! },
      }),
    );
    expect(cachedSearch.status).toBe(304);
    expect(await cachedSearch.text()).toBe("");

    const headSearch = await app.handleRequest(
      new Request("http://127.0.0.1:4380/v1/search?q=PCM+1F&limit=1&offset=0", {
        method: "HEAD",
      }),
    );
    expect(headSearch.status).toBe(200);
    expect(await headSearch.text()).toBe("");

    // Deterministic pagination page 1 vs page 2 + POST parity
    const page1 = (await firstSearch.json()) as {
      pagination: { total: number; hasMore: boolean; nextOffset: number | null };
      results: Array<{ id: string }>;
    };
    expect(page1.pagination.total).toBe(2);
    expect(page1.pagination.hasMore).toBe(true);
    expect(page1.pagination.nextOffset).toBe(1);

    const postSearch = await app.handleRequest(
      new Request("http://127.0.0.1:4380/v1/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: "PCM 1F", limit: 1, cursor: "1" }),
      }),
    );
    expect(postSearch.status).toBe(200);
    const page2 = (await postSearch.json()) as {
      results: Array<{ id: string }>;
    };
    expect(page2.results).toHaveLength(1);
    expect(page2.results[0]!.id).not.toBe(page1.results[0]!.id);

    // B1 regression: HTTP search containing "constructor" / "toString" returns 200
    const protoWordSearch = await app.handleRequest(
      new Request("http://127.0.0.1:4380/v1/search?q=PCM+constructor+toString"),
    );
    expect(protoWordSearch.status).toBe(200);

    // NB3: Technical record without extractionStatus must not invent "auto_extracted"
    const techHitSearch = await app.handleRequest(
      new Request("http://127.0.0.1:4380/v1/search?q=PCM+1F+STO&mode=technical&limit=1"),
    );
    const techHitJson = (await techHitSearch.json()) as {
      results: Array<{ verification: { extractionStatus?: string } }>;
    };
    expect(techHitJson.results[0]?.verification.extractionStatus).toBeUndefined();

    // B2 regression: unparseable variant filters return 400 (never silent unfiltered hits)
    for (const badFilterPath of [
      "/v1/search?q=PCM&engine=V8+5.0L",
      "/v1/search?q=PCM&year=1986",
      "/v1/search?q=PCM&market=Australia",
      "/v1/search?q=PCM&transmission=CVT",
    ]) {
      const badRes = await app.handleRequest(new Request(`http://127.0.0.1:4380${badFilterPath}`));
      expect(badRes.status, badFilterPath).toBe(400);
    }

    const badPostFilter = await app.handleRequest(
      new Request("http://127.0.0.1:4380/v1/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: "PCM", filters: { engine: "V8 5.0L" } }),
      }),
    );
    expect(badPostFilter.status).toBe(400);
  });
});
