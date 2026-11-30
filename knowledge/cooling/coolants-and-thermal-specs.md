---
schemaVersion: "1.0.0"
id: "kb:cooling:coolants-and-thermal-specs"
kind: "knowledge_topic"
title: "Refrigerante y especificaciones térmicas"
domain: "cooling"
language: "es"
applicability:
  make: "Ford"
  model: "Probe"
  generation: "2G (1993-1997)"
  years: "unknown"
  engines:
    - "FS-DE 2.0L I4"
    - "KL-DE 2.5L V6"
  transmissions:
    - "unknown"
  markets:
    - "Europe"
    - "Spain/ES"
    - "US/Canada"
  notes: "Consultar el alcance de cada fuente y variante en el texto."
extractionMethod: "manual_curation"
reviewStatus: "pending_review"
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
  - sourceId: "ford-workshop-es"
    edition: "12/93 · CG 1577/ES"
    physicalPages:
      start: 2
      end: 2
    printedPages: "unknown"
    pageIds:
      - "page:ford-workshop-es:p0002"
  - sourceId: "ford-workshop-es"
    edition: "12/93 · CG 1577/ES"
    physicalPages:
      start: 390
      end: 390
    printedPages:
      start: "03-01A-37"
      end: "03-01A-37"
      confidence: "verified"
    pageIds:
      - "page:ford-workshop-es:p0390"
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 3
      end: 3
    printedPages:
      start: "0-3"
      end: "0-3"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0003"
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 132
      end: 132
    printedPages:
      start: "3-18"
      end: "3-18"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0132"
pendingQuestions:
  - "Verificar capacidades, temperaturas y equivalencias por variante."
---

## Refrigeración del motor

Ford Capacitación indica **ESA-M97B44-A** en la fila del circuito de refrigeración del Probe 24V europeo de 1993 (PDF 89, impresa 86). Para los intervalos, el propio material remite al plan de mantenimiento.

En el manual Ford 12/93, el índice separa 03-03A (2.0 L FS) y 03-03B (2.5 L KL-DE). El desmontaje del FS remite a 03-03A para vaciado y retirada del radiador (PDF 390, impresa 03-01A-37). La página piloto de Haynes del capítulo 3 (PDF 132, impresa 3-18) trata el tubo de orificio del aire acondicionado. Los valores térmicos se buscarán al comienzo de ese capítulo y en las secciones Ford correspondientes.

`pending_review` · capacidades, mezcla, intervalos, temperatura de apertura del termostato, control de ventiladores, presión del tapón y equivalencias de refrigerantes por motor y mercado.
