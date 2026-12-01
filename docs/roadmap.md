# Hoja de Ruta (`docs/roadmap.md`)

Plan evolutivo por fases para la preservación, curación y aplicación práctica del conocimiento técnico del Ford Probe. Consulta [`AGENTS.md`](../AGENTS.md) para las reglas de rigor y [`architecture.md`](./architecture.md) para el diseño técnico.

---

## Fase 1 — Piloto e infraestructura base (`Completada`)

**Objetivo**: Establecer el monorepo reproducible, los contratos de datos y el flujo completo sobre un subconjunto piloto.

- [x] Monorepo `pnpm` con `@probe/core`, `@probe/pipeline` y `@probe/site`.
- [x] Contratos Zod v3.24 y generación automática de `schemas/v1/*.schema.json`.
- [x] Adaptadores nativos (`qpdf`, `poppler-utils`, `tesseract-ocr`, `sharp`) con bootstrap local en `workspace/.tools/sysroot/` y diagnóstico via `pnpm probe doctor`.
- [x] Registro maestro inicial en [`sources/registry.yaml`](../sources/registry.yaml) e inventario verificado de los 3 PDFs originales (`1.935` páginas).
- [x] Muestra piloto de 44 páginas auditada visualmente ([`reports/pilot-quality-and-cost-report.md`](../reports/pilot-quality-and-cost-report.md)).
- [x] Sitio estático Astro 5 + Starlight + Pagefind con separación `PROBE_PROFILE=public`, exportación `/md/...`, `/index/*.json(l)`, `/llms.txt` y CI en GitHub Actions.

---

## Fase 2 — Ingesta completa de los 3 manuales (`Completada`)

**Objetivo**: Procesar integralmente el corpus privado en `corpus/` con trazabilidad página a página, checkpoints reanudables y validación integral.

- [x] **`ford-training-es`** (`99 / 99` páginas, `7` secciones, `102` figuras, `3` tablas, `11` ítems en `review-queue`).
- [x] **`ford-workshop-es`** (`1.493 / 1.493` páginas a 600 DPI 1-bit CCITTFax, `100` secciones, `1.837` figuras, `4` tablas, `73` ítems en `review-queue`, `52` reversos en blanco detectados).
- [x] **`haynes`** (`343 / 343` páginas, `19` secciones contiguas incluyendo `ch7a` manual y `ch12b` esquemas, `693` figuras, `3` tablas, `110` ítems en `review-queue`).
- [x] **Manifiesto y cola de revisión**: [`reports/corpus-manifest.json`](../reports/corpus-manifest.json) completo (`1.935 / 1.935` páginas, `126` secciones del corpus, `2.632` figuras, `10` tablas, `0` errores de validación) y [`reports/review-queue-summary.md`](../reports/review-queue-summary.md) con `194` ítems priorizados.
- [x] **Evaluación ampliada de calidad y auditoría independiente**: [`reports/quality-evaluation.md`](../reports/quality-evaluation.md) (`33` páginas / `13` verificadas visualmente) y [`reports/phase2-independent-audit.md`](../reports/phase2-independent-audit.md) con remediaciones inmediatas aplicadas.
- [x] **Preparación de despliegue Pages + R2**: perfiles en [`sources/export-profiles.yaml`](../sources/export-profiles.yaml) (con `full_public_corpus` bloqueado a `publicationStatus: "public"` hasta autorización), sistema de correcciones versionadas en [`overrides/`](../overrides/README.md), soporte `PUBLIC_MEDIA_BASE_URL` en `prepare-content.ts` / CLI, y compilación completa verificada (`148` páginas HTML, `9.134` archivos multimedia, `0` URLs rotas y `0` archivos > `25 MiB`, documentado en [`reports/storage-and-performance-report.md`](../reports/storage-and-performance-report.md)).

---

## Fase 3 — Calibración de calidad, verificación multi-agente y recuperación técnica (`Completada`)

**Objetivo**: Auditar cobertura real y falsos negativos, separar extracción de verificación, ejecutar una campaña multi-agente con cross-checks sobre ítems prioritarios, estructurar chunks semánticos y un índice técnico de 10 dominios evaluado empíricamente y actualizar `@probe/site` sin perder rigor ni privacidad.

- [x] **Auditorías Onda 1 y calibración `v3.1.0`**: [`reports/false-negatives-audit.md`](../reports/false-negatives-audit.md) (`0/10` falsos negativos en inspección visual de `blank_or_divider`, con `52/52` páginas verificadas estructuralmente sin texto embebido y con anomalía `blank_duplex`; `21` incidencias en `18/30` páginas `auto_extracted`), [`reports/table-and-figure-coverage-audit.md`](../reports/table-and-figure-coverage-audit.md) (`Precision 100.0% / Recall 70.0% / F1 0.8235` sobre muestra estratificada 45p/40f, `2.905` figuras y `298` tablas tras suprimir falsos positivos), [`detectScanCorruptionBands`](../packages/pipeline/src/adapters/sharp.adapter.ts) e invalidación reactiva por SHA-256 ([`computeOverridesDigestForPage`](../packages/pipeline/src/shared.ts)).
- [x] **Campaña multi-agente Onda 2 y estado dual**: [`DeclarativeOverrideSchema`](../schemas/v1/declarative-override.schema.json), estados ortogonales `extractionStatus`/`verificationStatus` (`0` `human_verified` por IA), **93** archivos de override sobre **72** páginas únicas y **44** cross-checks cross-provider (`37 agreed`, `7 amended`, `0 disputed`) en [`reports/multiagent-review-report.md`](../reports/multiagent-review-report.md), reduciendo `review-queue` de `1.885 -> 1.834` ítems.
- [x] **Chunks semánticos (`859` unidades)**: [`packages/pipeline/src/chunking/index.ts`](../packages/pipeline/src/chunking/index.ts) (`500–2,000` tokens sin partir tablas ni pasos, [`reports/chunk-distribution.md`](../reports/chunk-distribution.md)) con `/md/chunks/...` y `/index/chunks.jsonl`.
- [x] **Índice técnico de 10 dominios (`61` registros) y evaluación de 20 consultas**: [`knowledge/_technical-index/`](../knowledge/_technical-index/) (`obd1_dtc`..`component_ref`) con `variantScope` y discrepancias preservadas; [`benchmarks/queries-v1.json`](../benchmarks/queries-v1.json) + `pnpm probe eval-queries` ([`reports/query-evaluation.md`](../reports/query-evaluation.md), `hybrid_technical_plus_chunks` sin campos oráculo alcanza `Hit@1 100.0%`, `KeywordRecall@3 99.2%`, `VariantPrecision@3 66.7%` en coincidencia estática de metadatos de variante y `BoundaryHonestyRate 100.0%`, con `1.109` tokens medios frente a `30.666` en secciones).
- [x] **Mejoras en `@probe/site` y auditorías de cierre**: páginas estáticas consultables `/technical-index/`, badges duales Extracción/Verificación, cero fugas verificado en `PROBE_PROFILE=public` (incluyendo exclusión de `/overrides/`) y `private`, [`reports/phase3-quality-storage-and-performance.md`](../reports/phase3-quality-storage-and-performance.md) y [`reports/phase3-independent-final-audit.md`](../reports/phase3-independent-final-audit.md).
- [ ] **Trabajo continuo futuro**: resolución progresiva de los `1.834` ítems restantes de [`review-queue.jsonl`](../reports/review-queue.jsonl), verificación física humana (`human_verified`) y despliegue productivo externo en Cloudflare Pages + R2 cuando se decida publicar.

---

## Fase 4 — Aplicación web de referencia documental (`Probe Archive`, `Completada`)

**Objetivo**: Transformar `site/` en una aplicación web estática especializada de referencia automotriz rápida, accesible, honesta en estados/aplicabilidad y apta tanto para lectura en taller como para agentes LLM sin bases de datos ni servicios permanentes.

- [x] **Identidad técnica automotriz (`Probe Archive`)**: tema claro/oscuro en [`site/src/styles/custom.css`](../site/src/styles/custom.css), emblema SVG inline sin recursos externos, cifras tabulares, cabecera directa y portada alimentada desde manifiestos reales (`HomePortal`).
- [x] **Biblioteca y fichas de manuales (`/manuals/` y `/manuals/<sourceId>/`)**: catálogo con buscador por sección/página física, portadas reales, jerarquía agrupada en barra lateral (`ford-training-es`, `ford-workshop-es`, `haynes`), enlaces permanentes y conservación estricta de `publicationDate: "unknown"` en `haynes`.
- [x] **Visor documental paralelo y Zoom High-Res (`DocumentWorkspace` + `ZoomLightbox`)**: lectura Markdown con anclas `#page-pXXXX` sincronizadas por `IntersectionObserver`, vista paralela en escritorio, conmutador `Transcripción ⇄ Página original` en móvil `390px`, carga diferida WebP y maestro PNG bajo demanda, más modal accesible con zoom `100%–400%`, paneo y conmutador «Fondo papel».
- [x] **Buscador híbrido estático (`/search/` con `SearchExplorer`)**: Pagefind WASM (`162` páginas) + `/index/search-catalog.json` (`202` entradas), 6 facetas (`fuente`, `sistema`, `anio`, `motor`, `idioma`, `tipo`), preservación explícita de ítems `unknown` y validación empírica en navegador frente a 6 consultas prioritarias (`tacometro rpm`, `ventilador ectf`, `EGR`, `ECU 1993 1994`, `par de apriete`, `bomba de freno`).
- [x] **Hubs especializados, transparencia dual y acceso HTTP para LLMs**: `/diagnostics-hub/`, `/technical-index/` (`61` registros estáticos sin JS), `/about/methodology/#estados` (`0` registros promovidos a `human_verified`), `/llms/`, `/llms.txt`, `/md/...` y `/index/*.json(l)`.
- [x] **Despliegue Pages + R2, pruebas y reportes**: validación de cero fugas en `PROBE_PROFILE=public`, modo `PUBLIC_MEDIA_BASE_URL` (`84,87 MiB`, `0` archivos >= `25 MiB`), suite [`tests/site-phase4.test.ts`](../tests/site-phase4.test.ts), capturas en [`docs/screenshots/phase4/`](../docs/screenshots/phase4/), [`reports/phase4-visual-and-ux-review.md`](../reports/phase4-visual-and-ux-review.md) y [`reports/phase4-performance-and-limitations.md`](../reports/phase4-performance-and-limitations.md).

---

## Fase 5 — Infraestructura de producción, releases y despliegue en Cloudflare (`Completada en local, lista para despliegue en Cloudflare`)

**Objetivo**: Preparar `Probe Archive` para despliegue determinista, incremental y casi gratuito sobre **Cloudflare Workers Static Assets** + **Cloudflare R2** + **Cloudflare Access**, con CI reproducible, UX móvil pulida y runbooks de recuperación.

- [x] **Corrección de CI y estratificación de pruebas**: instalación de `qpdf`, `poppler-utils`, `tesseract-ocr` (`spa`/`eng`/`osd`), `fonts-dejavu-core` y `fontconfig` en [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), fallback de `sysroot` en [`packages/pipeline/src/adapters/tool-resolver.ts`](../packages/pipeline/src/adapters/tool-resolver.ts) y scripts `test:unit`, `test:integration` y `test:site-build`.
- [x] **Contratos de perfiles, medios por content-hash y enlaces técnicos**: `17` esquemas en `schemas/v1/` (incluyendo `release-manifest.schema.json`), perfil `complete` en `sources/export-profiles.yaml`, [`packages/core/src/media.ts`](../packages/core/src/media.ts) y enriquecimiento `webUrl`/`masterUrl` para registros del índice técnico.
- [x] **Pulido de UX móvil y navegación**: hero de portada compacto en `390x844` (`h1` `18,88 px`, buscador por encima del pliegue en `465 px`), enlace directo `Manuales`, tarjetas compactas sin jerga interna (`PROBE_PROFILE=`) y verificación visual en Chromium headless en dos orígenes (`0` errores de consola o red).
- [x] **Cloudflare Workers Static Assets, cabeceras y SEO**: [`wrangler.jsonc`](../wrangler.jsonc), `wrangler 4.169.1`, `_headers`, `robots.txt` configurables (`noindex` por defecto), `404.html` nativa y separación limpia entre `web/` (`1.494` archivos / `85,28 MiB`) y `media/` (`9.680` objetos / `2,48 GiB`).
- [x] **CLI de releases, copias de seguridad y documentación operativa**: módulo `packages/pipeline/src/release/` (`release:prepare`, `validate`, `preview`, `plan`, `upload-media`, `deploy`, `verify`, `rollback`, `prune-media`), `backup:manifest` / `backup:verify`, pruebas en [`tests/phase5-release-and-deploy.test.ts`](../tests/phase5-release-and-deploy.test.ts), [`docs/cloudflare-deployment-guide.md`](./cloudflare-deployment-guide.md) y [`reports/phase5-storage-and-cost-report.md`](../reports/phase5-storage-and-cost-report.md).

---

## Fase 6 — Hardware y diagnóstico OBD-I en vehículo (`MECS` / `EEC-IV`)

**Objetivo**: Aplicar el conocimiento curado y verificado al diagnóstico real de vehículos en [`projects/obd1-diagnostics/`](../projects/obd1-diagnostics/) y habilitar extensiones futuras de automatización segura.

- [ ] Guías de lectura de códigos por destellos (LED / MIL / puenteo seguro) validadas frente a esquemas verificados.
- [ ] Protocolos de captura de señal y medición eléctrica con trazabilidad completa a esquemas y pinouts de origen.
- [ ] Integración con herramientas de hardware o analizadores lógicos de bajo nivel documentados con procedimientos reproducibles y seguros para la ECU.
- [ ] Despliegue real supervisado en Cloudflare (Workers + R2 + Access) ejecutado por el operador con sus credenciales Zero Trust siguiendo [`docs/cloudflare-deployment-guide.md`](./cloudflare-deployment-guide.md).
