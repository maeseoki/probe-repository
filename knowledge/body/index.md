---
schemaVersion: "1.0.0"
id: "kb:body:index"
kind: "knowledge_topic"
title: "Carrocería, habitáculo e identificación"
domain: "body"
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
reviewStatus: "pending_review"
publicationStatus: "public"
provenance:
  - sourceId: "ford-training-es"
    edition: "00/219 · CG 7488 E 09/92"
    physicalPages:
      start: 4
      end: 4
    printedPages:
      start: "2"
      end: "2"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0004"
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
pendingQuestions:
  - "Verificar compatibilidad por carrocería y variante de mercado."
---

Ford Capacitación aporta dimensiones e información general del Probe 24V europeo. En la tabla de la edición española, el ancho total sin espejos es **1773 mm** (PDF 4, impresa 2, fila B). La extracción OCR da 1373 mm en esa fila, mientras la imagen muestra 1773 mm. Su tabla de mantenimiento también aporta la entrada de la cerradura del capó (PDF 89, impresa 86).

En el manual Ford, el grupo 01 reúne paneles, puertas, portón, tapizados, cristales, mecanismos y otros elementos de carrocería (PDF 2). El capítulo 11 de Haynes ofrece la referencia norteamericana para comparar subconjuntos de Probe, MX-6 y 626 (PDF 3, impresa 0-3). `pending_review` · comprobar cotas y referencias de cada carrocería, incluidos anclajes, acristalamiento y guarnecidos. La cobertura conjunta de Haynes identifica dónde buscar la comparación.
