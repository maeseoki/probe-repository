# Plan de procesamiento completo de los manuales

Procesar los **1 935 folios físicos** registrados, que suman **612 785 631 bytes** (584,40 MiB, aproximadamente 585 MiB), con los originales inmutables. Los 44 folios piloto forman parte de ese total. Antes del procesamiento completo, Carbon debe resolver la asignación FS/V6, la pérdida de contenido al convertir rangos parciales y la cobertura de figuras fuera de la muestra. [Inventario](inventory.json) · [Informe de calidad y bloqueos](pilot-quality-and-cost-report.md)

## 1. Preparación y segmentación

1. Ejecutar `pnpm probe doctor`. Comprobar qpdf, Poppler y Tesseract con modelos `spa`, `eng` y `osd`. Confirmar permisos de solo lectura, recuentos y SHA-256 contra `sources/registry.yaml`. Registrar versiones de herramientas y conservar los checkpoints del piloto.
2. Actualizar `pnpm probe inventory` para las tres fuentes juntas. Contrastar las portadas y los índices con los nodos del árbol. Asignar una hoja editorial a cada folio, incluso donde coincidan cabeceras o las cajas A/B signifiquen cosas distintas. Etiquetar las páginas sin número impreso visible como `unknown`. Conservar reversos y separadores en el mapa físico.
3. Materializar segmentos `qpdf` por capítulos completos. En el taller Ford, incluir preliminares, grupos del índice, glosario e índice alfabético. Verificar los límites de sección directamente en el pie o cabecera. En Capacitación, tratar las dos caras de la Fig. 60 como una unidad de lectura. En Haynes, mantener el mapa por capítulo y las páginas ausentes o recortadas identificadas en el inventario.
4. Confirmar sobre p390, p485, p515 y p544 de Taller que cada página cae en su variante. Repetir un lote y verificar que conserva el contenido previamente materializado. Aceptar segmentación y conversión completas solo cuando el conjunto de folios resulte igual al inventario.

## 2. Lotes por fuente

Los rangos siguientes gobiernan extracción, OCR y figuras. Cada lote se sigue con una revisión de discrepancias, recortes y cobertura. Convertir por capítulo completo cuando sus lotes estén terminados. Una ejecución de conversión de toda la fuente también es válida una vez completadas sus etapas de página.

| Orden | Fuente y lotes | Preferencias para OCR y figuras |
| --- | --- | --- |
| 1 | **Capacitación Ford**, 1–58, 59–72 y 73–99. Revisar juntos p59–60 y priorizar p39, p55, p65 y p89 para el proyecto OBD-I. | Máster nativo RGB con `pdfimages`, OCR `spa` nativo. Probar derivado a 300 DPI en tablas o texto dudoso, y recortes por región para esquema y rótulos. |
| 2 | **Taller Ford**, 1–1 493 en ventanas consecutivas de hasta 50 folios, 30 lotes en total. Priorizar las ventanas coincidentes con gestión del V6 y distribución eléctrica una vez fijados los límites. Mantener un libro de páginas completadas en orden físico. | Máster nativo de 600 DPI y un bit. Usar 300 DPI para OCR de prosa cuando conserve el orden y volver al máster para tablas difíciles, diagramas y pies. Verificar los 52 candidatos a blanco o separador antes de omitir su OCR. |
| 3 | **Haynes**, 1–343 en ventanas consecutivas de hasta 50 folios, 7 lotes en total. Priorizar el capítulo 6 y los esquemas del V6 de 1993 y 1994 del capítulo 12. Conservar páginas anterior y posterior al recorte cuando el procedimiento o esquema continúe. | `pdfimages` nativo y OCR `eng`. Para un derivado de recuperación, escalar por ancho hasta 2550 px con relación de aspecto conservada. Revisar p27, p132 y p320 por recortes o trazos superpuestos. |

Los 50 folios son un tamaño inicial de operación. Medir cada lote, ajustar al final del capítulo si facilita la revisión y registrar las ventanas efectivas. Trabajar sobre una fuente a la vez y con concurrencia inicial de dos para OCR. Mantener libros de cobertura por fuente, etapa, rango, versión y folios fallidos. Usar los checkpoints atómicos existentes. Reprocesar elementos concretos tras cambios y reconciliar los derivados correspondientes.

Ejemplo de invocación, una vez resueltos los bloqueos. La etapa `segment` recibe el rango completo de la fuente para materializar su árbol de una vez. La selección explícita es importante porque las invocaciones sin páginas usan la muestra inventariada.

```bash
pnpm probe segment --source ford-workshop-es --pages 1-1493 --resume

pnpm probe extract --source ford-workshop-es --pages 1-50 --resume
pnpm probe ocr --source ford-workshop-es --pages 1-50 --concurrency 2 --resume
pnpm probe figures --source ford-workshop-es --pages 1-50 --resume

# Repetir las etapas de página para 51–100 y las ventanas sucesivas hasta 1493.
# Ejecutar la conversión cuando la fuente tenga cobertura completa y el árbol esté corregido.
pnpm probe convert --source ford-workshop-es --pages 1-1493 --resume
```

## 3. Revisión y aceptación de los lotes

- **Páginas y corpus privado.** Cada folio del inventario debe tener estado y referencia inequívoca al original. Guardar el máster, texto y coordenadas TSV cuando proceda. Verificar cobertura, polaridad, rotación y estado de OCR. Conservar explícitamente reversos, páginas cortadas y fallos recuperables. Comprobar que la suma de páginas físicas distintas sea 1 935.
- **Orden de lectura.** Comparar secciones multicolumna con el máster en cada tipo de diseño. Validar encabezados, orden de pasos, advertencias y llamadas. En cada tabla con bloques paralelos, recortar por bloque y verificar la asociación de descripción, valor, unidad y nota.
- **Figuras y valores críticos.** Registrar los límites, márgenes útiles, título o pie y páginas contiguas. Revisar manualmente los datos técnicos destinados a publicación, incluidos ceros iniciales en DTC, separadores decimales, unidades de par y orientación de conectores. Documentar discrepancias por fuente y conservar `pending_review` o `unknown` donde falte evidencia. Registrar por separado cualquier sugerencia de VLM y la confirmación visual.
- **Caso OBD-I del propietario.** Localizar los esquemas, leyendas y procedimientos V6 por año y mercado. Cotejar ECU, distribuidor, sensores y mazo de 1993 y 1994. Mantener 1995 en adelante como variante documental separada. La confirmación de un vehículo concreto requiere identificación y mediciones del mazo, además de los diagramas. [Proyecto OBD-I](../projects/obd1-diagnostics/index.md)
- **Validación y publicación.** Ejecutar `pnpm probe validate`, después `pnpm probe index` y las exportaciones `pnpm probe export --profile private` y `pnpm probe export --profile public`. Validar conteos y rutas de ambos perfiles. En la salida pública, comprobar ausencia de `md/manuals/`, rutas HTML privadas de `manuals/` y `media/corpus/`. Revisar que las referencias públicas sean bibliográficas y que los índices públicos contengan únicamente contenido permitido. Los PDF, recortes y transcripciones permanecen en el circuito privado.

## 4. Presupuesto y seguimiento

La proyección por fuente da **1 h 20 min de etapas** y **8,74 GB de corpus**, frente a 1 h 08 min y 7,45 GB con el escalado uniforme. Con 0,61 GB de originales y unos 1,64 GB de exportación privada proyectada, el total de esos tres componentes ronda **11 GB**. Reservar **15 GB** como presupuesto inicial para incluir temporales y variación. Medir espacio libre y crecimiento después de cada lote y ajustar el presupuesto. El tiempo de máquina y el de revisión humana se registran por separado. [Métricas](pilot-metrics.json) · [Cálculo y supuestos](pilot-quality-and-cost-report.md)

Para calibrar el esfuerzo editorial, registrar minutos de revisión por categoría en los primeros lotes completos. Priorizar conductor a conductor los esquemas que se vayan a usar, y celda a celda las tablas con datos críticos. Evaluar un VLM solo sobre casos donde queden dudas tras OCR localizado y revisión de imágenes, dentro del entorno permitido para el material privado. Medir su latencia, volumen y aciertos frente al máster antes de proyectar un coste. El benchmark aporta costes de ejecución local y recuperación de tokens. [Evaluación de herramientas](tool-evaluation.json)
