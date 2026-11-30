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
    expect(buildJsonSchemaObjects()).toHaveLength(12);
  });
});
