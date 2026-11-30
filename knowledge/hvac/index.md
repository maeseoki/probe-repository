---
schemaVersion: "1.0.0"
id: "kb:hvac:index"
kind: "knowledge_topic"
title: "Climatización del habitáculo"
domain: "hvac"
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
      start: 60
      end: 60
    printedPages:
      start: "57"
      end: "57"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0060"
  - sourceId: "ford-workshop-es"
    edition: "12/93 · CG 1577/ES"
    physicalPages:
      start: 1
      end: 1
    printedPages: "unknown"
    pageIds:
      - "page:ford-workshop-es:p0001"
  - sourceId: "ford-workshop-es"
    edition: "12/93 · CG 1577/ES"
    physicalPages:
      start: 1465
      end: 1465
    printedPages:
      start: "18-01-6"
      end: "18-01-6"
      confidence: "verified"
    pageIds:
      - "page:ford-workshop-es:p1465"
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
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 330
      end: 330
    printedPages:
      start: "12-74"
      end: "12-74"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0330"
pendingQuestions:
  - "Verificar refrigerante, carga y referencias de HVAC por variante."
---

Ford Capacitación aporta el contexto de mando del aire acondicionado en la Fig. 60 del control motor del V6 europeo de 1993 (PDF 60, impresa 57). El manual de taller asigna calefacción, ventilación y aire acondicionado al grupo 12. El grupo 18 añade la protección del circuito en el panel europeo (PDF 1465, impresa 18-01-6).

El capítulo 3 de Haynes cubre refrigeración, calefacción y aire acondicionado. La página piloto 3-18 muestra texto sobre el tubo de orificio. El capítulo 12 aporta esquemas por variante, como el de aire acondicionado de cuatro cilindros de 1994–1997 (PDF 330, impresa 12-74). `pending_review` · comprobar refrigerante y carga, compresor, conectores y controles según modelo, motor, año y mercado. Las secciones de Haynes proporcionan el punto de partida para comparar equipos de Probe, MX-6 y 626.
