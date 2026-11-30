---
schemaVersion: "1.0.0"
id: "kb:suspension:index"
kind: "knowledge_topic"
title: "Suspensión, cubos, ruedas y neumáticos"
domain: "suspension"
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
      start: 5
      end: 5
    printedPages:
      start: "3"
      end: "3"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0005"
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
  - "Verificar cotas y componentes por eje, vehículo y mercado."
---

El dominio abarca suspensión delantera y trasera, cubos, alineación y ruedas. Ford Capacitación aporta los apartados de ruedas y chasis del Probe 24V europeo de lanzamiento, con la página de neumáticos como referencia piloto (PDF 5, impresa 3). El manual de taller reúne mantenimiento, ejes y cubos y ruedas/neumáticos en el grupo 04 (PDF 2).

Haynes dedica el capítulo 10 a suspensión y dirección en su cobertura de Probe, MX-6 y 626 (PDF 3, impresa 0-3). `pending_review` · contrastar geometrías, masas, equipamiento y referencias antes de atribuir compatibilidad de muelles, amortiguadores, cubos o ruedas entre los tres modelos. La [nota de frenos y ruedas](/knowledge/brakes/brake-fluids-and-service-notes/) recoge los dos rangos Ford para el par de rueda.
