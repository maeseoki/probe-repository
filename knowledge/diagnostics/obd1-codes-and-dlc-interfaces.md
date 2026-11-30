---
schemaVersion: "1.0.0"
id: "kb:diagnostics:obd1-codes-and-dlc-interfaces"
kind: "knowledge_topic"
title: "OBD-I · conectores DLC y códigos de dos y tres dígitos"
domain: "diagnostics"
language: "es"
applicability:
  make: "Ford"
  model: "Probe"
  generation: "2G (1993-1997)"
  years:
    from: 1993
    to: 1995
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
      start: 65
      end: 65
    printedPages:
      start: "62"
      end: "62"
      confidence: "verified"
    pageIds:
      - "page:ford-training-es:p0065"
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
      start: 157
      end: 158
    printedPages:
      start: "6-3"
      end: "6-4"
      confidence: "verified"
pendingQuestions:
  - "Cotejar la orientación del DLC, la ocupación de cavidades y la nomenclatura STI/TEN por año, mercado y caja."
---

## Identificar el conector y la función de la prueba

| Configuración representada | Documentación de la prueba |
| --- | --- |
| DLC de estilo Mazda/Ford, familia MECS | Haynes dibuja un bloque de 17 cavidades junto a un bloque auxiliar. En la Fig. 2.6b marca `STI–GND` para recuperar códigos de dos dígitos. En la Fig. 23.10 marca `TEN–GND` para el ajuste de avance base del V6 y del cuatro cilindros Mazda con caja manual. |
| EEC-IV de la variante de cuatro cilindros con automática representada por Haynes | La Fig. 2.6a dibuja el bloque principal con `GND` y `STO`, y una toma `STI` separada. Documenta el puente `STI–GND` para códigos de tres dígitos. |
| Probe 24V europeo de 1993 con probador STAR | Ford Capacitación muestra el DLC cerca de la batería y el adaptador STAR en posición PCM o ECU para la prueba de motor. La Fig. 62 rotula `VPWR`, `PCM STI`, `PCM STO`, `ABS STI`, `ABS STO`, `SML` y `GND`. |

Las figuras Haynes 2.6a/b corresponden a PDF 157 (impresa 6-3) y la Fig. 23.10 a PDF 50 (impresa 1-23). Ford muestra el conector y el probador en PDF 65 (impresa 62, Figs. 61–62). `STI` es entrada de autoprueba, `STO` es salida y `GND` es masa. `VPWR` identifica alimentación. Conserve separados los circuitos de motor y ABS y el rótulo `SML`. La equivalencia física de las cavidades `STI` y `TEN` queda `pending_review` para cada mazo.

Ford indica registrar los primeros códigos del STAR porque una repetición puede dejar fuera fallos temporales. Haynes describe destellos largos y cortos para los códigos de dos dígitos y destellos cortos cuando el valor tiene una sola cifra. El año de corte de Haynes para esta descripción OBD-I es 1995 inclusive en su cobertura norteamericana. Confirme el sistema real por modelo, motor, caja y mercado.

## Códigos por circuito · Haynes, PDF 158 (impresa 6-4)

La tabla agrupa los códigos por el circuito que orienta la comprobación. Una celda vacía indica que la página revisada carece de una entrada paralela para ese circuito. Conserve el cero inicial al registrar los códigos de dos dígitos.

| Circuito o resultado | Dos dígitos | Tres dígitos |
| --- | --- | --- |
| Autoprueba superada | | 111 |
| Posición del cigüeñal (CKP) | 02 | |
| Posición del árbol de levas (CMP) | 03 | 214, 244 |
| Medición de aire (MAF, según Haynes) | 08 | 157, 158, 159 |
| Temperatura del refrigerante (ECT) | 09 | 116, 117, 118 |
| Temperatura del aire de admisión (IAT) | 11 | 112, 113 |
| Posición de la mariposa (TPS) | 12 | 121, 122, 123 |
| Sonda de oxígeno / sonda calefactada (HO2S) | 15 | 172, 173, 179, 181 |
| Sonda de oxígeno con comprobación de combustible y encendido | 17 | |
| Posición o funcionamiento EGR | 16 | 327, 332, 337 |
| Solenoides EGR de control y de ventilación (este último, California) | 28, 29 | |
| Solenoide del regulador de presión de combustible | 25 | |
| Purga de vapores | 26 | |
| Control del ralentí (IAC) | 34 | 411, 412 |
| Relé del ventilador de refrigeración | 67 | |
| Sistema de encendido | | 211, 212, 213 |
| Señal de velocidad del vehículo (VSS) | | 452 |
| PCM | | 511, 512, 513 |
| Interruptor de presión de servodirección (PSP) | | 519, 521 |
| Sensor de rango de la caja | | 522 |
| Interruptor de freno (BOO) | | 536 |

`pending_review` · confirmar la combinación exacta de configuración, conector y ECU antes de aplicar un puente. Véase el [proyecto de diagnóstico OBD-I](/projects/obd1-diagnostics/).
