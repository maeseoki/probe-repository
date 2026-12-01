# Almacenamiento y Despliegue Estático (`docs/storage-and-deployment.md`)

Este documento define la estrategia de almacenamiento, separación Git vs. activos binarios y despliegue estático de `probe-repository` sobre **Cloudflare Pages + Cloudflare R2** (compatible S3), sin bases de datos ni servicios residentes.

---

## 1. Separación estricta: Git ligero vs. almacén binario externo

Conforme a [`AGENTS.md`](../AGENTS.md) y [`.gitignore`](../.gitignore), el repositorio distingue dos planos físicos:

| Plano | Directorios y archivos | Versionado en Git | Propósito |
| :--- | :--- | :--- | :--- |
| **Git ligero (canónico y auditable)** | `sources/registry.yaml`, `sources/export-profiles.yaml`, `overrides/`, `knowledge/` (incl. `_technical-index/`), `benchmarks/`, `projects/`, `packages/`, `site/`, `schemas/`, `reports/`, `docs/`, `scripts/`, `tests/` | **Sí** | Contratos Zod/JSON Schema, pipeline, conocimiento curado, índice técnico de 10 dominios (`61` registros), correcciones declarativas (`93` JSON) y reportes de auditoría. |
| **Almacén binario externo (privado)** | `sources/originals/` (`585M` / `584,40 MiB` lógicos, `612,79 MB`), `corpus/` (`3,7G` físicos), `workspace/` (`27M` físicos incrementales sobre `corpus/` en `exports/private/`) | **No** (excluido en `.gitignore`) | PDFs originales `chmod 0444`, segmentos `qpdf`, maestros `.master.png`, derivados `.web.webp`, OCR TSV/TXT, cachés y exportaciones locales. |

> **Portabilidad de correcciones**: las correcciones visuales humanas viven en [`overrides/`](../overrides/README.md) como archivos JSON ligeros versionados en Git (`overrides/<sourceId>/{pages,tables}/*.override.json`). Al regenerar `corpus/` en otra máquina tras un `git clone`, el pipeline reaplica estas correcciones automáticamente en `figures` y `convert`.

---

## 2. Perfiles de publicación (`sources/export-profiles.yaml`)

La visibilidad del contenido se controla de forma declarativa en [`sources/export-profiles.yaml`](../sources/export-profiles.yaml) mediante `PROBE_PROFILE`:

- **`public`** (perfil por defecto): incluye únicamente `publicationStatus: "public"` (`knowledge/` y `projects/`), excluye `corpus/` (`includeCorpusManuals: false`) y etiquetas `personal_note` / `do_not_publish`. Permite citas bibliográficas a fuentes registradas en `sources/registry.yaml` sin exponer cuerpos privados ni imágenes.
- **`private`**: exportación local completa (`public`, `private_only`, `restricted_unknown`), incluyendo `corpus/`, páginas maestras/web, figuras y tablas.
- **`full_public_corpus`**: perfil futuro configurable para publicar el corpus documental junto a conocimiento y proyectos **únicamente** cuando las fuentes correspondientes en `sources/registry.yaml` hayan sido autorizadas y promocionadas explícitamente a `publicationStatus: "public"` (restringido a `allowedPublicationStatuses: ["public"]` y manteniendo excluidas `personal_note` y `do_not_publish`).

---

## 3. Estrategia Cloudflare Pages + Cloudflare R2

### 3.1. Por qué `public` va directo a Cloudflare Pages

La compilación pública (`PROBE_PROFILE=public pnpm --filter @probe/site build`) genera en Fase 4 **34 páginas HTML** (`16` chunks públicos, `61` registros del índice técnico de 10 dominios, hubs `/search/`, `/diagnostics-hub/`, `/llms/`, `/about/methodology/` e índice Pagefind; **`155` archivos / `3.714.109 B` / `3,54 MiB`** en `site/dist/`, con mayor archivo `index/search-catalog.json` de `192.124 B`) en **`~6,5–7,2 s`**, sin rutas `manuals/`, `overrides/`, `md/manuals/`, `md/chunks/manuals/`, activos `media/corpus/` ni rutas `corpus/` u `overrides/` dentro de `/index/technical/*.jsonl`. Al no contener binarios pesados ni miles de imágenes, puede desplegarse directamente en **Cloudflare Pages** dentro de los límites gratuitos estándar y se valida automáticamente en [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

### 3.2. Por qué un despliegue completo usa Cloudflare R2 + `PUBLIC_MEDIA_BASE_URL`

La compilación completa local (`PROBE_PROFILE=private`) genera **164 páginas HTML** y **11.171 archivos** (**`2.746.691.914 B` / `2,56 GiB`** lógicos en `site/dist/`), de los cuales **`9.680` son archivos multimedia** (`p*.master.png`, `p*.web.webp` y recortes de figuras, `2.659.650.645 B`). Al activar `PUBLIC_MEDIA_BASE_URL` (p. ej. `"https://media.probe-kb.example"`), `site/dist/` omite los medios binarios y ocupa únicamente **`88.988.953 B` (`84,87 MiB`) en `1.491` archivos**, manteniendo `/overrides/` por tratarse de perfil `private`, con todos los archivos muy por debajo del límite de `25 MiB` por archivo de Cloudflare Pages (mayor archivo: `2.403.901 B`). En local, el visor carga por defecto solo la página WebP activa y descarga `.master.png` únicamente bajo petición explícita del usuario.

Para resolverlo, [`site/scripts/prepare-content.ts`](../site/scripts/prepare-content.ts) y `pnpm probe export` / `pnpm probe index` soportan la variable de entorno **`PUBLIC_MEDIA_BASE_URL`** (o la opción `--media-base-url <url>` en CLI, o `mediaBaseUrl` en `export-profiles.yaml`):

1. Cuando `PUBLIC_MEDIA_BASE_URL` está definida (por ejemplo `https://media.probe-kb.example`), `prepare-content.ts`:
   - Prefija todas las URLs `/media/...` de imágenes y maestros en HTML, MDX, `/md/...`, `/md/chunks/...`, `/index/{sections,chunks,figures,tables,pages}.jsonl` y `llms.txt` con `${PUBLIC_MEDIA_BASE_URL}/media/...` (mientras `/index/technical/*.jsonl` conserva las rutas canónicas relativas al repositorio `corpus/` y `overrides/` para trazabilidad).
   - **Omite el enlace/copia** de los **9.680** binarios dentro de `site/public/media/` (`if (mediaBase) return;` en `copyAsset`).
2. De este modo, **Cloudflare Pages** aloja únicamente el sitio HTML, `/technical-index/`, CSS/JS, Pagefind, `/md/...`, `/index/*.json(l)`, `/overrides/` (solo en `private`) y `/llms.txt` (`~84,87 MiB` en `site/dist/` sin `media/`), mientras **Cloudflare R2** (compatible S3, sin cargos de egress público) sirve los activos multimedia estáticos bajo `/media/corpus/...`. Consulta las mediciones completas en [`reports/phase4-performance-and-limitations.md`](../reports/phase4-performance-and-limitations.md).
3. Para un despliegue privado autenticado (`private` o `full_public_corpus` privado), el sitio en Pages y el bucket/worker de R2 deben protegerse detrás de **Cloudflare Access** (Zero Trust) para no exponer material `private_only` al público general.

### 3.3. Comandos de referencia con `rclone` y `wrangler`

#### Subida de activos multimedia a Cloudflare R2

Primero genera una exportación local o sincroniza el árbol `media/` hacia el bucket R2 (requiere remote `r2:` configurado con credenciales S3 de R2 en `rclone`):

```bash
# 1. Exportar el perfil completo en un directorio temporal (hardlinks locales sin duplicar disco)
pnpm probe export --profile private --out-dir workspace/exports/private

# 2. Sincronizar solo los activos multimedia hacia R2 (bucket ejemplo: probe-media)
rclone sync workspace/exports/private/media/ r2:probe-media/media/ \
  --transfers 16 \
  --checkers 32 \
  --fast-list \
  --progress
```

#### Compilación y despliegue en Cloudflare Pages

```bash
# Despliegue estrictamente público (sin corpus privado)
PROBE_PROFILE=public pnpm --filter @probe/site build
npx wrangler pages deploy site/dist --project-name probe-kb

# Despliegue completo (protegido tras Cloudflare Access) apuntando medios a R2
PROBE_PROFILE=private PUBLIC_MEDIA_BASE_URL="https://media.probe-kb.example" \
  pnpm --filter @probe/site build
npx wrangler pages deploy site/dist --project-name probe-kb-private
```

---

## 4. Política de copias de seguridad (regla 3-2-1)

Dado que `sources/originals/` (`584,40 MiB`) y `corpus/` (`3,7 GiB` en disco) no se versionan en Git:

- **3 copias** del conjunto `sources/originals/` + `corpus/` + `overrides/`: copia de trabajo local, copia en NAS/unidad externa cifrada y copia remota fuera de sitio (por ejemplo bucket privado en R2 o almacenamiento S3 compatible con cifrado en reposo).
- **2 soportes distintos**: SSD local de trabajo + almacenamiento externo/objeto.
- **1 copia externa (off-site)**: sincronizada tras cada hito de ingesta o lote de overrides verificados.

Antes y después de restaurar o migrar una copia de `sources/originals/`, verifica siempre la integridad bit a bit contra `sources/registry.yaml`:

```bash
pnpm probe validate --verify-originals
```
