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

Tras la calibración de Fase 3 (`v3.1.0`) y los lotes de revisión multi-agente de Onda 2, [`reports/review-queue-summary.md`](../reports/review-queue-summary.md) y `reports/review-queue.jsonl` priorizan **1.834 ítems** abiertos (reducción desde `1.885` post-Onda 1 y `1.868` post-piloto):

- **Por prioridad**: `247 critical`, `141 high`, `1184 medium`, `262 low`.
- **Por fuente**: `36` en `ford-training-es`, `1313` en `ford-workshop-es`, `485` en `haynes`.
- **Por tipo (`issueType`)**: `1157` `multi_column_reading_order`, `260` `other`, `156` `torque_or_spec_verification`, `94` `table_reconstruction_needed`, `76` `electrical_schematic_low_ocr`, `41` `handwritten_or_damaged`, `31` `diagnostic_procedure_review`, `16` `false_negative_recovery`, `2` `multi_block_table_alignment`, `1` `rotated_page`.

### 4.1. Flujo de resolución mediante `overrides/` (`DeclarativeOverrideSchema`)

Nunca edites a mano los archivos generados en `corpus/*/raw/` ni en `corpus/*/sections/`. Toda corrección verificada visualmente contra `.master.png` o `.web.webp` se registra como JSON declarativo en [`overrides/`](../overrides/README.md) conforme a [`schemas/v1/declarative-override.schema.json`](../schemas/v1/declarative-override.schema.json):

- **Corrección de página**: `overrides/<sourceId>/pages/pXXXX.override.json` (ejemplo real: [`overrides/ford-workshop-es/pages/p0574.override.json`](../overrides/ford-workshop-es/pages/p0574.override.json)).
- **Corrección de tabla**: `overrides/<sourceId>/tables/<tableSlug>.override.json` (ejemplo real: [`overrides/haynes/tables/tbl_haynes_p0075-01.override.json`](../overrides/haynes/tables/tbl_haynes_p0075-01.override.json); usa `"suppress": true` para falsos positivos de índice/dibujo).

**Reglas obligatorias**:

1. Incluir siempre `reviewer` (`id`, `reviewerType`, `timestamp`), `visualEvidence`, `originalExtractedContent`, `correctedContent` y `correctionReason`.
2. **Prohibido marcar `"human_verified"` por agentes de IA**: usar únicamente `"agent_reviewed"`, `"multi_agent_cross_checked"`, `"disputed"` o `"unresolved_illegible"` (`reviewerType: "human"` requerido para `"human_verified"`).
3. Preservar discrepancias entre fuentes (`1-4-2-5-3-6` vs `1-2-3-4-5-6`, `88–118 Nm` vs `89–117 Nm`, `F/P INJ` `30 A` vs `36 A`) y dejar en `pendingUncertainties` / `unresolved_illegible` cualquier dato ilegible sin inventar cifras.

---

## 5. Re-ejecución tras aplicar overrides, índice técnico o cambios de código

Gracias a [`computeOverridesDigestForPage`](../packages/pipeline/src/shared.ts), `figures` y `convert` invalidan automáticamente las páginas cuyo `.override.json` cambió **sin necesidad de `--force`**:

```bash
# 1. Re-aplicar overrides de forma incremental (sin --force)
OMP_THREAD_LIMIT=1 pnpm probe figures --full --concurrency 6
OMP_THREAD_LIMIT=1 pnpm probe convert --full

# 2. Regenerar manifiesto, cola de revisión, chunks e índices
pnpm probe manifest
pnpm probe review-queue
pnpm probe chunk
pnpm probe index

# 3. Validar integridad completa (esquemas, hashes PDF, overrides, índice técnico y benchmark)
pnpm probe validate --verify-originals

# 4. Re-evaluar el benchmark de 20 consultas
pnpm probe eval-queries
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
2. No existe `site/dist/md/manuals/`, `site/dist/md/chunks/manuals/` ni `site/dist/overrides/`.
3. No existen subdirectorios de capítulos/secciones privadas dentro de `site/dist/manuals/`.
4. `site/dist/index/technical/*.jsonl` y `site/dist/index/chunks.jsonl` no contienen elementos `private_only` ni rutas `corpus/` u `overrides/`.
5. `pnpm -r typecheck` y `pnpm test` pasan sin errores.

---

## 7. Compilación y vista previa local de `Probe Archive` (`site/`)

Para inspeccionar en navegador la aplicación web completa con los 3 manuales, el visor paralelo y Pagefind local:

```bash
# 1. Compilar el sitio completo en perfil completo de producción (o private local)
pnpm site:build:complete
# Alternativa sin versionado content-hash:
# pnpm site:build:private

# 2. Servir site/dist/ localmente en modo solo lectura
pnpm site:preview
# Equivalente directo:
# PROBE_PROFILE=private pnpm --filter @probe/site preview -- --host 127.0.0.1 --port 4321
```

Para desarrollo en vivo o validación estrictamente pública:

```bash
pnpm site:dev          # Desarrollo local (prepara contenido private y abre astro dev)
pnpm site:build:public # Compilación estrictamente pública para verificar cero fugas
```

---

## 8. Operación de releases inmutables, Cloudflare Workers Static Assets y R2

Todo el ciclo de empaquetado, validación, vista previa en dos orígenes, subida incremental a R2, despliegue, rollback y poda segura se ejecuta mediante comandos TypeScript idempotentes sobre `workspace/releases/<releaseId>/` (sin Python ni scripts shell complejos).

### 8.1. Flujo estándar de release completo (`complete`)

```bash
# 1. Preparar snapshot inmutable (compila sitio completo y enlaza media content-hash sin duplicar disco)
pnpm release:prepare --profile complete --media-base-url https://media.probe-kb.example --site-url https://kb.probe-kb.example

# 2. Validar invariantes del release (tamaños Workers < 25 MiB, <= 20.000 archivos, URLs R2 y manifest.json)
pnpm release:validate --release-id <releaseId>

# 3. Inspeccionar en dos orígenes locales simulando Workers (:4321) + R2 (:4322)
pnpm release:preview --release-id <releaseId>

# 4. Verificar delta contra R2 sin borrar versiones anteriores
pnpm release:plan --release-id <releaseId> --remote r2-probe --bucket probe-archive-media

# 5. Subir solo los objetos multimedia nuevos (rclone copy --ignore-existing)
pnpm release:upload-media --release-id <releaseId> --remote r2-probe --bucket probe-archive-media

# 6. Desplegar web/ mediante Wrangler Static Assets (requiere PROBE_ENV=production-access para fuentes privadas; --dry-run simula sin red)
pnpm release:deploy --release-id <releaseId> --dry-run

# 7. Verificar el despliegue activo (o probar localmente con --spawn-local; en producción usar CF_ACCESS_CLIENT_ID/SECRET)
pnpm release:verify --release-id <releaseId> --spawn-local
```

### 8.2. Rollback y poda segura de medios (`prune-media`)

- **Rollback instantáneo**: cada release usa nombres `<stem>.<sha256_12>.<ext>` en R2 y nunca borra objetos al desplegar. Para volver a un snapshot previo sin re-subir medios:
  ```bash
  pnpm release:rollback --to <releaseIdAnterior> --dry-run
  ```
  (Omite `--dry-run` solo cuando quieras ejecutar el despliegue de rollback en Cloudflare Workers con `PROBE_ENV=production-access`).
- **Poda controlada**: para limpiar objetos R2 bajo `media/` que ya no referencia ninguno de los últimos `N` releases ni ningún release actualmente desplegado:
  ```bash
  pnpm release:prune-media --remote r2-probe --bucket probe-archive-media --keep-last 5 --dry-run
  ```
  Ejecuta siempre primero con `--dry-run` y confirma que `deleteCount` coincide con lo esperado antes de aplicar cambios reales.

### 8.3. Bundle precalculado y operación de `@probe/api` (`/v1`)

1. **Generar o reconstruir el artefacto API sincronizado para una release existente**:
   ```bash
   pnpm api:build-bundle --release-id <releaseId> --api-url https://api.probearchive.org
   ```
   Emite `workspace/api-bundles/<releaseId>/retrieval-bundle.json` (y `.json.gz`, `.sha256` y `retrieval-bundle-manifest.json`) sin mutar `workspace/releases/<releaseId>/` ni duplicar PDFs ni medios de R2. `pnpm release:prepare` también genera este bundle automáticamente para cada nueva release.
2. **Arrancar el servicio Node.js 24 localmente (solo lectura)**:
   ```bash
   # En perfil completo (fuentes private_only): requiere loopback o PROBE_API_ACCESS_MODE=bearer-token / cloudflare-access
   PROBE_API_HOST=127.0.0.1 PROBE_API_PORT=4380 PROBE_API_ACCESS_MODE=local-loopback pnpm api:start
   ```
   Comprueba `/health` y `/v1/openapi.json` (`docs/openapi/v1.openapi.json`, regenerable con `pnpm api:openapi`).
3. **Despliegue en contenedor Docker / Coolify (`api.probearchive.org`) y rollback sincronizado**:
   - Configura las variables en [`deploy/api/.env.api.example`](../deploy/api/.env.api.example) (por defecto `PROBE_API_ACCESS_MODE=bearer-token`; o `cloudflare-access` exigiendo `PROBE_API_CF_ACCESS_CLIENT_ID` + `PROBE_API_CF_ACCESS_CLIENT_SECRET` o `PROBE_API_ORIGIN_SHARED_SECRET`) y monta en solo lectura (`/data/api-bundle:ro`) únicamente `workspace/api-bundles/<releaseId>/` usando [`deploy/api/Dockerfile`](../deploy/api/Dockerfile) y [`deploy/api/docker-compose.coolify.yaml`](../deploy/api/docker-compose.coolify.yaml).
   - Para **rollback sincronizado** tras revertir la web estática (`pnpm release:rollback --to <prevReleaseId>`), apunta `PROBE_API_BUNDLE_HOST_DIR` / `/data/api-bundle` al directorio `workspace/api-bundles/<prevReleaseId>/` y reinicia el contenedor; los `ETag` y `X-Probe-Release-Id` cambian de forma determinista con la release activa.
   - Consulta [`docs/api-and-mcp-readiness.md`](./api-and-mcp-readiness.md) para el diseño completo y preparación hacia la Fase 7 (MCP).

---

## 9. Copias de seguridad (3-2-1) y recuperación ante desastre total

Consulta el desglose completo por niveles en [`docs/storage-and-deployment.md`](./storage-and-deployment.md) y [`reports/phase5-storage-and-cost-report.md`](../reports/phase5-storage-and-cost-report.md).

### 9.1. Generación y verificación regular de backups

```bash
# Generar/actualizar workspace/backups/recovery-manifest.json (Niveles 1, 2 y 3)
pnpm backup:manifest

# Verificar integridad SHA-256 de Tier 1 (irreemplazable) contra el manifiesto
pnpm backup:verify --tier1-only

# Verificación completa incluyendo Tier 2 (corpus/ regenerable costoso)
pnpm backup:verify
```

### 9.2. Runbook de recuperación ante pérdida total del equipo local

1. **Preparar entorno y herramientas nativas**:
   ```bash
   git clone <url-del-repositorio-git> probe-repository
   cd probe-repository
   pnpm install --frozen-lockfile
   pnpm bootstrap:tools
   pnpm probe doctor --require-release-tools
   ```
2. **Restaurar el Nivel 1 irreemplazable desde copia externa cifrada**:
   - Restaurar `sources/originals/*.pdf` y protegerlos de inmediato (`chmod 0444 sources/originals/*.pdf`).
   - Verificar que `sources/registry.yaml`, `sources/export-profiles.yaml`, `overrides/`, `knowledge/`, `projects/` y `benchmarks/` coinciden con el repositorio Git y/o copia de seguridad.
   - Comprobar los digests SHA-256 bit a bit:
     ```bash
     pnpm probe validate --verify-originals
     ```
3. **Restaurar o regenerar el Nivel 2 (`corpus/`)**:
   - **Vía rápida** (recomendada): restaurar `corpus/` desde NAS/backup cifrado y verificar con `pnpm backup:verify`.
   - **Vía desde cero** (si solo sobrevive el Nivel 1): regenerar el corpus completo a partir de los PDFs originales con las etapas `inventory`, `segment`, `extract`, `ocr`, `figures`, `convert` y reaplicar automáticamente los `93` `overrides/` por digest SHA-256.
4. **Reconstruir el Nivel 3 (`site/dist/` y `workspace/releases/`) y validar**:
   ```bash
   pnpm typecheck
   pnpm test
   # Simulación local en dos orígenes (por defecto PROBE_ENV=local-preview)
   PROBE_ENV=local-preview pnpm release:prepare --profile complete --site-url http://127.0.0.1:4321 --media-base-url http://127.0.0.1:4322
   pnpm release:validate --allow-local-urls
   pnpm release:verify --spawn-local
   # En entorno real de producción, carga tus dominios efectivos en .env y ejecuta sin --spawn-local:
   # pnpm release:verify --release-id <releaseId>
   ```
   > **Nota:** `pnpm backup:manifest` y `pnpm backup:verify` auditan únicamente hashes SHA-256 locales en este equipo; conserva aparte tus copias 3-2-1 externas cifradas (incluidos `.git/` y credenciales `.env` / `rclone.conf`).
