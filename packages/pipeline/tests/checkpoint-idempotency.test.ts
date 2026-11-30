import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { loadOrCreateCheckpoint, markCheckpointItem, saveCheckpoint, shouldSkipCheckpointItem, writeFileAtomic, sha256File } from "../src/index.js";
import { reconstructReadingOrderFromTsv } from "../src/conversion/index.js";

const roots: string[] = [];
async function tempRoot() { const root = await fs.mkdtemp(path.join(os.tmpdir(), "probe-tests-")); roots.push(root); return root; }
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true }))); });

describe("checkpoint persistence and idempotency", () => {
  it("atomically writes files and calculates SHA-256", async () => {
    const root = await tempRoot(); const file = path.join(root, "nested", "out.txt");
    await writeFileAtomic(file, "known bytes");
    expect(await fs.readFile(file, "utf8")).toBe("known bytes");
    expect(await sha256File(file)).toBe(crypto.createHash("sha256").update("known bytes").digest("hex"));
  });

  it("resumes completed work only while its output exists", async () => {
    const root = await tempRoot(); const out = path.join(root, "result.txt");
    await fs.writeFile(out, "done");
    let cp = await loadOrCreateCheckpoint({ repoRoot: root, sourceId: "sample", stage: "convert", sourceSha256: "a".repeat(64), toolVersionFingerprint: "test" });
    markCheckpointItem(cp, "p0001", "completed", "input", ["result.txt"]);
    await saveCheckpoint(root, cp);
    cp = await loadOrCreateCheckpoint({ repoRoot: root, sourceId: "sample", stage: "convert", sourceSha256: "a".repeat(64), toolVersionFingerprint: "test" });
    expect(shouldSkipCheckpointItem(cp, "p0001", "input", root, false)).toBe(true);
    expect(shouldSkipCheckpointItem(cp, "p0001", "input", root, true)).toBe(false);
    await fs.rm(out);
    expect(shouldSkipCheckpointItem(cp, "p0001", "input", root, false)).toBe(false);
    markCheckpointItem(cp, "p0002", "pending", "input", []);
    expect(shouldSkipCheckpointItem(cp, "p0002", "input", root, false)).toBe(false);
  });

  it("reconstructs columns top-to-bottom and flags low-confidence numbers", () => {
    const rows = [
      ["5", "1", "1", "1", "1", "1", "10", "10", "30", "10", "90", "left first"],
      ["5", "1", "1", "1", "2", "1", "200", "10", "30", "10", "90", "right first"],
      ["5", "1", "1", "1", "3", "1", "10", "40", "30", "10", "90", "left second"],
      ["5", "1", "1", "1", "4", "1", "200", "40", "30", "10", "60", "42"],
    ];
    const tsv = ["level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext", ...rows.map((r) => r.join("\t"))].join("\n");
    const result = reconstructReadingOrderFromTsv(tsv);
    expect(result.markdown.indexOf("left first")).toBeLessThan(result.markdown.indexOf("left second"));
    expect(result.markdown.indexOf("left second")).toBeLessThan(result.markdown.indexOf("right first"));
    expect(result.lowConfidenceNumericTokens).toContain("42 (60%)");
  });

  it("keeps ford-workshop-es FS and KL-DE structure nodes disjoint", async () => {
    const structurePath = path.resolve(
      path.dirname(new URL(import.meta.url).pathname),
      "../../../corpus/ford-workshop-es/structure.json",
    );
    try {
      const tree = JSON.parse(await fs.readFile(structurePath, "utf8")) as {
        nodes: Array<{ id: string; physicalPages: { start: number; end: number } }>;
      };
      const sorted = [...tree.nodes].sort((a, b) => a.physicalPages.start - b.physicalPages.start);
      for (let i = 1; i < sorted.length; i++) {
        expect(sorted[i]!.physicalPages.start).toBeGreaterThan(sorted[i - 1]!.physicalPages.end);
      }
      expect(sorted.some((n) => n.id === "03-01b-motor-25l-v6")).toBe(true);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  });
});
