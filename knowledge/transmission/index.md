---
schemaVersion: "1.0.0"
id: "kb:transmission:index"
kind: "knowledge_topic"
title: "Transmisión, cambio y embrague"
domain: "transmission"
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
  - "Cotejar código de caja, fluido y piezas por vehículo y mercado."
---

El dominio abarca caja, diferencial, mandos, embrague y semiejes. Para el Probe 24V europeo de 1993, Ford Capacitación aporta la entrada de mantenimiento y lubricación de la transmisión (PDF 89, impresa 86). El manual de taller europeo organiza los semiejes en el grupo 05, el cambio manual y diferencial en 07 y el embrague en 08 (PDF 2).

Haynes reúne Probe, MX-6 y 626 norteamericanos y separa caja manual (7A), automática (7B) y embrague/semiejes (8) en el índice (PDF 3, impresa 0-3). Esa cobertura permite comparar variantes documentadas en la misma sección. `pending_review` · confirmar códigos de caja, relaciones, lubricantes y referencias de embrague, soportes y semiejes por modelo, motor, año y transmisión antes de establecer compatibilidad.
