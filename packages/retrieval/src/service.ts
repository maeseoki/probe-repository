import type { RetrievalBundleManifest, TechnicalRecord } from "@probe/core";
import { validateExplicitVariantFilters } from "./applicability-matcher.js";
import { InvertedBm25Searcher, type ScoredIndexHit } from "./engine.js";
import type {
  ApiChunkEntry,
  ApiFigureEntry,
  ApiPageEntry,
  ApiSectionEntry,
  ApiSourceEntry,
  ApiTableEntry,
  EvidenceAssetView,
  PrecomputedIndexData,
  RetrievalBundle,
  SearchHit,
  SearchMode,
  SearchRequest,
  SearchResponse,
} from "./index-format.js";

const WEAK_EVIDENCE_SCORE_THRESHOLD = 4.2;

export interface HealthSummary {
  status: "ok";
  releaseId: string;
  profile: string;
  editionKind: string;
  hasRestrictedSources: boolean;
  bundleSha256: string;
  indexedDocs: {
    sources: number;
    sections: number;
    chunks: number;
    technicalRecords: number;
    pages: number;
    figures: number;
    tables: number;
  };
}

export class ProbeRetrievalService {
  readonly bundle: RetrievalBundle;
  readonly manifest: RetrievalBundleManifest;
  private readonly sourcesById: Map<string, ApiSourceEntry>;
  private readonly sectionsById: Map<string, ApiSectionEntry>;
  private readonly chunksById: Map<string, ApiChunkEntry>;
  private readonly technicalById: Map<string, TechnicalRecord>;
  private readonly technicalByDomain: Map<string, TechnicalRecord[]>;
  private readonly pagesByKey: Map<string, ApiPageEntry>;
  private readonly figuresById: Map<string, ApiFigureEntry>;
  private readonly tablesById: Map<string, ApiTableEntry>;
  private readonly hybridSearcher: InvertedBm25Searcher;
  private readonly sectionSearcher: InvertedBm25Searcher;
  private readonly chunkSearcher: InvertedBm25Searcher;

  constructor(bundle: RetrievalBundle) {
    this.bundle = bundle;
    this.manifest = bundle.manifest;

    this.sourcesById = new Map(bundle.sources.map((s) => [s.sourceId, s]));
    this.sectionsById = new Map(bundle.sections.map((s) => [s.id, s]));
    this.chunksById = new Map(bundle.chunks.map((c) => [c.chunkId, c]));
    this.technicalById = new Map(bundle.technicalRecords.map((r) => [r.recordId, r]));
    this.technicalByDomain = new Map();
    for (const rec of bundle.technicalRecords) {
      const list = this.technicalByDomain.get(rec.domain) ?? [];
      list.push(rec);
      this.technicalByDomain.set(rec.domain, list);
    }

    this.pagesByKey = new Map(
      bundle.pages.map((p) => [`${p.sourceId}:${p.physicalPage}`, p]),
    );
    this.figuresById = new Map(bundle.figures.map((f) => [f.figureId, f]));
    this.tablesById = new Map(bundle.tables.map((t) => [t.tableId, t]));

    this.hybridSearcher = new InvertedBm25Searcher(bundle.indices.hybrid);
    this.sectionSearcher = new InvertedBm25Searcher(bundle.indices.sections);
    this.chunkSearcher = bundle.indices.chunks
      ? new InvertedBm25Searcher(bundle.indices.chunks)
      : this.hybridSearcher;
  }

  getHealth(): HealthSummary {
    return {
      status: "ok",
      releaseId: this.manifest.releaseId,
      profile: this.manifest.profile,
      editionKind: this.manifest.editionKind,
      hasRestrictedSources: this.manifest.hasRestrictedSources,
      bundleSha256: this.manifest.bundleSha256,
      indexedDocs: {
        sources: this.bundle.sources.length,
        sections: this.bundle.sections.length,
        chunks: this.bundle.chunks.length,
        technicalRecords: this.bundle.technicalRecords.length,
        pages: this.bundle.pages.length,
        figures: this.bundle.figures.length,
        tables: this.bundle.tables.length,
      },
    };
  }

  getManifest(): RetrievalBundleManifest {
    return this.manifest;
  }

  listSources(): { releaseId: string; total: number; sources: ApiSourceEntry[] } {
    return {
      releaseId: this.manifest.releaseId,
      total: this.bundle.sources.length,
      sources: this.bundle.sources,
    };
  }

  getSource(sourceId: string): {
    releaseId: string;
    source: ApiSourceEntry;
    sections: ApiSectionEntry[];
    counts: { sections: number; figures: number; tables: number; pages: number };
  } | null {
    const source = this.sourcesById.get(sourceId);
    if (!source) return null;
    const sections = this.bundle.sections.filter((s) => s.sourceId === sourceId);
    const figuresCount = this.bundle.figures.filter((f) => f.sourceId === sourceId).length;
    const tablesCount = this.bundle.tables.filter((t) => t.sourceId === sourceId).length;
    const pagesCount = this.bundle.pages.filter((p) => p.sourceId === sourceId).length;
    return {
      releaseId: this.manifest.releaseId,
      source,
      sections,
      counts: {
        sections: sections.length,
        figures: figuresCount,
        tables: tablesCount,
        pages: pagesCount,
      },
    };
  }

  getChunk(chunkId: string): {
    releaseId: string;
    chunk: ApiChunkEntry;
    parentSection?: ApiSectionEntry;
    figures: ApiFigureEntry[];
    tables: ApiTableEntry[];
    evidenceAssets: EvidenceAssetView[];
  } | null {
    const chunk = this.chunksById.get(chunkId);
    if (!chunk) return null;
    const parentSection = this.sectionsById.get(chunk.parentUnitId);
    const figures = chunk.figureIds
      .map((id) => this.figuresById.get(id))
      .filter((x): x is ApiFigureEntry => Boolean(x));
    const tables = chunk.tableIds
      .map((id) => this.tablesById.get(id))
      .filter((x): x is ApiTableEntry => Boolean(x));
    return {
      releaseId: this.manifest.releaseId,
      chunk,
      ...(parentSection ? { parentSection } : {}),
      figures,
      tables,
      evidenceAssets: this.collectChunkEvidence(chunk, parentSection),
    };
  }

  listTechnicalDomains(options: { domain?: string; limit?: number; offset?: number } = {}): {
    releaseId: string;
    total: number;
    domains: Array<{ domain: string; count: number }>;
    records: TechnicalRecord[];
  } {
    const all = options.domain
      ? (this.technicalByDomain.get(options.domain) ?? [])
      : this.bundle.technicalRecords;
    const offset = options.offset ?? 0;
    const limit = options.limit ?? 50;
    const domainSummary = [...this.technicalByDomain.entries()]
      .map(([domain, recs]) => ({ domain, count: recs.length }))
      .sort((a, b) => a.domain.localeCompare(b.domain));
    return {
      releaseId: this.manifest.releaseId,
      total: all.length,
      domains: domainSummary,
      records: all.slice(offset, offset + limit),
    };
  }

  getTechnicalDomain(domain: string, options: { limit?: number; offset?: number } = {}): {
    releaseId: string;
    domain: string;
    total: number;
    records: TechnicalRecord[];
  } | null {
    if (!this.technicalByDomain.has(domain)) return null;
    const all = this.technicalByDomain.get(domain)!;
    const offset = options.offset ?? 0;
    const limit = options.limit ?? 50;
    return {
      releaseId: this.manifest.releaseId,
      domain,
      total: all.length,
      records: all.slice(offset, offset + limit),
    };
  }

  getTechnicalRecord(recordId: string): TechnicalRecord | null {
    return this.technicalById.get(recordId) ?? null;
  }

  getPage(sourceId: string, physicalPage: number): {
    releaseId: string;
    page: ApiPageEntry;
    section?: ApiSectionEntry;
    figures: ApiFigureEntry[];
    tables: ApiTableEntry[];
  } | null {
    const page = this.pagesByKey.get(`${sourceId}:${physicalPage}`);
    if (!page) return null;
    const section = page.sectionId ? this.sectionsById.get(page.sectionId) : undefined;
    const figures = page.figureIds
      .map((id) => this.figuresById.get(id))
      .filter((x): x is ApiFigureEntry => Boolean(x));
    const tables = page.tableIds
      .map((id) => this.tablesById.get(id))
      .filter((x): x is ApiTableEntry => Boolean(x));
    return {
      releaseId: this.manifest.releaseId,
      page,
      ...(section ? { section } : {}),
      figures,
      tables,
    };
  }

  getFigure(figureId: string): {
    releaseId: string;
    figure: ApiFigureEntry;
    section?: ApiSectionEntry;
  } | null {
    const figure = this.figuresById.get(figureId);
    if (!figure) return null;
    const section = figure.sectionId ? this.sectionsById.get(figure.sectionId) : undefined;
    return {
      releaseId: this.manifest.releaseId,
      figure,
      ...(section ? { section } : {}),
    };
  }

  getTable(tableId: string): {
    releaseId: string;
    table: ApiTableEntry;
    referenceFigure?: ApiFigureEntry;
    section?: ApiSectionEntry;
  } | null {
    const table = this.tablesById.get(tableId);
    if (!table) return null;
    const referenceFigure = this.figuresById.get(table.visualReferenceFigureId);
    const section = table.sectionId ? this.sectionsById.get(table.sectionId) : undefined;
    return {
      releaseId: this.manifest.releaseId,
      table,
      ...(referenceFigure ? { referenceFigure } : {}),
      ...(section ? { section } : {}),
    };
  }

  search(request: SearchRequest): SearchResponse {
    const mode: SearchMode = request.mode ?? "hybrid";
    const limit = Math.min(50, Math.max(1, request.limit ?? 10));
    const offset = Math.max(0, request.offset ?? 0);
    const filters = request.filters ?? {};

    const searcher =
      mode === "sections"
        ? this.sectionSearcher
        : mode === "chunks"
          ? this.chunkSearcher
          : this.hybridSearcher;

    const rawOut = searcher.search(request.query, {
      mode,
      filters,
      limit,
      offset,
    });

    const results: SearchHit[] = rawOut.hits.map((h, i) =>
      this.hydrateHit(h, offset + i + 1, mode),
    );

    const topScore = results[0]?.retrieval.score ?? 0;
    const boundaryWarnings: string[] = [];
    const unrecognizedFilters = validateExplicitVariantFilters(filters);

    if (unrecognizedFilters.length > 0) {
      boundaryWarnings.push(
        `Filtros de variante no reconocidos o fuera de rango (${unrecognizedFilters
          .map((u) => `${u.field}=${u.value}`)
          .join(", ")}).`,
      );
    } else if (rawOut.totalMatches === 0) {
      boundaryWarnings.push(
        rawOut.hasIncompatibleOnlyMatches
          ? "No se encontraron coincidencias compatibles con los filtros de variante especificados."
          : "No se encontró evidencia documental en el índice para la consulta solicitada.",
      );
    } else if (topScore < WEAK_EVIDENCE_SCORE_THRESHOLD) {
      boundaryWarnings.push(
        `Coincidencia léxica débil (score máximo ${topScore.toFixed(2)}); verificar manualmente si el tema está cubierto en las fuentes indexadas.`,
      );
    }

    const first = results[0];
    if (first?.verification.verificationStatus === "unresolved_illegible") {
      boundaryWarnings.push(
        "El resultado principal contiene regiones marcadas como unresolved_illegible en el manual original; no interpolar valores ilegibles.",
      );
    }
    if (first?.verification.hasDiscrepancies || first?.discrepancies.length) {
      boundaryWarnings.push(
        "Se han detectado discrepancias documentales conocidas entre fuentes; revisar todas las posiciones atribuidas.",
      );
    }
    if (first?.applicability.unknownDimensions.length) {
      boundaryWarnings.push(
        `El resultado principal mantiene campos de aplicabilidad sin confirmar: ${first.applicability.unknownDimensions.join(", ")}.`,
      );
    }
    if (this.manifest.profile === "public") {
      boundaryWarnings.push(
        "Consulta ejecutada sobre el perfil public (excluye manuales originales private_only); algunas referencias bibliográficas solo contienen metadatos curados.",
      );
    }

    const evidenceStatus: SearchResponse["diagnostics"]["evidenceStatus"] =
      rawOut.totalMatches === 0 || topScore < WEAK_EVIDENCE_SCORE_THRESHOLD
        ? "weak_or_absent"
        : first &&
            (first.verification.hasDiscrepancies ||
              first.verification.hasUncertainties ||
              first.verification.verificationStatus === "disputed" ||
              first.verification.verificationStatus === "unresolved_illegible")
          ? "partial_or_disputed"
          : "sufficient";

    const nextOffset = offset + results.length < rawOut.totalMatches ? offset + results.length : null;

    return {
      releaseId: this.manifest.releaseId,
      profile: this.manifest.profile,
      query: request.query,
      mode,
      appliedFilters: filters,
      queryAnalysis: {
        baseTerms: rawOut.baseTerms,
        expandedTerms: rawOut.expandedTerms,
        appliedAliases: rawOut.appliedAliases,
        inferredVariantIntent: {
          models: rawOut.variantIntent.models,
          years: rawOut.variantIntent.years,
          ...(rawOut.variantIntent.generation ? { generation: rawOut.variantIntent.generation } : {}),
          engines: rawOut.variantIntent.engines,
          transmissions: rawOut.variantIntent.transmissions,
          markets: rawOut.variantIntent.markets,
        },
      },
      diagnostics: {
        evidenceStatus,
        totalMatches: rawOut.totalMatches,
        returnedCount: results.length,
        topScore,
        hasIncompatibleOnlyMatches: rawOut.hasIncompatibleOnlyMatches,
        boundaryWarnings,
      },
      pagination: {
        limit,
        offset,
        total: rawOut.totalMatches,
        hasMore: nextOffset !== null,
        nextOffset,
        nextCursor: nextOffset !== null ? String(nextOffset) : null,
      },
      results,
    };
  }

  /** Helper exposed for Phase 3/6 benchmark evaluation against prebuilt or live docs */
  getSearcherForMode(mode: SearchMode): InvertedBm25Searcher {
    if (mode === "sections") return this.sectionSearcher;
    if (mode === "chunks") return this.chunkSearcher;
    return this.hybridSearcher;
  }

  getRawIndexData(mode: SearchMode): PrecomputedIndexData {
    if (mode === "sections") return this.bundle.indices.sections;
    if (mode === "chunks") return this.bundle.indices.chunks ?? this.bundle.indices.hybrid;
    return this.bundle.indices.hybrid;
  }

  getRawChunkIndexData(): PrecomputedIndexData {
    return this.bundle.indices.chunks ?? this.bundle.indices.hybrid;
  }

  private resolveSiteUrl(urlOrPath: string | undefined): string | undefined {
    if (!urlOrPath) return undefined;
    if (/^https?:\/\//i.test(urlOrPath)) return urlOrPath;
    const base = this.manifest.urls.siteUrl.replace(/\/+$/, "");
    if (!base) return urlOrPath;
    return `${base}${urlOrPath.startsWith("/") ? "" : "/"}${urlOrPath}`;
  }

  private collectChunkEvidence(
    chunk: ApiChunkEntry,
    parentSection?: ApiSectionEntry,
  ): EvidenceAssetView[] {
    const out: EvidenceAssetView[] = [];
    const sectionUrl = this.resolveSiteUrl(parentSection?.webUrl ?? chunk.htmlUrl);

    for (const fid of chunk.figureIds) {
      const fig = this.figuresById.get(fid);
      if (!fig) continue;
      out.push({
        kind: "figure",
        id: fig.figureId,
        sourceId: fig.sourceId,
        physicalPage: fig.physicalPage,
        printedPage: fig.printedPage,
        webpUrl: fig.webAssetUrl,
        pngUrl: fig.masterAssetUrl,
        sectionUrl: this.resolveSiteUrl(fig.sectionWebUrl) ?? sectionUrl,
        publicationStatus: fig.publicationStatus,
      });
    }

    for (const tid of chunk.tableIds) {
      const tbl = this.tablesById.get(tid);
      if (!tbl) continue;
      out.push({
        kind: "table",
        id: tbl.tableId,
        sourceId: tbl.sourceId,
        physicalPage: tbl.physicalPage,
        printedPage: tbl.printedPage,
        webpUrl: tbl.visualFigureWebUrl,
        pngUrl: tbl.visualFigureMasterUrl,
        sectionUrl: this.resolveSiteUrl(tbl.sectionWebUrl) ?? sectionUrl,
        publicationStatus: tbl.publicationStatus,
      });
    }

    if (chunk.sourceId && chunk.physicalPages) {
      const maxPages = Math.min(chunk.physicalPages.end, chunk.physicalPages.start + 5);
      for (let p = chunk.physicalPages.start; p <= maxPages; p++) {
        const pg = this.pagesByKey.get(`${chunk.sourceId}:${p}`);
        if (!pg) continue;
        out.push({
          kind: "page",
          id: pg.pageId,
          sourceId: pg.sourceId,
          physicalPage: pg.physicalPage,
          printedPage: pg.printedPage,
          webpUrl: pg.pageWebUrl,
          pngUrl: pg.pageMasterUrl,
          sectionUrl: this.resolveSiteUrl(pg.sectionWebUrl) ?? sectionUrl,
          publicationStatus: pg.publicationStatus,
        });
      }
    }

    return out;
  }

  private hydrateHit(hit: ScoredIndexHit, rank: number, mode: SearchMode): SearchHit {
    const doc = hit.doc;
    const verificationStatus = doc.verificationStatus ?? "unverified";
    const extractionStatus = doc.extractionStatus;
    const reviewStatus = doc.reviewStatus ?? verificationStatus;

    if (doc.kind === "technical") {
      const rec = this.technicalById.get(doc.id)!;
      const units = [
        ...new Set(rec.values.map((v) => v.unit).filter((u): u is string => Boolean(u))),
      ];
      const evidenceAssets: EvidenceAssetView[] = rec.evidenceAssets.map((a) => {
        const prov = rec.provenance.find((p) => p.sourceId === a.sourceId);
        const printedPage =
          !prov || prov.printedPages === "unknown"
            ? "unknown"
            : `${prov.printedPages.start}-${prov.printedPages.end}`;
        if (a.kind === "override") {
          return {
            kind: a.kind,
            sourceId: a.sourceId,
            physicalPage: a.physicalPage,
            printedPage,
            ...(a.webUrl ? { overrideUrl: this.resolveSiteUrl(a.webUrl) } : {}),
            ...(a.sectionUrl ? { sectionUrl: this.resolveSiteUrl(a.sectionUrl) } : {}),
            publicationStatus: a.publicationStatus,
          };
        }
        return {
          kind: a.kind,
          sourceId: a.sourceId,
          physicalPage: a.physicalPage,
          printedPage,
          ...(a.webUrl ? { webpUrl: a.webUrl } : {}),
          ...(a.masterUrl ? { pngUrl: a.masterUrl } : {}),
          ...(a.sectionUrl ? { sectionUrl: this.resolveSiteUrl(a.sectionUrl) } : {}),
          publicationStatus: a.publicationStatus,
        };
      });
      const firstSectionUrl =
        evidenceAssets.find((e) => e.sectionUrl)?.sectionUrl ?? this.resolveSiteUrl(rec.webUrl);

      return {
        id: rec.recordId,
        kind: "technical",
        documentKind: "technical_record",
        title: rec.title,
        snippet: rec.summary,
        retrieval: {
          score: hit.score,
          bm25Score: hit.bm25Score,
          rank,
          matchedTerms: hit.matchedTerms,
          expandedTermsMatched: hit.expandedTermsMatched,
          variantScoreMultiplier: hit.assessment.scoreMultiplier,
        },
        verification: {
          ...(extractionStatus ? { extractionStatus } : {}),
          verificationStatus,
          reviewStatus,
          humanVerified: verificationStatus === "human_verified",
          hasDiscrepancies: rec.discrepancies.length > 0,
          hasUncertainties: rec.uncertainties.length > 0,
        },
        provenance: {
          sourceIds: doc.sourceIds,
          physicalPages: doc.physicalPages,
          printedPages: doc.printedPages,
          sectionUrl: firstSectionUrl,
          markdownUrl: this.resolveSiteUrl(rec.webUrl),
        },
        applicability: {
          declared: rec.applicability,
          variantScope: rec.variantScope,
          compatibilityStatus: hit.assessment.status,
          matchedDimensions: hit.assessment.matchedDimensions,
          unknownDimensions: hit.assessment.unknownDimensions,
          incompatibleReasons: hit.assessment.incompatibleReasons,
          notes: rec.applicability.notes,
        },
        originalUnits: units,
        discrepancies: rec.discrepancies.map((d) => ({
          topic: d.topic,
          positions: d.positions,
          resolutionNote: d.resolutionNote,
        })),
        uncertainties: rec.uncertainties,
        evidenceAssets,
        technicalData: rec,
      };
    }

    if (doc.kind === "chunk") {
      const chunk = this.chunksById.get(doc.id)!;
      const parentSection = this.sectionsById.get(chunk.parentUnitId);
      const evidenceAssets = this.collectChunkEvidence(chunk, parentSection);

      let pageHasIllegible = false;
      if (chunk.sourceId && chunk.physicalPages) {
        const end = Math.min(chunk.physicalPages.end, chunk.physicalPages.start + 10);
        for (let p = chunk.physicalPages.start; p <= end; p++) {
          const pg = this.pagesByKey.get(`${chunk.sourceId}:${p}`);
          if (
            pg &&
            (pg.verificationStatus === "unresolved_illegible" ||
              pg.extractionStatus === "illegible_or_damaged" ||
              pg.anomalies.some((an) => /illegible|corrupt|damaged|tear/i.test(an)))
          ) {
            pageHasIllegible = true;
            break;
          }
        }
      }

      return {
        id: chunk.chunkId,
        parentUnitId: chunk.parentUnitId,
        kind: "chunk",
        documentKind: chunk.documentKind,
        title: `${chunk.title} — ${chunk.sectionTitle}`,
        snippet: chunk.excerpt,
        retrieval: {
          score: hit.score,
          bm25Score: hit.bm25Score,
          rank,
          matchedTerms: hit.matchedTerms,
          expandedTermsMatched: hit.expandedTermsMatched,
          variantScoreMultiplier: hit.assessment.scoreMultiplier,
        },
        verification: {
          ...(chunk.extractionStatus ?? extractionStatus
            ? { extractionStatus: chunk.extractionStatus ?? extractionStatus }
            : {}),
          verificationStatus: chunk.verificationStatus ?? verificationStatus,
          reviewStatus: chunk.reviewStatus,
          humanVerified: (chunk.verificationStatus ?? verificationStatus) === "human_verified",
          hasDiscrepancies: chunk.discrepancies.length > 0 || doc.hasDiscrepancies,
          hasUncertainties:
            chunk.pendingQuestions.length > 0 || doc.hasUncertainties || pageHasIllegible,
        },
        provenance: {
          sourceIds: doc.sourceIds,
          physicalPages: chunk.physicalPages,
          printedPages: chunk.printedPages,
          sectionUrl: this.resolveSiteUrl(chunk.htmlUrl),
          markdownUrl: this.resolveSiteUrl(chunk.markdownUrl),
        },
        applicability: {
          declared: chunk.applicability,
          compatibilityStatus: hit.assessment.status,
          matchedDimensions: hit.assessment.matchedDimensions,
          unknownDimensions: hit.assessment.unknownDimensions,
          incompatibleReasons: hit.assessment.incompatibleReasons,
          notes: chunk.applicability.notes,
        },
        originalUnits: chunk.detectedUnits,
        discrepancies: chunk.discrepancies.map((d) => ({ topic: d })),
        uncertainties: chunk.pendingQuestions,
        evidenceAssets,
        chunkData: {
          corpusLayer: chunk.corpusLayer,
          headingPath: chunk.headingPath,
          chunkIndex: chunk.chunkIndex,
          chunkCount: chunk.chunkCount,
          tokenEstimate: chunk.tokenEstimate,
          containsTable: chunk.containsTable,
          containsProcedure: chunk.containsProcedure,
          bodyMarkdown: chunk.bodyMarkdown,
          figureIds: chunk.figureIds,
          tableIds: chunk.tableIds,
        },
      };
    }

    // Section hit
    const sec = this.sectionsById.get(doc.id)!;
    const evidenceAssets: EvidenceAssetView[] = [];
    for (const fid of sec.figureIds.slice(0, 6)) {
      const fig = this.figuresById.get(fid);
      if (fig) {
        evidenceAssets.push({
          kind: "figure",
          id: fig.figureId,
          sourceId: fig.sourceId,
          physicalPage: fig.physicalPage,
          printedPage: fig.printedPage,
          webpUrl: fig.webAssetUrl,
          pngUrl: fig.masterAssetUrl,
          sectionUrl: this.resolveSiteUrl(sec.webUrl),
          publicationStatus: fig.publicationStatus,
        });
      }
    }

    return {
      id: sec.id,
      kind: "section",
      documentKind: sec.kind,
      title: sec.title,
      snippet: sec.summary ?? sec.title,
      retrieval: {
        score: hit.score,
        bm25Score: hit.bm25Score,
        rank,
        matchedTerms: hit.matchedTerms,
        expandedTermsMatched: hit.expandedTermsMatched,
        variantScoreMultiplier: hit.assessment.scoreMultiplier,
      },
      verification: {
        ...(sec.extractionStatus ?? extractionStatus
          ? { extractionStatus: sec.extractionStatus ?? extractionStatus }
          : {}),
        verificationStatus: sec.verificationStatus ?? verificationStatus,
        reviewStatus: sec.reviewStatus,
        humanVerified: (sec.verificationStatus ?? verificationStatus) === "human_verified",
        hasDiscrepancies: sec.discrepancies.length > 0 || doc.hasDiscrepancies,
        hasUncertainties: sec.pendingQuestions.length > 0 || doc.hasUncertainties,
      },
      provenance: {
        sourceIds: doc.sourceIds,
        physicalPages: sec.physicalPages,
        printedPages: doc.printedPages,
        sectionUrl: this.resolveSiteUrl(sec.webUrl),
        markdownUrl: this.resolveSiteUrl(sec.markdownUrl),
      },
      applicability: {
        declared: sec.applicability,
        compatibilityStatus: hit.assessment.status,
        matchedDimensions: hit.assessment.matchedDimensions,
        unknownDimensions: hit.assessment.unknownDimensions,
        incompatibleReasons: hit.assessment.incompatibleReasons,
        notes: sec.applicability.notes,
      },
      originalUnits: [],
      discrepancies: sec.discrepancies.map((d) => ({ topic: d })),
      uncertainties: sec.pendingQuestions,
      evidenceAssets,
      sectionData: {
        hierarchy: sec.hierarchy,
        figureIds: sec.figureIds,
        tableIds: sec.tableIds,
      },
    };
  }
}
