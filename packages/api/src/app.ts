import { ZodError } from "zod";
import {
  ProbeRetrievalService,
  validateExplicitVariantFilters,
  type SearchFilters,
} from "@probe/retrieval";
import {
  MAX_POST_BODY_BYTES,
  MAX_URL_LENGTH,
  PaginationParamsSchema,
  PathParamsValidators,
  SearchPostBodySchema,
  SearchQueryParamsSchema,
  TechnicalListQuerySchema,
  type ApiErrorEnvelope,
} from "./contracts.js";
import { emitStructuredLog, type LogRecord } from "./logger.js";
import { buildOpenApiDocument } from "./openapi.js";
import { SlidingWindowRateLimiter, type RateLimitConfig } from "./rate-limit.js";
import {
  authorizeApiRequest,
  containsPrototypePollutionKey,
  detectUnsafeUrlOrInput,
  fnv1aHex,
  resolveCorsHeaders,
  type SecurityPolicy,
} from "./security.js";

export interface ApiAppOptions {
  service: ProbeRetrievalService;
  securityPolicy: SecurityPolicy;
  rateLimit?: Partial<RateLimitConfig>;
  runtimeName?: string;
  serverUrl?: string;
  startedAtMs?: number;
  logSink?: (line: string) => void;
  getCpuUsageMs?: () => number | undefined;
  getMemoryUsageBytes?: () => { rss?: number; heapUsed?: number; external?: number } | undefined;
}

export interface ApiRequestContext {
  remoteAddress?: string;
}

function makeRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function decodeSegmentStrict(raw: string): string | null {
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded.includes("/") || decoded.includes("\\") || decoded.includes("\0") || decoded.includes("..")) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function queryParamsToRecord(searchParams: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of searchParams.entries()) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") {
      throw new Error("FORBIDDEN_PARAM_KEY");
    }
    out[k] = v;
  }
  return out;
}

function resolveSiteUrlHelper(siteUrl: string, pathOrUrl: string | undefined): string | undefined {
  if (!pathOrUrl) return undefined;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = siteUrl.replace(/\/+$/, "");
  if (!base) return pathOrUrl;
  return `${base}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

export function createApiApp(options: ApiAppOptions) {
  const { service, securityPolicy } = options;
  const manifest = service.getManifest();
  const hasRestricted = manifest.hasRestrictedSources;
  const startedAtMs = options.startedAtMs ?? Date.now();
  const runtimeName = options.runtimeName ?? "node-24";
  const rateLimiter = new SlidingWindowRateLimiter(options.rateLimit);
  const openApiDoc = buildOpenApiDocument({
    serverUrl: options.serverUrl ?? manifest.urls.apiUrl ?? "https://api.probearchive.org",
    releaseId: manifest.releaseId,
    profile: manifest.profile,
  });

  const baseSecurityHeaders = (requestId: string): Record<string, string> => ({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Request-Id": requestId,
    "X-Probe-Release-Id": manifest.releaseId,
    "X-Probe-Profile": manifest.profile,
    "X-Robots-Tag":
      manifest.indexingPolicy === "allow" && !hasRestricted
        ? "all"
        : "noindex, nofollow, noarchive",
  });

  const defaultCacheControl = (isSearchPost = false): string => {
    if (isSearchPost) return "no-store";
    if (hasRestricted) return "private, max-age=60, must-revalidate";
    return "public, max-age=300, stale-while-revalidate=600";
  };

  function makeEtag(canonicalKey: string): string {
    return `"${manifest.releaseId}-${manifest.bundleSha256.slice(0, 12)}-${fnv1aHex(canonicalKey)}"`;
  }

  function etagMatches(ifNoneMatch: string | null, currentEtag: string): boolean {
    if (!ifNoneMatch) return false;
    const trimmed = ifNoneMatch.trim();
    if (trimmed === "*") return true;
    return trimmed
      .split(",")
      .map((part) => part.trim().replace(/^W\//, ""))
      .includes(currentEtag.replace(/^W\//, ""));
  }

  function jsonResponse(
    body: unknown,
    status: number,
    headers: Record<string, string>,
    isHead: boolean,
  ): Response {
    const json = JSON.stringify(body);
    return new Response(isHead ? null : json, {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...headers,
      },
    });
  }

  function errorResponse(
    status: number,
    code: string,
    message: string,
    requestId: string,
    extraHeaders: Record<string, string>,
    isHead: boolean,
    details?: unknown,
  ): Response {
    const payload: ApiErrorEnvelope = {
      error: {
        code,
        message,
        requestId,
        releaseId: manifest.releaseId,
        ...(details !== undefined ? { details } : {}),
      },
    };
    return jsonResponse(
      payload,
      status,
      {
        ...extraHeaders,
        "Cache-Control": "no-store",
      },
      isHead,
    );
  }

  async function handleRequest(request: Request, ctx: ApiRequestContext = {}): Promise<Response> {
    const startMs = performance.now();
    const cpuStart = options.getCpuUsageMs?.();
    const requestId = makeRequestId();
    const method = request.method.toUpperCase();
    const isHead = method === "HEAD";

    const urlLen = request.url.length;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(request.url);
    } catch {
      return errorResponse(400, "INVALID_URL", "Malformed request URL.", requestId, baseSecurityHeaders(requestId), isHead);
    }

    const pathname = parsedUrl.pathname;
    const corsHeaders = resolveCorsHeaders(request, securityPolicy, hasRestricted);
    const commonHeaders = { ...baseSecurityHeaders(requestId), ...corsHeaders };
    const remoteIp = securityPolicy.trustProxyHeaders
      ? (request.headers.get("cf-connecting-ip") ??
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        ctx.remoteAddress ??
        "direct")
      : (ctx.remoteAddress ?? "direct");

    const logAndReturn = (res: Response, returnedCount?: number): Response => {
      const durationMs = Number((performance.now() - startMs).toFixed(2));
      const cpuEnd = options.getCpuUsageMs?.();
      const cpuMs =
        cpuStart !== undefined && cpuEnd !== undefined
          ? Number(Math.max(0, cpuEnd - cpuStart).toFixed(3))
          : undefined;
      const logRec: LogRecord = {
        ts: new Date().toISOString(),
        level: res.status >= 500 ? "error" : res.status >= 400 ? "warn" : "info",
        event: "http_request",
        requestId,
        releaseId: manifest.releaseId,
        method,
        path: pathname,
        status: res.status,
        durationMs,
        ...(cpuMs !== undefined ? { cpuMs } : {}),
        ...(returnedCount !== undefined ? { returnedCount } : {}),
        remoteIp,
      };
      emitStructuredLog(logRec, options.logSink);
      return res;
    };

    if (urlLen > MAX_URL_LENGTH) {
      return logAndReturn(
        errorResponse(414, "URI_TOO_LONG", `Request URL exceeds ${MAX_URL_LENGTH} bytes.`, requestId, commonHeaders, isHead),
      );
    }

    const unsafeUrlReason = detectUnsafeUrlOrInput(request.url);
    if (unsafeUrlReason) {
      return logAndReturn(
        errorResponse(400, "UNSAFE_INPUT", unsafeUrlReason, requestId, commonHeaders, isHead),
      );
    }

    // Handle CORS preflight OPTIONS cleanly
    if (method === "OPTIONS") {
      return logAndReturn(
        new Response(null, {
          status: 204,
          headers: {
            ...commonHeaders,
            Allow: pathname === "/v1/search" ? "GET, HEAD, POST, OPTIONS" : "GET, HEAD, OPTIONS",
            "Cache-Control": "no-store",
          },
        }),
      );
    }

    // Enforce strict read-only HTTP methods
    const isReadMethod = method === "GET" || method === "HEAD";
    const isSearchPost = method === "POST" && pathname === "/v1/search";
    if (!isReadMethod && !isSearchPost) {
      const allow = pathname === "/v1/search" ? "GET, HEAD, POST, OPTIONS" : "GET, HEAD, OPTIONS";
      return logAndReturn(
        errorResponse(
          405,
          "METHOD_NOT_ALLOWED",
          `HTTP method '${method}' is not allowed. This API is strictly read-only.`,
          requestId,
          { ...commonHeaders, Allow: allow },
          isHead,
        ),
      );
    }

    // Rate limiting
    const rate = rateLimiter.check(`${remoteIp}:${pathname === "/health" ? "health" : "api"}`);
    const rateHeaders: Record<string, string> = {
      ...commonHeaders,
      "RateLimit-Limit": String(rate.limit),
      "RateLimit-Remaining": String(rate.remaining),
      "RateLimit-Reset": String(rate.resetUnixSeconds),
    };
    if (!rate.allowed) {
      return logAndReturn(
        errorResponse(
          429,
          "RATE_LIMIT_EXCEEDED",
          "Too many requests. Please slow down and retry later.",
          requestId,
          { ...rateHeaders, "Retry-After": String(rate.retryAfterSeconds) },
          isHead,
        ),
      );
    }

    // Authorization check (private_only guard / loopback / bearer / CF Access)
    const auth = authorizeApiRequest(request, {
      pathname,
      hasRestrictedSources: hasRestricted,
      policy: securityPolicy,
      remoteAddress: ctx.remoteAddress,
    });
    if (!auth.ok) {
      const authHeaders: Record<string, string> =
        auth.status === 401 ? { ...rateHeaders, "WWW-Authenticate": 'Bearer realm="probe-archive"' } : rateHeaders;
      return logAndReturn(
        errorResponse(auth.status, auth.code, auth.message, requestId, authHeaders, isHead),
      );
    }

    // Conditional GET/HEAD ETag helper
    const respondWithCache = (
      body: unknown,
      canonicalCacheKey: string,
      opts: { cacheControl?: string; returnedCount?: number } = {},
    ): Response => {
      if (isSearchPost) {
        return logAndReturn(
          jsonResponse(
            body,
            200,
            {
              ...rateHeaders,
              "Cache-Control": "no-store",
            },
            isHead,
          ),
          opts.returnedCount,
        );
      }

      const etag = makeEtag(canonicalCacheKey);
      const cacheControl = opts.cacheControl ?? defaultCacheControl(false);
      if (etagMatches(request.headers.get("if-none-match"), etag)) {
        return logAndReturn(
          new Response(null, {
            status: 304,
            headers: {
              ...rateHeaders,
              ETag: etag,
              "Cache-Control": cacheControl,
            },
          }),
          0,
        );
      }
      return logAndReturn(
        jsonResponse(
          body,
          200,
          {
            ...rateHeaders,
            ETag: etag,
            "Cache-Control": cacheControl,
          },
          isHead,
        ),
        opts.returnedCount,
      );
    };

    try {
      // 1. GET /health
      if (pathname === "/health" && isReadMethod) {
        const healthAuth = authorizeApiRequest(request, {
          pathname: "/v1/manifest",
          hasRestrictedSources: hasRestricted,
          policy: securityPolicy,
          remoteAddress: ctx.remoteAddress,
        });
        if (!healthAuth.ok) {
          return logAndReturn(
            jsonResponse(
              {
                status: "ok",
                releaseId: manifest.releaseId,
              },
              200,
              { ...rateHeaders, "Cache-Control": "no-store" },
              isHead,
            ),
          );
        }
        const health = service.getHealth();
        return logAndReturn(
          jsonResponse(
            {
              ...health,
              runtime: runtimeName,
              uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
              accessMode: securityPolicy.accessMode,
              ...(options.getMemoryUsageBytes ? { memoryBytes: options.getMemoryUsageBytes() } : {}),
            },
            200,
            { ...rateHeaders, "Cache-Control": "no-store" },
            isHead,
          ),
        );
      }

      // 2. GET /v1/openapi.json
      if (pathname === "/v1/openapi.json" && isReadMethod) {
        return respondWithCache(openApiDoc, `openapi:${parsedUrl.pathname}`);
      }

      // 3. GET /v1/manifest
      if (pathname === "/v1/manifest" && isReadMethod) {
        return respondWithCache(
          {
            ...manifest,
            apiVersion: "v1",
            supportedSearchModes: ["hybrid", "technical", "chunks", "sections"],
            supportedFilters: [
              "source",
              "year",
              "engine",
              "transmission",
              "market",
              "system",
              "domain",
              "language",
              "documentKind",
              "verificationStatus",
              "includeUnknownVariants",
            ],
            endpoints: [
              "/health",
              "/v1/openapi.json",
              "/v1/manifest",
              "/v1/sources",
              "/v1/sources/:sourceId",
              "/v1/search",
              "/v1/chunks/:chunkId",
              "/v1/technical",
              "/v1/technical/:domain",
              "/v1/technical/records/:recordId",
              "/v1/pages/:sourceId/:page",
              "/v1/figures/:figureId",
              "/v1/tables/:tableId",
            ],
          },
          `manifest:${manifest.releaseId}`,
        );
      }

      // 4. GET /v1/sources
      if (pathname === "/v1/sources" && isReadMethod) {
        const res = service.listSources();
        const enriched = {
          ...res,
          sources: res.sources.map((s) => ({
            ...s,
            ...(s.webUrl ? { sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, s.webUrl) } : {}),
          })),
        };
        return respondWithCache(enriched, "sources:list", { returnedCount: res.sources.length });
      }

      // 5. GET /v1/sources/:sourceId
      const sourceMatch = pathname.match(/^\/v1\/sources\/([^/]+)$/);
      if (sourceMatch && isReadMethod) {
        const rawSource = decodeSegmentStrict(sourceMatch[1]!);
        if (!rawSource) {
          return logAndReturn(
            errorResponse(400, "INVALID_PATH_PARAM", "Invalid sourceId path encoding.", requestId, rateHeaders, isHead),
          );
        }
        const sourceId = PathParamsValidators.sourceId.parse(rawSource);
        const found = service.getSource(sourceId);
        if (!found) {
          return logAndReturn(
            errorResponse(404, "SOURCE_NOT_FOUND", `Source '${sourceId}' not found or excluded by active profile '${manifest.profile}'.`, requestId, rateHeaders, isHead),
          );
        }
        return respondWithCache(
          {
            ...found,
            source: {
              ...found.source,
              ...(found.source.webUrl
                ? { sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.source.webUrl) }
                : {}),
            },
            sections: found.sections.map((s) => ({
              ...s,
              sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, s.webUrl),
              markdownUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, s.markdownUrl),
            })),
          },
          `source:${sourceId}`,
          { returnedCount: found.sections.length },
        );
      }

      // 6. GET /v1/search & POST /v1/search
      if (pathname === "/v1/search") {
        if (method === "POST") {
          const contentType = request.headers.get("content-type") ?? "";
          if (!/^application\/json\b/i.test(contentType)) {
            return logAndReturn(
              errorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "POST /v1/search requires Content-Type: application/json.", requestId, rateHeaders, isHead),
            );
          }
          const contentLengthHeader = request.headers.get("content-length");
          if (contentLengthHeader) {
            const declaredBytes = Number.parseInt(contentLengthHeader, 10);
            if (!Number.isNaN(declaredBytes) && declaredBytes > MAX_POST_BODY_BYTES) {
              return logAndReturn(
                errorResponse(413, "PAYLOAD_TOO_LARGE", `Request body exceeds ${MAX_POST_BODY_BYTES} bytes.`, requestId, rateHeaders, isHead),
              );
            }
          }
          const rawBuf = await request.arrayBuffer();
          if (rawBuf.byteLength > MAX_POST_BODY_BYTES) {
            return logAndReturn(
              errorResponse(413, "PAYLOAD_TOO_LARGE", `Request body exceeds ${MAX_POST_BODY_BYTES} bytes.`, requestId, rateHeaders, isHead),
            );
          }
          let parsedJson: unknown;
          try {
            parsedJson = JSON.parse(new TextDecoder().decode(rawBuf));
          } catch {
            return logAndReturn(
              errorResponse(400, "INVALID_JSON", "Malformed JSON body in POST /v1/search.", requestId, rateHeaders, isHead),
            );
          }
          if (containsPrototypePollutionKey(parsedJson)) {
            return logAndReturn(
              errorResponse(400, "UNSAFE_INPUT", "Forbidden prototype-pollution key detected in JSON body.", requestId, rateHeaders, isHead),
            );
          }
          const body = SearchPostBodySchema.parse(parsedJson);
          if (body.offset !== undefined && body.cursor !== undefined && body.offset !== body.cursor) {
            return logAndReturn(
              errorResponse(400, "CONFLICTING_PAGINATION", "Provide either 'offset' or 'cursor', not conflicting values.", requestId, rateHeaders, isHead),
            );
          }
          const postFilterIssues = validateExplicitVariantFilters(body.filters);
          if (postFilterIssues.length > 0) {
            return logAndReturn(
              errorResponse(
                400,
                "INVALID_FILTER_VALUE",
                `Unrecognized variant filter value: ${postFilterIssues.map((i) => `${i.field}='${i.value}'`).join(", ")}.`,
                requestId,
                rateHeaders,
                isHead,
                postFilterIssues,
              ),
            );
          }
          const queryText = (body.q ?? body.query)!;
          const res = service.search({
            query: queryText,
            mode: body.mode,
            filters: body.filters,
            limit: body.limit,
            offset: body.offset ?? body.cursor ?? 0,
          });
          return respondWithCache(res, `search:post`, { returnedCount: res.results.length });
        }

        const rawParams = queryParamsToRecord(parsedUrl.searchParams);
        const qp = SearchQueryParamsSchema.parse(rawParams);
        if (qp.offset !== undefined && qp.cursor !== undefined && qp.offset !== qp.cursor) {
          return logAndReturn(
            errorResponse(400, "CONFLICTING_PAGINATION", "Provide either 'offset' or 'cursor', not conflicting values.", requestId, rateHeaders, isHead),
          );
        }
        const filters: SearchFilters = {
          ...(qp.source ? { source: qp.source } : {}),
          ...(qp.year !== undefined ? { year: qp.year } : {}),
          ...(qp.engine ? { engine: qp.engine } : {}),
          ...(qp.transmission ? { transmission: qp.transmission } : {}),
          ...(qp.market ? { market: qp.market } : {}),
          ...(qp.system ? { system: qp.system } : {}),
          ...(qp.domain ? { domain: qp.domain } : {}),
          ...(qp.language ? { language: qp.language } : {}),
          ...(qp.documentKind ? { documentKind: qp.documentKind } : {}),
          ...(qp.verificationStatus ? { verificationStatus: qp.verificationStatus } : {}),
          includeUnknownVariants: qp.includeUnknownVariants,
        };
        const getFilterIssues = validateExplicitVariantFilters(filters);
        if (getFilterIssues.length > 0) {
          return logAndReturn(
            errorResponse(
              400,
              "INVALID_FILTER_VALUE",
              `Unrecognized variant filter value: ${getFilterIssues.map((i) => `${i.field}='${i.value}'`).join(", ")}.`,
              requestId,
              rateHeaders,
              isHead,
              getFilterIssues,
            ),
          );
        }
        const offset = qp.offset ?? qp.cursor ?? 0;
        const res = service.search({
          query: qp.q,
          mode: qp.mode,
          filters,
          limit: qp.limit,
          offset,
        });
        return respondWithCache(res, `search:${parsedUrl.searchParams.toString()}`, {
          returnedCount: res.results.length,
        });
      }

      // 7. GET /v1/chunks/:chunkId
      const chunkMatch = pathname.match(/^\/v1\/chunks\/([^/]+)$/);
      if (chunkMatch && isReadMethod) {
        const rawId = decodeSegmentStrict(chunkMatch[1]!);
        if (!rawId) {
          return logAndReturn(
            errorResponse(400, "INVALID_PATH_PARAM", "Invalid chunkId encoding.", requestId, rateHeaders, isHead),
          );
        }
        const chunkId = PathParamsValidators.chunkId.parse(rawId);
        const found = service.getChunk(chunkId);
        if (!found) {
          return logAndReturn(
            errorResponse(404, "CHUNK_NOT_FOUND", `Chunk '${chunkId}' not found or excluded by active profile '${manifest.profile}'.`, requestId, rateHeaders, isHead),
          );
        }
        const verStatus = found.chunk.verificationStatus ?? "unverified";
        return respondWithCache(
          {
            releaseId: found.releaseId,
            chunk: {
              ...found.chunk,
              sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.chunk.htmlUrl),
              markdownUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.chunk.markdownUrl),
            },
            verification: {
              ...(found.chunk.extractionStatus ? { extractionStatus: found.chunk.extractionStatus } : {}),
              verificationStatus: verStatus,
              reviewStatus: found.chunk.reviewStatus,
              humanVerified: verStatus === "human_verified",
              hasDiscrepancies: found.chunk.discrepancies.length > 0,
              hasUncertainties: found.chunk.pendingQuestions.length > 0,
            },
            originalUnits: found.chunk.detectedUnits,
            ...(found.parentSection
              ? {
                  parentSection: {
                    ...found.parentSection,
                    sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.parentSection.webUrl),
                  },
                }
              : {}),
            figures: found.figures,
            tables: found.tables,
            evidenceAssets: found.evidenceAssets,
          },
          `chunk:${chunkId}`,
          { returnedCount: 1 },
        );
      }

      // 8. GET /v1/technical
      if (pathname === "/v1/technical" && isReadMethod) {
        const qp = TechnicalListQuerySchema.parse(queryParamsToRecord(parsedUrl.searchParams));
        const res = service.listTechnicalDomains({
          domain: qp.domain,
          limit: qp.limit,
          offset: qp.offset,
        });
        const nextOffset =
          qp.offset + res.records.length < res.total ? qp.offset + res.records.length : null;
        return respondWithCache(
          {
            ...res,
            pagination: {
              limit: qp.limit,
              offset: qp.offset,
              total: res.total,
              hasMore: nextOffset !== null,
              nextOffset,
            },
            records: res.records.map((r) => ({
              ...r,
              sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, r.webUrl),
            })),
          },
          `technical:list:${parsedUrl.searchParams.toString()}`,
          { returnedCount: res.records.length },
        );
      }

      // 9. GET /v1/technical/records/:recordId (must run BEFORE /v1/technical/:domain)
      const techRecordMatch = pathname.match(/^\/v1\/technical\/records\/([^/]+)$/);
      if (techRecordMatch && isReadMethod) {
        const rawId = decodeSegmentStrict(techRecordMatch[1]!);
        if (!rawId) {
          return logAndReturn(
            errorResponse(400, "INVALID_PATH_PARAM", "Invalid recordId encoding.", requestId, rateHeaders, isHead),
          );
        }
        const recordId = PathParamsValidators.recordId.parse(rawId);
        const rec = service.getTechnicalRecord(recordId);
        if (!rec) {
          return logAndReturn(
            errorResponse(404, "TECHNICAL_RECORD_NOT_FOUND", `Technical record '${recordId}' not found or excluded by active profile.`, requestId, rateHeaders, isHead),
          );
        }
        return respondWithCache(
          {
            releaseId: manifest.releaseId,
            verification: {
              verificationStatus: rec.verificationStatus,
              humanVerified: rec.verificationStatus === "human_verified",
              hasDiscrepancies: rec.discrepancies.length > 0,
              hasUncertainties: rec.uncertainties.length > 0,
            },
            originalUnits: [
              ...new Set(rec.values.map((v) => v.unit).filter((u): u is string => Boolean(u))),
            ],
            record: {
              ...rec,
              sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, rec.webUrl),
              evidenceAssets: rec.evidenceAssets.map((a) => ({
                ...a,
                ...(a.sectionUrl ? { sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, a.sectionUrl) } : {}),
              })),
            },
          },
          `technical:record:${recordId}`,
          { returnedCount: 1 },
        );
      }

      // 10. GET /v1/technical/:domain
      const techDomainMatch = pathname.match(/^\/v1\/technical\/([^/]+)$/);
      if (techDomainMatch && isReadMethod) {
        const rawDomain = decodeSegmentStrict(techDomainMatch[1]!);
        if (!rawDomain) {
          return logAndReturn(
            errorResponse(400, "INVALID_PATH_PARAM", "Invalid domain encoding.", requestId, rateHeaders, isHead),
          );
        }
        const domain = PathParamsValidators.domain.parse(rawDomain);
        const qp = PaginationParamsSchema.parse(queryParamsToRecord(parsedUrl.searchParams));
        const res = service.getTechnicalDomain(domain, { limit: qp.limit, offset: qp.offset });
        if (!res) {
          return logAndReturn(
            errorResponse(404, "DOMAIN_NOT_FOUND", `No records for technical domain '${domain}'.`, requestId, rateHeaders, isHead),
          );
        }
        const nextOffset =
          qp.offset + res.records.length < res.total ? qp.offset + res.records.length : null;
        return respondWithCache(
          {
            ...res,
            pagination: {
              limit: qp.limit,
              offset: qp.offset,
              total: res.total,
              hasMore: nextOffset !== null,
              nextOffset,
            },
            records: res.records.map((r) => ({
              ...r,
              sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, r.webUrl),
            })),
          },
          `technical:domain:${domain}:${qp.limit}:${qp.offset}`,
          { returnedCount: res.records.length },
        );
      }

      // 11. GET /v1/pages/:sourceId/:page
      const pageMatch = pathname.match(/^\/v1\/pages\/([^/]+)\/([^/]+)$/);
      if (pageMatch && isReadMethod) {
        const rawSource = decodeSegmentStrict(pageMatch[1]!);
        const rawPage = decodeSegmentStrict(pageMatch[2]!);
        if (!rawSource || !rawPage) {
          return logAndReturn(
            errorResponse(400, "INVALID_PATH_PARAM", "Invalid sourceId or page parameter.", requestId, rateHeaders, isHead),
          );
        }
        const sourceId = PathParamsValidators.sourceId.parse(rawSource);
        const pageNum = PathParamsValidators.physicalPage.parse(rawPage);
        const found = service.getPage(sourceId, pageNum);
        if (!found) {
          return logAndReturn(
            errorResponse(404, "PAGE_NOT_FOUND", `Page '${sourceId}:${pageNum}' not found or excluded by active profile '${manifest.profile}'.`, requestId, rateHeaders, isHead),
          );
        }
        const verStatus = found.page.verificationStatus ?? "unverified";
        return respondWithCache(
          {
            releaseId: found.releaseId,
            verification: {
              ...(found.page.extractionStatus ? { extractionStatus: found.page.extractionStatus } : {}),
              verificationStatus: verStatus,
              reviewStatus: found.page.reviewStatus,
              humanVerified: verStatus === "human_verified",
            },
            page: {
              ...found.page,
              sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.page.sectionWebUrl),
              markdownSectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.page.markdownSectionUrl),
            },
            ...(found.section
              ? {
                  section: {
                    ...found.section,
                    sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.section.webUrl),
                  },
                }
              : {}),
            figures: found.figures,
            tables: found.tables,
          },
          `page:${sourceId}:${pageNum}`,
          { returnedCount: 1 },
        );
      }

      // 12. GET /v1/figures/:figureId
      const figMatch = pathname.match(/^\/v1\/figures\/([^/]+)$/);
      if (figMatch && isReadMethod) {
        const rawId = decodeSegmentStrict(figMatch[1]!);
        if (!rawId) {
          return logAndReturn(
            errorResponse(400, "INVALID_PATH_PARAM", "Invalid figureId encoding.", requestId, rateHeaders, isHead),
          );
        }
        const figureId = PathParamsValidators.figureId.parse(rawId);
        const found = service.getFigure(figureId);
        if (!found) {
          return logAndReturn(
            errorResponse(404, "FIGURE_NOT_FOUND", `Figure '${figureId}' not found or excluded by active profile '${manifest.profile}'.`, requestId, rateHeaders, isHead),
          );
        }
        const verStatus = found.figure.verificationStatus ?? "unverified";
        return respondWithCache(
          {
            releaseId: found.releaseId,
            verification: {
              ...(found.figure.extractionStatus ? { extractionStatus: found.figure.extractionStatus } : {}),
              verificationStatus: verStatus,
              reviewStatus: found.figure.legibilityReview,
              humanVerified: verStatus === "human_verified",
            },
            figure: {
              ...found.figure,
              sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.figure.sectionWebUrl),
              markdownSectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.figure.markdownSectionUrl),
            },
            ...(found.section
              ? {
                  section: {
                    ...found.section,
                    sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.section.webUrl),
                  },
                }
              : {}),
          },
          `figure:${figureId}`,
          { returnedCount: 1 },
        );
      }

      // 13. GET /v1/tables/:tableId
      const tblMatch = pathname.match(/^\/v1\/tables\/([^/]+)$/);
      if (tblMatch && isReadMethod) {
        const rawId = decodeSegmentStrict(tblMatch[1]!);
        if (!rawId) {
          return logAndReturn(
            errorResponse(400, "INVALID_PATH_PARAM", "Invalid tableId encoding.", requestId, rateHeaders, isHead),
          );
        }
        const tableId = PathParamsValidators.tableId.parse(rawId);
        const found = service.getTable(tableId);
        if (!found) {
          return logAndReturn(
            errorResponse(404, "TABLE_NOT_FOUND", `Table '${tableId}' not found or excluded by active profile '${manifest.profile}'.`, requestId, rateHeaders, isHead),
          );
        }
        const verStatus = found.table.verificationStatus ?? "unverified";
        return respondWithCache(
          {
            releaseId: found.releaseId,
            verification: {
              ...(found.table.extractionStatus ? { extractionStatus: found.table.extractionStatus } : {}),
              verificationStatus: verStatus,
              reviewStatus: found.table.reviewStatus,
              reconstructionQuality: found.table.reconstructionQuality,
              humanVerified: verStatus === "human_verified",
            },
            originalUnits: found.table.units,
            table: {
              ...found.table,
              sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.table.sectionWebUrl),
              markdownSectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.table.markdownSectionUrl),
            },
            ...(found.referenceFigure ? { referenceFigure: found.referenceFigure } : {}),
            ...(found.section
              ? {
                  section: {
                    ...found.section,
                    sectionUrl: resolveSiteUrlHelper(manifest.urls.siteUrl, found.section.webUrl),
                  },
                }
              : {}),
          },
          `table:${tableId}`,
          { returnedCount: 1 },
        );
      }

      return logAndReturn(
        errorResponse(404, "ENDPOINT_NOT_FOUND", `Route '${pathname}' does not exist.`, requestId, rateHeaders, isHead),
      );
    } catch (err) {
      if (err instanceof ZodError) {
        return logAndReturn(
          errorResponse(
            400,
            "VALIDATION_ERROR",
            "Request failed strict parameter validation.",
            requestId,
            rateHeaders,
            isHead,
            err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
          ),
        );
      }
      if (err instanceof Error && err.message === "FORBIDDEN_PARAM_KEY") {
        return logAndReturn(
          errorResponse(400, "UNSAFE_INPUT", "Forbidden query parameter key.", requestId, rateHeaders, isHead),
        );
      }
      return logAndReturn(
        errorResponse(
          500,
          "INTERNAL_ERROR",
          "Unexpected internal error processing retrieval request.",
          requestId,
          rateHeaders,
          isHead,
        ),
      );
    }
  }

  return {
    handleRequest,
    openApiDoc,
    service,
  };
}
