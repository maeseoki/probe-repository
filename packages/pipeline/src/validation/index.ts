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
  type DeclarativeOverride,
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
  const seenTreeSources = new Map<string, string>();
  const seenPageIds = new Map<string, string>();
  const seenFigureIds = new Map<string, string>();
  const seenTableIds = new Map<string, string>();
  const pageRecordsToVerify: Array<{ rel: string; pageRec: PageRecord }> = [];
  const figureRecordsToVerify: Array<{ rel: string; fig: FigureRecord }> = [];
  const tableRecordsToVerify: Array<{ rel: string; tbl: TableRecord }> = [];

  for (const file of corpusFiles) {
    const rel = path.relative(repoRoot, file).replace(/\\/g, "/");
    if (rel.endsWith("/structure.json")) {
      try {
        const tree = DocumentTreeSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
        counts.documentTrees++;
        const prevTree = seenTreeSources.get(tree.sourceId);
        if (prevTree) {
          errors.push({
            severity: "error",
            file: rel,
            message: `Duplicate DocumentTree for sourceId '${tree.sourceId}' (already defined in ${prevTree})`,
          });
        } else {
          seenTreeSources.set(tree.sourceId, rel);
        }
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
    } else if (/\/pages\/[^/]+\.json$/.test(rel)) {
      try {
        const pageRec = PageRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
        counts.pages++;
        const prevPage = seenPageIds.get(pageRec.pageId);
        if (prevPage) {
          errors.push({
            severity: "error",
            file: rel,
            message: `Duplicate pageId '${pageRec.pageId}' (already used in ${prevPage})`,
          });
        } else {
          seenPageIds.set(pageRec.pageId, rel);
        }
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
        const prevFig = seenFigureIds.get(fig.figureId);
        if (prevFig) {
          errors.push({
            severity: "error",
            file: rel,
            message: `Duplicate figureId '${fig.figureId}' (already used in ${prevFig})`,
          });
        } else {
          seenFigureIds.set(fig.figureId, rel);
        }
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
        const prevTbl = seenTableIds.get(tbl.tableId);
        if (prevTbl) {
          errors.push({
            severity: "error",
            file: rel,
            message: `Duplicate tableId '${tbl.tableId}' (already used in ${prevTbl})`,
          });
        } else {
          seenTableIds.set(tbl.tableId, rel);
        }
        tablesById.set(tbl.tableId, tbl);
        tableRecordsToVerify.push({ rel, tbl });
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

  for (const { rel, tbl } of tableRecordsToVerify) {
    if (!figuresById.has(tbl.visualReferenceFigureId)) {
      errors.push({
        severity: "error",
        file: rel,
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
  const humanApprovedByPath = new Map<string, DeclarativeOverride>();
  const humanApprovedByKindAndId = new Map<string, DeclarativeOverride[]>();
  const disputedTargets = new Set<string>();
  const seenOverrideIds = new Map<string, { rel: string; targetKey: string }>();
  const overrideFiles = (await walkFiles(path.join(repoRoot, "overrides"))).filter((f) =>
    f.endsWith(".override.json"),
  );
  for (const ovFile of overrideFiles) {
    const rel = path.relative(repoRoot, ovFile).replace(/\\/g, "/");
    try {
      const ov = DeclarativeOverrideSchema.parse(
        JSON.parse(await fsp.readFile(ovFile, "utf8")),
      );
      const targetKey = `${ov.targetKind}:${ov.targetId}`;
      const prevOv = seenOverrideIds.get(ov.overrideId);
      if (prevOv) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Duplicate overrideId '${ov.overrideId}' (already used in ${prevOv.rel})`,
        });
        disputedTargets.add(prevOv.targetKey);
        disputedTargets.add(targetKey);
        humanApprovedByPath.delete(prevOv.rel);
        const prevList = humanApprovedByKindAndId.get(prevOv.targetKey);
        if (prevList) {
          const filtered = prevList.filter((item) => item.overrideId !== ov.overrideId);
          if (filtered.length > 0) {
            humanApprovedByKindAndId.set(prevOv.targetKey, filtered);
          } else {
            humanApprovedByKindAndId.delete(prevOv.targetKey);
          }
        }
        continue;
      }
      seenOverrideIds.set(ov.overrideId, { rel, targetKey });
      const dirSource = rel.startsWith("overrides/") ? rel.split("/")[1] : undefined;
      if (dirSource && dirSource !== ov.sourceId) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Override sourceId '${ov.sourceId}' does not match directory '${dirSource}'`,
        });
        continue;
      }

      const isDisputed =
        ov.validationStatus === "disputed" ||
        ov.correctedContent.reviewStatus === "disputed" ||
        ov.crossCheck?.agreement === "disputed";
      if (isDisputed || ov.suppress) {
        disputedTargets.add(`${ov.targetKind}:${ov.targetId}`);
      }
      const primaryHuman = ov.reviewer.reviewerType === "human";
      const crossHuman =
        ov.crossCheck?.reviewerType === "human" && ov.crossCheck.agreement !== "disputed";
      const hasHumanSignoff = (primaryHuman || crossHuman) && !isDisputed && !ov.suppress;
      const claimsHuman =
        ov.validationStatus === "human_verified" ||
        ov.correctedContent.reviewStatus === "human_verified";

      if (
        claimsHuman &&
        (!hasHumanSignoff ||
          ov.validationStatus !== "human_verified" ||
          (ov.correctedContent.reviewStatus !== undefined &&
            ov.correctedContent.reviewStatus !== "human_verified"))
      ) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Override claims human_verified without human reviewerType sign-off (reviewerType='${ov.reviewer.reviewerType}', crossCheck='${ov.crossCheck?.reviewerType ?? "none"}/${ov.crossCheck?.agreement ?? "none"}', suppress=${String(ov.suppress)})`,
        });
      }
      if (
        hasHumanSignoff &&
        ov.validationStatus === "human_verified" &&
        (ov.correctedContent.reviewStatus === undefined ||
          ov.correctedContent.reviewStatus === "human_verified")
      ) {
        humanApprovedByPath.set(rel, ov);
        const key = `${ov.targetKind}:${ov.targetId}`;
        const list = humanApprovedByKindAndId.get(key) ?? [];
        list.push(ov);
        humanApprovedByKindAndId.set(key, list);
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
    const ov = pageRec.overrideApplied
      ? humanApprovedByPath.get(pageRec.overrideApplied)
      : undefined;
    const matchesTarget =
      !disputedTargets.has(`page:${pageRec.pageId}`) &&
      ov !== undefined &&
      ov.targetKind === "page" &&
      ov.targetId === pageRec.pageId &&
      ov.sourceId === pageRec.sourceId &&
      ov.physicalPage === pageRec.physicalPage;
    if (claimsHuman && !matchesTarget) {
      errors.push({
        severity: "error",
        file: rel,
        message: `PageRecord claims human_verified without a matching human-signed page override (${pageRec.overrideApplied ?? "none"})`,
      });
    }
  }

  for (const { rel, tbl } of tableRecordsToVerify) {
    const claimsHuman =
      tbl.reviewStatus === "human_verified" || tbl.verificationStatus === "human_verified";
    const ov = tbl.overrideApplied ? humanApprovedByPath.get(tbl.overrideApplied) : undefined;
    const matchesTarget =
      !disputedTargets.has(`table:${tbl.tableId}`) &&
      ov !== undefined &&
      ov.targetKind === "table" &&
      ov.targetId === tbl.tableId &&
      ov.sourceId === tbl.sourceId &&
      ov.physicalPage === tbl.physicalPage;
    if (claimsHuman && !matchesTarget) {
      errors.push({
        severity: "error",
        file: rel,
        message: `TableRecord claims human_verified without a matching human-signed table override (${tbl.overrideApplied ?? "none"})`,
      });
    }
  }

  for (const { rel, fig } of figureRecordsToVerify) {
    if (
      fig.legibilityReview === "human_verified" ||
      fig.verificationStatus === "human_verified"
    ) {
      const ovCandidate = `overrides/${fig.sourceId}/figures/${fig.figureId.replace(/:/g, "_")}.override.json`;
      const ov = humanApprovedByPath.get(ovCandidate);
      const matchesTarget =
        !disputedTargets.has(`figure:${fig.figureId}`) &&
        ov !== undefined &&
        ov.targetKind === "figure" &&
        ov.targetId === fig.figureId &&
        ov.sourceId === fig.sourceId &&
        ov.physicalPage === fig.physicalPage;
      if (!matchesTarget) {
        errors.push({
          severity: "error",
          file: rel,
          message: `FigureRecord claims human_verified without matching human-signed figure override (${ovCandidate})`,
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

      const mdClaimsHuman =
        frontmatter.reviewStatus === "human_verified" ||
        frontmatter.verificationStatus === "human_verified";
      const mdCandidates = humanApprovedByKindAndId.get(`section:${frontmatter.id}`) ?? [];
      const mdMatchesTarget =
        !disputedTargets.has(`section:${frontmatter.id}`) &&
        mdCandidates.some(
          (mdOv) =>
            mdOv.targetKind === "section" &&
            mdOv.targetId === frontmatter.id &&
            (!frontmatter.sourceId || mdOv.sourceId === frontmatter.sourceId) &&
            (!frontmatter.physicalPages ||
              (mdOv.physicalPage >= frontmatter.physicalPages.start &&
                mdOv.physicalPage <= frontmatter.physicalPages.end)) &&
            frontmatter.provenance.some(
              (p) =>
                p.sourceId === mdOv.sourceId &&
                mdOv.physicalPage >= p.physicalPages.start &&
                mdOv.physicalPage <= p.physicalPages.end,
            ),
        );
      if (mdClaimsHuman && !mdMatchesTarget) {
        errors.push({
          severity: "error",
          file: rel,
          message: `Markdown unit '${frontmatter.id}' claims human_verified without a matching human-signed section override`,
        });
      }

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
        const techCandidates = humanApprovedByKindAndId.get(`spec:${rec.recordId}`) ?? [];
        const matchesTechTarget =
          !disputedTargets.has(`spec:${rec.recordId}`) &&
          techCandidates.some(
            (techOv) =>
              techOv.targetKind === "spec" &&
              techOv.targetId === rec.recordId &&
              rec.provenance.some(
                (p) =>
                  p.sourceId === techOv.sourceId &&
                  techOv.physicalPage >= p.physicalPages.start &&
                  techOv.physicalPage <= p.physicalPages.end,
              ),
          );
        if (!matchesTechTarget) {
          errors.push({
            severity: "error",
            file: recFile,
            message:
              "TechnicalRecord claims human_verified without a matching human-signed spec override",
          });
        }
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

  // 6. Validate benchmarks/queries-*.json if present
  const benchDir = path.join(repoRoot, "benchmarks");
  if (fs.existsSync(benchDir)) {
    const benchFiles = (await fsp.readdir(benchDir))
      .filter((f) => /^queries.*\.json$/.test(f))
      .sort();
    const seenQids = new Set<string>();
    for (const benchFile of benchFiles) {
      const relBench = `benchmarks/${benchFile}`;
      const absBench = path.join(benchDir, benchFile);
      try {
        const rawBench = JSON.parse(await fsp.readFile(absBench, "utf8")) as unknown;
        if (!Array.isArray(rawBench)) {
          errors.push({
            severity: "error",
            file: relBench,
            message: `Expected JSON array in ${relBench}`,
          });
        } else {
          for (const item of rawBench) {
            const parsedQ = QueryBenchmarkItemSchema.parse(item);
            if (seenQids.has(parsedQ.id)) {
              errors.push({
                severity: "error",
                file: relBench,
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
          file: relBench,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return {
    ok: errors.length === 0,
    checkedCounts: counts,
    errors,
    warnings,
  };
}
