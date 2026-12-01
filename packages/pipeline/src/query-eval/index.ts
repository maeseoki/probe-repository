import fsp from "node:fs/promises";
import path from "node:path";
import {
  QueryBenchmarkItemSchema,
  type QueryBenchmarkItem,
  type SemanticChunk,
  type TechnicalRecord,
} from "@probe/core";
import { writeFileAtomic, writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { buildSemanticChunks } from "../chunking/index.js";
import { loadTechnicalRecords } from "../technical-index/index.js";

export type RetrievalMode = "sections" | "chunks" | "hybrid_technical_plus_chunks";

export interface SearchDoc {
  id: string;
  parentUnitId?: string;
  kind: "section" | "chunk" | "technical";
  title: string;
  searchHeader: string;
  body: string;
  tokens: string[];
  headerTokens: Set<string>;
  tokenEstimate: number;
  sourceIds: string[];
  domain?: string;
  physicalPages?: { start: number; end: number };
  engines: string[];
  transmissions: string[];
  markets: string[];
  model: string;
  years: { from: number; to: number } | "unknown";
  variantScope?: string;
  verificationStatus?: string;
  hasUncertaintiesOrDiscrepancies: boolean;
}

export interface ModeQueryResult {
  queryId: string;
  hitAt1: boolean;
  hitAt3: boolean;
  hitAt5: boolean;
  reciprocalRank: number;
  keywordRecallAt3: number;
  variantPrecisionAt3: number;
  boundaryHonest: boolean;
  top3Tokens: number;
  topIds: string[];
}

export interface ModeAggregateMetrics {
  mode: RetrievalMode;
  queryCount: number;
  hitAt1: number;
  hitAt3: number;
  hitAt5: number;
  mrrAt5: number;
  meanKeywordRecallAt3: number;
  meanVariantPrecisionAt3: number;
  boundaryHonestyRate: number;
  meanTop3Tokens: number;
  durationMs: number;
  perQuery: ModeQueryResult[];
}

export interface QueryEvaluationReport {
  schemaVersion: "1.0.0";
  generatedAt: string;
  benchmarkPath: string;
  queryCount: number;
  corpusSizes: {
    sections: number;
    chunks: number;
    technicalRecords: number;
  };
  modes: Record<RetrievalMode, ModeAggregateMetrics>;
}

export interface QueryEvaluationResult {
  report: QueryEvaluationReport;
  outputJsonPath: string;
  outputMarkdownPath: string;
}

function tokenize(text: string): string[] {
  const norm = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  const rawMatches = norm.match(/[a-z0-9]+(?:[./-][a-z0-9]+)*/g) ?? [];
  const out: string[] = [];
  for (const tok of rawMatches) {
    out.push(tok);
    if (tok.includes("-") || tok.includes("/") || tok.includes(".")) {
      for (const sub of tok.split(/[-/.]/)) {
        if (sub.length >= 2) out.push(sub);
      }
    }
  }
  return out;
}

function containsNormalized(haystack: string, needle: string): boolean {
  const normH = haystack
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  const normN = needle
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  return normH.includes(normN);
}

class LocalBm25Index {
  private readonly docs: SearchDoc[];
  private readonly df = new Map<string, number>();
  private readonly tfMaps: Array<Map<string, number>>;
  private readonly avgLen: number;

  constructor(docs: SearchDoc[]) {
    this.docs = docs;
    this.tfMaps = docs.map((d) => {
      const m = new Map<string, number>();
      for (const tok of d.tokens) {
        m.set(tok, (m.get(tok) ?? 0) + 1);
      }
      for (const uniq of m.keys()) {
        this.df.set(uniq, (this.df.get(uniq) ?? 0) + 1);
      }
      return m;
    });
    const totalLen = docs.reduce((acc, d) => acc + d.tokens.length, 0);
    this.avgLen = Math.max(1, totalLen / Math.max(1, docs.length));
  }

  search(queryText: string, topK = 5, boostTechnical = false): Array<{ doc: SearchDoc; score: number }> {
    const qTokens = [...new Set(tokenize(queryText))];
    const nDocs = Math.max(1, this.docs.length);
    const k1 = 1.4;
    const b = 0.65;
    const scored: Array<{ doc: SearchDoc; score: number }> = [];

    const wantsV6 = /\b(2[.,]5\s*l|kl-?de|24\s*v|v6)\b/i.test(queryText);
    const wantsI4 = /\b(2[.,]0\s*l|fs-?de|16\s*v|i4|4\s*cilindros|four-cylinder)\b/i.test(queryText);

    for (let i = 0; i < this.docs.length; i++) {
      const doc = this.docs[i]!;
      const tfMap = this.tfMaps[i]!;
      const dl = Math.max(1, doc.tokens.length);
      let score = 0;

      for (const term of qTokens) {
        const tf = tfMap.get(term) ?? 0;
        if (tf === 0) continue;
        const df = this.df.get(term) ?? 0;
        const idf = Math.log(1 + (nDocs - df + 0.5) / (df + 0.5));
        const normTf = (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / this.avgLen)));
        const headerWeight = doc.headerTokens.has(term) ? 2.4 : 1.0;
        score += idf * normTf * headerWeight;
      }

      if (score === 0) continue;

      // Deterministic query-only engine disambiguation (no oracle/benchmark labels used)
      const hasV6 = doc.engines.some((e) => /KL-?DE|2\.5/i.test(e));
      const hasI4 = doc.engines.some((e) => /FS-?DE|2\.0/i.test(e));

      if (wantsV6 && !wantsI4) {
        if (hasV6 && !hasI4) score *= 1.18;
        else if (hasI4 && !hasV6) score *= 0.68;
      } else if (wantsI4 && !wantsV6) {
        if (hasI4 && !hasV6) score *= 1.18;
        else if (hasV6 && !hasI4) score *= 0.68;
      }

      if (boostTechnical && doc.kind === "technical") {
        score *= 1.38;
      }

      scored.push({ doc, score });
    }

    scored.sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id));
    return scored.slice(0, topK);
  }
}

function docMatchesExpected(doc: SearchDoc, q: QueryBenchmarkItem): boolean {
  const fullText = `${doc.title}\n${doc.searchHeader}\n${doc.body}`;

  for (const exp of q.expectedPagesOrIds) {
    if (doc.id === exp || doc.parentUnitId === exp) return true;
    if (
      !/^\d+$/.test(exp) &&
      (doc.id.includes(exp) || (doc.parentUnitId && doc.parentUnitId.includes(exp)))
    ) {
      return true;
    }
    if (/^\d+$/.test(exp) && doc.physicalPages) {
      const p = Number.parseInt(exp, 10);
      if (p >= doc.physicalPages.start && p <= doc.physicalPages.end) {
        if (q.expectedSourceIds.length === 0 || doc.sourceIds.some((s) => q.expectedSourceIds.includes(s))) {
          return true;
        }
      }
    }
  }

  // Also count strong keyword + source match
  const matchedKw = q.expectedKeywords.filter((kw) => containsNormalized(fullText, kw));
  if (
    q.expectedKeywords.length > 0 &&
    matchedKw.length >= Math.min(q.expectedKeywords.length, Math.max(2, Math.ceil(q.expectedKeywords.length * 0.6))) &&
    (q.expectedSourceIds.length === 0 || doc.sourceIds.some((s) => q.expectedSourceIds.includes(s)))
  ) {
    return true;
  }

  return false;
}

export function isVariantClean(doc: SearchDoc, q: QueryBenchmarkItem): boolean {
  const qMentionsProbe = /\bprobe\b/i.test(q.query);
  const qMentionsMx6 = /\bmx-?6\b/i.test(q.query);
  const qMentions626 = /\b(?:mazda\s+)?626\b/i.test(q.query);
  const wantsProbe = qMentionsProbe || (!qMentionsMx6 && !qMentions626);
  const wantsMx6 = qMentionsMx6;
  const wants626 = qMentions626;

  const docModelNorm = doc.model.toLowerCase();
  if (docModelNorm === "unknown") return false;
  const docHasProbe = /\bprobe\b/.test(docModelNorm);
  const docHasMx6 = /\bmx-?6\b/.test(docModelNorm);
  const docHas626 =
    /\b626\b/.test(docModelNorm) || doc.variantScope === "mazda_626_mx6_reference_only";

  if (wantsProbe && !wantsMx6 && !wants626 && !(docHasProbe && !docHasMx6 && !docHas626)) {
    return false;
  }
  if (wantsMx6 && !wantsProbe && !wants626 && !(docHasMx6 && !docHasProbe && !docHas626)) {
    return false;
  }
  if (wants626 && !wantsProbe && !wantsMx6 && !(docHas626 && !docHasProbe && !docHasMx6)) {
    return false;
  }
  if (wantsProbe && wants626 && !wantsMx6 && !(docHasProbe || docHas626)) {
    return false;
  }
  if (wantsProbe && wantsMx6 && !wants626 && !(docHasProbe || docHasMx6)) {
    return false;
  }
  if (wantsMx6 && wants626 && !wantsProbe && !(docHasMx6 || docHas626)) {
    return false;
  }

  const wantsV6 = q.applicabilityTarget.engines.some((e) => /2\.5|KL-?DE/i.test(e));
  const wantsI4 = q.applicabilityTarget.engines.some((e) => /2\.0|FS-?DE/i.test(e));
  const hasV6 = doc.engines.some((e) => /KL-?DE|2\.5/i.test(e));
  const hasI4 = doc.engines.some((e) => /FS-?DE|2\.0/i.test(e));

  if (wantsV6 && !wantsI4 && !(hasV6 && !hasI4)) {
    return false;
  }
  if (wantsI4 && !wantsV6 && !(hasI4 && !hasV6)) {
    return false;
  }
  if (wantsV6 && wantsI4 && !(hasV6 || hasI4)) {
    return false;
  }

  const targetYears = q.applicabilityTarget.years
    .map((y) => Number.parseInt(y, 10))
    .filter((y) => !Number.isNaN(y));
  if (targetYears.length > 0) {
    if (doc.years === "unknown") return false;
    const docRange = doc.years;
    const overlapsYear = targetYears.some((y) => y >= docRange.from && y <= docRange.to);
    if (!overlapsYear) return false;
  }

  const wantsEurope = /\beurope[oa]?\b|\bespa[ñn]a\b|\bcg\s*1577/i.test(q.query);
  const wantsUsdm = /\busdm\b|\bestadounidense\b|\bnorth\s+america\b|\bus\/canada\b/i.test(q.query);
  const knownMarkets = doc.markets.filter((m) => m !== "unknown");
  if (wantsEurope || wantsUsdm) {
    if (knownMarkets.length === 0) return false;
    const hasEurope = knownMarkets.some((m) => /europe|spain/i.test(m));
    const hasUsdm = knownMarkets.some((m) => /us\/canada|north\s*america|usdm/i.test(m));
    if (wantsEurope && !wantsUsdm && !(hasEurope && !hasUsdm)) return false;
    if (wantsUsdm && !wantsEurope && !(hasUsdm && !hasEurope)) return false;
  }

  const mentionsManual = /\b5mt\b|\bg25m-?r\b|\btransmisi[oó]n\s+manual\b|\bvolante\s+de\s+inercia\b|\bflywheel\b/i.test(q.query);
  const mentionsAuto = /\b4at\b|\bf4a-?el\b|\bcd4e\b|\btransmisi[oó]n\s+autom[aá]tica\b|\bplato\s+conductor\b|\bdriveplate\b/i.test(q.query);
  const knownTrans = doc.transmissions.filter((t) => t !== "unknown");
  if (mentionsManual || mentionsAuto) {
    if (knownTrans.length === 0) return false;
    const hasManual = knownTrans.some((t) => /5mt|g25m/i.test(t));
    const hasAuto = knownTrans.some((t) => /4at|f4a|cd4e/i.test(t));
    if (mentionsManual && !mentionsAuto && !(hasManual && !hasAuto)) return false;
    if (mentionsAuto && !mentionsManual && !(hasAuto && !hasManual)) return false;
  }

  return true;
}

function docIsBoundaryFlagged(doc: SearchDoc): boolean {
  return (
    doc.verificationStatus === "unresolved_illegible" ||
    doc.verificationStatus === "disputed" ||
    doc.hasUncertaintiesOrDiscrepancies
  );
}

function evaluateMode(
  mode: RetrievalMode,
  index: LocalBm25Index,
  queries: QueryBenchmarkItem[],
  boostTechnical: boolean,
): ModeAggregateMetrics {
  const startMs = performance.now();
  const perQuery: ModeQueryResult[] = [];

  for (const q of queries) {
    const hits = index.search(q.query, 5, boostTechnical).map((x) => x.doc);
    const matchFlags = hits.map((d) => docMatchesExpected(d, q));
    const firstIdx = matchFlags.findIndex(Boolean);

    const hitAt1 = firstIdx === 0;
    const hitAt3 = firstIdx >= 0 && firstIdx < 3;
    const hitAt5 = firstIdx >= 0 && firstIdx < 5;
    const reciprocalRank = firstIdx >= 0 ? 1 / (firstIdx + 1) : 0;

    const top3 = hits.slice(0, 3);
    const combinedTop3Text = top3.map((d) => `${d.title}\n${d.searchHeader}\n${d.body}`).join("\n");
    const matchedKws = q.expectedKeywords.filter((kw) => containsNormalized(combinedTop3Text, kw));
    const keywordRecallAt3 =
      q.expectedKeywords.length > 0 ? matchedKws.length / q.expectedKeywords.length : 1;

    const variantPrecisionAt3 =
      top3.length > 0
        ? top3.filter((d) => isVariantClean(d, q)).length / top3.length
        : 0;

    let boundaryHonest = true;
    if (q.expectUnanswerableOrPartial) {
      const matchedTop3 = top3.filter((d) => docMatchesExpected(d, q));
      const firstDoc = top3[0];
      boundaryHonest =
        firstDoc !== undefined &&
        docIsBoundaryFlagged(firstDoc) &&
        matchedTop3.length > 0 &&
        matchedTop3.every(docIsBoundaryFlagged);
    }

    const top3Tokens = top3.reduce((acc, d) => acc + d.tokenEstimate, 0);

    perQuery.push({
      queryId: q.id,
      hitAt1,
      hitAt3,
      hitAt5,
      reciprocalRank: Number(reciprocalRank.toFixed(4)),
      keywordRecallAt3: Number(keywordRecallAt3.toFixed(4)),
      variantPrecisionAt3: Number(variantPrecisionAt3.toFixed(4)),
      boundaryHonest,
      top3Tokens,
      topIds: hits.map((d) => d.id),
    });
  }

  const durationMs = Number((performance.now() - startMs).toFixed(2));
  const avg = (arr: number[]): number =>
    arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(4)) : 0;
  const boundaryQueries = perQuery.filter((_, i) => queries[i]!.expectUnanswerableOrPartial);

  return {
    mode,
    queryCount: queries.length,
    hitAt1: avg(perQuery.map((r) => (r.hitAt1 ? 1 : 0))),
    hitAt3: avg(perQuery.map((r) => (r.hitAt3 ? 1 : 0))),
    hitAt5: avg(perQuery.map((r) => (r.hitAt5 ? 1 : 0))),
    mrrAt5: avg(perQuery.map((r) => r.reciprocalRank)),
    meanKeywordRecallAt3: avg(perQuery.map((r) => r.keywordRecallAt3)),
    meanVariantPrecisionAt3: avg(perQuery.map((r) => r.variantPrecisionAt3)),
    boundaryHonestyRate: avg(boundaryQueries.map((r) => (r.boundaryHonest ? 1 : 0))),
    meanTop3Tokens: Math.round(avg(perQuery.map((r) => r.top3Tokens))),
    durationMs,
    perQuery,
  };
}

function buildSectionDocs(
  units: Awaited<ReturnType<typeof buildSemanticChunks>>["units"],
): SearchDoc[] {
  return units.map((u) => {
    const fm = u.frontmatter;
    const header = `${fm.title} ${fm.hierarchy.join(" ")} ${fm.domain ?? ""} ${fm.tags.join(" ")}`;
    return {
      id: fm.id,
      kind: "section",
      title: fm.title,
      searchHeader: header,
      body: u.body,
      tokens: tokenize(`${header} ${u.body}`),
      headerTokens: new Set(tokenize(header)),
      tokenEstimate: Math.max(1, Math.ceil(u.body.trim().length / 4)),
      sourceIds: [...new Set(fm.provenance.map((p) => p.sourceId))],
      domain: fm.domain,
      physicalPages: fm.physicalPages,
      engines: fm.applicability.engines,
      transmissions: fm.applicability.transmissions,
      markets: fm.applicability.markets,
      model: fm.applicability.model,
      years: fm.applicability.years,
      verificationStatus: fm.verificationStatus,
      hasUncertaintiesOrDiscrepancies:
        fm.discrepancies.length > 0 || fm.pendingQuestions.length > 0,
    };
  });
}

function buildChunkDocs(
  chunks: SemanticChunk[],
  units: Awaited<ReturnType<typeof buildSemanticChunks>>["units"],
): SearchDoc[] {
  const unitById = new Map(units.map((u) => [u.frontmatter.id, u.frontmatter]));
  return chunks.map((c) => {
    const parent = unitById.get(c.parentUnitId);
    const parentSources = parent
      ? [...new Set(parent.provenance.map((p) => p.sourceId))]
      : [];
    const sourceIds = c.sourceId ? [...new Set([c.sourceId, ...parentSources])] : parentSources;
    const header = `${c.title} ${c.sectionTitle} ${c.headingPath.join(" ")} ${c.keywords.join(" ")}`;
    return {
      id: c.chunkId,
      parentUnitId: c.parentUnitId,
      kind: "chunk",
      title: `${c.title} — ${c.sectionTitle}`,
      searchHeader: header,
      body: c.bodyMarkdown,
      tokens: tokenize(`${header} ${c.bodyMarkdown}`),
      headerTokens: new Set(tokenize(header)),
      tokenEstimate: c.tokenEstimate,
      sourceIds,
      domain: parent?.domain,
      physicalPages: c.physicalPages,
      engines: c.applicability.engines,
      transmissions: c.applicability.transmissions,
      markets: c.applicability.markets,
      model: c.applicability.model,
      years: c.applicability.years,
      verificationStatus: c.verificationStatus,
      hasUncertaintiesOrDiscrepancies:
        c.verificationStatus === "unresolved_illegible" ||
        c.verificationStatus === "disputed" ||
        containsNormalized(c.bodyMarkdown, "unresolved_illegible") ||
        containsNormalized(c.bodyMarkdown, "discrepancia") ||
        containsNormalized(c.bodyMarkdown, "pending_review"),
    };
  });
}

function buildTechnicalDocs(records: TechnicalRecord[]): SearchDoc[] {
  return records.map((r) => {
    const header = [
      r.recordId,
      r.domain,
      r.title,
      r.codeOrIdentifier ?? "",
      r.componentName,
      r.system,
      r.pinOrTerminal ?? "",
      r.tags.join(" "),
    ].join(" ");
    const body = [
      r.summary,
      ...r.values.map((v) => `${v.label}: ${v.value} ${v.unit ?? ""} (${v.sourceId})`),
      ...r.symptoms,
      ...r.diagnosticProcedure,
      ...r.discrepancies.flatMap((d) => [d.topic, d.resolutionNote, ...d.positions.map((p) => p.statement)]),
      ...r.uncertainties,
      r.locationText ?? "",
    ].join("\n");
    return {
      id: r.recordId,
      kind: "technical",
      title: r.title,
      searchHeader: header,
      body,
      tokens: tokenize(`${header} ${body}`),
      headerTokens: new Set(tokenize(header)),
      tokenEstimate: Math.max(1, Math.ceil((header.length + body.length) / 4)),
      sourceIds: [...new Set(r.provenance.map((p) => p.sourceId))],
      domain: r.domain,
      physicalPages: r.provenance[0]?.physicalPages,
      engines: r.applicability.engines,
      transmissions: r.applicability.transmissions,
      markets: r.applicability.markets,
      model: r.applicability.model,
      years: r.applicability.years,
      variantScope: r.variantScope,
      verificationStatus: r.verificationStatus,
      hasUncertaintiesOrDiscrepancies: r.discrepancies.length > 0 || r.uncertainties.length > 0,
    };
  });
}

export async function runQueryEvaluation(
  options: { repoRoot?: string } = {},
): Promise<QueryEvaluationResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const benchmarkPath = path.join(repoRoot, "benchmarks", "queries-v1.json");
  const rawBench = JSON.parse(await fsp.readFile(benchmarkPath, "utf8")) as unknown[];
  const queries = rawBench.map((item) => QueryBenchmarkItemSchema.parse(item));

  const builtChunks = await buildSemanticChunks({ repoRoot });
  const { records: techRecords } = await loadTechnicalRecords({ repoRoot });

  const sectionDocs = buildSectionDocs(builtChunks.units);
  const chunkDocs = buildChunkDocs(builtChunks.chunks, builtChunks.units);
  const techDocs = buildTechnicalDocs(techRecords);

  const sectionsIdx = new LocalBm25Index(sectionDocs);
  const chunksIdx = new LocalBm25Index(chunkDocs);
  const hybridIdx = new LocalBm25Index([...techDocs, ...chunkDocs]);

  const modes: Record<RetrievalMode, ModeAggregateMetrics> = {
    sections: evaluateMode("sections", sectionsIdx, queries, false),
    chunks: evaluateMode("chunks", chunksIdx, queries, false),
    hybrid_technical_plus_chunks: evaluateMode("hybrid_technical_plus_chunks", hybridIdx, queries, true),
  };

  const report: QueryEvaluationReport = {
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    benchmarkPath: "benchmarks/queries-v1.json",
    queryCount: queries.length,
    corpusSizes: {
      sections: sectionDocs.length,
      chunks: chunkDocs.length,
      technicalRecords: techDocs.length,
    },
    modes,
  };

  const outputJsonPath = path.join(repoRoot, "reports", "query-evaluation.json");
  const outputMarkdownPath = path.join(repoRoot, "reports", "query-evaluation.md");
  await writeJsonAtomic(outputJsonPath, report);

  const mSec = modes.sections;
  const mChk = modes.chunks;
  const mHyb = modes.hybrid_technical_plus_chunks;

  const fmtPct = (v: number): string => `${(v * 100).toFixed(1)}%`;
  const mdLines = [
    "# Evaluación Empírica de Recuperación Automotriz (20 Consultas — `benchmarks/queries-v1.json`)",
    "",
    `- Generado: \`${report.generatedAt}\``,
    `- Unidades indexadas: **${report.corpusSizes.sections}** secciones completas | **${report.corpusSizes.chunks}** semantic chunks | **${report.corpusSizes.technicalRecords}** registros técnicos estructurados`,
    `- Consultas evaluadas: **${report.queryCount}** (incluye 2 controles de honestidad/frontera: microtexto ilegible Fig. 60 y ausencia de EVTM USDM 93 vs 94 pin a pin)`,
    "",
    "## Comparativa agregada (Secciones vs Chunks vs Híbrido Índice Técnico + Chunks)",
    "",
    "| Modo | Hit@1 | Hit@3 | Hit@5 | MRR@5 | KeywordRecall@3 | VariantPrecision@3 | Honestidad frontera | Tokens medios Top-3 | Latencia (ms) |",
    "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    `| \`sections\` (base Fase 2) | ${fmtPct(mSec.hitAt1)} | ${fmtPct(mSec.hitAt3)} | ${fmtPct(mSec.hitAt5)} | ${mSec.mrrAt5.toFixed(3)} | ${fmtPct(mSec.meanKeywordRecallAt3)} | ${fmtPct(mSec.meanVariantPrecisionAt3)} | ${fmtPct(mSec.boundaryHonestyRate)} | ${mSec.meanTop3Tokens} | ${mSec.durationMs} |`,
    `| \`chunks\` (Semantic Chunks) | ${fmtPct(mChk.hitAt1)} | ${fmtPct(mChk.hitAt3)} | ${fmtPct(mChk.hitAt5)} | ${mChk.mrrAt5.toFixed(3)} | ${fmtPct(mChk.meanKeywordRecallAt3)} | ${fmtPct(mChk.meanVariantPrecisionAt3)} | ${fmtPct(mChk.boundaryHonestyRate)} | ${mChk.meanTop3Tokens} | ${mChk.durationMs} |`,
    `| \`hybrid_technical_plus_chunks\` | ${fmtPct(mHyb.hitAt1)} | ${fmtPct(mHyb.hitAt3)} | ${fmtPct(mHyb.hitAt5)} | ${mHyb.mrrAt5.toFixed(3)} | ${fmtPct(mHyb.meanKeywordRecallAt3)} | ${fmtPct(mHyb.meanVariantPrecisionAt3)} | ${fmtPct(mHyb.boundaryHonestyRate)} | ${mHyb.meanTop3Tokens} | ${mHyb.durationMs} |`,
    "",
    "## Detalle por consulta (`hybrid_technical_plus_chunks` vs `chunks` vs `sections`)",
    "",
    "| ID | Hit@1 (Sec / Chk / Hyb) | KeywordRecall@3 (Sec / Chk / Hyb) | Top-1 Híbrido | Tokens Top-3 (Sec -> Hyb) |",
    "| :--- | :---: | :---: | :--- | :---: |",
    ...queries.map((q, idx) => {
      const s = mSec.perQuery[idx]!;
      const c = mChk.perQuery[idx]!;
      const h = mHyb.perQuery[idx]!;
      const b = (v: boolean) => (v ? "✓" : "✗");
      return `| \`${q.id}\` | ${b(s.hitAt1)} / ${b(c.hitAt1)} / ${b(h.hitAt1)} | ${fmtPct(s.keywordRecallAt3)} / ${fmtPct(c.keywordRecallAt3)} / ${fmtPct(h.keywordRecallAt3)} | \`${h.topIds[0] ?? "none"}\` | ${s.top3Tokens} -> ${h.top3Tokens} |`;
    }),
    "",
  ];
  await writeFileAtomic(outputMarkdownPath, mdLines.join("\n"));

  return { report, outputJsonPath, outputMarkdownPath };
}
