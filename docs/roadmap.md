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

## Fase 3 — Resolución de cola de revisión, curación temática y despliegue (`En curso`)

**Objetivo**: Resolver progresivamente los ítems críticos de `review-queue` en `overrides/`, transformar las extracciones privadas en conocimiento público verificable dentro de [`knowledge/`](../knowledge/) y habilitar el despliegue productivo.

- [ ] **Resolución progresiva de `review-queue` (`194` ítems)**: priorizar los `108` ítems `critical` y `42` `high` (tablas de pares de apriete/especificaciones, páginas recortadas/dañadas y esquemas eléctricos densos) mediante archivos JSON verificados en `overrides/<sourceId>/{pages,tables}/`.
- [ ] **Enriquecimiento de [`knowledge/`](../knowledge/) (12 dominios)**: síntesis multi-fuente cruzando manual oficial Ford (ES), capacitación (ES) y Haynes (EN) sin mezclar generaciones (1G/2G), motorizaciones (`2.0L FS` vs `2.5L KL-DE`) ni mercados (EU vs US).
- [ ] **Diccionario técnico bilingüe ES/EN y catálogo unificado DTC**: equivalencias terminológicas Ford Europa vs Ford US / Mazda MX-6 y catálogo OBD-I de 2 y 3 dígitos con conciliación explícita de discrepancias.
- [ ] **Avance de [`projects/obd1-diagnostics/`](../projects/obd1-diagnostics/)**: consolidación de pinouts DLC (`TEN`/`GND`/`FEN` en Mazda MECS y `STI`/`STO` en Ford EEC-IV) y procedimientos verificados por año y mercado.
- [ ] **Despliegue productivo en Cloudflare Pages + R2**: publicación continua del perfil `public` en Pages y, cuando aplique, sincronización de activos multimedia en R2 con `PUBLIC_MEDIA_BASE_URL` según [`docs/storage-and-deployment.md`](./storage-and-deployment.md).

---

## Fase 4 — Hardware y diagnóstico OBD-I en vehículo (`MECS` / `EEC-IV`)

**Objetivo**: Aplicar el conocimiento curado y verificado al diagnóstico real de vehículos en [`projects/obd1-diagnostics/`](../projects/obd1-diagnostics/).

- [ ] Guías de lectura de códigos por destellos (LED / MIL / puenteo seguro) validadas frente a esquemas verificados.
- [ ] Protocolos de captura de señal y medición eléctrica con trazabilidad completa a esquemas y pinouts de origen.
- [ ] Integración con herramientas de hardware o analizadores lógicos de bajo nivel documentados con procedimientos reproducibles y seguros para la ECU.
