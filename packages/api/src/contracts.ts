import { z } from "zod";
import {
  ChunkIdSchema,
  FigureIdSchema,
  SourceSlugSchema,
  TableIdSchema,
  TechRecordIdSchema,
  TechnicalDomainSchema,
  VerificationStatusSchema,
} from "@probe/core";
import { DocumentKindFilterSchema, SearchModeSchema } from "@probe/retrieval";

export const MAX_QUERY_LENGTH = 500;
export const MAX_SEARCH_LIMIT = 50;
export const DEFAULT_SEARCH_LIMIT = 10;
export const MAX_SEARCH_OFFSET = 1000;
export const MAX_POST_BODY_BYTES = 16 * 1024;
export const MAX_URL_LENGTH = 2048;

const BooleanStringSchema = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

export const SearchQueryParamsSchema = z
  .object({
    q: z.string().trim().min(1).max(MAX_QUERY_LENGTH),
    mode: SearchModeSchema.optional().default("hybrid"),
    source: SourceSlugSchema.optional(),
    year: z.coerce.number().int().min(1988).max(2005).optional(),
    engine: z.string().trim().min(1).max(48).optional(),
    transmission: z.string().trim().min(1).max(48).optional(),
    market: z.string().trim().min(1).max(48).optional(),
    system: z.string().trim().min(1).max(48).optional(),
    domain: TechnicalDomainSchema.optional(),
    language: z.enum(["es", "en"]).optional(),
    documentKind: DocumentKindFilterSchema.optional(),
    verificationStatus: VerificationStatusSchema.optional(),
    includeUnknownVariants: BooleanStringSchema.optional().default("true"),
    limit: z.coerce.number().int().min(1).max(MAX_SEARCH_LIMIT).optional().default(DEFAULT_SEARCH_LIMIT),
    offset: z.coerce.number().int().min(0).max(MAX_SEARCH_OFFSET).optional(),
    cursor: z
      .union([
        z.number().int().min(0).max(MAX_SEARCH_OFFSET),
        z
          .string()
          .trim()
          .regex(/^\d+$/)
          .transform((v) => Number.parseInt(v, 10))
          .pipe(z.number().int().min(0).max(MAX_SEARCH_OFFSET)),
      ])
      .optional(),
  })
  .strict();

export const SearchPostFiltersSchema = z
  .object({
    source: SourceSlugSchema.optional(),
    year: z.number().int().min(1988).max(2005).optional(),
    engine: z.string().trim().min(1).max(48).optional(),
    transmission: z.string().trim().min(1).max(48).optional(),
    market: z.string().trim().min(1).max(48).optional(),
    system: z.string().trim().min(1).max(48).optional(),
    domain: TechnicalDomainSchema.optional(),
    language: z.enum(["es", "en"]).optional(),
    documentKind: DocumentKindFilterSchema.optional(),
    verificationStatus: VerificationStatusSchema.optional(),
    includeUnknownVariants: z.boolean().optional().default(true),
  })
  .strict();

export const SearchPostBodySchema = z
  .object({
    q: z.string().trim().min(1).max(MAX_QUERY_LENGTH).optional(),
    query: z.string().trim().min(1).max(MAX_QUERY_LENGTH).optional(),
    mode: SearchModeSchema.optional().default("hybrid"),
    filters: SearchPostFiltersSchema.optional().default({}),
    limit: z.number().int().min(1).max(MAX_SEARCH_LIMIT).optional().default(DEFAULT_SEARCH_LIMIT),
    offset: z.number().int().min(0).max(MAX_SEARCH_OFFSET).optional(),
    cursor: z
      .union([
        z.number().int().min(0).max(MAX_SEARCH_OFFSET),
        z
          .string()
          .trim()
          .regex(/^\d+$/)
          .transform((v) => Number.parseInt(v, 10))
          .pipe(z.number().int().min(0).max(MAX_SEARCH_OFFSET)),
      ])
      .optional(),
  })
  .strict()
  .refine((val) => Boolean(val.q ?? val.query), {
    message: "Missing required field 'q' (or 'query').",
  });

export const PaginationParamsSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(MAX_SEARCH_LIMIT).optional().default(50),
    offset: z.coerce.number().int().min(0).max(MAX_SEARCH_OFFSET).optional().default(0),
  })
  .strict();

export const TechnicalListQuerySchema = PaginationParamsSchema.extend({
  domain: TechnicalDomainSchema.optional(),
}).strict();

export const PathParamsValidators = {
  sourceId: SourceSlugSchema,
  chunkId: ChunkIdSchema,
  domain: TechnicalDomainSchema,
  recordId: TechRecordIdSchema,
  physicalPage: z.coerce.number().int().min(1).max(10000),
  figureId: FigureIdSchema,
  tableId: TableIdSchema,
};

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    requestId: string;
    releaseId?: string;
    details?: unknown;
  };
}
