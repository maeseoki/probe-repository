# AGENTS.md — Guía universal de arquitectura y gobernanza

Esta guía aplica a **cualquier agente de IA o colaborador humano** que trabaje en `probe-repository`, con independencia del proveedor, modelo o herramienta utilizada.

Para una introducción general al proyecto y comandos de uso diario, consulta [`README.md`](./README.md). Para el diseño técnico interno, consulta [`docs/architecture.md`](./docs/architecture.md).

---

## 1. Principios arquitectónicos inmutables

1. **Separación estricta de capas** (flujo unidireccional):
   - [`sources/`](./sources/registry.yaml): PDFs originales inmutables en [`sources/originals/`](./sources/originals/README.md) (`chmod 0444`) y registro maestro `sources/registry.yaml`.
   - [`corpus/`](./corpus/README.md): extracción fiel por fuente en su idioma original (`private_only`, excluida de Git).
   - [`knowledge/`](./knowledge/): conocimiento temático publicable multi-fuente organizado en 12 dominios (`body`, `brakes`, `cooling`, `diagnostics`, `electrical`, `engine`, `fuel`, `hvac`, `ignition`, `steering`, `suspension`, `transmission`).
   - [`projects/obd1-diagnostics/`](./projects/obd1-diagnostics/): proyectos aplicados (diagnóstico OBD-I MECS / EEC-IV).
   - [`site/`](./site/): consumidor estático (Astro 5 + Starlight + Pagefind). **Nunca es el dueño canónico del contenido**; genera vistas HTML, `/md/...`, `/index/*.json(l)` y `/llms.txt` a partir de las capas anteriores.
2. **Formato canónico único**: Markdown + YAML frontmatter + JSON Schema (`schemas/v1/*.schema.json`), validado en TypeScript estricto mediante Zod (`@probe/core`).
3. **Cero bases de datos ni servicios permanentes**: no introducir PostgreSQL, SQLite, Redis, Elasticsearch, colas externas ni daemons residentes. Todo estado persistente vive en archivos planos deterministas y checkpoints atómicos.
4. **Cero Python en el pipeline ordinario**: el workspace es un monorepo `pnpm` (`pnpm@11.5.1`) con Node.js 24 (`engines: >=22.0.0`), TypeScript estricto ESM y binarios nativos invocados directamente (`qpdf`, `poppler-utils`, `tesseract-ocr`, `sharp`). No añadir dependencias `pip`, `virtualenv` ni scripts Python al flujo del pipeline.

---

## 2. Reglas de rigor técnico

1. **Prohibido inventar datos técnicos**: jamás fabricar, interpolar o completar de memoria pares de apriete, asignaciones de pines, tensiones, tolerancias, holguras, códigos DTC o referencias OEM.
2. **Prohibido mezclar variantes incompatibles**: no combinar sin separación explícita años de modelo, generaciones (1G vs 2G), motorizaciones (p. ej. 2.0L FS vs 2.5L KL-DE), transmisiones ni mercados (US/Canada vs Spain/ES).
3. **Preservación de discrepancias**: si dos fuentes (p. ej. `ford-workshop-es` y `haynes`) reportan valores distintos para una misma especificación, conservar ambos valores con su atribución de fuente y marcar el conflicto explícitamente (`disputed` o nota de discrepancia).
4. **Marcación de revisión (`pending_review`)**: toda extracción automática dudosa, OCR con baja confianza o dato sin verificación visual debe permanecer con `reviewStatus: "pending_review"` (o `"unreviewed"` / `"auto_extracted"` según corresponda en `schemas/v1/section-unit-frontmatter.schema.json`) hasta ser validada (`"human_verified"`).
5. **Trazabilidad obligatoria**: toda unidad de contenido y figura debe mantener el vínculo verificable:
   - **Página física del PDF** (`physicalPages: { start, end }`)
   - **Página impresa del manual** (`printedPages`, usando `"unknown"` si no se ha verificado visualmente)
   - **Figura o tabla visual** (`FigureId` / `TableId` / `PageId` en `ProvenanceRef`).

---

## 3. Política de seguridad y publicación

Los metadatos de publicación se rigen por `PublicationStatusSchema` (`public` | `private_only` | `restricted_unknown`):

- **`private_only` / `restricted_unknown`**: contenido procedente de manuales comerciales o de fabricante con derechos de autor (`sources/originals/` y `corpus/`). **Prohibido** incluirlo en commits de Git o en despliegues públicos.
- **`public`**: conocimiento técnico curado, síntesis propias y documentación del proyecto en `knowledge/`, `projects/` y `docs/`.
- En compilaciones públicas (`PROBE_PROFILE=public`), el sitio estático **no debe** emitir rutas `manuals/` con secciones privadas ni activos bajo `media/corpus/`. La CI verifica esta invariante automáticamente en [`.github/workflows/ci.yml`](./.github/workflows/ci.yml).

---

## 4. Contratos de datos (`schemas/v1/`)

Los esquemas canónicos se definen en Zod dentro de [`packages/core/src/schemas.ts`](./packages/core/src/schemas.ts) y se exportan a JSON Schema (Draft 7) mediante `pnpm --filter @probe/core generate:schemas`:

| Esquema | Propósito |
| :--- | :--- |
| [`source-registry.schema.json`](./schemas/v1/source-registry.schema.json) | Registro maestro de fuentes en `sources/registry.yaml` |
| [`inventory-manifest.schema.json`](./schemas/v1/inventory-manifest.schema.json) | Manifiesto técnico del PDF (anomalías, dimensiones, fuentes) |
| [`document-tree.schema.json`](./schemas/v1/document-tree.schema.json) | Árbol jerárquico de capítulos y secciones |
| [`page-record.schema.json`](./schemas/v1/page-record.schema.json) | Metadatos y estado por página física |
| [`section-unit-frontmatter.schema.json`](./schemas/v1/section-unit-frontmatter.schema.json) | Frontmatter YAML obligatorio de unidades Markdown |
| [`figure-record.schema.json`](./schemas/v1/figure-record.schema.json) | Registro de figuras, esquemas eléctricos y rasterizados |
| [`table-record.schema.json`](./schemas/v1/table-record.schema.json) | Registro de tablas técnicas estructuradas |
| [`checkpoint.schema.json`](./schemas/v1/checkpoint.schema.json) | Estado de reanudación e idempotencia por etapa |
| [`index-items.schema.json`](./schemas/v1/index-items.schema.json) | Contratos de índices JSON/JSONL para búsqueda y LLMs |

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
