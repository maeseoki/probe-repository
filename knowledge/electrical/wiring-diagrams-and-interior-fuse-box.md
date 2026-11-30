---
schemaVersion: "1.0.0"
id: "kb:electrical:wiring-diagrams-and-interior-fuse-box"
kind: "knowledge_topic"
title: "Esquemas eléctricos y panel de fusibles interior"
domain: "electrical"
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
  - sourceId: "ford-training-es"
    edition: "00/219 · CG 7488 E 09/92"
    physicalPages:
      start: 55
      end: 55
    printedPages:
      start: "53"
      end: "53"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0055"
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
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 320
      end: 320
    printedPages:
      start: "12-64"
      end: "12-64"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0320"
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
  - "Verificar leyendas, vista de terminales y continuidad sobre el mazo de la variante estudiada."
---

## Panel interior · Ford Europa 12/93

La vista PA19487-C identifica las posiciones y la tabla asigna su capacidad. El diagrama PA19782-A muestra el panel y su tapa. Para un recambio, respete la capacidad indicada para la posición (PDF 1465, impresa 18-01-6).

| Posición | Circuito o uso resumido | Capacidad y color |
| --- | --- | --- |
| 1 | Luces de freno y bocina | 20 A · amarillo |
| 2 | Alumbrado de acceso e interior, radio y otras luces de cortesía | 15 A · azul |
| 3 | Cierre eléctrico de puertas | 30 A · verde |
| 4 | Radio y retrovisores eléctricos | 15 A · azul |
| 5 | Techo corredizo | 15 A · azul |
| 6 | Intermitentes | 15 A · azul |
| 7 | Radio y toma del encendedor | 15 A · azul |
| 8 | Marcha atrás, cuadro e iluminación de interruptores | 15 A · azul |
| 9 | Emergencia e intermitentes | 15 A · azul |
| 10 | Control del motor y emisiones, ventilador, ABS y otras cargas | 15 A · azul |
| 11 | Elevalunas eléctricos | 30 A · verde |
| 12 | Aire acondicionado | 15 A · azul |
| 13 | Limpia/lavaparabrisas delantero | 20 A · amarillo |
| 14 | Limpia/lavaluneta | 15 A · azul |
| 15 | Reserva | 15 A · azul |

## Conectores PCM · Ford Capacitación, V6 europeo de 1993

En la Fig. 60 se distinguen los grupos de conectores del PCM a la izquierda y las derivaciones a los componentes. Son legibles, por ejemplo, las asociaciones impresas `SML W/R`, `STO LG/R` y `STI R/W` (PDF 60, impresa 57). En la vista de la Fig. 58, el TPS lleva VREF (5 V) en 1, salida TPS en 2, interruptor de ralentí en 3 y masa en 4 (PDF 55, impresa 53). Las abreviaturas de color describen el esquema, y la orientación de cada conector debe cotejarse con la vista y el mazo correspondientes.

## Esquemas Haynes · US/Canada

El control de crucero de 1993–1994 muestra ramales separados para 2.0 L y 2.5 L y una derivación según caja manual o automática (PDF 320, impresa 12-64). Las marcas manuscritas pasan sobre el fusible STOP y los interruptores de freno. Se leen rótulos impresos como `YEL/RED`, `WHT/GRN` y `BLU/RED` en sus segmentos visibles. El esquema de climatización de cuatro cilindros de 1994–1997 constituye otra variante (PDF 330, impresa 12-74).

`pending_review` · cotejo completo de cavidades, conexiones y colores en esquemas densos, incluida la leyenda de la Fig. 60.
