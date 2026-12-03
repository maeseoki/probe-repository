import {
  assessApplicability,
  inferVariantIntent,
  type ApplicabilityAssessment,
  type QueryVariantIntent,
} from "./applicability-matcher.js";
import type {
  ApiChunkEntry,
  ApiSectionEntry,
  DocumentKindFilter,
  IndexedDocMeta,
  PostingEntry,
  PrecomputedIndexData,
  SearchFilters,
  SearchMode,
} from "./index-format.js";
import { expandAutomotiveQuery } from "./terminology.js";
import { normalizeText, tokenize } from "./tokenizer.js";
import type { TechnicalRecord } from "@probe/core";

export interface BuildableDoc {
  meta: Omit<IndexedDocMeta, "docIdx" | "tokenCount">;
  fullText: string;
  headerText: string;
}

const DOMAIN_TO_SYSTEM: Record<string, string> = {
  obd1_dtc: "diagnostics",
  diagnostic_connector: "diagnostics",
  ecu_terminal: "diagnostics",
  sensor_actuator: "diagnostics",
  relay_fuse: "electrical",
  cooling_system: "cooling",
  tightening_torque: "engine",
  fluid_capacity: "engine",
  mechanical_tolerance: "engine",
  component_ref: "electrical",
};

export function inferSystemForDomainOrSection(
  domain?: string,
  title = "",
  hierarchy: string[] = [],
): string | undefined {
  if (domain && DOMAIN_TO_SYSTEM[domain]) {
    return DOMAIN_TO_SYSTEM[domain];
  }
  const directSystems = new Set([
    "body",
    "brakes",
    "cooling",
    "diagnostics",
    "electrical",
    "engine",
    "fuel",
    "hvac",
    "ignition",
    "steering",
    "suspension",
    "transmission",
  ]);
  if (domain && directSystems.has(domain)) return domain;

  const txt = normalizeText(`${title} ${hierarchy.join(" ")}`);
  if (/freno|brake|abs\b/.test(txt)) return "brakes";
  if (/refriger|cooling|ventilador|radiador/.test(txt)) return "cooling";
  if (/encendido|ignition|distribuidor|bujia/.test(txt)) return "ignition";
  if (/combustible|fuel|emisiones|egr|escape/.test(txt)) return "fuel";
  if (/transmisi|embrague|clutch|transaxle|5mt|4at/.test(txt)) return "transmission";
  if (/suspensi|rueda|wheel|alignment/.test(txt)) return "suspension";
  if (/direcci|steering/.test(txt)) return "steering";
  if (/calefacci|clima|hvac|soplador|blower|air conditioning/.test(txt)) return "hvac";
  if (/carrocer|body|puerta|door|vin/.test(txt)) return "body";
  if (/diagnost|obd|dtc|pcm|star/.test(txt)) return "diagnostics";
  if (/electric|fusible|fuse|rele|relay|wiring/.test(txt)) return "electrical";
  if (/motor|engine|culata|piston|kl-de|fs-de|torque/.test(txt)) return "engine";
  return domain;
}

export function extractUnitsFromText(text: string): string[] {
  const units = new Set<string>();
  const patterns: Array<[RegExp, string]> = [
    [/\bN[·.\s]?m\b|\bNm\b/g, "Nm"],
    [/\b(?:ft[·-]lb|lb[·-]ft|lbf[·-]ft)\b/gi, "ft-lb"],
    [/\b(?:in[·-]lb|lb[·-]in)\b/gi, "in-lb"],
    [/\bkgf?[·-]m\b|\bmkg\b/gi, "kg-m"],
    [/\bmm\b/g, "mm"],
    [/\bpsi\b/gi, "psi"],
    [/\bkPa\b/g, "kPa"],
    [/\bbar\b/gi, "bar"],
    [/°\s?C\b/g, "°C"],
    [/°\s?F\b/g, "°F"],
    [/\b(?:V|VDC|mV)\b/g, "V"],
    [/\b(?:ohm|ohms|Ω|kΩ)\b/gi, "Ω"],
    [/\b(?:A|amp|amps|mA)\b/g, "A"],
    [/\b(?:litros?|liters?|qt|quarts?)\b/gi, "L/qt"],
  ];
  for (const [re, label] of patterns) {
    if (re.test(text)) units.add(label);
  }
  return [...units];
}

export function technicalRecordToBuildableDoc(r: TechnicalRecord): BuildableDoc {
  const headerText = [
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
    ...r.values.map((v) => `${v.label}: ${v.value} ${v.unit ?? ""} ${v.condition ?? ""} (${v.sourceId})`),
    ...r.symptoms,
    ...r.diagnosticProcedure,
    ...r.discrepancies.flatMap((d) => [d.topic, d.resolutionNote, ...d.positions.map((p) => p.statement)]),
    ...r.uncertainties,
    r.locationText ?? "",
    r.applicability.notes ?? "",
  ].join("\n");

  const sourceIds = [...new Set(r.provenance.map((p) => p.sourceId))];
  const printedPages = [
    ...new Set(
      r.provenance.map((p) =>
        p.printedPages === "unknown"
          ? "unknown"
          : p.printedPages.start === p.printedPages.end
            ? p.printedPages.start
            : `${p.printedPages.start}-${p.printedPages.end}`,
      ),
    ),
  ];

  const textForLang = normalizeText(`${r.title} ${r.summary}`);
  const language = /\b(the|and|for|with|engine|torque|wiring|pinout|table)\b/.test(textForLang) &&
    !/\b(el|la|los|del|para|con|motor|apriete|tabla)\b/.test(textForLang)
    ? "en"
    : "es";

  return {
    meta: {
      id: r.recordId,
      kind: "technical",
      documentKind: "technical_record",
      title: r.title,
      searchHeader: headerText,
      tokenEstimate: Math.max(1, Math.ceil((headerText.length + body.length) / 4)),
      sourceIds,
      language,
      domain: r.domain,
      system: inferSystemForDomainOrSection(r.domain, r.system) ?? r.system,
      physicalPages: r.provenance[0]?.physicalPages,
      printedPages,
      applicability: r.applicability,
      variantScope: r.variantScope,
      verificationStatus: r.verificationStatus,
      publicationStatus: r.publicationStatus,
      hasDiscrepancies: r.discrepancies.length > 0,
      hasUncertainties: r.uncertainties.length > 0,
    },
    headerText,
    fullText: `${headerText} ${body}`,
  };
}

export function chunkEntryToBuildableDoc(c: ApiChunkEntry): BuildableDoc {
  const headerText = [
    c.chunkId,
    c.title,
    c.sectionTitle,
    c.headingPath.join(" "),
    c.domain ?? "",
    c.system ?? "",
    c.keywords.join(" "),
  ].join(" ");

  const sourceIds = [
    ...new Set([...(c.sourceId ? [c.sourceId] : []), ...c.provenance.map((p) => p.sourceId)]),
  ];

  return {
    meta: {
      id: c.chunkId,
      parentUnitId: c.parentUnitId,
      kind: "chunk",
      documentKind: c.documentKind,
      title: `${c.title} — ${c.sectionTitle}`,
      searchHeader: headerText,
      tokenEstimate: c.tokenEstimate,
      sourceIds,
      language: c.language,
      domain: c.domain,
      system: c.system ?? inferSystemForDomainOrSection(c.domain, c.title, c.headingPath),
      physicalPages: c.physicalPages,
      printedPages: c.printedPages,
      applicability: c.applicability,
      extractionStatus: c.extractionStatus,
      verificationStatus: c.verificationStatus,
      reviewStatus: c.reviewStatus,
      publicationStatus: c.publicationStatus,
      hasDiscrepancies:
        c.discrepancies.length > 0 ||
        c.verificationStatus === "disputed" ||
        normalizeText(c.bodyMarkdown).includes("discrepancia"),
      hasUncertainties:
        c.pendingQuestions.length > 0 ||
        c.verificationStatus === "unresolved_illegible" ||
        normalizeText(c.bodyMarkdown).includes("unresolved_illegible") ||
        normalizeText(c.bodyMarkdown).includes("pending_review"),
    },
    headerText,
    fullText: `${headerText} ${c.bodyMarkdown}`,
  };
}

export function sectionEntryToBuildableDoc(
  s: ApiSectionEntry,
  bodyMarkdown: string,
): BuildableDoc {
  const headerText = `${s.id} ${s.title} ${s.hierarchy.join(" ")} ${s.domain ?? ""} ${s.tags.join(" ")}`;
  const sourceIds = [
    ...new Set([...(s.sourceId ? [s.sourceId] : []), ...s.provenance.map((p) => p.sourceId)]),
  ];
  const printedPages = s.printedPages
    ? s.printedPages === "unknown"
      ? ["unknown"]
      : [`${s.printedPages.start}-${s.printedPages.end}`]
    : [];

  return {
    meta: {
      id: s.id,
      kind: "section",
      documentKind: s.kind,
      title: s.title,
      searchHeader: headerText,
      tokenEstimate: Math.max(1, Math.ceil(bodyMarkdown.trim().length / 4)),
      sourceIds,
      language: s.language,
      domain: s.domain,
      system: s.system ?? inferSystemForDomainOrSection(s.domain, s.title, s.hierarchy),
      physicalPages: s.physicalPages,
      printedPages,
      applicability: s.applicability,
      extractionStatus: s.extractionStatus,
      verificationStatus: s.verificationStatus,
      reviewStatus: s.reviewStatus,
      publicationStatus: s.publicationStatus,
      hasDiscrepancies:
        s.discrepancies.length > 0 || s.verificationStatus === "disputed",
      hasUncertainties:
        s.pendingQuestions.length > 0 || s.verificationStatus === "unresolved_illegible",
    },
    headerText,
    fullText: `${headerText} ${bodyMarkdown}`,
  };
}

export function buildPrecomputedIndex(items: BuildableDoc[]): PrecomputedIndexData {
  const docs: IndexedDocMeta[] = [];
  const postingsMap = new Map<string, PostingEntry[]>();
  let totalTokens = 0;

  for (let docIdx = 0; docIdx < items.length; docIdx++) {
    const item = items[docIdx]!;
    const headerSet = new Set(tokenize(item.headerText));
    const tokens = tokenize(item.fullText);
    const tokenCount = Math.max(1, tokens.length);
    totalTokens += tokenCount;

    docs.push({
      ...item.meta,
      docIdx,
      tokenCount,
    });

    const tfMap = new Map<string, number>();
    for (const tok of tokens) {
      tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
    }
    for (const [term, tf] of tfMap.entries()) {
      let arr = postingsMap.get(term);
      if (!arr) {
        arr = [];
        postingsMap.set(term, arr);
      }
      arr.push([docIdx, tf, headerSet.has(term) ? 1 : 0]);
    }
  }

  // Define postings keys directly so Object.prototype names like "constructor" or "__proto__" never collide
  const postings: Record<string, PostingEntry[]> = {};
  for (const [term, arr] of postingsMap.entries()) {
    Object.defineProperty(postings, term, {
      value: arr,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return {
    avgDocLen: Math.max(1, Number((totalTokens / Math.max(1, docs.length)).toFixed(4))),
    docs,
    postings,
  };
}

export interface ScoredIndexHit {
  doc: IndexedDocMeta;
  score: number;
  bm25Score: number;
  matchedTerms: string[];
  expandedTermsMatched: string[];
  assessment: ApplicabilityAssessment;
}

export interface IndexSearchOutput {
  hits: ScoredIndexHit[];
  totalMatches: number;
  baseTerms: string[];
  expandedTerms: string[];
  appliedAliases: Array<{ matchedPhrase: string; addedTerms: string[] }>;
  variantIntent: QueryVariantIntent;
  hasIncompatibleOnlyMatches: boolean;
}

function matchesNonVariantFilters(doc: IndexedDocMeta, filters: SearchFilters): boolean {
  if (filters.source) {
    const reqSource = filters.source.toLowerCase();
    if (!doc.sourceIds.some((s) => s.toLowerCase() === reqSource)) {
      return false;
    }
  }
  if (filters.domain) {
    const reqDomain = filters.domain.toLowerCase();
    if ((doc.domain ?? "").toLowerCase() !== reqDomain) {
      return false;
    }
  }
  if (filters.system) {
    const reqSystem = filters.system.toLowerCase();
    if ((doc.system ?? "").toLowerCase() !== reqSystem && (doc.domain ?? "").toLowerCase() !== reqSystem) {
      return false;
    }
  }
  if (filters.language) {
    const reqLang = filters.language.toLowerCase();
    if (doc.language.toLowerCase() !== reqLang) {
      return false;
    }
  }
  if (filters.documentKind && doc.documentKind !== filters.documentKind) {
    return false;
  }
  if (filters.verificationStatus) {
    const reqVer = filters.verificationStatus.toLowerCase();
    if ((doc.verificationStatus ?? "unverified").toLowerCase() !== reqVer) {
      return false;
    }
  }
  return true;
}

export class InvertedBm25Searcher {
  private readonly data: PrecomputedIndexData;
  private readonly postingsMap: Map<string, PostingEntry[]>;
  private readonly docCount: number;
  private readonly hasMixedKinds: boolean;
  private readonly chunkDocCount: number;
  private readonly chunkAvgDocLen: number;

  constructor(data: PrecomputedIndexData) {
    this.data = data;
    // Map avoids Object.prototype lookup collisions on terms such as "constructor" or "toString"
    this.postingsMap = new Map<string, PostingEntry[]>(Object.entries(data.postings));
    this.docCount = Math.max(1, data.docs.length);
    let chunks = 0;
    let chunkTokens = 0;
    let nonChunks = 0;
    for (const d of data.docs) {
      if (d.kind === "chunk") {
        chunks++;
        chunkTokens += d.tokenCount;
      } else {
        nonChunks++;
      }
    }
    this.hasMixedKinds = chunks > 0 && nonChunks > 0;
    this.chunkDocCount = Math.max(1, chunks);
    this.chunkAvgDocLen = Math.max(1, chunkTokens / Math.max(1, chunks));
  }

  get docSize(): number {
    return this.data.docs.length;
  }

  get termCount(): number {
    return this.postingsMap.size;
  }

  search(
    queryText: string,
    options: {
      mode?: SearchMode;
      filters?: SearchFilters;
      limit?: number;
      offset?: number;
    } = {},
  ): IndexSearchOutput {
    const filters = options.filters ?? {};
    const limit = options.limit ?? 10;
    const offset = options.offset ?? 0;
    const mode = options.mode ?? "hybrid";
    const includeUnknown = filters.includeUnknownVariants ?? true;

    const filterChunksOnly = mode === "chunks" && this.hasMixedKinds;
    const effectiveDocCount = filterChunksOnly ? this.chunkDocCount : this.docCount;
    const effectiveAvgLen = filterChunksOnly ? this.chunkAvgDocLen : this.data.avgDocLen;

    const expanded = expandAutomotiveQuery(queryText);
    const variantIntent = inferVariantIntent(queryText, {
      year: filters.year,
      engine: filters.engine,
      transmission: filters.transmission,
      market: filters.market,
    });

    if (variantIntent.unrecognizedExplicitFilters.length > 0) {
      return {
        hits: [],
        totalMatches: 0,
        baseTerms: expanded.baseTerms,
        expandedTerms: expanded.expandedTerms,
        appliedAliases: expanded.appliedAliases,
        variantIntent,
        hasIncompatibleOnlyMatches: true,
      };
    }

    const k1 = 1.4;
    const b = 0.65;
    const docAccum = new Map<
      number,
      {
        bm25: number;
        baseMatchCount: number;
        matchedTerms: Set<string>;
        expandedTermsMatched: Set<string>;
      }
    >();

    const scoreTerm = (term: string, termWeight: number, isExpanded: boolean): void => {
      const list = this.postingsMap.get(term);
      if (!list || list.length === 0) return;

      let df = 0;
      if (filterChunksOnly) {
        for (const [docIdx] of list) {
          if (this.data.docs[docIdx]?.kind === "chunk") df++;
        }
        if (df === 0) return;
      } else {
        df = list.length;
      }

      const idf = Math.log(1 + (effectiveDocCount - df + 0.5) / (df + 0.5));

      for (const [docIdx, tf, inHeader] of list) {
        const doc = this.data.docs[docIdx]!;
        if (filterChunksOnly && doc.kind !== "chunk") continue;
        const dl = Math.max(1, doc.tokenCount);
        const normTf = (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / effectiveAvgLen)));
        const headerWeight = inHeader === 1 ? 2.4 : 1.0;
        const delta = idf * normTf * headerWeight * termWeight;

        let entry = docAccum.get(docIdx);
        if (!entry) {
          entry = {
            bm25: 0,
            baseMatchCount: 0,
            matchedTerms: new Set<string>(),
            expandedTermsMatched: new Set<string>(),
          };
          docAccum.set(docIdx, entry);
        }
        entry.bm25 += delta;
        if (isExpanded) {
          entry.expandedTermsMatched.add(term);
        } else {
          if (!entry.matchedTerms.has(term)) entry.baseMatchCount++;
          entry.matchedTerms.add(term);
        }
      }
    };

    for (const term of expanded.baseTerms) {
      scoreTerm(term, 1.0, false);
    }
    for (const term of expanded.expandedTerms) {
      scoreTerm(term, 0.36, true);
    }

    const scored: ScoredIndexHit[] = [];
    let incompatibleFilteredCount = 0;
    const hasExplicitVariantFilter =
      filters.year !== undefined ||
      Boolean(filters.engine) ||
      Boolean(filters.transmission) ||
      Boolean(filters.market);

    for (const [docIdx, acc] of docAccum.entries()) {
      const doc = this.data.docs[docIdx]!;

      if (mode === "technical" && doc.kind !== "technical") continue;
      if (mode === "chunks" && doc.kind !== "chunk") continue;
      if (!matchesNonVariantFilters(doc, filters)) continue;

      const assessment = assessApplicability(doc.applicability, variantIntent, {
        variantScope: doc.variantScope,
        includeUnknown,
      });
      if (!assessment.isHardFilterMatch) {
        incompatibleFilteredCount++;
        continue;
      }

      // Apply kind weighting only in hybrid mode (never conflating retrieval relevance with verificationStatus)
      const kindBoost = mode === "hybrid" && doc.kind === "technical" ? 1.38 : 1.0;

      // Boost proportional to fraction of base query terms matched (0.5 fallback when matched via bilingual expansion)
      const coverageRatio =
        expanded.baseTerms.length > 0
          ? acc.baseMatchCount / expanded.baseTerms.length
          : acc.expandedTermsMatched.size > 0
            ? 0.5
            : 0;
      const coverageBoost = 1 + 0.14 * Math.min(1, coverageRatio);

      const finalScore = acc.bm25 * assessment.scoreMultiplier * kindBoost * coverageBoost;
      if (finalScore <= 0) continue;

      scored.push({
        doc,
        score: Number(finalScore.toFixed(6)),
        bm25Score: Number(acc.bm25.toFixed(6)),
        matchedTerms: [...acc.matchedTerms],
        expandedTermsMatched: [...acc.expandedTermsMatched],
        assessment,
      });
    }

    scored.sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id));

    return {
      hits: scored.slice(offset, offset + limit),
      totalMatches: scored.length,
      baseTerms: expanded.baseTerms,
      expandedTerms: expanded.expandedTerms,
      appliedAliases: expanded.appliedAliases,
      variantIntent,
      hasIncompatibleOnlyMatches:
        scored.length === 0 && hasExplicitVariantFilter && incompatibleFilteredCount > 0,
    };
  }
}
