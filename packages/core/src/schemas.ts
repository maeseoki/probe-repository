import { z } from "zod";
import { ApplicabilitySchema } from "./applicability.js";
import {
  AnyUnitIdSchema,
  ChunkIdSchema,
  FigureIdSchema,
  OverrideIdSchema,
  PageIdSchema,
  SectionIdSchema,
  SourceSlugSchema,
  SourceUrnSchema,
  TableIdSchema,
  TechRecordIdSchema,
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

export const ExtractionStatusSchema = z.enum([
  "auto_extracted",
  "ocr_fallback",
  "layout_reconstructed",
  "partially_recovered",
  "visual_only",
  "illegible_or_damaged",
  "blank_or_divider",
]);

export const VerificationStatusSchema = z.enum([
  "unverified",
  "agent_reviewed",
  "multi_agent_cross_checked",
  "disputed",
  "human_verified",
  "unresolved_illegible",
]);

export const ReconstructionQualitySchema = z.enum([
  "structured_verified",
  "structured_high",
  "structured_medium",
  "structured_low",
  "visual_only",
]);

export const ReviewStatusSchema = z.enum([
  "unreviewed",
  "pending_review",
  "auto_extracted",
  "partially_recovered",
  "illegible_or_damaged",
  "reviewed",
  "agent_reviewed",
  "multi_agent_cross_checked",
  "unresolved_illegible",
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  captionSource: z.enum(["below", "above", "inline", "override", "fallback"]).optional(),
  isDuplicateOfTable: z.boolean().optional(),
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  reconstructionQuality: ReconstructionQualitySchema.optional(),
  tableCategory: z.string().optional(),
  qualityMetrics: z
    .object({
      emptyCellRatio: z.number().min(0).max(1),
      rowConsistency: z.number().min(0).max(1),
      numericColumnAlignment: z.number().min(0).max(1),
      headerRowPresent: z.boolean(),
    })
    .optional(),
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  publicationStatus: PublicationStatusSchema,
  figureIds: z.array(FigureIdSchema).default([]),
  tableIds: z.array(TableIdSchema).default([]),
  provenance: z.array(ProvenanceRefSchema).min(1),
  discrepancies: z.array(z.string()).default([]),
  pendingQuestions: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  ocrMeanConfidence: z.number().min(0).max(100).nullable().optional(),
  chunkIndex: z.number().int().positive().optional(),
  parentSectionId: SectionIdSchema.optional(),
  chunkTokenEstimate: z.number().int().nonnegative().optional(),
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  reconstructionQuality: ReconstructionQualitySchema.optional(),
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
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
  "scan_band_corruption",
  "table_reconstruction_needed",
  "false_negative_recovery",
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
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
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
  byExtractionStatus: z.record(z.string(), z.number().int().nonnegative()).optional(),
  byVerificationStatus: z.record(z.string(), z.number().int().nonnegative()).optional(),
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
  totalsByExtractionStatus: z.record(z.string(), z.number().int().nonnegative()).optional(),
  totalsByVerificationStatus: z.record(z.string(), z.number().int().nonnegative()).optional(),
  totalsByContentType: z.record(z.string(), z.number().int().nonnegative()),
  totalFigures: z.number().int().nonnegative(),
  totalTables: z.number().int().nonnegative(),
  totalSections: z.number().int().nonnegative(),
  totalReviewQueueItems: z.number().int().nonnegative(),
  storageBytes: z.record(z.string(), z.number().int().nonnegative()),
});

export const ExportProfileSpecSchema = z.object({
  description: z.string().min(1),
  editionKind: z.enum(["work_local", "complete_edition", "curated_ci"]).optional(),
  allowedPublicationStatuses: z.array(PublicationStatusSchema).min(1),
  includeCorpusManuals: z.boolean().default(false),
  includeKnowledge: z.boolean().default(true),
  includeProjects: z.boolean().default(true),
  includeSourceIds: z.array(SourceSlugSchema).optional(),
  excludeSourceIds: z.array(SourceSlugSchema).default([]),
  excludeTags: z.array(z.string()).default(["personal_note", "do_not_publish"]),
  excludeDomains: z.array(z.string()).default([]),
  mediaBaseUrl: z.string().default(""),
  mediaVersioning: z.enum(["none", "content-hash"]).default("none"),
  accessRecommendation: z
    .enum(["local_only", "authenticated_or_authorized", "open_public"])
    .optional(),
  allowBibliographicCitationsToExcludedSources: z.boolean().default(true),
});

export const ExportProfilesConfigSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  defaultProfile: z.string().min(1).default("public"),
  profiles: z.record(z.string(), ExportProfileSpecSchema),
});

export const ReviewerMetadataSchema = z.object({
  id: z.string().min(1),
  reviewerType: z.enum(["human", "multimodal_agent", "pipeline_heuristic"]),
  model: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  timestamp: z.string().min(1),
});

export const CrossCheckMetadataSchema = z.object({
  checkedBy: z.string().min(1),
  reviewerType: z.enum(["human", "multimodal_agent"]),
  model: z.string().min(1).optional(),
  agreement: z.enum(["agreed", "amended", "disputed"]),
  notes: z.string().optional(),
  timestamp: z.string().min(1),
});

export const DeclarativeOverrideSchema = z.object({
  schemaVersion: SchemaVersionSchema.default(SCHEMA_VERSION),
  overrideId: OverrideIdSchema,
  targetKind: z.enum(["page", "table", "figure", "section", "spec"]),
  targetId: z.string().min(1),
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1).optional(),
  suppress: z.boolean().default(false),
  reviewer: ReviewerMetadataSchema,
  crossCheck: CrossCheckMetadataSchema.optional(),
  validationStatus: VerificationStatusSchema,
  extractionStatus: ExtractionStatusSchema.optional(),
  visualEvidence: z.array(z.string().min(1)).min(1),
  originalExtractedContent: z.unknown(),
  correctedContent: z.record(z.string(), z.unknown()),
  correctionReason: z.string().min(1),
  pendingUncertainties: z.array(z.string()).default([]),
});

export const ChunkIndexItemSchema = z.object({
  schemaVersion: SchemaVersionSchema.default(SCHEMA_VERSION),
  chunkId: ChunkIdSchema,
  parentUnitId: AnyUnitIdSchema,
  corpusLayer: z.enum(["corpus", "knowledge", "project"]),
  sourceId: SourceSlugSchema.optional(),
  title: z.string().min(1),
  sectionTitle: z.string().min(1),
  headingPath: z.array(z.string().min(1)).min(1),
  chunkIndex: z.number().int().min(1),
  chunkCount: z.number().int().min(1),
  tokenEstimate: z.number().int().min(1),
  charCount: z.number().int().min(1),
  physicalPages: PhysicalPageRangeSchema.optional(),
  printedPages: z.array(z.string().min(1)).default([]),
  containsTable: z.boolean().default(false),
  containsProcedure: z.boolean().default(false),
  figureIds: z.array(FigureIdSchema).default([]),
  tableIds: z.array(TableIdSchema).default([]),
  applicability: ApplicabilitySchema,
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  publicationStatus: PublicationStatusSchema,
  keywords: z.array(z.string()).default([]),
  excerpt: z.string().min(1),
  markdownUrl: z.string().min(1),
  htmlUrl: z.string().min(1),
});

export const SemanticChunkSchema = ChunkIndexItemSchema.extend({
  bodyMarkdown: z.string().min(1),
});

export const TechnicalDomainSchema = z.enum([
  "obd1_dtc",
  "diagnostic_connector",
  "sensor_actuator",
  "ecu_terminal",
  "relay_fuse",
  "cooling_system",
  "tightening_torque",
  "fluid_capacity",
  "mechanical_tolerance",
  "component_ref",
]);

export const TechnicalRecordValueSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  unit: z.string().optional(),
  condition: z.string().optional(),
  sourceId: z.string().min(1),
});

export const TechnicalDiscrepancySchema = z.object({
  topic: z.string().min(1),
  positions: z
    .array(
      z.object({
        sourceId: z.string().min(1),
        statement: z.string().min(1),
      }),
    )
    .min(2),
  resolutionNote: z.string().min(1),
});

export const TechnicalEvidenceAssetSchema = z.object({
  kind: z.enum(["page", "figure", "table", "override"]),
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  relativePath: z.string().min(1),
  publicationStatus: PublicationStatusSchema,
  webUrl: z.string().min(1).optional(),
  masterUrl: z.string().min(1).optional(),
  sectionUrl: z.string().min(1).optional(),
});

export const TechnicalRecordSchema = z.object({
  schemaVersion: SchemaVersionSchema.default(SCHEMA_VERSION),
  recordId: TechRecordIdSchema,
  domain: TechnicalDomainSchema,
  title: z.string().min(1),
  summary: z.string().min(1),
  codeOrIdentifier: z.string().optional(),
  componentName: z.string().min(1),
  system: z.string().min(1),
  values: z.array(TechnicalRecordValueSchema).default([]),
  pinOrTerminal: z.string().optional(),
  locationText: z.string().optional(),
  symptoms: z.array(z.string()).default([]),
  diagnosticProcedure: z.array(z.string()).default([]),
  applicability: ApplicabilitySchema,
  variantScope: z.enum([
    "owner_1993_klde_confirmed",
    "owner_1994_donor_klde_confirmed",
    "cross_year_93_94_conditional",
    "haynes_probe_general",
    "ford_es_93_manual",
    "mazda_626_mx6_reference_only",
  ]),
  discrepancies: z.array(TechnicalDiscrepancySchema).default([]),
  uncertainties: z.array(z.string()).default([]),
  provenance: z.array(ProvenanceRefSchema).min(1),
  evidenceAssets: z.array(TechnicalEvidenceAssetSchema).default([]),
  webUrl: z.string().min(1).optional(),
  verificationStatus: VerificationStatusSchema,
  publicationStatus: PublicationStatusSchema,
  tags: z.array(z.string()).default([]),
});

export const ReleaseEnvironmentSchema = z.enum([
  "local-preview",
  "staging",
  "production-access",
  "production-public",
]);

export const ReleaseIndexingPolicySchema = z.enum(["noindex", "allow"]);

export const ReleaseSourceEntrySchema = z.object({
  sourceId: SourceSlugSchema,
  title: z.string().min(1),
  edition: z.string().min(1),
  publicationStatus: PublicationStatusSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().nonnegative(),
  pageCount: z.number().int().min(1),
  originalVerifiedOnDisk: z.boolean(),
});

export const ReleaseManifestSchema = z.object({
  schemaVersion: SchemaVersionSchema.default(SCHEMA_VERSION),
  releaseId: z.string().regex(/^[a-z0-9][a-z0-9._-]{2,}$/),
  createdAt: z.string().min(1),
  environment: ReleaseEnvironmentSchema,
  indexingPolicy: ReleaseIndexingPolicySchema,
  profile: z.string().min(1),
  editionKind: z.enum(["work_local", "complete_edition", "curated_ci"]),
  mediaVersioning: z.enum(["none", "content-hash"]),
  git: z.object({
    commitSha: z.string().min(7),
    branch: z.string().min(1),
    dirty: z.boolean(),
    dirtyFilesCount: z.number().int().nonnegative(),
  }),
  urls: z.object({
    siteUrl: z.string().min(1),
    mediaBaseUrl: z.string(),
  }),
  cloudflareTarget: z.object({
    accountId: z.string().optional(),
    workerName: z.string().min(1),
    r2BucketName: z.string().optional(),
  }),
  sources: z.array(ReleaseSourceEntrySchema),
  toolVersions: z.object({
    node: z.string().min(1),
    pnpm: z.string().optional(),
    astro: z.string().optional(),
    starlight: z.string().optional(),
    wrangler: z.string().optional(),
    rclone: z.string().optional(),
  }),
  contractVersions: z.object({
    coreSchemaVersion: SchemaVersionSchema,
    schemaCount: z.number().int().positive(),
    schemasSha256: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  counts: z.object({
    htmlPages: z.number().int().nonnegative(),
    staticWebFiles: z.number().int().nonnegative(),
    markdownFiles: z.number().int().nonnegative(),
    chunkFiles: z.number().int().nonnegative(),
    indexFiles: z.number().int().nonnegative(),
    mediaObjects: z.number().int().nonnegative(),
    mediaMasterPngs: z.number().int().nonnegative(),
    mediaWebps: z.number().int().nonnegative(),
    sections: z.number().int().nonnegative(),
    figures: z.number().int().nonnegative(),
    tables: z.number().int().nonnegative(),
    technicalRecords: z.number().int().nonnegative(),
    overridesApplied: z.number().int().nonnegative(),
  }),
  sizes: z.object({
    webTotalBytes: z.number().int().nonnegative(),
    webMaxFileBytes: z.number().int().nonnegative(),
    webMaxFilePath: z.string().min(1),
    mediaTotalBytes: z.number().int().nonnegative(),
    mediaMasterBytes: z.number().int().nonnegative(),
    mediaWebpBytes: z.number().int().nonnegative(),
    combinedTotalBytes: z.number().int().nonnegative(),
  }),
  cloudflareLimits: z.object({
    workersStaticMaxFiles: z.number().int().positive(),
    workersStaticMaxFileBytes: z.number().int().positive(),
    withinWorkersFreeLimits: z.boolean(),
  }),
  webArtifactsHash: z.string().regex(/^[a-f0-9]{64}$/),
  mediaArtifactsHash: z.string().regex(/^[a-f0-9]{64}$/),
  webManifestPath: z.string().min(1),
  mediaManifestPath: z.string().min(1),
  validation: z.object({
    ok: z.boolean(),
    corpusValidationOk: z.boolean(),
    errors: z.array(z.string()),
    warnings: z.array(z.string()),
  }),
  deployment: z.object({
    mediaUploaded: z.boolean().default(false),
    mediaTarget: z.string().optional(),
    mediaUploadedAt: z.string().optional(),
    mediaNewObjects: z.number().int().nonnegative().optional(),
    mediaReusedObjects: z.number().int().nonnegative().optional(),
    webDeployed: z.boolean().default(false),
    webDeployedAt: z.string().optional(),
    webDeploymentUrl: z.string().optional(),
    verifiedOk: z.boolean().optional(),
    verifiedAt: z.string().optional(),
    rolledBackFromReleaseId: z.string().optional(),
    notes: z.array(z.string()).default([]),
  }),
});

export const RetrievalBundleManifestSchema = z.object({
  schemaVersion: SchemaVersionSchema.default(SCHEMA_VERSION),
  bundleFormatVersion: z.literal("1.0.0").default("1.0.0"),
  releaseId: z.string().regex(/^[a-z0-9][a-z0-9._-]{2,}$/),
  createdAt: z.string().min(1),
  profile: z.string().min(1),
  editionKind: z.enum(["work_local", "complete_edition", "curated_ci"]),
  environment: ReleaseEnvironmentSchema,
  indexingPolicy: ReleaseIndexingPolicySchema,
  accessRecommendation: z.enum([
    "local_only",
    "authenticated_or_authorized",
    "open_public",
  ]),
  hasRestrictedSources: z.boolean(),
  allowedPublicationStatuses: z.array(PublicationStatusSchema).min(1),
  urls: z.object({
    siteUrl: z.string().min(1),
    mediaBaseUrl: z.string(),
    apiUrl: z.string().optional(),
  }),
  gitCommitSha: z.string().min(7),
  contractVersions: z.object({
    coreSchemaVersion: SchemaVersionSchema,
    schemaCount: z.number().int().positive(),
    schemasSha256: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  webArtifactsHash: z.string().regex(/^[a-f0-9]{64}$/),
  mediaArtifactsHash: z.string().regex(/^[a-f0-9]{64}$/),
  bundleSha256: z.string().regex(/^[a-f0-9]{64}$/),
  bundleSizeBytes: z.number().int().nonnegative(),
  bundleGzipSizeBytes: z.number().int().nonnegative().optional(),
  sourceIds: z.array(SourceSlugSchema),
  counts: z.object({
    sources: z.number().int().nonnegative(),
    documents: z.number().int().nonnegative(),
    sections: z.number().int().nonnegative(),
    chunks: z.number().int().nonnegative(),
    technicalRecords: z.number().int().nonnegative(),
    pages: z.number().int().nonnegative(),
    figures: z.number().int().nonnegative(),
    tables: z.number().int().nonnegative(),
    overrides: z.number().int().nonnegative(),
    indexedTerms: z.number().int().nonnegative(),
    postings: z.number().int().nonnegative(),
  }),
});

export const QueryBenchmarkItemSchema = z.object({
  schemaVersion: SchemaVersionSchema.default(SCHEMA_VERSION),
  id: z.string().regex(/^q\d{2}-[a-z0-9-]+$/),
  category: z.string().min(1),
  language: z.enum(["es", "en", "mixed"]),
  query: z.string().min(1),
  applicabilityTarget: z.object({
    years: z.array(z.string()).default([]),
    engines: z.array(z.string()).default([]),
    notes: z.string().optional(),
  }),
  expectedDomains: z.array(z.string()).default([]),
  expectedKeywords: z.array(z.string()).default([]),
  expectedSourceIds: z.array(z.string()).default([]),
  expectedPagesOrIds: z.array(z.string()).default([]),
  expectUnanswerableOrPartial: z.boolean().default(false),
  notes: z.string().optional(),
});

export type ExtractionStatus = z.infer<typeof ExtractionStatusSchema>;
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;
export type ReconstructionQuality = z.infer<typeof ReconstructionQualitySchema>;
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
export type DeclarativeOverride = z.infer<typeof DeclarativeOverrideSchema>;
export type ChunkIndexItem = z.infer<typeof ChunkIndexItemSchema>;
export type SemanticChunk = z.infer<typeof SemanticChunkSchema>;
export type TechnicalDomain = z.infer<typeof TechnicalDomainSchema>;
export type TechnicalRecord = z.infer<typeof TechnicalRecordSchema>;
export type QueryBenchmarkItem = z.infer<typeof QueryBenchmarkItemSchema>;
export type ReleaseEnvironment = z.infer<typeof ReleaseEnvironmentSchema>;
export type ReleaseIndexingPolicy = z.infer<typeof ReleaseIndexingPolicySchema>;
export type ReleaseManifest = z.infer<typeof ReleaseManifestSchema>;
export type RetrievalBundleManifest = z.infer<typeof RetrievalBundleManifestSchema>;
