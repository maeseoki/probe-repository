import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { computeOverridesDigestForPage } from "../src/shared.js";
import { detectStructuredTableRegionsOnPage, assessTableReconstructionQuality } from "../src/figures/table-detector.js";
import { detectScanCorruptionBands } from "../src/adapters/sharp.adapter.js";
import { runValidation } from "../src/validation/index.js";

const roots: string[] = [];
async function tempRoot() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "probe-phase3-"));
  roots.push(root);
  return root;
}
afterEach(async () => Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true }))));

describe("phase 3 override, table, and scan regressions", () => {
  it("invalidates a page digest immediately for page, table, and figure overrides only", async () => {
    const root = await tempRoot();
    const before = await computeOverridesDigestForPage(root, "demo", 1);
    const file = path.join(root, "overrides/demo/tables/tbl_demo_p0001-01.override.json");
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, '{"value":1}');
    const created = await computeOverridesDigestForPage(root, "demo", 1);
    expect(created).not.toBe(before);
    expect(await computeOverridesDigestForPage(root, "demo", 2)).toBe("no-overrides");
    await fs.writeFile(file, '{"value":2}');
    expect(await computeOverridesDigestForPage(root, "demo", 1)).not.toBe(created);
    for (const [kind, name] of [["pages", "p0001.override.json"], ["figures", "fig_demo_p0001-01.override.json"]]) {
      const target = path.join(root, "overrides/demo", kind, name);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, "{}");
    }
    expect(await computeOverridesDigestForPage(root, "demo", 1)).not.toBe(created);
  });

  it("validates declarative overrides and rejects agent-only human_verified claims", async () => {
    const root = await tempRoot();
    await fs.mkdir(path.join(root, "sources"), { recursive: true });
    await fs.writeFile(path.join(root, "sources/registry.yaml"), `schemaVersion: "1.0.0"\nupdatedAt: "2026-01-01"\nsources:\n  - schemaVersion: "1.0.0"\n    sourceId: demo\n    sourceUrn: src:demo\n    title: Synthetic fixture\n    originalFilename: fixture.pdf\n    relativePath: sources/originals/fixture.pdf\n    sha256: ${"a".repeat(64)}\n    sizeBytes: 0\n    pageCount: 1\n    pdfVersion: "1.7"\n    languages: [en]\n    applicability: {}\n    publicationStatus: private_only\n    copyrightNotes: Synthetic test fixture\n    hasBookmarks: false\n    hasPageLabels: false\n    hasEmbeddedDigitalText: false\n    ocrStatus: unknown\n`);
    const overrideDir = path.join(root, "overrides/demo/pages");
    await fs.mkdir(overrideDir, { recursive: true });
    const overridePath = path.join(overrideDir, "page_demo_p0001.override.json");
    const override = (reviewerType: "human" | "multimodal_agent") => ({
      overrideId: "ovr:demo:page-p0001", targetKind: "page", targetId: "page:demo:p0001", sourceId: "demo", physicalPage: 1,
      reviewer: { id: "reviewer", reviewerType, timestamp: "2026-01-01" }, validationStatus: "human_verified",
      visualEvidence: ["corpus/demo/pages/p0001.png"], originalExtractedContent: {}, correctedContent: {}, correctionReason: "checked",
    });
    await fs.writeFile(overridePath, JSON.stringify(override("multimodal_agent")));
    let report = await runValidation({ repoRoot: root });
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.message.includes("without human reviewerType"))).toBe(true);
    await fs.writeFile(overridePath, JSON.stringify(override("human")));
    report = await runValidation({ repoRoot: root });
    expect(report.ok).toBe(true);
  });

  it("finds borderless torque rows and rejects prose and procedural lists", () => {
    const make = (rows: string[][]) => rows.flatMap((row, ri) => row.map((text, ci) => ({
      level: 5, pageNum: 1, blockNum: 1, parNum: 1, lineNum: ri + 1, wordNum: ci + 1,
      left: ci === 0 ? 70 : 360, top: 100 + ri * 38, width: Math.max(28, text.length * 8), height: 18, conf: 95, text,
    })));
    const opts = (tokens: ReturnType<typeof make>) => ({ tokens, ocrScale: { sx: 1, sy: 1 }, pageWidthPx: 800, pageHeightPx: 1000, sourceId: "demo", physicalPage: 1, printedPage: "1", contentTypeHint: "table" });
    const table = detectStructuredTableRegionsOnPage(opts(make([
      ["Torque specifications"], ["Component", "Specification"], ["Cylinder head", "14 to 18 ft-lbs"], ["Spark plug", "25 Nm"], ["Wheel lug", "80 ft-lbs"],
    ])));
    expect(table.length).toBeGreaterThan(0);
    expect(table[0]?.category).toBe("torque");
    const quality = assessTableReconstructionQuality({
      columns: ["Component", "Torque"],
      rows: [
        ["Cylinder head", "14 to 18 ft-lbs"],
        ["Spark plug", "25 Nm"],
        ["Wheel lug", "80 ft-lbs"],
      ],
      hasOverride: false,
      isHumanVerified: false,
    });
    expect(quality.metrics.headerRowPresent).toBe(true);
    expect(quality.reconstructionQuality).toBe("structured_medium");
    expect(
      assessTableReconstructionQuality({
        columns: ["Component", "Torque"],
        rows: [
          ["Cylinder head", "14 to 18 ft-lbs"],
          ["Spark plug", "25 Nm"],
        ],
        hasOverride: true,
        isHumanVerified: false,
      }).reconstructionQuality,
    ).toBe("structured_high");
    expect(detectStructuredTableRegionsOnPage(opts(make([
      ["The engine uses a carefully designed cooling system", "which keeps temperatures stable in all conditions"],
      ["Regular service helps prevent unexpected failures", "and extends the life of important components"],
      ["Technicians should inspect the vehicle before repairs", "because small problems can become expensive later"],
      ["Always follow the recommended service procedure", "when working around moving engine components"],
    ])))).toEqual([]);
    expect(detectStructuredTableRegionsOnPage(opts(make([
      ["1.", "Disconnect the negative battery cable first"], ["2.", "Remove the air cleaner assembly carefully"],
      ["3.", "Inspect the connector for corrosion damage"], ["4.", "Install the replacement component securely"],
    ])))).toEqual([]);
  });

  it("detects a flat gray corruption band and ignores clean white and dark pages", async () => {
    const root = await tempRoot();
    const white = path.join(root, "white.png");
    const cover = path.join(root, "cover.png");
    const band = path.join(root, "band.png");
    await sharp({ create: { width: 800, height: 1000, channels: 3, background: "white" } }).png().toFile(white);
    await sharp({ create: { width: 800, height: 1000, channels: 3, background: { r: 45, g: 45, b: 45 } } }).png().toFile(cover);
    await sharp({ create: { width: 800, height: 1000, channels: 3, background: "white" } }).composite([{ input: { create: { width: 800, height: 200, channels: 3, background: { r: 128, g: 128, b: 128 } } }, top: 400, left: 0 }]).png().toFile(band);
    const detected = await detectScanCorruptionBands(band);
    expect(detected.corrupted).toBe(true);
    expect(detected.bands.some((item) => item.reason === "flat_gray_band")).toBe(true);
    expect((await detectScanCorruptionBands(white)).corrupted).toBe(false);
    expect((await detectScanCorruptionBands(cover)).corrupted).toBe(false);
  });
});
