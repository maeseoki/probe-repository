import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { runExport } from "../packages/pipeline/src/indexing/index.js";
import { serializeMarkdownUnit } from "../packages/core/src/index.js";
import { loadSourceRegistry } from "../packages/pipeline/src/shared.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtureRootPromise = fs.mkdtemp(path.join(os.tmpdir(), "probe-export-security-"));
afterAll(async () => fs.rm(await fixtureRootPromise, { recursive: true, force: true }));

async function createFixture(root: string) {
  await fs.mkdir(path.join(root, "sources"), { recursive: true });
  const sourceId = "ford-training-es";
  const source = (await loadSourceRegistry(repoRoot)).sources.find((entry) => entry.sourceId === sourceId)!;
  await fs.writeFile(path.join(root, "sources/registry.yaml"), JSON.stringify({ schemaVersion: "1.0.0", updatedAt: new Date().toISOString(), sources: [source] }));
  const figId = "fig:ford-training-es:p0001-01";
  const tableId = "tbl:ford-training-es:p0001-01";
  const corpusDir = path.join(root, "corpus", sourceId);
  const masterPath = `corpus/${sourceId}/figures/${figId}.png`;
  const webPath = `corpus/${sourceId}/figures/${figId}.webp`;
  await fs.mkdir(path.join(corpusDir, "sections"), { recursive: true });
  const master = Buffer.from("private master image bytes"); const web = Buffer.from("private web image bytes");
  await fs.mkdir(path.dirname(path.join(root, masterPath)), { recursive: true });
  await fs.writeFile(path.join(root, masterPath), master); await fs.writeFile(path.join(root, webPath), web);
  const fig = {
    schemaVersion: "1.0.0", figureId: figId, sourceId, physicalPage: 1, printedPage: "unknown",
    sectionId: "sec:ford-training-es:pilot", title: "Secret private figure", caption: "PRIVATE_FIGURE_SECRET",
    figureKind: "mechanical_diagram", crop: { coordinateSystem: "pixel_top_left", pageWidthPx: 100, pageHeightPx: 100, x: 0, y: 0, width: 100, height: 100 },
    extractionMode: "full_page_extract", publicationStatus: "private_only", legibilityReview: "pending_review",
    masterAsset: { path: masterPath, format: "png", lossless: true, widthPx: 100, heightPx: 100, sizeBytes: master.length, sha256: crypto.createHash("sha256").update(master).digest("hex") },
    webAsset: { path: webPath, format: "webp", lossless: false, widthPx: 100, heightPx: 100, sizeBytes: web.length, sha256: crypto.createHash("sha256").update(web).digest("hex") },
  };
  await fs.mkdir(path.join(corpusDir, "figures"), { recursive: true });
  await fs.writeFile(path.join(corpusDir, "figures", `${figId}.json`), JSON.stringify(fig));
  await fs.mkdir(path.join(corpusDir, "tables"), { recursive: true });
  await fs.writeFile(path.join(corpusDir, "tables", `${tableId}.json`), JSON.stringify({
    schemaVersion: "1.0.0", tableId, sourceId, physicalPage: 1, printedPage: "unknown", sectionId: fig.sectionId,
    title: "Secret private table", visualReferenceFigureId: figId, columns: ["Secret"], rows: [["PRIVATE_TABLE_SECRET"]],
    extractionMethod: "manual_transcription", reviewStatus: "pending_review", publicationStatus: "private_only",
  }));
  const base = { schemaVersion: "1.0.0", title: "Pilot secret section", sourceId, hierarchy: ["Engine"], language: "es", physicalPages: { start: 1, end: 1 }, printedPages: "unknown" as const, applicability: { generation: "unknown" as const, years: "unknown" as const, engines: ["unknown" as const], transmissions: ["unknown" as const], markets: ["unknown" as const] }, extractionMethod: "ocr_tesseract" as const, reviewStatus: "pending_review" as const, figureIds: [figId], tableIds: [tableId], provenance: [{ sourceId, edition: "fixture", physicalPages: { start: 1, end: 1 }, printedPages: "unknown" as const }] };
  await fs.writeFile(path.join(corpusDir, "sections", "pilot.md"), serializeMarkdownUnit({ ...base, id: "sec:ford-training-es:pilot", kind: "corpus_section", publicationStatus: "private_only" }, "PRIVATE_CORPUS_SECRET: confidential manual text."));
  await fs.mkdir(path.join(corpusDir, "pages", "web"), { recursive: true });
  await fs.writeFile(path.join(root, "corpus", sourceId, "pages/p0001.master.png"), "master page");
  await fs.writeFile(path.join(root, "corpus", sourceId, "pages/web/p0001.web.webp"), "web page");
  await fs.writeFile(path.join(corpusDir, "pages/p0001.json"), JSON.stringify({
    schemaVersion: "1.0.0", pageId: "page:ford-training-es:p0001", sourceId, physicalPage: 1,
    printedPage: "unknown", contentType: "scanned_text", extractionMethod: "ocr_tesseract",
    ocrRequired: true, textLength: 0, pageImageMasterPath: `corpus/${sourceId}/pages/p0001.master.png`,
    pageImageWebPath: `corpus/${sourceId}/pages/web/p0001.web.webp`, reviewStatus: "pending_review",
  }));
  await fs.mkdir(path.join(root, "knowledge", "engine"), { recursive: true });
  await fs.writeFile(path.join(root, "knowledge", "engine", "public.md"), serializeMarkdownUnit({ ...base, id: "kb:engine:public-topic", kind: "knowledge_topic", sourceId: undefined, hierarchy: [], domain: "engine", publicationStatus: "public", figureIds: [], tableIds: [], provenance: [{ sourceId, edition: "fixture", physicalPages: { start: 1, end: 1 }, printedPages: "unknown" }] }, "Publicly curated summary."));
  await fs.writeFile(path.join(root, "knowledge", "engine", "note.md"), serializeMarkdownUnit({ ...base, id: "kb:engine:personal-note", kind: "knowledge_topic", sourceId: undefined, hierarchy: [], domain: "engine", tags: ["personal_note"], publicationStatus: "public", figureIds: [], tableIds: [], provenance: [{ sourceId, edition: "fixture", physicalPages: { start: 1, end: 1 }, printedPages: "unknown" }] }, "PRIVATE_NOTE_SHOULD_NOT_EXPORT"));
  await fs.mkdir(path.join(root, "projects", "demo"), { recursive: true });
  await fs.writeFile(path.join(root, "projects/demo/public.md"), serializeMarkdownUnit({ ...base, id: "proj:demo", kind: "project_doc", sourceId: undefined, hierarchy: [], publicationStatus: "public", figureIds: [], tableIds: [], provenance: [{ sourceId, edition: "fixture", physicalPages: { start: 1, end: 1 }, printedPages: "unknown" }] }, "Public project citing a private source."));
}

describe("publication export security", () => {
  it("filters private corpus content from public exports and includes it in private exports", async () => {
    const root = await fixtureRootPromise; await createFixture(root);
    const pub = await runExport({ repoRoot: root, profile: "public" });
    const pubDir = pub.outputDir;
    for (const f of ["index/documents.json", "index/sections.jsonl", "index/figures.jsonl", "llms.txt", "md/knowledge/engine/public.md"]) expect(await fs.stat(path.join(pubDir, f))).toBeDefined();
    expect(await fs.stat(path.join(pubDir, "md/projects/demo/public.md"))).toBeDefined();
    await expect(fs.access(path.join(pubDir, "md/knowledge/engine/note.md"))).rejects.toThrow();
    expect(await fs.readFile(path.join(pubDir, "index/pages.jsonl"), "utf8")).not.toContain("page:ford-training-es:p0001");
    expect(await fs.readFile(path.join(pubDir, "md/projects/demo/public.md"), "utf8")).toContain("ford-training-es");
    await expect(fs.access(path.join(pubDir, "media/corpus"))).rejects.toThrow();
    await expect(fs.access(path.join(pubDir, "md/manuals"))).rejects.toThrow();
    const exportedFiles: string[] = [];
    async function walk(dir: string) { for (const entry of await fs.readdir(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) await walk(file); else exportedFiles.push(file); } }
    await walk(pubDir);
    for (const file of exportedFiles) { const content = await fs.readFile(file); expect(content.includes("PRIVATE_CORPUS_SECRET")).toBe(false); expect(content.includes("PRIVATE_FIGURE_SECRET")).toBe(false); expect(content.includes("PRIVATE_TABLE_SECRET")).toBe(false); }
    const priv = await runExport({ repoRoot: root, profile: "private" });
    expect(await fs.stat(path.join(priv.outputDir, "md/manuals/ford-training-es/engine/pilot.md"))).toBeDefined();
    expect(await fs.stat(path.join(priv.outputDir, "media/corpus/ford-training-es/figures/fig:ford-training-es:p0001-01.png"))).toBeDefined();
    expect((await fs.readFile(path.join(priv.outputDir, "md/manuals/ford-training-es/engine/pilot.md"), "utf8"))).toContain("PRIVATE_CORPUS_SECRET");
    expect((await fs.readFile(path.join(priv.outputDir, "index/figures.jsonl"), "utf8"))).toContain("fig:ford-training-es:p0001-01");
    expect((await fs.readFile(path.join(priv.outputDir, "index/pages.jsonl"), "utf8"))).toContain("page:ford-training-es:p0001");
  });

  it("honors full public corpus profiles, excluded tags, and absolute media URLs", async () => {
    const root = await fixtureRootPromise; await createFixture(root);
    await fs.writeFile(path.join(root, "sources/export-profiles.yaml"), JSON.stringify({
      schemaVersion: "1.0.0", profiles: {
        public: { description: "public", allowedPublicationStatuses: ["public"], includeCorpusManuals: false, excludeTags: ["personal_note", "do_not_publish"] },
        full_public_corpus: { description: "corpus", allowedPublicationStatuses: ["public", "private_only"], includeCorpusManuals: true, excludeTags: ["personal_note", "do_not_publish"] },
        private: { description: "private", allowedPublicationStatuses: ["public", "private_only", "restricted_unknown"], includeCorpusManuals: true, excludeTags: ["personal_note", "do_not_publish"] },
      },
    }));
    const full = await runExport({ repoRoot: root, profile: "full_public_corpus", mediaBaseUrl: "https://cdn.example.test" });
    const figJsonl = await fs.readFile(path.join(full.outputDir, "index/figures.jsonl"), "utf8");
    const tableJsonl = await fs.readFile(path.join(full.outputDir, "index/tables.jsonl"), "utf8");
    const pageJsonl = await fs.readFile(path.join(full.outputDir, "index/pages.jsonl"), "utf8");
    const markdown = await fs.readFile(path.join(full.outputDir, "md/manuals/ford-training-es/engine/pilot.md"), "utf8");
    expect(figJsonl).toContain("https://cdn.example.test/media/corpus/");
    expect(tableJsonl).toContain("https://cdn.example.test/media/corpus/");
    expect(pageJsonl).toContain("https://cdn.example.test/media/corpus/");
    expect(markdown).toContain("https://cdn.example.test/media/corpus/");
    await expect(fs.access(path.join(full.outputDir, "md/knowledge/engine/note.md"))).rejects.toThrow();
    const privateExport = await runExport({ repoRoot: root, profile: "private" });
    expect(await fs.stat(path.join(privateExport.outputDir, "md/manuals/ford-training-es/engine/pilot.md"))).toBeDefined();
    await expect(fs.access(path.join(privateExport.outputDir, "md/knowledge/engine/note.md"))).rejects.toThrow();
  });
});
