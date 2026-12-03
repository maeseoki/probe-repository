import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import {
  CheckpointSchema,
  ChunkIndexItemSchema,
  CorpusManifestSchema,
  DeclarativeOverrideSchema,
  DocumentIndexItemSchema,
  DocumentTreeSchema,
  ExportProfilesConfigSchema,
  FigureIndexItemSchema,
  FigureRecordSchema,
  InventoryManifestSchema,
  PageIndexItemSchema,
  PageRecordSchema,
  QueryBenchmarkItemSchema,
  ReleaseManifestSchema,
  RetrievalBundleManifestSchema,
  ReviewQueueItemSchema,
  SectionIndexItemSchema,
  SectionUnitFrontmatterSchema,
  SemanticChunkSchema,
  SourceRegistrySchema,
  TableIndexItemSchema,
  TableRecordSchema,
  TechnicalRecordSchema,
} from "./schemas.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const outDir = path.join(repoRoot, "schemas", "v1");

export const SCHEMA_EXPORTS = [
  { filename: "source-registry.schema.json", name: "SourceRegistry", schema: SourceRegistrySchema },
  { filename: "inventory-manifest.schema.json", name: "InventoryManifest", schema: InventoryManifestSchema },
  { filename: "document-tree.schema.json", name: "DocumentTree", schema: DocumentTreeSchema },
  { filename: "page-record.schema.json", name: "PageRecord", schema: PageRecordSchema },
  { filename: "section-unit-frontmatter.schema.json", name: "SectionUnitFrontmatter", schema: SectionUnitFrontmatterSchema },
  { filename: "figure-record.schema.json", name: "FigureRecord", schema: FigureRecordSchema },
  { filename: "table-record.schema.json", name: "TableRecord", schema: TableRecordSchema },
  { filename: "checkpoint.schema.json", name: "Checkpoint", schema: CheckpointSchema },
  {
    filename: "index-items.schema.json",
    name: "IndexItems",
    schema: DocumentIndexItemSchema.or(SectionIndexItemSchema)
      .or(FigureIndexItemSchema)
      .or(TableIndexItemSchema)
      .or(PageIndexItemSchema)
      .or(ChunkIndexItemSchema),
  },
  { filename: "corpus-manifest.schema.json", name: "CorpusManifest", schema: CorpusManifestSchema },
  { filename: "review-queue-item.schema.json", name: "ReviewQueueItem", schema: ReviewQueueItemSchema },
  { filename: "export-profiles.schema.json", name: "ExportProfilesConfig", schema: ExportProfilesConfigSchema },
  { filename: "declarative-override.schema.json", name: "DeclarativeOverride", schema: DeclarativeOverrideSchema },
  { filename: "semantic-chunk.schema.json", name: "SemanticChunk", schema: SemanticChunkSchema },
  { filename: "technical-record.schema.json", name: "TechnicalRecord", schema: TechnicalRecordSchema },
  { filename: "query-benchmark-item.schema.json", name: "QueryBenchmarkItem", schema: QueryBenchmarkItemSchema },
  { filename: "release-manifest.schema.json", name: "ReleaseManifest", schema: ReleaseManifestSchema },
  { filename: "retrieval-bundle-manifest.schema.json", name: "RetrievalBundleManifest", schema: RetrievalBundleManifestSchema },
] as const;

export function buildJsonSchemaObjects() {
  return SCHEMA_EXPORTS.map(({ filename, name, schema }) => ({
    filename,
    jsonSchema: zodToJsonSchema(schema, {
      name,
      $refStrategy: "relative",
      target: "jsonSchema7",
    }),
  }));
}

function main() {
  fs.mkdirSync(outDir, { recursive: true });
  for (const { filename, jsonSchema } of buildJsonSchemaObjects()) {
    const targetPath = path.join(outDir, filename);
    const content = `${JSON.stringify(jsonSchema, null, 2)}\n`;
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, targetPath);
    console.log("Generated:", path.relative(repoRoot, targetPath));
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  main();
}
