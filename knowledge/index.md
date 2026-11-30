---
schemaVersion: "1.0.0"
id: "kb:general:index"
kind: "knowledge_topic"
title: "Base de conocimiento del Ford Probe"
language: "es"
applicability:
  make: "Ford"
  model: "Probe"
  generation: "2G (1993-1997)"
  years:
    from: 1993
    to: 1997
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
      start: 3
      end: 3
    printedPages:
      start: "1"
      end: "1"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0003"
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
      start: 2
      end: 2
    printedPages: "unknown"
    pageIds:
      - "page:haynes:p0002"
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
  - "Completar la asignación de especificaciones y compatibilidades por variante."
---

El piloto documental aporta las primeras referencias al Probe de segunda generación. Ford Capacitación describe el 24V europeo de lanzamiento. Ford Taller 12/93 distingue los motores europeos de 2.0 L y 2.5 L. Haynes amplía la consulta a los Probe y Mazda MX-6 norteamericanos de 1993–1997 y al Mazda 626 de 1993–2001. Compartir manual o cilindrada permite localizar una comparación. La compatibilidad de una pieza o procedimiento requiere identificar año, motor, caja, mercado y referencia.

| Dominio | Unidades del piloto |
| --- | --- |
| Carrocería | [Carrocería e identificación](/knowledge/body/) |
| Frenos | [Líquido, lubricantes y alcance de servicio](/knowledge/brakes/brake-fluids-and-service-notes/) |
| Refrigeración | [Refrigerante y especificaciones térmicas](/knowledge/cooling/coolants-and-thermal-specs/) |
| Diagnóstico | [DLC y códigos OBD-I](/knowledge/diagnostics/obd1-codes-and-dlc-interfaces/) |
| Electricidad | [Esquemas y fusibles interiores](/knowledge/electrical/wiring-diagrams-and-interior-fuse-box/) |
| Motor | [KL-DE 2.5 V6](/knowledge/engine/kl-de-25-v6-specifications-and-torques/) · [FS 2.0 I4](/knowledge/engine/fs-20-i4-overview/) |
| Combustible | [Alimentación y emisiones](/knowledge/fuel/fuel-and-emissions-overview/) |
| Climatización | [Climatización del habitáculo](/knowledge/hvac/) |
| Encendido | [Distribuidor y avance base](/knowledge/ignition/distributor-and-ignition-timing/) |
| Dirección | [Dirección y servodirección](/knowledge/steering/) |
| Suspensión | [Suspensión, cubos y ruedas](/knowledge/suspension/) |
| Transmisión | [Cambio y embrague](/knowledge/transmission/) |

[Diagnóstico del Probe 1993 con motor donante 1994](/projects/obd1-diagnostics/).
