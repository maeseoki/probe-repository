# Manual de Operación y Mantenimiento (`docs/operations-and-maintenance.md`)

Runbook operativo para incorporar fuentes documentales, ejecutar o reanudar el pipeline, resolver la cola de revisión humana mediante `overrides/` y verificar compilaciones seguras en `probe-repository`.

---

## 1. Comprobación previa del entorno

Antes de cualquier operación de ingesta o validación, comprueba que Node.js (`>=22.0.0`, recomendado Node 24) y las herramientas nativas (`qpdf`, `poppler-utils`, `tesseract-ocr` con `spa`, `eng` y `osd`) están operativos:

```bash
pnpm probe doctor
```

Si falta algún binario nativo en sistemas Linux / WSL2 sin `sudo`, instala el sysroot local en `workspace/.tools/sysroot/`:

```bash
pnpm bootstrap:tools
```

---

## 2. Incorporar una nueva fuente documental

Sigue estrictamente el procedimiento definido en [`AGENTS.md`](../AGENTS.md):

1. **Depositar el PDF original** en `sources/originals/` y protegerlo como solo lectura:
   ```bash
   chmod 0444 "sources/originals/<archivo>.pdf"
   ```
2. **Calcular hash y metadatos básicos**:
   ```bash
   sha256sum "sources/originals/<archivo>.pdf"
   stat -c%s "sources/originals/<archivo>.pdf"
   pdfinfo "sources/originals/<archivo>.pdf"
   ```
3. **Registrar la fuente** en [`sources/registry.yaml`](../sources/registry.yaml) con `sourceId` único, `sourceUrn` (`src:<sourceId>`), `applicability` conservadora (`"unknown"` en campos sin verificar) y `publicationStatus: "private_only"`.
4. **Inspeccionar portadas e índices reales** (mediante extracción/rasterizado inicial) antes de fijar `edition`, `publicationDate`, `years`, `engines` o `printedPages`.
5. **Validar entorno y registro**:
   ```bash
   pnpm probe doctor
   pnpm probe inventory
   pnpm probe validate --verify-originals
   ```

---

## 3. Ejecución del pipeline (`--full`, `--resume`, `--pages`, `--batch-size`)

### 3.1. Ingesta completa automatizada (`ingest`)

El comando `pnpm probe ingest` ejecuta en secuencia `segment` → `extract` → `ocr` → `figures` → `convert` → `validate` → `index` → `manifest` → `review-queue` en modo `--full`, con valores por defecto `--batch-size 100` y `--concurrency 4` (y `OMP_THREAD_LIMIT=1` fijado internamente en [`tool-resolver.ts`](../packages/pipeline/src/adapters/tool-resolver.ts)):

```bash
# Ingesta completa de todas las fuentes registradas (reanudable por checkpoints)
pnpm probe ingest

# Ingesta completa de una fuente específica ajustando lote y concurrencia
pnpm probe ingest --source ford-workshop-es --batch-size 50 --concurrency 4 --resume
```

### 3.2. Ejecución por etapas y rangos acotados

Para depuración, reprocesamiento parcial o ejecución por ventanas de páginas:

```bash
# Segmentar todo el libro antes de extraer/convertir rangos
pnpm probe segment --source <sourceId> --full --resume

# Procesar un rango concreto de páginas (ejemplo: páginas 51 a 100)
pnpm probe extract --source <sourceId> --pages 51-100 --resume
pnpm probe ocr --source <sourceId> --pages 51-100 --concurrency 4 --resume
pnpm probe figures --source <sourceId> --pages 51-100 --resume
pnpm probe convert --source <sourceId> --pages 51-100 --resume
```

Flags comunes disponibles en las etapas (`segment`, `extract`, `ocr`, `figures`, `convert`, `pilot`, `ingest`):

| Flag | Descripción |
| :--- | :--- |
| `--source <ids>` | Lista de `sourceId` separados por coma |
| `--chapter <slug>` | Filtra por slug de capítulo/segmento |
| `--pages <range>` | Lista o rango de páginas físicas (ej. `1,4,59-65`) |
| `--full` | Procesa todas las páginas (`1..pageCount`) y particiona el libro completo |
| `--batch-size <n>` | Tamaño de lote para extracción y volcado de checkpoints (por defecto `100`) |
| `--concurrency <n>` | Concurrencia acotada de workers (por defecto `2`; `4` en `ingest` / `--full`) |
| `--resume` | Reanuda desde los checkpoints atómicos existentes (comportamiento por defecto) |
| `--force` | Ignora checkpoints vigentes y reprocesa los elementos seleccionados |
| `--dry-run` | Simula la ejecución sin escribir artefactos en disco |

---

## 4. Trabajar sobre `reports/review-queue.jsonl` y `overrides/`

Tras la ingesta completa de las **1.935 páginas**, [`reports/review-queue-summary.md`](../reports/review-queue-summary.md) y `reports/review-queue.jsonl` listan **194 ítems** priorizados para revisión visual humana:

- **Por prioridad**: `108 critical`, `42 high`, `8 medium`, `36 low`.
- **Por fuente**: `11` en `ford-training-es`, `73` en `ford-workshop-es`, `110` en `haynes`.
- **Por tipo (`issueType`)**: `66` `electrical_schematic_low_ocr`, `46` `handwritten_or_damaged`, `37` `diagnostic_procedure_review`, `36` `other`, `4` `torque_or_spec_verification`, `4` `multi_block_table_alignment`, `1` `rotated_page`.

### 4.1. Flujo de resolución mediante `overrides/`

Nunca edites a mano los archivos generados en `corpus/*/raw/` ni en `corpus/*/sections/`. Toda corrección verificada visualmente contra `.master.png` o `.web.webp` se registra como un archivo JSON en [`overrides/`](../overrides/README.md):

- **Corrección de página**: `overrides/<sourceId>/pages/pXXXX.override.json` (ejemplo real: [`overrides/haynes/pages/p0074.override.json`](../overrides/haynes/pages/p0074.override.json)) para corregir `printedPage`, añadir notas verificadas o actualizar `reviewStatus`.
- **Corrección de tabla**: `overrides/<sourceId>/tables/<tableSlug>.override.json` (ejemplos reales: [`overrides/ford-training-es/tables/tbl_ford-training-es_p0004-01.override.json`](../overrides/ford-training-es/tables/tbl_ford-training-es_p0004-01.override.json) y [`overrides/haynes/tables/tbl_haynes_p0075-01.override.json`](../overrides/haynes/tables/tbl_haynes_p0075-01.override.json)) para sustituir filas verificadas y estado de revisión tras cotejo visual.

**Reglas obligatorias**:

1. Incluir siempre `verifiedBy`, `verifiedAt` y la evidencia (`evidencePageId` / `evidenceFigureId`).
2. Nunca elevar una tabla o página a `human_verified` si quedan filas o bloques sin cotejar visualmente.
3. Si dos fuentes reportan valores distintos (ej. `88–118 Nm` en `ford-training-es` p5 vs. `89–117 Nm` en `ford-workshop-es` p544), conservar ambos valores con su atribución y marcar la discrepancia.

---

## 5. Re-ejecución tras aplicar overrides o cambios de código

Después de crear o modificar archivos en `overrides/`, reprocesa únicamente las etapas afectadas y regenera los reportes de control:

```bash
# 1. Re-aplicar overrides de tablas/figuras y reconstruir Markdown canónico
pnpm probe figures --source <sourceId> --pages <página> --force
pnpm probe convert --source <sourceId> --pages <página> --force

# 2. Regenerar manifiesto maestro, cola de revisión e índices
pnpm probe manifest
pnpm probe review-queue
pnpm probe index

# 3. Validar integridad de esquemas, hashes SHA-256 de originales y referencias cruzadas
pnpm probe validate --verify-originals

# 4. Re-evaluar métricas de calidad sobre la muestra extendida (33 págs / 13 verificadas)
pnpm probe evaluate
```

Si modificas esquemas Zod en `packages/core/src/schemas.ts`, regenera los contratos JSON Schema antes de validar o hacer commit:

```bash
pnpm --filter @probe/core generate:schemas
git diff --exit-code schemas/
```

---

## 6. Verificación de cero fugas antes de publicar (`PROBE_PROFILE=public`)

Antes de cualquier despliegue público o push a `main`, ejecuta la compilación estrictamente pública y verifica que no se haya emitido ningún activo o ruta privada:

```bash
PROBE_PROFILE=public pnpm --filter @probe/site build
```

Comprobaciones obligatorias (automatizadas también en [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)):

1. No existe `site/dist/media/corpus/`.
2. No existe `site/dist/md/manuals/`.
3. No existen subdirectorios de capítulos/secciones privadas dentro de `site/dist/manuals/`.
4. `pnpm typecheck` y `pnpm test` pasan sin errores.
