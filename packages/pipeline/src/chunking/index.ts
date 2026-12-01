import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  FigureRecordSchema,
  PageRecordSchema,
  SemanticChunkSchema,
  TableRecordSchema,
  makeChunkId,
  parseMarkdownUnit,
  serializeMarkdownUnit,
  slugify,
  type Applicability,
  type ExtractionStatus,
  type FigureRecord,
  type PageRecord,
  type SectionUnitFrontmatter,
  type SemanticChunk,
  type TableRecord,
  type VerificationStatus,
} from "@probe/core";
import { writeFileAtomic, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { resolveDualStatuses } from "../shared.js";

export const CHUNK_TARGET_MIN_TOKENS = 500;
export const CHUNK_TARGET_MAX_TOKENS = 2000;
const CHUNK_SOFT_PACK_TOKENS = 1650;

export interface DistributionSummary {
  count: number;
  charCount: { min: number; median: number; p95: number; max: number };
  tokenEstimate: { min: number; median: number; p95: number; max: number };
  pageSpan: { min: number; median: number; p95: number; max: number };
  figureCount: { min: number; median: number; p95: number; max: number };
  tableCount: { min: number; median: number; p95: number; max: number };
}

export interface ChunkRunResult {
  totalUnits: number;
  totalChunks: number;
  chunks: SemanticChunk[];
  sectionDistribution: DistributionSummary;
  chunkDistribution: DistributionSummary;
  reportJsonPath: string;
  reportMarkdownPath: string;
}

interface LoadedUnit {
  file: string;
  corpusLayer: "corpus" | "knowledge" | "project";
  route: string;
  webUrl: string;
  scope: string;
  unitSlug: string;
  frontmatter: SectionUnitFrontmatter;
  body: string;
}

interface AtomicBlock {
  text: string;
  headingPath: string[];
  topLevelHeading: string;
  startsNewH2: boolean;
  pageNum?: number;
  kind: "table" | "code" | "procedure" | "prose";
}

async function walkFilesLocal(dir: string): Promise<string[]> {
  if (!fs.existsSync(dir)) return [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walkFilesLocal(full);
      if (entry.isFile()) return [full];
      return [];
    }),
  );
  return nested.flat().sort();
}

export function estimateTokens(text: string): number {
  const chars = text.trim().length;
  return Math.max(1, Math.ceil(chars / 4));
}

function summarizeNumbers(values: number[]): {
  min: number;
  median: number;
  p95: number;
  max: number;
} {
  if (values.length === 0) return { min: 0, median: 0, p95: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number): number => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
    return sorted[idx]!;
  };
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[mid]!
      : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
  return {
    min: sorted[0]!,
    median,
    p95: at(0.95),
    max: sorted[sorted.length - 1]!,
  };
}

function splitUnescapedPipes(trimmed: string): string[] {
  const inner = trimmed.replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/);
}

function parseGfmDelimiterColumns(line: string): number | null {
  const t = line.trim();
  if (!t || !/(?<!\\)\|/.test(t)) return null;
  if (/^[-*+]\s+/.test(t)) return null;
  const cells = splitUnescapedPipes(t);
  if (cells.length === 0) return null;
  for (const cell of cells) {
    if (!/^\s*:?-+:\s*$|^\s*:?-+\s*$/.test(cell)) return null;
  }
  return cells.length;
}

function isGfmTableStart(lines: string[], idx: number): boolean {
  if (idx + 1 >= lines.length) return false;
  const header = lines[idx]!.trim();
  if (!header) return false;
  if (/^(?:#{1,6}(?:\s|$)|`{3,}|~{3,}|>|<!--|(?:[-*+]|\d{1,9}[.)])(?:\s|$)|(?:[-*_]\s*){3,}$)/.test(header)) {
    return false;
  }
  const delimCols = parseGfmDelimiterColumns(lines[idx + 1]!);
  if (delimCols === null) return false;
  return splitUnescapedPipes(header).length === delimCols;
}

function isGfmTableContinuationLine(line: string): boolean {
  if (/^(?: {4,}|\t)/.test(line)) return true;
  const t = line.trim();
  if (!t) return false;
  if (/^#{1,6}(?:\s|$)/.test(t)) return false;
  if (/^(?:`{3,}|~{3,})/.test(t)) return false;
  if (/^>/.test(t)) return false;
  if (/^<!--/.test(t)) return false;
  if (/^(?:[-*_]\s*){3,}$/.test(t)) return false;
  if (/^(?:[-*+]|\d{1,9}[.)])(?:\s|$)/.test(t)) return false;
  return true;
}

function splitIntoAtomicBlocks(unitTitle: string, body: string): AtomicBlock[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: AtomicBlock[] = [];
  let h2 = "";
  let h3 = "";
  let activePage: number | undefined;

  const currentHeadingPath = (): string[] => {
    const out = [unitTitle];
    if (h2) out.push(h2);
    if (h3) out.push(h3);
    return out;
  };

  let i = 0;
  let pendingHeadingPrefix: string[] = [];
  let pendingStartsH2 = false;

  const pushBlock = (
    rawLines: string[],
    kind: AtomicBlock["kind"],
    overrideStartsH2?: boolean,
  ): void => {
    const joined = [...pendingHeadingPrefix, ...rawLines].join("\n").trim();
    pendingHeadingPrefix = [];
    const startsH2 = overrideStartsH2 ?? pendingStartsH2;
    pendingStartsH2 = false;
    if (!joined) return;
    blocks.push({
      text: joined,
      headingPath: currentHeadingPath(),
      topLevelHeading: h2 || unitTitle,
      startsNewH2: startsH2,
      pageNum: activePage,
      kind,
    });
  };

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const htmlPageMatch = trimmed.match(/^<!--\s*page:\s*(\d+)/i);
    if (htmlPageMatch) {
      activePage = Number.parseInt(htmlPageMatch[1]!, 10);
      pendingHeadingPrefix.push(line);
      i++;
      continue;
    }

    const mdHeadingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (mdHeadingMatch) {
      const level = mdHeadingMatch[1]!.length;
      const headingText = mdHeadingMatch[2]!.trim();
      if (level <= 2) {
        h2 = headingText;
        h3 = "";
        pendingStartsH2 = true;
      } else {
        h3 = headingText;
      }
      const pdfPageMatch = headingText.match(/P[áa]gina\s+f[íi]sica\s+PDF\s+(\d+)/i);
      if (pdfPageMatch) {
        activePage = Number.parseInt(pdfPageMatch[1]!, 10);
      }
      pendingHeadingPrefix.push(line);
      i++;
      continue;
    }

    // Fenced code block
    if (/^(```|~~~)/.test(trimmed)) {
      const fence = trimmed.slice(0, 3);
      const buf = [line];
      i++;
      while (i < lines.length) {
        buf.push(lines[i]!);
        if (lines[i]!.trim().startsWith(fence)) {
          i++;
          break;
        }
        i++;
      }
      pushBlock(buf, "code");
      continue;
    }

    // Markdown table block (kept intact per GFM §4.10 so tables are never split mid-row)
    if (isGfmTableStart(lines, i)) {
      const buf = [line, lines[i + 1]!];
      i += 2;
      while (i < lines.length && isGfmTableContinuationLine(lines[i]!)) {
        buf.push(lines[i]!);
        i++;
      }
      pushBlock(buf, "table");
      continue;
    }

    // Numbered procedure block: preserve steps; if oversized, split cleanly between steps
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const outerIndent = line.match(/^\s*/)?.[0].length ?? 0;
      const stepGroups: string[][] = [];
      let currentStep: string[] = [line];
      i++;
      while (i < lines.length) {
        const cur = lines[i]!;
        const curTrim = cur.trim();
        if (/^#{1,4}\s+/.test(curTrim) || /^<!--\s*page:/i.test(curTrim)) break;
        if (isGfmTableStart(lines, i)) {
          break;
        }
        const stepMatch = cur.match(/^(\s*)\d+[.)]\s+/);
        if (stepMatch && (stepMatch[1]?.length ?? 0) <= outerIndent + 1) {
          stepGroups.push(currentStep);
          currentStep = [cur];
          i++;
          continue;
        }
        if (!curTrim) {
          // Look ahead: stay in procedure if next non-empty line is another numbered step or indented continuation
          let nextNonEmpty = i + 1;
          while (nextNonEmpty < lines.length && !lines[nextNonEmpty]!.trim()) nextNonEmpty++;
          if (
            nextNonEmpty < lines.length &&
            (/^\s*\d+[.)]\s+/.test(lines[nextNonEmpty]!) || /^\s{2,}\S/.test(lines[nextNonEmpty]!))
          ) {
            currentStep.push(cur);
            i++;
            continue;
          }
          i++;
          break;
        }
        currentStep.push(cur);
        i++;
      }
      stepGroups.push(currentStep);

      const fullProcText = stepGroups.map((g) => g.join("\n")).join("\n");
      if (estimateTokens(fullProcText) <= CHUNK_TARGET_MAX_TOKENS) {
        pushBlock([fullProcText], "procedure");
      } else {
        // Group numbered steps cleanly without ever breaking a single step
        let acc: string[] = [];
        for (const step of stepGroups) {
          const stepText = step.join("\n");
          if (acc.length > 0 && estimateTokens([...acc, stepText].join("\n")) > CHUNK_SOFT_PACK_TOKENS) {
            pushBlock(acc, "procedure");
            acc = [stepText];
          } else {
            acc.push(stepText);
          }
        }
        if (acc.length > 0) pushBlock(acc, "procedure");
      }
      continue;
    }

    // Standard prose / bullet / blockquote paragraph
    const para: string[] = [line];
    i++;
    while (i < lines.length) {
      const cur = lines[i]!;
      const curTrim = cur.trim();
      if (!curTrim) {
        i++;
        break;
      }
      if (
        /^(#{1,4}\s+|```|~~~)/.test(curTrim) ||
        /^<!--\s*page:/i.test(curTrim) ||
        /^\s*\d+[.)]\s+/.test(cur) ||
        isGfmTableStart(lines, i)
      ) {
        break;
      }
      para.push(cur);
      i++;
    }
    pushBlock(para, "prose");
  }

  if (pendingHeadingPrefix.length > 0) {
    pushBlock([], "prose");
  }

  return blocks;
}

function splitOversizedProse(block: AtomicBlock): AtomicBlock[] {
  if (block.kind === "table" || block.kind === "code" || block.kind === "procedure") return [block];
  if (estimateTokens(block.text) <= CHUNK_TARGET_MAX_TOKENS) return [block];

  const lines = block.text.split("\n");
  const pieces: AtomicBlock[] = [];
  let acc: string[] = [];
  let first = true;

  for (const line of lines) {
    if (acc.length > 0 && estimateTokens([...acc, line].join("\n")) > CHUNK_SOFT_PACK_TOKENS) {
      pieces.push({
        ...block,
        startsNewH2: first ? block.startsNewH2 : false,
        text: acc.join("\n"),
      });
      first = false;
      acc = [line];
    } else {
      acc.push(line);
    }
  }
  if (acc.length > 0) {
    pieces.push({
      ...block,
      startsNewH2: first ? block.startsNewH2 : false,
      text: acc.join("\n"),
    });
  }
  return pieces;
}

export function refineChunkApplicability(
  base: Applicability,
  chunkText: string,
  headingPath: string[],
): Applicability {
  const headingStr = headingPath.join(" ");
  const combined = `${headingStr}\n${chunkText}`;
  const refined: Applicability = {
    ...base,
    engines: [...base.engines],
    transmissions: [...base.transmissions],
    markets: [...base.markets],
  };

  const hasV6 =
    /\b(2\.5\s*l|2,5\s*l|kl-?de|24\s*v|six-cylinder|v6\s+engine|6\s+cilindros|2\.5l\s+v6|03-0[134]b)\b/i.test(
      combined,
    );
  const hasI4 =
    /\b(2\.0\s*l|2,0\s*l|fs-?de|four-cylinder|4\s+cilindros|cuatro\s+cilindros|16\s*v|2\.0l\s+i4|03-0[134]a)\b/i.test(
      combined,
    );

  if (/\b03-\d{2}b\b/i.test(headingStr)) {
    refined.engines = ["KL-DE 2.5L V6"];
  } else if (/\b03-\d{2}a\b/i.test(headingStr)) {
    refined.engines = ["FS-DE 2.0L I4"];
  } else if (hasV6 && !hasI4) {
    refined.engines = ["KL-DE 2.5L V6"];
  } else if (hasI4 && !hasV6) {
    refined.engines = ["FS-DE 2.0L I4"];
  }

  const affirmativeCombined = combined.replace(
    /(?:no\s+aplica[^\n.]*|ni\s+especifica\s+equivalencias[^\n.]*|ni\s+equivalencias[^\n.]*|not\s+applicable[^\n.]*)/gi,
    " ",
  );
  const isMultiModelBase =
    /mx-?6|626/i.test(base.model) ||
    /mazda\s+626/i.test(base.notes ?? "") ||
    base.make === "unknown";
  const mentionsProbe = /\b(?:ford\s+)?probe\b/i.test(affirmativeCombined);
  const mentions626 =
    /\bmazda\s+626\b|\b626\s+models?\b|\bprobe\s*\/\s*(?:mx-?6\s*\/\s*)?626\b|\b626\s+(?:and|or|&)\s+(?:mx-?6|probe)\b/i.test(
      affirmativeCombined,
    );
  const explicit1998Section =
    (/\b1998\s+and\s+later\b/i.test(headingStr) ||
      /(?:^|\n)(?:#+\s+[^\n]*1998\s+and\s+later|>\s*\*\*Aplicabilidad[^\n]*1998\s+and\s+later|Charging\s+circuit[^\n]*1998\s+and\s+later)/i.test(
        chunkText,
      )) &&
    !/\b1993\s+(through|to|-|–)\s+1997\b/i.test(combined);

  if (explicit1998Section) {
    refined.make = "Mazda";
    refined.model = "626";
    refined.generation = "unknown";
    refined.years = { from: 1998, to: 2001 };
    refined.notes =
      "Chunk acotado explícitamente a modelos 1998 y posteriores (cobertura Mazda 626 1998–2001 de Haynes); no aplicable al Probe 1993–1997.";
  } else if (
    isMultiModelBase &&
    /\b1998\s+and\s+later\b|\b1998\s*(?:through|to|-|–)\s*2001\b/i.test(affirmativeCombined)
  ) {
    refined.make = "Ford / Mazda";
    refined.model = "Probe / MX-6 / 626";
    refined.generation = "unknown";
    refined.years = { from: 1993, to: 2001 };
    refined.notes =
      "Contiene especificaciones generales 1993–1997 (Ford Probe / Mazda MX-6 / 626) junto con filas acotadas explícitamente a 1998 y posteriores (cobertura Mazda 626 1998–2001 de Haynes). Verificar cada fila de la tabla antes de aplicar a 1993–1997.";
  } else if (isMultiModelBase && mentionsProbe && mentions626) {
    refined.make = "Ford / Mazda";
    refined.model = "Probe / MX-6 / 626";
    refined.generation = "unknown";
    refined.notes =
      "El bloque compara variantes Ford Probe y Mazda 626/MX-6; consultar los encabezados internos para separar exactamente cada modelo.";
  } else if (
    /\b1995\s+and\s+later\b/i.test(headingStr) &&
    !/\b1993|1994|earlier|prior\b/i.test(affirmativeCombined)
  ) {
    refined.years = { from: 1995, to: 1997 };
  } else if (
    /\b1993\s+through\s+1995\b/i.test(headingStr) &&
    !/\b1996|1997|1998|later\b/i.test(affirmativeCombined)
  ) {
    refined.years = { from: 1993, to: 1995 };
  } else if (
    /\b1993\s+through\s+1997\b/i.test(combined) &&
    !/\b1998\b/i.test(combined) &&
    refined.years === "unknown"
  ) {
    refined.years = { from: 1993, to: 1997 };
  }

  if (/\bG25M-?R\b/i.test(combined)) {
    refined.transmissions = ["G25M-R 5MT"];
  } else if (/\bF4A-?EL\b/i.test(combined)) {
    refined.transmissions = ["F4A-EL 4AT"];
  } else if (/\bCD4E\b/i.test(combined)) {
    refined.transmissions = ["CD4E 4AT"];
  }

  return refined;
}

function extractKeywords(title: string, headingPath: string[], body: string): string[] {
  const combined = `${title} ${headingPath.join(" ")} ${body}`;
  const codes = new Set<string>();
  const codePatterns = [
    /\bP0\d{3}\b/g,
    /\b(?:KL-?DE|FS-?DE|MECS|EEC-?IV|OBD-?[I12]|STAR|DLC|PCM|ECU|ECT|IAT|TPS|MAF|VAF|CKP|CMP|IAC|EGR|HO2S|HEGO|SRS|ABS)\b/gi,
    /\b(?:STI|STO|TEN|GND|VPWR|SPOUT|MIL|SML|VRIS)\b/gi,
    /\b(?:PA\d+-[A-Z]|ER\d+-[A-Z]|EQ\d+-[A-Z])\b/g,
    /\b(?:[123][A-Z]|F\/P\s*INJ)\b/g,
  ];
  for (const re of codePatterns) {
    for (const m of combined.matchAll(re)) {
      codes.add(m[0]!.trim());
    }
  }
  const words = combined
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9-]+/)
    .filter((w) => w.length >= 4 && !/^\d+$/.test(w));
  const stop = new Set(["para", "con", "sobre", "desde", "hasta", "page", "pagina", "impresa", "fisica", "revision", "extraccion", "unknown", "this", "with", "from", "that", "table", "figure", "figura", "manual"]);
  for (const w of words) {
    if (!stop.has(w)) codes.add(w);
    if (codes.size >= 18) break;
  }
  return [...codes].slice(0, 18);
}

function resolveChunkStatuses(
  u: SectionUnitFrontmatter,
  matchedPages: PageRecord[],
): { extractionStatus: ExtractionStatus; verificationStatus: VerificationStatus } {
  const baseStatuses = resolveDualStatuses({
    extractionMethod: u.extractionMethod,
    reviewStatus: u.reviewStatus,
    explicitExtractionStatus: u.extractionStatus,
    explicitVerificationStatus: u.verificationStatus,
  });

  if (matchedPages.length === 0) return baseStatuses;

  const pageExts = matchedPages.map(
    (p) =>
      p.extractionStatus ??
      resolveDualStatuses({
        extractionMethod: p.extractionMethod,
        reviewStatus: p.reviewStatus,
        contentType: p.contentType,
      }).extractionStatus,
  );
  const pageVers = matchedPages.map(
    (p) =>
      p.verificationStatus ??
      resolveDualStatuses({
        extractionMethod: p.extractionMethod,
        reviewStatus: p.reviewStatus,
        contentType: p.contentType,
      }).verificationStatus,
  );

  let verificationStatus: VerificationStatus;
  if (pageVers.some((v) => v === "disputed")) verificationStatus = "disputed";
  else if (pageVers.some((v) => v === "unresolved_illegible")) verificationStatus = "unresolved_illegible";
  else if (
    baseStatuses.verificationStatus === "human_verified" &&
    pageVers.every((v) => v === "human_verified")
  ) {
    verificationStatus = "human_verified";
  } else if (pageVers.every((v) => v === "multi_agent_cross_checked")) {
    verificationStatus = "multi_agent_cross_checked";
  } else if (
    pageVers.every(
      (v) =>
        v === "agent_reviewed" ||
        v === "multi_agent_cross_checked" ||
        v === "human_verified",
    )
  ) {
    verificationStatus = "agent_reviewed";
  } else {
    verificationStatus = baseStatuses.verificationStatus;
  }

  let extractionStatus: ExtractionStatus = baseStatuses.extractionStatus;
  if (pageExts.some((e) => e === "illegible_or_damaged")) extractionStatus = "illegible_or_damaged";
  else if (pageExts.some((e) => e === "partially_recovered")) extractionStatus = "partially_recovered";
  else if (pageExts.some((e) => e === "layout_reconstructed")) extractionStatus = "layout_reconstructed";

  return { extractionStatus, verificationStatus };
}

export function chunkUnit(
  unit: LoadedUnit,
  pagesBySourceAndNum: Map<string, PageRecord>,
  figures: Map<string, FigureRecord>,
  tables: Map<string, TableRecord>,
): SemanticChunk[] {
  const u = unit.frontmatter;
  const rawBlocks = splitIntoAtomicBlocks(u.title, unit.body).flatMap(splitOversizedProse);
  if (rawBlocks.length === 0) {
    rawBlocks.push({
      text: unit.body.trim() || u.title,
      headingPath: [u.title],
      topLevelHeading: u.title,
      startsNewH2: false,
      kind: "prose",
    });
  }

  // First pass: greedy semantic packing up to CHUNK_SOFT_PACK_TOKENS / CHUNK_TARGET_MAX_TOKENS
  const packed: Array<{ blocks: AtomicBlock[] }> = [];
  for (const blk of rawBlocks) {
    const last = packed[packed.length - 1];
    if (!last) {
      packed.push({ blocks: [blk] });
      continue;
    }
    const curText = last.blocks.map((b) => b.text).join("\n\n");
    const curTokens = estimateTokens(curText);
    const blkTokens = estimateTokens(blk.text);
    const combinedTokens = estimateTokens(`${curText}\n\n${blk.text}`);

    const crossMajorTopic =
      blk.startsNewH2 &&
      curTokens >= CHUNK_TARGET_MIN_TOKENS &&
      blk.topLevelHeading !== last.blocks[last.blocks.length - 1]!.topLevelHeading;

    if (
      !crossMajorTopic &&
      (combinedTokens <= CHUNK_SOFT_PACK_TOKENS ||
        (curTokens < CHUNK_TARGET_MIN_TOKENS &&
          combinedTokens <= CHUNK_TARGET_MAX_TOKENS &&
          blkTokens <= CHUNK_TARGET_MAX_TOKENS))
    ) {
      last.blocks.push(blk);
    } else {
      packed.push({ blocks: [blk] });
    }
  }

  // Second pass: if trailing chunk is below CHUNK_TARGET_MIN_TOKENS and fits cleanly into predecessor, merge it
  if (packed.length >= 2) {
    const tail = packed[packed.length - 1]!;
    const prev = packed[packed.length - 2]!;
    const tailText = tail.blocks.map((b) => b.text).join("\n\n");
    const prevText = prev.blocks.map((b) => b.text).join("\n\n");
    if (
      estimateTokens(tailText) < CHUNK_TARGET_MIN_TOKENS &&
      estimateTokens(`${prevText}\n\n${tailText}`) <= CHUNK_TARGET_MAX_TOKENS
    ) {
      prev.blocks.push(...tail.blocks);
      packed.pop();
    }
  }

  const chunkCount = packed.length;
  const result: SemanticChunk[] = [];
  const seenChunkIds = new Set<string>();

  for (let idx = 0; idx < packed.length; idx++) {
    const group = packed[idx]!.blocks;
    const chunkIndex = idx + 1;
    let chunkId = makeChunkId(unit.scope, unit.unitSlug, chunkIndex);
    if (seenChunkIds.has(chunkId)) {
      chunkId = makeChunkId(unit.scope, `${unit.unitSlug}-${idx + 1}`, chunkIndex);
    }
    seenChunkIds.add(chunkId);

    const bodyText = group.map((b) => b.text).join("\n\n").trim();
    const headingPath = [...new Set(group[0]!.headingPath)].slice(0, 4);
    const sectionTitle =
      group[group.length - 1]!.headingPath[group[group.length - 1]!.headingPath.length - 1] ??
      u.title;

    // Determine physical pages covered by this chunk
    const foundPages = new Set<number>();
    for (const blk of group) {
      if (blk.pageNum !== undefined) foundPages.add(blk.pageNum);
    }
    for (const m of bodyText.matchAll(/P[áa]gina\s+f[íi]sica\s+PDF\s+(\d+)/gi)) {
      foundPages.add(Number.parseInt(m[1]!, 10));
    }
    for (const m of bodyText.matchAll(/\b(?:fig|tbl):[a-z0-9-]+:p(\d{4,})-\d{2,}\b/g)) {
      foundPages.add(Number.parseInt(m[1]!, 10));
    }

    let physicalPages = u.physicalPages;
    if (foundPages.size > 0) {
      const nums = [...foundPages].sort((a, b) => a - b);
      const minP = nums[0]!;
      const maxP = nums[nums.length - 1]!;
      physicalPages = u.physicalPages
        ? {
            start: Math.max(u.physicalPages.start, minP),
            end: Math.min(u.physicalPages.end, maxP),
          }
        : { start: minP, end: maxP };
      if (physicalPages.start > physicalPages.end) {
        physicalPages = { start: minP, end: maxP };
      }
    }

    const matchedPages: PageRecord[] = [];
    const printedSet = new Set<string>();
    if (u.sourceId && physicalPages) {
      for (let p = physicalPages.start; p <= physicalPages.end; p++) {
        const rec = pagesBySourceAndNum.get(`${u.sourceId}:${p}`);
        if (rec) {
          matchedPages.push(rec);
          if (rec.printedPage && rec.printedPage !== "unknown") {
            printedSet.add(rec.printedPage);
          }
        }
      }
    }
    if (printedSet.size === 0 && u.printedPages && typeof u.printedPages !== "string") {
      if (u.printedPages.start !== "unknown") printedSet.add(u.printedPages.start);
      if (u.printedPages.end !== "unknown") printedSet.add(u.printedPages.end);
    }

    const figSet = new Set<string>();
    for (const m of bodyText.matchAll(/\b(fig:[a-z0-9-]+:p\d{4,}-\d{2,})\b/g)) {
      if (figures.has(m[1]!)) figSet.add(m[1]!);
    }
    if (u.kind === "corpus_section" && physicalPages) {
      for (const fid of u.figureIds) {
        const f = figures.get(fid);
        if (f && f.physicalPage >= physicalPages.start && f.physicalPage <= physicalPages.end) {
          figSet.add(fid);
        }
      }
    }

    const tblSet = new Set<string>();
    for (const m of bodyText.matchAll(/\b(tbl:[a-z0-9-]+:p\d{4,}-\d{2,})\b/g)) {
      if (tables.has(m[1]!)) tblSet.add(m[1]!);
    }
    if (u.kind === "corpus_section" && physicalPages) {
      for (const tid of u.tableIds) {
        const t = tables.get(tid);
        if (t && t.physicalPage >= physicalPages.start && t.physicalPage <= physicalPages.end) {
          tblSet.add(tid);
        }
      }
    }

    const containsTable = bodyText
      .split("\n")
      .some((_, i, arr) => isGfmTableStart(arr, i));
    const containsProcedure = /(?:^|\n)\s*1[.)]\s+/m.test(bodyText) && /(?:^|\n)\s*2[.)]\s+/m.test(bodyText);
    const refinedApp = refineChunkApplicability(u.applicability, bodyText, headingPath);
    const { extractionStatus, verificationStatus } = resolveChunkStatuses(u, matchedPages);

    const chunkAnchor = `chunk-${String(chunkIndex).padStart(3, "0")}`;
    const bodyMarkdown = [
      `<!-- ${chunkAnchor} | ${chunkId} | tokens~=${estimateTokens(bodyText)} -->`,
      `# ${u.title} — Parte ${chunkIndex}/${chunkCount}`,
      "",
      `> **Unidad padre**: \`${u.id}\` | **Ruta**: ${headingPath.join(" / ")} | **Extracción**: \`${extractionStatus}\` | **Verificación**: \`${verificationStatus}\` | **Publicación**: \`${u.publicationStatus}\``,
      "",
      bodyText,
      "",
    ].join("\n");

    const plainExcerpt = bodyText
      .replace(/^#+\s+/gm, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 280);

    result.push(
      SemanticChunkSchema.parse({
        schemaVersion: u.schemaVersion,
        chunkId,
        parentUnitId: u.id,
        corpusLayer: unit.corpusLayer,
        sourceId: u.sourceId,
        title: u.title,
        sectionTitle,
        headingPath,
        chunkIndex,
        chunkCount,
        tokenEstimate: estimateTokens(bodyText),
        charCount: bodyText.length,
        physicalPages,
        printedPages: [...printedSet],
        containsTable,
        containsProcedure,
        figureIds: [...figSet],
        tableIds: [...tblSet],
        applicability: refinedApp,
        extractionStatus,
        verificationStatus,
        publicationStatus: u.publicationStatus,
        keywords: extractKeywords(u.title, headingPath, bodyText),
        excerpt: plainExcerpt || u.title,
        markdownUrl: `/md/chunks/${unit.route}.c${String(chunkIndex).padStart(3, "0")}.md`,
        htmlUrl: `${unit.webUrl}#${chunkAnchor}`,
        bodyMarkdown,
      }),
    );
  }

  return result;
}

export async function buildSemanticChunks(options: { repoRoot?: string } = {}): Promise<{
  units: LoadedUnit[];
  chunks: SemanticChunk[];
  sectionDistribution: DistributionSummary;
  chunkDistribution: DistributionSummary;
}> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const corpusFiles = await walkFilesLocal(path.join(repoRoot, "corpus"));

  const pagesBySourceAndNum = new Map<string, PageRecord>();
  for (const f of corpusFiles.filter((p) => /\/pages\/p\d{4,}\.json$/.test(p))) {
    const rec = PageRecordSchema.parse(JSON.parse(await fsp.readFile(f, "utf8")));
    pagesBySourceAndNum.set(`${rec.sourceId}:${rec.physicalPage}`, rec);
  }

  const figures = new Map<string, FigureRecord>();
  for (const f of corpusFiles.filter((p) => /\/figures\/[^/]+\.json$/.test(p))) {
    const fig = FigureRecordSchema.parse(JSON.parse(await fsp.readFile(f, "utf8")));
    figures.set(fig.figureId, fig);
  }

  const tables = new Map<string, TableRecord>();
  for (const f of corpusFiles.filter((p) => /\/tables\/[^/]+\.json$/.test(p))) {
    const tbl = TableRecordSchema.parse(JSON.parse(await fsp.readFile(f, "utf8")));
    tables.set(tbl.tableId, tbl);
  }

  const unitFiles = [
    ...corpusFiles.filter((p) => /\/sections\/[^/]+\.md$/.test(p)),
    ...(await walkFilesLocal(path.join(repoRoot, "knowledge"))).filter((p) => p.endsWith(".md")),
    ...(await walkFilesLocal(path.join(repoRoot, "projects"))).filter((p) => p.endsWith(".md")),
  ];

  const units: LoadedUnit[] = [];
  const allChunks: SemanticChunk[] = [];
  const seenChunkIds = new Set<string>();

  for (const file of unitFiles) {
    const raw = await fsp.readFile(file, "utf8");
    const { frontmatter: u, body } = parseMarkdownUnit(raw);
    const rel = path.relative(repoRoot, file).replace(/\\/g, "/");
    const parts = rel.split("/");

    let route: string;
    let corpusLayer: LoadedUnit["corpusLayer"];
    let scope: string;
    if (u.kind === "corpus_section" && u.sourceId) {
      corpusLayer = "corpus";
      scope = u.sourceId;
      const chapter = slugify(u.hierarchy[0] ?? "sections");
      route = `manuals/${u.sourceId}/${chapter}/${path.basename(file, ".md")}`;
    } else if (u.kind === "knowledge_topic" && parts[0] === "knowledge") {
      corpusLayer = "knowledge";
      scope = u.domain ?? "general";
      route = `knowledge/${parts.slice(1).join("/").replace(/\.md$/, "")}`;
    } else if (u.kind === "project_doc" && parts[0] === "projects") {
      corpusLayer = "project";
      scope = "obd1-diagnostics";
      route = `projects/${parts.slice(1).join("/").replace(/\.md$/, "")}`;
    } else {
      continue;
    }

    const webRoute = route.replace(/(?:^|\/)index$/, "");
    const webUrl = webRoute ? `/${webRoute}/` : "/";
    const unitSlug = slugify(path.basename(file, ".md"));

    const loaded: LoadedUnit = {
      file,
      corpusLayer,
      route,
      webUrl,
      scope,
      unitSlug,
      frontmatter: u,
      body,
    };
    units.push(loaded);

    for (const chk of chunkUnit(loaded, pagesBySourceAndNum, figures, tables)) {
      let finalChunk = chk;
      if (seenChunkIds.has(chk.chunkId)) {
        finalChunk = {
          ...chk,
          chunkId: makeChunkId(scope, `${unitSlug}-${units.length}`, chk.chunkIndex),
        };
      }
      seenChunkIds.add(finalChunk.chunkId);
      allChunks.push(finalChunk);
    }
  }

  const sectionDistribution: DistributionSummary = {
    count: units.length,
    charCount: summarizeNumbers(units.map((u) => u.body.trim().length)),
    tokenEstimate: summarizeNumbers(units.map((u) => estimateTokens(u.body))),
    pageSpan: summarizeNumbers(
      units.map((u) =>
        u.frontmatter.physicalPages
          ? u.frontmatter.physicalPages.end - u.frontmatter.physicalPages.start + 1
          : 1,
      ),
    ),
    figureCount: summarizeNumbers(units.map((u) => u.frontmatter.figureIds.length)),
    tableCount: summarizeNumbers(units.map((u) => u.frontmatter.tableIds.length)),
  };

  const chunkDistribution: DistributionSummary = {
    count: allChunks.length,
    charCount: summarizeNumbers(allChunks.map((c) => c.charCount)),
    tokenEstimate: summarizeNumbers(allChunks.map((c) => c.tokenEstimate)),
    pageSpan: summarizeNumbers(
      allChunks.map((c) =>
        c.physicalPages ? c.physicalPages.end - c.physicalPages.start + 1 : 1,
      ),
    ),
    figureCount: summarizeNumbers(allChunks.map((c) => c.figureIds.length)),
    tableCount: summarizeNumbers(allChunks.map((c) => c.tableIds.length)),
  };

  return { units, chunks: allChunks, sectionDistribution, chunkDistribution };
}

export function formatChunkMarkdownForExport(
  chunk: SemanticChunk,
  parentUnit: SectionUnitFrontmatter,
): string {
  const { bodyMarkdown, ...chunkMeta } = chunk;
  const derivedFrontmatter: SectionUnitFrontmatter = {
    ...parentUnit,
    id: chunk.chunkId,
    title: `${chunk.title} [Chunk ${chunk.chunkIndex}/${chunk.chunkCount}]`,
    applicability: chunk.applicability,
    physicalPages: chunk.physicalPages ?? parentUnit.physicalPages,
    extractionStatus: chunk.extractionStatus ?? parentUnit.extractionStatus,
    verificationStatus: chunk.verificationStatus ?? parentUnit.verificationStatus,
    figureIds: chunk.figureIds,
    tableIds: chunk.tableIds,
    chunkIndex: chunk.chunkIndex,
    chunkTokenEstimate: chunk.tokenEstimate,
    ...(parentUnit.kind === "corpus_section" ? { parentSectionId: parentUnit.id } : {}),
    tags: [...new Set([...parentUnit.tags, "semantic_chunk", `chunk_layer:${chunk.corpusLayer}`])],
  };
  return serializeMarkdownUnit(
    derivedFrontmatter,
    `<!-- chunkMeta: ${JSON.stringify({ chunkIndex: chunkMeta.chunkIndex, chunkCount: chunkMeta.chunkCount, tokenEstimate: chunkMeta.tokenEstimate, parentUnitId: chunkMeta.parentUnitId })} -->\n\n${bodyMarkdown}`,
  );
}

export async function runChunking(options: { repoRoot?: string } = {}): Promise<ChunkRunResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const built = await buildSemanticChunks({ repoRoot });

  const reportJsonPath = path.join(repoRoot, "reports", "chunk-distribution.json");
  const reportMarkdownPath = path.join(repoRoot, "reports", "chunk-distribution.md");

  const payload = {
    generatedAt: new Date().toISOString(),
    targetTokenRange: { min: CHUNK_TARGET_MIN_TOKENS, max: CHUNK_TARGET_MAX_TOKENS },
    inTargetRangeCount: built.chunks.filter(
      (c) => c.tokenEstimate >= CHUNK_TARGET_MIN_TOKENS && c.tokenEstimate <= CHUNK_TARGET_MAX_TOKENS,
    ).length,
    underMinCount: built.chunks.filter((c) => c.tokenEstimate < CHUNK_TARGET_MIN_TOKENS).length,
    overMaxCount: built.chunks.filter((c) => c.tokenEstimate > CHUNK_TARGET_MAX_TOKENS).length,
    byLayer: {
      corpus: built.chunks.filter((c) => c.corpusLayer === "corpus").length,
      knowledge: built.chunks.filter((c) => c.corpusLayer === "knowledge").length,
      project: built.chunks.filter((c) => c.corpusLayer === "project").length,
    },
    sectionDistribution: built.sectionDistribution,
    chunkDistribution: built.chunkDistribution,
  };
  await writeJsonAtomic(reportJsonPath, payload);

  const s = built.sectionDistribution;
  const c = built.chunkDistribution;
  const md = [
    "# Distribución Comparativa: Secciones Completas vs Semantic Chunks",
    "",
    `- Generado: \`${payload.generatedAt}\``,
    `- Unidades fuente analizadas: **${s.count}** -> Semantic Chunks generados: **${c.count}**`,
    `- Capas: \`corpus=${payload.byLayer.corpus}\`, \`knowledge=${payload.byLayer.knowledge}\`, \`project=${payload.byLayer.project}\``,
    `- Rango objetivo (\`${CHUNK_TARGET_MIN_TOKENS}–${CHUNK_TARGET_MAX_TOKENS}\` tokens estimados): **${payload.inTargetRangeCount}/${c.count}** chunks (${payload.underMinCount} < ${CHUNK_TARGET_MIN_TOKENS} tok en unidades cortas indivisibles; ${payload.overMaxCount} > ${CHUNK_TARGET_MAX_TOKENS} tok en bloques/tablas atómicos indivisibles).`,
    "",
    "| Métrica | Secciones completas (`min / median / p95 / max`) | Semantic Chunks (`min / median / p95 / max`) |",
    "| :--- | :--- | :--- |",
    `| Caracteres | ${s.charCount.min} / ${s.charCount.median} / ${s.charCount.p95} / ${s.charCount.max} | ${c.charCount.min} / ${c.charCount.median} / ${c.charCount.p95} / ${c.charCount.max} |`,
    `| Tokens estimados | ${s.tokenEstimate.min} / ${s.tokenEstimate.median} / ${s.tokenEstimate.p95} / ${s.tokenEstimate.max} | ${c.tokenEstimate.min} / ${c.tokenEstimate.median} / ${c.tokenEstimate.p95} / ${c.tokenEstimate.max} |`,
    `| Span de páginas | ${s.pageSpan.min} / ${s.pageSpan.median} / ${s.pageSpan.p95} / ${s.pageSpan.max} | ${c.pageSpan.min} / ${c.pageSpan.median} / ${c.pageSpan.p95} / ${c.pageSpan.max} |`,
    `| Figuras por unidad | ${s.figureCount.min} / ${s.figureCount.median} / ${s.figureCount.p95} / ${s.figureCount.max} | ${c.figureCount.min} / ${c.figureCount.median} / ${c.figureCount.p95} / ${c.figureCount.max} |`,
    `| Tablas por unidad | ${s.tableCount.min} / ${s.tableCount.median} / ${s.tableCount.p95} / ${s.tableCount.max} | ${c.tableCount.min} / ${c.tableCount.median} / ${c.tableCount.p95} / ${c.tableCount.max} |`,
    "",
  ].join("\n");
  await writeFileAtomic(reportMarkdownPath, md);

  return {
    totalUnits: built.units.length,
    totalChunks: built.chunks.length,
    chunks: built.chunks,
    sectionDistribution: built.sectionDistribution,
    chunkDistribution: built.chunkDistribution,
    reportJsonPath,
    reportMarkdownPath,
  };
}
