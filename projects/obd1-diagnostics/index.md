---
schemaVersion: "1.0.0"
id: "proj:obd1-diagnostics"
kind: "project_doc"
title: "Diagnóstico OBD-I del Probe KL-DE 1993 con motor donante 1994"
domain: "diagnostics"
language: "es"
applicability:
  make: "Ford"
  model: "Probe"
  generation: "2G (1993-1997)"
  years:
    from: 1993
    to: 1994
  engines:
    - "KL-DE 2.5L V6"
  transmissions:
    - "unknown"
  markets:
    - "unknown"
  notes: "Configuración descrita por el propietario. Mercado, transmisión y origen del mazo pendientes."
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
      start: 74
      end: 74
    printedPages:
      start: "2B-1"
      end: "2B-1"
      confidence: "verified"
    pageIds:
      - "page:haynes:p0074"
  - sourceId: "haynes"
    edition: "No. 61042"
    physicalPages:
      start: 157
      end: 158
    printedPages:
      start: "6-3"
      end: "6-4"
      confidence: "verified"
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
pendingQuestions:
  - "Identificar mazo, distribuidor, sensores, mercado y transmisión del vehículo y del donante."
  - "Cotejar esquema V6 1993 y 1994 por mercado, y diferenciar las revisiones desde 1995."
---

## Configuración del propietario

El vehículo descrito es un Ford Probe 1993 **KL-DE 2.5 V6** con ECU 1993 y motor reconstruido procedente de una unidad 1994. El origen del mazo, el mercado y la transmisión se mantienen como `unknown`. También queda por identificar qué sensores, distribuidor y subconjuntos eléctricos proceden de cada unidad. El año del bloque reconstruido y el de los componentes eléctricos se registran por separado.

## Interfaces comprobadas en las fuentes

| Referencia | Interfaz y prueba |
| --- | --- |
| Ford Capacitación · Probe 24V europeo de 1993 · PDF 65, impresa 62 | DLC junto a la batería y probador STAR con adaptador Probe. Selección PCM/ECU para motor. Registrar los códigos de la primera prueba, que puede incluir fallos temporales. |
| Haynes · DLC de estilo Mazda/Ford (MECS) · PDF 157, impresa 6-3 | Fig. 2.6b, bloque de 17 cavidades. `STI–GND` para autoprueba de dos dígitos. La Fig. 23.10 (PDF 50, impresa 1-23) identifica `TEN–GND` para comprobar el avance base del V6. |
| Haynes · EEC-IV · PDF 157, impresa 6-3 | Fig. 2.6a, cuatro cilindros con automática documentados. `STI` separado, `STO` y `GND` en el bloque principal. Puente `STI–GND` para tres dígitos. |

| Terminal | Lectura verificada |
| --- | --- |
| `VPWR` | Alimentación, rotulada en el DLC de la Fig. 62 Ford. |
| `PCM STI` / `PCM STO` | Entrada y salida de autoprueba del motor, rotuladas por Ford. |
| `ABS STI` / `ABS STO` | Entrada y salida de autoprueba ABS, rotuladas por Ford. |
| `SML` | Rótulo independiente en el DLC de la Fig. 62 y en la Fig. 60 de Ford. |
| `GND` | Masa identificada en el DLC de Ford y en las ilustraciones Haynes. |
| `TEN` | Terminal de prueba de avance identificado por Haynes en la Fig. 23.10. |

Las posiciones anteriores se verificaron en las ilustraciones de cada fuente. El mapa de cavidades del vehículo y la correspondencia entre `TEN` y `PCM STI` siguen `pending_review`. El formato de códigos depende de la ECU y de la interfaz identificada. La [tabla OBD-I](/knowledge/diagnostics/obd1-codes-and-dlc-interfaces/) mantiene las listas Haynes de dos y tres dígitos separadas.

## Riesgos del conjunto 1993/1994

Ford documenta una referencia eléctrica **1993 europea**. El distribuidor incluye el módulo ICM y bobina, y Ford describe las señales de identificación del cilindro y de posición del cigüeñal empleadas por el PCM (PDF 39, impresa 37, Figs. 39–40, y PDF 60, impresa 57, Fig. 60). La Fig. 58 muestra el TPS europeo con VREF, salida TPS, interruptor de ralentí y masa (PDF 55, impresa 53). Perder una señal de sincronización puede impedir el arranque. Una asignación cruzada entre alimentación, masa y señal puede dañar el PCM, el ICM o un sensor. Son riesgos de un cruce de conexiones, pendientes de comprobar en este coche.

El dibujo Haynes del distribuidor V6 agrupa **1993–1997** para la identificación de salidas de alta tensión (PDF 74, impresa 2B-1). El esquema Haynes de crucero agrupa **1993–1994**, pero separa ramas por motor y caja (PDF 320, impresa 12-64). Estas páginas cubren subsistemas concretos. El piloto deja `pending_review` las diferencias de patillaje de baja tensión del distribuidor, los sensores, la calibración y las referencias de mazo entre los V6 de **1993**, **1994** y **1995 en adelante**. La ingesta completa debe localizar los diagramas de gestión del V6 de cada año y mercado para comparar los conjuntos.

## Comprobación del mazo antes de energizar

1. Anotar VIN y mercado de ambos vehículos si se conocen, código de caja, etiquetas de ECU y distribuidor y referencias del mazo y los sensores. Fotografiar pestillos, caras de terminales y lado de cables. Asignar una etiqueta a cada extremo y registrar el origen como `unknown` hasta confirmarlo.
2. Con batería desconectada y módulos y componentes aislados para la prueba, comparar las cavidades de ambos extremos con los esquemas de sus variantes. Usar el multímetro en continuidad para identificar rutas y detectar cruces o cortos entre líneas que el esquema muestra separadas. Registrar cavidad y vista, señal, código de color, extremo remoto y resultado.
3. Priorizar alimentación permanente y bajo contacto del PCM, sus masas y las del motor. Seguir `VPWR`, `GND`, `PCM STI` y `PCM STO` entre DLC y destinos documentados. Identificar `SML`, el par ABS y cualquier cavidad `TEN` según la fuente del mazo.
4. Verificar las rutas de sincronización hacia PCM y distribuidor (`CKP1`, `CKP2`, `CKPRTN`, `CID`, `ICM` en la referencia Ford) y las del TPS (`VREF`, salida, interruptor de ralentí y masa). Verificar la rama de bobina y las alimentaciones de actuadores con el esquema correcto. La continuidad identifica el conductor. La forma de señal y los valores de prueba requieren el procedimiento de la variante.
5. Mantener el sistema sin energizar mientras haya un cruce de alimentación, masa o señal, o una cavidad crítica sin identificar. Con el mapa confirmado y la revisión técnica concluida, usar el procedimiento y el adaptador que correspondan a la ECU y al DLC identificados. Registrar la primera lectura de códigos antes de repetirla.
