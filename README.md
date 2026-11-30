# Probe Repository

Base de conocimiento técnico del **Ford Probe**, pipeline reproducible de archivo documental y plataforma de publicación estática optimizada tanto para lectura humana como para consumo por LLMs.

## Visión de preservación a largo plazo

El proyecto separa estrictamente los **documentos fuente inmutables** ([`sources/`](./sources/originals/README.md)), la **extracción fiel privada** ([`corpus/`](./corpus/README.md)), el **conocimiento temático curado** ([`knowledge/`](./knowledge/)) y la **capa de presentación estática** (`site/`). Todo el contenido canónico se almacena en formatos abiertos y auditables (**Markdown + YAML frontmatter + JSON Schema**), sin bases de datos ni servicios permanentes.

Consulta [`AGENTS.md`](./AGENTS.md) para las reglas de gobernanza, rigor técnico y política de publicación (`public` vs `private_only`).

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
│   ├── architecture.md       # Diseño técnico, adaptadores, memoria y exportación LLM
│   └── roadmap.md            # Plan evolutivo por fases (Fases 1 a 4)
├── packages/
│   ├── core/                 # @probe/core: esquemas Zod v3.24 y generador JSON Schema
│   └── pipeline/             # @probe/pipeline: CLI `pnpm probe` y adaptadores nativos
├── schemas/v1/               # Contratos JSON Schema generados desde @probe/core
├── sources/
│   ├── registry.yaml         # Registro maestro de fuentes documentales
│   └── originals/            # PDFs originales inmutables (chmod 0444, excluidos de Git)
├── corpus/                   # Extracción fiel por fuente en idioma original (privado)
├── knowledge/                # Conocimiento temático publicable en 12 dominios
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
| `pnpm probe inventory` | Inspecciona los PDFs de `sources/originals/` y genera manifiestos técnicos |
| `pnpm probe benchmark` | Mide rendimiento y consumo de memoria sobre páginas de muestra |
| `pnpm probe segment` | Construye el árbol documental por secciones y capítulos |
| `pnpm probe extract` | Extrae texto embebido y metadatos por página |
| `pnpm probe ocr` | Ejecuta OCR con Tesseract (`spa`/`eng`) sobre páginas escaneadas |
| `pnpm probe figures` | Extrae y clasifica figuras, esquemas eléctricos y fotografías |
| `pnpm probe convert` | Convierte extracciones a Markdown canónico con frontmatter YAML |
| `pnpm probe pilot` | Ejecuta el flujo piloto acotado de extremo a extremo |
| `pnpm probe validate` | Valida registros, frontmatter y artefactos contra `schemas/v1/` |
| `pnpm probe index` | Genera índices estructurados JSON/JSONL |
| `pnpm probe export` | Prepara los artefactos de salida según el perfil de publicación |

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

# Compilar el sitio en perfil estrictamente público
PROBE_PROFILE=public pnpm --filter @probe/site build
```

---

## Documentación relacionada

- [`AGENTS.md`](./AGENTS.md) — Principios arquitectónicos, reglas de rigor técnico y alta de fuentes.
- [`docs/architecture.md`](./docs/architecture.md) — Diseño técnico profundo del pipeline y sitio estático.
- [`docs/roadmap.md`](./docs/roadmap.md) — Hoja de ruta por fases.
- [`LICENSE`](./LICENSE) — Licencia MIT y aviso de exclusión para manuales de terceros.
