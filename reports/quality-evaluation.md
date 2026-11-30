# Evaluación ampliada de calidad OCR, maquetación y tablas

- **Fecha de generación**: `2026-11-30T18:17:03.282Z`
- **Versión de esquema**: `1.0.0`
- **Páginas evaluadas**: **33** (`ford-training-es`: 7 · `ford-workshop-es`: 13 · `haynes`: 13)
- **Páginas con referencia visual verificada directamente**: **13** de 33

> **Separación metodológica estricta**: Los indicadores de la Sección 1 son estimadores automáticos derivados del OCR/TSV y de reglas deterministas de geometría (nunca verdad verificada). Las métricas CER, WER, recall numérico y precisión de celdas de la Sección 2 se calculan únicamente contra transcripciones e inspecciones visuales humanas directas de los maestros PNG y derivados WebP. Ninguna página procesada únicamente por OCR recibe estado human_verified.

## 1. Resumen por fuente — Estimadores automáticos (sin ground truth humano)

| Fuente | Págs. | Conf. OCR media | Min / Max OCR | Palabras OCR | Conf. < 60 | Figuras | Tablas | Fallback visual | Overrides (pág/tbl) | Pérdida severa texto por máscara |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `ford-training-es` | 7 | 84.98% | 50.4% / 95.83% | 978 | 131 (13.4%) | 8 | 2 | 4 | 0 / 1 | 0 |
| `ford-workshop-es` | 13 | 86.82% | 59.5% / 96% | 4886 | 607 (12.4%) | 12 | 3 | 4 | 0 / 0 | 0 |
| `haynes` | 13 | 81.66% | 40.57% / 94.32% | 5663 | 450 (8.0%) | 21 | 3 | 6 | 1 / 1 | 0 |

## 2. Métricas verificadas frente a inspección visual directa (ground truth real)

Estas métricas se calculan **exclusivamente** contra texto, cifras y filas de tabla transcritas por inspección visual directa de `.master.png` / `.web.webp` (y overrides verificados). Nunca se evalúa OCR contra el propio texto OCR.

| Fuente | Págs. verificadas | CER OCR crudo | WER OCR crudo | CER Markdown conv. | WER Markdown conv. | Recall numérico OCR crudo | Recall numérico conv./override | Precisión celdas tabla | Filas exactas tabla |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `ford-training-es` | 4 (2 texto completo) | 16.2% | 24.2% | 13.9% | 18.3% | 29/54 (53.7%) | 27/54 (50.0%) | 35/39 (89.7%) | 13/15 (86.7%) |
| `ford-workshop-es` | 4 (0 texto completo) | N/A | N/A | N/A | N/A | 61/64 (95.3%) | 55/64 (85.9%) | 30/32 (93.8%) | 14/16 (87.5%) |
| `haynes` | 5 (1 texto completo) | 0.9% | 5.0% | 1.9% | 7.9% | 46/62 (74.2%) | 46/62 (74.2%) | 33/40 (82.5%) | 14/20 (70.0%) |

### Detalle por página inspeccionada visualmente

| Página | Impresa | Alcance | CER/WER OCR crudo | CER/WER Markdown | Recall num. (OCR → Conv/Ov) | Tabla (celdas / filas) | Observaciones de inspección visual |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ford-training-es` p4 | `2` (real: `2`) | `full_page_text_and_table` | 1.6% / 4.9% | 23.3% / 24.4% | 5/6 (83.3%) → 6/6 (100.0%) | `tbl:ford-training-es:p0004-01`: 100.0% (6/6 filas) | Maestro PNG (1179x1622) y WebP lossless idénticos en legibilidad. El OCR crudo leyó '1373' en fila B, pero el override verificado (tbl_ford-training-es_p0004-01.override.json) corrige la tabla a '1773'. Defecto residual: el override fija 2 columnas pero las filas no parcheadas conservan 3 columnas con relleno vacío y 'E = Ancho de vía \| delantera \| 1510' queda desplazado respecto a 'columns' (length 2). |
| `ford-training-es` p60 | `57` (real: `57`) | `key_tokens_and_layout` | N/A | N/A | 4/28 (14.3%) → 1/28 (3.6%) | — | Esquema PCM denso (Fig. 60). WebP lossless legible para los pines y colores principales (SML W/R, STO LG/R, STI R/W, VPWR R/BK). Confianza OCR baja (50.4%) y visualFallbackPreserved=true clasificados correctamente. En Markdown la máscara de full_page_extract limpia el ruido, aunque no inserta bloque de llamada de figura dentro del cuerpo por filtrar extractionMode==='full_page_extract'. |
| `ford-training-es` p65 | `62` (real: `62`) | `prose_and_tokens` | 30.8% / 43.6% | 4.5% / 12.3% | 7/7 (100.0%) → 7/7 (100.0%) | — | Mejora clara respecto al piloto: XY-Cut + enmascarado de figuras elimina las etiquetas internas del DLC (VPWR, ABS STO, SML, GND) que antes interrumpían el paso 4 y la Nota. Defectos menores residuales: el ancla de Fig. 61 se inserta entre paso 3 y paso 4, la línea '2 Batería' se degrada a 'Pa' y los números verticales 1-5 de Fig. 62 se leen como 'UU bh YN'. |
| `ford-training-es` p89 | `86` (real: `86`) | `key_tokens_and_table` | N/A | N/A | 13/13 (100.0%) → 13/13 (100.0%) | `tbl:ford-training-es:p0089-01`: 85.2% (7/9 filas) | Tabla nítida en WebP lossless; 100% de códigos Ford recuperados. Defecto tabular residual: líneas verticales de borde ('\|') fusionan columnas 2 y 3 en algunas filas (p. ej. 'Grasa lubricante permanente \| ESA-M1C75-B' en una sola celda) y las continuaciones multilínea de columna 2 se rompen en filas separadas. |
| `ford-workshop-es` p390 | `03-01A-37` (real: `03-01A-37`) | `key_tokens_and_layout` | N/A | N/A | 8/11 (72.7%) → 5/11 (45.5%) | — | Imagen WebP (2484x3508 lossless) totalmente nítida. Dos fallos críticos en conversión: (1) el normBox curado [0.05,0.13,0.50,0.43] cubre la lista 'Herramientas necesarias' (16-070, 15-030A, 21-068A) borrándola del Markdown mientras deja sin enmascarar la mitad derecha/inferior de EA21572-A; (2) el bloque inferior a 2 columnas (NOTA/AVISO/pasos 1-2 vs pasos 3-8) sigue intercalado en horizontal porque Tesseract PSM 3 fusiona ambas columnas en una misma línea TSV. |
| `ford-workshop-es` p515 | `03-01B-72` (real: `03-01B-72`) | `key_tokens_and_layout` | N/A | N/A | 20/20 (100.0%) → 19/20 (95.0%) | — | Regresión grave por enmascarado de figura: la imagen WebP es nítida y el OCR crudo alcanza 92.42%, pero el blueprint curado [0.03,0.07,0.90,0.91] (73.1% del área) usa extractionMode='page_region_render', haciendo que layout-analyzer elimine casi toda la prosa (pasos 86-95 y pares 38-51, 37-44, 19-25 Nm) del Markdown generado. |
| `ford-workshop-es` p544 | `03-01B-101` (real: `03-01B-101`) | `key_tokens_and_table` | N/A | N/A | 26/26 (100.0%) → 26/26 (100.0%) | `tbl:ford-workshop-es:p0544-01`: 93.8% (14/16 filas) | Maestro 600 DPI (4968x7016) y WebP lossless (2484x3508) igualmente legibles. Gran acierto de table-extractor: detecta y separa limpiamente los 2 bloques paralelos ('--- Bloque 2 ---') sin mezclar filas izquierda/derecha como ocurría en el piloto. Carencias residuales: los bordes verticales de tabla ('\|') entran en celdas OCR ('\| 61-67 \|') y las filas con celda Nm vacía ('véase el texto') provocan fusiones indebidas de 3 filas en Bloque 2 (43-61 y 74-102 absorbidas en la fila 86-116). |
| `ford-workshop-es` p649 | `03-05A-6` (real: `03-05A-6`) | `key_tokens_and_layout` | N/A | N/A | 7/7 (100.0%) → 5/7 (71.4%) | — | WebP (2484x3508 lossless) conserva ambas ilustraciones (A20165-A, A20166-A), el margen izquierdo y el folio 03-05A-6. Regresión grave en Markdown: el blueprint curado [0.02,0.03,0.96,0.97] (88.4% área) con extractionMode='page_region_render' enmascaró el 100% de la prosa técnica pese a una confianza OCR del 96%. |
| `haynes` p50 | `1-23` (real: `1-23`) | `key_tokens_and_layout` | N/A | N/A | 11/11 (100.0%) → 10/11 (90.9%) | — | WebP preserva nítidamente las fotos y el diagrama DLC (GND-TEN). Los 3 recortes curados están bien acotados (7.5%, 7.7%, 14.3% área) y no borran prosa. Carencia pendiente: el texto inferior a 3 columnas (Sección 22 vs Sección 23 pasos 1-6 vs pasos 7-12) sigue intercalándose línea a línea en el Markdown. |
| `haynes` p74 | `2B-1` (real: `2B-1`) | `key_tokens_and_layout` | N/A | N/A | 6/10 (60.0%) → 9/10 (90.0%) | — | En p0074.web.webp se lee claramente '152.2 cubic inches (2.5 liters)', 'Rear bank 1-3-5', 'Front bank 2-4-6' y 'Firing order 1-2-3-4-5-6'. El OCR crudo sigue produciendo '462.2', '2.6', '24-6' y '1-2-3-4-6-6'; el override de página (overrides/haynes/pages/p0074.override.json) inyecta correctamente la nota verificada en el Markdown y actualiza reviewStatus='reviewed'. Regresión grave: el recorte curado [0.02,0.08,0.97,0.94] (81.7% área, page_region_render) enmascaró el 100% del cuerpo textual/especificaciones en el Markdown. |
| `haynes` p75 | `2B-2` (real: `2B-2`) | `key_tokens_and_table` | N/A | N/A | 20/22 (90.9%) → 21/22 (95.5%) | `tbl:haynes:p0075-01`: 82.5% (14/20 filas) | Maestro PNG y WebP igualmente legibles. BUG CRÍTICO DETECTADO: splitParallelTableBlocks dividió erróneamente esta tabla única clave-valor con puntos guía en 2 bloques verticales ('--- Bloque 2 ---'), dejando las descripciones sin valor en Bloque 1 (salvo las 2 filas parcheadas por override a '14 to 18') y los valores huérfanos en Bloque 2 (donde persisten '1410 18' sin parchear y un error OCR no detectado previamente: '56 to 77' frente al real '55 to 77' en Front mount Insulator-to-crossmember nuts). Además, el override marcó reviewStatus='human_verified' sobre la tabla estructuralmente partida. |
| `haynes` p132 | `3-18` (real: `3-18`) | `full_page_text` | 0.9% / 5.0% | 1.9% / 7.9% | 5/5 (100.0%) → 5/5 (100.0%) | — | Anomalía partial_crop (1183x409 px) y estado illegible_or_damaged + visualFallbackPreserved=true detectados correctamente. BUGS DETECTADOS: (1) region-detector clasificó el fondo gris del papel Haynes (lum < 228) como una figura de 88.7% del área (fig:haynes:p0132-01), haciendo que layout-analyzer borrara el 100% del texto de la sección Markdown pese a que el OCR crudo tenía muy bajo CER (~2%); (2) al procesar páginas fuera de structure.json (p195, p250), el bucket fallback 00-piloto-general (rango 1..343) sobrescribió chapterId/sectionId en p0132.json. |
| `haynes` p320 | `12-64` (real: `12-64`) | `key_tokens_and_layout` | N/A | N/A | 4/14 (28.6%) → 1/14 (7.1%) | — | Esquema de control de crucero 1993-1994 con anotaciones manuscritas a rotulador sobre STOPLIGHT SWITCH, STOP FUSE 20A y BRAKE SWITCH. Anomalías dense_schematic + handwritten_markings, reviewStatus='illegible_or_damaged' y visualFallbackPreserved=true funcionan correctamente. WebP lossless mantiene legibles los colores de cable principales. |

## 3. Matriz completa de métricas automáticas por página (33 páginas)

| Fuente / Pág. | Impresa | Tipo | Revisión | Conf. OCR | Palabras (<60) | Retención MD | Maestro PNG (px) | WebP (px) | Figs / Tbls | Fallback / Override | Anomalías y advertencias layout/tabla |
| --- | --- | --- | --- | ---: | ---: | ---: | --- | --- | ---: | --- | --- |
| `ford-training-es` p1 | `cover` | `scanned_text` | `auto_extracted` | 83.33% | 16 (3) | 67.7% | 1179×1622 | 1179×1622 | 1 / 0 | no / — | multi_column_layout |
| `ford-training-es` p4 | `2` | `table` | `partially_recovered` | 93% | 42 (1) | 87.0% | 1179×1622 | 1179×1622 | 1 / 1 | sí / tbl_ford-training-es_p0004-01.override.json | multi_column_layout |
| `ford-training-es` p22 | `20` | `diagram` | `auto_extracted` | 95.83% | 241 (2) | 98.2% | 1179×1622 | 1179×1622 | 1 / 0 | no / — | interleaved_figures |
| `ford-training-es` p55 | `53` | `schematic` | `partially_recovered` | 91.92% | 108 (5) | 92.7% | 1179×1622 | 1179×1622 | 1 / 0 | sí / — | interleaved_figures |
| `ford-training-es` p60 | `57` | `schematic` | `partially_recovered` | 50.4% | 138 (87) | 2.8% | 1179×1622 | 1179×1622 | 1 / 0 | sí / — | dense_schematic, interleaved_figures |
| `ford-training-es` p65 | `62` | `diagram` | `auto_extracted` | 86.85% | 218 (27) | 90.7% | 1179×1622 | 1179×1622 | 2 / 0 | no / — | multi_column_layout, interleaved_figures |
| `ford-training-es` p89 | `86` | `table` | `partially_recovered` | 93.53% | 215 (6) | 101.4% | 1179×1622 | 1179×1622 | 1 / 1 | sí / — | multi_column_layout |
| `ford-workshop-es` p1 | `cover` | `scanned_text` | `auto_extracted` | 81.63% | 159 (25) | 91.4% | 4968×7016 | 2484×3508 | 0 / 0 | no / — | multi_column_layout |
| `ford-workshop-es` p3 | `unknown` | `scanned_text` | `auto_extracted` | 81.75% | 311 (45) | 98.7% | 4968×7016 | 2484×3508 | 0 / 0 | no / — | multi_column_layout, layout:printed_page_unknown |
| `ford-workshop-es` p10 | `intro` | `scanned_text` | `auto_extracted` | 93.98% | 291 (7) | 97.2% | 4968×7016 | 2484×3508 | 0 / 0 | no / — | multi_column_layout |
| `ford-workshop-es` p50 | `01-00-3` | `scanned_text` | `auto_extracted` | 85.22% | 247 (35) | 109.8% | 4968×7016 | 2484×3508 | 0 / 0 | no / — | multi_column_layout, interleaved_figures |
| `ford-workshop-es` p120 | `unknown` | `scanned_text` | `auto_extracted` | 84.89% | 270 (34) | 97.3% | 4968×7016 | 2484×3508 | 2 / 0 | no / — | multi_column_layout, interleaved_figures, layout:printed_page_unknown |
| `ford-workshop-es` p390 | `03-01A-37` | `diagram` | `auto_extracted` | 90.97% | 180 (11) | 74.5% | 4968×7016 | 2484×3508 | 1 / 0 | no / — | multi_column_layout, interleaved_figures |
| `ford-workshop-es` p485 | `03-01B-40` | `diagram` | `auto_extracted` | 92.67% | 259 (8) | 98.1% | 4968×7016 | 2484×3508 | 2 / 0 | no / — | multi_column_layout, interleaved_figures |
| `ford-workshop-es` p515 | `03-01B-72` | `diagram` | `auto_extracted` | 92.42% | 222 (12) | 105.0% | 4968×7016 | 2484×3508 | 1 / 0 | no / — | multi_column_layout, interleaved_figures |
| `ford-workshop-es` p544 | `03-01B-101` | `table` | `partially_recovered` | 89.53% | 605 (48) | 98.6% | 4968×7016 | 2484×3508 | 1 / 1 | sí / — | multi_block_table, multi_column_layout |
| `ford-workshop-es` p649 | `03-05A-6` | `diagram` | `auto_extracted` | 96% | 749 (1) | 99.2% | 4968×7016 | 2484×3508 | 1 / 0 | no / — | interleaved_figures, multi_column_layout |
| `ford-workshop-es` p1450 | `17-02B-9` | `table` | `partially_recovered` | 91.23% | 516 (31) | 99.5% | 4968×7016 | 2484×3508 | 1 / 1 | sí / — | multi_column_layout |
| `ford-workshop-es` p1465 | `18-01-6` | `table` | `partially_recovered` | 88.89% | 358 (30) | 90.5% | 4968×7016 | 2484×3508 | 3 / 1 | sí / — | multi_column_layout, interleaved_figures |
| `ford-workshop-es` p1492 | `Indice-15` | `scanned_text` | `partially_recovered` | 59.5% | 719 (320) | 96.6% | 4968×7016 | 2484×3508 | 0 / 0 | sí / — | interleaved_figures, multi_column_layout |
| `haynes` p1 | `cover` | `scanned_text` | `auto_extracted` | 83.26% | 7 (1) | 100.0% | 1182×1492 | 1182×1492 | 2 / 0 | no / — | interleaved_figures |
| `haynes` p5 | `0-5` | `scanned_text` | `auto_extracted` | 94.32% | 571 (6) | 92.8% | 1189×1557 | 1189×1557 | 0 / 0 | no / — | multi_column_layout |
| `haynes` p50 | `1-23` | `photograph` | `auto_extracted` | 91.69% | 839 (36) | 91.8% | 1172×1545 | 1172×1545 | 3 / 0 | no / — | multi_column_layout, interleaved_figures |
| `haynes` p63 | `2A-6` | `photograph` | `auto_extracted` | 92.98% | 435 (7) | 93.6% | 1153×1549 | 1153×1549 | 1 / 0 | no / — | interleaved_figures, multi_column_layout |
| `haynes` p74 | `2B-1` | `table` | `reviewed` | 85.06% | 226 (27) | 99.7% | 1193×1530 | 1193×1530 | 1 / 0 | sí / p0074.override.json | interleaved_figures, multi_column_layout |
| `haynes` p75 | `2B-2` | `table` | `partially_recovered` | 90.27% | 625 (30) | 86.2% | 1180×1546 | 1180×1546 | 1 / 1 | sí / tbl_haynes_p0075-01.override.json | multi_block_table, multi_column_layout |
| `haynes` p132 | `3-18` | `scanned_text` | `illegible_or_damaged` | 90.59% | 142 (6) | 100.0% | 1183×409 | 1183×409 | 0 / 0 | sí / — | partial_crop, interleaved_figures, multi_column_layout |
| `haynes` p157 | `6-3` | `photograph` | `auto_extracted` | 93.41% | 866 (17) | 68.5% | 1186×1527 | 1186×1527 | 3 / 0 | no / — | multi_column_layout, interleaved_figures |
| `haynes` p158 | `6-4` | `table` | `partially_recovered` | 64.1% | 337 (129) | 89.9% | 1193×1514 | 1193×1514 | 2 / 2 | sí / — | multi_column_layout |
| `haynes` p195 | `8-8` | `scanned_text` | `auto_extracted` | 93.04% | 1019 (22) | 90.6% | 1190×1560 | 1190×1560 | 2 / 0 | no / — | multi_column_layout, interleaved_figures |
| `haynes` p250 | `unknown` | `scanned_text` | `auto_extracted` | 90.09% | 367 (19) | 83.6% | 1200×1554 | 1200×1554 | 4 / 0 | no / — | interleaved_figures, multi_column_layout, layout:printed_page_unknown |
| `haynes` p320 | `12-64` | `schematic` | `illegible_or_damaged` | 40.57% | 131 (91) | 0.0% | 1213×1567 | 1213×1567 | 1 / 0 | sí / — | dense_schematic, handwritten_markings, interleaved_figures |
| `haynes` p330 | `12-74` | `schematic` | `partially_recovered` | 52.2% | 98 (59) | 2.2% | 1219×1547 | 1219×1547 | 1 / 0 | sí / — | dense_schematic, interleaved_figures |

## 4. Diagnóstico previo a la ingesta completa (1.935 páginas)

### Aciertos confirmados
- Preservación visual 100% operativa (33/33 páginas con `.master.png` y `.web.webp` con SHA-256 verificado): los derivados WebP lossless en `ford-training-es` (1179×1622), `ford-workshop-es` (2484×3508 desde 600 DPI) y esquemas/tablas de `haynes` mantienen legibilidad equivalente al maestro PNG.
- Separación de bloques tabulares paralelos en `ford-workshop-es` p544 (`03-01B-101`): `splitParallelTableBlocks` separa limpiamente Bloque 1 y Bloque 2 secuencialmente, eliminando la mezcla horizontal de filas izquierda/derecha del piloto.
- XY-Cut + enmascarado de figuras mejora de forma tangible páginas con dibujos bien acotados como `ford-training-es` p65 (los pasos 3 y 4 y la Nota ya no se ven interrumpidos por etiquetas internas del DLC `VPWR`/`SML`/`GND`).
- Detección de anomalías y política conservadora de fallback visual funcionando en casos extremos: `haynes` p132 (`partial_crop` + `illegible_or_damaged`), `haynes` p320 (`dense_schematic` + `handwritten_markings` + `illegible_or_damaged`), `ford-training-es` p60 y `ford-workshop-es` p1492 (`partially_recovered` con `visualFallbackPreserved: true`).
- Reaplicación determinista de overrides verificados (`tbl_ford-training-es_p0004-01.override.json` → `1773` mm; `p0074.override.json` → `152.2` cu in / `2.5` L / `1-2-3-4-5-6`; `tbl_haynes_p0075-01.override.json` → `14 to 18` ft-lbs).

### Carencias críticas detectadas que conviene corregir antes de la ingesta completa
- Pérdida severa de prosa por enmascarado de figuras de gran área (detectada en páginas de caja amplia): cualquier figura con `extractionMode: "page_region_render"` que cubra >50–80% de la página hace que `layout-analyzer` descarte casi todo el texto OCR de la página en el Markdown final.
- Falsos positivos de `region-detector` sobre papel escaneado gris en `haynes` (umbral `lum < 228`): en `haynes` p132 (y parcialmente p1/p250), el fondo gris del escaneo genera una caja de figura del 88,7% que borra el 100% del texto de p132 pese a un OCR crudo de alta fidelidad (CER ~2%).
- Falso positivo de división tabular en bloques paralelos (tbl:haynes:p0075-01): en `haynes` p75, `splitParallelTableBlocks` confundió el hueco de puntos guía de una tabla clave-valor única de 2 columnas con 2 bloques paralelos, dejando descripciones vacías en Bloque 1 y valores huérfanos en Bloque 2 (incluyendo `1410 18` sin parchear y el error OCR `56 to 77` en lugar del real `55 to 77`), mientras el override marcó la tabla rota como `human_verified`.
- Falta de recorte preciso y persistencia de intercalado multicolumna en `ford-workshop-es` p390 (el blueprint `[0.05,0.13,0.50,0.43]` tapa la lista de herramientas y deja sin enmascarar la mitad del diagrama `EA21572-A`, y el bloque inferior a 2 columnas sigue intercalado) y en `haynes` p50 / p75 (3 columnas inferiores intercaladas línea a línea).
- Efecto colateral en `convert` al procesar páginas fuera de `structure.json` (p. ej. haynes p132): el bucket de respaldo `00-piloto-general` toma rango `1..pageCount`, absorbe páginas que ya pertenecían a capítulos definidos y sobrescribe su `chapterId`/`sectionId`.
- Defectos tabulares menores: bordes verticales de tabla (`|`) leídos como tokens en `ford-workshop-es` p544 y `ford-training-es` p89; fusión indebida de filas consecutivas con columna Nm vacía (`véase el texto`) en `p544` Bloque 2; desajuste de longitud de columnas (2 en cabecera vs 3 en filas no parcheadas) tras aplicar `tbl_ford-training-es_p0004-01.override.json`.

### Acciones recomendadas para Wave 2
- Antes de lanzar la ingesta completa, limitar el enmascarado de `insideFigureBox` en `layout-analyzer.ts` para que nunca enmascare regiones que superen ~45% del área de página (o convertir los blueprints de página completa `p0485-02`, `p0515-01`, `p0649-01`, `haynes p0063-01`, `haynes p0074-01` a `full_page_extract` o cajas ajustadas al dibujo real) y corregir el `normBox` de `ford-workshop-es` p390 a `[0.10, 0.21, 0.93, 0.76]`.
- Calibrar `region-detector.ts` con umbral adaptativo respecto al fondo de página (percentil de luminancia de papel en vez de constante fija `228`) para evitar que páginas con fondo gris de Haynes (p132, p250) disparen figuras falsas.
- Endurecer `splitParallelTableBlocks` en `table-extractor.ts` exigiendo al menos 2 subcolumnas con separación horizontal real (gutter interno o tokens numéricos en ambos lados) antes de dividir bloques, y filtrar tokens que sean meramente bordes verticales (`|`) antes de construir filas/fusionar continuaciones.
- Restringir el bucket fallback `00-piloto-general` en `conversion/index.ts` para que solo agrupe páginas huérfanas (sin nodo en `structure.json`), sin reasignar `chapterId`/`sectionId` de páginas ya cubiertas, y usar `segment --full` antes de la ingesta completa.
- Corregir `overrides/haynes/tables/tbl_haynes_p0075-01.override.json` (añadir corrección verificada `55 to 77` para Front mount `Insulator-to-crossmember nuts` y no elevar a `human_verified` tablas con filas no verificadas) y normalizar longitudes de fila tras aplicar `columns` en overrides (`p0004`).

