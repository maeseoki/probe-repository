# Arquitectura de la API de Recuperación (`@probe/retrieval` + `@probe/api`) y Preparación para Fase 7 (MCP)

Este documento describe el diseño técnico, contrato HTTP `/v1`, seguridad, sincronización por `releaseId` y la frontera limpia hacia el futuro servidor MCP (**Fase 7 — todavía no implementado**).

---

## 1. Arquitectura Desacoplada en Capas

La lógica de recuperación y el transporte HTTP están estrictamente separados respecto al pipeline de ingesta y al sitio estático:

```text
workspace/releases/<releaseId>/ (inmutable: web/ + media-stage/ + release-manifest.json)
        │  [+ build-time corpus/<sourceId>/{figures,tables}/ para recortes/tablas en perfil complete]
        ▼  Build-time (`pnpm probe release build-api-bundle --release-id <id>`)
workspace/api-bundles/<releaseId>/
  ├── retrieval-bundle.json (.gz + .sha256)   # Índice invertido BM25 precalculado + chunks + técnico + tablas
  └── retrieval-bundle-manifest.json          # Contrato schemas/v1/retrieval-bundle-manifest.schema.json
        │
        │  Runtime solo lectura (`PROBE_API_BUNDLE_PATH`)
        ▼
@probe/retrieval (`ProbeRetrievalService`, puro ESM sin node:fs ni BD externa)
        ├──► @probe/api (`createApiApp` Web Fetch -> Node.js 24 server.ts / Docker Coolify / Worker adapter)
        ├──► @probe/pipeline (`pnpm probe eval-queries` — una única implementación de ranking)
        └──► [Fase 7 futura] `@probe/mcp` (invocación directa in-process o vía REST `/v1`)
```

### Principios cumplidos
- **Separación build-time vs runtime**: todo el parseo de Markdown (`parseMarkdownUnit`), fusión de recortes/tablas desde `corpus/` (solo en build-time para `complete`), normalización y construcción de listas de posteo BM25 (`59.145` términos, `322.062` posteos) se precalcula una sola vez durante `buildReleaseApiBundle`.
- **Fuente única de verdad en ranking**: `pnpm probe eval-queries` ([`packages/pipeline/src/query-eval/index.ts`](../packages/pipeline/src/query-eval/index.ts)) y los endpoints HTTP `/v1/search` llaman al mismo `InvertedBm25Searcher` y `assessApplicability` de [`@probe/retrieval`](../packages/retrieval/src/index.ts).
- **Cero duplicación de medios ni corpus en producción**: el contenedor API únicamente monta `retrieval-bundle.json.gz` (~3,46 MiB comprimidos / 24,99 MiB sin comprimir), sin PDFs originales (`584 MiB`), sin `corpus/` (`3,58 GiB`) y sin duplicar los `2,66 GB` de activos en R2 (`media.probearchive.org`).

---

## 2. Separación Ortogonal: Relevancia vs Verificación Factual y Aplicabilidad

Ninguna respuesta de `@probe/retrieval` ni de `@probe/api` confunde relevancia léxica con certeza técnica ni con verificación humana (`AGENTS.md` §2.4):

- **`retrieval`**: `{ score, bm25Score, rank, matchedTerms, expandedTermsMatched, variantScoreMultiplier }`. Mide exclusivamente coincidencia BM25 (incluyendo expansión bilingüe ES↔EN general de automoción) modulada por especificidad de variante.
- **`verification`**: `{ extractionStatus, verificationStatus, reviewStatus, humanVerified, hasDiscrepancies, hasUncertainties }`. El campo `humanVerified` es estrictamente `verificationStatus === "human_verified"` (`false` mientras no exista firma humana explícita).
- **`applicability`**: conserva explícitamente `declared`, `variantScope`, `compatibilityStatus` (`exact_exclusive` | `compatible_shared` | `unknown_applicability` | `incompatible`), `matchedDimensions`, **`unknownDimensions`** e `incompatibleReasons`. Un campo `"unknown"` nunca se rellena ni se oculta silenciosamente.
- **`diagnostics`**: ante consultas sin evidencia suficiente o páginas con regiones `unresolved_illegible`, devuelve `evidenceStatus: "weak_or_absent"` o `"partial_or_disputed"` junto con `boundaryWarnings[]` explícitos.

---

## 3. Contrato HTTP `/v1` y Especificación OpenAPI

La especificación canónica **OpenAPI 3.1.0** se genera de forma determinista mediante `pnpm api:openapi` en [`docs/openapi/v1.openapi.json`](./openapi/v1.openapi.json) y se sirve en tiempo real en `GET /v1/openapi.json`.

| Método / Ruta | Propósito |
| :--- | :--- |
| `GET /health` | Liveness mínimo (`{ status, releaseId }`) sin autenticar bajo políticas restringidas; telemetría completa (`profile`, `bundleSha256`, `accessMode`, conteos, memoria y `uptimeSeconds`) cuando está autenticado |
| `GET /v1/openapi.json` | Documento OpenAPI 3.1.0 |
| `GET /v1/manifest` | `RetrievalBundleManifest`, hashes vinculados a web/medios y filtros soportados |
| `GET /v1/sources` | Fuentes documentales habilitadas según perfil activo |
| `GET /v1/sources/:sourceId` | Detalle de fuente, aplicabilidad, conteos y secciones |
| `GET /v1/search` · `POST /v1/search` | Búsqueda híbrida/filtrada (`q`, `mode`, `source`, `year`, `engine`, `transmission`, `market`, `system`, `domain`, `language`, `documentKind`, `verificationStatus`, `includeUnknownVariants`, `limit <= 50`, `offset`/`cursor`) |
| `GET /v1/chunks/:chunkId` | Chunk semántico completo (`bodyMarkdown`, sección padre, figuras, tablas, evidencias WebP/PNG y unidades) |
| `GET /v1/technical` | Resumen de los 10 dominios técnicos y lista paginada |
| `GET /v1/technical/:domain` | Registros estructurados de un dominio concreto (`obd1_dtc`, `tightening_torque`, etc.) |
| `GET /v1/technical/records/:recordId` | Detalle individual de un `TechnicalRecord` con discrepancias y evidencias |
| `GET /v1/pages/:sourceId/:page` | Página física/impresa, estado OCR, anomalías y enlaces WebP/PNG |
| `GET /v1/figures/:figureId` | Figura técnica con recorte (`crop`) y URLs `webAssetUrl` (WebP) y `masterAssetUrl` (PNG sin pérdida) |
| `GET /v1/tables/:tableId` | Tabla técnica estructurada (`columns`, `rows`, `units`, `reconstructionQuality`, `qualityMetrics`) y figura visual |

---

## 4. Reproducibilidad, Sincronización Web/API y Seguridad

1. **Inmutabilidad por `releaseId`**:
   - Todo bundle guarda `webArtifactsHash`, `mediaArtifactsHash`, `gitCommitSha`, `contractVersions` y `bundleSha256` (SHA-256 canónico del payload de recuperación sin los metadatos envolventes de `manifest`, mientras que `retrieval-bundle.json.sha256` registra el SHA-256 del archivo JSON completo para verificación íntegra al arranque).
   - En `/v1/*`, toda respuesta devuelve el identificador de release en cuerpo (`releaseId`) y en cabecera (`X-Probe-Release-Id`), y genera `ETag` determinista dependiente de `releaseId` + `bundleSha256` (`304 Not Modified`).
2. **Rollback sin inconsistencias silenciosas**:
   - Web y API apuntan al mismo `<releaseId>` (por ejemplo `20261202t153507z-complete-63007ed`). Para revertir la web (`pnpm release:rollback --to <prevReleaseId>`) y la API, basta actualizar la variable `PROBE_API_BUNDLE_PATH=/data/api-bundle/retrieval-bundle.json.gz` montando `workspace/api-bundles/<prevReleaseId>/`.
3. **Respeto estricto de perfiles (`public` vs `complete`)**:
   - Un bundle `public` excluye físicamente `sources`, `pages`, `figures`, `tables` y `chunks` `private_only`, así como `evidenceAssets` bajo `corpus/` u `overrides/`.
   - Un bundle `complete` (`hasRestrictedSources: true`) **aborta el arranque** del servidor Node.js y del Worker si se intenta ejecutar con `PROBE_API_ACCESS_MODE=open` o escuchando en `0.0.0.0` bajo `local-loopback`. Requiere `bearer-token` (>= 16 caracteres) o `cloudflare-access` (`PROBE_API_CF_ACCESS_CLIENT_ID` + `PROBE_API_CF_ACCESS_CLIENT_SECRET` >= 16 caracteres, o `PROBE_API_ORIGIN_SHARED_SECRET` >= 16 caracteres inyectado por el túnel/proxy autenticado tras validar el JWT en el edge de Cloudflare junto a `CF-Access-Jwt-Assertion` no expirado; el servicio no realiza llamadas salientes JWKS). Las cabeceras `CF-Connecting-IP`/`X-Forwarded-For` solo se confían en rate limiting en Node.js cuando `PROBE_API_TRUST_PROXY_HEADERS=true` (en el runtime Cloudflare Workers se confían por defecto salvo que `PROBE_API_TRUST_PROXY_HEADERS=false`).
   - El runtime carece de credenciales de escritura R2 y de tokens administrativos de Cloudflare.

---

## 5. Preparación para Fase 7 — Integración MCP (`Model Context Protocol`, sin implementar todavía)

La Fase 7 **no** debe duplicar lógica de tokenización, ranking, aplicabilidad ni resolución de URLs. [`ProbeRetrievalService`](../packages/retrieval/src/service.ts) ya encapsula todas las operaciones puras necesarias y ofrece dos modos de integración limpios para el futuro paquete `packages/mcp` (`@probe/mcp`):

1. **Integración directa in-process (recomendada para MCP local stdio / SSE co-desplegado)**:
   - `@probe/mcp` importa `ProbeRetrievalService` desde `@probe/retrieval` y carga el mismo artefacto `retrieval-bundle.json(.gz)` usando `loadRetrievalBundleFromFile`.
2. **Integración remota HTTP (cliente ligero para agentes remotos sobre `https://api.probearchive.org`)**:
   - Adaptador cliente contra `/v1/*` usando `Authorization: Bearer` o Service Token de Cloudflare Access (`CF-Access-Client-Id` / `Secret`).

### Mapeo propuesto de herramientas MCP en Fase 7

| Futura herramienta MCP | Método en `ProbeRetrievalService` / Endpoint equivalente | Contrato / Respuesta garantizada |
| :--- | :--- | :--- |
| `probe_search` | `service.search(request)` (`GET/POST /v1/search`) | Resultados híbridos con `retrieval.score` separado de `verification`, `applicability.unknownDimensions`, `discrepancies` y `diagnostics.boundaryWarnings` |
| `probe_list_sources` | `service.listSources()` / `service.getSource(sourceId)` | Catálogo de manuales habilitados, cobertura de páginas y restricciones de aplicabilidad |
| `probe_get_technical_domain` | `service.getTechnicalDomain(domain)` (`GET /v1/technical/:domain`) | Tabla/listado completo de especificaciones estructuradas por dominio con unidades originales |
| `probe_get_technical_record` | `service.getTechnicalRecord(recordId)` (`GET /v1/technical/records/:recordId`) | Ficha técnica única con posiciones discrepantes atribuidas por fuente y URLs WebP/PNG |
| `probe_get_chunk` | `service.getChunk(chunkId)` (`GET /v1/chunks/:chunkId`) | Markdown íntegro del fragmento, contexto de sección padre y evidencias de página/figura |
| `probe_get_page_evidence` | `service.getPage(sourceId, physicalPage)` (`GET /v1/pages/:sourceId/:page`) | Numeración impresa, anomalías de escaneo y URLs `pageWebUrl` (WebP) / `pageMasterUrl` (PNG) |
| `probe_get_figure` | `service.getFigure(figureId)` (`GET /v1/figures/:figureId`) | Cropped bbox, clasificación visual y enlaces WebP/PNG |
| `probe_get_table` | `service.getTable(tableId)` (`GET /v1/tables/:tableId`) | Tabla reconstruida (`columns`, `rows`, `units`, `reconstructionQuality`) + imagen visual de respaldo |
| `probe_get_release_manifest` | `service.getManifest()` (`GET /v1/manifest`) | Identificador `releaseId`, perfil activo (`public`/`complete`) y estado de acceso para auditoría de citas |

Con esta frontera, cuando comience la Fase 7 bastará implementar el protocolo JSON-RPC MCP y las descripciones de tool schemas sobre `ProbeRetrievalService` sin reescribir lógica de recuperación ni modificar `site/`.
