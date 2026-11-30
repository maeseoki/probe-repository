# Informe de Almacenamiento y Rendimiento (Fase 1 vs. Fase 2)

- **Fecha de corte**: `2026-11-30`
- **Cobertura alcanzada**: **1.935 / 1.935** páginas físicas completas (`complete: true` en [`corpus-manifest.json`](./corpus-manifest.json))
- **Totales del corpus**: **126** secciones del corpus (`141` unidades exportadas con conocimiento/proyectos), **2.632** figuras, **10** tablas estructuradas, **194** ítems en `review-queue`

---

## 1. Resumen ejecutivo

La ingesta completa de las tres fuentes documentales (`ford-training-es`, `ford-workshop-es` y `haynes`) ha finalizado con **1.935 de 1.935 páginas** registradas, validadas (`validationErrorsCount: 0`) e indexadas.

Desde el punto de vista de almacenamiento:

- La suma lógica de las **11 categorías** medidas en [`corpus-manifest.json`](./corpus-manifest.json) asciende a **7.372.190.587 B** (**7.030,67 MiB** / **6,87 GiB**).
- En disco físico (`du -sh`), el árbol completo ocupa **3,7 GiB** en `corpus/`, **585 MiB** (`584,40 MiB`) en `sources/originals/`, **202 MiB** de cachés/inspecciones de trabajo y solo **11 MiB** propios en `workspace/exports/` al deduplicar inodos compartidos (`du -shc`).
- La diferencia entre la suma lógica (`6,87 GiB`) y la huella física real se explica porque `exports` (`workspace/exports/`, **2.683.754.688 B** / **2.559,43 MiB** lógicos) y `site/dist/` (**2.731.350.989 B** / **2,54 GiB** lógicos) **comparten inodos por hardlink (`fs.link`)** con `corpus/`, sin duplicación real de bloques en disco.

---

## 2. Comparativa Fase 1 (proyección) vs. Fase 2 (medición real)

En la Fase 1 ([`pilot-quality-and-cost-report.md`](./pilot-quality-and-cost-report.md) y [`full-processing-plan.md`](./full-processing-plan.md)), a partir de una muestra piloto de **44 páginas** (`169.495.363 B` de corpus piloto), se proyectó un crecimiento lineal por fuente de **~8,74 GB** para `corpus/` (`0,27 GB` + `7,04 GB` + `1,43 GB`), más `~0,61 GB` de originales y `~1,64 GB` de exportación privada (`~11 GB` totales, reservando `15 GB` de margen).

### 2.1. Desglose real por las 11 categorías (`corpus-manifest.json`)

| Categoría | Bytes exactos | Tamaño legible (MiB) | Participación lógica | Notas de almacenamiento físico |
| :--- | ---: | ---: | ---: | :--- |
| `originals` | `612.785.631` | `584,40 MiB` | 8,31 % | PDFs inmutables (`chmod 0444`) en `sources/originals/` |
| `segments` | `1.130.235.359` | `1.077,88 MiB` | 15,33 % | PDFs segmentados por capítulo vía `qpdf` en `corpus/*/segments/` |
| `pageMasters` | `1.151.840.429` | `1.098,48 MiB` | 15,62 % | Maestros `.master.png` (sin pérdida) en `corpus/*/pages/` |
| `pageWeb` | `884.427.482` | `843,46 MiB` | 12,00 % | Derivados `.web.webp` lossless en `corpus/*/pages/web/` |
| `figures` | `637.593.325` | `608,06 MiB` | 8,65 % | Recortes `.master.png` y `.web.webp` en `corpus/*/figures/` |
| `rawOcr` | `45.689.402` | `43,57 MiB` | 0,62 % | Salidas `.txt` y `.tsv` de Tesseract en `corpus/*/raw/` |
| `markdown` | `5.350.209` | `5,10 MiB` | 0,07 % | Unidades Markdown canónicas en `corpus/*/sections/`, `knowledge/` y `projects/` |
| `metadata` | `6.014.623` | `5,74 MiB` | 0,08 % | Registros JSON (`pages/`, `figures/`, `tables/`, `structure.json`) |
| `checkpoints` | `2.741.350` | `2,61 MiB` | 0,04 % | Checkpoints atómicos de reanudación por etapa |
| `caches` | `211.758.089` | `201,95 MiB` | 2,87 % | Cachés e inspecciones de trabajo en `workspace/` |
| `exports` | `2.683.754.688` | `2.559,43 MiB` | 36,40 % | `workspace/exports/` (hardlinks a medios + índices/MD propios) |
| **Total lógico (11 categorías)** | **`7.372.190.587`** | **`7.030,67 MiB` (`6,87 GiB`)** | **100,00 %** | Suma agregada de `storageBytes` en [`corpus-manifest.json`](./corpus-manifest.json) |

### 2.2. Bytes lógicos vs. uso real en disco (hardlinks e inodos)

Al medir con `du` en el sistema de archivos:

- `du -sh sources/originals/`: **585M** (`584,40 MiB`).
- `du -sh corpus/`: **3.7G** (engloba `segments`, `pageMasters`, `pageWeb`, `figures`, `rawOcr`, `markdown`, `metadata` y `checkpoints`; la suma lógica por fuente es `3.863.839.775 B` = `3.684,85 MiB` = `3,60 GiB`).
- `du -sh workspace/exports/`: **2.6G** en tamaño aparente aislado, pero `du -shc corpus/ workspace/exports/` reporta **3.7G** para `corpus/`, solo **11M** de incremento real para `workspace/exports/` y **3.7G total**. Esto confirma que los activos multimedia en `exports` se enlazan mediante `fs.link` (hardlink) y únicamente los archivos de texto generados (Markdown, índices JSON/JSONL y `llms.txt`) consumen inodos propios.
- `du -sh site/dist/`: **2.6G** lógicos (**2.731.350.989 B** = **2,54 GiB**), compartiendo igualmente inodos por hardlink con `corpus/` durante `prepare:content` ([`prepare-content.ts`](../site/scripts/prepare-content.ts)).

### 2.3. Desglose medido por fuente vs. proyección Fase 1

| Fuente | Págs. | Proyección Fase 1 (`corpus`) | Medición real `corpus` (sin `originals`) | `originals` (bytes) | Secciones | Figuras | Tablas | Review Queue |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `ford-training-es` | 99 | `0,27 GB` | `209,20 MiB` (`219.363.009 B`) | `18.616.543 B` | 7 | 102 | 3 | 11 |
| `ford-workshop-es` | 1.493 | `7,04 GB` | `2.046,85 MiB` (`2.146.276.091 B`) | `457.126.854 B` | 100 | 1.837 | 4 | 73 |
| `haynes` | 343 | `1,43 GB` | `1.428,80 MiB` (`1.498.200.675 B`) | `137.042.234 B` | 19 | 693 | 3 | 110 |
| **Total** | **1.935** | **`8,74 GB`** | **`3.684,85 MiB` (`3.863.839.775 B`)** | **`612.785.631 B`** | **126** | **2.632** | **10** | **194** |

**¿Por qué `ford-workshop-es` pesó `~2,00 GiB` frente a los `7,04 GB` proyectados?**

1. **Maestros PNG 1-bit CCITTFax a 600 DPI**: el piloto sobreestimó el peso medio por folio a partir de páginas muy densas (p59, p544, p1492); en el conjunto completo de 1.493 páginas, `pageMasters` sumó `300.885.420 B` (~`201 KiB`/página de media).
2. **Omisión de reversos en blanco**: las **52 páginas** `blank_or_divider` de `ford-workshop-es` omiten OCR (`1.441` páginas con OCR TXT frente a `1.493` totales) y extracción de figuras.
3. **Compresión selectiva y recortes acotados**: `figures` en `ford-workshop-es` ocupó `166.319.782 B` (~`90,5 KiB`/figura en 1.837 figuras), mientras que en `haynes` (JPEG RGB de medio tono y fotografías) `pageMasters` (`737.839.305 B`) y `figures` (`416.922.871 B`) concentraron mayor peso por página.

---

## 3. Rendimiento del pipeline y control de concurrencia

### 3.1. Parámetros operativos aplicados (`OMP_THREAD_LIMIT=1`, `--batch-size`, `--concurrency`)

- **`OMP_THREAD_LIMIT=1`**: fijado por defecto en [`tool-resolver.ts`](../packages/pipeline/src/adapters/tool-resolver.ts) al construir el entorno de ejecución de los binarios nativos. Evita que cada instancia paralela de Tesseract lance múltiples hilos OpenMP compitiendo por los núcleos de CPU.
- **`--concurrency 4`**: valor por defecto en [`runIngest`](../packages/pipeline/src/ingest.ts) (y configurable en cualquier etapa). Permite procesar hasta 4 páginas en paralelo mediante `runWithConcurrency` sin picos de memoria RSS al rasterizar páginas de 600 DPI (`4968×7016 px`).
- **`--batch-size 100`**: valor por defecto en `runIngest` para vaciar checkpoints atómicos por lote y permitir reanudación incremental (`--resume`) sin perder progreso ante interrupciones.

### 3.2. Tiempos de referencia por fuente y convergencia final

- **Referencia piloto (Fase 1, 44 páginas)**: [`pilot-quality-and-cost-report.md`](./pilot-quality-and-cost-report.md) registró `93,12 s` totales (`91,12 s` suma de etapas: `ford-training-es` `24,04 s` en 15 págs., `ford-workshop-es` `40,22 s` en 15 págs., `haynes` `26,87 s` en 14 págs.), proyectando `1 h 20 min` para la ingesta completa (`2 min 39 s` + `1 h 07 min` + `10 min 58 s`).
- **Ejecución de cierre e integración (`full-ingestion-metrics.json`)**: con las etapas de página (`extract`, `ocr`, `figures`) ya materializadas y cacheadas por lotes previos, la corrida final de convergencia (`segment` completo, `convert` de secciones restantes, `validate`, `index`, `manifest` y `review-queue`) completó las **1.935 páginas** en **28.194,68 ms** (**28,19 s**), con `0` fallos de etapa y `validationErrorsCount: 0`:
  - `segment`: `ford-training-es` `5,09 ms` (7/7 cacheados); `ford-workshop-es` `6.218,21 ms` (97 procesados, 3 cacheados); `haynes` `644,04 ms` (25 procesados, 3 cacheados).
  - `extract` / `ocr` / `figures` (verificación de caché sobre 1.935 páginas): `49,49 ms` (`extract`), `399,64 ms` (`ocr`) y `180,66 ms` (`figures`).
  - `convert`: `ford-training-es` `63,73 ms` (7 cacheados); `ford-workshop-es` `3.828,88 ms` (99 procesados, 1 cacheado); `haynes` `1.063,07 ms` (26 procesados, 2 cacheados).

---

## 4. Métricas reales de compilación del sitio estático (`@probe/site`)

Las compilaciones de Astro 5 + Starlight + Pagefind sobre el corpus completo verifican la viabilidad de despliegue estático en ambos perfiles definidos en [`export-profiles.yaml`](../sources/export-profiles.yaml):

| Métrica | Perfil `public` (`PROBE_PROFILE=public`) | Perfil `private` (`PROBE_PROFILE=private`) |
| :--- | :--- | :--- |
| **Páginas HTML generadas** | **18** | **148** |
| **Tiempo de compilación** | **~3,6–4,4 s** | **29,50 s** (`34,49 s` incluyendo `prepare:content`) |
| **Archivos `/md/`** | Solo conocimiento y proyectos públicos | **144** |
| **Archivos multimedia** | `0` bajo `media/corpus/` | **9.134** |
| **Archivos totales en `site/dist/`** | — | **9.662** |
| **Tamaño lógico de `site/dist/`** | Ligero (solo texto y assets públicos) | **2.731.350.989 B** (**2,54 GiB**, hardlink con `corpus/`) |
| **Archivo individual máximo** | — | **3.398.438 B** (**3,24 MiB**, `site/dist/media/corpus/haynes/pages/p0212.master.png`) |
| **Archivos > 25 MiB (límite Cloudflare Pages)** | **0** | **0** |
| **Fugas privadas (`manuals/`, `md/manuals/`, `media/corpus/`)** | **0** (verificado automáticamente) | N/A (perfil privado autorizado) |
| **URLs rotas en índices y `llms.txt`** | **0** | **0** (`18` docs, `141` secciones, `2.632` figuras, `10` tablas, `1.935` páginas) |

El archivo individual más pesado del sitio (`3,24 MiB`) se mantiene muy por debajo del límite de **25 MiB por archivo** de Cloudflare Pages; no obstante, el volumen total de activos multimedia (`9.134` archivos / `2,54 GiB`) justifica el desacople hacia **Cloudflare R2** mediante `PUBLIC_MEDIA_BASE_URL` descrito en [`docs/storage-and-deployment.md`](../docs/storage-and-deployment.md).
