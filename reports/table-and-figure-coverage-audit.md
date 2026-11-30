# Auditoría Empírica de Cobertura Tabular y Visual — Fase 3 (`probe-repository`)

- **Auditor**: Neon (verificación visual directa sobre imágenes `.web.webp` y metadatos JSON de la muestra)
- **Fecha**: 2026-11-30
- **Muestra auditada**: [`workspace/tmp/wave1-neon-sample.json`](../workspace/tmp/wave1-neon-sample.json) — **45 páginas estratificadas** (15 por fuente) y **40 figuras seleccionadas** (13 `ford-training-es`, 14 `ford-workshop-es`, 13 `haynes`).
- **Datos estructurados**: [`reports/table-and-figure-coverage-audit.json`](./table-and-figure-coverage-audit.json)

## 1. Conteos Globales Reales del Corpus (Fase 2 vs Fase 3)

Verificados contra [`reports/corpus-manifest.json`](./corpus-manifest.json) y el conteo real de archivos JSON en `corpus/*/tables/` y `corpus/*/figures/`:

| Fuente | Páginas registradas | Fase 2 (`contentType="table"`) | Fase 3 (`tables/*.json`) | Fase 3 (`figures/*.json`) |
| :--- | ---: | ---: | ---: | ---: |
| `ford-training-es` | 99 | 3 | 32 | 125 |
| `ford-workshop-es` | 1493 | 4 | 512 | 2321 |
| `haynes` | 343 | 3 | 106 | 789 |
| **Total corpus** | **1935** | **10** | **650** | **3235** |

> **Nota metodológica**: La muestra de 45 páginas está **estratificada por bucket** (`18 detected_table`, `9 visual_fig_no_table`, `9 multicol_or_prose`, `9 unqueued_auto`). Las métricas de Precisión, Recall y F1 se calculan rigurosamente sobre las 45 páginas auditadas y no deben extrapolarse sin ponderación como tasa uniforme sobre las 1.935 páginas del corpus.

## 2. Evaluación Cuantitativa de Detección Tabular (45 páginas)

### 2.1 Comparativa Fase 2 vs Fase 3 (criterio estricto: tablas técnicas estructuradas)

Bajo el criterio técnico estricto, solo cuentan como positivos reales las páginas con tablas estructuradas de datos técnicos (especificaciones, pares de apriete, utillaje, referencias de despiece con tabla, diagnóstico/DTC, pruebas eléctricas/conectores o mapas de encendido). Quedan excluidos índices/TOC, leyendas numeradas de figura en 2 columnas sin encabezados, prosa multicolumna, esquemas eléctricos y diagramas de flujo.

| Sistema / Criterio | TP | FP | FN | TN | Precisión | Recall | F1 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Fase 2 baseline** (`contentType === "table"`, estricto) | 1 | 0 | 9 | 35 | **100.0%** | **10.0%** | **18.2%** |
| **Fase 3** (`tableIds.length > 0`, estricto — tablas técnicas) | 7 | 11 | 3 | 24 | **38.9%** | **70.0%** | **50.0%** |
| *Sensibilidad Fase 3* (incluyendo índices/TOC como tablas alineadas)* | 10 | 8 | 4 | 23 | 55.6% | 71.4% | 62.5% |

*En la sensibilidad con TOC se incluyen como positivos estructurales `ford-workshop-es` p1 (portada de grupos, FN), p2 (TOC), p1278 (TOC de sección) y `haynes` p3 (Contents); `haynes` p221 ya era TP por su tabla de pares.*

### 2.2 Desglose por tipo visual de tabla (Recall sobre las 10 páginas GT positivas)

| Tipo visual de tabla | Páginas GT | Detectadas Fase 2 | Recall Fase 2 | Detectadas Fase 3 | Recall Fase 3 | Falsos Negativos Fase 3 |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| **Con borde / reglas horizontales** | 7 | 1 | 14.3% | 5 | **71.4%** | `haynes:p122`, `haynes:p161` |
| **Sin borde / alineadas (líderes o pares)** | 3 | 0 | 0.0% | 2 | **66.7%** | `ford-training-es:p39` |

### 2.3 Desglose por fuente y por bucket (Fase 3 estricto)

| Fuente | TP | FP | FN | TN | Precisión | Recall | F1 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `ford-training-es` | 2 | 4 | 1 | 8 | 33.3% | 66.7% | 44.4% |
| `ford-workshop-es` | 1 | 5 | 0 | 9 | 16.7% | 100.0% | 28.6% |
| `haynes` | 4 | 2 | 2 | 7 | 66.7% | 66.7% | 66.7% |

| Bucket de muestreo | Páginas | TP | FP | FN | TN | Tasa de error en bucket |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `detected_table` | 18 | 7 | 11 | 0 | 0 | 11/18 FP (61.1%) |
| `visual_fig_no_table` | 9 | 0 | 0 | 1 | 8 | 1/9 FN (11.1%) |
| `multicol_or_prose` | 9 | 0 | 0 | 1 | 8 | 1/9 FN (11.1%) |
| `unqueued_auto` | 9 | 0 | 0 | 1 | 8 | 1/9 FN (11.1%) |

### 2.4 Taxonomía de Falsos Positivos y Nivel de Instancia (`TableRecord`)

- **11 páginas FP en Fase 3** (sobre 18 páginas con `tableIds` en la muestra):
  - **Leyendas numeradas de figura en 2 columnas** (`numbered_figure_legend`): **4** (`ford-training-es` p10, p35, p42, p59 — 36.4% de los FP).
  - **Índices / Tablas de contenido (TOC)** (`toc_index`): **3** (`ford-workshop-es` p2, p1278; `haynes` p3 — 27.3% de los FP; más 1 registro extra en `haynes` p221).
  - **Prosa multicolumna / listas numeradas** (`multicolumn_prose_or_steps`): **2** (`ford-workshop-es` p476; `haynes` p26 — 18.2% de los FP).
  - **Esquema eléctrico** (`electrical_schematic`): **1** (`ford-workshop-es` p269 — 9.1%).
  - **Diagrama de flujo de diagnóstico** (`diagnostic_flowchart`): **1** (`ford-workshop-es` p768 — 9.1%).
- **A nivel de instancia (`TableRecord`)**: En las 45 páginas existen **11 tablas técnicas reales** (p274 tiene 2 tablas diferenciadas). Fase 3 emitió **25 `TableRecord`s**: **11** corresponden a tablas técnicas reales (cubriendo **8/11 = 72.7%** de las tablas reales) y **14** son FP (**precisión por registro: 44.0%**).
  - **Sobre-segmentación**: `ford-training-es` p91 (1 tabla -> 2 registros: cabecera separada del cuerpo), `haynes` p92 (1 hoja de specs -> 3 registros parciales, omitiendo el bloque final), `haynes` p221 (1 tabla de pares -> 2 registros + 1 TOC FP).
  - **Sub-segmentación / mezcla de variantes**: `haynes` p274 fusiona las tablas **24.12b (Probe)** y **24.12c (Mazda 626 <=1997)** en un único `TableRecord` (`tbl:haynes:p0274-03`), vulnerando el principio de separación de variantes.

### 2.5 Calibración real de `reconstructionQuality` frente a inspección visual

| `reconstructionQuality` | Total en muestra | En tablas reales (TP) | En falsos positivos (FP) | Valoración empírica |
| :--- | ---: | ---: | ---: | :--- |
| `structured_high` | 1 | 1 | 0 | Bien calibrada (1/1): `ft:p0004-01` tiene override verificado (corrige 1373->1773 mm). |
| `structured_medium` | 20 | 8 | 12 | **Severamente sobreestimada**: 12/20 son FP; de los 8 TP, solo `hy:p0221-02`/`03` (pares) tienen buena fidelidad numérica. `hy:p0092-01..03` contienen errores numéricos críticos (`208` vs `203 psi`, `1,782` vs `1.732 in`, `7.1809` vs `1.1809 in`, `0.0076-0.0082` vs `0.0016-0.0032 in`), `fw:p1017-02` omite filas 1-3 y absorbe prosa de la col. izq., y `hy:p0274-03` corrompe texto y mezcla Probe/Mazda 626. |
| `structured_low` | 4 | 2 | 2 | Bien calibrada (4/4): marca correctamente la extracción degradada en `hy:p0159-01`, la cabecera suelta `ft:p0091-01` y los FP de baja estructura `fw:p0269-03` y `fw:p0476-01`. |

### 2.6 Tabla de resultados por página (45 páginas)

| # | Fuente | PDF | Pág. impresa (visual) | Bucket | `contentType` | GT Visual (n, tipo) | Fase 2 | Fase 3 (`tableIds`) | Calidad / Observaciones clave |
| ---: | :--- | ---: | :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| 1 | `ford-training-es` | 4 | 2 | `detected_table` | `table` | Sí (1, bordered) | TP | TP: p0004-01 | **structured_high/specification** — 1 tabla con borde ('Dimesiones del vehículo', A-E, 6 filas de datos). Fase 2 y Fase 3 aciertan. Override aplicado (agent_reviewed, corrige OCR 1373->1773 mm); structured_high bien calibrada. |
| 2 | `ford-training-es` | 10 | 8 | `detected_table` | `scanned_text` | No (0) | TN | FP: p0010-02 | **structured_medium/general** — Sin tabla técnica: Fig. 1 ABS con leyenda numerada de 2 columnas (1-14). Fase 3 emite p0010-02 (structured_medium) emparejando '1 Servofreno | 8 Rotor...' y partiendo el ítem 14. |
| 3 | `ford-training-es` | 35 | 33 | `detected_table` | `scanned_text` | No (0) | TN | FP: p0035-03 | **structured_medium/general** — Sin tabla técnica: lista con viñetas + Fig. 36 Admisión + leyenda numerada en 2 columnas (1-7). Fase 3 emite p0035-03 (structured_medium) con filas desordenadas y líneas partidas entre columnas. |
| 4 | `ford-training-es` | 42 | 40 | `detected_table` | `scanned_text` | No (0) | TN | FP: p0042-02 | **structured_medium/capacity** — Sin tabla técnica: Fig. 43 Refrigeración + leyenda numerada en 2 columnas (1-13). Fase 3 emite p0042-02 (structured_medium, categoría errónea 'capacity') con columnas desalineadas. |
| 5 | `ford-training-es` | 59 | unnumbered | `detected_table` | `scanned_text` | No (0) | TN | FP: p0059-01 | **structured_medium/general** — Leyenda numerada en 2 columnas ('Explicación de la Fig. 60', ítems 1-38, sin encabezados ni pines/colores). Fase 3 emite p0059-01 (structured_medium) perdiendo los números de la col. izq. y desplazando el ítem 22. |
| 6 | `ford-training-es` | 91 | 88 | `detected_table` | `scanned_text` | Sí (1, bordered) | FN | TP: p0091-01, p0091-02 | **structured_low/tool; structured_medium/capacity** — 1 tabla con borde de 4 columnas ('Herramientas especiales para mantenimiento', 16 herramientas). Fase 3 la fragmenta en 2 (p0091-01 solo cabecera structured_low + p0091-02 cuerpo structured_medium mal categorizado 'capacity'), desplaza columnas cuando 'Aplicación' está vacía y tiene OCR 'cigijeñal'/'T89P-6565-Al'. |
| 7 | `ford-training-es` | 2 | unnumbered | `visual_fig_no_table` | `diagram` | No (0) | TN | TN: — | **—** — Diagrama organizativo de los 5 manuales Ford Probe 24V. Correctamente sin tablas (TN). |
| 8 | `ford-training-es` | 30 | 28 | `visual_fig_no_table` | `scanned_text` | No (0) | TN | TN: — | **—** — Prosa a izquierda + Fig. 28 (Bielas, leyenda 1-4 en 1 col.) y Fig. 29 (Pistones, leyenda 1-3 en 1 col.). Correctamente sin tablas (TN); obsérvese que al ser leyendas de 1 columna no dispararon FP. |
| 9 | `ford-training-es` | 69 | 66 | `visual_fig_no_table` | `scanned_text` | No (0) | TN | TN: — | **—** — Prosa corta + Fig. 63 y Fig. 64 (alternador 3G, leyendas de 1 col.). Correctamente sin tablas (TN). |
| 10 | `ford-training-es` | 1 | cover | `multicol_or_prose` | `scanned_text` | No (0) | TN | TN: — | **—** — Portada del folleto ('Lanzamiento Nuevo Producto 00/219 Ford Probe 24V'). Correctamente sin tablas (TN). |
| 11 | `ford-training-es` | 39 | 37 | `multicol_or_prose` | `diagram` | Sí (1, borderless_aligned) | FN | FN: — | **—** — FN: contiene tabla alineada sin bordes abajo a la derecha ('Conexión del cable de encendido a la bujía': A=cil.4, B=cil.5, C=cil.3 / D=cil.2, E=cil.1, F=cil.6; 3 filas x 2 pares). Fase 3 no la detecta (tableIds=[]). |
| 12 | `ford-training-es` | 72 | 69 | `multicol_or_prose` | `scanned_text` | No (0) | TN | TN: — | **—** — Prosa izquierda + Fig. 69 (mandos HVAC, leyenda 1-3). Correctamente sin tablas (TN). |
| 13 | `ford-training-es` | 3 | 1 | `unqueued_auto` | `scanned_text` | No (0) | TN | TN: — | **—** — Prólogo en prosa de 1 columna. Correctamente sin tablas (TN). |
| 14 | `ford-training-es` | 27 | 25 | `unqueued_auto` | `scanned_text` | No (0) | TN | TN: — | **—** — Prosa + Fig. 22 Bloque motor + leyenda 1-5 en 1 col. Correctamente sin tablas (TN). |
| 15 | `ford-training-es` | 66 | 63 | `unqueued_auto` | `scanned_text` | No (0) | TN | TN: — | **—** — Pasos numerados 5, 6, 7 con viñetas (procedimiento de diagnóstico STAR; remite a tablas en páginas siguientes). Correctamente sin tablas (TN). |
| 16 | `ford-workshop-es` | 2 | toc-1 | `detected_table` | `scanned_text` | No (TOC/índice) | TN | FP: p0002-01 | **structured_medium/diagnostic** — Índice general del manual ('Indice — Sección | Número', Grupos 00-09 en 2 columnas con puntos guía). Fase 3 emite p0002-01 (structured_medium, mal clasificado 'diagnostic', 108 filas con ruido OCR 'ooococcc'). |
| 17 | `ford-workshop-es` | 269 | 01-20B-30 | `detected_table` | `scanned_text` | No (0) | TN | FP: p0269-03 | **structured_low/general** — Esquema eléctrico completo a página entera (ER9979-B, Cojín neumático). Fase 3 emite p0269-03 (structured_low, 30 filas) recogiendo etiquetas sueltas del esquema. |
| 18 | `ford-workshop-es` | 476 | 03-01B-33 | `detected_table` | `scanned_text` | No (0) | TN | FP: p0476-01 | **structured_low/capacity** — Prosa de taller en 2 columnas, pasos numerados 1-10, viñetas de herramientas y 3 figuras mecánicas. Fase 3 emite p0476-01 (structured_low, categoría errónea 'capacity') sobre fragmentos de pasos. |
| 19 | `ford-workshop-es` | 768 | 04-04-7 | `detected_table` | `scanned_text` | No (0) | TN | FP: p0768-02 | **structured_medium/general** — Prosa 2 col. + ilustración F5303-A + árbol de decisión / diagrama de flujo con cajas y flechas (PA18437-B, no tabla matricial). Fase 3 emite p0768-02 (structured_medium) mezclando texto de cajas. |
| 20 | `ford-workshop-es` | 1017 | 10-01-8 | `detected_table` | `scanned_text` | Sí (1, bordered) | FN | TP: p1017-02 | **structured_medium/general** — 1 tabla con borde (Ref. | Descripción, 1-9, tubo de llenado). Fase 3 detecta p1017-02 (TP), pero omite cabecera y filas 1-3, parte las celdas 4-9 en columnas incorrectas e ingiere prosa/etiquetas de la columna izquierda ('FILTRO DE COMBUSTIBLE...', 'V8911-A', 'Montaje'); structured_medium sobreestima severamente la calidad real. |
| 21 | `ford-workshop-es` | 1278 | 14-01-1 | `detected_table` | `scanned_text` | No (TOC/índice) | TN | FP: p1278-01 | **structured_medium/capacity** — Portadilla de Sección 14-01 Batería con índice de sección ('MATERIA | PAGINA' x2) + prosa 2 col. + fig. J4088A. Fase 3 emite p1278-01 (structured_medium, mal clasificado 'capacity', título corrupto con puntos y col. 2 vacía). |
| 22 | `ford-workshop-es` | 6 | 00 (intro) | `visual_fig_no_table` | `scanned_text` | No (0) | TN | TN: — | **—** — Prosa introductoria en 2 columnas ('Acerca de este manual') y direcciones de proveedores de utillaje. Correctamente sin tablas (TN). |
| 23 | `ford-workshop-es` | 485 | 03-01B-40 | `visual_fig_no_table` | `diagram` | No (0) | TN | TN: — | **—** — Pasos de desmontaje/montaje de volante en 2 columnas con 5 diagramas mecánicos (pares en prosa, no en tabla). Correctamente sin tablas (TN). |
| 24 | `ford-workshop-es` | 930 | 07-03-13 | `visual_fig_no_table` | `scanned_text` | No (0) | TN | TN: — | **—** — Pasos numerados 43-48 y 1-9 en 2 columnas + 3 figuras de caja de cambios. Correctamente sin tablas (TN). |
| 25 | `ford-workshop-es` | 1 | cover | `multicol_or_prose` | `scanned_text` | No (TOC/índice) | TN | TN: — | **—** — Portada con índice visual de grupos (Grupo 00-18 en pestañas). Sin tabla técnica (TN estricto; nótese que como índice de portada no fue emitido). |
| 26 | `ford-workshop-es` | 510 | 03-01B-65 | `multicol_or_prose` | `scanned_text` | No (0) | TN | TN: — | **—** — Pasos 37-51 en 2 columnas + 5 figuras mecánicas de cárter/bomba (aunque figureIds solo listó 4). Correctamente sin tablas (TN). |
| 27 | `ford-workshop-es` | 990 | 08-01-5 | `multicol_or_prose` | `scanned_text` | No (0) | TN | TN: — | **—** — Pasos e inspección de embrague en 2 columnas + 3 figuras mecánicas. Correctamente sin tablas (TN). |
| 28 | `ford-workshop-es` | 4 | legal | `unqueued_auto` | `scanned_text` | No (0) | TN | TN: — | **—** — Página legal / copyright en 1 columna. Correctamente sin tablas (TN). |
| 29 | `ford-workshop-es` | 573 | 03-03B-6 | `unqueued_auto` | `scanned_text` | No (0) | TN | TN: — | **—** — Procedimiento de 5 pasos en 1 columna ('Lavado del calorífero a contracorriente'). Correctamente sin tablas (TN). |
| 30 | `ford-workshop-es` | 1117 | 12-03A-6 | `unqueued_auto` | `scanned_text` | No (0) | TN | TN: — | **—** — Prosa y avisos de seguridad de aire acondicionado en 2 columnas. Correctamente sin tablas (TN). |
| 31 | `haynes` | 3 | 0-3 | `detected_table` | `scanned_text` | No (TOC/índice) | TN | FP: p0003-01, p0003-02 | **structured_medium/capacity; structured_medium/general** — Índice general del libro ('Contents', páginas introductorias y capítulos 1-12). Fase 3 emite 2 tablas (p0003-01 mal clasificada 'capacity' y p0003-02 'general', ambas structured_medium, OCR '4-4' por '1-1'). |
| 32 | `haynes` | 26 | 0-26 | `detected_table` | `scanned_text` | No (0) | TN | FP: p0026-01, p0026-02 | **structured_medium/general; structured_medium/capacity** — Prosa de diagnóstico en 3 columnas con listas numeradas de síntomas 63-80. Fase 3 emite 2 tablas (p0026-01, p0026-02 categoría errónea 'capacity', ambas structured_medium) mezclando frases horizontales entre las 3 columnas. |
| 33 | `haynes` | 92 | 2C-3 | `detected_table` | `scanned_text` | Sí (1, borderless_aligned) | FN | TP: p0092-01, p0092-02, p0092-03 | **structured_medium/general; structured_medium/general; structured_medium/specification** — 1 hoja completa de especificaciones motor V6 sin bordes (puntos guía, ~38 filas en 5 subsecciones). Fase 3 la fragmenta en 3 (p0092-01..03, structured_medium), omite bloque final 'Crankshaft and connecting rods' y contiene errores numéricos críticos: '208 psi' (real 203 psi), '1,782 inches' (real 1.732), '7.1809 inches' (real 1.1809) y '0.0076 to.0,0082 inch' (real 0.0016 to 0.0032 inch). |
| 34 | `haynes` | 159 | 6-5 | `detected_table` | `scanned_text` | Sí (1, bordered) | FN | TP: p0159-01 | **structured_low/diagnostic** — 1 tabla con líneas horizontales y fondo sombreado de códigos DTC OBD-I ('Trouble code | Circuit or system', 10 filas: 538-998). Fase 3 detecta p0159-01 (TP) y la califica acertadamente como structured_low: solo reconstruye 538 y corrompe/omite 539-998. |
| 35 | `haynes` | 221 | 10-1 | `detected_table` | `scanned_text` | Sí (1, borderless_aligned) | FN | TP: p0221-01, p0221-02, p0221-03 | **structured_medium/torque; structured_medium/general; structured_medium/general** — 1 tabla alineada sin bordes de pares de apriete ('Torque specifications' suspensión del./tras., 19 pares) + índice Contents arriba. Fase 3 captura los pares en p0221-02 y p0221-03 con alta fidelidad numérica (100% de valores correctos, aunque categoría 'general' y sin fila de unidad Ft-lbs), pero emite además p0221-01 sobre el TOC mal etiquetado como 'torque'. |
| 36 | `haynes` | 274 | 12-18 | `detected_table` | `scanned_text` | Sí (2, bordered) | FN | TP: p0274-03 | **structured_medium/wiring_legend** — 2 tablas con borde diferenciadas por modelo: 24.12b (Probe, 6 filas) y 24.12c (Mazda 626 <=1997, 8 filas + pinout). Fase 3 las fusiona en 1 registro (p0274-03, structured_medium) mezclando variantes Probe y Mazda 626 y con OCR muy degradado ('Dae oven: Dow', 'Lane Com', 'Aand 0, B and H', 'And C, & and H'). |
| 37 | `haynes` | 1 | cover | `visual_fig_no_table` | `scanned_text` | No (0) | TN | TN: — | **—** — Portada a color del manual Haynes 61042. Correctamente sin tablas (TN). |
| 38 | `haynes` | 122 | 3-8 | `visual_fig_no_table` | `scanned_text` | Sí (1, bordered) | FN | FN: — | **—** — FN: contiene tabla con borde clara ('10.9 Blower motor resistor tests': RESISTANCE | BETWEEN TERMINALS, 4 filas: 0.38/0.69/1.69/2.76 ohms) junto a diagrama de conector 4 pines. Fase 3 no emite tabla (tableIds=[]). |
| 39 | `haynes` | 235 | 10-15 | `visual_fig_no_table` | `scanned_text` | No (0) | TN | TN: — | **—** — 3 fotografías (19.6, 19.10, 19.16) + prosa en 3 columnas. Correctamente sin tablas (TN). |
| 40 | `haynes` | 2 | 0-1 | `multicol_or_prose` | `scanned_text` | No (0) | TN | TN: — | **—** — Portadilla interior con título, autores y modelos cubiertos. Correctamente sin tablas (TN). |
| 41 | `haynes` | 99 | 2C-10 | `multicol_or_prose` | `scanned_text` | No (0) | TN | TN: — | **—** — 3 fotografías (9.2, 9.3, 9.4) + prosa 3 columnas con listas en cursiva. Correctamente sin tablas (TN). |
| 42 | `haynes` | 190 | 8-3 | `multicol_or_prose` | `scanned_text` | No (0) | TN | TN: — | **—** — 1 fotografía (5.5) + prosa procedimental en 3 columnas. Correctamente sin tablas (TN). |
| 43 | `haynes` | 4 | 0-4 | `unqueued_auto` | `scanned_text` | No (0) | TN | TN: — | **—** — Fotografía a página completa del desmontaje del Ford Probe 1993. Correctamente sin tablas (TN). |
| 44 | `haynes` | 20 | 0-20 | `unqueued_auto` | `scanned_text` | No (0) | TN | TN: — | **—** — Prosa de seguridad en 3 columnas ('Safety first!'). Correctamente sin tablas (TN). |
| 45 | `haynes` | 161 | 6-7 | `unqueued_auto` | `scanned_text` | Sí (1, bordered) | FN | FN: — | **—** — FN: contiene tabla con líneas horizontales y fondo sombreado de códigos DTC OBD-II ('Trouble code | Circuit or system', 7 filas: P0552/P0553 hasta P0710 thru P0760). Totalmente omitida (tableIds=[], figureIds=[], unqueued_auto). |

## 3. Auditoría Empírica de Figuras (40 figuras seleccionadas)

### 3.1 Resumen cuantitativo de encuadre, clasificación (`figureKind`) y leyendas (`captionSource`)

| Dimensión | Resultado en muestra (n=40) | Detalle empírico |
| :--- | :--- | :--- |
| **Encuadre limpio (`clean`)** | **9/40 (22.5%)** | 17/40 (42.5%) presentan recorte de contenido técnico (`cropped`=12, `cropped_and_noise`=4, 1 `over_merged` con recorte); 19/40 (47.5%) incluyen ruido externo (cabeceras, pies engullidos, taladros, prosa); 2/40 (`haynes` p80, p200) sobrefusionan 2 fotos en 1 recorte. |
| **Exactitud de `figureKind`** | **32/40 (80.0%)** | 8 errores de clasificación: 2 fotos Haynes marcadas como `pinout_connector` (p149, p264), 1 pinout real marcado como `specification_table` (`fw` p1373), 4 TOCs/leyendas marcados como `specification_table` (`ft` p23/p49, `fw` p2/p986), y 1 organigrama marcado como `mechanical_diagram` (`ft` p2). |
| **Calidad de `caption`** | **3/40 exactos** + **4/40 código Ford** | **19/40 erróneos/ruido**, **6/40 truncados**, **8/40 genéricos**. |

#### Matriz de exactitud por `figureKind` emitido

| `figureKind` emitido | Emitidas | Correctas | Incorrectas | Precisión | Patrón de fallo observado |
| :--- | ---: | ---: | ---: | ---: | :--- |
| `mechanical_diagram` | 18 | 17 | 1 | 94.4% | 1 organigrama documental (`ft:p0002-01`). `exploded_view` no se emitió en ninguna figura (p. ej. `fw:p0799-01`). |
| `specification_table` | 10 | 5 | 5 | 50.0% | 5/10 no son tablas de especificaciones: 2 leyendas numeradas (`ft:p0023-02`, `p0049-03`), 2 TOCs (`fw:p0002-01`, `p0986-01`) y 1 pinout de conectores (`fw:p1373-01`). |
| `photograph` | 9 | 9 | 0 | 100.0% | 9/9 son fotos reales (100% precisión), pero 2 fotos reales se fugaron a `pinout_connector` (recall 9/11 = 81.8%). |
| `pinout_connector` | 2 | 0 | 2 | 0.0% | **0/2 correctas (0% precisión)** — ambas son fotos Haynes donde la palabra `'connector'` en prosa/pie cercano activó la regla léxica; además el único pinout real (`fw:p1373-01`) se clasificó como `specification_table` (0% recall). |
| `electrical_schematic` | 1 | 1 | 0 | 100.0% | 1/1 esquema eléctrico real (`hy:p0295-01`). |

#### Calidad de caption por `captionSource`

| `captionSource` | Total | Exacto | Solo código | Truncado | Erróneo / Ruido | Genérico |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `fallback` | 3 | 0 | 0 | 0 | 0 | 3 |
| `above` | 11 | 0 | 0 | 0 | 11 | 0 |
| `below` | 15 | 2 | 4 | 6 | 3 | 0 |
| `inline` | 10 | 0 | 0 | 0 | 5 | 5 |
| `override` | 1 | 1 | 0 | 0 | 0 | 0 |

Hallazgo diagnóstico clave en Haynes: cuando el recorte de la fotografía engloba la 1.ª línea (o todo) del pie impreso debajo (`fig:haynes:p0149-01`, `p0264-01`), el extractor `below` descarta el texto interno y captura la línea siguiente (2.ª línea truncada o prosa del cuerpo); si esa prosa contiene `"connector"`, se dispara además un fallo en cadena que reclasifica la fotografía como `pinout_connector`. Por su parte, `captionSource="above"` falló en **11/11** figuras de la muestra (cabeceras de página o texto de figuras anteriores).

### 3.2 Tabla de resultados por figura (40 figuras)

| # | `figureId` | Encuadre | `figureKind` emitido | `figureKind` esperado | `captionSource` | Calidad caption | Hallazgos visuales |
| ---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `fig:ford-training-es:p0002-01` | `noise` | **FAIL** (`mechanical_diagram`) | `diagnostic_flowchart` | `fallback` | `generic_fallback` | Recorte casi a página completa con líneas de encabezado/pie, taladros y 'Capacitación técnica'. Es un organigrama documental de los 5 manuales, no un mechanical_diagram. |
| 2 | `fig:ford-training-es:p0011-01` | `cropped` | OK (`mechanical_diagram`) | `mechanical_diagram` | `above` | `wrong_or_noise` | Bordes laterales recortados (volante ligeramente cortado a la derecha). CaptionSource 'above' capturó la cabecera de página 'SISTEMA DE FRENOS' en lugar del pie 'Fig. X' debajo. |
| 3 | `fig:ford-training-es:p0018-01` | `cropped` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `accurate` | Recorta el extremo izquierdo del subchasis y el borde derecho del neumático. Caption 'Fig. 9. Suspensión trasera' (below) exacto. |
| 4 | `fig:ford-training-es:p0023-02` | `noise` | **FAIL** (`specification_table`) | `unknown` | `inline` | `generic_fallback` | FP de tabla: es una leyenda numerada de figura en 2 columnas (1-13) con taladro de archivo a la izq. y resto de texto arriba; no es specification_table. |
| 5 | `fig:ford-training-es:p0028-02` | `clean` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `truncated` | Encuadre limpio con los 24 números de secuencia intactos. Caption (below) truncado tras la 1.ª línea ('Fig. 24. Secuencia de desapriete para los'). |
| 6 | `fig:ford-training-es:p0033-02` | `cropped` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `truncated` | Recortado en laterales y parte inferior del bloque. Caption (below) truncado tras la 1.ª línea ('Fig. 34. Montaje de los surtidores de'). |
| 7 | `fig:ford-training-es:p0037-01` | `cropped` | OK (`specification_table`) | `specification_table` | `inline` | `wrong_or_noise` | Tabla real de especificaciones/capacidades, pero cortada por abajo justo en 'Capacidad de llenado para...' (pérdida de datos). Título inline toma una línea interna de celda ('para cumplir con las especificaciones'). |
| 8 | `fig:ford-training-es:p0044-01` | `cropped` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `wrong_or_noise` | Laterales/borde inferior ligeramente recortados. Caption (below) contaminado con texto de la col. izquierda ('del radiador y condensador. Un Fig. 46...') y truncado. |
| 9 | `fig:ford-training-es:p0049-03` | `noise` | **FAIL** (`specification_table`) | `unknown` | `inline` | `generic_fallback` | FP de tabla: leyenda numerada en 2 col. (1-16) con resto de 'Fig. 52' arriba, taladro a la izq. y línea de pie abajo; mal clasificada como specification_table. |
| 10 | `fig:ford-training-es:p0065-01` | `clean` | OK (`mechanical_diagram`) | `mechanical_diagram` | `override` | `accurate` | Override aplicado: encuadre limpio del conector DLC junto a batería, kind correcto y título/caption curados exactos. |
| 11 | `fig:ford-training-es:p0074-01` | `cropped_and_noise` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `accurate` | Recorta el reposacabezas del asiento arriba e incluye media línea del pie 'Fig. 70. Asiento baquet' abajo. Caption (below) exacto. |
| 12 | `fig:ford-training-es:p0080-01` | `cropped_and_noise` | OK (`mechanical_diagram`) | `mechanical_diagram` | `above` | `wrong_or_noise` | Corta mazo de cables a la derecha e incluye '2 Unidad de muelle helicoidal' arriba. CaptionSource 'above' asigna erróneamente la leyenda de la figura anterior ('Fig. 81... muelle') al módulo amarillo de diagnóstico del airbag. |
| 13 | `fig:ford-training-es:p0091-02` | `cropped_and_noise` | OK (`specification_table`) | `specification_table` | `inline` | `wrong_or_noise` | Omite toda la cabecera de la tabla de utillaje arriba e incluye taladros en margen derecho. Título inline genérico con categoría incorrecta ('capacity' en vez de 'tool'). |
| 14 | `fig:ford-workshop-es:p0002-01` | `clean` | **FAIL** (`specification_table`) | `unknown` | `inline` | `wrong_or_noise` | Recorte limpio del índice general del manual (Grupos 00-09), pero no es una tabla técnica (specification_table) y el título inline la clasifica erróneamente como 'diagnostic'. |
| 15 | `fig:ford-workshop-es:p0127-01` | `clean` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `code_only` | Encuadre limpio de puerta y guía delantera de cristal. Caption (below) recoge el código de ilustración Ford 'N10530-A' (el manual no imprime pie descriptivo). |
| 16 | `fig:ford-workshop-es:p0224-01` | `cropped` | OK (`mechanical_diagram`) | `mechanical_diagram` | `above` | `wrong_or_noise` | Recorta la 1.ª línea del rótulo del recuadro arriba-izquierda y la última letra 'L' del rótulo derecho. Caption 'above' captura un fragmento de prosa. |
| 17 | `fig:ford-workshop-es:p0366-02` | `cropped` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `code_only` | Recorta 'PIÑONES' arriba y 'MARCAS DE LA [SINCRONIZACION]' + rótulo inferior del cigüeñal abajo. Caption (below) recoge el código 'A15968-A'. |
| 18 | `fig:ford-workshop-es:p0441-01` | `cropped` | OK (`specification_table`) | `specification_table` | `inline` | `wrong_or_noise` | Tabla real de pares de apriete (Nm), pero recorta cabeceras/primera fila arriba y corta a la mitad la última fila abajo. Título inline con categoría errónea ('capacity' en vez de 'torque'). |
| 19 | `fig:ford-workshop-es:p0508-01` | `cropped_and_noise` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `wrong_or_noise` | Corta los rótulos superiores de la carcasa de bomba e incluye texto del paso 6 abajo ('Untar una tira continua...'). Caption (below) captura fragmento de prosa con ruido OCR. |
| 20 | `fig:ford-workshop-es:p0607-02` | `clean` | OK (`specification_table`) | `specification_table` | `inline` | `generic_fallback` | Recorte muy limpio de la tabla doble con bordes 'Ref. | Descripción' (1-11). Título inline genérico ('Tabla wiring_legend', algo impreciso para referencia de componentes). |
| 21 | `fig:ford-workshop-es:p0719-01` | `cropped` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `code_only` | Recorta el inicio de '[PARTE] DELANTERA DEL VEHICULO' en esquina inferior izquierda. Caption (below) recoge el código 'PA19721-A'. |
| 22 | `fig:ford-workshop-es:p0799-01` | `noise` | OK (`mechanical_diagram`) | `mechanical_diagram` | `above` | `wrong_or_noise` | Diagrama completo del sistema de frenos (PA18513-B, también encajaría en exploded_view); ruido mínimo de texto cortado en esquina sup. izq. Caption 'above' toma el título de sección. |
| 23 | `fig:ford-workshop-es:p0925-03` | `noise` | OK (`mechanical_diagram`) | `mechanical_diagram` | `above` | `wrong_or_noise` | Diagrama de palier intacto pero incluye texto de prosa debajo del marco ('Instalar los palieres...'). Caption 'above' toma un paso procedimental truncado. |
| 24 | `fig:ford-workshop-es:p0986-01` | `clean` | **FAIL** (`specification_table`) | `unknown` | `inline` | `wrong_or_noise` | Recorte limpio de cabecera + índice de Sección 08-01, pero es un TOC (no specification_table). Título inline gravemente corrupto ('Embrague y VOlaNte .....ooococ...') y mal categorizado 'tool'. |
| 25 | `fig:ford-workshop-es:p1081-01` | `clean` | OK (`mechanical_diagram`) | `mechanical_diagram` | `below` | `code_only` | Encuadre limpio de luneta térmica y retrovisor exterior calefactable. Caption (below) recoge código 'PA19292-B'. |
| 26 | `fig:ford-workshop-es:p1202-02` | `clean` | OK (`mechanical_diagram`) | `mechanical_diagram` | `above` | `wrong_or_noise` | Encuadre limpio del cuadro de instrumentos y detalle del voltímetro. Caption 'above' captura un fragmento de prosa ('9-17 voltios. No hay testigo...'). |
| 27 | `fig:ford-workshop-es:p1373-01` | `cropped` | **FAIL** (`specification_table`) | `pinout_connector` | `inline` | `generic_fallback` | ERROR CRÍTICO DE CLASIFICACIÓN: son dos diagramas de pinout de conectores (1A/1B y 2A/2B/2G/2H con colores de cable), mal clasificados como specification_table y recortados por abajo (corta '6 (Y/LG)' y '261 (W)'). |
| 28 | `fig:haynes:p0001-01` | `cropped` | OK (`photograph`) | `photograph` | `fallback` | `generic_fallback` | Recorta el cuarto inferior de la fotografía de portada del Ford Probe. Kind correcto; caption fallback. |
| 29 | `fig:haynes:p0030-04` | `noise` | OK (`photograph`) | `photograph` | `above` | `wrong_or_noise` | Foto del vano motor V6 completa, pero el bbox invade y corta por la mitad la leyenda derecha ('Typical V6... 1-15'). Caption 'above' ('Wheel lug nuts') totalmente erróneo. |
| 30 | `fig:haynes:p0054-02` | `noise` | OK (`photograph`) | `photograph` | `above` | `wrong_or_noise` | Foto intacta pero incluye prosa cortada arriba y 1.ª línea del pie 29.2b abajo. Caption 'above' ('plug. Place the drain pan...') ignora el pie 29.2b. |
| 31 | `fig:haynes:p0080-01` | `over_merged` | OK (`photograph`) | `photograph` | `below` | `truncated` | Sobrefusión: agrupa 2 fotos distintas (6.16c y 6.17) en un solo recorte con sus pies cortados abajo. Caption (below) tiene errata OCR ('6.16¢'), está truncado e ignora la foto 6.17. |
| 32 | `fig:haynes:p0102-04` | `noise` | OK (`photograph`) | `photograph` | `above` | `wrong_or_noise` | Foto 14.1 intacta, pero incluye pestaña '2C' a la derecha y 1.ª línea del pie 14.1 abajo. Caption 'above' ('413.5 Mark the connecting rods...') corresponde a la foto anterior 13.5. |
| 33 | `fig:haynes:p0124-02` | `cropped` | OK (`specification_table`) | `specification_table` | `inline` | `generic_fallback` | Verificado contra p0124.web.webp: corta las últimas 4 filas de la tabla 12.8a (fin de 1H + 1I, 1J, 1L) y omite el pinout 10-pin y título impreso '12.8a Voltage checks for the Mazda 10-pin connector'. |
| 34 | `fig:haynes:p0149-01` | `noise` | **FAIL** (`pinout_connector`) | `photograph` | `below` | `truncated` | ERROR DE KIND: es una fotografía (6.8) de una mano sosteniendo un conector, no un pinout_connector; la palabra 'connector' en el texto disparó el falso kind. Incluye cabecera '5-6 Ch' arriba y 1.ª línea del pie dentro del recorte, por lo que caption 'below' solo captura la 2.ª línea. |
| 35 | `fig:haynes:p0177-01` | `noise` | OK (`photograph`) | `photograph` | `above` | `wrong_or_noise` | Foto 4.19b intacta pero incluye línea de encabezado arriba y 1.ª línea del pie abajo. Caption 'above' captura la cabecera 'Chapter 7 Part A Manual transaxle'. |
| 36 | `fig:haynes:p0200-02` | `over_merged` | OK (`photograph`) | `photograph` | `below` | `truncated` | Sobrefusión de 2 fotos (13.24a y 13.24b), con prosa cortada arriba y pies cortados abajo/izquierda. Caption (below) tiene errata OCR ('43.24a'), está truncado e ignora 13.24b. |
| 37 | `fig:haynes:p0220-02` | `noise` | OK (`photograph`) | `photograph` | `below` | `truncated` | Foto 15.3 del polímetro intacta, incluye 1.ª línea del pie abajo. Caption (below) truncado tras la 1.ª línea ('15.3 The ohmmeter should indicate'). |
| 38 | `fig:haynes:p0245-02` | `noise` | OK (`photograph`) | `photograph` | `above` | `wrong_or_noise` | Foto 12.4b intacta, incluye regla superior y pie completo 12.4b dentro del recorte. Caption 'above' captura la cabecera 'Chapter 11 Body'. |
| 39 | `fig:haynes:p0264-01` | `noise` | **FAIL** (`pinout_connector`) | `photograph` | `below` | `wrong_or_noise` | ERROR EN CADENA: foto 11.3a del cuadro de instrumentos con cabecera '12-8 Chapter 12 Chass' arriba y pie completo dentro del bbox -> el buscador 'below' saltó el pie y cogió prosa ('ground. If the connector...') -> la palabra 'connector' provocó el falso kind 'pinout_connector'. |
| 40 | `fig:haynes:p0295-01` | `clean` | OK (`electrical_schematic`) | `electrical_schematic` | `fallback` | `generic_fallback` | Captura full_page_extract limpia del esquema eléctrico (pág. 12-39, 1998+ 4-cyl Mazda 626; ojo aplicabilidad). Kind correcto; caption fallback ignora el título impreso abajo. |

## 4. Recomendaciones Concretas Priorizadas

### [P0] Table FP Filtering (TOCs & 2-col figure callout legends)
- **Evidencia empírica**: 7 de los 11 FP a nivel de página (63.6%) y 9 de los 14 TableRecords FP (64.3%) provienen de dos patrones deterministas: leyendas numeradas de figura en 2 columnas (4 páginas en ford-training-es) e índices/TOC con puntos guía ('Sección | Número', 'MATERIA | PAGINA', 'Contents'; 3 páginas + 1 extra en haynes p221).
- **Acción recomendada**: Añadir filtros previos al emisor de tablas: (a) descartar bloques con patrón TOC ('Indice', 'Contents', 'MATERIA'/'PAGINA', alta densidad de líderes de puntos seguidos de códigos de sección/página); (b) descartar leyendas numeradas inmediatamente debajo de una figura ('Fig. N' / 'Explicación de la Fig. N') con secuencia correlativa 1..k en dos columnas sin encabezados ni unidades.

### [P0] Table Recall on Shaded/Horizontal-Ruled & Small Bordered Tables
- **Evidencia empírica**: Los 2 FN de tablas con borde (haynes p122 '10.9 Blower motor resistor tests' y haynes p161 DTC OBD-II P0552-P0760) comparten fondo gris sombreado con líneas horizontales y <=7 filas; además haynes p159 sufrió pérdida severa de filas por el mismo motivo.
- **Acción recomendada**: Añadir detección geométrica de rejillas horizontales/cajas sombreadas (preprocesado adaptativo de contraste / binarización local en bandas grises antes del OCR TSV) y reducir el umbral mínimo de filas cuando existe cuadrícula o encabezado tabular explícito ('Trouble code | Circuit or system', 'RESISTANCE | BETWEEN TERMINALS').

### [P0] Table Quality Calibration & Variant Separation
- **Evidencia empírica**: 20 de 25 TableRecords en la muestra se etiquetan como structured_medium — incluyendo 12 FP y tablas TP con errores numéricos críticos de seguridad (haynes p92: 0.0076-0.0082 vs real 0.0016-0.0032 in; 7.1809 vs 1.1809 in; 208 vs 203 psi) y mezcla de variantes incompatibles (haynes p274 fusiona Probe y Mazda 626 en un solo TableRecord).
- **Acción recomendada**: Degradar automáticamente a structured_low cuando existan tokens numéricos con confianza OCR <75%, headerRowPresent=false con >25% de celdas vacías, o mezcla de bloques paralelos; prohibir fusionar bloques paralelos con títulos/captions independientes en un único TableRecord para respetar la separación estricta de variantes (AGENTS.md §2.2).

### [P1] Figure Kind Classification (pinout_connector vs photograph & specification_table)
- **Evidencia empírica**: 0/2 figuras emitidas como pinout_connector eran realmente pinouts (ambas eran fotos Haynes p149/p264 disparadas por la palabra 'connector' en el texto), mientras que el único pinout real de la muestra (ford-workshop-es p1373-01) fue clasificado como specification_table. Además, 5/10 specification_table eran TOCs, leyendas de figura o pinouts.
- **Acción recomendada**: Acoplar la clasificación de figureKind a señales visuales (entropía/histograma fotográfico para photograph antes de aplicar heurísticas léxicas) y restringir pinout_connector a dibujos lineales con etiquetas de terminal/color de cable; evitar que texto de prosa vecino sobrescriba una fotografía detectada.

### [P1] Figure Crop Framing & Caption Association
- **Evidencia empírica**: Solo 9/40 figuras (22.5%) presentan encuadre limpio; 17/40 (42.5%) sufren recorte de contenido técnico (incluidas tablas cortadas como haynes p124-02 y ford-training-es p37-01), 19/40 (47.5%) arrastran ruido de encabezados/pies/taladros y 2/40 (haynes p80/p200) fusionan 2 fotos en 1. En captions, 'above' falló en 11/11 casos (cabeceras de página o prosa previa) y 'below' trunca pies multilínea.
- **Acción recomendada**: En Haynes y ford-training-es, priorizar siempre captions 'below' con captura multilínea (patrón '^Fig\.\s*\d+' o '^\d+\.\d+[a-z]?\s+'), excluir cabeceras/pies de página recurrentes de la búsqueda 'above', ajustar el bbox de fotos para no engullir la 1.ª línea del pie (causa raíz del error en cadena en p149/p264) y separar fotos contiguas por su calle blanca vertical.

### [P2] Lexical Table Category Classifier & Multi-column Isolation
- **Evidencia empírica**: La categoría 'capacity' se asignó erróneamente a utillaje (ft p91-02), pares de apriete (fw p441-01), TOCs (fw p1278-01, hy p3-01), leyenda de refrigeración (ft p42-02) y prosa (fw p476-01, hy p26-02). Además, los extractores cruzan columnas de página (fw p1017-02 absorbe texto de la columna izquierda; hy p26 mezcla 3 columnas).
- **Acción recomendada**: Restringir la detección tabular al interior de cada columna de página detectada salvo tablas con borde/regla a ancho completo, y basar tableCategory en encabezados de tabla y unidades dominantes (Nm/Ft-lbs -> torque, códigos herramienta T../21-.. -> tool, códigos DTC -> diagnostic) en lugar de apariciones aisladas de palabras.

---

## 5. Verificación Post-Calibración (`v3.1.0` — aplicada tras la auditoría)

Tras diagnosticar los 11 falsos positivos y las anomalías de clasificación en `v3.0.0`, se calibraron `table-detector.ts`, `region-detector.ts`, `table-extractor.ts`, `layout-analyzer.ts` y `review/index.ts` (`v3.1.0`) y se re-ejecutaron `figures --full`, `convert --full`, `manifest`, `review-queue` y `validate --verify-originals` (**0 errores, 0 advertencias**):

| Métrica | Fase 2 baseline | Fase 3 `v3.0.0` (pre-calibración) | Fase 3 `v3.1.0` (post-calibración) |
| :--- | ---: | ---: | ---: |
| **Tablas totales en corpus** | 10 páginas | 650 | **301** (`2` `structured_high`, `299` `structured_low`) |
| **Figuras totales en corpus** | 2.632 | 3.235 | **2.905** (`photograph`: 612, `pinout_connector`: 11) |
| **TP / FP / FN / TN (muestra 45 págs.)** | 1 / 0 / 9 / 35 | 7 / 11 / 3 / 24 | **7 / 0 / 3 / 35** |
| **Precisión (estricto tablas técnicas)** | 100,0% | 38,9% | **100,0%** |
| **Recall (estricto tablas técnicas)** | 10,0% | 70,0% | **70,0%** (recupera `haynes:p161` DTC) |
| **F1 (muestra 45 págs.)** | 0,1818 | 0,5000 | **0,8235** |
| **Figuras con `figureKind` exacto (retenidas de 40)** | — | 32 / 40 (80,0%) | **30 / 31 (96,8%)** (corrige `hy:p0149-01`, `hy:p0264-01`) |
| **Captions `above` ruidosos vs `below` multilínea** | — | `above`: 1.438 / `below`: 1.040 | `above`: **166** / `below`: **2.130** |

