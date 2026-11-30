import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import {
  CorpusManifestSchema,
  DeclarativeOverrideSchema,
  DocumentTreeSchema,
  FigureRecordSchema,
  InventoryManifestSchema,
  PageRecordSchema,
  QueryBenchmarkItemSchema,
  ReviewQueueItemSchema,
  TableRecordSchema,
  parseMarkdownUnit,
  type FigureRecord,
  type PageRecord,
  type TableRecord,
} from "@probe/core";
import { runWithConcurrency, sha256File } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { loadExportProfilesConfig, loadSourceRegistry } from "../shared.js";
import { loadTechnicalRecords } from "../technical-index/index.js";

export interface ValidationIssue {
  severity: "error" | "warning";
  file: string;
  message: string;
}

export interface ValidationReport {
  ok: boolean;
  checkedCounts: {
    sources: number;
    documentTrees: number;
    pages: number;
    figures: number;
    tables: number;
    markdownUnits: number;
    technicalRecords: number;
    benchmarkQueries: number;
  };
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

async function walkFiles(dir: string): Promise<string[]> {
  if (!fs.existsSync(dir)) return [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walkFiles(full);
      if (entry.isFile()) return [full];
      return [];
    }),
  );
  return nested.flat().sort();
}

export async function runValidation(options: {
  repoRoot?: string;
  verifyOriginalHashes?: boolean;
} = {}): Promise<ValidationReport> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const mdParser = unified().use(remarkParse).use(remarkGfm);

  const counts = {
    sources: 0,
    documentTrees: 0,
    pages: 0,
    figures: 0,
    tables: 0,
    markdownUnits: 0,
    technicalRecords: 0,
    benchmarkQueries: 0,
  };

  // 1. Validate sources/registry.yaml and sources/export-profiles.yaml
  let registeredSourceIds = new Set<string>();
  try {
    const registry = await loadSourceRegistry(repoRoot);
    counts.sources = registry.sources.length;
    registeredSourceIds = new Set(registry.sources.map((s) => s.sourceId));

    for (const src of registry.sources) {
      const origAbs = path.join(repoRoot, src.relativePath);
      if (!fs.existsSync(origAbs)) {
        warnings.push({
          severity: "warning",
          file: "sources/registry.yaml",
          message: `Original PDF not present on disk: ${src.relativePath}`,
        });
      } else if (options.verifyOriginalHashes) {
        const actualSha = await sha256File(origAbs);
        if (actualSha !== src.sha256) {
          errors.push({
            severity: "error",
            file: src.relativePath,
            message: `SHA-256 mismatch: expected ${src.sha256}, got ${actualSha}`,
          });
        }
      }
    }
  } catch (err) {
    errors.push({
      severity: "error",
      file: "sources/registry.yaml",
      message: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    await loadExportProfilesConfig(repoRoot);
  } catch (err) {
    errors.push({
      severity: "error",
      file: "sources/export-profiles.yaml",
      message: err instanceof Error ? err.message : String(err),
    });
  }

  // 2. Validate reports/inventory.json, reports/corpus-manifest.json, reports/review-queue.jsonl if present
  const invPath = path.join(repoRoot, "reports", "inventory.json");
  if (fs.existsSync(invPath)) {
    try {
      InventoryManifestSchema.parse(JSON.parse(await fsp.readFile(invPath, "utf8")));
    } catch (err) {
      errors.push({
        severity: "error",
        file: "reports/inventory.json",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const manifestPath = path.join(repoRoot, "reports", "corpus-manifest.json");
  if (fs.existsSync(manifestPath)) {
    try {
      CorpusManifestSchema.parse(JSON.parse(await fsp.readFile(manifestPath, "utf8")));
    } catch (err) {
      errors.push({
        severity: "error",
        file: "reports/corpus-manifest.json",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const rqPath = path.join(repoRoot, "reports", "review-queue.jsonl");
  if (fs.existsSync(rqPath)) {
    try {
      const lines = (await fsp.readFile(rqPath, "utf8")).split("\n").filter(Boolean);
      for (const line of lines) {
        ReviewQueueItemSchema.parse(JSON.parse(line));
      }
    } catch (err) {
      errors.push({
        severity: "error",
        file: "reports/review-queue.jsonl",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 3. Validate corpus structure, pages, figures, tables
  const corpusFiles = await walkFiles(path.join(repoRoot, "corpus"));
  const figuresById = new Map<string, FigureRecord>();
  const tablesById = new Map<string, TableRecord>();
  const pageRecordsToVerify: Array<{ rel: string; pageRec: PageRecord }> = [];
  const figureRecordsToVerify: Array<{ rel: string; fig: FigureRecord }> = [];

  for (const file of corpusFiles) {
    const rel = path.relative(repoRoot, file).replace(/\\/g, "/");
    if (rel.endsWith("/structure.json")) {
      try {
        const tree = DocumentTreeSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
        counts.documentTrees++;
        if (!registeredSourceIds.has(tree.sourceId)) {
          errors.push({
            severity: "error",
            file: rel,
            message: `Unknown sourceId '${tree.sourceId}' in structure.json`,
          });
        }
      } catch (err) {
        errors.push({
          severity: "error",
          file: rel,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } else if (/\/pages\/p\d{4,}\.json$/.test(rel)) {
      try {
        const pageRec = PageRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
        counts.pages++;
        pageRecordsToVerify.push({ rel, pageRec });
      } catch (err) {
        errors.push({
          severity: "error",
          file: rel,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } else if (/\/figures\/[^/]+\.json$/.test(rel)) {
      try {
        const fig = FigureRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
        counts.figures++;
        figuresById.set(fig.figureId, fig);
        figureRecordsToVerify.push({ rel, fig });
      } catch (err) {
        errors.push({
          severity: "error",
          file: rel,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } else if (/\/tables\/[^/]+\.json$/.test(rel)) {
      try {
        const tbl = TableRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
        counts.tables++;
        tablesById.set(tbl.tableId, tbl);
      } catch (err) {
        errors.push({
          severity: "error",
          file: rel,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  await runWithConcurrency(pageRecordsToVerify, 8, async ({ rel, pageRec }) => {
    if (pageRec.pageImageMasterPath) {
      const masterAbs = path.join(repoRoot, pageRec.pageImageMasterPath);
      if (!fs.existsSync(masterAbs)) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Missing pageImageMasterPath: ${pageRec.pageImageMasterPath}`,
        });
      } else if (pageRec.pageImageMasterSha256) {
        const actualSha = await sha256File(masterAbs);
        if (actualSha !== pageRec.pageImageMasterSha256) {
          errors.push({
            severity: "error",
            file: rel,
            message: `pageImageMasterSha256 mismatch for ${pageRec.pageImageMasterPath}`,
          });
        }
      }
    }

    if (pageRec.pageImageWebPath) {
      const webAbs = path.join(repoRoot, pageRec.pageImageWebPath);
      if (!fs.existsSync(webAbs)) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Missing pageImageWebPath: ${pageRec.pageImageWebPath}`,
        });
      } else if (pageRec.pageImageWebSha256) {
        const actualSha = await sha256File(webAbs);
        if (actualSha !== pageRec.pageImageWebSha256) {
          errors.push({
            severity: "error",
            file: rel,
            message: `pageImageWebSha256 mismatch for ${pageRec.pageImageWebPath}`,
          });
        }
      }
    }
  });

  await runWithConcurrency(figureRecordsToVerify, 8, async ({ rel, fig }) => {
    for (const asset of [fig.masterAsset, fig.webAsset]) {
      const assetAbs = path.join(repoRoot, asset.path);
      if (!fs.existsSync(assetAbs)) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Missing figure asset file: ${asset.path}`,
        });
        continue;
      }
      const actualSha = await sha256File(assetAbs);
      if (actualSha !== asset.sha256) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Asset SHA-256 mismatch for ${asset.path}: expected ${asset.sha256}, got ${actualSha}`,
        });
      }
    }
  });

  for (const [tblId, tbl] of tablesById.entries()) {
    if (!figuresById.has(tbl.visualReferenceFigureId)) {
      errors.push({
        severity: "error",
        file: `corpus/${tbl.sourceId}/tables/${tblId}`,
        message: `Table visualReferenceFigureId '${tbl.visualReferenceFigureId}' does not exist`,
      });
    }
  }

  // 4. Validate Markdown units in corpus/, knowledge/, projects/
  const mdFiles = [
    ...corpusFiles.filter((f) => /\/sections\/[^/]+\.md$/.test(f)),
    ...(await walkFiles(path.join(repoRoot, "knowledge"))).filter((f) => f.endsWith(".md")),
    ...(await walkFiles(path.join(repoRoot, "projects"))).filter((f) => f.endsWith(".md")),
  ];

  // 3.5 Validate declarative overrides and enforce strict human_verified policy
  const humanApprovedOverridePaths = new Set<string>();
  const overrideFiles = (await walkFiles(path.join(repoRoot, "overrides"))).filter((f) =>
    f.endsWith(".override.json"),
  );
  for (const ovFile of overrideFiles) {
    const rel = path.relative(repoRoot, ovFile).replace(/\\/g, "/");
    try {
      const ov = DeclarativeOverrideSchema.parse(
        JSON.parse(await fsp.readFile(ovFile, "utf8")),
      );
      const hasHumanSignoff =
        ov.reviewer.reviewerType === "human" || ov.crossCheck?.reviewerType === "human";
      const claimsHuman =
        ov.validationStatus === "human_verified" ||
        ov.correctedContent.reviewStatus === "human_verified";

      if (claimsHuman && !hasHumanSignoff) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Override claims human_verified without human reviewerType (got reviewerType='${ov.reviewer.reviewerType}')`,
        });
      }
      if (hasHumanSignoff && ov.validationStatus === "human_verified") {
        humanApprovedOverridePaths.add(rel);
      }

      for (const evPath of ov.visualEvidence) {
        const evAbs = path.join(repoRoot, evPath);
        if (!fs.existsSync(evAbs)) {
          warnings.push({
            severity: "warning",
            file: rel,
            message: `Override visualEvidence path not present locally: ${evPath}`,
          });
        }
      }
    } catch (err) {
      errors.push({
        severity: "error",
        file: rel,
        message: `Invalid DeclarativeOverride schema: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  for (const { rel, pageRec } of pageRecordsToVerify) {
    const claimsHuman =
      pageRec.reviewStatus === "human_verified" ||
      pageRec.verificationStatus === "human_verified";
    if (
      claimsHuman &&
      pageRec.extractionMethod !== "manual_curation" &&
      pageRec.extractionMethod !== "manual_transcription" &&
      (!pageRec.overrideApplied || !humanApprovedOverridePaths.has(pageRec.overrideApplied))
    ) {
      errors.push({
        severity: "error",
        file: rel,
        message: `PageRecord claims human_verified without a human-signed override (${pageRec.overrideApplied ?? "none"})`,
      });
    }
  }

  for (const tbl of tablesById.values()) {
    const claimsHuman =
      tbl.reviewStatus === "human_verified" || tbl.verificationStatus === "human_verified";
    if (
      claimsHuman &&
      tbl.extractionMethod !== "manual_curation" &&
      tbl.extractionMethod !== "manual_transcription" &&
      (!tbl.overrideApplied || !humanApprovedOverridePaths.has(tbl.overrideApplied))
    ) {
      errors.push({
        severity: "error",
        file: `corpus/${tbl.sourceId}/tables/${tbl.tableId}`,
        message: `TableRecord claims human_verified without a human-signed override (${tbl.overrideApplied ?? "none"})`,
      });
    }
  }

  for (const fig of figuresById.values()) {
    if (
      fig.legibilityReview === "human_verified" ||
      fig.verificationStatus === "human_verified"
    ) {
      const ovCandidate = `overrides/${fig.sourceId}/figures/${fig.figureId.replace(/:/g, "_")}.override.json`;
      if (!humanApprovedOverridePaths.has(ovCandidate)) {
        errors.push({
          severity: "error",
          file: `corpus/${fig.sourceId}/figures/${fig.figureId}`,
          message: `FigureRecord claims human_verified without human-signed figure override (${ovCandidate})`,
        });
      }
    }
  }

  const seenUnitIds = new Map<string, string>();

  for (const file of mdFiles) {
    const rel = path.relative(repoRoot, file).replace(/\\/g, "/");
    try {
      const raw = await fsp.readFile(file, "utf8");
      const { frontmatter, body } = parseMarkdownUnit(raw);
      counts.markdownUnits++;

      const prevFile = seenUnitIds.get(frontmatter.id);
      if (prevFile) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Duplicate unit ID '${frontmatter.id}' (already used in ${prevFile})`,
        });
      } else {
        seenUnitIds.set(frontmatter.id, rel);
      }

      if (body.trim().length === 0) {
        errors.push({
          severity: "error",
          file: rel,
          message: "Markdown unit body is empty",
        });
      } else {
        mdParser.parse(body);
      }

      for (const prov of frontmatter.provenance) {
        if (!registeredSourceIds.has(prov.sourceId)) {
          errors.push({
            severity: "error",
            file: rel,
            message: `Provenance references unregistered sourceId '${prov.sourceId}'`,
          });
        }
      }

      for (const figId of frontmatter.figureIds) {
        if (!figuresById.has(figId)) {
          errors.push({
            severity: "error",
            file: rel,
            message: `Referenced figureId '${figId}' not found`,
          });
        }
      }

      for (const tblId of frontmatter.tableIds) {
        if (!tablesById.has(tblId)) {
          errors.push({
            severity: "error",
            file: rel,
            message: `Referenced tableId '${tblId}' not found`,
          });
        }
      }
    } catch (err) {
      errors.push({
        severity: "error",
        file: rel,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 5. Validate 10-domain technical index YAML files
  try {
    const loadedTech = await loadTechnicalRecords({ repoRoot });
    counts.technicalRecords = loadedTech.records.length;
    for (const rec of loadedTech.records) {
      const recFile = `knowledge/_technical-index/${rec.domain}.yaml#${rec.recordId}`;
      if (rec.verificationStatus === "human_verified") {
        errors.push({
          severity: "error",
          file: recFile,
          message: "TechnicalRecord cannot claim human_verified without explicit human sign-off",
        });
      }
      for (const prov of rec.provenance) {
        if (!registeredSourceIds.has(prov.sourceId)) {
          errors.push({
            severity: "error",
            file: recFile,
            message: `TechnicalRecord provenance references unregistered sourceId '${prov.sourceId}'`,
          });
        }
      }
      for (const asset of rec.evidenceAssets) {
        if (!fs.existsSync(path.join(repoRoot, asset.relativePath))) {
          errors.push({
            severity: "error",
            file: recFile,
            message: `TechnicalRecord evidenceAsset not found: ${asset.relativePath}`,
          });
        }
      }
    }
  } catch (err) {
    errors.push({
      severity: "error",
      file: "knowledge/_technical-index",
      message: err instanceof Error ? err.message : String(err),
    });
  }

  // 6. Validate benchmarks/queries-v1.json if present
  const benchPath = path.join(repoRoot, "benchmarks", "queries-v1.json");
  if (fs.existsSync(benchPath)) {
    try {
      const rawBench = JSON.parse(await fsp.readFile(benchPath, "utf8")) as unknown[];
      if (!Array.isArray(rawBench)) {
        errors.push({
          severity: "error",
          file: "benchmarks/queries-v1.json",
          message: "Expected JSON array in benchmarks/queries-v1.json",
        });
      } else {
        const seenQids = new Set<string>();
        for (const item of rawBench) {
          const parsedQ = QueryBenchmarkItemSchema.parse(item);
          if (seenQids.has(parsedQ.id)) {
            errors.push({
              severity: "error",
              file: "benchmarks/queries-v1.json",
              message: `Duplicate query ID '${parsedQ.id}'`,
            });
          }
          seenQids.add(parsedQ.id);
          counts.benchmarkQueries++;
        }
      }
    } catch (err) {
      errors.push({
        severity: "error",
        file: "benchmarks/queries-v1.json",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    ok: errors.length === 0,
    checkedCounts: counts,
    errors,
    warnings,
  };
}
