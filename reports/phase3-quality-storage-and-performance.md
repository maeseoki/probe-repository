# Informe Consolidado de Calidad, Almacenamiento y Rendimiento — Fase 3

- **Fecha de corte y medición**: `2026-12-01` (`2026-11-30` en artefactos de cierre de Fase 3)
- **Fuentes de verdad citadas**:
  - Mediciones directas en disco mediante `du -sB1`, `du -sb`, `du -shc`, `stat` y `find` sobre el workspace `/home/victor/source/probe/probe-repository`.
  - Reportes verificados en [`reports/`](file:///home/victor/source/probe/probe-repository/reports/):
    - [`reports/false-negatives-audit.json`](file:///home/victor/source/probe/probe-repository/reports/false-negatives-audit.json) y [`reports/false-negatives-audit.md`](file:///home/victor/source/probe/probe-repository/reports/false-negatives-audit.md)
    - [`reports/table-and-figure-coverage-audit.json`](file:///home/victor/source/probe/probe-repository/reports/table-and-figure-coverage-audit.json) y [`reports/table-and-figure-coverage-audit.md`](file:///home/victor/source/probe/probe-repository/reports/table-and-figure-coverage-audit.md)
    - [`reports/multiagent-review-report.json`](file:///home/victor/source/probe/probe-repository/reports/multiagent-review-report.json) y [`reports/multiagent-review-report.md`](file:///home/victor/source/probe/probe-repository/reports/multiagent-review-report.md)
    - [`reports/corpus-manifest.json`](file:///home/victor/source/probe/probe-repository/reports/corpus-manifest.json) y [`reports/corpus-manifest.md`](file:///home/victor/source/probe/probe-repository/reports/corpus-manifest.md)
    - [`reports/chunk-distribution.json`](file:///home/victor/source/probe/probe-repository/reports/chunk-distribution.json) y [`reports/chunk-distribution.md`](file:///home/victor/source/probe/probe-repository/reports/chunk-distribution.md)
    - [`reports/query-evaluation.json`](file:///home/victor/source/probe/probe-repository/reports/query-evaluation.json) y [`reports/query-evaluation.md`](file:///home/victor/source/probe/probe-repository/reports/query-evaluation.md)
    - [`reports/full-ingestion-metrics.json`](file:///home/victor/source/probe/probe-repository/reports/full-ingestion-metrics.json)
    - Manifiestos del índice técnico: [`workspace/exports/public/index/technical/manifest.json`](file:///home/victor/source/probe/probe-repository/workspace/exports/public/index/technical/manifest.json) y [`workspace/exports/private/index/technical/manifest.json`](file:///home/victor/source/probe/probe-repository/workspace/exports/private/index/technical/manifest.json)

---

## 1. Huella de almacenamiento lógico vs. físico en disco (hardlinks y cero duplicación multimedia)

Todas las cifras de esta sección proceden de mediciones directas en el sistema de archivos actual con `du -sB1` (bloques físicos asignados), `du -sb` / `du -sB1 --apparent-size` (bytes lógicos aparentes), `du -shc` (deduplicación de inodos compartidos), `find` y `stat`.

### 1.1. Medición por directorio del workspace

| Directorio | Tamaño aparente aislado (`du -sb`) | Tamaño físico aislado (`du -sB1`) | Legible (`du -sh`) | Notas de contenido y enlaces |
| :--- | ---: | ---: | ---: | :--- |
| [`sources/originals/`](file:///home/victor/source/probe/probe-repository/sources/originals/) | `612,786,914` B (`584.40 MiB`) | `612,810,752` B (`584.42 MiB`) | `585M` | PDFs originales inmutables (`chmod 0444`) |
| [`corpus/`](file:///home/victor/source/probe/probe-repository/corpus/) | `3,848,683,996` B (`3.58 GiB`) | `3,899,367,424` B (`3.63 GiB`) | `3.7G` | `20,798` archivos (`segments`, `pages`, `figures`, `raw`, `sections`, `tables`, `checkpoints`) |
| [`overrides/`](file:///home/victor/source/probe/probe-repository/overrides/) | `413,326` B (`403.64 KiB`) | `626,688` B (`612.00 KiB`) | `612K` | `93` archivos `.override.json` declarativos |
| [`knowledge/`](file:///home/victor/source/probe/probe-repository/knowledge/) | `192,783` B (`188.26 KiB`) | `290,816` B (`284.00 KiB`) | `284K` | `12` dominios + índice técnico estructurado (`61` registros) |
| [`benchmarks/`](file:///home/victor/source/probe/probe-repository/benchmarks/) | `17,171` B (`16.77 KiB`) | `24,576` B (`24.00 KiB`) | `24K` | [`queries-v1.json`](file:///home/victor/source/probe/probe-repository/benchmarks/queries-v1.json) (`20` consultas) |
| [`workspace/exports/private/`](file:///home/victor/source/probe/probe-repository/workspace/exports/private/) | `2,683,314,802` B (`2.50 GiB`) | `2,707,103,744` B (`2.52 GiB`) | `2.6G` | `10,744` archivos (`9,680` multimedia por hardlink + `1,064` texto/índices propios) |
| [`workspace/exports/public/`](file:///home/victor/source/probe/probe-repository/workspace/exports/public/) | `308,453` B (`301.22 KiB`) | `524,288` B (`512.00 KiB`) | `512K` | `49` archivos (`0` activos bajo `media/corpus/`, `0` bajo `overrides/`, `0` hardlinks) |
| `site/public/` *(staging Astro)* | `2,683,471,417` B (`2.50 GiB`) | `2,707,275,776` B (`2.52 GiB`) | `2.6G` | `10,744` archivos (`9,680` multimedia por hardlink con `corpus/`) |
| [`site/dist/`](file:///home/victor/source/probe/probe-repository/site/dist/) *(build `private`)* | `2,736,064,309` B (`2.55 GiB`) | `2,761,859,072` B (`2.57 GiB`) | `2.6G` | `11,151` archivos (copia estática emitida por Astro/Vite; `public`: `29` HTML, `132` archivos, `2,391,499` B / `2.28 MiB`) |

Desglose interno de [`corpus/`](file:///home/victor/source/probe/probe-repository/corpus/) en disco (`du -sB1`):
- `ford-training-es/`: `221,716,480` B (`211.45 MiB`)
- `ford-workshop-es/`: `2,201,616,384` B (`2.05 GiB`)
- `haynes/`: `1,476,026,368` B (`1.37 GiB`)

Desglose interno de [`site/dist/`](file:///home/victor/source/probe/probe-repository/site/dist/) (`du -sB1`, compilación `private`):
- `media/`: `2,680,131,584` B (`2.50 GiB`, `9,680` archivos)
- `manuals/`: `44,707,840` B (`42.64 MiB`, `130` archivos HTML)
- `md/`: `20,840,448` B (`19.88 MiB`, de los cuales `md/chunks/`: `12,849,152` B)
- `index/`: `5,947,392` B (`5.67 MiB`)
- `pagefind/`: `5,160,960` B (`4.92 MiB`, `237` archivos)
- `knowledge/`: `2,203,648` B (`2.10 MiB`)
- `technical-index/`: `1,781,760` B (`1.70 MiB`)
- `overrides/`: `323,584` B (`316.00 KiB`; ausente por completo en `PROBE_PROFILE=public`)
- `projects/`: `315,392` B (`308.00 KiB`)
- `_astro/`: `217,088` B (`212.00 KiB`)

### 1.2. Deduplicación por hardlinks (`corpus/` <-> `workspace/exports/private/` y `site/dist/`)

La medición conjunta con `du -shc`, `du -sB1 -c` y `du -sb` sobre `corpus/ workspace/exports/private/ site/dist/` muestra exactamente qué se deduplica y qué ocupa bloques nuevos:

| Conjunto medido (`du ... -c`) | Tamaño aparente deduplicado (`du -sb`) | Tamaño físico deduplicado (`du -sB1`) | Legible (`du -shc`) |
| :--- | ---: | ---: | :--- |
| `corpus/` | `3,848,683,996` B | `3,899,367,424` B | `3.7G` |
| `workspace/exports/private/` (deduplicado tras `corpus/`) | `23,664,157` B (`22.57 MiB`) | `27,582,464` B (`26.30 MiB`) | `27M` |
| `site/dist/` (compilación `private` actual) | `2,736,064,309` B | `2,761,859,072` B | `2.6G` |
| **Total conjunto (`corpus/ + exports/private/ + site/dist/`)** | **`6,608,412,462` B (`6.15 GiB`)** | **`6,688,808,960` B (`6.23 GiB`)** | **`6.3G`** |

Si se incluye el staging intermedio `site/public/`, la suma física de los cuatro árboles (`corpus/ + exports/private/ + site/public/ + site/dist/`) es de `6,716,563,456` B (`27,754,496` B propios para `site/public/` tras deduplicar con `corpus/`), y si se suman las 9 rutas medidas (`sources/originals/` a `site/dist/`), el total físico real en disco es **`7,330,840,576` B** (`6.83 GiB`).

Verificación de inodos y mecanismos en código (`stat`, `find -links +1`):
1. **`corpus/` <-> `workspace/exports/private/media/` (ahorro real de `2,679,521,280` B físicos / `2.50 GiB`)**:
   - `copyOrLinkMedia` en [`packages/pipeline/src/indexing/index.ts`](file:///home/victor/source/probe/probe-repository/packages/pipeline/src/indexing/index.ts#L85-L105) crea enlaces duros (`fsp.link`) para los **`9,680` activos multimedia** (`1,935 × 2` maestros/WebP de página + `2,905 × 2` maestros/WebP de figura).
   - `find workspace/exports/private/ -type f -links +1 | wc -l` confirma **`9,680`** archivos enlazados (`2,659,650,645` B aparentes / `2,680,127,488` B físicos en `media/`), reduciendo el coste físico en disco de `workspace/exports/private/` de `2,707,103,744` B a **`27,582,464` B (`27M`)** — un ahorro del **98.98%** (`2,679,521,280` B) en bloques físicos (`99.12%` en bytes aparentes, `2,659,650,645` B).
2. **`corpus/` <-> `site/public/media/` (segundo ahorro real de `2,679,521,280` B físicos)**:
   - `copyAsset` en [`site/scripts/prepare-content.ts`](file:///home/victor/source/probe/probe-repository/site/scripts/prepare-content.ts#L155-L160) utiliza también `fs.link`, compartiendo los mismos inodos (`nlink = 3` verificado con `stat` sobre `p0004.master.png`: inodo `633040`, `645,288` B, compartido entre `corpus/`, `workspace/exports/private/` y `site/public/`).
   - En conjunto, los hardlinks evitan duplicar **`5,359,042,560` B (`4.99 GiB`)** físicos entre `workspace/exports/private/` y `site/public/`.
3. **Comportamiento de `site/dist/` en la compilación `private` actual**:
   - `find site/dist/ -type f -links +1 | wc -l` devuelve **`0`**, y `stat` sobre `site/dist/media/corpus/ford-training-es/pages/p0004.master.png` muestra un inodo propio (`679221`, `nlink = 1`). Al ejecutar `astro build`, Vite copia `site/public/media/` a `site/dist/media/`, asignando **`2,680,131,584` B (`2.50 GiB`)** físicos adicionales dentro de `site/dist/`.
   - El resto de `site/dist/` (HTML, `/md/`, `/index/`, `pagefind/`, `_astro/`, `overrides/`) ocupa solo **`81,727,488` B (`77.94 MiB`)**; en despliegues con `PUBLIC_MEDIA_BASE_URL` apuntando a Cloudflare R2 o en perfil `public`, `site/dist/media/` desaparece por completo (`0` bytes multimedia; en perfil `public` tampoco existe `site/dist/overrides/`).

### 1.3. Cero bytes extra en imágenes/figuras por los 859 semantic chunks

La generación de los **859 semantic chunks** ([`packages/pipeline/src/chunking/index.ts`](file:///home/victor/source/probe/probe-repository/packages/pipeline/src/chunking/index.ts)) aporta **0 bytes adicionales en imágenes o figuras** (`0` archivos creados bajo `media/`):
- Los chunks referencian las imágenes y tablas existentes exclusivamente mediante identificadores (`figureIds`, `tableIds`) y rutas URL en metadatos JSONL y Markdown.
- El coste total en disco de los **859 chunks** es únicamente texto plano:
  - En `workspace/exports/private/md/chunks/`: `859` archivos Markdown = **`10,542,344` B** aparentes (`10.05 MiB`) / **`12,849,152` B** físicos (`12.25 MiB`).
  - En `workspace/exports/private/index/chunks.jsonl`: **`1,718,048` B** aparentes (`1.64 MiB`).
  - En `workspace/exports/public/md/chunks/`: `16` archivos Markdown = **`66,605` B** aparentes (`65.04 KiB`) / **`155,648` B** físicos (`152.00 KiB`), más **`23,788` B** (`23.23 KiB`) en `workspace/exports/public/index/chunks.jsonl`.

---

## 2. Calidad y calibración de detectores (Onda 1)

Cifras procedentes de [`reports/false-negatives-audit.json`](file:///home/victor/source/probe/probe-repository/reports/false-negatives-audit.json) y [`reports/table-and-figure-coverage-audit.json`](file:///home/victor/source/probe/probe-repository/reports/table-and-figure-coverage-audit.json) / [`reports/table-and-figure-coverage-audit.md`](file:///home/victor/source/probe/probe-repository/reports/table-and-figure-coverage-audit.md).

### 2.1. Auditoría de falsos negativos (`false-negatives-audit.json`)

- **Páginas clasificadas `blank_or_divider` (`52` en total)**:
  - **`0 / 10` falsos negativos en inspección visual de `top10Blanks` (y `52 / 52` páginas verificadas estructuralmente con `textLength === 0` y anomalía `blank_duplex`)**.
  - El 100% (`52/52`) pertenece a `ford-workshop-es`, tiene `textLength === 0`, anomalía `blank_duplex` y paridad física impar (`52` impares / `0` pares).
  - `printedPage`: `51` `"unknown"`, `1` `"blank"`. Tamaño de maestro PNG: mínimo `15,922` B, mediana `17,965.5` B, media `18,575` B, máximo `24,593` B. Las 10 páginas de mayor tamaño inspeccionadas visualmente son reversos en blanco auténticos (papel perforado de 4 taladros).
- **Muestra `auto_extracted` fuera de `review-queue.jsonl` (`30` páginas: `10` por fuente)**:
  - Se detectaron **`21` incidencias nuevas en `18 / 30` páginas** (`60.0%` de las páginas revisadas).
  - Por prioridad: **`9` `high`**, **`8` `medium`**, **`4` `low`**.
  - Por origen: **`21` `pipeline_defect`**, **`0` `original_pdf_defect`** (principales defectos: `7` páginas con tablas omitidas `tableIds: []`, `4` con figuras omitidas o fusionadas, `4` con folios impresos perdidos como `"unknown"`, mezcla de columnas y corrupción puntual de dígitos/códigos OCR).

### 2.2. Cobertura de tablas y figuras: comparativa inicial vs. calibración final `v3.1.0`

Sobre la muestra estratificada de **45 páginas** (`18 detected_table`, `9 visual_fig_no_table`, `9 multicol_or_prose`, `9 unqueued_auto`; `15` por fuente, con ground truth estricto de `10` páginas de tablas técnicas / `11` instancias y `5` páginas TOC/índice) y **40 figuras**:

| Métrica | Fase 2 baseline | Fase 3 `v3.0.0` (pre-calibración) | Fase 3 `v3.1.0` (post-calibración) | Fase 3 final (post-Wave 2, `corpus-manifest.json`) |
| :--- | ---: | ---: | ---: | ---: |
| **TP / FP / FN / TN** *(45 págs., criterio estricto)* | `1 / 0 / 9 / 35` | `7 / 11 / 3 / 24` | **`7 / 0 / 3 / 35`** | `—` *(validado sobre muestra 45p)* |
| **Precisión** *(tablas técnicas estrictas)* | `100.0%` (`1.0000`) | `38.9%` (`0.3889`) | **`100.0%`** | `—` |
| **Recall** *(tablas técnicas estrictas)* | `10.0%` (`0.1000`) | `70.0%` (`0.7000`) | **`70.0%`** *(recupera `haynes:p161` DTC)* | `—` |
| **F1** *(muestra 45 págs.)* | `0.1818` (`18.2%`) | `0.5000` (`50.0%`) | **`0.8235` (`82.35%`)** | `—` |
| **Tablas totales en corpus** | `10` págs. (`table`) | `650` registros | `301` (`2` `structured_high`, `299` `structured_low`) | **`298`** *(tras `3` supresiones `suppress: true`)* |
| **Figuras totales en corpus** | `2,632` | `3,235` | **`2,905`** (`photograph`: `612`, `pinout_connector`: `11`) | **`2,905`** (`104` + `2,060` + `741`) |
| **Exactitud `figureKind`** *(muestra 40 figs.)* | `—` | `32 / 40` (`80.0%`) | **`30 / 31` (`96.8%` retenidas)** | `—` |
| **Captions `above` vs. `below` multilínea** | `—` | `above: 1,438` / `below: 1,040` | **`above: 166` / `below: 2,130`** | `—` |

*Nota de sensibilidad de `v3.0.0`*: en la muestra de `45` páginas, incluyendo índices/TOC como tablas alineadas (`phase3SensitivityTocIncluded`), `v3.0.0` obtuvo `TP=10, FP=8, FN=4, TN=23` (`Precision=55.56%`, `Recall=71.43%`, `F1=62.5%`). Los `11` falsos positivos estrictos de `v3.0.0` se debieron principalmente a `numbered_figure_legend` (`4`), `toc_index` (`3`), `multicolumn_prose_or_steps` (`2`), `electrical_schematic` (`1`) y `diagnostic_flowchart` (`1`), eliminados tras la calibración `v3.1.0` (`FP=0` en la muestra). En el corpus completo tras `v3.1.0` y las `3` supresiones de Wave 2 (`ovr:ford-workshop-es:tbl-p0156-02`, `ovr:ford-workshop-es:tbl-p0344-02`, `ovr:haynes:tbl-p0090-01`), quedan exactamente **`298` tablas** (`7` en `ford-training-es`, `238` en `ford-workshop-es`, `53` en `haynes`) y **`2,905` figuras** (`104`, `2,060` y `741`).

---

## 3. Revisión multimodal multi-agente (Onda 2)

Cifras procedentes de [`reports/multiagent-review-report.json`](file:///home/victor/source/probe/probe-repository/reports/multiagent-review-report.json) y [`reports/corpus-manifest.json`](file:///home/victor/source/probe/probe-repository/reports/corpus-manifest.json).

### 3.1. Consolidado de overrides y revisión cruzada (`multiagent-review-report.json`)

- **Volumen total**: **`93` archivos `.override.json`** cubriendo **`72` páginas físicas únicas** (`57` `targetKind: "page"` y `36` `targetKind: "table"`, con `3` `suppress: true` y `25` archivos con `pendingUncertainties` documentadas).
- **Distribución por fuente**: `ford-training-es`: **`22`**, `ford-workshop-es`: **`31`**, `haynes`: **`40`**.
- **Distribución por agente y modelo**:

| Agente (`id`) | Modelo | Proveedor | Revisiones primarias (`reviewer`) | Cross-checks (`checkedBy`) |
| :--- | :--- | :--- | ---: | ---: |
| `terra` | `gpt-6.1-terra` | OpenAI / Codex | `31` | `0` |
| `hydrogen` | `gemini-4-hydrogen` | Google / Gemini | `22` | `0` |
| `sol` | `gpt-6.2-sol` | OpenAI / Codex | `21` | `17` |
| `neon` | `gemini-4-neon` | Google / Gemini | `19` | `13` |
| `carbon` | `gemini-4-carbon` (`13`) + `n/a` baseline (`1`) | Google / Gemini | `0` | `14` |
| **Total** | **5 agentes en 2 proveedores** | — | **`93`** | **`44`** |

- **Resultados de los `44` cross-checks cross-provider**:
  - **`37` `agreed`** (`84.1%`, incluye confirmación independiente de casos `unresolved_illegible`).
  - **`7` `amended`** (`15.9%`: correcciones técnicas de conectores, cotas, atribución de variantes o formato Markdown).
  - **`0` `disputed`** (`0.0%`).
- **Estados de validación de los `93` overrides**:
  - `agent_reviewed`: **`48`**
  - `multi_agent_cross_checked`: **`41`**
  - `unresolved_illegible`: **`4`** (`ovr:ford-training-es:p0060`, `ovr:ford-workshop-es:p0247`, `ovr:haynes:p0189`, `ovr:haynes:p0282`)
  - **`human_verified`: `0`** (política estricta de trazabilidad: ninguna revisión de agente se promueve a verificación humana).
- **Evolución de [`reports/review-queue.jsonl`](file:///home/victor/source/probe/probe-repository/reports/review-queue.jsonl)**:
  - Pre-Onda 2 (tras Onda 1): **`1,885`** ítems
  - Post-Piloto (`24` ítems): **`1,868`** ítems
  - Post-Onda 2: **`1,834`** ítems (**`-51`** ítems netos; distribución final: `36` en `ford-training-es`, `1,313` en `ford-workshop-es`, `485` en `haynes`).

### 3.2. Estado global del corpus (`corpus-manifest.json`)

Cobertura completa: **`1,935 / 1,935`** páginas (`99` `ford-training-es`, `1,493` `ford-workshop-es`, `343` `haynes`; `missingPhysicalPages: []`), **`126`** secciones (`7` + `100` + `19`), **`2,905`** figuras y **`298`** tablas.

| Dimensión | Desglose exacto (`corpus-manifest.json`) |
| :--- | :--- |
| **`totalsByExtractionStatus`** (`1,935`) | `layout_reconstructed`: **1,279** · `ocr_fallback`: **485** · `partially_recovered`: **76** · `blank_or_divider`: **52** · `illegible_or_damaged`: **42** · `auto_extracted`: **1** |
| **`totalsByVerificationStatus`** (`1,935`) | `unverified`: **1,878** · `agent_reviewed`: **30** · `multi_agent_cross_checked`: **23** · `unresolved_illegible`: **4** · `human_verified`: **0** |
| **`totalsByReviewStatus`** (`1,935`) | `auto_extracted`: **1,764** · `partially_recovered`: **73** · `illegible_or_damaged`: **42** · `agent_reviewed`: **31** · `multi_agent_cross_checked`: **23** · `unresolved_illegible`: **2** |
| **`totalsByContentType`** (`1,935`) | `scanned_text`: **1,800** · `schematic`: **59** · `blank_or_divider`: **52** · `diagram`: **10** · `table`: **10** · `photograph`: **4** |

Desglose lógico reportado en `storageBytes` de [`reports/corpus-manifest.json`](file:///home/victor/source/probe/probe-repository/reports/corpus-manifest.json) (11 categorías):
- `originals`: `612,785,631` B (`584.40 MiB`)
- `segments`: `1,130,235,359` B (`1,077.88 MiB`)
- `pageMasters`: `1,151,840,429` B (`1,098.48 MiB`)
- `pageWeb`: `884,427,482` B (`843.46 MiB`)
- `figures`: `623,382,734` B (`594.50 MiB`)
- `rawOcr`: `45,689,402` B (`43.57 MiB`)
- `markdown`: `5,781,331` B (`5.51 MiB`)
- `metadata`: `7,526,847` B (`7.18 MiB`)
- `checkpoints`: `2,855,748` B (`2.72 MiB`)
- `caches`: `211,902,973` B (`202.09 MiB`)
- `exports`: `2,683,623,255` B (`2,559.30 MiB`)
- **Total lógico agregado (11 categorías)**: **`7,360,051,191` B** (`7,019.09 MiB` / `6.85 GiB`).

---

## 4. Chunks semánticos, índice técnico y evaluación empírica de 20 consultas (Onda 3)

### 4.1. Distribución de chunks semánticos (`chunk-distribution.json`)

A partir de **`141` secciones** (`126` de `corpus/`, `14` de `knowledge/`, `1` unidad de `projects/`), se generaron **`859` semantic chunks** (`corpus`: `843`, `knowledge`: `14`, `project`: `2`):
- **Cumplimiento del rango objetivo (`500–2,000` tokens estimados)**: **`842 / 859` (`98.02%`)** dentro del rango; **`17`** chunks por debajo de `500` tokens (unidades cortas indivisibles) y **`0`** por encima de `2,000` tokens.

| Métrica | Secciones completas (`141` uds.) (`min / median / p95 / max`) | Semantic Chunks (`859` chunks) (`min / median / p95 / max`) |
| :--- | :--- | :--- |
| **Caracteres** | `671` / `22,094` / `104,458` / `240,266` | `671` / `6,403` / `6,597` / `7,946` |
| **Tokens estimados** | `168` / `5,524` / `26,115` / `60,067` | `168` / `1,601` / `1,650` / `1,987` |
| **Span de páginas** | `1` / `10` / `38` / `104` | `1` / `3` / `5` / `11` |
| **Figuras por unidad** | `0` / `12` / `61` / `235` | `0` / `4` / `11` / `22` |
| **Tablas por unidad** | `0` / `1` / `7` / `24` | `0` / `0` / `2` / `6` |

### 4.2. Índice técnico estructurado y aislamiento `public` vs. `private`

Según [`workspace/exports/public/index/technical/manifest.json`](file:///home/victor/source/probe/probe-repository/workspace/exports/public/index/technical/manifest.json) y [`workspace/exports/private/index/technical/manifest.json`](file:///home/victor/source/probe/probe-repository/workspace/exports/private/index/technical/manifest.json):
- **Cobertura**: **`61` registros técnicos** distribuidos en **`10` dominios** (`obd1_dtc`: `9`, `sensor_actuator`: `8`, `diagnostic_connector`: `6`, `ecu_terminal`: `6`, `relay_fuse`: `6`, `tightening_torque`: `6`, `cooling_system`: `5`, `fluid_capacity`: `5`, `mechanical_tolerance`: `5`, `component_ref`: `5`).
- **Estados de verificación**: `multi_agent_cross_checked`: **`43`**, `agent_reviewed`: **`11`**, `disputed`: **`5`**, `unresolved_illegible`: **`2`**.
- **Alcance de variante (`variantScope`)**: `ford_es_93_manual`: `26`, `haynes_probe_general`: `14`, `cross_year_93_94_conditional`: `12`, `owner_1993_klde_confirmed`: `6`, `mazda_626_mx6_reference_only`: `3`.
- **Discrepancias preservadas**: **`6`** (`discrepancyCount: 6`).
- **Confirmación de `0` fugas `corpus/` ni `overrides/` en `public`**:
  - Verificación directa en [`workspace/exports/public/`](file:///home/victor/source/probe/probe-repository/workspace/exports/public/): `figures.jsonl`, `pages.jsonl` y `tables.jsonl` tienen **`0` líneas** (`0` bytes); `sections.jsonl` contiene únicamente **`15`** unidades `public` (`14` `knowledge` + `1` `project`), y `chunks.jsonl` únicamente **`16`** chunks `public` (`14` `knowledge` + `2` `project`).
  - No existen directorios `media/corpus/`, `overrides/`, `md/manuals/` ni `md/chunks/manuals/`, y `rg -n "private_only|corpus/|overrides/"` sobre `workspace/exports/public/index/` (incluido `technical/`) y `workspace/exports/public/md/` devolvió **`0` coincidencias**.

### 4.3. Evaluación empírica sobre 20 consultas (`query-evaluation.json`)

Evaluación determinista BM25 **sin fuga de campos oráculo** (`expectedDomains` y `applicabilityTarget` excluidos de la indexación y del ranking) sobre las **`20` consultas** de [`benchmarks/queries-v1.json`](file:///home/victor/source/probe/probe-repository/benchmarks/queries-v1.json) (`141` secciones, `859` chunks, `61` registros técnicos, incluyendo `2` controles de frontera/abstención honesta: `q19` microtexto ilegible Fig. 60 y `q20` ausencia de EVTM USDM 93 vs 94). `VariantPrecision@3` y `BoundaryHonestyRate` miden aquí **coincidencia estática de metadatos de variante** (exclusividad de modelo/motor, solapamiento de años, mercado y transmisión, sin exenciones) y **exposición de banderas de incertidumbre/ilegibilidad en los documentos recuperados** (exigiendo además que `top3[0]` esté marcado), no abstención textual generativa por un LLM:

| Modo | `Hit@1` | `Hit@3` | `Hit@5` | `MRR@5` | `KeywordRecall@3` | `VariantPrecision@3` | `BoundaryHonestyRate` | `meanTop3Tokens` | Latencia (`durationMs`) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sections` | `75.0%` (`0.75`) | `90.0%` (`0.90`) | `100.0%` (`1.00`) | `0.842` | `86.3%` (`0.8633`) | `48.3%` (`0.4833`) | `50.0%` (`0.50`) | `30,666` | `178.30 ms` |
| `chunks` | `90.0%` (`0.90`) | `90.0%` (`0.90`) | `90.0%` (`0.90`) | `0.900` | `75.3%` (`0.7525`) | `61.7%` (`0.6167`) | `100.0%` (`1.00`) | `3,421` | `85.27 ms` |
| `hybrid_technical_plus_chunks` | **`100.0%` (`1.00`)** | **`100.0%` (`1.00`)** | **`100.0%` (`1.00`)** | **`1.000`** | **`99.2%` (`0.9917`)** | **`66.7%` (`0.6667`)** | **`100.0%` (`1.00`)** | **`1,109`** | **`75.51 ms`** |

Impacto cuantitativo del modo `hybrid_technical_plus_chunks`:
- **Reducción de tokens Top-3**: de `30,666` a `1,109` tokens (**`-96.38%`**, factor `27.7x` menor frente a `sections`; y **`-67.58%`** frente a `chunks` solos de `3,421` tokens). En `chunks` frente a `sections`, la reducción de tokens Top-3 es del **`-88.84%`**.
- **Reducción de latencia en el evaluador**: de `178.30 ms` a **`75.51 ms`** (**`-57.65%`**, `~3.78 ms` por consulta sobre el índice completo en memoria).
- **Eliminación de fallos puntuales y evaluación honesta**: `sections` fallaba en `Hit@1` en `5/20` consultas (`q05`, `q07`, `q12`, `q16`, `q20`) y solo alcanzaba `48.3%` en `VariantPrecision@3` y `50.0%` en `BoundaryHonestyRate`; `chunks` alcanza `61.7%` en `VariantPrecision@3` aunque falla en `2/20` en `Hit@1` (`q07` orden de encendido KL-DE y `q12` capacidad de aceite KL-DE); el índice híbrido alcanza **`20/20` (`100.0%`)** en `Hit@1`, **`99.17%`** en `KeywordRecall@3` (`q09` `83.3%`), **`66.67%`** en `VariantPrecision@3` (bajo comprobación estática simétrica de modelo/motor/año/mercado/transmisión sobre todo el Top-3) y **`100.0%`** en `BoundaryHonestyRate`.

---

## 5. Rendimiento incremental y arquitectura cero servicios

### 5.1. Invalidación selectiva por digest SHA-256 (`computeOverridesDigestForPage`)

El pipeline evita reconstrucciones globales (`--force`) mediante `computeOverridesDigestForPage` en [`packages/pipeline/src/shared.ts`](file:///home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts#L489-L520):
1. Para cada página física (`pNNNN`), explora de forma ordenada los subdirectorios `pages`, `tables`, `figures` y `specs` dentro de `overrides/<sourceId>/` buscando archivos `*.override.json` que contengan la etiqueta de página `pNNNN`.
2. Si no existen overrides, retorna `"no-overrides"`; en caso contrario, calcula un **SHA-256 determinista** concatenando la ruta relativa y el contenido binario exacto (`raw Buffer`) de cada archivo coincidente.
3. Las etapas [`ocr`](file:///home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts#L173-L180), [`figures`](file:///home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts#L467-L481) y [`convert`](file:///home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts#L240-L258) incorporan `overridesDigest` en el `inputHash` de cada página/sección evaluada por `shouldSkipCheckpointItem`.

Resultados reales medidos sin `--force`:
- **Reprocesado selectivo tras Wave 2** ([`reports/multiagent-review-report.md`](file:///home/victor/source/probe/probe-repository/reports/multiagent-review-report.md)): `figures --full` procesó exclusivamente las **`44`** páginas con overrides nuevos o modificados (`11` `ford-training-es`, `15` `ford-workshop-es`, `18` `haynes`; `0` fallos) y `convert --full` regeneró exclusivamente las **`32`** secciones afectadas (`7`, `13`, `12`; `0` fallos).
- **Verificación de caché global** ([`reports/full-ingestion-metrics.json`](file:///home/victor/source/probe/probe-repository/reports/full-ingestion-metrics.json)): en la corrida de cierre sobre `1,935` páginas cacheadas, la comprobación de checkpoints tardó **`49.49 ms`** en `extract`, **`399.64 ms`** en `ocr` y **`180.66 ms`** en `figures` (`28,194.68 ms` totales incluyendo `segment`, `convert`, `validate` con `0` errores, `index`, `manifest` y `review-queue`).

### 5.2. Coste de consulta estática sin bases de datos ni vectores

La capa de recuperación opera con **cero servicios residentes, cero bases de datos y cero índices vectoriales externos**:
- **Para agentes y CLI**: lectura directa de archivos planos JSON/JSONL (`workspace/exports/public/index/`: `204,800` B físicos / `173,139` B aparentes en archivos JSON+JSONL, de los cuales `technical/` ocupa `125,419` B aparentes y `chunks.jsonl` `23,788` B; `workspace/exports/private/index/`: `5,943,296` B físicos con `chunks.jsonl` de `1,718,048` B y `technical/` de `140,504` B aparentes). La evaluación BM25 completa sobre los `859` chunks + `61` registros técnicos (`hybrid_technical_plus_chunks`) ejecuta las **20 consultas en `75.51 ms`** (~`3.78 ms`/consulta).
- **Para navegación humana estática**: Astro 5 + Starlight + Pagefind ([`site/astro.config.mjs`](file:///home/victor/source/probe/probe-repository/site/astro.config.mjs#L10-L12)) genera un índice de búsqueda estático en cliente bajo `site/dist/pagefind/` de **`5,160,960` B (`4.92 MiB`, `237` archivos)** para toda la compilación `private` (`159` archivos `.html` en `site/dist/`), ejecutable en navegador o CDN sin backend.
