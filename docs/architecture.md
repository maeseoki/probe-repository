# Arquitectura Técnica (`docs/architecture.md`)

Este documento describe el diseño interno de `probe-repository`. Para las reglas de gobernanza y rigor técnico, consulta [`AGENTS.md`](../AGENTS.md).

---

## 1. Capas de datos e inmutabilidad

El sistema sigue una arquitectura de flujo unidireccional sin bases de datos ni servicios residentes:

```text
sources/originals/ (PDFs chmod 0444, SHA-256 en sources/registry.yaml)
        │
        ▼  @probe/pipeline (inventory -> segment -> extract/ocr/figures -> convert)
corpus/<sourceId>/ (Markdown + JSON por fuente, idioma original, private_only)
        │
        ▼  Curación multi-fuente, overrides declarativos y chunking semántico
knowledge/<dominio>/ (12 dominios temáticos publicables)
knowledge/_technical-index/*.yaml (61 registros estructurados en 10 dominios)
projects/obd1-diagnostics/ (Diagnóstico aplicado MECS / EEC-IV)
        │
        ▼  @probe/site (Astro 5 + Starlight + Pagefind — "Probe Archive")
site/dist/ (HTML estático + visor DocumentWorkspace + /search/ + /technical-index/ + /diagnostics-hub/ + /llms/ + /md/... + /index/*.json(l) + /llms.txt)
```

- **Inmutabilidad de origen**: los archivos en `sources/originals/` nunca se reescriben ni se versionan en Git. Toda referencia en [`sources/registry.yaml`](../sources/registry.yaml) se verifica mediante hash SHA-256.
- **Contratos compartidos (`@probe/core`)**: [`packages/core/src/schemas.ts`](../packages/core/src/schemas.ts) define las estructuras en Zod v3.24 y genera los esquemas JSON Schema Draft 7 en [`schemas/v1/`](../schemas/v1/).
- **Consumidor estático (`@probe/site`)**: `site/` no es el dueño canónico del contenido; sincroniza vistas filtradas por perfil (`PROBE_PROFILE`) antes de compilar.

---

## 2. Adaptadores nativos y ejecución sin shell

La interacción con binarios externos (`qpdf`, `pdfinfo`, `pdftotext`, `pdfimages`, `pdftoppm`, `pdftocairo`, `tesseract`) y herramientas de despliegue (`rclone` oficial `v1.76.0`, `wrangler`) está encapsulada en [`packages/pipeline/src/adapters/`](../packages/pipeline/src/adapters/) y [`packages/pipeline/src/release/`](../packages/pipeline/src/release/):

- **Ejecución segura (`process-runner.ts`)**: [`runCommand`](../packages/pipeline/src/adapters/process-runner.ts) invoca `child_process.spawn` con `shell: false` y arreglos explícitos de argumentos, eliminando riesgos de inyección por nombres de archivo con espacios o caracteres especiales (como `MANUAL DE TALLER OFICIAL FORD PROBE EN ESPAÑOL.pdf`).
- **Control de fallos y cancelación**: soporta `AbortSignal`, límite de buffer de salida (`maxOutputBytes`, por defecto 32 MiB) y `timeoutMs` con escalado `SIGTERM` -> `SIGKILL` tras 1,500 ms.
- **Resolución de binarios (`tool-resolver.ts`)**: [`resolveNativeBinary`](../packages/pipeline/src/adapters/tool-resolver.ts) busca primero en el `PATH` del sistema y, si no está disponible, recurre al sysroot local en `workspace/.tools/sysroot/usr/bin`; [`resolveReleaseBinary`](../packages/pipeline/src/adapters/tool-resolver.ts) verifica además que `rclone` sea compilación oficial `>= 1.76.0` (rechazando compilaciones `-DEV` como `1.60.1-DEV` de Ubuntu, incompatibles con comprobaciones S3 de R2). [`buildToolEnv`](../packages/pipeline/src/adapters/tool-resolver.ts) inyecta `LD_LIBRARY_PATH` y `TESSDATA_PREFIX` automáticamente.

---

## 3. Streaming y control de memoria (>450 MB)

El manual de taller oficial en español pesa **457,126,854 bytes** (1,493 páginas). Para procesarlo en equipos locales o WSL2 sin agotar la RAM:

1. **Hashing por streaming**: [`sha256File`](../packages/pipeline/src/adapters/fs-atomic.ts) utiliza `fs.createReadStream` con `highWaterMark` de 1 MiB, manteniendo memoria constante independientemente del tamaño del PDF.
2. **Procesamiento acotado por rangos de páginas**: las herramientas de Poppler y Tesseract operan por página individual o ventanas acotadas, evitando cargar el PDF completo en memoria de Node.js.
3. **Concurrencia controlada**: [`runWithConcurrency`](../packages/pipeline/src/adapters/fs-atomic.ts) limita el número de procesos hijos simultáneos para evitar picos de memoria RSS al rasterizar páginas a 600 DPI o ejecutar OCR.
4. **Escrituras atómicas**: [`writeFileAtomic` y `writeJsonAtomic`](../packages/pipeline/src/adapters/fs-atomic.ts) escriben primero en un archivo temporal hermano (`.tmp-<pid>-<timestamp>`) y realizan `rename` atómico al destino final.

---

## 4. Checkpoints e idempotencia

Cada etapa costosa del pipeline persiste su progreso conforme al contrato [`schemas/v1/checkpoint.schema.json`](../schemas/v1/checkpoint.schema.json):

- Permite reanudar ejecuciones interrumpidas sin reprocesar páginas ya completadas y validadas.
- Garantiza idempotencia: reejecutar una etapa con las mismas entradas y versión de esquema produce resultados deterministas o omite unidades cuyo hash de entrada y estado sigan vigentes.
- **Invalidación reactiva por `overrides/` (`computeOverridesDigestForPage`)**: cada página calcula un resumen SHA-256 en vivo sobre sus archivos `overrides/<sourceId>/{pages,tables,figures,specs}/*pXXXX*`; editar, añadir o borrar un override invalida automáticamente solo la página y sección afectadas sin requerir `--force`.
- **Detección de bandas corruptas (`detectScanCorruptionBands`) y detector geométrico calibrado de tablas (`v3.1.0`)**: evita falsos negativos en `blank_or_divider`, distingue pies de foto/esquemas frente a tablas estructuradas (`Precision 100.0% / Recall 70.0% / F1 0.8235` sobre muestra de 45 páginas) y califica `reconstructionQuality` de forma conservadora.

---

## 5. Estrategia de imágenes y esquemas eléctricos

El tratamiento gráfico distingue según la naturaleza del contenido visual:

| Tipo de contenido | Formato objetivo | Razón técnica |
| :--- | :--- | :--- |
| **Esquemas eléctricos, diagramas de cableado y tablas** | **Sin pérdida** (PNG / TIFF / 1-bit CCITTFax) | Preserva líneas finas, etiquetas de pines, códigos de color y texto técnico sin artefactos de compresión. |
| **Fotografías de componentes y vistas reales** | **Optimizado** (WebP / JPEG vía `sharp`) | Reduce peso en disco y ancho de banda manteniendo legibilidad visual para consulta web. |

Las figuras extraídas mantienen trazabilidad hacia su `PageId`, página física y fuente de origen mediante [`schemas/v1/figure-record.schema.json`](../schemas/v1/figure-record.schema.json).

---

## 6. Chunks semánticos, índice técnico y formatos para LLMs (`@probe/site`)

Además del sitio HTML navegable con búsqueda local **Pagefind** y sitemap (`@astrojs/sitemap`), `@probe/pipeline` y `@probe/site` generan artefactos estáticos diseñados tanto para lectura directa (`curl` / navegador sin JS) como para agentes LLM:

- **`/llms.txt`**: mapa de entrada legible por modelos con índices estructurales, índice técnico y enlaces Markdown públicos.
- **`/md/...` y `/md/chunks/...`**: espejos Markdown de unidades completas y **chunks semánticos** (`500–2,000` tokens objetivo, generados por [`packages/pipeline/src/chunking/index.ts`](../packages/pipeline/src/chunking/index.ts) sin romper tablas Markdown ni pasos numerados y sin duplicar medios).
- **`/index/*.json` y `/index/*.jsonl`**: índices de documentos, secciones, **chunks (`chunks.jsonl`)**, catálogo ligero de búsqueda (**`search-catalog.json`**), rutas por página física (**`page-routes.json`**), páginas, figuras y tablas conforme a [`schemas/v1/index-items.schema.json`](../schemas/v1/index-items.schema.json).
- **`/index/technical/*.jsonl` + `/technical-index/`**: 10 dominios técnicos (`obd1_dtc`, `diagnostic_connector`, `sensor_actuator`, `ecu_terminal`, `relay_fuse`, `cooling_system`, `tightening_torque`, `fluid_capacity`, `mechanical_tolerance`, `component_ref`) renderizados estáticamente sin JavaScript (`TechnicalIndexList`) con `variantScope`, discrepancias preservadas, filtrado estricto de `evidenceAssets` privadas en `PROBE_PROFILE=public` y enlaces HTTP resolubles (`webUrl`, `masterUrl`, `sectionUrl`, más `webUrl` de ficha) junto al `relativePath` canónico en `complete`/`private`.
- **Interfaz especializada `Probe Archive` (`site/src/components/`)**:
  - **`DocumentWorkspace` + `ZoomLightbox`**: visor paralelo (texto con anclas `#page-pXXXX` + escaneo original sincronizado por `IntersectionObserver`, conmutador móvil `Transcripción ⇄ Página original`, carga diferida WebP y maestro PNG bajo demanda).
  - **`SearchExplorer` (`/search/`)**: búsqueda híbrida estática sobre Pagefind WASM + `/index/search-catalog.json` con 6 filtros (`fuente`, `sistema`, `anio`, `motor`, `idioma`, `tipo`) y preservación explícita de aplicabilidad `unknown`.
  - **Transparencia ortogonal y hubs**: `QualityBadge`, `/diagnostics-hub/`, `/llms/` y `/about/methodology/#estados`.
  - **Infraestructura de release (`packages/pipeline/src/release/`)**: staging inmutable en `workspace/releases/<releaseId>/` con hardlinks (`0 B` duplicados) de medios versionados por hash (`<stem>.<sha12>.<ext>`), generación de `release-manifest.json` ([`schemas/v1/release-manifest.schema.json`](../schemas/v1/release-manifest.schema.json)), `_headers` / `robots.txt` / `404.html` y previsualización local en dos orígenes (`startTwoOriginPreviewServers`).
- **Evaluación reproducible sin servicios externos**: [`benchmarks/queries-v1.json`](../benchmarks/queries-v1.json) (`20` consultas base) y [`benchmarks/queries-holdout-v2.json`](../benchmarks/queries-holdout-v2.json) (`24` consultas holdout) + `pnpm probe eval-queries` ([`packages/pipeline/src/query-eval/index.ts`](../packages/pipeline/src/query-eval/index.ts)) delegan de forma única en [`@probe/retrieval`](../packages/retrieval/src/index.ts).
- **Motor compartido y API de recuperación (`/v1`)**: `@probe/retrieval` (`ProbeRetrievalService`, `InvertedBm25Searcher`, `assessApplicability`) y `@probe/api` (`createApiApp` + OpenAPI 3.1.0 en [`docs/openapi/v1.openapi.json`](./openapi/v1.openapi.json)) consumen el artefacto precalculado `workspace/api-bundles/<releaseId>/retrieval-bundle.json(.gz)` sin tocar el sitio estático ni duplicar PDFs o medios de R2 (ver [`docs/api-and-mcp-readiness.md`](./api-and-mcp-readiness.md)).

---

## 7. Licencias de dependencias principales y hosting estático

### Licencias del ecosistema

Las dependencias de tiempo de ejecución y compilación del workspace utilizan licencias permisivas estándar de código abierto:

- **MIT**: `astro`, `@astrojs/starlight`, `@astrojs/sitemap`, `zod`, `zod-to-json-schema`, `commander`, `pdf-lib`, `unified`, `remark-parse`, `remark-stringify`, `remark-gfm`, `tsx`, `vitest`.
- **ISC**: `yaml`.
- **Apache-2.0**: `pdfjs-dist`, `sharp` (con libvips bajo LGPL-3.0+ en binarios precompilados), `typescript`.

Consulta [`LICENSE`](../LICENSE) para la exclusión explícita de los manuales de terceros.

### Compatibilidad de despliegue estático

La salida de `@probe/site` (`site/dist/` y `workspace/releases/<releaseId>/web/`) es 100 % estática (HTML, CSS, JS, JSON, JSONL y Markdown), sin funciones serverless obligatorias ni base de datos. Es compatible directamente con:

- **Cloudflare Workers Static Assets** (objetivo principal definido en [`wrangler.jsonc`](../wrangler.jsonc), asset-only sin script Worker + `_headers` + `404-page`) + **Cloudflare R2 Standard** para los activos multimedia versionados por hash
- **Vercel / Netlify / GitHub Pages** (para la edición curada `public`)
- Cualquier servidor HTTP estático (Nginx, Caddy, S3/R2 + CDN)

Para despliegues abiertos sin autenticación debe compilarse siempre con `PROBE_PROFILE=public`; la edición completa (`complete`) está diseñada para operar tras Cloudflare Access mientras incluya fuentes `private_only`. La instancia productiva actual en [`https://probearchive.org`](https://probearchive.org) + [`https://media.probearchive.org`](https://media.probearchive.org) (release `20261202t153507z-complete-63007ed`) y su estado de acceso/indexación temporalmente abierto quedan documentados en [`reports/phase5-closure-and-production-audit.md`](../reports/phase5-closure-and-production-audit.md).
