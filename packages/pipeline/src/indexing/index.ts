import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  DocumentIndexItemSchema,
  FigureIndexItemSchema,
  FigureRecordSchema,
  SectionIndexItemSchema,
  TableRecordSchema,
  parseMarkdownUnit,
  serializeMarkdownUnit,
  slugify,
  type DocumentIndexItem,
  type FigureIndexItem,
  type FigureRecord,
  type SectionIndexItem,
  type TableRecord,
} from "@probe/core";
import { sha256Buffer, writeFileAtomic, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { loadSourceRegistry } from "../shared.js";

export type ExportProfile = "public" | "private";

export interface ExportResult {
  profile: ExportProfile;
  outputDir: string;
  documentCount: number;
  sectionCount: number;
  figureCount: number;
  tableCount: number;
  markdownFilesWritten: number;
  mediaFilesCopied: number;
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

function assetUrlFromPath(assetPath: string): string {
  const clean = assetPath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!/^(corpus|knowledge)\//.test(clean) || clean.split("/").includes("..")) {
    throw new Error(`Invalid asset path: ${assetPath}`);
  }
  return `/media/${clean}`;
}

export async function runExport(options: {
  repoRoot?: string;
  profile?: ExportProfile;
  outDir?: string;
} = {}): Promise<ExportResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const profile: ExportProfile = options.profile ?? "public";
  const outputDir =
    options.outDir ?? path.join(repoRoot, "workspace", "exports", profile);

  if (profile !== "public" && profile !== "private") {
    throw new Error(`Unsupported export profile: ${profile}`);
  }

  const isAllowedStatus = (status: string): boolean =>
    profile === "private" || status === "public";

  const registry = await loadSourceRegistry(repoRoot);
  const sourcesById = new Map(registry.sources.map((s) => [s.sourceId, s]));
  const isSourceAllowed = (sourceId: string): boolean => {
    const src = sourcesById.get(sourceId);
    return Boolean(src) && isAllowedStatus(src!.publicationStatus);
  };

  // Start clean so no artifacts from a prior profile ever leak
  await fsp.rm(outputDir, { recursive: true, force: true });
  await fsp.mkdir(outputDir, { recursive: true });

  const corpusFiles = await walkFiles(path.join(repoRoot, "corpus"));
  const figures = new Map<string, FigureRecord>();
  const tables = new Map<string, TableRecord>();

  for (const file of corpusFiles.filter((f) => /\/figures\/[^/]+\.json$/.test(f))) {
    const fig = FigureRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
    if (isAllowedStatus(fig.publicationStatus) && isSourceAllowed(fig.sourceId)) {
      figures.set(fig.figureId, fig);
    }
  }

  for (const file of corpusFiles.filter((f) => /\/tables\/[^/]+\.json$/.test(f))) {
    const tbl = TableRecordSchema.parse(JSON.parse(await fsp.readFile(file, "utf8")));
    if (
      isAllowedStatus(tbl.publicationStatus) &&
      isSourceAllowed(tbl.sourceId) &&
      figures.has(tbl.visualReferenceFigureId)
    ) {
      tables.set(tbl.tableId, tbl);
    }
  }

  let mediaFilesCopied = 0;
  for (const fig of figures.values()) {
    for (const asset of [fig.masterAsset, fig.webAsset]) {
      const url = assetUrlFromPath(asset.path);
      const target = path.join(outputDir, url.slice(1));
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.copyFile(path.join(repoRoot, asset.path), target);
      mediaFilesCopied++;
    }
  }

  const documents: DocumentIndexItem[] = [];
  const sections: SectionIndexItem[] = [];
  const figureIndex: FigureIndexItem[] = [];
  const mdLinks: string[] = [];
  let markdownFilesWritten = 0;

  const unitFiles = [
    ...corpusFiles.filter((f) => /\/sections\/[^/]+\.md$/.test(f)),
    ...(await walkFiles(path.join(repoRoot, "knowledge"))).filter((f) =>
      f.endsWith(".md"),
    ),
    ...(await walkFiles(path.join(repoRoot, "projects"))).filter((f) =>
      f.endsWith(".md"),
    ),
  ];

  for (const file of unitFiles) {
    const raw = await fsp.readFile(file, "utf8");
    const { frontmatter: u, body } = parseMarkdownUnit(raw);

    if (!isAllowedStatus(u.publicationStatus)) continue;
    if (u.kind === "corpus_section") {
      if (!u.sourceId || !isSourceAllowed(u.sourceId)) continue;
      if (u.provenance.some((p) => !isSourceAllowed(p.sourceId))) continue;
    } else {
      if (u.provenance.some((p) => !sourcesById.has(p.sourceId))) {
        throw new Error(`Unknown sourceId in provenance of ${file}`);
      }
      if (u.sourceId && !isSourceAllowed(u.sourceId)) continue;
    }

    const rel = path.relative(repoRoot, file).replace(/\\/g, "/");
    const parts = rel.split("/");
    let route: string;

    if (u.kind === "corpus_section") {
      const chapter = slugify(u.hierarchy[0] ?? "sections");
      route = `manuals/${u.sourceId}/${chapter}/${path.basename(file, ".md")}`;
    } else if (u.kind === "knowledge_topic" && parts[0] === "knowledge") {
      route = `knowledge/${parts.slice(1).join("/").replace(/\.md$/, "")}`;
    } else if (u.kind === "project_doc" && parts[0] === "projects") {
      route = `projects/${parts.slice(1).join("/").replace(/\.md$/, "")}`;
    } else {
      throw new Error(`Invalid unit path: ${rel}`);
    }

    const mdUrl = `/md/${route}.md`;
    const webUrl = `/${route}/`;
    const figs = u.figureIds
      .map((id) => figures.get(id))
      .filter((x): x is FigureRecord => Boolean(x));
    const tabs = u.tableIds
      .map((id) => tables.get(id))
      .filter((x): x is TableRecord => Boolean(x));

    const contextHeader = [
      "## Procedencia y aplicabilidad",
      "",
      ...u.provenance.map((p) => {
        const printed =
          p.printedPages === "unknown"
            ? "unknown"
            : `${p.printedPages.start}–${p.printedPages.end} (${p.printedPages.confidence})`;
        return `- Fuente: \`${p.sourceId}\` (${p.edition}) | Páginas PDF: ${p.physicalPages.start}–${p.physicalPages.end} | Páginas impresas: ${printed}`;
      }),
      `- Aplicabilidad: ${u.applicability.make} ${u.applicability.model} (${u.applicability.generation}), años: ${
        u.applicability.years === "unknown"
          ? "unknown"
          : `${u.applicability.years.from}–${u.applicability.years.to}`
      }, motores: ${u.applicability.engines.join(", ")}, mercados: ${u.applicability.markets.join(", ")}`,
      `- Extracción: \`${u.extractionMethod}\` | Revisión: \`${u.reviewStatus}\` | Publicación: \`${u.publicationStatus}\``,
      ...figs.map(
        (f) =>
          `- Figura \`${f.figureId}\`: [${f.title}](${assetUrlFromPath(f.webAsset.path)}) ([maestro](${assetUrlFromPath(f.masterAsset.path)}))`,
      ),
      ...tabs.map((t) => {
        const refFig = figures.get(t.visualReferenceFigureId)!;
        return `- Tabla \`${t.tableId}\`: ${t.title} ([referencia visual](${assetUrlFromPath(refFig.webAsset.path)}))`;
      }),
      "",
    ].join("\n");

    const serializedMd = serializeMarkdownUnit(u, `${contextHeader}\n${body}`);
    await writeFileAtomic(path.join(outputDir, mdUrl.slice(1)), serializedMd);
    markdownFilesWritten++;

    sections.push(
      SectionIndexItemSchema.parse({
        ...u,
        figureIds: figs.map((f) => f.figureId),
        tableIds: tabs.map((t) => t.tableId),
        webUrl,
        markdownUrl: mdUrl,
        contentSha256: sha256Buffer(body),
      }),
    );

    if (u.kind !== "corpus_section") {
      documents.push(
        DocumentIndexItemSchema.parse({
          ...u,
          webUrl,
          markdownUrl: mdUrl,
          sectionCount: 1,
          figureCount: figs.length,
        }),
      );
    }

    mdLinks.push(`- [${u.title}](${mdUrl}) — \`${u.id}\` (\`${u.reviewStatus}\`)`);
  }

  for (const fig of figures.values()) {
    figureIndex.push(
      FigureIndexItemSchema.parse({
        ...fig,
        webAssetUrl: assetUrlFromPath(fig.webAsset.path),
        masterAssetUrl: assetUrlFromPath(fig.masterAsset.path),
        markdownSectionUrl: sections.find((s) => s.id === fig.sectionId)?.markdownUrl,
      }),
    );
  }

  for (const src of registry.sources) {
    if (!isAllowedStatus(src.publicationStatus)) continue;
    const own = sections.filter((s) => s.sourceId === src.sourceId);
    const mdUrl = `/md/manuals/${src.sourceId}/index.md`;
    documents.push(
      DocumentIndexItemSchema.parse({
        schemaVersion: src.schemaVersion,
        id: src.sourceUrn,
        kind: "source_manual",
        sourceId: src.sourceId,
        title: src.title,
        language: src.languages[0] ?? "es",
        publicationStatus: src.publicationStatus,
        applicability: src.applicability,
        webUrl: `/manuals/${src.sourceId}/`,
        markdownUrl: mdUrl,
        sectionCount: own.length,
        figureCount: [...figures.values()].filter((f) => f.sourceId === src.sourceId)
          .length,
      }),
    );
    await writeFileAtomic(
      path.join(outputDir, mdUrl.slice(1)),
      `---\ntitle: ${JSON.stringify(src.title)}\nsourceId: ${JSON.stringify(src.sourceId)}\nedition: ${JSON.stringify(src.edition)}\n---\n\n${own.map((s) => `- [${s.title}](${s.markdownUrl})`).join("\n")}\n`,
    );
    markdownFilesWritten++;
  }

  await writeJsonAtomic(path.join(outputDir, "index", "documents.json"), documents);
  await writeFileAtomic(
    path.join(outputDir, "index", "sections.jsonl"),
    sections.map((x) => JSON.stringify(x)).join("\n") + (sections.length ? "\n" : ""),
  );
  await writeFileAtomic(
    path.join(outputDir, "index", "figures.jsonl"),
    figureIndex.map((x) => JSON.stringify(x)).join("\n") +
      (figureIndex.length ? "\n" : ""),
  );
  await writeFileAtomic(
    path.join(outputDir, "llms.txt"),
    [
      "# Ford Probe Knowledge Base",
      "",
      `Exportación estática para consulta por humanos y LLMs. Perfil activo: ${profile}.`,
      "",
      "## Índices",
      "",
      "- [Catálogo de documentos (JSON)](/index/documents.json)",
      "- [Secciones documentales (JSONL)](/index/sections.jsonl)",
      "- [Figuras y esquemas (JSONL)](/index/figures.jsonl)",
      "",
      "## Documentos Markdown autónomos",
      "",
      mdLinks.length ? mdLinks.join("\n") : "_Sin unidades disponibles todavía en este perfil._",
      "",
    ].join("\n"),
  );

  // Strict post-export privacy assertion for public profile
  if (profile === "public") {
    const leakDirs = [
      path.join(outputDir, "media", "corpus"),
      path.join(outputDir, "md", "manuals"),
    ];
    for (const dir of leakDirs) {
      if (fs.existsSync(dir)) {
        throw new Error(`PRIVACY VIOLATION: Forbidden directory in public export: ${dir}`);
      }
    }
    if (sections.some((s) => s.publicationStatus !== "public")) {
      throw new Error("PRIVACY VIOLATION: Non-public section present in public export.");
    }
    if (figureIndex.some((f) => f.publicationStatus !== "public")) {
      throw new Error("PRIVACY VIOLATION: Non-public figure present in public export.");
    }
  }

  return {
    profile,
    outputDir,
    documentCount: documents.length,
    sectionCount: sections.length,
    figureCount: figureIndex.length,
    tableCount: tables.size,
    markdownFilesWritten,
    mediaFilesCopied,
  };
}

export async function runIndexing(options: {
  repoRoot?: string;
} = {}): Promise<{ privateExport: ExportResult; publicExport: ExportResult }> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const privateExport = await runExport({ repoRoot, profile: "private" });
  const publicExport = await runExport({ repoRoot, profile: "public" });
  return { privateExport, publicExport };
}
