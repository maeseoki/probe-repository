import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ApplicabilitySchema,
  makeFigureId,
  makeKnowledgeId,
  makePageId,
  makeProjectId,
  makeSectionId,
  makeSourceUrn,
  makeTableId,
  parseMarkdownUnit,
  serializeMarkdownUnit,
  SectionUnitFrontmatterSchema,
  CorpusManifestSchema,
  ReviewQueueItemSchema,
  ExportProfilesConfigSchema,
  PageIndexItemSchema,
  TableIndexItemSchema,
  ReviewStatusSchema,
  ExtractionStatusSchema,
  VerificationStatusSchema,
  DeclarativeOverrideSchema,
  SemanticChunkSchema,
  TechnicalRecordSchema,
  QueryBenchmarkItemSchema,
  ReleaseManifestSchema,
  RetrievalBundleManifestSchema,
  formatVersionedMediaPath,
  derivePairedAssetRelativePaths,
  makeChunkId,
  makeTechRecordId,
  makeOverrideId,
} from "../src/index.js";
import { buildJsonSchemaObjects } from "../src/generate-schemas.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("canonical schemas and identifiers", () => {
  it("accepts the expanded review statuses", () => {
    for (const status of ["partially_recovered", "illegible_or_damaged", "reviewed"] as const) {
      expect(ReviewStatusSchema.parse(status)).toBe(status);
    }
  });

  it("validates corpus accounting and review queue contracts", () => {
    expect(CorpusManifestSchema.parse({
      schemaVersion: "1.0.0", generatedAt: "2026-01-01T00:00:00Z", totalExpectedPages: 1,
      totalRecordedPages: 1, complete: true,
      sources: [{ sourceId: "ford-probe", expectedPageCount: 1, recordedPageCount: 1,
        missingPhysicalPages: [], blankOrDividerPages: 0, pagesWithMasterImage: 1,
        pagesWithWebImage: 1, pagesWithOcrText: 1, sectionCount: 1, figureCount: 0,
        tableCount: 0, reviewQueueCount: 0, byContentType: {}, byReviewStatus: {}, storageBytesByArtifact: {} }],
      totalsByReviewStatus: {}, totalsByContentType: {}, totalFigures: 0, totalTables: 0,
      totalSections: 1, totalReviewQueueItems: 0, storageBytes: {},
    }).complete).toBe(true);
    expect(ReviewQueueItemSchema.parse({
      schemaVersion: "1.0.0", issueId: "issue-1", sourceId: "ford-probe", physicalPage: 1,
      chapterId: "engine", issueType: "other", region: "page", priority: "low", evidence: {},
      extractionMethod: "ocr_tesseract", reviewStatus: "pending_review", description: "Check page",
    }).printedPage).toBe("unknown");
  });

  it("validates export profiles and page/table index items", () => {
    expect(ExportProfilesConfigSchema.parse({ schemaVersion: "1.0.0", profiles: {
      public: { description: "Public", allowedPublicationStatuses: ["public"] },
    } }).profiles.public?.excludeTags).toEqual(["personal_note", "do_not_publish"]);
    expect(PageIndexItemSchema.parse({ schemaVersion: "1.0.0", pageId: "page:ford-probe:p0001",
      sourceId: "ford-probe", physicalPage: 1, printedPage: "unknown", contentType: "scanned_text",
      extractionMethod: "ocr_tesseract", reviewStatus: "reviewed", ocrMeanConfidence: null, anomalies: []
    }).reviewStatus).toBe("reviewed");
    expect(TableIndexItemSchema.parse({ schemaVersion: "1.0.0", tableId: "tbl:ford-probe:p0001-01",
      sourceId: "ford-probe", physicalPage: 1, printedPage: "unknown", title: "Specs",
      visualReferenceFigureId: "fig:ford-probe:p0001-01", rowCount: 1, columnCount: 2,
      extractionMethod: "manual_transcription", reviewStatus: "human_verified", publicationStatus: "public"
    }).columnCount).toBe(2);
  });
  it("creates stable identifiers and rejects invalid source slugs", () => {
    expect(makeSourceUrn("ford-probe")).toBe("src:ford-probe");
    expect(makeSectionId("ford-probe", "Engine & Cooling")).toBe("sec:ford-probe:engine-cooling");
    expect(makePageId("ford-probe", 2)).toBe("page:ford-probe:p0002");
    expect(makeFigureId("ford-probe", 2, 1)).toBe("fig:ford-probe:p0002-01");
    expect(makeTableId("ford-probe", 2, 1)).toBe("tbl:ford-probe:p0002-01");
    expect(makeKnowledgeId("Engine", "Fuel injection")).toBe("kb:engine:fuel-injection");
    expect(makeProjectId("OBD I diagnostics")).toBe("proj:obd-i-diagnostics");
    expect(() => makeSourceUrn("Ford Probe")).toThrow();
    expect(() => makePageId("ford-probe", 0)).toThrow();
  });

  it("round-trips strict Markdown frontmatter", () => {
    const unit = SectionUnitFrontmatterSchema.parse({
      schemaVersion: "1.0.0", id: "kb:engine:cooling", kind: "knowledge_topic",
      title: "Cooling system", domain: "engine", language: "en",
      applicability: { generation: "unknown", years: "unknown", engines: ["unknown"], transmissions: ["unknown"], markets: ["unknown"] },
      extractionMethod: "manual_curation", reviewStatus: "human_verified", publicationStatus: "public",
      provenance: [{ sourceId: "ford-probe", edition: "Test edition", physicalPages: { start: 1, end: 1 }, printedPages: "unknown" }],
    });
    const markdown = serializeMarkdownUnit(unit, "A verified summary.");
    expect(parseMarkdownUnit(markdown)).toEqual({ frontmatter: unit, body: "A verified summary.\n" });
    expect(() => parseMarkdownUnit("---\nid: invalid\n---\ntext")).toThrow();
  });

  it("requires explicit unknown applicability values when supplied", () => {
    expect(ApplicabilitySchema.parse({ generation: "unknown", years: "unknown", engines: ["unknown"], transmissions: ["unknown"], markets: ["unknown"] }).generation).toBe("unknown");
    expect(() => ApplicabilitySchema.parse({ generation: "2G?" })).toThrow();
  });

  it("matches all generated JSON Schema files", () => {
    for (const { filename, jsonSchema } of buildJsonSchemaObjects()) {
      const actual = JSON.parse(fs.readFileSync(path.join(repoRoot, "schemas/v1", filename), "utf8"));
      expect(actual, filename).toEqual(jsonSchema);
    }
    expect(buildJsonSchemaObjects()).toHaveLength(18);
  });

  it("formats deterministic content-hash versioned media keys without double-hashing", () => {
    const hash = "0123456789abcdef".repeat(4);
    expect(formatVersionedMediaPath("corpus/ford-training-es/pages/p0060.master.png", hash, "content-hash")).toBe(
      "/media/corpus/ford-training-es/pages/p0060.0123456789ab.master.png",
    );
    expect(formatVersionedMediaPath("corpus/ford-training-es/pages/web/p0060.web.webp", hash, "content-hash")).toBe(
      "/media/corpus/ford-training-es/pages/web/p0060.0123456789ab.web.webp",
    );
    expect(
      formatVersionedMediaPath("corpus/ford-training-es/pages/web/p0060.0123456789ab.web.webp", hash, "content-hash"),
    ).toBe("/media/corpus/ford-training-es/pages/web/p0060.0123456789ab.web.webp");
    expect(formatVersionedMediaPath("corpus/haynes/figures/fig_haynes_p0004-01.png", hash, "none")).toBe(
      "/media/corpus/haynes/figures/fig_haynes_p0004-01.png",
    );
    expect(derivePairedAssetRelativePaths("corpus/ford-workshop-es/pages/p1465.master.png")).toEqual({
      masterRelPath: "corpus/ford-workshop-es/pages/p1465.master.png",
      webRelPath: "corpus/ford-workshop-es/pages/web/p1465.web.webp",
    });
  });

  it("validates ReleaseManifestSchema", () => {
    const manifest = ReleaseManifestSchema.parse({
      schemaVersion: "1.0.0",
      releaseId: "20261201t220000z-complete-e932db6",
      createdAt: "2026-12-01T22:00:00Z",
      environment: "local-preview",
      indexingPolicy: "noindex",
      profile: "complete",
      editionKind: "complete_edition",
      mediaVersioning: "content-hash",
      git: { commitSha: "e932db6", branch: "main", dirty: false, dirtyFilesCount: 0 },
      urls: { siteUrl: "http://127.0.0.1:4321", mediaBaseUrl: "http://127.0.0.1:4322" },
      cloudflareTarget: { workerName: "probe-archive", r2BucketName: "probe-archive-media" },
      sources: [],
      toolVersions: { node: "v24.16.0" },
      contractVersions: { coreSchemaVersion: "1.0.0", schemaCount: 17, schemasSha256: "a".repeat(64) },
      counts: {
        htmlPages: 165,
        staticWebFiles: 1500,
        markdownFiles: 141,
        chunkFiles: 859,
        indexFiles: 19,
        mediaObjects: 9680,
        mediaMasterPngs: 4840,
        mediaWebps: 4840,
        sections: 141,
        figures: 2905,
        tables: 298,
        technicalRecords: 61,
        overridesApplied: 93,
      },
      sizes: {
        webTotalBytes: 89000000,
        webMaxFileBytes: 2500000,
        webMaxFilePath: "_astro/app.js",
        mediaTotalBytes: 2856000000,
        mediaMasterBytes: 2682000000,
        mediaWebpBytes: 174000000,
        combinedTotalBytes: 2945000000,
      },
      cloudflareLimits: {
        workersStaticMaxFiles: 20000,
        workersStaticMaxFileBytes: 26214400,
        withinWorkersFreeLimits: true,
      },
      webArtifactsHash: "b".repeat(64),
      mediaArtifactsHash: "c".repeat(64),
      webManifestPath: "web-files.jsonl",
      mediaManifestPath: "media-objects.jsonl",
      validation: { ok: true, corpusValidationOk: true, errors: [], warnings: [] },
      deployment: { mediaUploaded: false, webDeployed: false, notes: [] },
    });
    expect(manifest.counts.htmlPages).toBe(165);

    const bundleManifest = RetrievalBundleManifestSchema.parse({
      releaseId: "20261202t153507z-complete-63007ed",
      createdAt: "2026-12-03T20:00:00Z",
      profile: "complete",
      editionKind: "complete_edition",
      environment: "production-access",
      indexingPolicy: "noindex",
      accessRecommendation: "authenticated_or_authorized",
      hasRestrictedSources: true,
      allowedPublicationStatuses: ["public", "private_only"],
      urls: {
        siteUrl: "https://probearchive.org",
        mediaBaseUrl: "https://media.probearchive.org",
        apiUrl: "https://api.probearchive.org",
      },
      gitCommitSha: "63007ed",
      contractVersions: {
        coreSchemaVersion: "1.0.0",
        schemaCount: 18,
        schemasSha256: "a".repeat(64),
      },
      webArtifactsHash: "b".repeat(64),
      mediaArtifactsHash: "c".repeat(64),
      bundleSha256: "d".repeat(64),
      bundleSizeBytes: 123456,
      sourceIds: ["ford-training-es"],
      counts: {
        sources: 1,
        documents: 18,
        sections: 141,
        chunks: 859,
        technicalRecords: 61,
        pages: 1935,
        figures: 2905,
        tables: 298,
        overrides: 93,
        indexedTerms: 5000,
        postings: 25000,
      },
    });
    expect(bundleManifest.hasRestrictedSources).toBe(true);
  });

  it("validates Phase 3 separated states, declarative overrides, chunks, and technical records", () => {
    expect(ExtractionStatusSchema.parse("layout_reconstructed")).toBe("layout_reconstructed");
    expect(VerificationStatusSchema.parse("multi_agent_cross_checked")).toBe("multi_agent_cross_checked");
    expect(makeChunkId("haynes", "sec-01-intro", 1)).toBe("chk:haynes:sec-01-intro:001");
    expect(makeTechRecordId("obd1_dtc", "dtc-16-egr")).toBe("tech:obd1_dtc:dtc-16-egr");
    expect(makeOverrideId("haynes", "p0189")).toBe("ovr:haynes:p0189");

    const overrideDoc = DeclarativeOverrideSchema.parse({
      schemaVersion: "1.0.0",
      overrideId: "ovr:haynes:p0189",
      targetKind: "page",
      targetId: "page:haynes:p0189",
      sourceId: "haynes",
      physicalPage: 189,
      printedPage: "7A-3",
      reviewer: {
        id: "sol",
        reviewerType: "multimodal_agent",
        model: "gpt-6.2-sol",
        timestamp: "2026-11-30T20:00:00Z",
      },
      validationStatus: "agent_reviewed",
      extractionStatus: "illegible_or_damaged",
      visualEvidence: ["corpus/haynes/pages/p0189/p0189.web.webp"],
      originalExtractedContent: { ocrCharCount: 400 },
      correctedContent: { anomalies: ["scan_band_corruption"] },
      correctionReason: "Horizontal tearing/ghosting visible across upper half of page.",
    });
    expect(overrideDoc.suppress).toBe(false);

    const chunkDoc = SemanticChunkSchema.parse({
      schemaVersion: "1.0.0",
      chunkId: "chk:haynes:sec-01:001",
      parentUnitId: "sec:haynes:sec-01",
      corpusLayer: "corpus",
      sourceId: "haynes",
      title: "Cooling System Flush",
      sectionTitle: "Cooling System",
      headingPath: ["Chapter 1", "Cooling System"],
      chunkIndex: 1,
      chunkCount: 2,
      tokenEstimate: 650,
      charCount: 2600,
      printedPages: ["1-12"],
      applicability: {
        generation: "2G (1993-1997)",
        years: { from: 1993, to: 1997 },
        engines: ["KL-DE 2.5L V6"],
        transmissions: ["unknown"],
        markets: ["US/Canada"],
      },
      extractionStatus: "auto_extracted",
      verificationStatus: "unverified",
      publicationStatus: "private_only",
      excerpt: "Drain radiator and flush cooling passages.",
      markdownUrl: "/md/chunks/manuals/haynes/chk-haynes-sec-01-001.md",
      htmlUrl: "/manuals/haynes/sec-01/#chk-haynes-sec-01-001",
      bodyMarkdown: "Drain radiator and flush cooling passages.",
    });
    expect(chunkDoc.chunkIndex).toBe(1);

    const techDoc = TechnicalRecordSchema.parse({
      schemaVersion: "1.0.0",
      recordId: "tech:obd1_dtc:dtc-16",
      domain: "obd1_dtc",
      title: "DTC 16 — EGR Valve Position Sensor",
      summary: "MECS / EEC-IV code 16 check on 1993–1994 KL-DE.",
      codeOrIdentifier: "16",
      componentName: "EGR Valve Position Sensor",
      system: "emissions",
      applicability: {
        generation: "2G (1993-1997)",
        years: { from: 1993, to: 1994 },
        engines: ["KL-DE 2.5L V6"],
        transmissions: ["unknown"],
        markets: ["US/Canada", "Spain/ES"],
      },
      variantScope: "cross_year_93_94_conditional",
      provenance: [
        {
          sourceId: "ford-training-es",
          edition: "Ford Probe 1993",
          physicalPages: { start: 42, end: 42 },
          printedPages: "unknown",
        },
      ],
      verificationStatus: "multi_agent_cross_checked",
      publicationStatus: "public",
    });
    expect(techDoc.variantScope).toBe("cross_year_93_94_conditional");

    const qDoc = QueryBenchmarkItemSchema.parse({
      id: "q01-dtc-check",
      category: "obd1_diagnostics",
      language: "es",
      query: "Cómo leer códigos DTC OBD-I en Probe 1993 2.5L",
      applicabilityTarget: { years: ["1993"], engines: ["2.5L_KL-DE"] },
      expectedDomains: ["obd1_dtc"],
      expectedKeywords: ["TEN", "GND"],
    });
    expect(qDoc.expectUnanswerableOrPartial).toBe(false);
  });
});
