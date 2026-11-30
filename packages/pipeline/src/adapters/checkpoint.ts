import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { CheckpointSchema, SCHEMA_VERSION, type Checkpoint } from "@probe/core";
import { writeJsonAtomic } from "./fs-atomic.js";

export type PipelineStageName = Checkpoint["stage"];

export function getCheckpointPath(
  repoRoot: string,
  sourceId: string,
  stage: PipelineStageName,
): string {
  return path.join(repoRoot, "workspace", "checkpoints", sourceId, `${stage}.json`);
}

export async function loadOrCreateCheckpoint(options: {
  repoRoot: string;
  sourceId: string;
  stage: PipelineStageName;
  sourceSha256: string;
  toolVersionFingerprint: string;
}): Promise<Checkpoint> {
  const cpPath = getCheckpointPath(options.repoRoot, options.sourceId, options.stage);
  if (fs.existsSync(cpPath)) {
    try {
      const raw = JSON.parse(await fsp.readFile(cpPath, "utf8"));
      const parsed = CheckpointSchema.parse(raw);
      if (
        parsed.sourceSha256 === options.sourceSha256 &&
        parsed.toolVersionFingerprint === options.toolVersionFingerprint
      ) {
        return parsed;
      }
    } catch {
      // Corrupt or incompatible checkpoint: start clean for this stage
    }
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    sourceId: options.sourceId,
    stage: options.stage,
    sourceSha256: options.sourceSha256,
    toolVersionFingerprint: options.toolVersionFingerprint,
    updatedAt: new Date().toISOString(),
    items: {},
  };
}

export async function saveCheckpoint(
  repoRoot: string,
  checkpoint: Checkpoint,
): Promise<void> {
  checkpoint.updatedAt = new Date().toISOString();
  const cpPath = getCheckpointPath(repoRoot, checkpoint.sourceId, checkpoint.stage);
  await writeJsonAtomic(cpPath, CheckpointSchema.parse(checkpoint));
}

export function shouldSkipCheckpointItem(
  checkpoint: Checkpoint,
  itemKey: string,
  inputHash: string,
  repoRoot: string,
  force: boolean,
): boolean {
  if (force) return false;
  const item = checkpoint.items[itemKey];
  if (
    !item ||
    (item.status !== "completed" && item.status !== "skipped") ||
    item.inputHash !== inputHash
  ) {
    return false;
  }
  return item.outputPaths.every((relOrAbs) => {
    const abs = path.isAbsolute(relOrAbs) ? relOrAbs : path.join(repoRoot, relOrAbs);
    return fs.existsSync(abs);
  });
}

export function markCheckpointItem(
  checkpoint: Checkpoint,
  itemKey: string,
  status: "pending" | "completed" | "failed" | "skipped",
  inputHash: string,
  outputPaths: string[],
  error?: string,
): void {
  checkpoint.items[itemKey] = {
    status,
    inputHash,
    outputPaths,
    updatedAt: new Date().toISOString(),
    ...(error ? { error } : {}),
  };
}
