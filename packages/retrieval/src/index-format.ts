import { z } from "zod";
import {
  ApplicabilitySchema,
  ChunkIdSchema,
  DocumentIndexItemSchema,
  ExtractionMethodSchema,
  ExtractionStatusSchema,
  FigureKindSchema,
  PageIdSchema,
  PhysicalPageRangeSchema,
  PrintedPageRangeSchema,
  ProvenanceRefSchema,
  PublicationStatusSchema,
  ReconstructionQualitySchema,
  RetrievalBundleManifestSchema,
  ReviewStatusSchema,
  SCHEMA_VERSION,
  SectionIndexItemSchema,
  SourceSlugSchema,
  SourceUrnSchema,
  TechnicalDomainSchema,
  TechnicalRecordSchema,
  type TechnicalRecord,
  VerificationStatusSchema,
  FigureIdSchema,
  TableIdSchema,
} from "@probe/core";

export const SearchModeSchema = z.enum(["hybrid", "technical", "chunks", "sections"]);
export type SearchMode = z.infer<typeof SearchModeSchema>;

export const DocumentKindFilterSchema = z.enum([
  "technical_record",
  "corpus_section",
  "knowledge_topic",
  "project_doc",
]);
export type DocumentKindFilter = z.infer<typeof DocumentKindFilterSchema>;

export const ApiSourceEntrySchema = z.object({
  sourceId: SourceSlugSchema,
  sourceUrn: SourceUrnSchema,
  title: z.string().min(1),
  edition: z.string().min(1),
  publisher: z.string().min(1),
  publicationDate: z.string().min(1),
  languages: z.array(z.string().min(2)).min(1),
  applicability: ApplicabilitySchema,
  publicationStatus: PublicationStatusSchema,
  copyrightNotes: z.string().min(1),
  pageCount: z.number().int().min(1),
  sectionCount: z.number().int().nonnegative(),
  figureCount: z.number().int().nonnegative(),
  tableCount: z.number().int().nonnegative(),
  webUrl: z.string().optional(),
  markdownUrl: z.string().optional(),
  notes: z.string().optional(),
});
export type ApiSourceEntry = z.infer<typeof ApiSourceEntrySchema>;

export const ApiSectionEntrySchema = SectionIndexItemSchema.extend({
  provenance: z.array(ProvenanceRefSchema).default([]),
  discrepancies: z.array(z.string()).default([]),
  pendingQuestions: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  system: z.string().optional(),
});
export type ApiSectionEntry = z.infer<typeof ApiSectionEntrySchema>;

export const ApiChunkEntrySchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION).default(SCHEMA_VERSION),
  chunkId: ChunkIdSchema,
  parentUnitId: z.string().min(1),
  corpusLayer: z.enum(["corpus", "knowledge", "project"]),
  documentKind: z.enum(["corpus_section", "knowledge_topic", "project_doc"]),
  sourceId: SourceSlugSchema.optional(),
  title: z.string().min(1),
  sectionTitle: z.string().min(1),
  headingPath: z.array(z.string().min(1)).min(1),
  domain: z.string().optional(),
  system: z.string().optional(),
  language: z.string().min(2).default("es"),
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
  extractionMethod: ExtractionMethodSchema.default("unknown"),
  reviewStatus: ReviewStatusSchema.default("unreviewed"),
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  publicationStatus: PublicationStatusSchema,
  keywords: z.array(z.string()).default([]),
  excerpt: z.string().min(1),
  bodyMarkdown: z.string().min(1),
  provenance: z.array(ProvenanceRefSchema).default([]),
  discrepancies: z.array(z.string()).default([]),
  pendingQuestions: z.array(z.string()).default([]),
  detectedUnits: z.array(z.string()).default([]),
  markdownUrl: z.string().min(1),
  htmlUrl: z.string().min(1),
});
export type ApiChunkEntry = z.infer<typeof ApiChunkEntrySchema>;

export const ApiPageEntrySchema = z.object({
  pageId: PageIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1).default("unknown"),
  chapterId: z.string().optional(),
  sectionId: z.string().optional(),
  contentType: z.string().min(1),
  extractionMethod: ExtractionMethodSchema,
  reviewStatus: ReviewStatusSchema,
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  publicationStatus: PublicationStatusSchema,
  ocrMeanConfidence: z.number().min(0).max(100).nullable().default(null),
  anomalies: z.array(z.string()).default([]),
  figureIds: z.array(FigureIdSchema).default([]),
  tableIds: z.array(TableIdSchema).default([]),
  pageWebUrl: z.string().optional(),
  pageMasterUrl: z.string().optional(),
  sectionWebUrl: z.string().optional(),
  markdownSectionUrl: z.string().optional(),
});
export type ApiPageEntry = z.infer<typeof ApiPageEntrySchema>;

export const ApiFigureEntrySchema = z.object({
  figureId: FigureIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1).default("unknown"),
  sectionId: z.string().optional(),
  title: z.string().min(1),
  caption: z.string().default(""),
  figureKind: FigureKindSchema,
  legibilityReview: ReviewStatusSchema,
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  publicationStatus: PublicationStatusSchema,
  crop: z
    .object({
      pageWidthPx: z.number().int().min(1),
      pageHeightPx: z.number().int().min(1),
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      width: z.number().int().min(1),
      height: z.number().int().min(1),
      dpi: z.number().positive().optional(),
    })
    .optional(),
  webAssetUrl: z.string().min(1),
  masterAssetUrl: z.string().min(1),
  sectionWebUrl: z.string().optional(),
  markdownSectionUrl: z.string().optional(),
});
export type ApiFigureEntry = z.infer<typeof ApiFigureEntrySchema>;

export const ApiTableEntrySchema = z.object({
  tableId: TableIdSchema,
  sourceId: SourceSlugSchema,
  physicalPage: z.number().int().min(1),
  printedPage: z.string().min(1).default("unknown"),
  sectionId: z.string().optional(),
  title: z.string().min(1),
  visualReferenceFigureId: FigureIdSchema,
  rowCount: z.number().int().nonnegative(),
  columnCount: z.number().int().min(1),
  columns: z.array(z.string()).default([]),
  rows: z.array(z.array(z.string())).default([]),
  units: z.array(z.string()).default([]),
  extractionMethod: ExtractionMethodSchema,
  reviewStatus: ReviewStatusSchema,
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  reconstructionQuality: ReconstructionQualitySchema.optional(),
  qualityMetrics: z
    .object({
      emptyCellRatio: z.number().min(0).max(1),
      rowConsistency: z.number().min(0).max(1),
      numericColumnAlignment: z.number().min(0).max(1),
      headerRowPresent: z.boolean(),
    })
    .optional(),
  warnings: z.array(z.string()).default([]),
  publicationStatus: PublicationStatusSchema,
  visualFigureWebUrl: z.string().optional(),
  visualFigureMasterUrl: z.string().optional(),
  sectionWebUrl: z.string().optional(),
  markdownSectionUrl: z.string().optional(),
});
export type ApiTableEntry = z.infer<typeof ApiTableEntrySchema>;

export const IndexedDocMetaSchema = z.object({
  docIdx: z.number().int().nonnegative(),
  id: z.string().min(1),
  parentUnitId: z.string().optional(),
  kind: z.enum(["technical", "chunk", "section"]),
  documentKind: DocumentKindFilterSchema,
  title: z.string().min(1),
  searchHeader: z.string(),
  tokenCount: z.number().int().min(1),
  tokenEstimate: z.number().int().min(1),
  sourceIds: z.array(z.string()),
  language: z.string().min(2),
  domain: z.string().optional(),
  system: z.string().optional(),
  physicalPages: PhysicalPageRangeSchema.optional(),
  printedPages: z.array(z.string()).default([]),
  applicability: ApplicabilitySchema,
  variantScope: z.string().optional(),
  extractionStatus: ExtractionStatusSchema.optional(),
  verificationStatus: VerificationStatusSchema.optional(),
  reviewStatus: z.string().optional(),
  publicationStatus: PublicationStatusSchema,
  hasDiscrepancies: z.boolean(),
  hasUncertainties: z.boolean(),
});
export type IndexedDocMeta = z.infer<typeof IndexedDocMetaSchema>;

/** Compact tuple: [docIdx, tf, inHeader (0 | 1)] */
export const PostingEntrySchema = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().min(1),
  z.union([z.literal(0), z.literal(1)]),
]);
export type PostingEntry = z.infer<typeof PostingEntrySchema>;

export const PrecomputedIndexDataSchema = z.object({
  avgDocLen: z.number().positive(),
  docs: z.array(IndexedDocMetaSchema),
  postings: z.record(z.string(), z.array(PostingEntrySchema)),
});
export type PrecomputedIndexData = z.infer<typeof PrecomputedIndexDataSchema>;

export const RetrievalBundleSchema = z.object({
  manifest: RetrievalBundleManifestSchema,
  sources: z.array(ApiSourceEntrySchema),
  documents: z.array(DocumentIndexItemSchema),
  sections: z.array(ApiSectionEntrySchema),
  chunks: z.array(ApiChunkEntrySchema),
  technicalRecords: z.array(TechnicalRecordSchema),
  pages: z.array(ApiPageEntrySchema),
  figures: z.array(ApiFigureEntrySchema),
  tables: z.array(ApiTableEntrySchema),
  indices: z.object({
    hybrid: PrecomputedIndexDataSchema,
    sections: PrecomputedIndexDataSchema,
    chunks: PrecomputedIndexDataSchema.optional(),
  }),
});
export type RetrievalBundle = z.infer<typeof RetrievalBundleSchema>;

export interface SearchFilters {
  source?: string;
  year?: number;
  engine?: string;
  transmission?: string;
  market?: string;
  system?: string;
  domain?: string;
  language?: string;
  documentKind?: DocumentKindFilter;
  verificationStatus?: string;
  includeUnknownVariants?: boolean;
}

export interface SearchRequest {
  query: string;
  mode?: SearchMode;
  filters?: SearchFilters;
  limit?: number;
  offset?: number;
}

export interface EvidenceAssetView {
  kind: "page" | "figure" | "table" | "override";
  id?: string;
  sourceId: string;
  physicalPage: number;
  printedPage: string;
  webpUrl?: string;
  pngUrl?: string;
  overrideUrl?: string;
  sectionUrl?: string;
  publicationStatus: string;
}

export interface SearchHit {
  id: string;
  parentUnitId?: string;
  kind: "technical" | "chunk" | "section";
  documentKind: DocumentKindFilter;
  title: string;
  snippet: string;
  retrieval: {
    score: number;
    bm25Score: number;
    rank: number;
    matchedTerms: string[];
    expandedTermsMatched: string[];
    variantScoreMultiplier: number;
  };
  verification: {
    extractionStatus?: string;
    verificationStatus: string;
    reviewStatus: string;
    humanVerified: boolean;
    hasDiscrepancies: boolean;
    hasUncertainties: boolean;
  };
  provenance: {
    sourceIds: string[];
    physicalPages?: { start: number; end: number };
    printedPages: string[] | string;
    sectionUrl?: string;
    markdownUrl?: string;
  };
  applicability: {
    declared: z.infer<typeof ApplicabilitySchema>;
    variantScope?: string;
    compatibilityStatus: string;
    matchedDimensions: string[];
    unknownDimensions: string[];
    incompatibleReasons: string[];
    notes?: string;
  };
  originalUnits: string[];
  discrepancies: Array<{
    topic: string;
    positions?: Array<{ sourceId: string; statement: string }>;
    resolutionNote?: string;
  }>;
  uncertainties: string[];
  evidenceAssets: EvidenceAssetView[];
  technicalData?: TechnicalRecord;
  chunkData?: {
    corpusLayer: string;
    headingPath: string[];
    chunkIndex: number;
    chunkCount: number;
    tokenEstimate: number;
    containsTable: boolean;
    containsProcedure: boolean;
    bodyMarkdown: string;
    figureIds: string[];
    tableIds: string[];
  };
  sectionData?: {
    hierarchy: string[];
    figureIds: string[];
    tableIds: string[];
  };
}

export interface SearchResponse {
  releaseId: string;
  profile: string;
  query: string;
  mode: SearchMode;
  appliedFilters: SearchFilters;
  queryAnalysis: {
    baseTerms: string[];
    expandedTerms: string[];
    appliedAliases: Array<{ matchedPhrase: string; addedTerms: string[] }>;
    inferredVariantIntent: {
      models: string[];
      years: number[];
      generation?: string;
      engines: string[];
      transmissions: string[];
      markets: string[];
    };
  };
  diagnostics: {
    evidenceStatus: "sufficient" | "partial_or_disputed" | "weak_or_absent";
    totalMatches: number;
    returnedCount: number;
    topScore: number;
    hasIncompatibleOnlyMatches: boolean;
    boundaryWarnings: string[];
  };
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
    nextOffset: number | null;
    nextCursor: string | null;
  };
  results: SearchHit[];
}
