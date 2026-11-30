# Calidad y coste del piloto documental

Se revisaron imágenes originales de página, recortes web, tablas JSON y secciones Markdown de las tres fuentes. La inspección visual cubrió casos representativos de los 44 folios procesados. Las correspondencias siguientes usan `PDF → impresa`. Los activos y registros citados pertenecen al corpus privado.

## Cobertura y costes medidos

| Fuente | Páginas piloto / originales | PDF original (bytes) | Corpus piloto (bytes) | Suma de etapas (s) |
| --- | ---: | ---: | ---: | ---: |
| `ford-training-es` | 15 / 99 | 18 616 543 | 40 347 915 | 24,04 |
| `ford-workshop-es` | 15 / 1 493 | 457 126 854 | 70 757 501 | 40,22 |
| `haynes` | 14 / 343 | 137 042 234 | 58 389 947 | 26,87 |
| **Total** | **44 / 1 935** | **612 785 631** | **169 495 363** | **91,12** |

El tiempo total fue **93,12 s** (93 121,39 ms). OCR ocupó **63,61 s** (68,3 % del total) y figuras **23,01 s** (24,7 %). La diferencia entre el total y la suma de etapas fue de 2,00 s. La exportación privada ocupó **37 215 543 bytes** y la pública **383 bytes** en la instantánea anterior a las unidades curadas. La métrica informa cero fallos de etapa y validación correcta. El registro de repetición indica 1,997 s con checkpoints. La validación local, con las unidades nuevas, contó 44 registros de página, 37 figuras y 9 tablas. En la etapa `figures`, los elementos procesados cuentan páginas con trabajo, mientras la validación cuenta registros individuales. [Métricas](pilot-metrics.json) · [Inventario](inventory.json) · [Repetición](pilot-idempotency-check.json)

Los originales suman **584,40 MiB** (612,79 MB decimales). La extrapolación por fuente multiplica sus bytes de corpus y su tiempo de etapas por el cociente entre páginas totales y páginas piloto:

| Fuente | Tiempo de etapas proyectado | Corpus proyectado |
| --- | ---: | ---: |
| `ford-training-es` | 2 min 39 s | 0,27 GB |
| `ford-workshop-es` | 1 h 07 min | 7,04 GB |
| `haynes` | 10 min 58 s | 1,43 GB |
| **Total** | **1 h 20 min** | **8,74 GB** |

El escalado global uniforme da 1 h 08 min y 7,45 GB. La estimación por fuente refleja mejor el peso del taller de Ford a 600 DPI. La densidad de recortes, los reversos en blanco y el almacenamiento de segmentos pueden cambiar esas cifras. La proyección excluye el tiempo de inspección humana, el coste de un VLM y la sobrecarga de orquestar los lotes. El perfil privado añadiría aproximadamente 1,64 GB si crece con el promedio global de la muestra. [Métricas](pilot-metrics.json) · [Inventario](inventory.json)

## Inspección visual y correspondencia de páginas

| Fuente y página | Evidencia | Resultado |
| --- | --- | --- |
| Capacitación 39 → 37 | Máster, Figs. 39–40 | Se distinguen ubicación, despiece y asociación A–F de las torres con los cilindros. |
| Capacitación 55 → 53 | `fig_ford-training-es_p0055-01.web.webp` y máster | Rótulos 1–4 y trazos del TPS nítidos. El pie del máster conserva la leyenda funcional que queda fuera del recorte. |
| Capacitación 60 → 57 | `fig_ford-training-es_p0060-01.web.webp` y máster | Los bloques y ramales PCM se distinguen. Se leen ejemplos como `SML W/R`, `STO LG/R` y `STI R/W`. Otras etiquetas de cavidad y color requieren comprobación localizada. La leyenda del desplegable requiere recuperar la p59. |
| Capacitación 65 → 62 | `fig_ford-training-es_p0065-02.web.webp`, máster y sección | Los siete rótulos del DLC y ambos adaptadores se distinguen. En Markdown, los rótulos y pies de figura interrumpen los pasos de prueba y la nota de repetición. |
| Taller 390 → 03-01A-37 | Máster y sección de motor FS | Etiquetas de soportes legibles. En Markdown, líneas del aviso de combustible y los pasos de las dos columnas quedan intercalados con el dibujo. |
| Taller 485 → 03-01B-40 y 515 → 03-01B-72 | Másteres y sección agrupada bajo 03-01A | Son páginas del V6. En PDF 485, el montaje del volante continúa en la columna derecha. En PDF 515, los pasos 86–90 se leen antes de los pasos 91–95. OCR mezcla ambas columnas. |
| Taller 544 → 03-01B-101 | `fig_ford-workshop-es_p0544-01.web.webp`, máster y tabla JSON | Ambos bloques de apriete son legibles. El JSON mezcla renglones simultáneos de bloques independientes y separa descripciones partidas de sus valores. Se conserva la llamada de la tabla a consultar el texto para las celdas sin par. |
| Taller 649 → 03-05A-6 | `fig_ford-workshop-es_p0649-01.web.webp` y sección | Las dos ilustraciones de desgaste de correas son legibles. El recorte se come parte del comienzo de la columna izquierda y omite el folio. |
| Taller 1465 → 18-01-6 | Máster, PA19782-A, PA19487-C y `fig_ford-workshop-es_p1465-03.web.webp` | Coinciden las posiciones 1–15 del dibujo y de la tabla. Amperaje y color están rotulados en el papel en blanco y negro. Los colores corresponden a los fusibles. |
| Haynes 50 → 1-23 | `fig_haynes_p0050-03.web.webp`, máster y sección | El puente `GND–TEN` se distingue en el diagrama, con apoyo de la foto. El Markdown intercala los pasos de ralentí y avance situados en columnas distintas. |
| Haynes 63 → 2A-6 y 75 → 2B-2 | Másteres y tabla JSON del V6 | Las flechas de calado del FS se leen junto a sus pies. La tabla de pares del V6 ocupa el ancho de página y la prosa inferior cambia a tres columnas. |
| Haynes 157 → 6-3 y 158 → 6-4 | Másteres, `fig_haynes_p0158-01.web.webp` y tablas JSON | Se distinguen los DLC de las Figs. 2.6a y 2.6b y los bloques de dos y tres dígitos. La página completa confirma la cabecera y la separación de las tablas. |
| Haynes 320 → 12-64 y 330 → 12-74 | `fig_haynes_p0320-01.web.webp` y másteres | En el crucero se leen `YEL/RED` y `WHT/GRN` cerca del interruptor de luces de freno. El rotulador superpuesto oscurece tramos. El HVAC de cuatro cilindros identifica 1994–1997 y hoja 2 de 2. Se necesita la hoja anterior para seguir sus continuaciones. |

Capacitación pasa de un desfase de dos folios (PDF 55 → 53) a tres (PDF 60 → 57 y PDF 65 → 62) en el desplegable sin numerar, según el inventario. Taller usa códigos de grupo, sección, variante y página interna. Haynes reinicia por capítulo y el escaneo tiene omisiones. La portadilla Haynes de PDF 2 carece de número impreso visible. El inventario la etiqueta `0-1` y las unidades curadas usan `unknown` para esa página. La p3 sí lleva `0-3`. [Inventario](inventory.json)

## Discrepancias y errores verificados

| Caso | Lectura del piloto | Contraste visual |
| --- | --- | --- |
| Anchura total sin espejos, Capacitación PDF 4 → 2 | `tbl_ford-training-es_p0004-01.json` registra **1373**. | El máster `p0004.master.png` muestra **1773 mm** en la fila B. Error OCR. |
| Par de rueda, Capacitación PDF 5 → 3 y Taller PDF 544 → 03-01B-101 | Los intervalos difieren en ambas ediciones. | **88–118 Nm** en Capacitación y **89–117 Nm** en Taller. Discrepancia de fuente conservada. |
| Colector de escape y bomba de aceite, Haynes PDF 75 → 2B-2 | `tbl_haynes_p0075-01.json` contiene **1410 18** en las dos filas. | El máster da **14–18 ft·lbf** en ambas. Otras filas rotulan explícitamente `in-lbs`. Error OCR. |
| Dimensiones y encendido del V6, Haynes PDF 74 → 2B-1 | La sección OCR muestra **462.2 cubic inches (2.6 liters)** y **1-2-3-4-6-6**. | El máster muestra **152,2 pulgadas cúbicas (2,5 L)** y **1–2–3–4–5–6**. Errores OCR. |
| Volante y plato conductor, Taller PDF 485/544 y Haynes PDF 75 | Ford separa dos filas. Haynes agrupa `flywheel/driveplate`. | **61–67 Nm** frente a **45–49 ft·lbf** concuerdan para el volante al redondear unidades. El alcance de los **18–26 Nm** del «plato conductor» Ford queda en revisión. La página de montaje Ford lo menciona junto a una ilustración del plato de presión del embrague. |

## Cuándo basta el proceso determinista

- `qpdf` fragmentó tres folios del PDF Ford de taller en 45,6 ms con un RSS pico de 21 360 KiB. `pdfimages` conservó su raster de 4968 × 7016 px y la polaridad. En Haynes, el render a `-r 300` alcanzó 5000 × 6667 px por el MediaBox sintético. Use la imagen nativa como máster y escale derivados por ancho cuando convenga. [Evaluación](tool-evaluation.json)
- Tesseract y regiones deterministas sirven para recuperación de texto y búsqueda interna. En p59 de Taller ambos modos recuperaron 6/6 tokens de referencia. A 300 DPI requirió 2,28 s frente a 3,42 s nativo. En p89 de Capacitación, el modo de 300 DPI recuperó 11/11 frente a 10/11 en nativo. Para la tabla Ford p544, ambos modos alcanzaron 33/34, pero el orden del benchmark empeoró a 300 DPI. El 26/26 nativo del benchmark de Haynes p75 puede coexistir con `1410 18` en el JSON del piloto porque recuperar tokens de página y asociar un valor con su fila son mediciones distintas. [Evaluación](tool-evaluation.json)
- Para esquemas densos, el benchmark recuperó 3/10 en la Fig. 60 con ambas resoluciones y 3/10 → 5/10 en Haynes p330 al reescalar. La revisión debe seguir cada conductor desde su terminal, verificar la orientación de la vista y cotejar la leyenda. Un VLM puede proponer regiones o señalar discrepancias para revisión si opera en el entorno autorizado para material privado. El piloto carece de mediciones de coste, precisión o latencia de VLM. [Evaluación](tool-evaluation.json)
- Requieren comprobación humana de la imagen los pares, unidades, pines, colores de cable, DTC, referencias, cambios de variante y asociaciones de tabla. Los casos ambiguos siguen como `pending_review` o `unknown`. Para matrices y procedimientos, compare celdas, secuencia, llamadas y continuidad entre páginas.

## Correcciones integradas y trabajo pendiente para Fase 2

Las tres incidencias estructurales detectadas durante la auditoría de Sol han quedado corregidas por Carbon en el cierre de esta fase:

1. **Separación inequívoca FS (`03-01A` / `03-05A`) frente a KL-DE (`03-01B`)**: se dividieron los nodos en [Segmentación](../packages/pipeline/src/segmentation/index.ts) (`354–445`, `446–560` y `640–660` sin solapamientos), separando limpiamente `03-01a-motor-20l-piloto.md` (p390), `03-01b-motor-25l-v6-piloto.md` (p485, p515, p544) y `03-05a-correas-motor-20l-piloto.md` (p649). Además, la escritura de `structure.json` preserva los enlaces previos `segmentPdfPath` en ejecuciones parciales.
2. **Conversión acumulativa y hash de contenido OCR**: [Conversión](../packages/pipeline/src/conversion/index.ts) ahora fusiona todas las páginas ya extraídas pertenecientes al capítulo al regenerar un nodo y calcula el hash de checkpoint sobre el contenido real de OCR (`rawOcrTsvPath`/`rawOcrTextPath`) y `printedPage`.
3. **Recorte de p649 y fallback de figuras**: [Figuras](../packages/pipeline/src/figures/index.ts) amplió la caja de `p649` (`[0.02, 0.03, 0.96, 0.97]`) para preservar márgenes y folio `03-05A-6`, e incorporó un fallback automático de página completa (`full_page_extract`) para cualquier página visual (`schematic`, `diagram`, `photograph`, `table`) fuera de los recortes piloto curados.

Quedan planificados para la **Fase 2** (ingesta completa) el detector de multi-bloque tabular (para separar horizontalmente las dos columnas de tablas como `p544`) y la segmentación geométrica por regiones alrededor de ilustraciones intercaladas en páginas de dos y tres columnas (`p390`, Haynes `p50`). [Plan completo](full-processing-plan.md)
