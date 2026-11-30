---
schemaVersion: "1.0.0"
id: "kb:brakes:brake-fluids-and-service-notes"
kind: "knowledge_topic"
title: "Frenos · líquido, lubricantes y alcance de servicio"
domain: "brakes"
language: "es"
applicability:
  make: "Ford"
  model: "Probe"
  generation: "2G (1993-1997)"
  years: "unknown"
  engines:
    - "unknown"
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
      start: 89
      end: 89
    printedPages:
      start: "86"
      end: "86"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0089"
  - sourceId: "ford-training-es"
    edition: "00/219 · CG 7488 E 09/92"
    physicalPages:
      start: 5
      end: 5
    printedPages:
      start: "3"
      end: "3"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0005"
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
  - sourceId: "ford-workshop-es"
    edition: "12/93 · CG 1577/ES"
    physicalPages:
      start: 2
      end: 2
    printedPages: "unknown"
    pageIds:
      - "page:ford-workshop-es:p0002"
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 212
      end: 212
    printedPages:
      start: "9-11"
      end: "9-11"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0212"
discrepancies:
  - "Par de rueda: 88–118 Nm en Ford Capacitación frente a 89–117 Nm en Ford Taller."
pendingQuestions:
  - "Verificar la equivalencia DOT y el equipamiento de freno por vehículo."
---

## Probe 24V europeo de 1993

La tabla Ford de mantenimiento (PDF 89, impresa 86) asigna cada especificación a un punto de uso:

| Uso | Especificación Ford |
| --- | --- |
| Líquido de frenos del sistema hidráulico | `ESA-M6C25-A` |
| Grasa para la clavija y el aislador de la pinza | `ESA-M1C172-A` |
| Grasa para el cable del freno de mano | `ESR-M1C159-A` |

El mismo código `ESR-M1C159-A` aparece también para lubricar la cerradura del capó. `pending_review` · equivalencia comercial o DOT del líquido y referencias actuales para cada aplicación.

## Figuras Haynes · US/Canada

El capítulo 9 contiene una secuencia de **tambor trasero** con zapatas, muelles y ajustador (PDF 212, impresa 9-11, ilustraciones 6.4b–h). Indica evitar el aire comprimido sobre el polvo de frenos. El índice del manual europeo organiza por separado disco delantero, disco trasero, freno de mano, hidráulica, servofreno y ABS (PDF 2, grupo 06). Antes de escoger un procedimiento hay que identificar el equipo instalado.

## Discrepancia de par de rueda

Ford Capacitación publica **88–118 Nm** (PDF 5, impresa 3) y Ford Taller publica **89–117 Nm** en la tabla del V6 (PDF 544, impresa 03-01B-101). Ambos rangos son legibles en sus imágenes. Se conservan con su atribución y su edición.
