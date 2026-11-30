import { z } from "zod";
import { ApplicabilitySchema } from "./applicability.js";
import {
  AnyUnitIdSchema,
  FigureIdSchema,
  PageIdSchema,
  SectionIdSchema,
  SourceSlugSchema,
  SourceUrnSchema,
  TableIdSchema,
} from "./ids.js";

export const SCHEMA_VERSION = "1.0.0" as const;
export const SchemaVersionSchema = z.literal(SCHEMA_VERSION);

export const PublicationStatusSchema = z.enum([
  "public",
  "private_only",
  "restricted_unknown",
]);

export const ExtractionMethodSchema = z.enum([
  "digital_pdf",
  "ocr_tesseract",
  "hybrid",
  "manual_transcription",
  "manual_curation",
  "unknown",
]);

export const ReviewStatusSchema = z.enum([
  "unreviewed",
  "pending_review",
  "auto_extracted",
  "partially_recovered",
  "illegible_or_damaged",
  "reviewed",
  "human_verified",
  "disputed",
]);

export const PhysicalPageRangeSchema = z.object({
  start: z.number().int().min(1),
  end: z.number().int().min(1),
});

export const PrintedPageRangeSchema = z.union([
  z.object({
    start: z.string().min(1),
    end: z.string().min(1),
    confidence: z.enum(["verified", "inferred", "unknown"]).default("inferred"),
  }),
  z.literal("unknown"),
]);

export const ProvenanceRefSchema = z.object({
  sourceId: SourceSlugSchema,
  sourceUrn: SourceUrnSchema.optional(),
  edition: z.string().min(1),
  physicalPages: PhysicalPageRangeSchema,
  printedPages: PrintedPageRangeSchema.default("unknown"),
  pageIds: z.array(PageIdSchema).optional(),
  notes: z.string().optional(),
});

export const SourceRecordSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  sourceId: SourceSlugSchema,
  sourceUrn: SourceUrnSchema,
  title: z.string().min(1),
  originalFilename: z.string().min(1),
  relativePath: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().nonnegative(),
  pageCount: z.number().int().min(1),
  pdfVersion: z.string().min(1),
  edition: z.string().min(1).default("unknown"),
  publisher: z.string().min(1).default("unknown"),
  publicationDate: z.string().min(1).default("unknown"),
  scanOrCreationDate: z.string().min(1).default("unknown"),
  languages: z.array(z.string().min(2)).min(1),
  applicability: ApplicabilitySchema,
  publicationStatus: PublicationStatusSchema,
  copyrightNotes: z.string().min(1),
  hasBookmarks: z.boolean(),
  hasPageLabels: z.boolean(),
  hasEmbeddedDigitalText: z.boolean(),
  ocrStatus: z.enum(["none", "partial", "full", "unknown"]),
  notes: z.string().optional(),
});

export const SourceRegistrySchema = z.object({
  schemaVersion: SchemaVersionSchema,
  updatedAt: z.string().min(1),
  sources: z.array(SourceRecordSchema).min(1),
});

export const InventorySampleAnomalySchema = z.object({
  page: z.number().int().min(1),
  kind: z.enum([
    "blank_or_divider",
    "empty_font_layer",
    "synthetic_mediabox",
    "rotated",
    "skewed",
    "low_resolution",
    "dense_schematic",
    "damaged_or_illegible",
    "other",
  ]),
  details: z.string().min(1),
});

export const InventorySourceEntrySchema = z.object({
  sourceId: SourceSlugSchema,
  originalFilename: z.string().min(1),
  relativePath: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().nonnegative(),
  pageCount: z.number().int().min(1),
  pdfVersion: z.string().min(1),
  pdfInfoMetadata: z.record(z.string(), z.string()),
  identity: z.object({
    title: z.string().min(1),
    edition: z.string().min(1),
    publisher: z.string().min(1),
    publicationDate: z.string().min(1),
    scanOrCreationDate: z.string().min(1),
    languages: z.array(z.string().min(2)).min(1),
    publicationStatus: PublicationStatusSchema,
  }),
  structure: z.object({
    hasOutlines: z.boolean(),
    hasPageLabels: z.boolean(),
    hasStructTreeRoot: z.boolean(),
    hasXmpMetadata: z.boolean(),
    printedPageNumberingPattern: z.string().min(1),
    tocPhysicalPages: z.array(z.number().int().min(1)),
  }),
  contentDistribution: z.object({
    digitalTextPages: z.number().int().nonnegative(),
    emptyFontLayerPages: z.number().int().nonnegative(),
    priorOcrPages: z.number().int().nonnegative(),
    scannedImageOnlyPages: z.number().int().nonnegative(),
    mixedPages: z.number().int().nonnegative(),
    blankOrDividerCandidates: z.array(z.number().int().min(1)),
  }),
  imaging: z.object({
    mediaBoxDistribution: z.record(z.string(), z.number().int().nonnegative()),
    rotations: z.record(z.string(), z.number().int().nonnegative()),
    streamFilters: z.record(z.string(), z.number().int().nonnegative()),
    colorSpaces: z.record(z.string(), z.number().int().nonnegative()),
    nominalDpi: z.string().min(1),
    effectiveDpi: z.string().min(1),
    pixelDimensionsSummary: z.string().min(1),
    qualityAssessment: z.string().min(1),
  }),
  detectedContentTypes: z.object({
    hasTables: z.boolean(),
    hasPhotographs: z.boolean(),
    hasMechanicalDiagrams: z.boolean(),
    hasElectricalSchematics: z.boolean(),
  }),
  anomalies: z.array(InventorySampleAnomalySchema),
  pilotSamplePages: z.array(
    z.object({
      page: z.number().int().min(1),
      printedPage: z.string().min(1).default("unknown"),
      categories: z.array(z.string().min(1)).min(1),
      rationale: z.string().min(1),
    }),
  ),
});

export const InventoryManifestSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  generatedAt: z.string().min(1),
  environment: z.object({
    os: z.string().min(1),
    nodeVersion: z.string().min(1),
    toolsChecked: z.array(z.string()),
  }),
  sources: z.array(InventorySourceEntrySchema).min(1),
});

export interface DocumentNode {
  id: string;
  title: string;
  level: number;
  physicalPages: z.infer<typeof PhysicalPageRangeSchema>;
  printedPages: z.infer<typeof PrintedPageRangeSchema>;
  segmentPdfPath?: string;
  children?: DocumentNode[];
}

export type DocumentNodeInput = {
  id: string;
  title: string;
  level: number;
  physicalPages: z.input<typeof PhysicalPageRangeSchema>;
  printedPages?: z.input<typeof PrintedPageRangeSchema>;
  segmentPdfPath?: string;
  children?: DocumentNodeInput[];
};

export const DocumentNodeSchema: z.ZodType<
  DocumentNode,
  z.ZodTypeDef,
  DocumentNodeInput
> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    level: z.number().int().min(1).max(6),
    physicalPages: PhysicalPageRangeSchema,
    printedPages: PrintedPageRangeSchema.default("unknown"),
    segmentPdfPath: z.string().optional(),
    children: z.array(DocumentNodeSchema).optional(),
  }),
);

export const DocumentTreeSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  sourceId: SourceSlugSchema,
  sourceUrn: SourceUrnSchema,
  title: z.string().min(1),
  pageCount: z.number().int().min(1),
  generatedAt: z.string().min(1),
  nodes: z.array(DocumentNodeSchema).min(1),
});

export const PageRecordSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  pageId: PageIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1).default("unknown"),
  printedPageConfidence: z.enum(["verified", "inferred", "unknown"]).default("unknown"),
  chapterId: z.string().optional(),
  segmentId: z.string().optional(),
  sectionId: SectionIdSchema.optional(),
  contentType: z.enum([
    "digital_text",
    "scanned_text",
    "mixed",
    "table",
    "schematic",
    "diagram",
    "photograph",
    "blank_or_divider",
    "unknown",
  ]),
  extractionMethod: ExtractionMethodSchema,
  ocrRequired: z.boolean(),
  ocrLanguage: z.string().optional(),
  ocrMeanConfidence: z.number().min(0).max(100).nullable().default(null),
  textLength: z.number().int().nonnegative(),
  rawDigitalTextPath: z.string().optional(),
  rawOcrTextPath: z.string().optional(),
  rawOcrTsvPath: z.string().optional(),
  pageImageMasterPath: z.string().optional(),
  pageImageMasterSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  pageWidthPx: z.number().int().min(1).optional(),
  pageHeightPx: z.number().int().min(1).optional(),
  pageImageWebPath: z.string().optional(),
  pageImageWebSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  ocrCoordinateScale: z
    .object({
      sx: z.number().positive(),
      sy: z.number().positive(),
    })
    .optional(),
  figureIds: z.array(FigureIdSchema).default([]),
  tableIds: z.array(TableIdSchema).default([]),
  reviewStatus: ReviewStatusSchema.default("unreviewed"),
  anomalies: z.array(z.string()).default([]),
  visualFallbackPreserved: z.boolean().default(false),
  overrideApplied: z.string().optional(),
  warnings: z.array(z.string()).default([]),
});

export const FigureKindSchema = z.enum([
  "electrical_schematic",
  "mechanical_diagram",
  "exploded_view",
  "photograph",
  "specification_table",
  "diagnostic_flowchart",
  "pinout_connector",
  "full_page_scan",
  "unknown",
]);

export const CropCoordinatesSchema = z.object({
  coordinateSystem: z.literal("pixel_top_left"),
  pageWidthPx: z.number().int().min(1),
  pageHeightPx: z.number().int().min(1),
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  dpi: z.number().positive().optional(),
});

export const AssetReferenceSchema = z.object({
  path: z.string().min(1),
  format: z.enum(["png", "webp", "jpg", "svg", "tiff"]),
  lossless: z.boolean(),
  widthPx: z.number().int().min(1),
  heightPx: z.number().int().min(1),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export const FigureRecordSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  figureId: FigureIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1).default("unknown"),
  sectionId: SectionIdSchema.optional(),
  title: z.string().min(1),
  caption: z.string().default(""),
  figureKind: FigureKindSchema,
  crop: CropCoordinatesSchema,
  extractionMode: z.enum(["embedded_image", "page_region_render", "full_page_extract"]),
  masterAsset: AssetReferenceSchema,
  webAsset: AssetReferenceSchema,
  legibilityReview: ReviewStatusSchema.default("pending_review"),
  publicationStatus: PublicationStatusSchema.default("private_only"),
  notes: z.string().optional(),
});

export const TableRecordSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  tableId: TableIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1).default("unknown"),
  sectionId: SectionIdSchema.optional(),
  title: z.string().min(1),
  visualReferenceFigureId: FigureIdSchema,
  columns: z.array(z.string()).min(1),
  rows: z.array(z.array(z.string())),
  units: z.array(z.string()).default([]),
  extractionMethod: ExtractionMethodSchema,
  reviewStatus: ReviewStatusSchema.default("pending_review"),
  publicationStatus: PublicationStatusSchema.default("private_only"),
  overrideApplied: z.string().optional(),
  warnings: z.array(z.string()).default([]),
});

export const SectionUnitFrontmatterSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  id: AnyUnitIdSchema,
  kind: z.enum(["corpus_section", "knowledge_topic", "project_doc"]),
  title: z.string().min(1),
  originalTitle: z.string().min(1).optional(),
  sourceId: SourceSlugSchema.optional(),
  hierarchy: z.array(z.string().min(1)).default([]),
  domain: z.string().min(1).optional(),
  language: z.string().min(2),
  physicalPages: PhysicalPageRangeSchema.optional(),
  printedPages: PrintedPageRangeSchema.optional(),
  applicability: ApplicabilitySchema,
  extractionMethod: ExtractionMethodSchema,
  reviewStatus: ReviewStatusSchema,
  publicationStatus: PublicationStatusSchema,
  figureIds: z.array(FigureIdSchema).default([]),
  tableIds: z.array(TableIdSchema).default([]),
  provenance: z.array(ProvenanceRefSchema).min(1),
  discrepancies: z.array(z.string()).default([]),
  pendingQuestions: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  ocrMeanConfidence: z.number().min(0).max(100).nullable().optional(),
});

export const CheckpointItemStatusSchema = z.enum([
  "pending",
  "completed",
  "failed",
  "skipped",
]);

export const CheckpointSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  sourceId: SourceSlugSchema,
  stage: z.enum([
    "inventory",
    "segment",
    "extract",
    "ocr",
    "figures",
    "convert",
    "index",
  ]),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  toolVersionFingerprint: z.string().min(1),
  updatedAt: z.string().min(1),
  items: z.record(
    z.string(),
    z.object({
      status: CheckpointItemStatusSchema,
      inputHash: z.string().min(1),
      outputPaths: z.array(z.string()),
      updatedAt: z.string().min(1),
      error: z.string().optional(),
    }),
  ),
});

export const DocumentIndexItemSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  id: z.string().min(1),
  kind: z.enum(["source_manual", "knowledge_topic", "project_doc"]),
  sourceId: SourceSlugSchema.optional(),
  title: z.string().min(1),
  language: z.string().min(2),
  publicationStatus: PublicationStatusSchema,
  applicability: ApplicabilitySchema,
  webUrl: z.string().min(1),
  markdownUrl: z.string().min(1),
  sectionCount: z.number().int().nonnegative(),
  figureCount: z.number().int().nonnegative(),
});

export const SectionIndexItemSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  id: AnyUnitIdSchema,
  kind: z.enum(["corpus_section", "knowledge_topic", "project_doc"]),
  sourceId: SourceSlugSchema.optional(),
  title: z.string().min(1),
  hierarchy: z.array(z.string()),
  domain: z.string().optional(),
  language: z.string().min(2),
  publicationStatus: PublicationStatusSchema,
  reviewStatus: ReviewStatusSchema,
  extractionMethod: ExtractionMethodSchema,
  physicalPages: PhysicalPageRangeSchema.optional(),
  printedPages: PrintedPageRangeSchema.optional(),
  applicability: ApplicabilitySchema,
  figureIds: z.array(FigureIdSchema),
  tableIds: z.array(TableIdSchema),
  webUrl: z.string().min(1),
  markdownUrl: z.string().min(1),
  summary: z.string().optional(),
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export const FigureIndexItemSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  figureId: FigureIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1),
  title: z.string().min(1),
  caption: z.string(),
  figureKind: FigureKindSchema,
  legibilityReview: ReviewStatusSchema,
  publicationStatus: PublicationStatusSchema,
  webAssetUrl: z.string().min(1),
  masterAssetUrl: z.string().min(1),
  markdownSectionUrl: z.string().optional(),
});

export const TableIndexItemSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  tableId: TableIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1),
  title: z.string().min(1),
  visualReferenceFigureId: FigureIdSchema,
  rowCount: z.number().int().nonnegative(),
  columnCount: z.number().int().min(1),
  extractionMethod: ExtractionMethodSchema,
  reviewStatus: ReviewStatusSchema,
  publicationStatus: PublicationStatusSchema,
  visualFigureUrl: z.string().optional(),
  markdownSectionUrl: z.string().optional(),
});

export const PageIndexItemSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  pageId: PageIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1),
  chapterId: z.string().optional(),
  sectionId: SectionIdSchema.optional(),
  contentType: PageRecordSchema.shape.contentType,
  extractionMethod: ExtractionMethodSchema,
  reviewStatus: ReviewStatusSchema,
  ocrMeanConfidence: z.number().min(0).max(100).nullable(),
  anomalies: z.array(z.string()),
  pageWebUrl: z.string().optional(),
  pageMasterUrl: z.string().optional(),
  markdownSectionUrl: z.string().optional(),
});

export const ReviewQueuePrioritySchema = z.enum(["critical", "high", "medium", "low"]);

export const ReviewQueueIssueTypeSchema = z.enum([
  "electrical_schematic_low_ocr",
  "torque_or_spec_verification",
  "diagnostic_procedure_review",
  "multi_block_table_alignment",
  "multi_column_reading_order",
  "cropped_or_partial_page",
  "rotated_page",
  "handwritten_or_damaged",
  "empty_or_unrecognized_page",
  "other",
]);

export const ReviewQueueItemSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  issueId: z.string().min(1),
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1).default("unknown"),
  chapterId: z.string().min(1),
  sectionId: SectionIdSchema.optional(),
  issueType: ReviewQueueIssueTypeSchema,
  region: z.string().min(1),
  priority: ReviewQueuePrioritySchema,
  evidence: z.object({
    pageMasterPath: z.string().optional(),
    pageWebPath: z.string().optional(),
    figureIds: z.array(FigureIdSchema).default([]),
    tableIds: z.array(TableIdSchema).default([]),
    rawOcrTextPath: z.string().optional(),
    markdownSectionPath: z.string().optional(),
  }),
  extractionMethod: ExtractionMethodSchema,
  reviewStatus: ReviewStatusSchema,
  ocrMeanConfidence: z.number().min(0).max(100).nullable().default(null),
  description: z.string().min(1),
});

export const CorpusSourceAccountingSchema = z.object({
  sourceId: SourceSlugSchema,
  expectedPageCount: z.number().int().min(1),
  recordedPageCount: z.number().int().nonnegative(),
  missingPhysicalPages: z.array(z.number().int().min(1)),
  blankOrDividerPages: z.number().int().nonnegative(),
  pagesWithMasterImage: z.number().int().nonnegative(),
  pagesWithWebImage: z.number().int().nonnegative(),
  pagesWithOcrText: z.number().int().nonnegative(),
  sectionCount: z.number().int().nonnegative(),
  figureCount: z.number().int().nonnegative(),
  tableCount: z.number().int().nonnegative(),
  reviewQueueCount: z.number().int().nonnegative(),
  byContentType: z.record(z.string(), z.number().int().nonnegative()),
  byReviewStatus: z.record(z.string(), z.number().int().nonnegative()),
  storageBytesByArtifact: z.record(z.string(), z.number().int().nonnegative()),
});

export const CorpusManifestSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  generatedAt: z.string().min(1),
  totalExpectedPages: z.number().int().min(1),
  totalRecordedPages: z.number().int().nonnegative(),
  complete: z.boolean(),
  sources: z.array(CorpusSourceAccountingSchema).min(1),
  totalsByReviewStatus: z.record(z.string(), z.number().int().nonnegative()),
  totalsByContentType: z.record(z.string(), z.number().int().nonnegative()),
  totalFigures: z.number().int().nonnegative(),
  totalTables: z.number().int().nonnegative(),
  totalSections: z.number().int().nonnegative(),
  totalReviewQueueItems: z.number().int().nonnegative(),
  storageBytes: z.record(z.string(), z.number().int().nonnegative()),
});

export const ExportProfileSpecSchema = z.object({
  description: z.string().min(1),
  allowedPublicationStatuses: z.array(PublicationStatusSchema).min(1),
  includeCorpusManuals: z.boolean().default(false),
  includeKnowledge: z.boolean().default(true),
  includeProjects: z.boolean().default(true),
  includeSourceIds: z.array(SourceSlugSchema).optional(),
  excludeSourceIds: z.array(SourceSlugSchema).default([]),
  excludeTags: z.array(z.string()).default(["personal_note", "do_not_publish"]),
  excludeDomains: z.array(z.string()).default([]),
  mediaBaseUrl: z.string().default(""),
  allowBibliographicCitationsToExcludedSources: z.boolean().default(true),
});

export const ExportProfilesConfigSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  defaultProfile: z.string().min(1).default("public"),
  profiles: z.record(z.string(), ExportProfileSpecSchema),
});

export type SourceRecord = z.infer<typeof SourceRecordSchema>;
export type SourceRegistry = z.infer<typeof SourceRegistrySchema>;
export type InventoryManifest = z.infer<typeof InventoryManifestSchema>;
export type InventorySourceEntry = z.infer<typeof InventorySourceEntrySchema>;
export type DocumentTree = z.infer<typeof DocumentTreeSchema>;
export type PageRecord = z.infer<typeof PageRecordSchema>;
export type FigureRecord = z.infer<typeof FigureRecordSchema>;
export type TableRecord = z.infer<typeof TableRecordSchema>;
export type SectionUnitFrontmatter = z.infer<typeof SectionUnitFrontmatterSchema>;
export type Checkpoint = z.infer<typeof CheckpointSchema>;
export type DocumentIndexItem = z.infer<typeof DocumentIndexItemSchema>;
export type SectionIndexItem = z.infer<typeof SectionIndexItemSchema>;
export type FigureIndexItem = z.infer<typeof FigureIndexItemSchema>;
export type TableIndexItem = z.infer<typeof TableIndexItemSchema>;
export type PageIndexItem = z.infer<typeof PageIndexItemSchema>;
export type ReviewQueueItem = z.infer<typeof ReviewQueueItemSchema>;
export type CorpusSourceAccounting = z.infer<typeof CorpusSourceAccountingSchema>;
export type CorpusManifest = z.infer<typeof CorpusManifestSchema>;
export type ExportProfileSpec = z.infer<typeof ExportProfileSpecSchema>;
export type ExportProfilesConfig = z.infer<typeof ExportProfilesConfigSchema>;
