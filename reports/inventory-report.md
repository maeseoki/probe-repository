# Inventario Documental y Análisis Estructural de Fuentes PDF

- **Schema Version**: `1.0.0`
- **Generado**: `2026-11-30T15:46:44.754Z`
- **Entorno**: `Linux 6.18.33.2-microsoft-standard-WSL2 (x64, WSL2)` · Node `v24.16.0`
- **Herramientas verificadas**: `qpdf version 12.3.2`, `pdfinfo version 26.01.0`, `pdftotext version 26.01.0`, `pdfimages version 26.01.0`, `pdftoppm version 26.01.0`, `pdftocairo version 26.01.0`, `tesseract 5.5.0`

## 1. Resumen Ejecutivo de las 3 Fuentes

| Source ID | Título impreso verificado | Edición / Fecha real | Páginas | Tamaño | Imagen / DPI | Texto digital / OCR previo | Páginas piloto |
| :--- | :--- | :--- | ---: | ---: | :--- | :--- | ---: |
| `ford-training-es` | Capacitación Técnica de Postventa — Lanzamiento Nuevo Producto 00/219: Ford Probe 24V | 00/219 · CG 7488 E 09/92 (Edición española) (1992-09) | 99 | 17.75 MiB (18,616,543 B) | /DCTDecode · 200x200 ppi | 0 digital, 14 `/Font` vacías, 85 imagen | 15 |
| `ford-workshop-es` | Manual de taller Probe | 12/93 · Código de pedido CG 1577/ES (© Marzo 1993) (1993-12) | 1493 | 435.95 MiB (457,126,854 B) | /CCITTFaxDecode · 600x600 ppi | 0 digital, 0 `/Font` vacías, 1493 imagen | 15 |
| `haynes` | Mazda 626 & MX-6 / Ford Probe 1993 thru 2001 — Haynes Automotive Repair Manual (No. 61042) | Manual No. 61042 (código 7E4 - 61042); página legal 0-2 omitida en escaneo (unknown (cobertura hasta MY 2001; edición >= 2001, pág. legal 0-2 ausente)) | 343 | 130.69 MiB (137,042,234 B) | /DCTDecode · 72x72 ppi | 0 digital, 0 `/Font` vacías, 343 imagen | 14 |

## 2. Descubrimientos Editoriales y Aplicabilidad Verificada Visualmente

### `ford-training-es` — Capacitación Técnica de Postventa — Lanzamiento Nuevo Producto 00/219: Ford Probe 24V

- **Archivo original**: `sources/originals/Capacitacion oficial ford probe 24.pdf`
- **SHA-256**: `65663e5ceb06cf42b9c1cd8662a17d55377a7ee65a588b1a5879db025991c2bf`
- **Tamaño / Páginas / Versión PDF**: 17.75 MiB (18,616,543 B) · 99 págs · PDF 1.5
- **Editorial verificada**: Ford-Werke Aktiengesellschaft (Asistencia Técnica – Programas de Servicio D-P/GZK-T1) / Ford España, S.A.
- **Edición / Código**: 00/219 · CG 7488 E 09/92 (Edición española)
- **Fecha de publicación impresa**: 1992-09 (fecha de escaneo/creación PDF: `2018-11-18T17:37:30+01:00`)
- **Idioma(s) / Estado de publicación**: `es` · `private_only`
- **Aplicabilidad exacta verificada**: Ford Probe 2G 24V (2.5L DOHC V6 KL-DE, transmisión manual M5, MY 1993 / lanzamiento mediados 1993, exclusivo mercado europeo WMI 1FD).
- **Polaridad y espacio de color**: JPEG RGB de 8 bits estándar; fondo crema/blanco y tinta negra.

#### Estructura y Paginación
- **Outlines (marcadores)**: `false` · **PageLabels**: `false` · **StructTreeRoot**: `true` · **XMP Metadata**: `false`
- **Patrón de paginación impresa vs física**: Portada y mapa documental sin numerar (p1–p2); numeración arábiga continua 1–56 en p3–p58 (desfase -2), seguida de página desplegable izquierda sin numerar en p59 (Explicación Fig. 60) que desplaza la numeración a 57–95 en p60–p98 (desfase -3); colofón legal sin numerar en p99.
- **Páginas físicas con TOC/Índices**: Ninguna (sin tabla de contenidos impresa)
- **Distribución de contenido**: 0 texto digital, 14 capa `/Font` vacía, 0 OCR previo, 85 solo imagen, 0 mixtas; 0 candidatas a blanco/separador.

#### Imagen, Geometría y Tipos de Contenido
- **MediaBox**: 595.32 x 841.92 pt (99p)
- **Rotaciones**: 0° (99p)
- **Filtros de stream**: `/DCTDecode` (99)
- **Espacios de color**: `/DeviceRGB (8-bit)` (99)
- **Dimensiones en píxeles**: Uniform 1179x1622 px across all 99 images
- **DPI nominal / efectivo**: 200x200 ppi / ~143–200 DPI efectivos (imágenes JPEG RGB de 1179x1622 px incrustadas en A4 con márgenes blancos externos del escaneado; 200x200 ppi declarados sobre el área de imagen)
- **Evaluación de calidad**: Buena legibilidad general en texto impreso a una columna y tablas; papel amarillento con perforaciones de archivador y ligeras sombras de encuadernación. La microtipografía de esquemas eléctricos densos (p60, Fig. 60) está cerca del límite de nitidez por la compresión JPEG a 1179x1622 px.
- **Tipos visuales detectados**: tablas=`true`, fotografías=`false`, diagramas mecánicos=`true`, esquemas/diagramas eléctricos=`true`.

#### Anomalías y Riesgos Detectados
- **p1 (`other`)**: El nombre de archivo dice 'ford probe 24', pero la portada oficial impresa corresponde a 'Ford Probe 24V' (código CG 7488 E 09/92, folleto 00/219, lanzamiento europeo mediados de 1993).
- **p4 (`other`)**: Errata tipográfica en el original impreso ('Dimesiones del vehículo'); también presenta discrepancia en par de apriete de ruedas en p5 (88–118 Nm frente a 89–117 Nm en ford-workshop-es p544).
- **p9 (`empty_font_layer`)**: Primera de 14 páginas (9, 11, 13, 15, 16, 21, 45, 47, 49, 50, 51, 52, 72, 99) con recurso /Font y StructTreeRoot procedentes de Microsoft Word 2010 pero 0 caracteres extraíbles con pdftotext.
- **p59 (`other`)**: Página izquierda de desplegable sin número impreso ('Explicación de la Fig. 60') que desplaza la correlación página física → página impresa de -2 a -3 a partir de p60 (impresa 57).
- **p60 (`dense_schematic`)**: Diagrama completo del circuito de control del motor PCM (Fig. 60, pines 1A–3Z) en desplegable escaneado con bordes de portada visibles a la izquierda y etiquetas de pines muy pequeñas (~6–8 px de altura).

#### Muestra Piloto Seleccionada (15 páginas)

| Pág. física | Pág. impresa | Categorías | Justificación |
| ---: | :--- | :--- | :--- |
| 1 | `cover` | `cover` | Portada oficial en color (CG 7488 E 09/92, 00/219, Ford Probe 24V) con metadatos editoriales reales. |
| 2 | `unnumbered` | `diagram`, `document_map` | Esquema de jerarquía documental oficial de los 5 manuales europeos del Probe 24V. |
| 3 | `1` | `prose`, `applicability_notice` | Prólogo con aplicabilidad exacta (introducción mediados 1993, mercado europeo, identificador VIN 1FD). |
| 4 | `2` | `specification_table` | Tabla de dimensiones del vehículo en mm; prueba extracción tabular simple con bordes completos. |
| 5 | `3` | `specification_table`, `torque_value` | Especificaciones de neumáticos, presiones y par de apriete de ruedas (88–118 Nm, contraste multi-fuente). |
| 7 | `5` | `mechanical_diagram`, `identification` | Diagrama de decodificación del VIN europeo (1FD C T22 B 9 P 5 100001) con líneas guía. |
| 12 | `10` | `mechanical_diagram`, `numbered_legend` | Ilustración técnica de servodirección (Fig. 4) con 8 cotas numeradas y leyenda bicolumna. |
| 22 | `20` | `mechanical_diagram`, `largest_stream` | Vista en perspectiva del motor V6 24V 2,5L (Fig. 15); mayor stream JPEG del manual (261 KiB). |
| 39 | `37` | `mechanical_diagram`, `ignition_pinout` | Ubicación y despiece del distribuidor (Fig. 39–40) con asignación de cables A–F a cilindros 1–6. |
| 45 | `43` | `empty_font_layer`, `exploded_view` | Vista explosionada del sistema de escape (Fig. 48) y muestra de página con capa /Font vacía de Word. |
| 55 | `53` | `pinout_connector`, `electrical_schematic` | Diagrama de conector y circuito interno del sensor TPS con interruptor de ralentí (Fig. 58). |
| 60 | `57` | `electrical_schematic`, `dense_schematic` | Esquema eléctrico completo de control de motor PCM (Fig. 60, pines 1A–3Z); caso límite para OCR/render. |
| 65 | `62` | `obd1_diagnostics`, `diagnostic_procedure`, `pinout_connector` | Procedimiento con probador STAR y asignación de terminales del conector DLC (VPWR, PCM STI/STO, ABS, SML, GND). |
| 89 | `86` | `specification_table`, `maintenance` | Tabla densa de 3 columnas con especificaciones Ford de lubricantes y refrigerantes (ESE-M2C153-E, MERCON). |
| 99 | `legal_colophon` | `legal_colophon`, `empty_font_layer`, `smallest_stream` | Página legal final (© 1992 Ford-Werke AG / Ford España S.A.), capa /Font vacía y stream pequeño (99 KiB). |

### `ford-workshop-es` — Manual de taller Probe

- **Archivo original**: `sources/originals/MANUAL DE TALLER OFICIAL FORD PROBE EN ESPAÑOL.pdf`
- **SHA-256**: `727162d587dde11749a1131c9b3fd4579369a7e49e85a404298cc9f620d15655`
- **Tamaño / Páginas / Versión PDF**: 435.95 MiB (457,126,854 B) · 1493 págs · PDF 1.6
- **Editorial verificada**: Ford Motor Company Limited (Technical Service and Publications, Brentwood, Essex, UK; producción Herrmann and Kraemer GmbH & Co KG, Alemania)
- **Edición / Código**: 12/93 · Código de pedido CG 1577/ES (© Marzo 1993)
- **Fecha de publicación impresa**: 1993-12 (fecha de escaneo/creación PDF: `2019-07-31T10:32:01+02:00`)
- **Idioma(s) / Estado de publicación**: `es` · `private_only`
- **Aplicabilidad exacta verificada**: Ford Probe 2G vendidos en Europa (edición 12/93), motores 2.0L DOHC 16V (FS) y 2.5L DOHC 24V V6 (KL-DE), transmisión manual (07-03), volante a izquierda (LHD) y derecha (RHD).
- **Polaridad y espacio de color**: 1-bit CCITTFaxDecode (/DeviceGray, sin /BlackIs1 invertido). Confirmado visual y estadísticamente: ~92% blanco / ~8% negro tanto con `pdfimages -png` como con `pdftoppm`.

#### Estructura y Paginación
- **Outlines (marcadores)**: `false` · **PageLabels**: `false` · **StructTreeRoot**: `false` · **XMP Metadata**: `true`
- **Patrón de paginación impresa vs física**: Portada/Índice/Legal/Intro sin código de sección (p1–p10); cuerpo jerárquico `GG-SS[L]-P` (Grupo 00–18 omitiendo 16, Sección con sufijo A=2,0L / B=2,5L o volante izq./der., Página interna); Glosario numerado 1–6 (p1472–p1477) e Índice alfabético numerado 1–16 (p1478–p1493). Grupos 00–11 llevan pie `12/93 | Probe | GG-SS-P`; Grupos 12–18 llevan cabecera `GG-SS-P` y pie `Manual de taller del Probe`.
- **Páginas físicas con TOC/Índices**: 1, 2, 3, 1478, 1479, 1480, 1481, 1482, 1483, 1484, 1485, 1486, 1487, 1488, 1489, 1490, 1491, 1492, 1493
- **Distribución de contenido**: 0 texto digital, 0 capa `/Font` vacía, 0 OCR previo, 1493 solo imagen, 0 mixtas; 52 candidatas a blanco/separador (primeras: 5, 7, 9, 11, 17, 21, 37, 47, 67, 89, 105, 119, 179, 203, 239, ...).

#### Imagen, Geometría y Tipos de Contenido
- **MediaBox**: 595.32 x 841.92 pt (1493p)
- **Rotaciones**: 0° (1493p)
- **Filtros de stream**: `/CCITTFaxDecode` (1493)
- **Espacios de color**: `/DeviceGray (1-bit)` (1493)
- **Dimensiones en píxeles**: Uniform 4968x7016 px across all 1493 images
- **DPI nominal / efectivo**: 600x600 ppi / 600x600 DPI reales nativos (1-bit CCITTFaxDecode 4968x7016 px en hoja A4 595.32x841.92 pt)
- **Evaluación de calidad**: Excelente nitidez tipográfica y de dibujo técnico lineal gracias al escaneo nativo a 600 DPI 1-bit en RICOH Aficio MP C3002. Contiene reversos completamente en blanco procedentes de escaneo dúplex (~51–58 KiB, solo perforaciones de archivador) y leve moteado/traspaso binarizado en las últimas páginas del índice alfabético (p1490–p1493).
- **Tipos visuales detectados**: tablas=`true`, fotografías=`false`, diagramas mecánicos=`true`, esquemas/diagramas eléctricos=`true`.

#### Anomalías y Riesgos Detectados
- **p1 (`other`)**: Polaridad CCITTFaxDecode verificada en p1, p2 y p59: tanto `pdfimages -png` como `pdftoppm` producen fondo blanco (~92% píxeles claros) y trazo negro (~8% píxeles oscuros); no requiere inversión.
- **p5 (`blank_or_divider`)**: Reverso en blanco escaneado en dúplex (solo perforaciones de archivador y borde fino); patrón repetido en decenas de páginas con stream < 58 KiB (p5, p7, p9, p11, p17, p21, p89, etc.).
- **p10 (`other`)**: El manual omite intencionalmente el Grupo 16 y deriva el diagnóstico de gestión del motor al manual separado 'Manual de pruebas de sistemas de vehículos del Probe'.
- **p1122 (`other`)**: Cambio de maquetación entre grupos: los grupos 12–18 ubican el código `GG-SS-P` en la cabecera superior (en ambos extremos) en lugar del pie de página con fecha `12/93`.
- **p1492 (`damaged_or_illegible`)**: Páginas finales del índice alfabético (p1490–p1493) presentan moteado y traspaso de texto del reverso tras binarización 1-bit, afectando la limpieza de líneas de puntos guía.

#### Muestra Piloto Seleccionada (15 páginas)

| Pág. física | Pág. impresa | Categorías | Justificación |
| ---: | :--- | :--- | :--- |
| 1 | `cover` | `cover`, `toc_overview` | Portada oficial con tabla maestra de Grupos 00–18 y verificación directa de polaridad CCITTFaxDecode. |
| 2 | `toc-1` | `toc`, `multi_column_text` | Índice general (Grupos 00–09) con separación explícita de motores 2,0L (A) y 2,5L (B). |
| 4 | `legal` | `legal_colophon` | Colofón legal oficial (Ford Motor Company Limited, © Marzo 1993, CG 1577/ES, revisión 12/93). |
| 5 | `blank` | `blank_or_divider` | Página en blanco de reverso dúplex (~51–53 KiB) para calibrar detector automático de blancos. |
| 10 | `intro` | `structure_reference` | Página 'Cómo utilizar este manual' que define oficialmente el esquema de numeración GG-SS[L]-P. |
| 59 | `01-00-12` | `multi_column_text`, `largest_stream`, `procedures` | Texto denso a dos columnas con listas anidadas; página con mayor stream CCITT del PDF (553 KiB). |
| 390 | `03-01A-37` | `mechanical_diagram`, `procedures`, `engine_2_0l` | Motor 2,0L: diagrama de soportes de motor (EA21572-A) y procedimiento de desmontaje con avisos. |
| 485 | `03-01B-40` | `mechanical_diagram`, `torque_sequence`, `engine_2_5l` | Motor 2,5L: 4 diagramas de volante/embrague con orden numerado de apriete y pares (61–67 Nm). |
| 515 | `03-01B-72` | `mechanical_diagram`, `timing_belt`, `engine_2_5l` | Motor 2,5L: calado y montaje de correa de distribución (5 figuras técnicas con cotas en español). |
| 544 | `03-01B-101` | `torque_table`, `specification_table`, `engine_2_5l` | Tabla maestra de pares de apriete del Motor 2,5L en Nm a doble bloque con notas al pie. |
| 649 | `03-05A-6` | `mechanical_diagram`, `multi_column_text`, `engine_2_0l` | Correas de transmisión 2,0L: diagnóstico de desgaste (A20165-A, A20166-A) y prosa técnica densa. |
| 1350 | `17-01-19` | `diagnostic_procedure`, `diagnostic_table` | Alumbrado exterior: cuadros de inspección visual y diagnóstico de faros con saltos a pruebas HL. |
| 1450 | `17-02B-9` | `diagnostic_procedure`, `pinpoint_test`, `electrical_table` | Pruebas entre terminales IE14–IE17 en tabla de 3 columnas con colores de cable y valores en ohmios. |
| 1465 | `18-01-6` | `fuse_box`, `electrical_diagram`, `specification_table` | Caja de fusibles interior: diagramas de disposición (PA19782-A, PA19487-C) y tabla de 15 fusibles. |
| 1492 | `Indice-15` | `index`, `speckle_noise`, `low_quality_scan` | Índice alfabético final con ruido de binarización y traspaso para evaluar limpieza previa a OCR. |

### `haynes` — Mazda 626 & MX-6 / Ford Probe 1993 thru 2001 — Haynes Automotive Repair Manual (No. 61042)

- **Archivo original**: `sources/originals/haynes_ford_probe__mazda_mx6_9.pdf`
- **SHA-256**: `778c5ef6c7d68540b2aa3f6aab717737e994d12a1aaa30b6a373c45ae268ef70`
- **Tamaño / Páginas / Versión PDF**: 130.69 MiB (137,042,234 B) · 343 págs · PDF 1.3
- **Editorial verificada**: Haynes Publishing Group (Sparkford, Somerset, UK) / Haynes North America, Inc. (Newbury Park, CA, USA)
- **Edición / Código**: Manual No. 61042 (código 7E4 - 61042); página legal 0-2 omitida en escaneo
- **Fecha de publicación impresa**: unknown (cobertura hasta MY 2001; edición >= 2001, pág. legal 0-2 ausente) (fecha de escaneo/creación PDF: `2010-04-22T17:39:28+02:00`)
- **Idioma(s) / Estado de publicación**: `en` · `private_only`
- **Aplicabilidad exacta verificada**: Ford Probe 2G (1993–1997), Mazda MX-6 (1993–1997) y Mazda 626 (1993–2001); motores 2.0L I4 y 2.5L V6; transmisión manual 5v y automática 4v; mercado US/North America (unidades imperiales Ft-lbs/in-lbs).
- **Polaridad y espacio de color**: JPEG RGB de 8 bits estándar; fondo gris papel/blanco y texto oscuro.

#### Estructura y Paginación
- **Outlines (marcadores)**: `false` · **PageLabels**: `false` · **StructTreeRoot**: `false` · **XMP Metadata**: `false`
- **Patrón de paginación impresa vs física**: Portada y portadilla sin numerar (p1–p2; página legal 0-2 omitida en escaneo); secciones por capítulo `<Cap>[Parte]-<Pág>` (`0-3` a `0-27`, `1-1`..`1-30`, `2A-1`..`2A-16`, `2B-1`..`2B-18`, `2C-1`.., `3-1`..`12-78`), índice alfabético `IND-1`..`IND-7` (p336–p342) y contraportada interior de bujías en p343.
- **Páginas físicas con TOC/Índices**: 3, 336, 337, 338, 339, 340, 341, 342
- **Distribución de contenido**: 0 texto digital, 0 capa `/Font` vacía, 0 OCR previo, 343 solo imagen, 0 mixtas; 0 candidatas a blanco/separador.

#### Imagen, Geometría y Tipos de Contenido
- **MediaBox**: 1200 x 1600 pt (343p)
- **Rotaciones**: 0° (343p)
- **Filtros de stream**: `/DCTDecode` (343)
- **Espacios de color**: `/DeviceRGB (8-bit)` (343)
- **Dimensiones en píxeles**: Variable: W 1023–1227 px, H 409–1593 px across 343 images (top: 1193x1557 (5p), 1180x1554 (4p), 1193x1543 (3p))
- **DPI nominal / efectivo**: 72x72 ppi / ~140–145 DPI efectivos sobre formato impreso US (~8.5x11 in, imágenes JPEG ~1180x1555 px); MediaBox sintético 1200x1600 pt a 72 ppi nominales
- **Evaluación de calidad**: Calidad media-baja con papel fino de periódico (traspaso/bleed-through visible), ligero sombreado en márgenes interiores, fotografías en medio tono con ruido JPEG, páginas finales de capítulo recortadas verticalmente y al menos un esquema eléctrico con anotaciones manuscritas a rotulador (p320). Microtexto de esquemas eléctricos (p298, p330) al límite para OCR automático.
- **Tipos visuales detectados**: tablas=`true`, fotografías=`true`, diagramas mecánicos=`true`, esquemas/diagramas eléctricos=`true`.

#### Anomalías y Riesgos Detectados
- **p1 (`synthetic_mediabox`)**: Las 343 páginas usan un MediaBox sintético de 1200x1600 pt (72 ppi nominales) generado por 'PDFArea Image to PDF Converter Free'; además la portada incluye marca de agua web 'www.clubprobe.mforos.com'.
- **p2 (`other`)**: La página legal/copyright impresa `0-2` fue omitida al escanear: p2 es la portadilla (`0-1`) y p3 salta directamente a `0-3` (Contents), impidiendo leer ISBN y año exacto de copyright.
- **p27 (`low_resolution`)**: Página final de capítulo recortada a altura parcial (1153x493 px) sobre MediaBox 1200x1600 pt; mismo patrón en p132 (1183x409 px), p172 (1167x793 px), p201 (1180x843 px) y p178 (1160x995 px).
- **p132 (`other`)**: Página más pequeña del manual (1183x409 px, 81 KiB), recorte parcial de final de Capítulo 3 (`3-18`) alineado en el tercio inferior del lienzo PDF.
- **p298 (`dense_schematic`)**: Esquema eléctrico muy denso (`12-42`, Engine control system 1998+ V6) a ~140 DPI efectivos con etiquetas de cableado de ~7 px.
- **p320 (`damaged_or_illegible`)**: Esquema eléctrico (`12-64`, Cruise control 1993–1994) con círculos y trazos manuscritos a rotulador superpuestos sobre líneas y etiquetas de cable.

#### Muestra Piloto Seleccionada (14 páginas)

| Pág. física | Pág. impresa | Categorías | Justificación |
| ---: | :--- | :--- | :--- |
| 1 | `cover` | `cover`, `watermark` | Portada oficial Haynes No. 61042 (Mazda 626 & MX-6 / Ford Probe 1993–2001) con marca de agua de escaneo. |
| 2 | `0-1` | `title_page`, `editorial_metadata` | Portadilla con autores, editoriales UK/USA, código 7E4-61042 y modelos cubiertos (Probe 1993–1997). |
| 3 | `0-3` | `toc`, `bleed_through` | Tabla de contenidos maestra (Capítulos 1–12, Wiring diagrams 12-23, Index IND-1) con traspaso de reverso. |
| 50 | `1-23` | `photograph`, `pinout_connector`, `multi_column_text` | Puesta a punto de ralentí y encendido: 3 columnas, fotos y diagrama de puente GND–TEN en DLC. |
| 63 | `2A-6` | `photograph`, `multi_column_text`, `engine_2_0l` | Motor 2.0L 4 cilindros: 6 fotos paso a paso de distribución combinadas con texto en 3 columnas. |
| 74 | `2B-1` | `toc_chapter`, `specification_table`, `mechanical_diagram`, `engine_2_5l` | Inicio Capítulo 2B (V6 2.5L): especificaciones generales, orden de encendido y esquema de distribuidor 93–97 vs 98+. |
| 75 | `2B-2` | `torque_table`, `specification_table`, `multi_column_text` | Tabla completa de pares de apriete del V6 (Ft-lbs / in-lbs) + tolerancias de bomba de aceite y texto 3 columnas. |
| 132 | `3-18` | `partial_height_crop`, `synthetic_mediabox` | Página recortada verticalmente (1183x409 px, menor stream JPEG 81 KiB) en MediaBox sintético 1200x1600 pt. |
| 157 | `6-3` | `obd1_diagnostics`, `photograph`, `pinout_connector` | Procedimiento de lectura de códigos OBD-I (<=1995) con conectores EEC-IV (3 dígitos) y MECS (2 dígitos). |
| 158 | `6-4` | `obd1_diagnostics`, `specification_table` | Tablas completas de códigos DTC OBD-I de 2 dígitos y 3 dígitos con sombreado alterno de filas. |
| 212 | `9-11` | `photograph`, `largest_stream`, `multi_column_text` | Página de mayor stream JPEG (585 KiB) con 7 fotos en medio tono de frenos traseros y texto en 3 columnas. |
| 298 | `12-42` | `electrical_schematic`, `dense_schematic` | Esquema eléctrico denso de gestión de motor V6 (1998+) con microetiquetas de cables y conectores. |
| 320 | `12-64` | `electrical_schematic`, `handwritten_annotation`, `low_quality_scan` | Esquema eléctrico de control de crucero (1993–1994) con anotaciones manuscritas superpuestas. |
| 330 | `12-74` | `electrical_schematic`, `dense_schematic` | Esquema eléctrico HVAC 1994–1997 (4 cilindros) de alta densidad para benchmark OCR y fidelidad visual. |

## 3. Resumen de Muestra Piloto Global

Se han seleccionado **44 páginas piloto verificadas visualmente** (`ford-training-es`: 15 + `ford-workshop-es`: 15 + `haynes`: 14), cubriendo portadas, páginas legales, TOC/índices, texto multi-columna, tablas de especificaciones y pares de apriete, diagramas mecánicos, fotografías en medio tono, esquemas eléctricos densos, pinouts/diagnóstico OBD-I y casos límite (blancos dúplex, capas `/Font` vacías, recortes parciales en MediaBox sintético, ruido 1-bit y anotaciones manuscritas).

