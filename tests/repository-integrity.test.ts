import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InventoryManifestSchema } from "../packages/core/src/index.js";
import { loadSourceRegistry } from "../packages/pipeline/src/shared.js";
import { runValidation } from "../packages/pipeline/src/validation/index.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
describe("repository integrity", () => {
  it("validates the source registry and inventory manifest", async () => {
    const registry = await loadSourceRegistry(repoRoot);
    expect(registry.sources.length).toBeGreaterThan(0);
    const inventory = InventoryManifestSchema.parse(JSON.parse(await fs.readFile(path.join(repoRoot, "reports/inventory.json"), "utf8")));
    expect(inventory.sources).toBeDefined();
  });

  it("reports no validation errors or broken figure/table references", async () => {
    const report = await runValidation({ repoRoot });
    expect(report.errors, JSON.stringify(report.errors, null, 2)).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("keeps pilot corpus sections private with valid page provenance and both figure assets", async () => {
    const corpus = path.join(repoRoot, "corpus");
    let sourceDirs: string[];
    try { sourceDirs = await fs.readdir(corpus); } catch { return; }
    const sectionFiles: string[] = [];
    for (const source of sourceDirs) {
      const dir = path.join(corpus, source, "sections");
      try { for (const name of await fs.readdir(dir)) if (name.endsWith(".md")) sectionFiles.push(path.join(dir, name)); } catch { /* no sections */ }
    }
    if (sectionFiles.length === 0) return;
    const { parseMarkdownUnit } = await import("../packages/core/src/index.js");
    const records = new Map<string, any>();
    async function findFigureRecords(dir: string) {
      let entries;
      try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await findFigureRecords(full);
        else if (entry.isFile() && entry.name.endsWith(".json")) {
          try { const value = JSON.parse(await fs.readFile(full, "utf8")); if (value.figureId) records.set(value.figureId, value); } catch { /* validation reports malformed records */ }
        }
      }
    }
    await findFigureRecords(corpus);
    for (const file of sectionFiles) {
      const { frontmatter: unit } = parseMarkdownUnit(await fs.readFile(file, "utf8"));
      expect(unit.physicalPages?.start).toBeGreaterThanOrEqual(1);
      expect(unit.printedPages === "unknown" || (typeof unit.printedPages === "object" && Boolean(unit.printedPages.start && unit.printedPages.end))).toBe(true);
      expect(unit.publicationStatus).toBe("private_only");
      for (const id of unit.figureIds) {
        const fig = records.get(id);
        expect(fig, `Missing figure record ${id}`).toBeDefined();
        expect(fig.publicationStatus).toBe("private_only");
        for (const [asset, format] of [[fig.masterAsset, "png"], [fig.webAsset, "webp"]] as const) {
          expect(asset.format).toBe(format);
          expect(await fs.stat(path.join(repoRoot, asset.path))).toBeDefined();
        }
      }
    }
  });
});
