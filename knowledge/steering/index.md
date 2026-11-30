---
schemaVersion: "1.0.0"
id: "kb:steering:index"
kind: "knowledge_topic"
title: "Dirección y servodirección"
domain: "steering"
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
      start: 12
      end: 12
    printedPages:
      start: "10"
      end: "10"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0012"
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
      start: 1
      end: 1
    printedPages: "unknown"
    pageIds:
      - "page:ford-workshop-es:p0001"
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
  - "Confirmar posiciones del volante, referencias y especificaciones de dirección por variante."
---

Ford Capacitación documenta el conjunto asistido del Probe 24V europeo de 1993 (PDF 12, impresa 10, Fig. 4). Su tabla de mantenimiento distingue la grasa del mecanismo del fluido para el depósito (PDF 89, impresa 86). El manual de taller asigna la dirección al grupo 11. La ingesta recogerá sus procedimientos y distinguirá volante a izquierda y derecha según la sección.

El capítulo 10 de Haynes permite localizar el material norteamericano de dirección y suspensión para Probe, MX-6 y 626 (PDF 3, impresa 0-3). `pending_review` · identificar las referencias de cremallera, bomba y conducciones, y comprobar compatibilidad por posición del volante, año, motor y chasis.
