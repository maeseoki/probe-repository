# Probe Repository

Base de conocimiento técnico del **Ford Probe**, pipeline reproducible de archivo documental y plataforma de publicación estática optimizada tanto para lectura humana como para consumo por LLMs.

## Estado del corpus y preservación a largo plazo

El proyecto separa estrictamente los **documentos fuente inmutables** ([`sources/`](./sources/originals/README.md)), la **extracción fiel privada** ([`corpus/`](./corpus/README.md)), las **correcciones verificadas versionadas** ([`overrides/`](./overrides/README.md)), el **conocimiento temático curado** ([`knowledge/`](./knowledge/)) y la **capa de presentación estática** (`site/`). Todo el contenido canónico se almacena en formatos abiertos y auditables (**Markdown + YAML frontmatter + JSON Schema**), sin bases de datos ni servicios permanentes.

- **Cobertura y estado actual (Fase 5 desplegada en producción; Fase 6 API operativa localmente)**: **1.935 / 1.935** páginas físicas ingeridas (`100 %`), **126** secciones del corpus (`141` unidades totales con conocimiento/proyectos, segmentadas en **859** chunks semánticos), **2.905** figuras, **298** tablas estructuradas, **61** registros técnicos en **10** dominios ([`knowledge/_technical-index/`](./knowledge/_technical-index/)), **93** overrides declarativos verificados visualmente (`41` `multi_agent_cross_checked`, `48` `agent_reviewed`, `4` `unresolved_illegible`, `0` `human_verified`) y **1.834** ítems abiertos en [`reports/review-queue-summary.md`](./reports/review-queue-summary.md). La release completa de producción **`20261202t153507z-complete-63007ed`** sirve **`Probe Archive`** en [`https://probearchive.org`](https://probearchive.org) (`164` HTML, `1.495` archivos web en **`85,84 MiB`** sobre **Cloudflare Workers Static Assets**, Worker `probe-archive`) + [`https://media.probearchive.org`](https://media.probearchive.org) (`9.680` medios versionados por hash en **`2,660 GB` decimales** sobre **Cloudflare R2 Standard**, bucket `probe-archive-media`); la edición curada `public` se compila y audita en CI (`34` HTML, `0` fugas privadas). En Fase 6 se añaden el motor compartido `@probe/retrieval` y la API HTTP `/v1` de solo lectura (`@probe/api`, OpenAPI 3.1.0, `Hit@1 100 %` en `queries-v1` y `87,5 %` `Hit@3` en holdout `queries-holdout-v2`) listos localmente con configuración Docker/Coolify para `api.probearchive.org` sin desplegar remotamente todavía. Consulta el cierre productivo de Fase 5 en [`reports/phase5-closure-and-production-audit.md`](./reports/phase5-closure-and-production-audit.md) y el diseño e informes de Fase 6 en [`docs/api-and-mcp-readiness.md`](./docs/api-and-mcp-readiness.md).
- Consulta [`AGENTS.md`](./AGENTS.md) para las reglas de gobernanza, rigor técnico y política de publicación (`public` vs `private_only`), y [`docs/cloudflare-deployment-guide.md`](./docs/cloudflare-deployment-guide.md) para el despliegue productivo paso a paso.

---

## Requisitos del sistema

- **Node.js 24** (`engines: >=22.0.0`)
- **pnpm** (`pnpm@11.5.1`) + **Wrangler** (`wrangler@4.169.1` fijado en `devDependencies`)
- **Herramientas nativas** (sin Python ni dependencias `pip` en el pipeline ordinario):
  - `qpdf`
  - `poppler-utils` (`pdfinfo`, `pdftotext`, `pdfimages`, `pdftoppm`, `pdftocairo`)
  - `tesseract-ocr` con idiomas `spa`, `eng` y `osd`
  - `fonts-dejavu-core` + `fontconfig` (necesarios para pruebas de rasterizado SVG de `sharp` en CI limpia)
  - `rclone` (**versión oficial fijada `v1.76.0`** verificada por GPG y SHA-256 mediante [`scripts/install-rclone.mjs`](./scripts/install-rclone.mjs) / `pnpm bootstrap:tools` → `workspace/.tools/sysroot/usr/bin/rclone`; evitar `rclone 1.60.1-DEV` de Ubuntu `apt` por errores HTTP 501 S3 en R2 y fallo de firma en `selfupdate`)
  - `sharp` (gestionado como dependencia npm de `@probe/pipeline` y `@probe/site`)

### Instalación de herramientas nativas

#### Opción A: Bootstrap local en user-space (Linux / WSL2 sin `sudo`)

```bash
pnpm bootstrap:tools
```

Ejecuta [`scripts/bootstrap-native-tools.mjs`](./scripts/bootstrap-native-tools.mjs), que descarga e instala `qpdf`, `poppler-utils`, `tesseract-ocr` (`spa`, `eng`, `osd`) y `fonts-dejavu-core` junto con la distribución oficial verificada de `rclone v1.76.0` ([`scripts/install-rclone.mjs`](./scripts/install-rclone.mjs)) dentro de `workspace/.tools/sysroot/` sin modificar el sistema operativo global.

#### Opción B: Instalación global en Ubuntu / WSL2

```bash
sudo apt update && sudo apt install -y \
  qpdf \
  poppler-utils \
  tesseract-ocr \
  tesseract-ocr-spa \
  tesseract-ocr-eng
```

> Nota: `qpdf` puede instalarse globalmente mediante `apt` o estar disponible en el `PATH` del sistema.

---

## Estructura del repositorio

```text
.
├── AGENTS.md                 # Guía universal de gobernanza, rigor técnico y contratos
├── LICENSE                   # Licencia MIT para código (excluye manuales de terceros)
├── docs/
│   ├── architecture.md               # Diseño técnico, adaptadores, memoria y exportación LLM
│   ├── cloudflare-deployment-guide.md # Despliegue Workers Static Assets + R2 + Access y tokens mínimos
│   ├── storage-and-deployment.md     # Separación Git/binarios, Cloudflare Workers Static Assets + R2 y copias 3-2-1
│   ├── operations-and-maintenance.md # Runbook de ingesta, overrides y validación
│   └── roadmap.md                    # Hoja de ruta (Fases 1–5 completadas; Fases 6–7 API/MCP y proyectos OBD-I)
├── overrides/                # Correcciones manuales verificadas (JSON ligeros en Git)
├── packages/
│   ├── api/                  # @probe/api: API HTTP REST /v1 (OpenAPI 3.1.0), seguridad, Docker/Coolify y Worker
│   ├── core/                 # @probe/core: esquemas Zod v3.24 (18 contratos) y generador JSON Schema
│   ├── pipeline/             # @probe/pipeline: CLI `pnpm probe` y adaptadores nativos
│   └── retrieval/            # @probe/retrieval: motor BM25 invertido, expansión ES/EN y variantes
├── deploy/api/               # Dockerfile, docker-compose.coolify.yaml y .env.api.example para api.probearchive.org
├── reports/                  # Inventario, manifiesto maestro, review-queue, calidad y rendimiento
├── schemas/v1/               # Contratos JSON Schema generados desde @probe/core
├── sources/
│   ├── registry.yaml         # Registro maestro de fuentes documentales
│   ├── export-profiles.yaml  # Perfiles de publicación (public, private, complete, full_public_corpus)
│   └── originals/            # PDFs originales inmutables (chmod 0444, excluidos de Git)
├── corpus/                   # Extracción fiel por fuente en idioma original (privado, excluido de Git)
├── knowledge/                # Conocimiento temático publicable en 12 dominios + _technical-index/ (10 dominios)
├── benchmarks/               # Evaluación regresiva (queries-v1.json, 20q) + holdout independiente (queries-holdout-v2.json, 24q)
├── projects/
│   └── obd1-diagnostics/     # Proyecto aplicado de diagnóstico OBD-I (MECS / EEC-IV)
├── site/                     # @probe/site: Astro 5 + Starlight + Pagefind + índices LLM
├── scripts/                  # Utilidades de bootstrap del entorno
└── tests/                    # Suite de pruebas con Vitest
```

---

## Referencia rápida de comandos

### Comandos del pipeline (`pnpm probe <comando>`)

| Comando | Descripción |
| :--- | :--- |
| `pnpm probe doctor` | Verifica Node.js, `qpdf`, `poppler-utils`, `tesseract-ocr` e idiomas disponibles |
| `pnpm probe inventory` | Inspecciona los PDFs de `sources/originals/` y genera `reports/inventory.{json,md}` |
| `pnpm probe benchmark` | Mide rendimiento y consumo de memoria sobre páginas de muestra |
| `pnpm probe segment` | Construye el árbol documental por secciones y capítulos (soporta `--full`, `--resume`) |
| `pnpm probe extract` | Extrae texto embebido y metadatos por página |
| `pnpm probe ocr` | Ejecuta OCR con Tesseract (`spa`/`eng`) sobre páginas escaneadas |
| `pnpm probe figures` | Extrae y clasifica figuras, esquemas eléctricos y fotografías; aplica `overrides/` |
| `pnpm probe convert` | Reconstruye el orden de lectura y emite Markdown canónico con frontmatter YAML |
| `pnpm probe pilot` | Ejecuta el flujo piloto acotado sobre muestra o páginas seleccionadas |
| `pnpm probe ingest` | Ejecuta la ingesta completa (`1..pageCount`), validación, índices, `manifest` y `review-queue` |
| `pnpm probe manifest` | Genera `reports/corpus-manifest.{json,md}` con contabilidad de páginas y almacenamiento |
| `pnpm probe review-queue` | Genera `reports/review-queue.jsonl` y `reports/review-queue-summary.md` priorizados |
| `pnpm probe evaluate` | Evalúa calidad OCR, tablas y maquetación sobre la muestra extendida (`reports/quality-evaluation.*`) |
| `pnpm probe validate` | Valida registros, frontmatter, overrides, índice técnico, benchmark y activos (`--verify-originals` comprueba SHA-256 de PDFs) |
| `pnpm probe chunk` | Segmenta las unidades en chunks semánticos (`500–2.000` tokens) sin romper tablas y genera `reports/chunk-distribution.*` |
| `pnpm probe index` | Genera índices JSON/JSONL (incluidos `chunks.jsonl` y `technical/*.jsonl`) y `llms.txt` (`--media-base-url <url>` opcional) |
| `pnpm probe export` | Genera exportación estática según `sources/export-profiles.yaml` (`--profile`, `--out-dir`, `--media-base-url`) |
| `pnpm probe eval-queries` | Ejecuta el benchmark de 20 consultas (`sections` vs `chunks` vs `hybrid_technical_plus_chunks`) en `reports/query-evaluation.*` |

Flags principales para etapas (`segment`, `extract`, `ocr`, `figures`, `convert`, `pilot`, `ingest`): `--source <ids>`, `--chapter <slug>`, `--pages <range>`, `--full`, `--batch-size <n>`, `--concurrency <n>`, `--resume`, `--force`, `--dry-run`.

### Comandos de workspace, releases y recuperación (`pnpm release:*` / `backup:*`)

```bash
# Instalar dependencias y verificar herramientas nativas
pnpm install --frozen-lockfile
pnpm probe doctor
pnpm typecheck
pnpm generate:schemas

# Suite de pruebas estratificada (también ejecutada por CI)
pnpm test              # Suite completa
pnpm test:unit         # Core, integridad de registro y seguridad de exportación
pnpm test:integration  # Pipeline PDF/OCR/figures/convert/chunks/eval
pnpm test:site-build   # Artefactos compilados site/dist y releases (Fases 4 y 5)

# Compilaciones de sitio estático y configuración centralizada (.env)
cp .env.example .env   # Configura SITE_URL y PUBLIC_MEDIA_BASE_URL antes de producción
pnpm site:build:public # Edición reducida CI/pública sin material privado
pnpm site:build:complete

# Ciclo completo de release en Cloudflare Workers Static Assets + R2
pnpm release:prepare --verify-originals
pnpm release:validate
pnpm release:preview   # Lanza dos orígenes locales (web :4321 + medios R2 :4322)
pnpm release:plan
pnpm release:upload-media --dry-run
pnpm release:upload-media
pnpm release:deploy --dry-run
pnpm release:deploy
pnpm release:verify --release-id <releaseId> # En vivo contra SITE_URL + MEDIA; añadir --spawn-local en local
pnpm release:rollback --to <releaseId> --dry-run
pnpm release:prune-media --dry-run

# API de recuperación documental (/v1 + OpenAPI 3.1.0)
pnpm api:build-bundle --release-id 20261202t153507z-complete-63007ed --api-url https://api.probearchive.org
pnpm api:openapi
pnpm api:start          # Arranca @probe/api localmente en 127.0.0.1:4380

# Inventario y verificación criptográfica de backups (Tier 1 + Tier 2)
pnpm backup:manifest
pnpm backup:verify --tier1-only
```

---

## Documentación relacionada

- [`AGENTS.md`](./AGENTS.md) — Principios arquitectónicos, reglas de rigor técnico y alta de fuentes.
- [`docs/architecture.md`](./docs/architecture.md) — Diseño técnico profundo del pipeline, releases y sitio estático.
- [`docs/cloudflare-deployment-guide.md`](./docs/cloudflare-deployment-guide.md) — Guía completa de despliegue en Cloudflare Workers Static Assets + R2 + Access + tokens mínimos.
- [`docs/storage-and-deployment.md`](./docs/storage-and-deployment.md) — Almacenamiento externo, Workers Static Assets + R2 por hash, `export-profiles.yaml` y copias 3-2-1.
- [`docs/operations-and-maintenance.md`](./docs/operations-and-maintenance.md) — Runbook operativo de ingesta, `overrides/`, releases y recuperación ante desastres desde cero.
- [`reports/phase5-closure-and-production-audit.md`](./reports/phase5-closure-and-production-audit.md) — Informe final de cierre de Fase 5, verificación HTTP real en `probearchive.org` y `media.probearchive.org`, auditoría de acceso/indexación y decisiones pendientes.
- [`reports/phase5-storage-and-cost-report.md`](./reports/phase5-storage-and-cost-report.md) — Mediciones post-Fase 5 y proyecciones de coste Cloudflare R2 hasta `250 GB`.
- [`reports/phase3-quality-storage-and-performance.md`](./reports/phase3-quality-storage-and-performance.md) — Mediciones reales de almacenamiento (Fase 3), calibración, chunks y evaluación de consultas.
- [`reports/multiagent-review-report.md`](./reports/multiagent-review-report.md) — Auditoría multi-agente de los 93 overrides y 44 cross-checks de Wave 2.
- [`reports/query-evaluation.md`](./reports/query-evaluation.md) — Benchmark empírico de 20 consultas (`sections` vs `chunks` vs híbrido).
- [`reports/phase3-independent-final-audit.md`](./reports/phase3-independent-final-audit.md) — Auditoría independiente final de Fase 3.
- [`reports/phase4-visual-and-ux-review.md`](./reports/phase4-visual-and-ux-review.md) — Revisión visual, accesibilidad, búsqueda real y capturas de Fase 4 (`Probe Archive`).
- [`reports/phase4-performance-and-limitations.md`](./reports/phase4-performance-and-limitations.md) — Mediciones de rendimiento, tamaño de bundles, portabilidad estática y limitaciones honestas.
- [`docs/api-and-mcp-readiness.md`](./docs/api-and-mcp-readiness.md) — Arquitectura de `@probe/retrieval` + `@probe/api` (`/v1`), OpenAPI 3.1.0, seguridad, rollback y preparación para Fase 7 (MCP).
- [`docs/openapi/v1.openapi.json`](./docs/openapi/v1.openapi.json) — Contrato oficial OpenAPI 3.1.0 de la API REST `/v1`.
- [`reports/phase6-retrieval-and-api-benchmark.md`](./reports/phase6-retrieval-and-api-benchmark.md) — Auditoría del motor de recuperación, análisis de `VariantPrecision@3` y métricas `queries-v1` + holdout `queries-holdout-v2`.
- [`reports/phase6-infrastructure-evaluation.md`](./reports/phase6-infrastructure-evaluation.md) — Comparativa empírica Cloudflare Workers vs Node.js 24 Docker/Coolify y recomendación de infraestructura.
- [`docs/roadmap.md`](./docs/roadmap.md) — Hoja de ruta por fases.
- [`LICENSE`](./LICENSE) — Licencia MIT y aviso de exclusión para manuales de terceros.
