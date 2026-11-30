import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import {
  DocumentTreeSchema,
  FigureRecordSchema,
  InventoryManifestSchema,
  PageRecordSchema,
  TableRecordSchema,
  parseMarkdownUnit,
  type FigureRecord,
  type TableRecord,
} from "@probe/core";
import { sha256File } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { loadSourceRegistry } from "../shared.js";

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
  };

  // 1. Validate sources/registry.yaml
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

  // 2. Validate reports/inventory.json if present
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

  // 3. Validate corpus structure, pages, figures, tables
  const corpusFiles = await walkFiles(path.join(repoRoot, "corpus"));
  const figuresById = new Map<string, FigureRecord>();
  const tablesById = new Map<string, TableRecord>();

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
        if (pageRec.pageImageMasterPath) {
          const masterAbs = path.join(repoRoot, pageRec.pageImageMasterPath);
          if (!fs.existsSync(masterAbs)) {
            errors.push({
              severity: "error",
              file: rel,
              message: `Missing pageImageMasterPath: ${pageRec.pageImageMasterPath}`,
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
    } else if (/\/figures\/[^/]+\.json$/.test(rel)) {
      try {
        const fig = FigureRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
        counts.figures++;
        figuresById.set(fig.figureId, fig);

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

  return {
    ok: errors.length === 0,
    checkedCounts: counts,
    errors,
    warnings,
  };
}
