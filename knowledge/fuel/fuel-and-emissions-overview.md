---
schemaVersion: "1.0.0"
id: "kb:fuel:fuel-and-emissions-overview"
kind: "knowledge_topic"
title: "Alimentación de combustible y emisiones"
domain: "fuel"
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
      start: 158
      end: 158
    printedPages:
      start: "6-4"
      end: "6-4"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0158"
pendingQuestions:
  - "Cotejar presión, caudal, recorrido de vacío e identificación de componentes por variante."
---

## Probe 24V de lanzamiento · Europa

Ford Capacitación identifica la inyección electrónica de combustible (EFI), el control de vapores de combustible (EVAP) y la recirculación de gases de escape (EGR) en el V6 (PDF 22, impresa 20). El manual Ford 12/93 separa la alimentación y el control del FS en 03-04A y los del V6 en 03-04B. En el procedimiento del FS advierte de presión residual incluso con el motor parado y remite a 03-04A (PDF 390, impresa 03-01A-37). En la caja interior europea, el fusible 10 protege, entre otras cargas, el control de combustible y emisiones (PDF 1465, impresa 18-01-6).

## Haynes · US/Canada

El capítulo 4 es la referencia para combustible y escape. El capítulo 6 trata emisiones y gestión del motor. Su tabla OBD-I de dos dígitos incluye el solenoide de control del regulador, la purga EVAP y circuitos EGR. La entrada de ventilación del solenoide EGR está identificada para California (PDF 158, impresa 6-4). La tabla de diagnóstico identifica circuitos que requieren comprobación.

`pending_review` · presión con sus condiciones de prueba, caudal, identificación de inyectores, recorrido de vacío y diferencias por año, motor y mercado. Revisar 03-04A/03-04B y los grupos 09/10 de Ford, junto con los capítulos 4 y 6 de Haynes.
