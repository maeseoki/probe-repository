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
} from "../src/index.js";
import { buildJsonSchemaObjects } from "../src/generate-schemas.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("canonical schemas and identifiers", () => {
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
    expect(buildJsonSchemaObjects()).toHaveLength(9);
  });
});
