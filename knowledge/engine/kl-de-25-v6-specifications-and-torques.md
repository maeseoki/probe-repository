---
schemaVersion: "1.0.0"
id: "kb:engine:kl-de-25-v6-specifications-and-torques"
kind: "knowledge_topic"
title: "Motor KL-DE 2.5 V6 · distribución y pares de apriete"
domain: "engine"
language: "es"
applicability:
  make: "Ford"
  model: "Probe"
  generation: "2G (1993-1997)"
  years: "unknown"
  engines:
    - "KL-DE 2.5L V6"
  transmissions:
    - "unknown"
  markets:
    - "Europe"
    - "Spain/ES"
    - "US/Canada"
  notes: "Consultar el alcance de cada fuente y variante en el texto."
extractionMethod: "manual_curation"
reviewStatus: "disputed"
publicationStatus: "public"
provenance:
  - sourceId: "ford-training-es"
    edition: "00/219 · CG 7488 E 09/92"
    physicalPages:
      start: 22
      end: 22
    printedPages:
      start: "20"
      end: "20"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0022"
  - sourceId: "ford-workshop-es"
    edition: "12/93 · CG 1577/ES"
    physicalPages:
      start: 485
      end: 485
    printedPages:
      start: "03-01B-40"
      end: "03-01B-40"
      confidence: "verified"
    pageIds:
      - "page:ford-workshop-es:p0485"
  - sourceId: "ford-workshop-es"
    edition: "12/93 · CG 1577/ES"
    physicalPages:
      start: 515
      end: 515
    printedPages:
      start: "03-01B-72"
      end: "03-01B-72"
      confidence: "verified"
    pageIds:
      - "page:ford-workshop-es:p0515"
  - sourceId: "ford-workshop-es"
    edition: "12/93 · CG 1577/ES"
    physicalPages:
      start: 544
      end: 544
    printedPages:
      start: "03-01B-101"
      end: "03-01B-101"
      confidence: "verified"
    pageIds:
      - "page:ford-workshop-es:p0544"
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 74
      end: 75
    printedPages:
      start: "2B-1"
      end: "2B-2"
      confidence: "verified"
discrepancies:
  - "Ford separa volante (61–67 Nm) y plato conductor (18–26 Nm); Haynes los reúne en una fila de 45–49 ft·lbf."
pendingQuestions:
  - "Identificar el alcance de la fila de plato conductor por año, mercado y transmisión."
---

## Configuraciones documentadas

Ford Capacitación describe el Probe 24V europeo de lanzamiento (1993). Su V6 de 2,5 L lleva 24 válvulas, doble árbol por culata y bloque de aluminio. La correa acciona un árbol en cada bancada y un engranaje transmite el giro al segundo. La tensión se mantiene con un tensor automático (PDF 22, impresa 20, Fig. 15).

El manual de taller Ford 12/93 identifica el V6 en la sección 03-01B. La página de calado muestra referencias en cigüeñal y árboles, dos poleas locas y el tensor automático. Para un trabajo de distribución, consulte la secuencia completa de la variante. El piloto conserva el tramo que comienza en el paso 86 (PDF 515, impresa 03-01B-72).

Haynes trata el V6 norteamericano en la parte 2B. Indica un diámetro de 3,33 pulgadas, una carrera de 2,92 pulgadas y 152,2 pulgadas cúbicas (2,5 L). El diagrama distingue el distribuidor de 1993–1997 del sistema de 1998 en adelante que cubre el manual multimodelo (PDF 74, impresa 2B-1).

## Comparación de fijaciones

| Fijación | Ford Europa, sección 03-01B (PDF 544) | Haynes US/Canada, parte 2B (PDF 75) |
| --- | --- | --- |
| Tornillos del volante | 61–67 Nm | 45–49 ft·lbf, fila conjunta de volante/plato conductor |
| Tornillos del plato conductor | 18–26 Nm, fila independiente | 45–49 ft·lbf, fila conjunta de volante/plato conductor |
| Tornillos de las tapas de la correa de distribución | 8–10 Nm | 71–88 in·lbf |
| Tornillos de fijación de las poleas de los árboles | 123–140 Nm | 90–103 ft·lbf |
| Tornillos del colector de escape | 19–25 Nm, fila de tuercas y tornillos | 14–18 ft·lbf, lectura visual |

Los intervalos del **volante** son compatibles al redondear la conversión de unidades. «Plato conductor» y `driveplate` quedan como posible discrepancia de alcance. Ford repite el par del plato conductor al lado de la ilustración del plato de presión del embrague (PDF 485, impresa 03-01B-40). Esa página muestra además un montaje en dos etapas para el volante y distingue el tratamiento de tornillos nuevos y reutilizados. Haynes marca su fila conjunta con una nota sobre fijador de roscas. La correspondencia entre las dos denominaciones requiere identificar la pieza en cada procedimiento.

`pending_review` · cotejar el procedimiento específico del plato conductor por caja y mercado. Verificar la identificación de cada fijación antes de trasladar un par de una tabla a otra.
