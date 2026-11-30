# Auditoría de Falsos Negativos y Páginas `blank_or_divider` / `auto_extracted` (Fase 3)

**Fuente de muestreo:** [`workspace/tmp/wave1-hydrogen-sample.json`](file:///home/victor/source/probe/probe-repository/workspace/tmp/wave1-hydrogen-sample.json)  
**Salida estructurada:** [`reports/false-negatives-audit.json`](file:///home/victor/source/probe/probe-repository/reports/false-negatives-audit.json)

---

## 1. Resumen ejecutivo

- **Páginas `blank_or_divider` (`52` en total, `10` inspeccionadas visualmente):** **0 falsos negativos**. Las 10 páginas de mayor tamaño en bytes (`top10Blanks`, entre `20.371` y `24.593` B) son reversos en blanco auténticos de `ford-workshop-es` con perforaciones de archivador de 4 taladros y ruido mínimo de borde/escaneo, sin texto, sellos ni contenido técnico.
- **Páginas `auto_extracted` fuera de `review-queue.jsonl` (`30` inspeccionadas: 10 por manual):** se detectaron **21 incidencias no capturadas** distribuidas en **18 páginas** (**9 de prioridad `high`**, **8 `medium`**, **4 `low`**). Todas las incidencias accionables corresponden a **`pipeline_defect`**, principalmente:
  1. **Tablas no detectadas (`tableIds: []`)**: 7 páginas con tablas técnicas o cuadros de diagnóstico (`ford-training-es` p. 58; `ford-workshop-es` p. 109, 278, 1163, 1262, 1360; `haynes` p. 161), cuyo texto OCR queda aplanado o desordenado rompiendo la correspondencia entre columnas/filas.
  2. **Figuras omitidas o fusionadas**: 2 páginas con figuras completamente ausentes en `figureIds` (`ford-training-es` p. 50 `Fig. 53`; `haynes` p. 96 `4.6 Typical vacuum gauge readings` con 7 manómetros) y 2 páginas con 2 figuras distintas registradas bajo un único `FigureId` (`ford-training-es` p. 78; `ford-workshop-es` p. 512).
  3. **Folios impresos perdidos (`printedPage: "unknown"`)**: 4 páginas con folio claramente legible (`ford-workshop-es` p. 109 `01-10-4`; `haynes` p. 4 `0-4`, p. 7 `0-7`, p. 161 `6-7`).
  4. **Mezcla de columnas, pérdida de numeración de pasos y corrupción de dígitos/códigos en OCR**.

---

## 2. Análisis cuantitativo y visual de páginas `blank_or_divider` (52 páginas)

### 2.1 Distribución cuantitativa (`allBlanks`)

| Métrica | Valor observado |
| :--- | :--- |
| Total de páginas `blank_or_divider` | `52` |
| Distribución por manual | `ford-workshop-es`: `52` (100%) |
| `textLength === 0` | `52 / 52` (100%) |
| `anomalies` = `["blank_duplex"]` | `52 / 52` (100%) |
| Paridad de `physicalPage` | Impares: `52` (100%) · Pares: `0` (0%) |
| `printedPage` registrado | `"unknown"`: `51` · `"blank"`: `1` (`p0005`) |
| `masterBytes` (mín / mediana / media / máx) | `15.922` / `17.965,5` / `18.575` / `24.593` B |

La distribución compacta de tamaños (`15,9 KB – 24,6 KB`) y la paridad exclusivamente impar son consistentes con reversos en blanco de impresión a doble cara en el manual encuadernado de 4 anillas.

### 2.2 Inspección visual de `top10Blanks`

| `sourceId` | `physicalPage` | `printedPage` | `masterBytes` | Resultado visual | Imagen |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `ford-workshop-es` | 981 | `unknown` | 24.593 | Blanco auténtico (4 taladros margen derecho, moteado mínimo) | [`p0981.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0981.web.webp) |
| `ford-workshop-es` | 1153 | `unknown` | 22.828 | Blanco auténtico (4 taladros margen derecho, borde fino) | [`p1153.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1153.web.webp) |
| `ford-workshop-es` | 975 | `unknown` | 22.064 | Blanco auténtico (4 taladros margen derecho) | [`p0975.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0975.web.webp) |
| `ford-workshop-es` | 1077 | `unknown` | 21.630 | Blanco auténtico (4 taladros margen derecho) | [`p1077.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1077.web.webp) |
| `ford-workshop-es` | 5 | `blank` | 21.420 | Blanco auténtico (4 taladros margen derecho) | [`p0005.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0005.web.webp) |
| `ford-workshop-es` | 1469 | `unknown` | 21.405 | Blanco auténtico (4 taladros margen derecho, mota aislada) | [`p1469.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1469.web.webp) |
| `ford-workshop-es` | 1003 | `unknown` | 21.196 | Blanco auténtico (4 taladros margen derecho) | [`p1003.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1003.web.webp) |
| `ford-workshop-es` | 1301 | `unknown` | 20.582 | Blanco auténtico (4 taladros margen derecho) | [`p1301.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1301.web.webp) |
| `ford-workshop-es` | 1325 | `unknown` | 20.394 | Blanco auténtico (4 taladros margen derecho) | [`p1325.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1325.web.webp) |
| `ford-workshop-es` | 1277 | `unknown` | 20.371 | Blanco auténtico (4 taladros margen derecho) | [`p1277.web.webp`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1277.web.webp) |

---

## 3. Auditoría página a página de `unqueuedAuto` (30 páginas)

### 3.1 `ford-training-es` (10 páginas)

| Pág. | Folio | Conf. OCR | Figs / Tablas | Estado | Hallazgos verificados |
| :---: | :---: | :---: | :---: | :--- | :--- |
| [p. 2](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0002.web.webp) | `unnumbered` | 89,86 | 1 / 0 | **Incidencia (`low`, `pipeline_defect`)** | Diagrama de documentación (`fig:ford-training-es:p0002-01`) extraído, pero [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0002.ocr.txt) omite la caja «Diagrama de circuitos del Probe 24V» (corrompida a `os`) y trunca «manual de pruebas de control del motor» a `bas de control del motor.`. |
| [p. 12](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0012.web.webp) | `10` | 95,29 | 1 / 0 | OK | Texto, `Fig. 4. Servodirección` y leyenda `1–8` completos en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0012.ocr.txt). |
| [p. 18](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0018.web.webp) | `16` | 92,95 | 2 / 0 | OK (ruido menor) | Texto fiel («Barra estabilizadora trasea» es errata del PDF original). Ambas figuras (`Fig. 9`, `Fig. 10`) registradas; en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0018.ocr.txt) solo se distorsionan los índices numéricos de leyenda (`QDD bh yy mr`, `BhUuUYnN`). |
| [p. 25](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0025.web.webp) | `23` | 95,02 | 2 / 0 | OK | Texto y leyenda de `Fig. 19` fieles en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0025.ocr.txt). |
| [p. 41](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0041.web.webp) | `39` | 96,19 | 1 / 0 | OK | Texto completo en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0041.ocr.txt); artefactos menores de taladros (`a a a Qa`) al inicio. |
| [p. 50](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0050.web.webp) | `48` | 94,82 | **0** / 0 | **Incidencia (`high`, `pipeline_defect`)** | **`missing_figure`**: contiene el diagrama `Fig. 53. Solenoide del VRIS` con leyenda `1–5`, pero `figureIds` está vacío (`[]`). En [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0050.ocr.txt) además `Nuevos` aparece como `Nueyos` y `1–5` como `Nh YN`. |
| [p. 58](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0058.web.webp) | `56` | 89,01 | 0 / **0** | **Incidencia (`high`, `pipeline_defect`)** | **`missing_table`**: tabla de 3 columnas «Funcionamiento del EGR en el motor caliente» (`Condiciones de funcionamiento del motor` \| `Funcionamiento EGR` \| `Requisitos`) no detectada (`tableIds: []`). [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0058.ocr.txt) aplana por columnas rompiendo la relación fila a fila. |
| [p. 69](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0069.web.webp) | `66` | 86,11 | 3 / 0 | OK (ruido menor) | Texto técnico correcto; línea 1 de [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0069.ocr.txt) contiene ruido de borde superior (`¡qQQXÍÓQKQ...`). `Fig. 63` y `Fig. 64` cubiertas. |
| [p. 78](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0078.web.webp) | `75` | 94,67 | **1** / 0 | **Incidencia (`medium`, `pipeline_defect`)** | **`missing_or_merged_figure`**: la página muestra dos figuras independientes (`Fig. 77. Condiciones normales de conducción` y `Fig. 78. Durante el impacto`), pero `figureIds` solo contiene `fig:ford-training-es:p0078-01`. Texto correcto en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0078.ocr.txt). |
| [p. 86](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/web/p0086.web.webp) | `83` | 94,08 | 0 / 0 | OK | Texto limpio y completo en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-training-es/raw/p0086.ocr.txt). |

### 3.2 `ford-workshop-es` (10 páginas)

| Pág. | Folio | Conf. OCR | Figs / Tablas | Estado | Hallazgos verificados |
| :---: | :---: | :---: | :---: | :--- | :--- |
| [p. 4](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0004.web.webp) | `legal` | 95,52 | 0 / 0 | OK | Página legal fiel en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p0004.ocr.txt) (`entendender` ya figura en el PDF original). |
| [p. 109](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0109.web.webp) | **`unknown`** | 94,19 | 0 / **0** | **2 incidencias (`medium` + `high`, `pipeline_defect`)** | 1) **`missing_printed_page`**: folio `01-10-4` visible en pie izquierdo y leído en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p0109.ocr.txt) (`01—10-4`), pero `printedPage: "unknown"`.<br>2) **`missing_table`**: contiene `CUADRO DE INSPECCION VISUAL` (2 cols.) y `CUADRO DE DIAGNOSIS` (3 cols.) con `tableIds: []`; el OCR además mezcla líneas del paso 3 con los pasos 4–5 y aplana columnas. |
| [p. 278](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0278.web.webp) | `01-20B-39` | 93,66 | 0 / **0** | **Incidencia (`high`, `pipeline_defect`)** | **`missing_table`**: tabla de prueba `22-5` (`OPERACION` \| `RESULTADO` \| `MEDIDAS A TOMAR`) ausente en `tableIds: []`. En [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p0278.ocr.txt), `22-5` pasa a `225`, `en espiral.` queda desordenado antes de su inicio y `Sí`/`No` se separan de sus medidas (`994B` sí está en el PDF original). |
| [p. 512](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0512.web.webp) | `03-01B-67` | 93,52 | **1** / 0 | **Incidencia (`medium`, `pipeline_defect`)** | **`missing_or_merged_figure`**: contiene dos figuras (`PA18473-B` y `A16917-A`), pero `figureIds` solo registra `fig:ford-workshop-es:p0512-01`. En [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p0512.ocr.txt) `TAPON CONTROL ACEITE` se recorta a `s— CONTROL ACEITE`. |
| [p. 672](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0672.web.webp) | `03-06B-3` | 95,67 | 0 / 0 | **Incidencia (`medium`, `pipeline_defect`)** | **`ocr_step_numbering_loss`**: en el procedimiento a 2 columnas, [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p0672.ocr.txt) omite los números de paso `2–5` y `7–9` y agrupa `6.` y `10.` fuera de lugar antes de `Sistema de arranque — 2,5L`. |
| [p. 817](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0817.web.webp) | `unknown` | `null` | 0 / 0 | OK | Reverso `blank_or_divider` auténtico (sin texto ni sellos). |
| [p. 993](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p0993.web.webp) | `unknown` | `null` | 0 / 0 | OK | Reverso `blank_or_divider` auténtico (sin texto ni sellos). |
| [p. 1163](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1163.web.webp) | `13-01-10` | 92,59 | 0 / **0** | **Incidencia (`high`, `pipeline_defect`)** | **`missing_table`**: tabla completa `IP11–IP15` (`OPERACION` \| `RESULTADO` \| `MEDIDAS A TOMAR`) ausente en `tableIds: []`. Además [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p1163.ocr.txt) corrompe `IP11–IP15` a `1P11–1P15` y `PASAR a 1P14`, y apila `Sí`/`No` fuera de sus filas. |
| [p. 1262](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1262.web.webp) | `13-09-23` | 93,01 | 0 / **0** | **Incidencia (`high`, `pipeline_defect`)** | **`missing_table`**: tabla `WL27–WL28` ausente en `tableIds: []`; [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p1262.ocr.txt) apila `Sí`/`No` antes de las medidas perdiendo la bifurcación condicional. |
| [p. 1360](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/pages/web/p1360.web.webp) | `17-01-29` | 91,86 | 0 / **0** | **Incidencia (`high`, `pipeline_defect`)** | **`missing_table`**: contiene `CUADRO DE INSPECCION VISUAL` y `CUADRO DE DIAGNOSIS` con `tableIds: []` y mezcla de columnas en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p1360.ocr.txt). |

### 3.3 `haynes` (10 páginas)

| Pág. | Folio | Conf. OCR | Figs / Tablas | Estado | Hallazgos verificados |
| :---: | :---: | :---: | :---: | :--- | :--- |
| [p. 1](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0001.web.webp) | `cover` | 83,26 | 2 / 0 | OK (portada) | Portada con marca de agua original (`www.clubprobe.mforos.com`); [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0001.ocr.txt) solo extrae `Probe / 1993 thru 2001 £5 All models`, esperable en portada gráfica. |
| [p. 4](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0004.web.webp) | **`unknown`** | 96,67 | 1 / 0 | **Incidencia (`medium`, `pipeline_defect`)** | **`missing_printed_page`**: folio `0-4` visible en esquina superior izquierda, pero `printedPage: "unknown"` y omitido en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0004.ocr.txt). |
| [p. 7](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0007.web.webp) | **`unknown`** | 94,34 | 0 / 0 | **Incidencia (`medium`, `pipeline_defect`)** | **`missing_printed_page`**: folio `0-7` visible en esquina superior derecha, pero `printedPage: "unknown"`. Además en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0007.ocr.txt) el título `Maintenance techniques, tools and working facilities` corta una frase entre columnas. |
| [p. 17](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0017.web.webp) | `0-17` | 90,40 | 0 / 0 | OK (ruido menor) | Orden de 3 columnas correcto en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0017.ocr.txt); erratas menores por transparencia del papel original (`Gold climates`, `REV.`, `gasketsipr fo`). |
| [p. 33](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0033.web.webp) | `1-6` | 94,81 | 0 / 0 | **Incidencia (`medium`, `pipeline_defect`)** | **`mixed_columns`**: [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0033.ocr.txt) intercala dos párrafos de la columna derecha en medio de la lista `Every 30,000 miles or 24 months` y corrompe los asteriscos de nota (`*`, `**`) a comillas (`"`). |
| [p. 96](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0096.web.webp) | `2C-7` | 92,67 | **0** / 0 | **Incidencia (`high`, `pipeline_defect`)** | **`missing_figure`**: la ilustración `4.6 Typical vacuum gauge readings` (7 manómetros: `0279H`, `0282H`, `0280H`, `0281H`, `0278H`, `0284H`, `0283H`) tiene `figureIds: []`; además [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0096.ocr.txt) omite 3 de las 7 etiquetas y 5 de los 7 códigos. |
| [p. 150](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0150.web.webp) | `5-7` | 92,14 | 1 / 0 | **Incidencia (`low`, `pipeline_defect`)** | **`ocr_digit_corruption`**: orden de lectura correcto en [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0150.ocr.txt), pero el paso `13` se lee como `18` y `7.15` como `7.45`. |
| [p. 161](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0161.web.webp) | **`unknown`** | 92,69 | 0 / **0** | **2 incidencias (`medium` + `high`, `pipeline_defect`)** | 1) **`missing_printed_page`**: folio `6-7` visible en esquina superior derecha, pero `printedPage: "unknown"`.<br>2) **`missing_table`**: tabla DTC OBD-II (`P0552, P0553` a `P0710 thru P0760`) ausente en `tableIds: []`; [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0161.ocr.txt) desordena las filas rompiendo la asociación código-circuito. |
| [p. 180](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0180.web.webp) | `7B-2` | 91,22 | 1 / 0 | **Incidencia (`low`, `pipeline_defect`)** | **`mixed_columns`**: [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0180.ocr.txt) intercala el pie de figura y los 4 elementos de leyenda de `1.2` dentro del cuerpo a 3 columnas. |
| [p. 239](file:///home/victor/source/probe/probe-repository/corpus/haynes/pages/web/p0239.web.webp) | `11-2` | 92,24 | 0 / 0 | **Incidencia (`low`, `pipeline_defect`)** | **`ocr_digit_corruption`**: [`.ocr.txt`](file:///home/victor/source/probe/probe-repository/corpus/haynes/raw/p0239.ocr.txt) altera números de paso (`3` -> `8`, `11` -> `41`). |
