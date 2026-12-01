# Informe de Revisión Multimodal Multi-Agente — Wave 2

- Generado: `2026-11-30`
- Ramas y contrato: [`DeclarativeOverrideSchema`](./../schemas/v1/declarative-override.schema.json) (`overrides/**/*.override.json`)
- Política de revisión humana: **0** archivos promovidos a `human_verified` (`humanVerifiedCount: 0`); toda verificación realizada por agentes permanece explícitamente etiquetada como `agent_reviewed`, `multi_agent_cross_checked` o `unresolved_illegible`.

---

## 1. Resumen cuantitativo consolidado

| Métrica | Valor |
| :--- | ---: |
| Total de archivos `.override.json` válidos | **93** |
| Páginas físicas únicas cubiertas por overrides | **72** |
| Overrides de página (`targetKind: "page"`) | **57** |
| Overrides de tabla (`targetKind: "table"`) | **36** |
| Overrides suprimidos (`suppress: true`, falsos positivos de índice/dibujo) | **3** |
| Archivos con revisión cruzada independiente (`crossCheck` presente) | **44** |
| Estado final `multi_agent_cross_checked` | **41** |
| Estado final `agent_reviewed` | **48** |
| Estado final `unresolved_illegible` | **4** |
| Estado final `disputed` / `human_verified` | **0** / **0** |
| Overrides con `pendingUncertainties` documentadas | **25** |

### Distribución por fuente (`sourceId`)

| Fuente | Overrides totales |
| :--- | ---: |
| `ford-training-es` | 22 |
| `ford-workshop-es` | 31 |
| `haynes` | 40 |

---

## 2. Participación multi-agente y cross-checks cross-provider

| Rol / Proveedor | Agente (`id` / `model`) | Primarios (`reviewer`) | Cross-checks (`crossCheck.checkedBy`) |
| :--- | :--- | ---: | ---: |
| OpenAI / Codex | `terra` (`gpt-6.1-terra`) | 31 | 0 |
| OpenAI / Codex | `sol` (`gpt-6.2-sol`) | 21 | 17 |
| Google / Gemini | `hydrogen` (`gemini-4-hydrogen`) | 22 | 0 |
| Google / Gemini | `neon` (`gemini-4-neon`) | 19 | 13 |
| Google / Gemini | `carbon` (`gemini-4-carbon` + 1 baseline) | 0 | 14 |
| **Total** | **5 agentes en 2 proveedores** | **93** | **44** |

### Concordancia en revisiones cruzadas (`crossCheck.agreement`)

| Resultado | Conteo | Porcentaje sobre 44 cross-checks |
| :--- | ---: | ---: |
| `agreed` (incluye 3 confirmaciones de `unresolved_illegible`) | **37** | **84.1%** |
| `amended` (precisión técnica, variantes UK o formato Markdown corregidos) | **7** | **15.9%** |
| `disputed` | **0** | **0.0%** |

Enmiendas aplicadas durante cross-checks (`amended`):
1. `ovr:ford-workshop-es:p0259` (`sol`): precisión de la posición del conector intermedio respecto al empalme con `925A` (antes en `GB`, después en `CE`) y barra cortocircuitadora `4–5` en `ER9977-B` (`01-20B-20`).
2. `ovr:ford-workshop-es:p0512` (`sol`): confirmación de `13–14 mm` / cota `A 13,0–14,0 mm` (`PA18473-B`), recorte `A16917-A` y atribución `KL-DE` al registro de fuente.
3. `ovr:ford-workshop-es:p0553` (`sol`): precisión del tramo inferior a masa `52F*` y atribución `FS-DE` en `EQ4008-C` (`03-03A-6`).
4. `ovr:ford-workshop-es:p0574` (`sol`): detalle de puntos de unión `UK` en retornos de ventiladores y circuito `16` en `PA18480-D` (`03-03B-7`, preservando rótulo literal `RIGN` en circuito `724`).
5. `ovr:haynes:p0077` (`sol`): línea en blanco antes del paso 5 en `2B-4` para renderizar lista numerada correctamente.
6. `ovr:haynes:p0078` (`sol`): línea en blanco antes del paso 5 en `2B-5` y confirmación literal de `TDC` / ilustración `6.16c`.
7. `ovr:haynes:tbl-p0091-02` (`carbon`): corrección del rótulo truncado OCR `"Service lim"` -> `"Service limit"` en holgura de aceite de bancada (`0.0026 inch`) para motor 4 cilindros `2C-2`.

---

## 3. Casos `unresolved_illegible` e inconsistencias preservadas

### Páginas mantenidas honestamente como `unresolved_illegible` (4)

- `ovr:ford-training-es:p0060` (**`crossCheck: neon`, `agreed`**): las etiquetas de pin de la parte derecha de la página impresa `57` (PDF `60`, actuador de ralentí IAC e inyectores/FPR) presentan microtexto (~4×7 px) con borrado de tinta que impide leer con certeza los números de terminal sin inventar datos.
- `ovr:haynes:p0282` (**`crossCheck: carbon`, `agreed`**): folio `12-26` (`1993–1995` I4 A/T); ampliación `8x` confirma que el carácter inicial de masa `?/C-01` queda fundido (~6×8 px) con la esquina del recuadro discontinuo, además de inconsistencia impresa `RED/BLK` vs `BLK` en línea `2`.
- `ovr:haynes:p0189` (**`crossCheck: carbon`, `agreed`**): deterioro físico/baja resolución en ilustración/nota del folio correspondiente mantenida en `pendingUncertainties`.
- `ovr:ford-workshop-es:p0247`: esquema `ER9974-B` (`01-20B-10`) parcialmente ilegible en zonas degradadas del escaneo.

### Discrepancias documentales y erratas impresas preservadas sin falsificación

- **Orden de encendido V6 2.5L KL-DE**: `ford-training-es:p0037` (`multi_agent_cross_checked`) establece **`1-4-2-5-3-6`**, mientras `haynes:p0074` (`multi_agent_cross_checked`) imprime literalmente **`1-2-3-4-5-6`** en su apartado `V6 engine`. Ambas posiciones se preservan explícitamente para consulta contrastada.
- **Par de apriete tuercas de rueda**: `ford-training-es:p0005` (`multi_agent_cross_checked`) recoge `88–118 Nm` frente a `ford-workshop-es` (`03-01B-101`, PDF `544`) `89–117 Nm`.
- **Fusible `F/P INJ` en `14A067` (`ford-workshop-es`)**: `30 A` en esquema `ER9979-B` (`01-20B-30`, `p0269`) frente a `36 A` en `ER9981-B` (`01-20B-37`, `p0276`).
- **Procedimiento airbag/diagnóstico paso `A4` (`ford-workshop-es:p0261`, `01-20B-22`)**: instrucción impresa contradictoria entre cabecera (`medir resistencia`) y criterio de aceptación (`>10 V`).
- **Erratas de rango descendente en Haynes**: `0.0098 to 0.0026 inch` (`haynes:p0092`, folio `2C-3`) y `3.3250 to 3.261 inches` (`haynes:tbl_haynes_p0093-01`, folio `2C-4`, V6), transcritos literalmente con nota de anomalía de imprenta.
- **Circuito ECT `724` en `PA18480-D` (`ford-workshop-es:p0574`)**: rotulado literalmente `RIGN` en el esquema del ventilador KL-DE (`03-03B-7`).
- **Falsos positivos de tabla suprimidos (`suppress: true`, 3)**: `ovr:ford-workshop-es:tbl-p0156-02`, `ovr:ford-workshop-es:tbl-p0344-02` (gráfico de curvas/especie no tabular), y `ovr:haynes:tbl-p0090-01` (bloque `Contents` en `2C-1`).

---

## 4. Impacto verificable en el corpus tras recálculo incremental

Tras ejecutar **sin `--force`** `figures --full`, `convert --full`, `manifest`, `review-queue` y `validate`:

- **`figures` incremental**: procesó exactamente las páginas con overrides nuevos/modificados (`11` en `ford-training-es`, `15` en `ford-workshop-es`, `18` en `haynes`, `0` fallos).
- **`convert` incremental**: regeneró exactamente las secciones afectadas (`7` en `ford-training-es`, `13` en `ford-workshop-es`, `12` en `haynes`, `0` fallos).
- **Integridad global (`pnpm probe validate`)**: `ok: true` sobre `3` fuentes, `3` árboles, `1935` páginas, `2905` figuras, `298` tablas (reducción de `301` -> `298` por los 3 falsos positivos suprimidos) y `141` unidades Markdown, con **`0` errores y `0` advertencias**.
- **Distribución de `verificationStatus` en páginas (`1935` totales)**: `multi_agent_cross_checked: 23`, `agent_reviewed: 30`, `unresolved_illegible: 4`, `unverified: 1878`, `human_verified: 0`.
- **Evolución de `reports/review-queue.jsonl`**:
  - Tras Wave 1: **1,885** ítems
  - Tras Piloto (24 ítems): **1,868** ítems
  - Tras Wave 2 escalado (44 ítems): **1,834** ítems (**−51 ítems** en cola abierta tras resolver folios desconocidos y verificar páginas/tablas prioritarias).
