import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { extractMultiBlockTableFromTsv } from "../src/figures/table-extractor.js";
import { analyzeAndOrderLayoutFromTsv, extractPrintedPageFromEdges } from "../src/conversion/layout-analyzer.js";
import { loadPageOverride, loadTableOverride } from "../src/shared.js";

const roots: string[] = [];
async function tempRoot() { const root = await fs.mkdtemp(path.join(os.tmpdir(), "probe-phase2-")); roots.push(root); return root; }
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true }))); });

function tsv(words: Array<{ text: string; x: number; y: number; block: number; line: number; conf?: number }>, width = 600, height = 800) {
  const header = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
  const lines = [`1\t1\t0\t0\t0\t0\t0\t0\t${width}\t${height}\t-1\t`];
  words.forEach((w, i) => lines.push(`5\t1\t${w.block}\t1\t${w.line}\t${i + 1}\t${w.x}\t${w.y}\t35\t16\t${w.conf ?? 95}\t${w.text}`));
  return [header, ...lines].join("\n");
}

describe("phase 2 extraction and layout contracts", () => {
  it("splits parallel table blocks, keeps wrapped rows, and reports low confidence", () => {
    const tokens = Array.from({ length: 10 }, (_, i) => [
      { text: i === 0 ? "14" : `L${i}`, conf: i === 0 ? 40 : 95, x: 20, y: 20 + i * 30, w: 24, h: 12 },
      { text: `A${i}`, conf: 95, x: 100, y: 20 + i * 30, w: 24, h: 12 },
      { text: i === 0 ? "18" : `R${i}`, conf: 95, x: 350, y: 20 + i * 30, w: 24, h: 12 },
      { text: `B${i}`, conf: 95, x: 430, y: 20 + i * 30, w: 24, h: 12 },
    ]).flat()
      .map((w, i) => ({ level: 5, pageNum: 1, blockNum: 1, parNum: 1, lineNum: i, wordNum: 1, left: w.x, top: w.y, width: w.w, height: w.h, conf: w.conf, text: w.text }));
    tokens.push({ level: 5, pageNum: 1, blockNum: 1, parNum: 1, lineNum: 20, wordNum: 1, left: 20, top: 32, width: 80, height: 12, conf: 95, text: "de continuación" });
    const result = extractMultiBlockTableFromTsv(tokens, { x: 0, y: 0, width: 600, height: 400 }, 600, 800);
    expect(result.blockCount).toBe(2);
    expect(result.rows.flat().join(" ")).toContain("Bloque 2");
    expect(result.rows.flat().join(" ")).toContain("14 de continuación");
    expect(result.warnings.join(" ")).toContain("baja confianza");
  });

  it("orders two and three columns by XY-Cut without interleaving", () => {
    const words = [
      { text: "izq1", x: 20, y: 120, block: 1, line: 1 }, { text: "der1", x: 350, y: 120, block: 2, line: 1 },
      { text: "izq2", x: 20, y: 180, block: 1, line: 2 }, { text: "der2", x: 350, y: 180, block: 2, line: 2 },
    ];
    const two = analyzeAndOrderLayoutFromTsv({ tsv: tsv(words), sourceId: "haynes", physicalPage: 75 });
    expect(two.markdown.indexOf("izq2")).toBeLessThan(two.markdown.indexOf("der1"));
    const three = analyzeAndOrderLayoutFromTsv({ tsv: tsv([
      { text: "c1a", x: 10, y: 100, block: 1, line: 1 }, { text: "c2a", x: 210, y: 100, block: 2, line: 1 }, { text: "c3a", x: 410, y: 100, block: 3, line: 1 },
      { text: "c1b", x: 10, y: 150, block: 1, line: 2 }, { text: "c2b", x: 210, y: 150, block: 2, line: 2 }, { text: "c3b", x: 410, y: 150, block: 3, line: 2 },
    ]), sourceId: "haynes", physicalPage: 75 });
    expect(three.detectedColumns).toBe(3);
    expect(three.markdown).toContain("c1b");
    expect(three.markdown).toContain("c2b");
  });

  it("masks figure words and extracts printed folios", () => {
    const result = analyzeAndOrderLayoutFromTsv({ tsv: tsv([
      { text: "prosa", x: 20, y: 150, block: 1, line: 1 }, { text: "etiqueta", x: 210, y: 150, block: 2, line: 1 },
      { text: "75", x: 250, y: 760, block: 3, line: 1 },
    ]), sourceId: "haynes", physicalPage: 75, pageWidthPx: 600, pageHeightPx: 800, figures: [{
      schemaVersion: "1.0.0", figureId: "fig:haynes:p0001-01", sourceId: "haynes", physicalPage: 1,
      printedPage: "unknown", sectionId: "sec:haynes:test", title: "diagram", caption: "", figureKind: "mechanical_diagram",
      crop: { coordinateSystem: "pixel_top_left", pageWidthPx: 600, pageHeightPx: 800, x: 180, y: 120, width: 100, height: 80 },
      extractionMode: "region_crop", publicationStatus: "private_only", legibilityReview: "pending_review",
      masterAsset: { path: "corpus/haynes/figures/a.png", format: "png", lossless: true, widthPx: 100, heightPx: 100, sizeBytes: 1, sha256: "a".repeat(64) },
      webAsset: { path: "corpus/haynes/figures/a.webp", format: "webp", lossless: false, widthPx: 100, heightPx: 100, sizeBytes: 1, sha256: "b".repeat(64) },
    }] });
    expect(result.maskedFigureWords).toBe(1);
    expect(result.markdown).not.toContain("etiqueta");
    expect(extractPrintedPageFromEdges({ sourceId: "haynes", physicalPage: 75, headerLines: [], footerLines: [{ left: 0, top: 760, right: 20, bottom: 775, text: "14 to 18 IND-3", lowConfNumericTokens: [] }] }).printedPage).toBe("IND-3");
  });

  it("loads table and page overrides from an isolated fixture directory", async () => {
    const root = await tempRoot();
    const tablePath = path.join(root, "overrides/demo/tables/tbl_demo_p0001-01.override.json");
    const pagePath = path.join(root, "overrides/demo/pages/p0001.override.json");
    await fs.mkdir(path.dirname(tablePath), { recursive: true }); await fs.mkdir(path.dirname(pagePath), { recursive: true });
    await fs.writeFile(tablePath, JSON.stringify({ tableId: "tbl:demo:p0001-01", verifiedBy: "reviewer", verifiedAt: "2026-01-01", reviewStatus: "human_verified" }));
    await fs.writeFile(pagePath, JSON.stringify({ pageId: "page:demo:p0001", verifiedBy: "reviewer", verifiedAt: "2026-01-01", reviewStatus: "reviewed" }));
    expect((await loadTableOverride(root, "demo", "tbl:demo:p0001-01"))?.override.reviewStatus).toBe("human_verified");
    expect((await loadPageOverride(root, "demo", 1))?.override.reviewStatus).toBe("reviewed");
  });
});
