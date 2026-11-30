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
    const tsv = ["level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext", "1\t1\t0\t0\t0\t0\t0\t0\t300\t100\t-1\t", ...rows.map((r) => r.join("\t"))].join("\n");
    const result = reconstructReadingOrderFromTsv(tsv);
    expect(result.markdown).toContain("left");
    expect(result.markdown).toContain("right");
    expect(result.lowConfidenceNumericTokens).toContain("42 (60%)");
  });
});
