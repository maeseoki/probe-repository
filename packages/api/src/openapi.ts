export interface OpenApiBuildOptions {
  serverUrl?: string;
  releaseId?: string;
  profile?: string;
}

export function buildOpenApiDocument(options: OpenApiBuildOptions = {}): Record<string, unknown> {
  const serverUrl = options.serverUrl ?? "https://api.probearchive.org";

  const errorSchemaRef = { $ref: "#/components/schemas/ApiErrorEnvelope" };
  const badRequest = {
    description: "Parámetros o filtros inválidos (validación estricta Zod)",
    content: { "application/json": { schema: errorSchemaRef } },
  };
  const unauthorized = {
    description: "Autenticación Bearer requerida o inválida",
    content: { "application/json": { schema: errorSchemaRef } },
  };
  const forbidden = {
    description: "Acceso denegado para perfil restringido (Cloudflare Access / loopback / origen)",
    content: { "application/json": { schema: errorSchemaRef } },
  };
  const notModified = {
    description: "Recurso sin cambios respecto al ETag asociado a la releaseId activa",
  };
  const notFound = {
    description: "Recurso documental no encontrado o excluido por el perfil activo",
    content: { "application/json": { schema: errorSchemaRef } },
  };
  const methodNotAllowed = {
    description: "Método HTTP no permitido (API estrictamente de solo lectura)",
    content: { "application/json": { schema: errorSchemaRef } },
  };
  const uriTooLong = {
    description: "Longitud de URL superior a 2048 bytes",
    content: { "application/json": { schema: errorSchemaRef } },
  };
  const rateLimited = {
    description: "Límite de peticiones excedido",
    headers: {
      "Retry-After": { schema: { type: "integer" } },
    },
    content: { "application/json": { schema: errorSchemaRef } },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "Probe Archive Documentary Retrieval API",
      version: "1.0.0",
      description:
        "API de recuperación de conocimiento técnico automotriz de solo lectura sobre releases documentales inmutables de Probe Archive (Ford Probe 2G 1993–1997 / Mazda MX-6 / 626). Separa estrictamente relevancia de búsqueda y verificación factual, preserva aplicabilidad desconocida y expone enlaces permanentes de sección y evidencias WebP/PNG.",
      license: {
        name: "MIT (código y síntesis curadas; los manuales originales mantienen sus restricciones editoriales)",
      },
      ...(options.releaseId
        ? { "x-probe-release-id": options.releaseId, "x-probe-profile": options.profile ?? "unknown" }
        : {}),
    },
    servers: [
      { url: serverUrl, description: "Probe Archive Retrieval API" },
      { url: "http://127.0.0.1:4380", description: "Local preview server" },
    ],
    tags: [
      { name: "Operations", description: "Estado operativo, manifiesto y contrato OpenAPI" },
      { name: "Retrieval", description: "Búsqueda léxica híbrida con discriminación de variantes" },
      { name: "TechnicalIndex", description: "Registros técnicos estructurados de 10 dominios" },
      { name: "DocumentaryUnits", description: "Fuentes, chunks semánticos, páginas, figuras y tablas" },
    ],
    security: [
      { BearerAuth: [] },
      { CloudflareAccessClientId: [], CloudflareAccessClientSecret: [] },
      { OriginSharedSecret: [] },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "Token Bearer para instancias protegidas con fuentes private_only.",
        },
        CloudflareAccessClientId: {
          type: "apiKey",
          in: "header",
          name: "CF-Access-Client-Id",
          description: "Service Token Client ID de Cloudflare Access (acompañado obligatoriamente de CF-Access-Client-Secret en modo cloudflare-access).",
        },
        CloudflareAccessClientSecret: {
          type: "apiKey",
          in: "header",
          name: "CF-Access-Client-Secret",
          description: "Service Token Client Secret de Cloudflare Access emparejado con CF-Access-Client-Id.",
        },
        OriginSharedSecret: {
          type: "apiKey",
          in: "header",
          name: "X-Probe-Origin-Secret",
          description: "Secreto compartido inyectado por el túnel/proxy autenticado tras validar la firma JWT de Cloudflare Access en edge (junto a CF-Access-Jwt-Assertion; el origen no realiza consultas JWKS externas).",
        },
      },
      schemas: {
        ApiErrorEnvelope: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message", "requestId"],
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                requestId: { type: "string" },
                releaseId: { type: "string" },
                details: {},
              },
            },
          },
        },
        Applicability: {
          type: "object",
          required: ["make", "model", "generation", "years", "engines", "transmissions", "markets"],
          properties: {
            make: { type: "string" },
            model: { type: "string" },
            generation: { type: "string" },
            years: {
              oneOf: [
                { type: "string", enum: ["unknown"] },
                {
                  type: "object",
                  required: ["from", "to"],
                  properties: {
                    from: { type: "integer" },
                    to: { type: "integer" },
                  },
                },
              ],
            },
            engines: { type: "array", items: { type: "string" } },
            transmissions: { type: "array", items: { type: "string" } },
            markets: { type: "array", items: { type: "string" } },
            notes: { type: "string" },
          },
        },
        VerificationBlock: {
          type: "object",
          required: [
            "verificationStatus",
            "reviewStatus",
            "humanVerified",
            "hasDiscrepancies",
            "hasUncertainties",
          ],
          properties: {
            extractionStatus: { type: "string" },
            verificationStatus: { type: "string" },
            reviewStatus: { type: "string" },
            humanVerified: { type: "boolean" },
            hasDiscrepancies: { type: "boolean" },
            hasUncertainties: { type: "boolean" },
          },
        },
        EvidenceAssetView: {
          type: "object",
          required: ["kind", "sourceId", "physicalPage", "printedPage", "publicationStatus"],
          properties: {
            kind: { type: "string", enum: ["page", "figure", "table", "override"] },
            id: { type: "string" },
            sourceId: { type: "string" },
            physicalPage: { type: "integer", minimum: 1 },
            printedPage: { type: "string" },
            webpUrl: { type: "string" },
            pngUrl: { type: "string" },
            overrideUrl: { type: "string" },
            sectionUrl: { type: "string" },
            publicationStatus: { type: "string" },
          },
        },
        SearchHit: {
          type: "object",
          required: [
            "id",
            "kind",
            "documentKind",
            "title",
            "snippet",
            "retrieval",
            "verification",
            "provenance",
            "applicability",
            "originalUnits",
            "discrepancies",
            "uncertainties",
            "evidenceAssets",
          ],
          properties: {
            id: { type: "string" },
            parentUnitId: { type: "string" },
            kind: { type: "string", enum: ["technical", "chunk", "section"] },
            documentKind: {
              type: "string",
              enum: ["technical_record", "corpus_section", "knowledge_topic", "project_doc"],
            },
            title: { type: "string" },
            snippet: { type: "string" },
            retrieval: {
              type: "object",
              description: "Puntuación puramente de relevancia de recuperación; no representa certeza factual ni verificación humana.",
              required: ["score", "bm25Score", "rank", "matchedTerms", "expandedTermsMatched", "variantScoreMultiplier"],
              properties: {
                score: { type: "number" },
                bm25Score: { type: "number" },
                rank: { type: "integer" },
                matchedTerms: { type: "array", items: { type: "string" } },
                expandedTermsMatched: { type: "array", items: { type: "string" } },
                variantScoreMultiplier: { type: "number" },
              },
            },
            verification: { $ref: "#/components/schemas/VerificationBlock" },
            provenance: {
              type: "object",
              properties: {
                sourceIds: { type: "array", items: { type: "string" } },
                physicalPages: {
                  type: "object",
                  properties: { start: { type: "integer" }, end: { type: "integer" } },
                },
                printedPages: {},
                sectionUrl: { type: "string" },
                markdownUrl: { type: "string" },
              },
            },
            applicability: {
              type: "object",
              properties: {
                declared: { $ref: "#/components/schemas/Applicability" },
                variantScope: { type: "string" },
                compatibilityStatus: {
                  type: "string",
                  enum: ["exact_exclusive", "compatible_shared", "unknown_applicability", "incompatible"],
                },
                matchedDimensions: { type: "array", items: { type: "string" } },
                unknownDimensions: { type: "array", items: { type: "string" } },
                incompatibleReasons: { type: "array", items: { type: "string" } },
                notes: { type: "string" },
              },
            },
            originalUnits: { type: "array", items: { type: "string" } },
            discrepancies: { type: "array", items: { type: "object" } },
            uncertainties: { type: "array", items: { type: "string" } },
            evidenceAssets: {
              type: "array",
              items: { $ref: "#/components/schemas/EvidenceAssetView" },
            },
            technicalData: { type: "object" },
            chunkData: { type: "object" },
            sectionData: { type: "object" },
          },
        },
        SearchPostBody: {
          type: "object",
          additionalProperties: false,
          properties: {
            q: { type: "string", minLength: 1, maxLength: 500 },
            query: { type: "string", minLength: 1, maxLength: 500 },
            mode: { type: "string", enum: ["hybrid", "technical", "chunks", "sections"], default: "hybrid" },
            filters: {
              type: "object",
              additionalProperties: false,
              properties: {
                source: { type: "string" },
                year: { type: "integer", minimum: 1988, maximum: 2005 },
                engine: { type: "string", maxLength: 48 },
                transmission: { type: "string", maxLength: 48 },
                market: { type: "string", maxLength: 48 },
                system: { type: "string", maxLength: 48 },
                domain: { type: "string" },
                language: { type: "string", enum: ["es", "en"] },
                documentKind: {
                  type: "string",
                  enum: ["technical_record", "corpus_section", "knowledge_topic", "project_doc"],
                },
                verificationStatus: {
                  type: "string",
                  enum: [
                    "unverified",
                    "agent_reviewed",
                    "multi_agent_cross_checked",
                    "disputed",
                    "human_verified",
                    "unresolved_illegible",
                  ],
                },
                includeUnknownVariants: { type: "boolean", default: true },
              },
            },
            limit: { type: "integer", minimum: 1, maximum: 50, default: 10 },
            offset: { type: "integer", minimum: 0, maximum: 1000 },
            cursor: {
              oneOf: [
                { type: "integer", minimum: 0, maximum: 1000 },
                { type: "string", pattern: "^[0-9]+$" },
              ],
            },
          },
        },
        SearchResponse: {
          type: "object",
          required: ["releaseId", "profile", "query", "mode", "appliedFilters", "queryAnalysis", "diagnostics", "pagination", "results"],
          properties: {
            releaseId: { type: "string" },
            profile: { type: "string" },
            query: { type: "string" },
            mode: { type: "string" },
            appliedFilters: { type: "object" },
            queryAnalysis: { type: "object" },
            diagnostics: {
              type: "object",
              required: ["evidenceStatus", "totalMatches", "returnedCount", "topScore", "hasIncompatibleOnlyMatches", "boundaryWarnings"],
              properties: {
                evidenceStatus: { type: "string", enum: ["sufficient", "partial_or_disputed", "weak_or_absent"] },
                totalMatches: { type: "integer" },
                returnedCount: { type: "integer" },
                topScore: { type: "number" },
                hasIncompatibleOnlyMatches: { type: "boolean" },
                boundaryWarnings: { type: "array", items: { type: "string" } },
              },
            },
            pagination: {
              type: "object",
              required: ["limit", "offset", "total", "hasMore", "nextOffset", "nextCursor"],
              properties: {
                limit: { type: "integer" },
                offset: { type: "integer" },
                total: { type: "integer" },
                hasMore: { type: "boolean" },
                nextOffset: { type: ["integer", "null"] },
                nextCursor: { type: ["string", "null"] },
              },
            },
            results: {
              type: "array",
              items: { $ref: "#/components/schemas/SearchHit" },
            },
          },
        },
      },
    },
    paths: {
      "/health": {
        get: {
          tags: ["Operations"],
          security: [],
          summary: "Comprobación de disponibilidad e identidad de la release cargada",
          responses: {
            "200": {
              description: "API operativa",
              content: { "application/json": { schema: { type: "object" } } },
            },
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/openapi.json": {
        get: {
          tags: ["Operations"],
          summary: "Especificación OpenAPI 3.1.0 en JSON",
          responses: {
            "200": {
              description: "Documento OpenAPI 3.1.0",
              content: { "application/json": { schema: { type: "object" } } },
            },
            "304": notModified,
            "401": unauthorized,
            "403": forbidden,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/manifest": {
        get: {
          tags: ["Operations"],
          summary: "Manifiesto de la release documental, hashes criptográficos, perfil activo y límites",
          responses: {
            "200": {
              description: "Manifiesto de la release documental",
              content: { "application/json": { schema: { type: "object" } } },
            },
            "304": notModified,
            "401": unauthorized,
            "403": forbidden,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/sources": {
        get: {
          tags: ["DocumentaryUnits"],
          summary: "Lista fuentes documentales habilitadas en el perfil activo",
          responses: {
            "200": { description: "Fuentes habilitadas", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "401": unauthorized,
            "403": forbidden,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/sources/{sourceId}": {
        get: {
          tags: ["DocumentaryUnits"],
          summary: "Detalle de fuente documental, aplicabilidad y secciones",
          parameters: [
            { name: "sourceId", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "Fuente documental", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "404": notFound,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/search": {
        get: {
          tags: ["Retrieval"],
          summary: "Búsqueda híbrida o filtrada sobre índice técnico, chunks semánticos y secciones",
          parameters: [
            { name: "q", in: "query", required: true, schema: { type: "string", minLength: 1, maxLength: 500 } },
            { name: "mode", in: "query", schema: { type: "string", enum: ["hybrid", "technical", "chunks", "sections"], default: "hybrid" } },
            { name: "source", in: "query", schema: { type: "string" } },
            { name: "year", in: "query", schema: { type: "integer", minimum: 1988, maximum: 2005 } },
            { name: "engine", in: "query", schema: { type: "string" } },
            { name: "transmission", in: "query", schema: { type: "string" } },
            { name: "market", in: "query", schema: { type: "string" } },
            { name: "system", in: "query", schema: { type: "string" } },
            { name: "domain", in: "query", schema: { type: "string" } },
            { name: "language", in: "query", schema: { type: "string", enum: ["es", "en"] } },
            { name: "documentKind", in: "query", schema: { type: "string", enum: ["technical_record", "corpus_section", "knowledge_topic", "project_doc"] } },
            { name: "verificationStatus", in: "query", schema: { type: "string" } },
            { name: "includeUnknownVariants", in: "query", schema: { type: "boolean", default: true } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 10 } },
            { name: "offset", in: "query", schema: { type: "integer", minimum: 0, maximum: 1000 } },
            { name: "cursor", in: "query", schema: { type: "integer", minimum: 0, maximum: 1000 } },
          ],
          responses: {
            "200": {
              description: "Resultados ordenados por relevancia de recuperación y estado factual separado",
              content: { "application/json": { schema: { $ref: "#/components/schemas/SearchResponse" } } },
            },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
        post: {
          tags: ["Retrieval"],
          summary: "Búsqueda de solo lectura mediante cuerpo JSON estructurado",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SearchPostBody" },
              },
            },
          },
          responses: {
            "200": {
              description: "Resultados de búsqueda",
              content: { "application/json": { schema: { $ref: "#/components/schemas/SearchResponse" } } },
            },
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "405": methodNotAllowed,
            "413": { description: "Payload JSON mayor de 16 KiB", content: { "application/json": { schema: errorSchemaRef } } },
            "414": uriTooLong,
            "415": { description: "Content-Type distinto de application/json", content: { "application/json": { schema: errorSchemaRef } } },
            "429": rateLimited,
          },
        },
      },
      "/v1/chunks/{chunkId}": {
        get: {
          tags: ["DocumentaryUnits"],
          summary: "Recupera un chunk semántico completo con cuerpo Markdown, sección y evidencias WebP/PNG",
          parameters: [{ name: "chunkId", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "Chunk semántico", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "404": notFound,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/technical": {
        get: {
          tags: ["TechnicalIndex"],
          summary: "Lista dominios técnicos y registros paginados",
          parameters: [
            { name: "domain", in: "query", schema: { type: "string" } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 50 } },
            { name: "offset", in: "query", schema: { type: "integer", minimum: 0, maximum: 1000, default: 0 } },
          ],
          responses: {
            "200": { description: "Índice técnico", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/technical/records/{recordId}": {
        get: {
          tags: ["TechnicalIndex"],
          summary: "Recupera un registro técnico estructurado por recordId",
          parameters: [{ name: "recordId", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "Registro técnico", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "404": notFound,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/technical/{domain}": {
        get: {
          tags: ["TechnicalIndex"],
          summary: "Lista registros estructurados de uno de los 10 dominios técnicos",
          parameters: [
            { name: "domain", in: "path", required: true, schema: { type: "string" } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 50 } },
            { name: "offset", in: "query", schema: { type: "integer", minimum: 0, maximum: 1000, default: 0 } },
          ],
          responses: {
            "200": { description: "Registros del dominio", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "404": notFound,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/pages/{sourceId}/{page}": {
        get: {
          tags: ["DocumentaryUnits"],
          summary: "Recupera metadatos de página física/impresa, figuras, tablas y URLs WebP/PNG",
          parameters: [
            { name: "sourceId", in: "path", required: true, schema: { type: "string" } },
            { name: "page", in: "path", required: true, schema: { type: "integer", minimum: 1 } },
          ],
          responses: {
            "200": { description: "Página documental", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "404": notFound,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/figures/{figureId}": {
        get: {
          tags: ["DocumentaryUnits"],
          summary: "Recupera metadatos de figura técnica y URLs visuales WebP y PNG sin pérdida",
          parameters: [{ name: "figureId", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "Figura documental", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "404": notFound,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
      "/v1/tables/{tableId}": {
        get: {
          tags: ["DocumentaryUnits"],
          summary: "Recupera tabla técnica estructurada (columnas, filas, unidades, calidad y referencia visual)",
          parameters: [{ name: "tableId", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "Tabla documental", content: { "application/json": { schema: { type: "object" } } } },
            "304": notModified,
            "400": badRequest,
            "401": unauthorized,
            "403": forbidden,
            "404": notFound,
            "405": methodNotAllowed,
            "414": uriTooLong,
            "429": rateLimited,
          },
        },
      },
    },
  };
}
