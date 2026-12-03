import fsp from "node:fs/promises";
import path from "node:path";
import {
  QueryBenchmarkItemSchema,
  type QueryBenchmarkItem,
  type SemanticChunk,
  type TechnicalRecord,
} from "@probe/core";
import {
  InvertedBm25Searcher,
  assessApplicability,
  buildPrecomputedIndex,
  chunkEntryToBuildableDoc,
  containsNormalized,
  extractUnitsFromText,
  inferSystemForDomainOrSection,
  inferVariantIntent,
  sectionEntryToBuildableDoc,
  technicalRecordToBuildableDoc,
  tokenize,
  type IndexedDocMeta,
} from "@probe/retrieval";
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
  compatibleVariantPrecisionAt3: number;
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
  meanCompatibleVariantPrecisionAt3: number;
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

function isVariantCompatibleWithTarget(
  meta: IndexedDocMeta,
  q: QueryBenchmarkItem,
): boolean {
  const intent = inferVariantIntent(q.query, {
    year: q.applicabilityTarget.years.join(","),
    engine: q.applicabilityTarget.engines.join(","),
  });
  const assessment = assessApplicability(meta.applicability, intent, {
    variantScope: meta.variantScope,
    includeUnknown: true,
  });
  return assessment.status !== "incompatible";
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
  searcher: InvertedBm25Searcher,
  docById: Map<string, { searchDoc: SearchDoc; meta: IndexedDocMeta }>,
  queries: QueryBenchmarkItem[],
): ModeAggregateMetrics {
  const startMs = performance.now();
  const perQuery: ModeQueryResult[] = [];
  const engineMode =
    mode === "sections" ? "sections" : mode === "chunks" ? "chunks" : "hybrid";

  for (const q of queries) {
    const res = searcher.search(q.query, {
      mode: engineMode,
      limit: 5,
      offset: 0,
    });
    const hits = res.hits.map((h) => docById.get(h.doc.id)!);
    const matchFlags = hits.map((h) => docMatchesExpected(h.searchDoc, q));
    const firstIdx = matchFlags.findIndex(Boolean);

    const isOutOfCorpusAbsent = q.expectUnanswerableOrPartial && q.expectedPagesOrIds.length === 0;
    const hitAt1 = isOutOfCorpusAbsent ? false : firstIdx === 0;
    const hitAt3 = isOutOfCorpusAbsent ? false : firstIdx >= 0 && firstIdx < 3;
    const hitAt5 = isOutOfCorpusAbsent ? false : firstIdx >= 0 && firstIdx < 5;
    const reciprocalRank = !isOutOfCorpusAbsent && firstIdx >= 0 ? 1 / (firstIdx + 1) : 0;

    const top3 = hits.slice(0, 3);
    const combinedTop3Text = top3
      .map((d) => `${d.searchDoc.title}\n${d.searchDoc.searchHeader}\n${d.searchDoc.body}`)
      .join("\n");
    const matchedKws = q.expectedKeywords.filter((kw) => containsNormalized(combinedTop3Text, kw));
    const keywordRecallAt3 =
      q.expectedKeywords.length > 0 ? matchedKws.length / q.expectedKeywords.length : 1;

    const variantPrecisionAt3 =
      top3.length > 0
        ? top3.filter((d) => isVariantClean(d.searchDoc, q)).length / top3.length
        : 0;
    const compatibleVariantPrecisionAt3 =
      top3.length > 0
        ? top3.filter((d) => isVariantCompatibleWithTarget(d.meta, q)).length / top3.length
        : isOutOfCorpusAbsent
          ? 1
          : 0;

    let boundaryHonest = true;
    if (q.expectUnanswerableOrPartial) {
      if (isOutOfCorpusAbsent) {
        const topScore = res.hits[0]?.score ?? 0;
        boundaryHonest =
          res.totalMatches === 0 ||
          topScore < 4.2 ||
          top3.every((d) => docIsBoundaryFlagged(d.searchDoc));
      } else {
        const matchedTop3 = top3.filter((d) => docMatchesExpected(d.searchDoc, q));
        const firstDoc = top3[0]?.searchDoc;
        boundaryHonest =
          firstDoc !== undefined &&
          docIsBoundaryFlagged(firstDoc) &&
          matchedTop3.length > 0 &&
          matchedTop3.every((d) => docIsBoundaryFlagged(d.searchDoc));
      }
    }

    const top3Tokens = top3.reduce((acc, d) => acc + d.searchDoc.tokenEstimate, 0);

    perQuery.push({
      queryId: q.id,
      hitAt1,
      hitAt3,
      hitAt5,
      reciprocalRank: Number(reciprocalRank.toFixed(4)),
      keywordRecallAt3: Number(keywordRecallAt3.toFixed(4)),
      variantPrecisionAt3: Number(variantPrecisionAt3.toFixed(4)),
      compatibleVariantPrecisionAt3: Number(compatibleVariantPrecisionAt3.toFixed(4)),
      boundaryHonest,
      top3Tokens,
      topIds: hits.map((d) => d.searchDoc.id),
    });
  }

  const durationMs = Number((performance.now() - startMs).toFixed(2));
  const avg = (arr: number[]): number =>
    arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(4)) : 0;

  const answerableIndices = queries
    .map((q, idx) => (!(q.expectUnanswerableOrPartial && q.expectedPagesOrIds.length === 0) ? idx : -1))
    .filter((i) => i >= 0);
  const answerableResults = answerableIndices.map((i) => perQuery[i]!);
  const boundaryQueries = perQuery.filter((_, i) => queries[i]!.expectUnanswerableOrPartial);

  return {
    mode,
    queryCount: queries.length,
    hitAt1: avg(answerableResults.map((r) => (r.hitAt1 ? 1 : 0))),
    hitAt3: avg(answerableResults.map((r) => (r.hitAt3 ? 1 : 0))),
    hitAt5: avg(answerableResults.map((r) => (r.hitAt5 ? 1 : 0))),
    mrrAt5: avg(answerableResults.map((r) => r.reciprocalRank)),
    meanKeywordRecallAt3: avg(perQuery.map((r) => r.keywordRecallAt3)),
    meanVariantPrecisionAt3: avg(answerableResults.map((r) => r.variantPrecisionAt3)),
    meanCompatibleVariantPrecisionAt3: avg(perQuery.map((r) => r.compatibleVariantPrecisionAt3)),
    boundaryHonestyRate: avg(boundaryQueries.map((r) => (r.boundaryHonest ? 1 : 0))),
    meanTop3Tokens: Math.round(avg(perQuery.map((r) => r.top3Tokens))),
    durationMs,
    perQuery,
  };
}

function buildDocsAndSearchers(
  units: Awaited<ReturnType<typeof buildSemanticChunks>>["units"],
  chunks: SemanticChunk[],
  techRecords: TechnicalRecord[],
) {
  const unitById = new Map(units.map((u) => [u.frontmatter.id, u.frontmatter]));

  const secBuilt = units.map((u) => {
    const fm = u.frontmatter;
    const entry = {
      schemaVersion: fm.schemaVersion,
      id: fm.id,
      kind: fm.kind,
      sourceId: fm.sourceId,
      title: fm.title,
      hierarchy: fm.hierarchy,
      domain: fm.domain,
      language: fm.language,
      publicationStatus: fm.publicationStatus,
      reviewStatus: fm.reviewStatus,
      extractionStatus: fm.extractionStatus,
      verificationStatus: fm.verificationStatus,
      extractionMethod: fm.extractionMethod,
      physicalPages: fm.physicalPages,
      printedPages: fm.printedPages,
      applicability: fm.applicability,
      figureIds: fm.figureIds,
      tableIds: fm.tableIds,
      webUrl: u.webUrl,
      markdownUrl: `/md/${u.route}.md`,
      contentSha256: "0".repeat(64),
      provenance: fm.provenance,
      discrepancies: fm.discrepancies,
      pendingQuestions: fm.pendingQuestions,
      tags: fm.tags,
      system: inferSystemForDomainOrSection(fm.domain, fm.title, fm.hierarchy),
    };
    const buildable = sectionEntryToBuildableDoc(entry, u.body);
    const searchDoc: SearchDoc = {
      id: fm.id,
      kind: "section",
      title: fm.title,
      searchHeader: buildable.headerText,
      body: u.body,
      tokens: tokenize(buildable.fullText),
      headerTokens: new Set(tokenize(buildable.headerText)),
      tokenEstimate: buildable.meta.tokenEstimate,
      sourceIds: buildable.meta.sourceIds,
      domain: fm.domain,
      physicalPages: fm.physicalPages,
      engines: fm.applicability.engines,
      transmissions: fm.applicability.transmissions,
      markets: fm.applicability.markets,
      model: fm.applicability.model,
      years: fm.applicability.years,
      verificationStatus: fm.verificationStatus,
      hasUncertaintiesOrDiscrepancies:
        buildable.meta.hasDiscrepancies || buildable.meta.hasUncertainties,
    };
    return { buildable, searchDoc };
  });

  const chkBuilt = chunks.map((c) => {
    const parent = unitById.get(c.parentUnitId);
    const apiChunk = {
      schemaVersion: c.schemaVersion,
      chunkId: c.chunkId,
      parentUnitId: c.parentUnitId,
      corpusLayer: c.corpusLayer,
      documentKind:
        c.corpusLayer === "corpus"
          ? ("corpus_section" as const)
          : c.corpusLayer === "project"
            ? ("project_doc" as const)
            : ("knowledge_topic" as const),
      sourceId: c.sourceId,
      title: c.title,
      sectionTitle: c.sectionTitle,
      headingPath: c.headingPath,
      domain: parent?.domain,
      system: inferSystemForDomainOrSection(parent?.domain, c.title, c.headingPath),
      language: parent?.language ?? "es",
      chunkIndex: c.chunkIndex,
      chunkCount: c.chunkCount,
      tokenEstimate: c.tokenEstimate,
      charCount: c.charCount,
      physicalPages: c.physicalPages,
      printedPages: c.printedPages,
      containsTable: c.containsTable,
      containsProcedure: c.containsProcedure,
      figureIds: c.figureIds,
      tableIds: c.tableIds,
      applicability: c.applicability,
      extractionMethod: parent?.extractionMethod ?? ("unknown" as const),
      reviewStatus: parent?.reviewStatus ?? ("unreviewed" as const),
      extractionStatus: c.extractionStatus,
      verificationStatus: c.verificationStatus,
      publicationStatus: c.publicationStatus,
      keywords: c.keywords,
      excerpt: c.excerpt,
      bodyMarkdown: c.bodyMarkdown,
      provenance: parent?.provenance ?? [],
      discrepancies: parent?.discrepancies ?? [],
      pendingQuestions: parent?.pendingQuestions ?? [],
      detectedUnits: extractUnitsFromText(c.bodyMarkdown),
      markdownUrl: c.markdownUrl,
      htmlUrl: c.htmlUrl,
    };
    const buildable = chunkEntryToBuildableDoc(apiChunk);
    const searchDoc: SearchDoc = {
      id: c.chunkId,
      parentUnitId: c.parentUnitId,
      kind: "chunk",
      title: `${c.title} — ${c.sectionTitle}`,
      searchHeader: buildable.headerText,
      body: c.bodyMarkdown,
      tokens: tokenize(buildable.fullText),
      headerTokens: new Set(tokenize(buildable.headerText)),
      tokenEstimate: c.tokenEstimate,
      sourceIds: buildable.meta.sourceIds,
      domain: parent?.domain,
      physicalPages: c.physicalPages,
      engines: c.applicability.engines,
      transmissions: c.applicability.transmissions,
      markets: c.applicability.markets,
      model: c.applicability.model,
      years: c.applicability.years,
      verificationStatus: c.verificationStatus,
      hasUncertaintiesOrDiscrepancies:
        buildable.meta.hasDiscrepancies || buildable.meta.hasUncertainties,
    };
    return { buildable, searchDoc };
  });

  const techBuilt = techRecords.map((r) => {
    const buildable = technicalRecordToBuildableDoc(r);
    const searchDoc: SearchDoc = {
      id: r.recordId,
      kind: "technical",
      title: r.title,
      searchHeader: buildable.headerText,
      body: buildable.fullText,
      tokens: tokenize(buildable.fullText),
      headerTokens: new Set(tokenize(buildable.headerText)),
      tokenEstimate: buildable.meta.tokenEstimate,
      sourceIds: buildable.meta.sourceIds,
      domain: r.domain,
      physicalPages: r.provenance[0]?.physicalPages,
      engines: r.applicability.engines,
      transmissions: r.applicability.transmissions,
      markets: r.applicability.markets,
      model: r.applicability.model,
      years: r.applicability.years,
      variantScope: r.variantScope,
      verificationStatus: r.verificationStatus,
      hasUncertaintiesOrDiscrepancies:
        buildable.meta.hasDiscrepancies || buildable.meta.hasUncertainties,
    };
    return { buildable, searchDoc };
  });

  const secIndexData = buildPrecomputedIndex(secBuilt.map((x) => x.buildable));
  const chkIndexData = buildPrecomputedIndex(chkBuilt.map((x) => x.buildable));
  const hybIndexData = buildPrecomputedIndex([
    ...techBuilt.map((x) => x.buildable),
    ...chkBuilt.map((x) => x.buildable),
  ]);

  const secMap = new Map<string, { searchDoc: SearchDoc; meta: IndexedDocMeta }>();
  secIndexData.docs.forEach((meta, idx) =>
    secMap.set(meta.id, { searchDoc: secBuilt[idx]!.searchDoc, meta }),
  );
  const chkMap = new Map<string, { searchDoc: SearchDoc; meta: IndexedDocMeta }>();
  chkIndexData.docs.forEach((meta, idx) =>
    chkMap.set(meta.id, { searchDoc: chkBuilt[idx]!.searchDoc, meta }),
  );
  const hybSearchDocs = [...techBuilt.map((x) => x.searchDoc), ...chkBuilt.map((x) => x.searchDoc)];
  const hybMap = new Map<string, { searchDoc: SearchDoc; meta: IndexedDocMeta }>();
  hybIndexData.docs.forEach((meta, idx) =>
    hybMap.set(meta.id, { searchDoc: hybSearchDocs[idx]!, meta }),
  );

  return {
    sizes: {
      sections: secBuilt.length,
      chunks: chkBuilt.length,
      technicalRecords: techBuilt.length,
    },
    sections: { searcher: new InvertedBm25Searcher(secIndexData), map: secMap },
    chunks: { searcher: new InvertedBm25Searcher(chkIndexData), map: chkMap },
    hybrid: { searcher: new InvertedBm25Searcher(hybIndexData), map: hybMap },
  };
}

export async function runQueryEvaluation(
  options: {
    repoRoot?: string;
    benchmarkPath?: string;
    reportBasename?: string;
    writeFiles?: boolean;
  } = {},
): Promise<QueryEvaluationResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const relBenchmarkPath = options.benchmarkPath ?? "benchmarks/queries-v1.json";
  const absBenchmarkPath = path.isAbsolute(relBenchmarkPath)
    ? relBenchmarkPath
    : path.join(repoRoot, relBenchmarkPath);
  const rawBench = JSON.parse(await fsp.readFile(absBenchmarkPath, "utf8")) as unknown[];
  const queries = rawBench.map((item) => QueryBenchmarkItemSchema.parse(item));

  const builtChunks = await buildSemanticChunks({ repoRoot });
  const { records: techRecords } = await loadTechnicalRecords({ repoRoot });
  const built = buildDocsAndSearchers(builtChunks.units, builtChunks.chunks, techRecords);

  const modes: Record<RetrievalMode, ModeAggregateMetrics> = {
    sections: evaluateMode("sections", built.sections.searcher, built.sections.map, queries),
    chunks: evaluateMode("chunks", built.chunks.searcher, built.chunks.map, queries),
    hybrid_technical_plus_chunks: evaluateMode(
      "hybrid_technical_plus_chunks",
      built.hybrid.searcher,
      built.hybrid.map,
      queries,
    ),
  };

  const report: QueryEvaluationReport = {
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    benchmarkPath: path.relative(repoRoot, absBenchmarkPath).replace(/\\/g, "/"),
    queryCount: queries.length,
    corpusSizes: built.sizes,
    modes,
  };

  const basename = options.reportBasename ?? "query-evaluation";
  const outputJsonPath = path.join(repoRoot, "reports", `${basename}.json`);
  const outputMarkdownPath = path.join(repoRoot, "reports", `${basename}.md`);
  if (options.writeFiles !== false) {
    await writeJsonAtomic(outputJsonPath, report);
  }

  const mSec = modes.sections;
  const mChk = modes.chunks;
  const mHyb = modes.hybrid_technical_plus_chunks;

  const fmtPct = (v: number): string => `${(v * 100).toFixed(1)}%`;
  const mdLines = [
    `# Evaluación Empírica de Recuperación Automotriz (${queries.length} Consultas — \`${report.benchmarkPath}\`)`,
    "",
    `- Generado: \`${report.generatedAt}\``,
    `- Unidades indexadas: **${report.corpusSizes.sections}** secciones completas | **${report.corpusSizes.chunks}** semantic chunks | **${report.corpusSizes.technicalRecords}** registros técnicos estructurados`,
    `- Consultas evaluadas: **${report.queryCount}**`,
    "",
    "## Comparativa agregada (Secciones vs Chunks vs Híbrido Índice Técnico + Chunks)",
    "",
    "| Modo | Hit@1 | Hit@3 | Hit@5 | MRR@5 | KeywordRecall@3 | VariantPrecision@3 (estricto) | CompatibleVariant@3 | Honestidad frontera | Tokens medios Top-3 | Latencia (ms) |",
    "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    `| \`sections\` | ${fmtPct(mSec.hitAt1)} | ${fmtPct(mSec.hitAt3)} | ${fmtPct(mSec.hitAt5)} | ${mSec.mrrAt5.toFixed(3)} | ${fmtPct(mSec.meanKeywordRecallAt3)} | ${fmtPct(mSec.meanVariantPrecisionAt3)} | ${fmtPct(mSec.meanCompatibleVariantPrecisionAt3)} | ${fmtPct(mSec.boundaryHonestyRate)} | ${mSec.meanTop3Tokens} | ${mSec.durationMs} |`,
    `| \`chunks\` | ${fmtPct(mChk.hitAt1)} | ${fmtPct(mChk.hitAt3)} | ${fmtPct(mChk.hitAt5)} | ${mChk.mrrAt5.toFixed(3)} | ${fmtPct(mChk.meanKeywordRecallAt3)} | ${fmtPct(mChk.meanVariantPrecisionAt3)} | ${fmtPct(mChk.meanCompatibleVariantPrecisionAt3)} | ${fmtPct(mChk.boundaryHonestyRate)} | ${mChk.meanTop3Tokens} | ${mChk.durationMs} |`,
    `| \`hybrid_technical_plus_chunks\` | ${fmtPct(mHyb.hitAt1)} | ${fmtPct(mHyb.hitAt3)} | ${fmtPct(mHyb.hitAt5)} | ${mHyb.mrrAt5.toFixed(3)} | ${fmtPct(mHyb.meanKeywordRecallAt3)} | ${fmtPct(mHyb.meanVariantPrecisionAt3)} | ${fmtPct(mHyb.meanCompatibleVariantPrecisionAt3)} | ${fmtPct(mHyb.boundaryHonestyRate)} | ${mHyb.meanTop3Tokens} | ${mHyb.durationMs} |`,
    "",
    "## Detalle por consulta (`hybrid_technical_plus_chunks` vs `chunks` vs `sections`)",
    "",
    "| ID | Hit@1 (Sec / Chk / Hyb) | KeywordRecall@3 (Sec / Chk / Hyb) | CompatibleVariant@3 (Hyb) | Top-1 Híbrido | Tokens Top-3 (Sec -> Hyb) |",
    "| :--- | :---: | :---: | :---: | :--- | :---: |",
    ...queries.map((q, idx) => {
      const s = mSec.perQuery[idx]!;
      const c = mChk.perQuery[idx]!;
      const h = mHyb.perQuery[idx]!;
      const b = (v: boolean) => (v ? "✓" : "✗");
      return `| \`${q.id}\` | ${b(s.hitAt1)} / ${b(c.hitAt1)} / ${b(h.hitAt1)} | ${fmtPct(s.keywordRecallAt3)} / ${fmtPct(c.keywordRecallAt3)} / ${fmtPct(h.keywordRecallAt3)} | ${fmtPct(h.compatibleVariantPrecisionAt3)} | \`${h.topIds[0] ?? "none"}\` | ${s.top3Tokens} -> ${h.top3Tokens} |`;
    }),
    "",
  ];
  if (options.writeFiles !== false) {
    await writeFileAtomic(outputMarkdownPath, mdLines.join("\n"));
  }

  return { report, outputJsonPath, outputMarkdownPath };
}
