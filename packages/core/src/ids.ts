import { z } from "zod";

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SOURCE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SOURCE_URN_REGEX = /^src:[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DOC_ID_REGEX = /^doc:[a-z0-9-]+:[a-z0-9-]+$/;
export const SECTION_ID_REGEX = /^sec:[a-z0-9-]+:[a-z0-9-]+$/;
export const PAGE_ID_REGEX = /^page:[a-z0-9-]+:p\d{4,}$/;
export const FIGURE_ID_REGEX = /^fig:[a-z0-9-]+:p\d{4,}-\d{2,}$/;
export const TABLE_ID_REGEX = /^tbl:[a-z0-9-]+:p\d{4,}-\d{2,}$/;
export const KNOWLEDGE_ID_REGEX = /^kb:[a-z0-9-]+:[a-z0-9-]+$/;
export const PROJECT_ID_REGEX = /^proj:[a-z0-9-]+$/;
export const CHUNK_ID_REGEX = /^chk:[a-z0-9-]+:[a-z0-9-]+:\d{3,}$/;
export const TECH_RECORD_ID_REGEX = /^tech:[a-z0-9_]+:[a-z0-9-]+$/;
export const OVERRIDE_ID_REGEX = /^ovr:[a-z0-9-]+:[a-z0-9:_.-]+$/;

export const SourceSlugSchema = z.string().regex(SOURCE_SLUG_REGEX, "Invalid source slug");
export const SourceUrnSchema = z.string().regex(SOURCE_URN_REGEX, "Expected src:<slug>");
export const DocIdSchema = z.string().regex(DOC_ID_REGEX, "Expected doc:<sourceId>:<slug>");
export const SectionIdSchema = z.string().regex(SECTION_ID_REGEX, "Expected sec:<sourceId>:<slug>");
export const PageIdSchema = z.string().regex(PAGE_ID_REGEX, "Expected page:<sourceId>:p0001");
export const FigureIdSchema = z.string().regex(FIGURE_ID_REGEX, "Expected fig:<sourceId>:p0001-01");
export const TableIdSchema = z.string().regex(TABLE_ID_REGEX, "Expected tbl:<sourceId>:p0001-01");
export const KnowledgeIdSchema = z.string().regex(KNOWLEDGE_ID_REGEX, "Expected kb:<domain>:<slug>");
export const ProjectIdSchema = z.string().regex(PROJECT_ID_REGEX, "Expected proj:<slug>");
export const ChunkIdSchema = z
  .string()
  .regex(CHUNK_ID_REGEX, "Expected chk:<scope>:<unit-slug>:<nnn>");
export const TechRecordIdSchema = z
  .string()
  .regex(TECH_RECORD_ID_REGEX, "Expected tech:<domain>:<slug>");
export const OverrideIdSchema = z
  .string()
  .regex(OVERRIDE_ID_REGEX, "Expected ovr:<sourceId>:<targetSlug>");

export const AnyUnitIdSchema = z.union([
  SectionIdSchema,
  KnowledgeIdSchema,
  ProjectIdSchema,
  DocIdSchema,
  ChunkIdSchema,
]);

export function padPageNumber(page: number): string {
  if (!Number.isInteger(page) || page < 1) {
    throw new RangeError(`Physical PDF page must be >= 1, got ${page}`);
  }
  return String(page).padStart(4, "0");
}

export function slugify(input: string): string {
  const normalized = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized.length > 0 ? normalized : "untitled";
}

export function makeSourceUrn(sourceId: string): string {
  return `src:${SourceSlugSchema.parse(sourceId)}`;
}

export function makeDocId(sourceId: string, slug: string): string {
  return `doc:${SourceSlugSchema.parse(sourceId)}:${slugify(slug)}`;
}

export function makeSectionId(sourceId: string, slug: string): string {
  return `sec:${SourceSlugSchema.parse(sourceId)}:${slugify(slug)}`;
}

export function makePageId(sourceId: string, physicalPage: number): string {
  return `page:${SourceSlugSchema.parse(sourceId)}:p${padPageNumber(physicalPage)}`;
}

export function makeFigureId(sourceId: string, physicalPage: number, index: number): string {
  if (!Number.isInteger(index) || index < 1) {
    throw new RangeError(`Figure index must be >= 1, got ${index}`);
  }
  return `fig:${SourceSlugSchema.parse(sourceId)}:p${padPageNumber(physicalPage)}-${String(index).padStart(2, "0")}`;
}

export function makeTableId(sourceId: string, physicalPage: number, index: number): string {
  if (!Number.isInteger(index) || index < 1) {
    throw new RangeError(`Table index must be >= 1, got ${index}`);
  }
  return `tbl:${SourceSlugSchema.parse(sourceId)}:p${padPageNumber(physicalPage)}-${String(index).padStart(2, "0")}`;
}

export function makeKnowledgeId(domain: string, slug: string): string {
  return `kb:${slugify(domain)}:${slugify(slug)}`;
}

export function makeProjectId(slug: string): string {
  return `proj:${slugify(slug)}`;
}

export function makeChunkId(scope: string, unitSlug: string, index: number): string {
  const padded = String(index).padStart(3, "0");
  return `chk:${slugify(scope)}:${slugify(unitSlug)}:${padded}`;
}

export function makeTechRecordId(domain: string, slug: string): string {
  const normalizedDomain = domain
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_");
  return `tech:${normalizedDomain}:${slugify(slug)}`;
}

export function makeOverrideId(sourceId: string, targetSlug: string): string {
  const cleanTarget = targetSlug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9:_.-]+/g, "-");
  return `ovr:${slugify(sourceId)}:${cleanTarget}`;
}
