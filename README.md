# Probe Repository

Base de conocimiento técnico del **Ford Probe**, pipeline reproducible de archivo documental y plataforma de publicación estática optimizada tanto para lectura humana como para consumo por LLMs.

## Estado del corpus y preservación a largo plazo

El proyecto separa estrictamente los **documentos fuente inmutables** ([`sources/`](./sources/originals/README.md)), la **extracción fiel privada** ([`corpus/`](./corpus/README.md)), las **correcciones verificadas versionadas** ([`overrides/`](./overrides/README.md)), el **conocimiento temático curado** ([`knowledge/`](./knowledge/)) y la **capa de presentación estática** (`site/`). Todo el contenido canónico se almacena en formatos abiertos y auditables (**Markdown + YAML frontmatter + JSON Schema**), sin bases de datos ni servicios permanentes.

- **Cobertura y estado actual (Fase 4 completada)**: **1.935 / 1.935** páginas físicas ingeridas (`100 %`), **126** secciones del corpus (`141` unidades totales con conocimiento/proyectos, segmentadas en **859** chunks semánticos), **2.905** figuras, **298** tablas estructuradas, **61** registros técnicos en **10** dominios ([`knowledge/_technical-index/`](./knowledge/_technical-index/)), **93** overrides declarativos verificados visualmente (`41` `multi_agent_cross_checked`, `48` `agent_reviewed`, `4` `unresolved_illegible`, `0` `human_verified`) y **1.834** ítems abiertos en [`reports/review-queue-summary.md`](./reports/review-queue-summary.md) accesibles a través de la aplicación web estática **`Probe Archive`** (`site/`, `164` páginas HTML en compilación local completa / `34` en perfil `public`).
- Consulta [`AGENTS.md`](./AGENTS.md) para las reglas de gobernanza, rigor técnico y política de publicación (`public` vs `private_only`).

---

## Requisitos del sistema

- **Node.js 24** (`engines: >=22.0.0`)
- **pnpm** (`pnpm@11.5.1`)
- **Herramientas nativas** (sin Python ni dependencias `pip` en el pipeline ordinario):
  - `qpdf`
  - `poppler-utils` (`pdfinfo`, `pdftotext`, `pdfimages`, `pdftoppm`, `pdftocairo`)
  - `tesseract-ocr` con idiomas `spa`, `eng` y `osd`
  - `sharp` (gestionado como dependencia npm de `@probe/pipeline` y `@probe/site`)

### Instalación de herramientas nativas

#### Opción A: Bootstrap local en user-space (Linux / WSL2 sin `sudo`)

```bash
pnpm bootstrap:tools
```

Ejecuta [`scripts/bootstrap-native-tools.mjs`](./scripts/bootstrap-native-tools.mjs), que descarga e instala `poppler-utils` y `tesseract-ocr` (`spa`, `eng`, `osd`) dentro de `workspace/.tools/sysroot/` sin modificar el sistema operativo global.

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
│   ├── storage-and-deployment.md     # Separación Git/binarios, Cloudflare Pages + R2 y copias 3-2-1
│   ├── operations-and-maintenance.md # Runbook de ingesta, overrides y validación
│   └── roadmap.md                    # Plan evolutivo por fases (Fases 1 a 4)
├── overrides/                # Correcciones manuales verificadas (JSON ligeros en Git)
├── packages/
│   ├── core/                 # @probe/core: esquemas Zod v3.24 y generador JSON Schema
│   └── pipeline/             # @probe/pipeline: CLI `pnpm probe` y adaptadores nativos
├── reports/                  # Inventario, manifiesto maestro, review-queue, calidad y rendimiento
├── schemas/v1/               # Contratos JSON Schema generados desde @probe/core
├── sources/
│   ├── registry.yaml         # Registro maestro de fuentes documentales
│   ├── export-profiles.yaml  # Perfiles de publicación (public, private, full_public_corpus)
│   └── originals/            # PDFs originales inmutables (chmod 0444, excluidos de Git)
├── corpus/                   # Extracción fiel por fuente en idioma original (privado, excluido de Git)
├── knowledge/                # Conocimiento temático publicable en 12 dominios + _technical-index/ (10 dominios)
├── benchmarks/               # Conjunto de evaluación de 20 consultas automotrices (queries-v1.json)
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

### Comandos de workspace y sitio

```bash
# Instalar dependencias del monorepo
pnpm install --frozen-lockfile

# Verificar tipos TypeScript en todos los paquetes
pnpm typecheck

# Regenerar JSON Schemas en schemas/v1/
pnpm generate:schemas

# Ejecutar suite de pruebas (Vitest)
pnpm test

# Compilar paquetes y sitio estático
pnpm build

# Compilar el sitio en perfil estrictamente público (seguro para Cloudflare Pages)
pnpm site:build:public

# Compilar y previsualizar el sitio completo local (incluye manuales, visor paralelo y búsqueda Pagefind)
pnpm site:build:private
pnpm site:preview

# Compilar el sitio completo apuntando activos multimedia a un bucket R2 externo
PROBE_PROFILE=private PUBLIC_MEDIA_BASE_URL="https://media.probe-kb.example" pnpm --filter @probe/site build
```

---

## Documentación relacionada

- [`AGENTS.md`](./AGENTS.md) — Principios arquitectónicos, reglas de rigor técnico y alta de fuentes.
- [`docs/architecture.md`](./docs/architecture.md) — Diseño técnico profundo del pipeline y sitio estático.
- [`docs/storage-and-deployment.md`](./docs/storage-and-deployment.md) — Almacenamiento externo, Cloudflare Pages + R2, `export-profiles.yaml` y copias 3-2-1.
- [`docs/operations-and-maintenance.md`](./docs/operations-and-maintenance.md) — Runbook operativo de ingesta, `review-queue`, `overrides/` y validación.
- [`reports/phase3-quality-storage-and-performance.md`](./reports/phase3-quality-storage-and-performance.md) — Mediciones reales de almacenamiento (Fase 3), calibración, chunks y evaluación de consultas.
- [`reports/multiagent-review-report.md`](./reports/multiagent-review-report.md) — Auditoría multi-agente de los 93 overrides y 44 cross-checks de Wave 2.
- [`reports/query-evaluation.md`](./reports/query-evaluation.md) — Benchmark empírico de 20 consultas (`sections` vs `chunks` vs híbrido).
- [`reports/phase3-independent-final-audit.md`](./reports/phase3-independent-final-audit.md) — Auditoría independiente final de Fase 3.
- [`reports/phase4-visual-and-ux-review.md`](./reports/phase4-visual-and-ux-review.md) — Revisión visual, accesibilidad, búsqueda real y capturas de Fase 4 (`Probe Archive`).
- [`reports/phase4-performance-and-limitations.md`](./reports/phase4-performance-and-limitations.md) — Mediciones de rendimiento, tamaño de bundles, portabilidad estática y limitaciones honestas.
- [`docs/roadmap.md`](./docs/roadmap.md) — Hoja de ruta por fases.
- [`LICENSE`](./LICENSE) — Licencia MIT y aviso de exclusión para manuales de terceros.
