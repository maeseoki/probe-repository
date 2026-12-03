# AGENTS.md — Guía universal de arquitectura y gobernanza

Esta guía aplica a **cualquier agente de IA o colaborador humano** que trabaje en `probe-repository`, con independencia del proveedor, modelo o herramienta utilizada.

Para una introducción general al proyecto y comandos de uso diario, consulta [`README.md`](./README.md). Para el diseño técnico interno, consulta [`docs/architecture.md`](./docs/architecture.md).

---

## 1. Principios arquitectónicos inmutables

1. **Separación estricta de capas** (flujo unidireccional):
   - [`sources/`](./sources/registry.yaml): PDFs originales inmutables en [`sources/originals/`](./sources/originals/README.md) (`chmod 0444`) y registro maestro `sources/registry.yaml`.
   - [`corpus/`](./corpus/README.md): extracción fiel por fuente en su idioma original (`private_only`, excluida de Git).
   - [`knowledge/`](./knowledge/): conocimiento temático publicable multi-fuente organizado en 12 dominios (`body`, `brakes`, `cooling`, `diagnostics`, `electrical`, `engine`, `fuel`, `hvac`, `ignition`, `steering`, `suspension`, `transmission`) más el índice técnico estructurado de 10 dominios en [`knowledge/_technical-index/`](./knowledge/_technical-index/).
   - [`overrides/`](./overrides/README.md): correcciones declarativas versionadas (`DeclarativeOverrideSchema`) reaplicadas por digest SHA-256 sin mutar manualmente `corpus/`.
   - [`benchmarks/`](./benchmarks/queries-v1.json): conjunto de evaluación empírica de recuperación automotriz (`queries-v1.json` base de regresión de 20 consultas + `queries-holdout-v2.json` independiente de 24 consultas).
   - [`projects/obd1-diagnostics/`](./projects/obd1-diagnostics/): proyectos aplicados (diagnóstico OBD-I MECS / EEC-IV).
   - [`site/`](./site/): consumidor estático (Astro 5 + Starlight + Pagefind). **Nunca es el dueño canónico del contenido**; genera vistas HTML (incluido `/technical-index/`), `/md/...`, `/md/chunks/...`, `/index/*.json(l)`, `/index/technical/*.jsonl` y `/llms.txt` a partir de las capas anteriores.
   - [`packages/retrieval/`](./packages/retrieval/) y [`packages/api/`](./packages/api/): motor de recuperación compartida y API HTTP REST `/v1` de solo lectura sobre bundles precalculados por `releaseId` ([OpenAPI 3.1.0](./docs/openapi/v1.openapi.json)), sujeta a las mismas restricciones de perfil (`public` vs `private_only`) y sin duplicar PDFs, `corpus/` ni medios de R2.
2. **Formato canónico único**: Markdown + YAML frontmatter + JSON Schema (`schemas/v1/*.schema.json`), validado en TypeScript estricto mediante Zod (`@probe/core`).
3. **Cero bases de datos ni servicios permanentes**: no introducir PostgreSQL, SQLite, Redis, Elasticsearch, colas externas ni daemons residentes. Todo estado persistente vive en archivos planos deterministas y checkpoints atómicos.
4. **Cero Python en el pipeline ordinario**: el workspace es un monorepo `pnpm` (`pnpm@11.5.1`) con Node.js 24 (`engines: >=22.0.0`), TypeScript estricto ESM y binarios nativos invocados directamente (`qpdf`, `poppler-utils`, `tesseract-ocr`, `sharp`). No añadir dependencias `pip`, `virtualenv` ni scripts Python al flujo del pipeline.

---

## 2. Reglas de rigor técnico

1. **Prohibido inventar datos técnicos**: jamás fabricar, interpolar o completar de memoria pares de apriete, asignaciones de pines, tensiones, tolerancias, holguras, códigos DTC o referencias OEM.
2. **Prohibido mezclar variantes incompatibles**: no combinar sin separación explícita años de modelo, generaciones (1G vs 2G), motorizaciones (p. ej. 2.0L FS vs 2.5L KL-DE), transmisiones ni mercados (US/Canada vs Spain/ES).
3. **Preservación de discrepancias**: si dos fuentes (p. ej. `ford-workshop-es` y `haynes`) reportan valores distintos para una misma especificación, conservar ambos valores con su atribución de fuente y marcar el conflicto explícitamente (`disputed` o nota de discrepancia).
4. **Estados ortogonales de extracción y verificación (`extractionStatus` vs `verificationStatus`)**:
   - `extractionStatus` describe cómo se obtuvo el contenido (`auto_extracted`, `ocr_fallback`, `layout_reconstructed`, `partially_recovered`, `visual_only`, `illegible_or_damaged`, `blank_or_divider`).
   - `verificationStatus` describe quién verificó la fidelidad técnica (`unverified`, `agent_reviewed`, `multi_agent_cross_checked`, `disputed`, `unresolved_illegible`, `human_verified`).
   - **Prohibido para agentes de IA marcar `human_verified`**: ningún agente o proceso automático puede promover `validationStatus` / `verificationStatus` a `"human_verified"`. `pnpm probe validate` rechaza cualquier `"human_verified"` sin firma humana explícita (`reviewerType: "human"`).
   - Toda extracción automática sin validación visual debe conservar su estado no verificado (`unverified` / `pending_review` / `auto_extracted` según contrato legacy).
5. **Trazabilidad obligatoria**: toda unidad de contenido y figura debe mantener el vínculo verificable:
   - **Página física del PDF** (`physicalPages: { start, end }`)
   - **Página impresa del manual** (`printedPages`, usando `"unknown"` si no se ha verificado visualmente)
   - **Figura o tabla visual** (`FigureId` / `TableId` / `PageId` en `ProvenanceRef`).

---

## 3. Política de seguridad y publicación

Los metadatos de publicación se rigen por `PublicationStatusSchema` (`public` | `private_only` | `restricted_unknown`):

- **`private_only` / `restricted_unknown`**: contenido procedente de manuales comerciales o de fabricante con derechos de autor (`sources/originals/` y `corpus/`). **Prohibido** incluirlo en commits de Git o en despliegues públicos.
- **`public`**: conocimiento técnico curado, síntesis propias y documentación del proyecto en `knowledge/`, `projects/` y `docs/`.
- En compilaciones públicas (`PROBE_PROFILE=public`), el sitio estático **no debe** emitir rutas `manuals/` con secciones privadas, `/md/manuals/`, `/md/chunks/manuals/`, `/overrides/`, activos bajo `media/corpus/` ni rutas `corpus/` u `overrides/` dentro de `/index/technical/*.jsonl`. La CI verifica estas invariantes automáticamente en [`.github/workflows/ci.yml`](./.github/workflows/ci.yml).
- Para despliegues productivos de la edición completa (`PROBE_PROFILE=complete`, con `mediaVersioning: content-hash`), el sitio en Cloudflare Workers Static Assets y el dominio R2 deben quedar protegidos mediante Cloudflare Access mientras existan fuentes `private_only` en `sources/registry.yaml`. Cualquier apertura temporal o excepción aprobada por el propietario y el estado efectivo de acceso/indexación quedan auditados en [`reports/phase5-closure-and-production-audit.md`](./reports/phase5-closure-and-production-audit.md).

---

## 4. Contratos de datos (`schemas/v1/`)

Los esquemas canónicos se definen en Zod dentro de [`packages/core/src/schemas.ts`](./packages/core/src/schemas.ts) y se exportan a JSON Schema (Draft 7) mediante `pnpm --filter @probe/core generate:schemas` (`18` esquemas):

| Esquema | Propósito |
| :--- | :--- |
| [`source-registry.schema.json`](./schemas/v1/source-registry.schema.json) | Registro maestro de fuentes en `sources/registry.yaml` |
| [`export-profiles.schema.json`](./schemas/v1/export-profiles.schema.json) | Perfiles de exportación y filtrado de privacidad (`public`, `private`) |
| [`inventory-manifest.schema.json`](./schemas/v1/inventory-manifest.schema.json) | Manifiesto técnico del PDF (anomalías, dimensiones, fuentes) |
| [`document-tree.schema.json`](./schemas/v1/document-tree.schema.json) | Árbol jerárquico de capítulos y secciones |
| [`page-record.schema.json`](./schemas/v1/page-record.schema.json) | Metadatos y estado dual por página física |
| [`section-unit-frontmatter.schema.json`](./schemas/v1/section-unit-frontmatter.schema.json) | Frontmatter YAML obligatorio de unidades Markdown |
| [`semantic-chunk.schema.json`](./schemas/v1/semantic-chunk.schema.json) | Chunks semánticos de recuperación (`500–2,000` tokens) sin partir tablas |
| [`technical-record.schema.json`](./schemas/v1/technical-record.schema.json) | Registros estructurados del índice técnico de 10 dominios |
| [`declarative-override.schema.json`](./schemas/v1/declarative-override.schema.json) | Correcciones declarativas multi-agente con evidencia y cross-check |
| [`figure-record.schema.json`](./schemas/v1/figure-record.schema.json) | Registro de figuras, esquemas eléctricos y rasterizados |
| [`table-record.schema.json`](./schemas/v1/table-record.schema.json) | Registro de tablas técnicas estructuradas y su calidad de reconstrucción |
| [`checkpoint.schema.json`](./schemas/v1/checkpoint.schema.json) | Estado de reanudación e idempotencia por etapa (incluye digest de overrides) |
| [`corpus-manifest.schema.json`](./schemas/v1/corpus-manifest.schema.json) | Contabilidad agregada de cobertura física, estados y almacenamiento |
| [`review-queue-item.schema.json`](./schemas/v1/review-queue-item.schema.json) | Ítems priorizados de `reports/review-queue.jsonl` |
| [`index-items.schema.json`](./schemas/v1/index-items.schema.json) | Contratos de índices JSON/JSONL para búsqueda y LLMs |
| [`query-benchmark-item.schema.json`](./schemas/v1/query-benchmark-item.schema.json) | Consultas del benchmark automotriz `benchmarks/queries-v1.json` |
| [`release-manifest.schema.json`](./schemas/v1/release-manifest.schema.json) | Manifiesto criptográfico de release reproducible (Workers Static Assets + R2) |
| [`retrieval-bundle-manifest.schema.json`](./schemas/v1/retrieval-bundle-manifest.schema.json) | Manifiesto de artefacto de índices precalculados sincronizado por `releaseId` para API/MCP |

Si modificas un esquema Zod en `@probe/core`, debes regenerar `schemas/v1/` antes de cerrar tu cambio (`git diff --exit-code schemas/` debe pasar).

---

## 5. Procedimiento para incorporar una nueva fuente documental

1. **Depositar el PDF original** en `sources/originals/` y protegerlo como solo lectura:
   ```bash
   chmod 0444 "sources/originals/<archivo>.pdf"
   ```
2. **Calcular hash y metadatos básicos** (SHA-256, tamaño en bytes, número de páginas con `pdfinfo`).
3. **Registrar la fuente** en [`sources/registry.yaml`](./sources/registry.yaml) asignando un `sourceId` único, `sourceUrn` (`src:<sourceId>`), `applicability` conservadora (`"unknown"` en campos no verificados) y `publicationStatus: "private_only"`.
4. **Verificar el entorno y validar el registro**:
   ```bash
   pnpm probe doctor
   pnpm probe validate
   ```
5. **Ejecutar el pipeline de ingesta** de forma incremental (ver comandos en [`README.md`](./README.md)):
   `inventory` -> `segment` -> `extract` / `ocr` / `figures` -> `convert` -> `validate` -> `index` -> `export`.
6. **Inspeccionar portadas e índices reales** antes de rellenar `edition`, `publicationDate`, `years`, `engines` o `printedPages`.
