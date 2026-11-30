---
schemaVersion: "1.0.0"
id: "kb:ignition:distributor-and-ignition-timing"
kind: "knowledge_topic"
title: "Distribuidor y avance base del encendido"
domain: "ignition"
language: "es"
applicability:
  make: "Ford"
  model: "Probe"
  generation: "2G (1993-1997)"
  years:
    from: 1993
    to: 1997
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
reviewStatus: "pending_review"
publicationStatus: "public"
provenance:
  - sourceId: "ford-training-es"
    edition: "00/219 · CG 7488 E 09/92"
    physicalPages:
      start: 39
      end: 39
    printedPages:
      start: "37"
      end: "37"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0039"
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 50
      end: 50
    printedPages:
      start: "1-23"
      end: "1-23"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0050"
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 74
      end: 74
    printedPages:
      start: "2B-1"
      end: "2B-1"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0074"
pendingQuestions:
  - "Confirmar avance, ralentí, procedimiento completo y diferencias de distribuidor por año y mercado."
---

## Distribuidor europeo · Probe 24V de 1993

Ford Capacitación muestra la ubicación y el despiece del distribuidor (PDF 39, impresa 37, Figs. 39–40). La Fig. 40 relaciona las salidas de la tapa con los cilindros:

| Marca de la tapa | A | B | C | D | E | F |
| --- | --- | --- | --- | --- | --- | --- |
| Cilindro | 4 | 5 | 3 | 2 | 1 | 6 |

## Identificación y avance · Haynes US/Canada

El V6 tiene orden de encendido **1–2–3–4–5–6**, con bancada trasera 1–3–5 y delantera 2–4–6, contadas desde la distribución hacia la caja (PDF 74, impresa 2B-1). El dibujo de terminales de distribuidor está rotulado 1993–1997. La misma página muestra un conjunto de bobinas separado para los modelos de 1998 en adelante que cubre el manual multimodelo.

Para comprobar el avance base del V6, Haynes indica consultar la etiqueta de emisiones VECI, llevar el motor a temperatura de servicio, apagarlo y conectar el captador de la lámpara al cable de la bujía del cilindro 1. Con el vehículo inmovilizado y los cables de medida apartados de las piezas móviles, la ilustración 23.10 identifica el puente **GND–TEN** en el DLC. Con el motor en marcha se verifica el ralentí antes de leer la marca de la polea frente a la escala (PDF 50, impresa 1-23, sección 23). En esa página, Haynes dedica la variante con conector SPOUT a los Ford de cuatro cilindros y Mazda de cuatro cilindros con automática.

`pending_review` · recuperar la continuación del ajuste y la especificación VECI de cada vehículo. En un coche con motor y ECU de años distintos, identificar el mazo y el DLC antes de aplicar el procedimiento.
