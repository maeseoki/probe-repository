import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runValidation } from "../packages/pipeline/src/validation/index.js";

const roots: string[] = [];
async function tempRoot() { const root = await fs.mkdtemp(path.join(os.tmpdir(), "probe-validation-")); roots.push(root); return root; }
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true }))); });

async function writeRegistry(root: string) {
  await fs.mkdir(path.join(root, "sources"), { recursive: true });
  await fs.writeFile(path.join(root, "sources/registry.yaml"), JSON.stringify({
    schemaVersion: "1.0.0", updatedAt: "2026-01-01T00:00:00Z", sources: [{
      schemaVersion: "1.0.0", sourceId: "fixture", sourceUrn: "src:fixture", title: "Fixture",
      originalFilename: "fixture.pdf", relativePath: "sources/originals/fixture.pdf", sha256: "a".repeat(64),
      sizeBytes: 1, pageCount: 1, pdfVersion: "1.7", languages: ["en"],
      applicability: { generation: "unknown", years: "unknown", engines: ["unknown"], transmissions: ["unknown"], markets: ["unknown"] },
      publicationStatus: "private_only", copyrightNotes: "Synthetic test data", hasBookmarks: false,
      hasPageLabels: false, hasEmbeddedDigitalText: false, ocrStatus: "unknown",
    }],
  }));
}

describe("isolated validation fixtures", () => {
  it("validates a synthetic source registry without reading corpus or workspace", async () => {
    const root = await tempRoot();
    await writeRegistry(root);
    const report = await runValidation({ repoRoot: root });
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("reports page master SHA mismatches and missing web images", async () => {
    const root = await tempRoot(); await writeRegistry(root);
    const pageDir = path.join(root, "corpus/fixture/pages");
    await fs.mkdir(pageDir, { recursive: true });
    await fs.writeFile(path.join(pageDir, "p0001.master.png"), "synthetic image");
    await fs.writeFile(path.join(pageDir, "p0001.json"), JSON.stringify({
      schemaVersion: "1.0.0", pageId: "page:fixture:p0001", sourceId: "fixture", physicalPage: 1,
      contentType: "scanned_text", extractionMethod: "ocr_tesseract", ocrRequired: true, textLength: 0,
      pageImageMasterPath: "corpus/fixture/pages/p0001.master.png", pageImageMasterSha256: "b".repeat(64),
      pageImageWebPath: "corpus/fixture/pages/web/p0001.web.webp",
    }));
    const report = await runValidation({ repoRoot: root });
    expect(report.errors.some((issue) => issue.message.includes("pageImageMasterSha256 mismatch"))).toBe(true);
    expect(report.errors.some((issue) => issue.message.includes("Missing pageImageWebPath"))).toBe(true);
  });
});
