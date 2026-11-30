# Evaluación Empírica de Herramientas (Benchmark Real sobre 9 Páginas)

- **Schema Version**: `1.0.0`
- **Generado**: `2026-11-30T15:37:26.354Z`
- **Entorno**: `Linux 6.18.33.2-microsoft-standard-WSL2 (x64, WSL2)` · Node `v24.16.0` · 6 CPUs
- **Idiomas Tesseract disponibles**: `eng`, `osd`, `spa`

## 1. Muestra Evaluada (3 páginas representativas × 3 manuales = 9 páginas)

| Manual | Pág. física | Pág. impresa | Categoría | Idioma OCR | Descripción |
| :--- | ---: | :--- | :--- | :--- | :--- |
| `ford-training-es` | 65 | `62` | `multi_column_text` | `spa` | Procedimiento probador STAR + diagrama de pines DLC (diseño en dos zonas) |
| `ford-training-es` | 89 | `86` | `torque_or_spec_table` | `spa` | Tabla de especificaciones de lubricantes y refrigerantes Ford (3 columnas) |
| `ford-training-es` | 60 | `57` | `electrical_schematic` | `spa` | Esquema eléctrico completo de control del motor PCM (Fig. 60, pines 1A–3Z) |
| `ford-workshop-es` | 59 | `01-00-12` | `multi_column_text` | `spa` | Texto técnico denso a 2 columnas con pasos multinivel (mayor stream CCITT, 553 KiB) |
| `ford-workshop-es` | 544 | `03-01B-101` | `torque_or_spec_table` | `spa` | Tabla maestra a doble bloque de PARES DE APRIETE del Motor 2,5L en Nm |
| `ford-workshop-es` | 1465 | `18-01-6` | `electrical_schematic` | `spa` | Diagramas de caja de fusibles interior (PA19782-A / PA19487-C) + tabla de 15 fusibles |
| `haynes` | 50 | `1-23` | `multi_column_text` | `eng` | Texto denso en 3 columnas (Idle speed & Ignition timing) + fotos + diagrama DLC GND–TEN |
| `haynes` | 75 | `2B-2` | `torque_or_spec_table` | `eng` | Tabla de pares de apriete del motor V6 (Ft-lbs / in-lbs) y tolerancias bomba de aceite + 3 columnas |
| `haynes` | 330 | `12-74` | `electrical_schematic` | `eng` | Esquema eléctrico HVAC 1994–1997 4 cilindros (alta densidad de cables y etiquetas) |

## 2. Suite A — Fragmentación e Inspección PDF (`qpdf --pages` vs `pdf-lib`)

Se extrajo un segmento de 3 páginas representativas por cada PDF original (18 MB, 137 MB y 457 MB) midiendo tiempo real, tamaño del PDF resultante y memoria pico residente (`MaxRSS` vía `/usr/bin/time`).

| Manual | Tamaño PDF | Herramienta | Estado | Tiempo (ms) | Salida | MaxRSS | Amplificación RAM | Notas |
| :--- | ---: | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| `ford-training-es` | 17.75 MiB | `qpdf` | `ok` | 8.7 | 674.9 KiB | 10.7 MiB (10,912 KB) | 0.60× | Streaming C++ por referencias xref; memoria constante independiente de streams no copiados. |
| `ford-training-es` | 17.75 MiB | `pdf-lib` | `ok` | 466.2 | 674.2 KiB | 281.0 MiB (287,752 KB) | 15.83× | Carga todo el archivo en un Uint8Array JS y parsea el grafo completo de objetos antes de copiar 3 páginas. |
| `haynes` | 130.69 MiB | `qpdf` | `ok` | 15.6 | 1.15 MiB | 12.1 MiB (12,412 KB) | 0.09× | Streaming C++ por referencias xref; memoria constante independiente de streams no copiados. |
| `haynes` | 130.69 MiB | `pdf-lib` | `ok` | 2747.2 | 1.15 MiB | 394.4 MiB (403,852 KB) | 3.02× | Carga todo el archivo en un Uint8Array JS y parsea el grafo completo de objetos antes de copiar 3 páginas. |
| `ford-workshop-es` | 435.95 MiB | `qpdf` | `ok` | 45.6 | 1.31 MiB | 20.9 MiB (21,360 KB) | 0.05× | Streaming C++ por referencias xref; memoria constante independiente de streams no copiados. |
| `ford-workshop-es` | 435.95 MiB | `pdf-lib` | `blocked_by_memory_policy` | — | N/A | N/A | — | Bloqueado por política de seguridad de memoria (prohibido cargar 457 MB en RAM JS). Su API PDFDocument.load() exige todo el archivo en Uint8Array; aplicando el factor medido en el PDF de 137 MB (3.02×), proyectaría ≥1316.6 MiB de RSS pico. |

## 3. Suite B — Extracción y Renderizado Visual (`pdfimages` vs `pdftoppm` vs `pdftocairo` vs `pdfjs-dist`)

Comparativa directa sobre las 9 páginas midiendo tiempo (ms), tamaño PNG, `MaxRSS`, resolución real en píxeles, polaridad (`lightPct` / `darkPct`) y nitidez de trazos (energía Laplaciana media en escala de grises).

| Manual | Pág. | Herramienta | Tiempo (ms) | Salida PNG | MaxRSS | Resolución (px) | Polaridad (% claro) | Nitidez (Lap.) | Notas |
| :--- | ---: | :--- | ---: | ---: | ---: | :--- | :--- | ---: | :--- |
| `ford-training-es` | 65 | `pdfimages` | 656.3 | 1.26 MiB | 19.9 MiB (20,384 KB) | 1179×1622 | white_bg_black_ink (94.17%) | 19.96 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `ford-training-es` | 65 | `pdftoppm_300dpi` | 1483.6 | 2.25 MiB | 65.3 MiB (66,848 KB) | 2481×3508 | white_bg_black_ink (97.21%) | 4.02 | Sobremuestreo de 1179×1622 px a 2481×3508 px (A4 300 DPI). |
| `ford-training-es` | 65 | `pdftocairo_300dpi` | 1613.1 | 2.36 MiB | 55.4 MiB (56,776 KB) | 2481×3508 | white_bg_black_ink (97.22%) | 4.04 | Renderizado Cairo 300 DPI de referencia (suavizado distinto a Splash). |
| `ford-training-es` | 65 | `pdfjs_dist` | 672.3 | 1.28 MiB | 344.6 MiB (352,836 KB) | 1179×1622 | white_bg_black_ink (94.18%) | 19.92 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |
| `ford-training-es` | 89 | `pdfimages` | 795.1 | 1.33 MiB | 20.1 MiB (20,556 KB) | 1179×1622 | white_bg_black_ink (93.62%) | 20.10 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `ford-training-es` | 89 | `pdftoppm_300dpi` | 1713.9 | 2.35 MiB | 65.3 MiB (66,852 KB) | 2481×3508 | white_bg_black_ink (96.94%) | 4.05 | Sobremuestreo de 1179×1622 px a 2481×3508 px (A4 300 DPI). |
| `ford-training-es` | 89 | `pdftocairo_300dpi` | 1861.2 | 2.49 MiB | 55.1 MiB (56,472 KB) | 2481×3508 | white_bg_black_ink (96.95%) | 4.07 | Renderizado Cairo 300 DPI de referencia (suavizado distinto a Splash). |
| `ford-training-es` | 89 | `pdfjs_dist` | 672.0 | 1.37 MiB | 343.2 MiB (351,440 KB) | 1179×1622 | white_bg_black_ink (93.62%) | 20.06 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |
| `ford-training-es` | 60 | `pdfimages` | 784.5 | 1.28 MiB | 19.9 MiB (20,348 KB) | 1179×1622 | white_bg_black_ink (95.87%) | 22.60 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `ford-training-es` | 60 | `pdftoppm_300dpi` | 1831.5 | 2.23 MiB | 65.1 MiB (66,684 KB) | 2481×3508 | white_bg_black_ink (98.34%) | 4.54 | Sobremuestreo de 1179×1622 px a 2481×3508 px (A4 300 DPI). |
| `ford-training-es` | 60 | `pdftocairo_300dpi` | 1987.5 | 2.35 MiB | 55.1 MiB (56,416 KB) | 2481×3508 | white_bg_black_ink (98.35%) | 4.57 | Renderizado Cairo 300 DPI de referencia (suavizado distinto a Splash). |
| `ford-training-es` | 60 | `pdfjs_dist` | 706.1 | 1.41 MiB | 345.0 MiB (353,272 KB) | 1179×1622 | white_bg_black_ink (95.87%) | 22.57 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |
| `ford-workshop-es` | 59 | `pdfimages` | 334.9 | 368.4 KiB | 19.2 MiB (19,656 KB) | 4968×7016 | white_bg_black_ink (89.36%) | 16.56 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `ford-workshop-es` | 59 | `pdftoppm_300dpi` | 815.6 | 513.6 KiB | 77.8 MiB (79,644 KB) | 2481×3508 | white_bg_black_ink (88.35%) | 24.07 | Submuestreo limpio 600→300 DPI con antialiasing de Poppler Splash. |
| `ford-workshop-es` | 59 | `pdftocairo_300dpi` | 857.0 | 513.0 KiB | 187.3 MiB (191,828 KB) | 2481×3508 | white_bg_black_ink (88.36%) | 24.09 | Renderizado Cairo 300 DPI de referencia (suavizado distinto a Splash). |
| `ford-workshop-es` | 59 | `pdfjs_dist` | 854.1 | 874.0 KiB | 376.0 MiB (385,040 KB) | 4968×7016 | white_bg_black_ink (89.36%) | 16.56 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |
| `ford-workshop-es` | 544 | `pdfimages` | 296.8 | 262.7 KiB | 19.9 MiB (20,360 KB) | 4968×7016 | white_bg_black_ink (89.33%) | 15.43 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `ford-workshop-es` | 544 | `pdftoppm_300dpi` | 698.7 | 413.6 KiB | 78.7 MiB (80,600 KB) | 2481×3508 | white_bg_black_ink (88.22%) | 22.60 | Submuestreo limpio 600→300 DPI con antialiasing de Poppler Splash. |
| `ford-workshop-es` | 544 | `pdftocairo_300dpi` | 687.6 | 413.8 KiB | 188.1 MiB (192,600 KB) | 2481×3508 | white_bg_black_ink (88.23%) | 22.60 | Renderizado Cairo 300 DPI de referencia (suavizado distinto a Splash). |
| `ford-workshop-es` | 544 | `pdfjs_dist` | 854.8 | 717.5 KiB | 380.3 MiB (389,404 KB) | 4968×7016 | white_bg_black_ink (89.33%) | 15.43 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |
| `ford-workshop-es` | 1465 | `pdfimages` | 252.5 | 198.9 KiB | 21.8 MiB (22,368 KB) | 4968×7016 | white_bg_black_ink (90.54%) | 12.06 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `ford-workshop-es` | 1465 | `pdftoppm_300dpi` | 577.1 | 319.6 KiB | 80.3 MiB (82,228 KB) | 2481×3508 | white_bg_black_ink (89.61%) | 17.66 | Submuestreo limpio 600→300 DPI con antialiasing de Poppler Splash. |
| `ford-workshop-es` | 1465 | `pdftocairo_300dpi` | 598.6 | 319.7 KiB | 190.3 MiB (194,864 KB) | 2481×3508 | white_bg_black_ink (89.65%) | 17.73 | Renderizado Cairo 300 DPI de referencia (suavizado distinto a Splash). |
| `ford-workshop-es` | 1465 | `pdfjs_dist` | 773.9 | 624.8 KiB | 378.8 MiB (387,916 KB) | 4968×7016 | white_bg_black_ink (90.54%) | 12.06 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |
| `haynes` | 50 | `pdfimages` | 678.7 | 2.62 MiB | 19.5 MiB (20,012 KB) | 1172×1545 | white_bg_black_ink (81.2%) | 71.88 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `haynes` | 50 | `pdftoppm_300dpi` | 4615.3 | 3.71 MiB | 237.0 MiB (242,640 KB) | 5000×6667 | white_bg_black_ink (82.28%) | 21.88 | MediaBox sintético 1200×1600 pt infla `-r 300` a 5000×6667 px (4× más píxeles que A4/Letter 300 DPI). |
| `haynes` | 50 | `pdftocairo_300dpi` | 4404.6 | 3.72 MiB | 151.2 MiB (154,780 KB) | 5000×6667 | white_bg_black_ink (82.28%) | 21.88 | Backend Cairo sufre la misma inflación 5000×6667 px por MediaBox sintético; salida PNG más pesada que pdftoppm. |
| `haynes` | 50 | `pdfjs_dist` | 699.2 | 2.66 MiB | 345.0 MiB (353,308 KB) | 1172×1545 | white_bg_black_ink (81.21%) | 71.86 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |
| `haynes` | 75 | `pdfimages` | 1170.8 | 1.88 MiB | 19.9 MiB (20,372 KB) | 1180×1546 | white_bg_black_ink (94.71%) | 29.26 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `haynes` | 75 | `pdftoppm_300dpi` | 3572.8 | 3.00 MiB | 237.8 MiB (243,476 KB) | 5000×6667 | white_bg_black_ink (94.98%) | 9.62 | MediaBox sintético 1200×1600 pt infla `-r 300` a 5000×6667 px (4× más píxeles que A4/Letter 300 DPI). |
| `haynes` | 75 | `pdftocairo_300dpi` | 3428.9 | 3.00 MiB | 151.7 MiB (155,332 KB) | 5000×6667 | white_bg_black_ink (94.98%) | 9.59 | Backend Cairo sufre la misma inflación 5000×6667 px por MediaBox sintético; salida PNG más pesada que pdftoppm. |
| `haynes` | 75 | `pdfjs_dist` | 677.0 | 2.00 MiB | 344.4 MiB (352,636 KB) | 1180×1546 | white_bg_black_ink (94.72%) | 29.26 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |
| `haynes` | 330 | `pdfimages` | 1591.5 | 1.52 MiB | 20.0 MiB (20,528 KB) | 1219×1547 | white_bg_black_ink (94.07%) | 21.00 | Extracción sin remuestreo del raster original incrustado (máxima fidelidad y velocidad). |
| `haynes` | 330 | `pdftoppm_300dpi` | 3116.2 | 2.63 MiB | 241.0 MiB (246,752 KB) | 5000×6667 | white_bg_black_ink (94.17%) | 7.43 | MediaBox sintético 1200×1600 pt infla `-r 300` a 5000×6667 px (4× más píxeles que A4/Letter 300 DPI). |
| `haynes` | 330 | `pdftocairo_300dpi` | 2954.0 | 2.64 MiB | 152.7 MiB (156,380 KB) | 5000×6667 | white_bg_black_ink (94.16%) | 7.42 | Backend Cairo sufre la misma inflación 5000×6667 px por MediaBox sintético; salida PNG más pesada que pdftoppm. |
| `haynes` | 330 | `pdfjs_dist` | 693.1 | 1.84 MiB | 343.8 MiB (352,012 KB) | 1219×1547 | white_bg_black_ink (94.07%) | 20.99 | Extracción de XObject vía getOperatorList()+sharp sobre slice de 1 pág; page.render() requiere canvas nativo ausente en Node headless. |

## 4. Suite C — OCR Tesseract Nativo (`spa` / `eng`): Resolución Nativa vs 300 DPI

Ejecución de `tesseract 5.5.0` (`--oem 1 --psm 3 txt tsv`) sobre texto multi-columna, tablas de pares/especificaciones y esquemas eléctricos. En `haynes` (MediaBox sintético 1200×1600 pt), el modo `dpi_300` se normalizó a 2550 px de ancho (~300 DPI efectivos sobre 8,5 pulgadas) para evitar la inflación errónea a 5000×6667 px de `-r 300`.

| Manual | Pág. | Categoría | Modo | Entrada (px) | Tiempo (ms) | MaxRSS | Palabras | Conf. media | <60% conf | Recall valores | Orden lectura |
| :--- | ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `ford-training-es` | 65 | `multi_column_text` | `native` | 1179x1622 | 660.2 | 62.1 MiB (63,584 KB) | 215 | 87.1% | 12.1% | 9/9 (100.0%) | OK |
| `ford-training-es` | 65 | `multi_column_text` | `dpi_300` | 2481x3508 | 931.8 | 124.5 MiB (127,528 KB) | 188 | 93.2% | 3.7% | 9/9 (100.0%) | OK |
| `ford-training-es` | 89 | `torque_or_spec_table` | `native` | 1179x1622 | 731.8 | 61.6 MiB (63,068 KB) | 210 | 92.0% | 4.8% | 10/11 (90.9%) | OK |
| `ford-training-es` | 89 | `torque_or_spec_table` | `dpi_300` | 2481x3508 | 1045.3 | 124.6 MiB (127,604 KB) | 212 | 94.3% | 1.4% | 11/11 (100.0%) | OK |
| `ford-training-es` | 60 | `electrical_schematic` | `native` | 1179x1622 | 234.3 | 62.2 MiB (63,712 KB) | 19 | 82.1% | 21.1% | 3/10 (30.0%) | OK |
| `ford-training-es` | 60 | `electrical_schematic` | `dpi_300` | 2481x3508 | 710.4 | 125.8 MiB (128,816 KB) | 64 | 56.8% | 51.6% | 3/10 (30.0%) | OK |
| `ford-workshop-es` | 59 | `multi_column_text` | `native` | 4968x7016 | 3416.0 | 267.9 MiB (274,348 KB) | 800 | 95.6% | 0.1% | 6/6 (100.0%) | OK |
| `ford-workshop-es` | 59 | `multi_column_text` | `dpi_300` | 2481x3508 | 2275.8 | 134.8 MiB (138,068 KB) | 797 | 95.8% | 0.0% | 6/6 (100.0%) | OK |
| `ford-workshop-es` | 544 | `torque_or_spec_table` | `native` | 4968x7016 | 3728.9 | 276.2 MiB (282,856 KB) | 572 | 92.6% | 4.0% | 33/34 (97.1%) | OK |
| `ford-workshop-es` | 544 | `torque_or_spec_table` | `dpi_300` | 2481x3508 | 1851.4 | 132.9 MiB (136,104 KB) | 609 | 91.0% | 6.2% | 33/34 (97.1%) | Parcial/Desordenado |
| `ford-workshop-es` | 1465 | `electrical_schematic` | `native` | 4968x7016 | 2257.1 | 276.4 MiB (283,040 KB) | 318 | 91.9% | 4.7% | 10/10 (100.0%) | OK |
| `ford-workshop-es` | 1465 | `electrical_schematic` | `dpi_300` | 2481x3508 | 1344.0 | 127.3 MiB (130,372 KB) | 373 | 85.8% | 12.3% | 10/10 (100.0%) | OK |
| `haynes` | 50 | `multi_column_text` | `native` | 1172x1545 | 1747.7 | 63.7 MiB (65,180 KB) | 839 | 91.7% | 4.3% | 9/9 (100.0%) | OK |
| `haynes` | 50 | `multi_column_text` | `dpi_300` | 2550x3400 | 2826.9 | 135.3 MiB (138,516 KB) | 838 | 92.4% | 3.0% | 9/9 (100.0%) | OK |
| `haynes` | 75 | `torque_or_spec_table` | `native` | 1180x1546 | 1320.2 | 63.6 MiB (65,168 KB) | 625 | 90.3% | 4.8% | 26/26 (100.0%) | OK |
| `haynes` | 75 | `torque_or_spec_table` | `dpi_300` | 2550x3400 | 2915.3 | 133.8 MiB (137,048 KB) | 720 | 76.1% | 22.1% | 25/26 (96.2%) | OK |
| `haynes` | 330 | `electrical_schematic` | `native` | 1219x1547 | 382.6 | 63.5 MiB (65,072 KB) | 98 | 52.2% | 60.2% | 3/10 (30.0%) | OK |
| `haynes` | 330 | `electrical_schematic` | `dpi_300` | 2550x3400 | 733.0 | 133.3 MiB (136,548 KB) | 102 | 70.6% | 27.4% | 5/10 (50.0%) | OK |

### Detalle de tokens omitidos en OCR (para calibración de revisión humana)

- `ford-training-es` p65 (`native`, `multi_column_text`): **100% de tokens verificados recuperados** (9/9).
- `ford-training-es` p65 (`dpi_300`, `multi_column_text`): **100% de tokens verificados recuperados** (9/9).
- `ford-training-es` p89 (`native`, `torque_or_spec_table`): faltaron 1/11 tokens → `ESA-M1C172-A`
- `ford-training-es` p89 (`dpi_300`, `torque_or_spec_table`): **100% de tokens verificados recuperados** (11/11).
- `ford-training-es` p60 (`native`, `electrical_schematic`): faltaron 7/10 tokens → `BOO`, `ECT`, `VREF`, `VPWR`, `GND`, `VRIS1`, `VRIS2`
- `ford-training-es` p60 (`dpi_300`, `electrical_schematic`): faltaron 7/10 tokens → `BOO`, `ECT`, `VREF`, `VPWR`, `GND`, `VRIS1`, `VRIS2`
- `ford-workshop-es` p59 (`native`, `multi_column_text`): **100% de tokens verificados recuperados** (6/6).
- `ford-workshop-es` p59 (`dpi_300`, `multi_column_text`): **100% de tokens verificados recuperados** (6/6).
- `ford-workshop-es` p544 (`native`, `torque_or_spec_table`): faltaron 1/34 tokens → `55`
- `ford-workshop-es` p544 (`dpi_300`, `torque_or_spec_table`): faltaron 1/34 tokens → `89`
- `ford-workshop-es` p1465 (`native`, `electrical_schematic`): **100% de tokens verificados recuperados** (10/10).
- `ford-workshop-es` p1465 (`dpi_300`, `electrical_schematic`): **100% de tokens verificados recuperados** (10/10).
- `haynes` p50 (`native`, `multi_column_text`): **100% de tokens verificados recuperados** (9/9).
- `haynes` p50 (`dpi_300`, `multi_column_text`): **100% de tokens verificados recuperados** (9/9).
- `haynes` p75 (`native`, `torque_or_spec_table`): **100% de tokens verificados recuperados** (26/26).
- `haynes` p75 (`dpi_300`, `torque_or_spec_table`): faltaron 1/26 tokens → `2B-2`
- `haynes` p330 (`native`, `electrical_schematic`): faltaron 7/10 tokens → `20A`, `15A`, `40A`, `BLOWER`, `WHT/BLK`, `BLU/RED`, `GRN/YEL`
- `haynes` p330 (`dpi_300`, `electrical_schematic`): faltaron 5/10 tokens → `20A`, `15A`, `40A`, `WHT/BLK`, `BLU/RED`

## 5. Conclusiones y Decisiones Recomendadas para el Pipeline

- **Fragmentación / Segmentación**: qpdf 12.3.2 es el ganador absoluto: fragmenta 3 páginas del PDF de 457 MB en 45.6 ms con solo 20.9 MiB (21,360 KB) de MaxRSS, mientras pdf-lib en Haynes (137 MB) consume 394.4 MiB (403,852 KB) y 2747.2 ms (frente a 12.1 MiB (12,412 KB) y 15.6 ms en qpdf) e incumple la política de no cargar 457 MB en memoria JS.
- **Estrategia óptima de extracción visual por fuente**:
  - `ford-training-es`: Usar `pdfimages -png` para el máster sin pérdidas (1179×1622 px nativo, instantáneo y sin remuestreo) y `pdftoppm -r 300` solo como entrada de OCR si mejora recall.
  - `ford-workshop-es`: Usar `pdfimages -png` para máster de archivo a 600 DPI 1-bit lossless (polaridad blanco/negro verificada, ~92% blanco, máxima nitidez y tamaño mínimo PNG) y `pdftoppm -r 300` para derivados ligeros u OCR rápido.
  - `haynes`: Usar `pdfimages -png` para el máster (evita el recorte/margen falso y la inflación 5000×6667 px de `-r 300` sobre MediaBox sintético 1200×1600 pt); si se rasteriza con `pdftoppm`, usar siempre `-scale-to-x 2550 -scale-to-y -1` en lugar de `-r 300`.
- **Resolución recomendada para OCR Tesseract por fuente**:
  - `ford-training-es`: Nativo (1179×1622): conf. media 87.1%, recall 73.6%, 542 ms/pág vs 300 DPI (2481×3508): conf. 81.4%, recall 76.7%, 896 ms/pág.
  - `ford-workshop-es`: Nativo 600 DPI (4968×7016): conf. media 93.4%, recall 99%, 3134 ms/pág vs 300 DPI (2481×3508): conf. 90.9%, recall 99%, 1824 ms/pág.
  - `haynes`: Nativo (~1185×1555): conf. media 78.1%, recall 76.7%, 1150 ms/pág vs 300 DPI normalizado (2550px): conf. 79.7%, recall 82.1%, 2158 ms/pág.
- **Hallazgos clave medidos**:
  - qpdf mantiene MaxRSS ≤ 21 MiB y < 50 ms incluso sobre el PDF de 457 MB (1493 págs), mientras pdf-lib escala con el tamaño completo del archivo en JS (393 MiB y 2.75 s en Haynes 137 MB).
  - pdfimages -png mantiene MaxRSS ~20 MiB en los 3 manuales, extrae páginas 600 DPI 1-bit de 4968×7016 px en 248–337 ms (199–368 KiB PNG) y conserva 100% la polaridad correcta (fondo blanco, tinta negra) en ford-workshop-es.
  - pdfjs-dist en Node headless carece de canvas nativo para page.render(); su extracción vía getOperatorList()+sharp sobre slices de 1 página funciona, pero exige 341–378 MiB de MaxRSS (~17× más que pdfimages) y en ford-workshop-es es 2.5–3.1× más lento con PNGs 2.4–3.1× más pesados (8-bit gris vs 1-bit).
  - En Haynes, usar `-r 300` ingenuamente con pdftoppm o pdftocairo dispara el tamaño a 5000×6667 px (3.0–4.6 s, 152–241 MiB MaxRSS) por culpa del MediaBox sintético 1200×1600 pt; escalar por ancho objetivo (`-scale-to-x 2550`) o extraer con `pdfimages -png` elimina este cuello de botella.
  - En OCR Tesseract: 300 DPI mejora tablas/prosa en ford-training-es (p89: 90.9%→100% recall), mientras en ford-workshop-es el 600 DPI nativo preserva mejor el orden de lectura en tablas complejas (p544: OK en 600 DPI vs desordenado en 300 DPI) y en Haynes el nativo evita artefactos en líderes punteados (p75: 90.3% conf y 100% recall vs 76.1% al reescalar). En esquemas eléctricos densos (p60, p330), el recall se queda en 30–50%: obligatoria vinculación de figura maestra y `pending_review`.

