# Almacenamiento y Despliegue Estático (`docs/storage-and-deployment.md`)

Este documento define la estrategia de almacenamiento, separación Git vs. activos binarios y despliegue estático de `probe-repository` sobre **Cloudflare Workers Static Assets (`wrangler.jsonc`) + Cloudflare R2** (compatible S3), sin bases de datos ni servicios residentes. Para la guía paso a paso en Cloudflare (Access, tokens mínimos, buckets y comandos), consulta [`docs/cloudflare-deployment-guide.md`](./cloudflare-deployment-guide.md) y el informe [`reports/phase5-storage-and-cost-report.md`](../reports/phase5-storage-and-cost-report.md).

---

## 1. Separación estricta: Git ligero vs. almacén binario externo

Conforme a [`AGENTS.md`](../AGENTS.md) y [`.gitignore`](../.gitignore), el repositorio distingue dos planos físicos:

| Plano | Directorios y archivos | Versionado en Git | Propósito |
| :--- | :--- | :--- | :--- |
| **Git ligero (canónico y auditable)** | `sources/registry.yaml`, `sources/export-profiles.yaml`, `overrides/`, `knowledge/` (incl. `_technical-index/`), `benchmarks/`, `projects/`, `packages/`, `site/`, `schemas/`, `reports/`, `docs/`, `scripts/`, `tests/` | **Sí** | Contratos Zod/JSON Schema, pipeline, conocimiento curado, índice técnico de 10 dominios (`61` registros), correcciones declarativas (`93` JSON) y reportes de auditoría. |
| **Almacén binario externo (privado)** | `sources/originals/` (`612.786.914 B` / `584,40 MiB`), `corpus/` (`3.848.683.996 B` / `3,58 GiB`), `workspace/` (`622.196.244 B` / `593,37 MiB` físicos en disco; `releases/` enlaza en duro `media/` sobre `corpus/`) | **No** (excluido en `.gitignore`) | PDFs originales `chmod 0444`, segmentos `qpdf`, maestros `.master.png`, derivados `.web.webp`, OCR TSV/TXT, cachés, artefactos de release (`workspace/releases/`) y manifiestos de backup (`workspace/backups/`). |

> **Portabilidad de correcciones**: las correcciones visuales humanas viven en [`overrides/`](../overrides/README.md) como archivos JSON ligeros versionados en Git (`overrides/<sourceId>/{pages,tables}/*.override.json`). Al regenerar `corpus/` en otra máquina tras un `git clone`, el pipeline reaplica estas correcciones automáticamente en `figures` y `convert`.

---

## 2. Perfiles de publicación (`sources/export-profiles.yaml`)

La visibilidad del contenido se controla de forma declarativa en [`sources/export-profiles.yaml`](../sources/export-profiles.yaml) mediante `PROBE_PROFILE`:

- **`public`** (perfil por defecto, `editionKind: "curated_ci"`, `mediaVersioning: "none"`, `accessRecommendation: "open_public"`): incluye únicamente `publicationStatus: "public"` (`knowledge/` y `projects/`), excluye `corpus/` (`includeCorpusManuals: false`) y etiquetas `personal_note` / `do_not_publish`. Permite citas bibliográficas a fuentes registradas en `sources/registry.yaml` sin exponer cuerpos privados ni imágenes.
- **`complete`** (`editionKind: "complete_edition"`, `mediaVersioning: "content-hash"`, `accessRecommendation: "authenticated_or_authorized"`): perfil canónico de producción privada/autorizada con los 3 manuales (`ford-training-es`, `ford-workshop-es`, `haynes`), conocimiento curado, proyectos, `/overrides/` y medios versionados por hash de contenido (`<stem>.<sha256_12>.<ext>`) para despliegue en Cloudflare Workers Static Assets (`"workers_dev": false`, `"preview_urls": false`) + R2 detrás de Cloudflare Access.
- **`private`** (`editionKind: "work_local"`, `mediaVersioning: "none"`, `accessRecommendation: "local_only"`): exportación local completa (`public`, `private_only`, `restricted_unknown`), incluyendo `corpus/`, páginas maestras/web, figuras y tablas.
- **`full_public_corpus`** (`editionKind: "complete_edition"`, `mediaVersioning: "content-hash"`, `accessRecommendation: "open_public"`): perfil futuro configurable para publicar el corpus documental junto a conocimiento y proyectos **únicamente** cuando las fuentes correspondientes en `sources/registry.yaml` hayan sido autorizadas y promocionadas explícitamente a `publicationStatus: "public"` (restringido a `allowedPublicationStatuses: ["public"]` y manteniendo excluidas `personal_note` y `do_not_publish`).

---

## 3. Estrategia Cloudflare Workers Static Assets + Cloudflare R2

### 3.1. Por qué `public` va directo a Workers Static Assets

La compilación pública (`PROBE_PROFILE=public pnpm --filter @probe/site build`) genera **34 páginas HTML** (`16` chunks públicos, `61` registros del índice técnico de 10 dominios, hubs `/search/`, `/diagnostics-hub/`, `/llms/`, `/about/methodology/` e índice Pagefind; **`158` archivos / `3.747.821 B` / `3,57 MiB`** en `site/dist/`) sin rutas `manuals/`, `overrides/`, `md/manuals/`, `md/chunks/manuals/`, activos `media/corpus/` ni rutas `corpus/` u `overrides/` dentro de `/index/technical/*.jsonl`. Al no contener binarios pesados ni miles de imágenes, cabe holgadamente en los límites gratuitos de **Cloudflare Workers Static Assets** (`20.000` archivos y `25 MiB` por archivo) y se valida automáticamente en [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

### 3.2. Por qué la edición completa usa Cloudflare R2 + versionado por content-hash

El release completo desplegado en producción (`20261202t153507z-complete-63007ed`, perfil `complete` sobre [`https://probearchive.org`](https://probearchive.org) y [`https://media.probearchive.org`](https://media.probearchive.org)) genera **164 páginas HTML** y **11.175 archivos totales** desacoplados en dos artefactos dentro de `workspace/releases/<releaseId>/`:

1. **`web/` (`site/dist/` sin `media/`)**: **`1.495` archivos (`90.012.643 B` / `85,84 MiB`)**, archivo mayor **`2.450.968 B` (`2,34 MiB`, `index/figures.jsonl`)**, muy por debajo de los límites gratuitos de **Cloudflare Workers Static Assets** (`<= 20.000` archivos y `<= 25 MiB` por archivo; sin Worker JS dinámico mediante [`wrangler.jsonc`](../wrangler.jsonc) con `assets.not_found_handling: "404-page"`, `"workers_dev": false`, `"preview_urls": false` y [`site/public/.assetsignore`](../site/public/.assetsignore)). Incluye HTML, Pagefind, `1.003` Markdown (`/md/...`, con `859` chunks), `20` índices JSON/JSONL (`/index/*.json(l)` e `/index/technical/*.jsonl`), `/overrides/`, `robots.txt`, `_headers` y `404.html`.
2. **`media/` (bucket privado R2 `probe-archive-media`)**: **`9.680` objetos multimedia** (`4.840` maestros `.master.png` = `1.576.935.103 B` + `4.840` derivados `.web.webp` = `1.082.715.542 B`, total **`2.659.650.645 B` / `2,48 GiB` / `2,660 GB` decimales**) enlazados en duro (`0 B` duplicados en local). Cada archivo usa nombre inmutable por hash (`<stem>.<sha256_12>.<ext>`) generado por [`packages/core/src/media.ts`](../packages/core/src/media.ts) y [`site/scripts/prepare-content.ts`](../site/scripts/prepare-content.ts); `rclone copy --header-upload` fija `Cache-Control: public, max-age=31536000, immutable` en cada objeto y **evita re-subir medios sin cambios** entre releases (`9.680/9.680` objetos reutilizados en `pnpm release:plan --prev`).

Cuando `PUBLIC_MEDIA_BASE_URL` está definida:
- HTML, MDX, `/md/...`, `/md/chunks/...`, `/index/{sections,chunks,figures,tables,pages,technical/*}.jsonl` y `/llms.txt` resuelven `webUrl`/`masterUrl` hacia `${PUBLIC_MEDIA_BASE_URL}/media/...<hash12>.<ext>`.
- Los registros técnicos en `/index/technical/*.jsonl` conservan además los identificadores y rutas canónicas de procedencia (`corpus/...`, `overrides/...`) para trazabilidad auditable.
- En el visor paralelo, el navegador carga únicamente el `.web.webp` activo y descarga el `.master.png` solo bajo petición explícita (zoom/enlace al maestro).

Para proteger material `private_only`, la política normativa de [`AGENTS.md`](../AGENTS.md) §3 requiere que tanto el Worker como el dominio R2 operen tras **Cloudflare Access** (Zero Trust). La auditoría del estado abierto temporal actual y las decisiones pendientes constan en [`reports/phase5-closure-and-production-audit.md`](../reports/phase5-closure-and-production-audit.md), y la guía operativa en [`docs/cloudflare-deployment-guide.md`](./cloudflare-deployment-guide.md) y [`reports/phase5-storage-and-cost-report.md`](../reports/phase5-storage-and-cost-report.md).

### 3.3. Flujo automatizado de release (`pnpm release:*` con `rclone` y `wrangler`)

El repositorio proporciona una CLI determinista en TypeScript (`packages/pipeline/src/release/`) sobre **`rclone` oficial fijado (`v1.76.0`)** y `wrangler` (`4.169.1`) sin dependencias Python ni shells intermedios (no usar `rclone 1.60.1-DEV` de Ubuntu `apt`):

```bash
# 1. Preparar un release inmutable completo (hardlinks media/ + web/ + manifest.json)
pnpm release:prepare --profile complete --media-base-url https://media.probe-kb.example --site-url https://kb.probe-kb.example

# 2. Validar invariantes de release (tamaños, _headers sin concatenaciones, ausencia de /home/, manifest y URLs)
pnpm release:validate --release-id <releaseId>

# 3. Calcular plan incremental contra el remoto R2 (rclone copy --ignore-existing, nunca sync destructivo)
pnpm release:plan --release-id <releaseId> --remote r2-probe --bucket probe-archive-media

# 4. Previsualizar localmente en dos orígenes (web :4321 + media :4322 con CORS/headers)
pnpm release:preview --release-id <releaseId>

# 5. Subir únicamente objetos multimedia nuevos a R2 y desplegar web/ con Wrangler (requiere PROBE_ENV=production-access para fuentes privadas)
pnpm release:upload-media --release-id <releaseId> --remote r2-probe --bucket probe-archive-media --dry-run
pnpm release:deploy --release-id <releaseId> --dry-run

# 6. Verificar HTTP tras el despliegue y gestionar rollback / poda segura de medios huérfanos
pnpm release:verify --release-id <releaseId> --spawn-local
pnpm release:rollback --to <releaseIdAnterior> --dry-run
pnpm release:prune-media --remote r2-probe --bucket probe-archive-media --keep-last 5 --dry-run
```

> **Invariante crítica**: la subida a R2 usa **siempre `rclone copy --ignore-existing`** (nunca `sync` ni borrado automático durante un despliegue), garantizando que los releases anteriores en Workers Static Assets sigan teniendo sus objetos `content-hash` intactos para rollback instantáneo con cero re-subidas.

---

## 4. Política de copias de seguridad (regla 3-2-1 en 3 niveles)

Dado que `sources/originals/` (`584,40 MiB`) y `corpus/` (`3,58 GiB` en disco) no se versionan en Git, la estrategia distingue **3 niveles de criticidad** medidos con `pnpm backup:manifest` (`workspace/backups/recovery-manifest.json`):

- **Nivel 1 — Irreemplazable (`275` archivos, `~588,7 MiB` en `recovery-manifest.json`, excluyendo `.git/` y `node_modules/`)**: `sources/originals/` (`chmod 0444`), `sources/registry.yaml`, `sources/export-profiles.yaml`, `overrides/`, `knowledge/`, `projects/`, `benchmarks/`, `schemas/`, `packages/`, `docs/`, `scripts/`, `tests/`, `.github/` y configuraciones raíz (`wrangler.jsonc`, `.env.example`, etc.); además, respaldar el historial `.git/` en remoto Git privado/espejo. Debe replicarse con **regla 3-2-1** (SSD local + NAS/unidad externa cifrada + copia externa privada cifrada).
- **Nivel 2 — Regenerable costoso (`20.830` archivos, `3,59 GiB` en `recovery-manifest.json`)**: artefactos de `corpus/` (maestros `.master.png`, `.web.webp`, OCR TSV/TXT, recortes y árbol documental) junto con `reports/`. Se recomienda incluirlo en la copia externa/NAS para acelerar restauraciones sin depender de recomputar OCR.
- **Nivel 3 — Regenerable rápido**: `workspace/exports/`, `workspace/releases/` y `site/dist/` (se reconstruyen íntegramente con `pnpm release:prepare` en `< 30 s`).

Para auditar el estado e integridad bit a bit local de los archivos y originales:

```bash
pnpm backup:manifest
pnpm backup:verify --tier1-only
pnpm probe validate --verify-originals
```

> **Distinción importante:** `pnpm backup:manifest` y `pnpm backup:verify` solo calculan y comprueban **integridad SHA-256 local en disco**; no crean ni suben copias de seguridad externas por sí solos. Las copias cifradas reales (NAS local + copia fuera de sitio) deben ejecutarse y probarse por separado (incluyendo `.git/` y credenciales locales excluidas del repositorio).
