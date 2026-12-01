# Re-auditoría independiente final de la Fase 3

**Veredicto global — APROBADO.** La Ronda 9 deja **14/14 requisitos cumplidos y 10/10 hallazgos cerrados**. La ejecutó Claude Opus 5.5 como auditor de relevo, después de que Codex agotara sus créditos durante esa misma ronda. Ninguno de los tres incumplimientos de la Ronda 8 se reproduce sin `--force`. OCR no escribe ni conserva verificaciones humanas revocadas. Conversión y figuras invalidan los checkpoints reales generados con el código del Commit 4 (`552159e`) y degradan los estados sin firma vigente. M-01 y los requisitos 3 y 4 quedan cerrados. El barrido del árbol de trabajo encontró **0 asignaciones persistidas de `human_verified`**.

## Ronda 9 — Sign-off independiente final (Claude Opus 5.5)

**Veredicto de la Ronda 9 — APROBADO.** Hay **14/14 requisitos cumplidos y 10/10 hallazgos cerrados**.

**Relevo de auditor.** `codex/gpt-6.2-sol` ejecutó las Rondas 1–8 y empezó la 9. Llegó a comprobar `pnpm -r typecheck`, los 35 tests, `pnpm probe validate --verify-originals` y la reutilización de los 1.883 checkpoints reales de figuras. Después falló por agotamiento de créditos del proveedor (`Your workspace is out of credits`). Claude Opus 5.5 repitió la ronda completa sin reutilizar resultados ni scripts del auditor anterior. No editó código ni creó commits.

**Entorno.** Auditoría del 1 de diciembre de 2026 sobre `main`, con `HEAD` en `552159e` y los cambios del árbol de trabajo. Se usaron Node `v24.16.0`, pnpm `11.5.1`, Vitest `3.2.7`, Tesseract `5.5.0`, qpdf `12.3.2` y pdfinfo `26.01.0`.

- El código se copió a `/tmp/probe-r9-audit/cur`, con las dependencias enlazadas y `pnpm_config_verify_deps_before_run=false`. El corpus, los originales y `workspace/` se enlazaron solo para lectura.
- El código del Commit 4 se extrajo con `git archive 552159e` a una copia aparte, sin crear un worktree Git. Su `@probe/core` se compiló desde las fuentes de ese commit.
- Las versiones de etapa coinciden en ambas copias: `ocr@2.1.0`, `figures@3.1.0` y `convert@3.1.0`. Por eso el código actual carga los checkpoints heredados como compatibles.
- Al terminar, los 15 checkpoints reales mantenían sus SHA-256. Ningún archivo del repositorio tenía fecha posterior al inicio de la ronda, salvo este informe. Los temporales se eliminaron.

| Comando o inspección | Resultado de la Ronda 9 |
| --- | --- |
| `pnpm -r typecheck` | Código 0 en `core`, `pipeline` y `site`. |
| `pnpm test` | Código 0, **35 tests en 7 archivos**. La regresión de la Ronda 8 simula los checkpoints heredados calculando su hash. Los ensayos de esta ronda los generan con el código real de `552159e`. [Regresión](/home/victor/source/probe/probe-repository/packages/pipeline/tests/phase3-chunks-techindex-eval.test.ts:1497) |
| `pnpm probe validate --verify-originals` | Código 0, `ok: true`, 0 errores y 0 avisos. Revisó 3 fuentes, 3 árboles, 1.935 páginas, 2.905 figuras, 298 tablas, 141 unidades Markdown, 61 registros técnicos y 20 consultas. |
| `pnpm --filter @probe/core generate:schemas` y `diff -qr` | Generó 16 esquemas en una copia sin directorio `schemas/` previo. `diff -qr` contra `schemas/v1/` devolvió código 0: **0 bytes de deriva**. El `packages/core/dist` recompilado coincide con el del repositorio en JS y `.d.ts`. Solo difieren los source maps, por la ruta de salida. |
| `pnpm probe figures --full --dry-run` sobre el corpus real | Código 0. Formación: 99 de 99 en caché. Taller: 1.441 en caché de 1.493, más 52 separadores en blanco que se omiten antes del checkpoint. Haynes: 343 de 343. En total, **1.883 checkpoints reutilizados, 0 procesados y 0 fallos**. Los SHA-256 de los checkpoints no cambiaron. `getPageApprovalTag` devuelve `""` en las 1.935 páginas reales. [Etiqueta](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:690) |
| Barrido de estados persistidos | **0 asignaciones, 0 claves exactamente iguales a `human_verified` y 0 errores de parseo.** Abarcó `overrides/`, `knowledge/`, `corpus/`, `reports/`, `projects/` y `workspace/exports/`. Se parsearon 7.228 JSON, 31 JSONL con 8.125 filas, 10 YAML y 1.175 frontmatters de 1.193 Markdown. En 1.885 TXT y 1.883 TSV no hubo asignaciones ni menciones. Las 5 menciones narrativas son las ya documentadas en Ronda 3. |
| Overrides reales | 93 overrides, 57 de página y 36 de tabla, en 72 páginas. 44 cross-checks: 37 `agreed` y 7 `amended`. 0 `overrideId` duplicados. |
| Matriz adversaria de `runValidation` | **51/51 resultados esperados** y 0 avisos. Se cotejaron `ok`, el número exacto de errores, el archivo y el fragmento diagnóstico de cada error. El caso base con cinco firmas exactas devuelve `ok: true`, de modo que cada error se debe a la mutación del caso. |

### Requisito 3 y M-01 — OCR con aprobación global revocada

El ensayo usó un PNG sintético de 600 × 800 con texto renderizado. Tesseract lo procesó con el código actual. La firma válida es `overrides/haynes/pages/p0004.override.json`. El duplicado del mismo `overrideId` está en `overrides/other/pages/reviews/zz-copy.override.json` y apunta a `page:other:p0004`. La disputa anidada es `overrides/haynes/pages/reviews/p0004-dispute.override.json`. Todos los overrides superaron `DeclarativeOverrideSchema`. Ninguna ejecución usó `--force`. [Entrada de caché](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:112) · [Acierto de caché](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:223) · [Rama en blanco](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:358) · [Rama OCR](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:534)

| Paso | `runOcr` | Ficha (`reviewStatus` / `verificationStatus`) | `runValidation` |
| --- | --- | --- | --- |
| Firma y duplicado, sin checkpoint | 1 procesado | `auto_extracted` / `unverified` | Solo `Duplicate overrideId`. |
| Pasada de control | 1 en caché | Sin cambios | — |
| Retirar el duplicado | 1 procesado | `human_verified` / `human_verified` | `ok: true`, 0 errores. |
| Pasada de control | 1 en caché | Sin cambios | — |
| Reintroducir el duplicado con checkpoint | 1 procesado | `auto_extracted` / `unverified` | Solo `Duplicate overrideId`. |
| Pasada de control | 1 en caché | Sin cambios | — |
| Retirar el duplicado y añadir la disputa anidada | 1 procesado al promover y 1 al añadir la disputa | `auto_extracted` / `unverified` | `ok: true`, 0 errores. |
| Pasada de control y retirada de la disputa | 1 en caché, después 1 procesado | `human_verified` / `human_verified` | `ok: true`, 0 errores. |
| Rama en blanco, PDF 5 con PNG blanco: firma y duplicado, retirada, reintroducción, control | 1 procesado en cada cambio, después 1 en caché | `auto_extracted` / `unverified` con duplicado y `human_verified` sin él | Solo `Duplicate overrideId` con duplicado. Con firma única, `ok: true`. |

En todos los pasos, `overrideApplied` quedó en `overrides/haynes/pages/p0004.override.json` o en `p0005`. No se conservó ningún estado humano obsoleto.

### Requisito 4 y M-01 — Checkpoints reales del Commit 4 en conversión

El código de `552159e` ejecutó `runOcr`, `runConversion` y `buildSemanticChunks` sobre una raíz con la firma de página del PDF 4 y sin firma de sección. Promovió la ficha, `sec:haynes:r6-piloto` y su único chunk a `human_verified`. Escribió el checkpoint `convert` de `r6` con fingerprint `stage=convert@3.1.0`. Sobre esos artefactos, la validación actual devolvió solo el rechazo de la sección. Con el duplicado añadido en `overrides/other/pages/reviews/zz-copy.override.json`, devolvió tres errores: duplicado, página y sección. [Hash de sección](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:276) · [Invalidación por página](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:342) · [Invalidación por frontmatter](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:345) · [Hash final](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:723)

| Paso con el código actual, sin `--force` | Resultado |
| --- | --- |
| Hash previo recalculado frente al checkpoint de `552159e` | **Idénticos** (`93f76b5d…`). Sin la inspección del contenido, la caché se habría reutilizado. |
| `runConversion` | `processedItems === 1` y 0 en caché. Ficha en `pending_review` / `unverified`. Sección en `pending_review` / `unverified`. El chunk actual queda en `unverified`. |
| Pasada siguiente | `skippedCachedItems === 1`. La sección y el chunk siguen degradados. |
| `runValidation` | `ok: false` con un único error: `Duplicate overrideId 'ovr:haynes:p0004'`. |
| Copia de los artefactos de `552159e` con el mismo duplicado. Se ejecuta `runOcr` y después `runConversion` | OCR procesa 1 elemento aunque el hash coincide con el heredado (`9dc1fa36…`). La ficha queda `auto_extracted` / `unverified` y la pasada siguiente usa la caché. La conversión procesa 1 elemento y degrada la sección. La validación devuelve solo el duplicado. |

### Requisito 4 y M-01 — Checkpoints reales del Commit 4 en figuras

El código de `552159e` procesó el PDF 75 con overrides de `fig:haynes:p0075-01` y `tbl:haynes:p0075-01` que declaran `physicalPage: 76`. Escribió las dos fichas con `human_verified` en sus dos campos, y la tabla con `overrideApplied`. La validación actual devolvió los dos errores de firma. La etiqueta de aprobación actual del PDF 75 es `""`. [Hash de figuras](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:475) · [Inspección en caché](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:496) · [Degradación de página](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:989)

| Paso con el código actual, sin `--force` | Resultado |
| --- | --- |
| `runFigures` | Hash heredado e hash actual **idénticos** (`5f13cd49…`). Aun así, `processedItems === 1` y 0 en caché. La figura queda en `pending_review` / `unverified` y la tabla en `pending_review` / `unverified`. |
| `runValidation` | `ok: true`, **0 errores** y 0 avisos. |
| Pasada siguiente | `skippedCachedItems === 1`, con estados sin cambios. |
| Control de página: OCR y figuras de `552159e` promueven una página firmada del PDF 75. Después se añade un duplicado en `overrides/other/pages/reviews/zz-copy75.override.json` | Hash idéntico (`6de113df…`). `runFigures` procesa 1 elemento y deja la ficha de página en `pending_review` / `unverified` sin `overrideApplied` obsoleto. La validación pasa de dos errores, duplicado y página, a solo el duplicado. La pasada siguiente usa la caché. |

### Integración de conversión, chunking y validación con checkpoints actuales

La raíz sintética contiene la página 4 firmada y texto OCR. Cada fila comprueba `corpus/haynes/sections/r6-piloto.md` y el chunk que devuelve `buildSemanticChunks`. Todas las ejecuciones fueron sin `--force`, con 0 fallos y 0 avisos.

| Cambio | Conversión | Sección y chunk | `runValidation` |
| --- | --- | --- | --- |
| Solo firma de página | 1 procesado y 1 en caché en el control | `reviewed` / `agent_reviewed`. Chunk `agent_reviewed`. | `ok: true` |
| Alta de `sections/reviews/r6.override.json` | 1 procesado y 1 en caché | `human_verified` en ambos campos y en el chunk | `ok: true` |
| Duplicado en `sections/zz-review/zz-copy.override.json` con el mismo destino o con `sec:haynes:other`. Duplicado directo con destino distinto. Duplicado en `overrides/other/sections/`. Duplicado en `sections/aa-review/`, anterior al original | 1 procesado y 1 en caché por variante | Degradado a `reviewed` / `agent_reviewed`. Chunk `agent_reviewed`. | Antes de convertir: duplicado y sección. Después: solo `Duplicate overrideId`. |
| Retirada de cada duplicado | 1 procesado y 1 en caché | Vuelve a `human_verified` | `ok: true` |
| Retirada de la única firma anidada | 1 procesado y 1 en caché | `reviewed` / `agent_reviewed`. Chunk `agent_reviewed`. | `ok: true`, 0 errores. |
| Frontmatter manipulado a `human_verified` con el checkpoint vigente | 1 procesado y 1 en caché | Degradado de nuevo | Antes: 1 error de sección. Después: `ok: true`. |

### Matriz adversaria de `runValidation` en la Ronda 9

La matriz cubre los cinco destinos: página, tabla, figura, sección y especificación. Se escribió desde cero a partir de las tablas de las Rondas 5–8.

- **Casos 1–45.** Reproducen los escenarios de la Ronda 6 con los recuentos de error documentados: 5, 10, 1, 2, 4, 0 o 6 según el caso.
- **Casos 46–49.** Duplicado anidado con el mismo destino o con destino distinto, duplicado directo con destino distinto y duplicado en otra fuente. Cada caso da exactamente 2 errores: `Duplicate overrideId` y el rechazo de la sección.
- **Caso 50.** Duplicado en `sections/aa-review/`, anterior al original en orden de lectura. El error de duplicado se atribuye a la firma original y la sección se rechaza.
- **Caso 51.** Firma independiente para el segundo destino. Da 3 errores: el duplicado y el rechazo de **las dos** secciones.

[Veto de duplicados](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:380) · [Veto en el índice de aprobaciones](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:604)

### Observaciones no bloqueantes

- En los cuatro ensayos con checkpoints heredados en los que se comparó el hash (conversión, OCR y dos de figuras), el hash actual coincide con el de `552159e`. La invalidación depende de la inspección del contenido en los aciertos de caché, no del hash. Esa inspección protege las afirmaciones `human_verified`, que es lo que exige M-01. Un cambio de semántica ajeno a estos estados requeriría subir la versión de etapa.
- Al revocar la aprobación de página, OCR escribe `auto_extracted` / `unverified`, mientras que conversión y figuras escriben `pending_review` / `unverified`. La disputa anidada no aparece como `disputed` en la ficha porque el override aplicado sigue siendo el firmado. No vulnera la reserva de la verificación humana.

## Ronda 8 — Verificación independiente de M-01 y de los requisitos 3 y 4

**Veredicto histórico — RECHAZADO.** La Ronda 8 deja **12/14 requisitos cumplidos y 9/10 hallazgos cerrados**. Los dos incumplimientos de la Ronda 7 se corrigieron para checkpoints generados por la versión actual. M-01 y los requisitos 3 y 4 siguen abiertos. OCR puede emitir o conservar verificaciones humanas revocadas, y conversión y figuras pueden reutilizar checkpoints del Commit 4 que conservan estados sin firma válida. El barrido del árbol de trabajo encontró **0 asignaciones persistidas de `human_verified`**.

| Comando o inspección | Resultado de la Ronda 8 |
| --- | --- |
| `pnpm -r typecheck` | Código 0 en `core`, `pipeline` y `site`. |
| `pnpm test` | Código 0, **34 tests en 7 archivos**. Incluye la prueba de integración del árbol de trabajo. |
| `pnpm probe validate --verify-originals` | Código 0, `ok: true`, cero errores y avisos. Validó 3 fuentes, 3 árboles, 1.935 páginas, 2.905 figuras, 298 tablas, 141 unidades Markdown, 61 registros técnicos y 20 consultas. |
| `pnpm --filter @probe/core generate:schemas` y `diff -qr` | Generación en una copia temporal. Los 16 esquemas coinciden byte a byte con `schemas/v1/` del árbol auditado. |
| Barrido de estados persistidos | **0 asignaciones y 0 errores de parseo.** En `overrides/`, `knowledge/`, `corpus/`, `reports/`, `projects/` y `workspace/exports/` se comprobaron 7.228 JSON, 31 JSONL con 8.125 filas, 10 YAML, 1.175 frontmatters de 1.193 Markdown, 1.885 TXT y 1.883 TSV. Los valores narrativos de los datos estructurados contienen cinco menciones. El barrido adicional de checkpoints, cachés, áreas de trabajo y artefactos de `site/` incluyó 119 JSON, 30 JSONL con 12.398 filas, 2.164 frontmatters y 159 HTML, también sin asignaciones. |
| Matriz adversaria de `runValidation` | **51/51 resultados esperados** y cero avisos. A los 45 casos de la Ronda 6 se añadieron duplicados anidados con destino igual o distinto, duplicado directo con destino distinto, duplicado en otra fuente y duplicado anterior al original en orden de lectura. El sexto caso añadió una firma independiente para el segundo destino y confirmó el rechazo de las dos secciones. Se cotejaron `ok`, el número de errores, las rutas y los fragmentos de diagnóstico. |

### Conversión y chunking con checkpoints actuales

Se ejecutó `runConversion → buildSemanticChunks → runValidation` con una ficha de página firmada del PDF 4, texto OCR sintético y un único chunk de `sec:haynes:r6-piloto`. Los overrides de prueba pasaron `DeclarativeOverrideSchema`. Las transiciones se probaron en la misma raíz temporal para reutilizar los checkpoints y se ejecutaron sin `--force`. [Digest recursivo](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:703) · [Aprobaciones en el hash](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:285) · [Veto en el validador](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:379)

| Cambio | Conversión y estado | Validación |
| --- | --- | --- |
| Solo firma de página | Un elemento procesado y un acierto de caché en la pasada de control. Sección y chunk en `agent_reviewed` para `verificationStatus`. El estado legado de la sección es `reviewed`. | `ok: true`, 0 errores. |
| Alta de la firma de sección en `sections/reviews/r6.override.json` | Un elemento procesado y luego un acierto de caché. Los dos estados de sección y la verificación del chunk pasan a `human_verified`. | `ok: true`, 0 errores. |
| Duplicado en `sections/zz-review/zz-copy.override.json`, con destino igual o con `targetId: "sec:haynes:other"` | Un elemento reprocesado por variante. La verificación de la primera sección y su chunk vuelve a `agent_reviewed`. La pasada siguiente reutiliza la salida degradada. | Antes, `Duplicate overrideId` y rechazo de la primera sección. Después, solo `Duplicate overrideId`. |
| Duplicado con destino distinto directamente en `sections/`, en otra fuente o en un subdirectorio anterior a la firma original | Las tres variantes reprocesan un elemento cada una, revocan la aprobación de la primera sección y degradan su chunk. | Antes, dos errores. Después, solo `Duplicate overrideId`. |
| Retirada de cada duplicado y, al final, de la única firma válida anidada | Cada retirada de un duplicado vuelve a promover la sección y el chunk y permite reutilizar su checkpoint. Retirar la única firma reprocesa un elemento y deja sección y chunk en `agent_reviewed`. | Tras retirar la única firma y reconvertir, `ok: true`, cero errores y cero avisos. |

Con checkpoints actuales, `runFigures` rechazó la promoción con firmas destinadas al PDF 76 para una figura y una tabla del PDF 75. Las firmas exactas promovieron ambas fichas y la ejecución siguiente reutilizó el checkpoint. Un duplicado de figura anidado en otra fuente y un override de tabla en disputa, ambos con nombres sin `p0075`, invalidaron la caché y revocaron los cuatro campos de estado humano. Después de reprocesar, el validador devolvió solo el error de ID duplicado. Retirar ambas firmas también reprocesó las fichas y dejó la validación en cero errores. [Hash de figuras](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:469) · [Figura](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:618) · [Tabla](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:724)

### Incumplimientos reproducidos

- **OCR escribe y conserva una verificación de página revocada.** En la raíz sintética, una firma válida de `page:haynes:p0004` y una copia de su `overrideId` en `overrides/other/pages/reviews/zz-copy.override.json` para `page:other:p0004` hacen que el índice global revoque la primera aprobación. En una pasada sin checkpoint, OCR procesa un elemento y escribe `human_verified` en `reviewStatus` y `verificationStatus`. Antes de OCR el validador devuelve solo `Duplicate overrideId`. Después añade `PageRecord claims human_verified without a matching human-signed page override`. Al retirar el duplicado, la ficha valida. Al reintroducirlo, OCR obtiene un acierto de caché y conserva los dos campos. En otro control, una disputa anidada en `overrides/haynes/pages/reviews/p0004-dispute.override.json` cambia el digest y reprocesa la página, pero OCR vuelve a escribir los dos estados humanos y la validación vuelve a rechazar la ficha. OCR aplica el estado del override local y su hash omite la aprobación global. [Caché de OCR](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:172) · [Escritura de estado](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:448) · [Veto global](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:603) · [Validación de página](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:472)
- **Conversión conserva una sección y un chunk con un checkpoint del Commit 4 (`552159e`).** Se ejecutaron las fuentes del commit en una copia temporal para obtener un checkpoint real. La versión anterior produjo una sección y un chunk humanos a partir de una página firmada, sin firma de sección. Al añadir la copia del override de página en otra fuente y ejecutar la conversión actual sin `--force`, se obtuvieron 0 procesados, 1 acierto de caché y 0 fallos. La página, la sección y el chunk conservaron `human_verified`. El validador reportó exactamente el ID duplicado y los rechazos de página y sección. Con ambas aprobaciones en falso y el digest de sección vacío, el hash actual coincide con el anterior. [Versión de etapa](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:38) · [Claves y caché de conversión](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:285) · [Rechazo de sección](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:548)
- **La etapa de figuras conserva una figura y una tabla con firmas para otra página al reutilizar un checkpoint del Commit 4.** La etapa anterior procesó el PDF 75 con overrides cuyos IDs correspondían a las fichas del PDF 75 pero declaraban `physicalPage: 76`. Escribió ambas fichas con estado humano. La etapa actual, con los mismos datos, devolvió 0 procesados, 1 acierto de caché y 0 fallos. Los registros quedaron idénticos y el validador devolvió dos errores de firma. La etiqueta de aprobación para el PDF 75 queda vacía y el hash conserva la forma anterior. La comprobación de página ocurre después de la salida por caché. [Etiqueta de aprobación](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:690) · [Reutilización del checkpoint](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:469) · [Vinculación de página](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:525)

## Ronda 7 — Verificación de M-01 y del Requisito 3

**Veredicto histórico — RECHAZADO.** La Ronda 7 deja **13/14 requisitos cumplidos y 9/10 hallazgos cerrados**. Se corrigió la promoción desde una página firmada sin firma de sección. M-01 y el Requisito 3 siguen abiertos porque, al retirar una firma de sección en un subdirectorio o añadir allí un duplicado, la conversión incremental reutiliza la sección con `human_verified`, el chunk conserva ese estado y el validador rechaza la sección. El barrido del árbol auditado encontró **0 asignaciones de estado `human_verified`**.

Auditoría del 1 de diciembre de 2026 sobre `main`, con `HEAD` en `552159e` y los cambios del árbol de trabajo. Se usaron Node `v24.16.0`, pnpm `11.5.1` y Vitest `3.2.7`. Los comandos se ejecutaron en una copia temporal del código y las dependencias con `pnpm_config_verify_deps_before_run=false`. La validación leyó el corpus y los PDF originales mediante enlaces a los datos del repositorio. La integración y la matriz usaron raíces sintéticas aisladas.

| Comando o inspección | Resultado de la Ronda 7 |
| --- | --- |
| `pnpm -r typecheck` | Código 0 para `core`, `pipeline` y `site`. |
| `pnpm test` | Código 0, **34 tests aprobados en 7 archivos**. La prueba nueva ejecuta conversión y validación y comprueba el frontmatter, aunque su nombre también menciona chunks. El ensayo independiente llamó explícitamente a `buildSemanticChunks`. [Prueba del repositorio](/home/victor/source/probe/probe-repository/packages/pipeline/tests/phase3-chunks-techindex-eval.test.ts:1257) |
| `pnpm probe validate --verify-originals` | Código 0, `ok: true`, 0 errores y 0 avisos. Revisó 3 fuentes, 3 árboles, 1.935 páginas, 2.905 figuras, 298 tablas, 141 unidades Markdown, 61 registros técnicos y 20 consultas. Los tres PDF originales tenían modo `0444`. |
| `pnpm --filter @probe/core generate:schemas` | Generó 16 esquemas en un directorio inicialmente ausente. `diff -qr` devolvió código 0 y los 16 SHA-256 coincidieron. **0 bytes de deriva**. |
| Barrido de estados persistidos | **0 asignaciones**, 0 claves o valores estructurados exactamente iguales a `human_verified` y 0 errores de parseo. Se recorrieron `overrides/`, `knowledge/`, `corpus/`, `reports/`, `projects/` y `workspace/exports/`. Se parsearon 7.228 JSON, 31 JSONL con 8.125 filas, 10 YAML y 1.175 frontmatters de 1.193 Markdown. Se buscaron asignaciones en 1.885 TXT y 1.883 TSV. Los campos narrativos de los datos estructurados contienen 5 menciones. |
| Matriz adversaria de `runValidation` | **45/45 resultados esperados** al reproducir los casos enumerados en Ronda 6. Coincidieron `ok`, el número de errores, el archivo y el fragmento diagnóstico de cada error. Hubo 0 avisos en todos los ensayos. |

### Integración de conversión, chunking y validación

Se reutilizó la raíz sintética de la prueba de Ronda 7 con el árbol de Haynes, la página 4, texto OCR y un override `page` con revisión primaria humana simulada. Se añadió un archivo de prueba en la ruta del original para obtener cero avisos. La validación inicial devolvió `ok: true`, cero errores y cero avisos. Cada fila comprueba el frontmatter de `corpus/haynes/sections/r6-piloto.md` y el único chunk que devuelve `buildSemanticChunks` para esa sección. El contrato del chunk expone `verificationStatus`. [Construcción del chunk](/home/victor/source/probe/probe-repository/packages/pipeline/src/chunking/index.ts:739)

| Entrada o cambio incremental | Sección (`reviewStatus` / `verificationStatus`) | Chunk (`verificationStatus`) | `runValidation` |
| --- | --- | --- | --- |
| Solo override humano de la página 4. La ficha de página conserva ambos estados humanos. | `reviewed` / `agent_reviewed` | `agent_reviewed` | `ok: true`, 0 errores. |
| Añadir el override humano `section` para `sec:haynes:r6-piloto` y página 4. Un control previo había obtenido 0 elementos procesados y 1 en caché. El digest pasó de vacío a SHA-256 y se procesó 1 elemento sin `force`. | `human_verified` / `human_verified` | `human_verified` | `ok: true`, 0 errores. |
| Añadir a la firma primaria de página un cotejo de agente `disputed`, con la firma de sección aún presente. La ficha de página queda `disputed` en ambos campos. | `disputed` / `disputed` | `disputed` | `ok: false`, 1 error de firma en el override de página. |
| Añadir un duplicado del ID de override para el mismo destino directamente en `sections/`, antes o después del firmado. Se reprocesó la sección en ambos órdenes. | `reviewed` / `agent_reviewed` | `agent_reviewed` | `ok: false`, 1 error `Duplicate overrideId` en cada orden. |
| Añadir un override de agente disputado para el mismo destino, con ID distinto y directamente en `sections/`. | `reviewed` / `agent_reviewed` | `agent_reviewed` | `ok: true`, 0 errores. |
| Añadir el duplicado del mismo destino bajo `sections/zz-review/`. El índice veta la firma, el digest queda igual y conversión devuelve 0 procesados y 1 en caché. | `human_verified` / `human_verified` | `human_verified` | `ok: false`, 2 errores. |
| Retirar la única firma válida de sección de `sections/reviews/`, después de confirmar que se aceptaba y que el checkpoint era reutilizable. El digest sigue vacío y conversión devuelve 0 procesados y 1 en caché. | `human_verified` / `human_verified` | `human_verified` | `ok: false`, 1 error de firma en la sección. |
| Añadir directamente en `sections/` un duplicado posterior del mismo `overrideId` con `targetId: "sec:haynes:other"`. Se reprocesó la sección, con el primer destino aún aprobado. | `human_verified` / `human_verified` | `human_verified` | `ok: false`, 1 error `Duplicate overrideId`. |

En todos los casos de la tabla hubo cero avisos y cero fallos de conversión. `isValidHumanDeclarativeOverride` exige firma humana primaria o de cotejo, estado compatible y ausencia de supresión o disputa. Los tres loaders normalizan los estados de overrides declarativos. Las pruebas directas de página, tabla y figura con firma primaria humana y cotejo de agente disputado devolvieron `disputed` en `reviewStatus` y `validationStatus`. Los loaders cotejan tipo, fuente e ID en overrides declarativos válidos por esquema. El de página coteja también página física. Conversión consulta `pageHumanApproved` para la ficha y `allowSectionHuman` para la sección. En los casos reproducidos, chunking usa el estado de la sección y de su página. [Firma y normalización](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:300) · [Loaders](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:448) · [Puerta de página](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:341) · [Puerta de sección](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:588) · [Estados del chunk](/home/victor/source/probe/probe-repository/packages/pipeline/src/chunking/index.ts:516)

### Incumplimientos de M-01 reproducidos en Ronda 7

**Invalidación incremental incompleta.** `inspectOverrideApprovals` recorre los overrides de forma recursiva. `computeSectionOverridesDigest` solo incluye los archivos con extensión `.override.json` que son hijos directos de `overrides/<sourceId>/sections/`. El check de caché ocurre antes de aplicar `allowSectionHuman`. En el ensayo del duplicado anidado, el validador devolvió `Duplicate overrideId 'ovr:haynes:sec-r6-piloto' (already used in overrides/haynes/sections/sec-r6-piloto.override.json)` para `overrides/haynes/sections/zz-review/zz-copy.override.json` y `Markdown unit 'sec:haynes:r6-piloto' claims human_verified without a matching human-signed section override` para la sección generada. Una ejecución forzada degradó la sección y el chunk y dejó únicamente el error de ID duplicado. Al retirar la firma anidada válida se reprodujo el mismo error de firma de sección como único error, sin introducir duplicados. [Recorrido e índice](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:538) · [Digest](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:639) · [Checkpoint](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:294) · [Diagnóstico de validación](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:561)

**ID duplicado con destinos distintos.** Cuando aparece la segunda copia del ID, `inspectOverrideApprovals` veta el destino de esa copia y conserva la aprobación del primero si su destino difiere. En el ensayo directo, el digest sí cambió, la conversión procesó la sección y el chunk recibió estado humano. El validador registró el duplicado en `overrides/haynes/sections/zz-copy.override.json` y dejó la sección sin diagnóstico de firma. Los 45 ensayos históricos siguen pasando. Sus casos de IDs duplicados de override (39–40) usan el mismo destino en ambas copias. [Veto en conversión](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:585) · [Veto en validación](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:379)

## Evidencia conservada de la Ronda 6

Auditoría del 1 de diciembre de 2026 sobre `main`, con `HEAD` en `552159e` y los cambios del árbol de trabajo. Se usaron Node `v24.16.0`, pnpm `11.5.1` y Vitest `3.2.7`. Las verificaciones se ejecutaron en una copia temporal con las dependencias instaladas y `pnpm_config_verify_deps_before_run=false`. Cada ensayo sintético usó su propia raíz. La matriz y la tabla mantienen la evidencia histórica de los requisitos y hallazgos previamente verificados.

| Comando o inspección | Resultado de la Ronda 6 |
| --- | --- |
| `pnpm -r typecheck` | Código 0 para `core`, `pipeline` y `site`. |
| `pnpm test` | Código 0, **33 tests aprobados en 7 archivos**. La regresión nueva exige los tres errores por estado sin firma y los tres errores por ID duplicado en un solo ensayo. [Aserciones de regresión](/home/victor/source/probe/probe-repository/packages/pipeline/tests/phase3-chunks-techindex-eval.test.ts:1243) |
| `pnpm probe validate --verify-originals` | Código 0, `ok: true`, `errors: []`, `warnings: []`. Revisó 3 fuentes, 3 árboles, 1.935 páginas, 2.905 figuras, 298 tablas, 141 unidades Markdown, 61 registros técnicos y 20 consultas. Los tres PDF originales tenían modo `0444`. |
| `pnpm --filter @probe/core generate:schemas` y `diff -qr` | Código 0 en ambos. Se generaron **16 esquemas** desde un directorio de salida inicialmente ausente. El cotejo contra el árbol de trabajo confirmó **0 bytes de deriva**. |
| Barrido de estados persistidos | **0 asignaciones**, 0 claves o valores estructurados exactamente iguales a `human_verified`, 0 errores de parseo y 5 menciones descriptivas. Se recorrieron `overrides/`, `knowledge/`, `corpus/`, `reports/`, `projects/` y `workspace/exports/`. Se parsearon 7.228 JSON, 31 JSONL con 8.125 filas, 10 YAML y el frontmatter de 1.175 de los 1.193 Markdown. También se buscaron asignaciones en 1.885 TXT y 1.883 TSV. |

### Recorrido del validador

`walkFiles` ordena las rutas. `seenTreeSources` registra el primer `DocumentTree` por fuente y `seenPageIds`, `seenFigureIds` y `seenTableIds` registran la primera ruta por ID. Los errores citan la primera ruta y se atribuyen a la ficha posterior. El patrón `/\/pages\/[^/]+\.json$/` incluye cualquier nombre JSON directamente dentro de `pages/`. Las fichas parseadas se añaden a `pageRecordsToVerify`, `figureRecordsToVerify` y `tableRecordsToVerify` aunque su ID esté repetido. Las tres listas completas se usan para los controles de imágenes o referencias visuales y para comprobar las firmas por ficha. Los mapas de tablas y figuras se consultan para comprobar la existencia de las referencias. [Orden](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:48) · [Lectura de fichas](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:175) · [Activos y referencias](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:284) · [Firmas por ficha](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:460)

`seenOverrideIds` añade un error por cada ID repetido, veta el destino del override duplicado y omite registrar esa copia como firma. Para los overrides que superan ese control, se comprueba la fuente del directorio y se vetan la supresión o la disputa incluso cuando otro override firma el mismo destino. La firma para página, tabla y figura vincula tipo, ID, fuente y página física. Para Markdown y registros técnicos, fuente y página deben coincidir en la misma entrada de procedencia. Markdown comprueba también `sourceId` y `physicalPages` cuando están presentes. [Overrides](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:369) · [Markdown](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:536) · [Registro técnico](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:624)

### Matriz adversaria ejecutada en la Ronda 6

Se reprodujeron los 36 escenarios históricos y se añadieron 9. En los **45 ensayos de `runValidation`**, coincidieron `ok`, el número de errores, el archivo y el diagnóstico esperado para cada error. Todos devolvieron cero avisos. Se validó cada override sintético con `DeclarativeOverrideSchema`. Las declaraciones sintéticas de revisión humana se usaron como entradas de control.

| Casos | Entrada | Resultado observado |
| --- | --- | --- |
| 1–5 | Override ausente o con tipo, ID, fuente o página incorrectos. | `ok: false`, cinco errores de firma de ficha por ensayo. |
| 6–8, 10–12 | Supresión, revisor principal humano con cotejo de agente disputado, cotejo humano disputado como única firma, revisor de agente sin firma humana, disputa en `validationStatus` o en `correctedContent.reviewStatus`. | `ok: false`, cinco errores de firma de ficha y cinco de firma de override por ensayo. |
| 9 | Fuente declarada distinta de la del directorio. | `ok: false`, cinco errores de directorio y cinco de firma de ficha. |
| 13–17 | Página fuera de la procedencia con rango general estrecho o amplio, fuente de procedencia incorrecta con `sourceId` omitido, o discrepancia con `physicalPages` o `sourceId` explícitos. | `ok: false`, un error de Markdown por ensayo. |
| 18 | Fuente y página correctas en entradas distintas de `provenance`. | `ok: false`, un error en Markdown y otro en el registro técnico. |
| 19–21, 27–28 | Cinco overrides exactos, con revisión primaria humana o cotejo humano `agreed` o `amended`. Controles con campos opcionales de Markdown omitidos y coincidencia en el extremo de un rango de procedencia. | `ok: true`, cero errores en cada ensayo. |
| 22–26 | Un override exacto, rotado entre página, tabla, figura, sección y especificación. | `ok: false`, exactamente cuatro errores por ensayo, uno por cada destino sin firma. |
| 29–30 | Cinco firmas exactas junto con otros overrides disputados o suprimidos para los mismos destinos. | `ok: false`, cinco errores de firma de ficha por ensayo. |
| 31–32 | Estados históricos reservados sin override y firmas exactas sin `overrideApplied` en página y tabla. | `ok: false`, cinco errores en el caso 31 y dos en el 32. |
| 33–34 | Tabla sin firma en `tbl_haynes_p0004-01.json` y copia no verificada con el mismo ID en `aa-copy.json` o `zz-copy.json`. | `ok: false` en ambos. `TableRecord claims human_verified` en la ficha original y `Duplicate tableId` en el segundo archivo por orden lexicográfico. |
| 35–36 | Figura sin firma en `fig_haynes_p0004-01.json` y copia no verificada con el mismo ID en `aa-copy.json` o `zz-copy.json`. | `ok: false` en ambos. `FigureRecord claims human_verified` en la ficha original y `Duplicate figureId` en el segundo archivo por orden lexicográfico. |
| 37–38 | Página sin firma en `p0004.json` y copia no verificada con el mismo ID en `aa-copy.json` o `zz-copy.json`. | `ok: false` en ambos. `PageRecord claims human_verified` en `p0004.json` y `Duplicate pageId` en el segundo archivo por orden lexicográfico. |
| 39–40 | Override de agente con el mismo ID que el override firmado de página, antes o después de este. | `ok: false` en ambos, con `Duplicate overrideId` y `PageRecord claims human_verified`. |
| 41 | Segundo `structure.json` para Haynes. | `ok: false` y `Duplicate DocumentTree for sourceId 'haynes'` en `corpus/zz-copy/structure.json`. |
| 42–43 | `pages/zz-copy.json` con objeto vacío y luego con una ficha válida de ID único. | El vacío se rechaza por esquema. La ficha válida se cuenta y devuelve `ok: true`. |
| 44 | Tabla con figura de referencia ausente y copia posterior del mismo ID con referencia válida. | `ok: false`, con el error de referencia de la ficha original y `Duplicate tableId` en la copia. |
| 45 | Página, tabla y figura sin firma, cada una seguida por su `zz-copy.json`. | `ok: false`, exactamente seis errores. Tres por ausencia de firma en las fichas originales y tres por ID duplicado en las copias. |

### Incumplimiento reproducido en conversión

La prueba de integración partió de una raíz sintética con un árbol de Haynes, solo la página 4, texto OCR sintético y un override exacto de tipo `page` con `reviewerType: "human"`. La raíz contenía cero unidades Markdown y ningún override de tipo `section`. La primera ejecución de `runValidation({ repoRoot })` devolvió `ok: true`, cero errores y cero avisos.

`runConversion({ repoRoot, sourceIds: ["haynes"], pages: [4] })` procesó un elemento con cero fallos. El archivo generado, `corpus/haynes/sections/r6-piloto.md`, declaró `reviewStatus: "human_verified"` y `verificationStatus: "human_verified"` para `sec:haynes:r6-piloto`. La conversión deriva ambos estados de las fichas de página y los escribe en el frontmatter. [Agregación](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:58) · [Frontmatter](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:500) · [Escritura](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:562)

La segunda ejecución de `runValidation({ repoRoot })` devolvió `ok: false`, cero avisos y un único error en la sección generada: `Markdown unit 'sec:haynes:r6-piloto' claims human_verified without a matching human-signed section override`. La firma de página permite validar la entrada. La salida requiere una firma de sección que la conversión no exige antes de asignar el estado reservado. [Comprobación de firma de sección](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:536)

## Evidencia conservada de la Ronda 5

Auditoría del 1 de diciembre de 2026 sobre `main`, con `HEAD` en `552159e` y los cambios del árbol de trabajo. Se usaron Node `v24.16.0`, pnpm `11.5.1` y Vitest `3.2.7`. Las verificaciones se ejecutaron en una copia temporal con las dependencias instaladas copiadas y `pnpm_config_verify_deps_before_run=false`. La batería independiente usó una raíz sintética distinta por caso. Se conservan abajo los resultados históricos de las Rondas 2 y 3.

| Comando o inspección | Resultado de la Ronda 5 |
| --- | --- |
| `pnpm -r typecheck` | Código 0 para `core`, `pipeline` y `site`. |
| `pnpm test` | Código 0, **32 tests aprobados en 7 archivos**. La prueba añadida combina el cotejo disputado en los cinco tipos y los dos overrides de procedencia incorrecta para una unidad. La batería independiente separó esos dos overrides en ensayos distintos. [Prueba de regresión](/home/victor/source/probe/probe-repository/packages/pipeline/tests/phase3-chunks-techindex-eval.test.ts:897) |
| `pnpm probe validate --verify-originals` | Código 0, `ok: true`, `errors: []` y `warnings: []`. Revisó 3 fuentes, 3 árboles, 1.935 páginas, 2.905 figuras, 298 tablas, 141 unidades Markdown, 61 registros técnicos y 20 consultas. Los tres PDF originales tenían modo `0444`. |
| `pnpm --filter @probe/core generate:schemas` y `diff -qr` | Código 0 en ambos. Se generaron 16 esquemas en un directorio inicialmente ausente. El cotejo con los 16 del árbol de trabajo dio salida vacía y **0 bytes de deriva**. |
| Barrido de estados | **0 asignaciones**, 0 claves o valores estructurados exactamente iguales a `human_verified`, 0 errores de parseo y 5 menciones descriptivas en campos narrativos. Se recorrieron `overrides/`, `knowledge/`, `corpus/`, `reports/`, `projects/` y `workspace/exports/`. Se parsearon 7.228 JSON, 31 JSONL con 8.125 filas, 10 YAML y el frontmatter de 1.175 de los 1.193 Markdown. También se buscaron asignaciones en 1.885 TXT y 1.883 TSV. |

### Vinculación de las firmas

El validador comprueba que el primer directorio bajo `overrides/` coincida con `ov.sourceId` antes de registrar el override. `disputedTargets` veta por tipo e ID cuando hay supresión o disputa en `validationStatus`, `correctedContent.reviewStatus` o `crossCheck.agreement`. El veto se aplica aunque exista otro override firmado para ese mismo destino. Para entrar en los mapas, el override requiere firma primaria o de cotejo humana, `validationStatus` reservado y un `correctedContent.reviewStatus` ausente o reservado. [Directorio, disputa y mapas](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:319)

- `humanApprovedByPath` usa `overrideApplied` para página y tabla, y la ruta canónica derivada de la fuente y el ID para figura. Los tres cotejan tipo, ID, fuente y página física. [Página, tabla y figura](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:402)
- `humanApprovedByKindAndId` usa el tipo y el ID para buscar candidatos de sección y especificación. Una sección requiere que la fuente y la página pertenezcan a una misma entrada de `provenance`. Si el frontmatter declara `sourceId` o `physicalPages`, también exige coincidencia con esos campos. Una especificación requiere la coincidencia conjunta de fuente y página en una entrada de `provenance`. [Markdown](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:478) · [Especificación](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:569)

### Matriz adversaria de M-01

La matriz consta de **36 ensayos de `runValidation`** con fichas sintéticas y overrides comprobados con `DeclarativeOverrideSchema`. Cada ensayo incluyó los cinco destinos, con los duplicados adicionales indicados. Se contaron los errores específicos por tipo, los errores de firma del override y los de directorio. Las 36 ejecuciones produjeron **0 avisos**.

| Casos | Entrada | Resultado observado |
| --- | --- | --- |
| 1–5 | Sin override, `targetKind` distinto, `targetId` distinto, fuente distinta en el directorio correspondiente o página 5 para registros del PDF 4. | Cinco ensayos con `ok: false` y cinco errores específicos de vinculación en cada uno. |
| 6–8, 10–12 | `suppress: true`, **revisión primaria humana con cotejo de agente `disputed`**, cotejo humano `disputed` como única firma humana, revisión de agente sin firma humana, `validationStatus: disputed` o `correctedContent.reviewStatus: disputed`. | Seis ensayos con `ok: false`, cinco errores de vinculación y cinco errores de firma del override en cada uno. El caso 7 cierra el caso de disputa de la Ronda 4 en los cinco tipos. |
| 9 | Overrides bajo `overrides/haynes/` que declaran `sourceId` de `ford-training-es`. | `ok: false`, cinco errores de directorio y cinco errores de vinculación. |
| 13–14 | **Override `section` del PDF 5 con `provenance` del PDF 4**. Dos ensayos con el rango general del frontmatter fijado en 4 y en 4–6, respectivamente. | `ok: false` y un único error de la unidad Markdown en cada caso. El segundo aísla el cotejo de `provenance`. |
| 15 | **Unidad Markdown sin `sourceId`**, procedencia de Haynes, override del PDF 4 con fuente `ford-training-es` en su propio directorio. | `ok: false` y un único error de la unidad Markdown. |
| 16–17 | Página cubierta por `provenance` pero fuera de `physicalPages`, o fuente cubierta por `provenance` pero distinta del `sourceId` explícito. | `ok: false` y un único error de la unidad Markdown por ensayo. |
| 18 | Fuente y página correctas repartidas entre distintas entradas de `provenance`. | `ok: false`, con un error de sección y uno de especificación. |
| 19–21, 27–28 | Cinco overrides exactos con firma primaria humana, con cotejo humano `agreed` o con cotejo humano `amended`. Controles con procedencia exacta y campos opcionales de sección omitidos, y con coincidencia en el extremo de un rango. | Cinco ensayos con `ok: true`, `errors: []` y `warnings: []`. |
| 22–26 | Un solo override exacto por ensayo, rotando entre página, tabla, figura, sección y especificación. | Cinco ensayos con `ok: false` y exactamente cuatro errores, uno por cada destino sin firma. |
| 29–30 | Cinco firmas exactas acompañadas de otros overrides disputados o suprimidos para los mismos destinos. Estos últimos declaran estado de agente. | Dos ensayos con `ok: false` y los cinco errores de vinculación. |
| 31–32 | Estados históricos reservados sin override, y firmas exactas con `overrideApplied` omitido en página y tabla. | El primero da `ok: false` con cinco errores de vinculación. El segundo da `ok: false` con los dos errores de página y tabla. |
| 33–34 | Dos fichas con ID `tbl:haynes:p0004-01`. La ficha `tbl_haynes_p0004-01.json` declara el estado reservado y carece de firma. La copia con estado sin verificar se prueba primero como `aa-copy.json` y después como `zz-copy.json`. | Con `aa-copy.json`, `ok: false` y un error de `TableRecord`. Con `zz-copy.json`, **`ok: true`, `errors: []`, `warnings: []`**, con `checkedCounts.tables: 2`. |
| 35–36 | Dos fichas con ID `fig:haynes:p0004-01`. La ficha `fig_haynes_p0004-01.json` declara el estado reservado y carece de firma. Se repite la rotación de `aa-copy.json` a `zz-copy.json`. | Con `aa-copy.json`, `ok: false` y un error de `FigureRecord`. Con `zz-copy.json`, **`ok: true`, `errors: []`, `warnings: []`**, con `checkedCounts.figures: 2`. |

### Incumplimiento reproducido

`walkFiles` ordena las rutas. Durante la lectura, `tablesById.set(tbl.tableId, tbl)` y `figuresById.set(fig.figureId, fig)` reemplazan la ficha anterior cuando se repite el ID. Aunque se cuentan las dos fichas, la validación de firma de cada tipo recorre únicamente los valores finales de su mapa. Para estos casos se mantuvieron las firmas exactas de los otros cuatro destinos. Renombrar la copia con estado sin verificar de `aa-copy.json` a `zz-copy.json` bastó para que la ficha sin firma dejara de producir su error. El caso de figura conserva la validación de activos de ambas fichas, que usa una lista aparte. [Orden de lectura](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:50) · [Inserción en los mapas](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:210) · [Validación de firmas](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:425)

## Evidencia conservada de la Ronda 3

Auditoría del 1 de diciembre de 2026 sobre `main`, con `HEAD` en `552159e` y los cambios presentes en el árbol de trabajo antes del Commit 4. Se usaron Node `v24.16.0`, pnpm `11.5.1` y Vitest `3.2.7`. Las pruebas, la regeneración y los casos sintéticos se ejecutaron en directorios temporales aislados que se eliminaron al finalizar.

| Comando o inspección | Resultado de la Ronda 3 |
| --- | --- |
| `git diff HEAD -- schemas/` | Cinco archivos modificados con diez inserciones en total. Cada esquema incorpora `Ford / Mazda` y `Probe / MX-6 / 626`. Los archivos son `index-items`, `section-unit-frontmatter`, `semantic-chunk`, `source-registry` y `technical-record`. [Enumeraciones](/home/victor/source/probe/probe-repository/packages/core/src/applicability.ts:5) |
| `pnpm --filter @probe/core generate:schemas` y `diff -qr` | Código 0 en ambos comandos. La copia temporal generó 16 archivos y el cotejo con los 16 archivos del árbol de trabajo produjo salida vacía y **0 bytes de deriva**. |
| `pnpm -r typecheck` | Código 0 en `core`, `pipeline` y `site`, sin errores ni avisos. |
| `pnpm test` | Código 0, 30 tests aprobados en 7 archivos, sin errores ni avisos. |
| `pnpm probe validate --verify-originals` | Código 0, `ok: true`, `errors: []` y `warnings: []`. Revisó 3 fuentes, 3 árboles, 1.935 páginas, 2.905 figuras, 298 tablas, 141 unidades Markdown, 61 registros técnicos y 20 consultas. Los tres PDF originales tenían modo `0444`. |
| Parseo recursivo con Node y YAML | 7.228 JSON, 31 JSONL con 8.125 filas, 10 YAML y 1.193 Markdown, de los que 1.175 tenían frontmatter YAML. Cero errores de parseo y cero claves o valores exactamente iguales a `human_verified`. |

### Requisito 3 y M-01 — Reserva de la verificación humana

El barrido abarcó `overrides/`, `knowledge/`, `corpus/`, `reports/`, `projects/` y `workspace/exports/`. Se recorrieron todas las claves y valores de los objetos parseados, incluidas las listas y los mapas `totalsBy*`, y los campos `validationStatus`, `verificationStatus`, `reviewStatus` y `legibilityReview`. Las cinco menciones en datos estructurados aparecen una vez cada una en `methodologyNote`, `visualInspectionNotes`, `criticalGaps`, `recommendations` y `correctionReason`. El cuerpo de la documentación, que incluye la regla en el README de overrides, se leyó como prosa. Los dos estados históricos de la tabla de Capacitación de la página física 4 siguen en `agent_reviewed`. [Política](/home/victor/source/probe/probe-repository/AGENTS.md:30) · [Metodología](/home/victor/source/probe/probe-repository/reports/quality-evaluation.json:4) · [Inspección visual](/home/victor/source/probe/probe-repository/reports/quality-evaluation.json:2810) · [Hallazgos y recomendaciones](/home/victor/source/probe/probe-repository/reports/quality-evaluation.json:3462) · [Razón de corrección](/home/victor/source/probe/probe-repository/overrides/ford-training-es/tables/tbl_ford-training-es_p0004-01.override.json:40) · [Política de overrides](/home/victor/source/probe/probe-repository/overrides/README.md:12)

Las pruebas aisladas llamaron a `runValidation`, la función que ejecuta `pnpm probe validate`. Los controles con `verificationStatus: "human_verified"` y sin override con firma devolvieron `ok: false`, con un error específico por cada página, tabla, figura y unidad Markdown. Al introducir firmas sintéticas que no correspondían a los registros, cada prueba devolvió `ok: true`, `errors: []` y `warnings: []`. [Comando](/home/victor/source/probe/probe-repository/packages/pipeline/src/cli/index.ts:276) · [Registro de firmas](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:318)

| Registro sin firma que le corresponda | Prueba que devolvió `ok: true` | Comprobación omitida |
| --- | --- | --- |
| Página y tabla de Capacitación, PDF 4 | Sus campos `overrideApplied` apuntaron a un override sintético con `reviewerType: "human"` y `validationStatus: "human_verified"` destinado a la tabla `tbl:ford-training-es:p0005-01`. | El validador acepta la ruta registrada sin cotejar el tipo ni el identificador de destino con la ficha. [Página y tabla](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:367) |
| Figura de Capacitación, PDF 4 | Se colocó el mismo override de la tabla del PDF 5 en la ruta esperada para la figura del PDF 4. | La ruta esperada basta aunque el archivo declare otro `targetKind` y otro `targetId`. [Figura](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:398) |
| Unidad Markdown `kb:diagnostics:obd1-codes-and-dlc-interfaces` | El override sintético declaró `targetId` igual al ID de la unidad y `targetKind: "table"`. | La comprobación coteja el ID y omite el tipo de destino. [Markdown](/home/victor/source/probe/probe-repository/packages/pipeline/src/validation/index.ts:419) |

Para cerrar M-01, la validación debe vincular la firma al tipo y al identificador del objeto que declara el estado reservado. Los resultados limpios del árbol actual acreditan el estado de los datos examinados.

## Evidencia conservada de la Ronda 2

Las tablas de este apartado y los cotejos de artefactos conservan las comprobaciones del informe previo. La muestra visual histórica se contrastó con las fichas disponibles. Para los tamaños aparentes se usó ext4, el mismo tipo de sistema de archivos del repositorio.

### Comandos ejecutados en la Ronda 2

| Comando o inspección | Resultado observado |
| --- | --- |
| `pnpm --filter @probe/core generate:schemas` | Código 0. Generó los 16 esquemas. Los cinco que incluyen las enumeraciones de aplicabilidad contienen `Ford / Mazda` y `Probe / MX-6 / 626`. [Enumeraciones](/home/victor/source/probe/probe-repository/packages/core/src/applicability.ts:5) |
| `git diff --exit-code schemas/` y `diff -qr` | Código 0 y salida vacía contra la instantánea del árbol de trabajo en la copia temporal. Los 16 archivos regenerados coinciden byte a byte con los existentes. En el repositorio original, el comando Git devuelve 1 por los cinco esquemas con modificaciones ya presentes en el árbol de trabajo respecto del índice Git. |
| `pnpm -r typecheck` | Código 0 en `core`, `pipeline` y `site`. |
| `pnpm test` | Código 0. 30 tests en 7 archivos. |
| `pnpm probe validate --verify-originals` | Código 0, `ok: true`, `errors: []`, `warnings: []`. Revisó 3 fuentes, 3 árboles, 1.935 páginas, 2.905 figuras, 298 tablas, 141 unidades Markdown, 61 registros técnicos y 20 consultas. Los tres PDF originales tienen modo `0444`. |
| `pnpm probe chunk` | Código 0. Generó 859 chunks de 141 unidades. El informe JSON coincide con el existente al excluir `generatedAt`. |
| `pnpm probe eval-queries` | Código 0. El JSON regenerado coincide con el existente al excluir `generatedAt` y `durationMs`. Una segunda ejecución con etiquetas esperadas modificadas conservó las 60 listas ordenadas de IDs top-5. |
| `pnpm probe export --profile public --out-dir <temporal>` | Código 0. Exportó 15 documentos y secciones, 16 chunks, 61 registros técnicos y 31 Markdown. Los recuentos de páginas, figuras, tablas y archivos multimedia fueron cero. |
| `PROBE_PROFILE=public pnpm --filter @probe/site prepare:content` y `PROBE_PROFILE=public pnpm --filter @probe/site build` | Código 0 en ambos. El staging partió con 43 archivos de overrides del perfil privado. Astro generó 29 HTML y Pagefind detectó los 29. El build publicó 132 archivos. |
| `pnpm exec tsx`, `rg --hidden --no-ignore`, `find` y `du -sb` | Se comprobaron los seis chunks, la tabla GFM y el procedimiento sintéticos, la precisión de variante, el alcance de publicación, los estados de revisión y los tamaños aparentes. |

## Matriz de los 14 requisitos

| N.º | Requisito | Estado y evidencia |
| --- | --- | --- |
| 1 | Contratos Zod y JSON Schema | **Cumple.** La regeneración aislada de la Ronda 9 confirmó 0 bytes de deriva en los 16 esquemas. El diff de Ronda 3 contra `552159e` recoge las cinco actualizaciones de enumeraciones pendientes del Commit 4. |
| 2 | Tipos, pruebas e integridad de originales | **Cumple.** En Ronda 9 pasaron el typecheck de las tres áreas, 35 tests en 7 archivos y la validación de originales con cero errores y avisos. |
| 3 | Separación de estados y reserva de la verificación humana | **Cumple.** 0 asignaciones en el árbol auditado y 51/51 resultados esperados en el validador. OCR no escribe ni conserva estados humanos revocados en sus dos ramas, con o sin checkpoint. Los checkpoints reales de `552159e` se invalidan sin `--force` y se degradan la página, la sección y el chunk, y también la figura y la tabla. M-01. [Etiqueta de aprobación](/home/victor/source/probe/probe-repository/packages/pipeline/src/shared.ts:690) · [OCR](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:223) |
| 4 | Overrides trazables, revisión cruzada e invalidación incremental | **Cumple.** Se mantienen trazables 93 overrides en 72 páginas, con 57 de página y 36 de tabla. Los 44 cross-checks son 37 `agreed` y 7 `amended`. OCR, conversión y figuras reprocesan exactamente un elemento ante cada revocación, incluidos los checkpoints heredados con hash idéntico. La pasada siguiente reutiliza la caché. Los 1.883 checkpoints reales de figuras se reutilizan íntegros. [Hash de OCR](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:141) · [Conversión](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:342) · [Figuras](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:496) |
| 5 | Preservación de discrepancias e ilegibilidad | **Cumple.** Seis objetos de discrepancia en el índice técnico. Cuatro overrides de página con `unresolved_illegible` que coinciden con sus fichas. Se conservan las erratas literales y las atribuciones del informe. M-03, N-01. |
| 6 | Diez dominios y separación por motor, año y modelo | **Cumple.** 61 registros en diez dominios. Coinciden los seis chunks y el registro OBD-II acota el alcance por modelo. M-02. |
| 7 | Separación de índices y rutas entre perfiles | **Cumple.** Cinco JSONL generales y diez técnicos comprobados en cada superficie pública. B-01. |
| 8 | Evidencia enlazada y privacidad | **Cumple.** Las 88 referencias privadas se excluyen. Se conservan las 79 entradas de procedencia bibliográfica del origen en los 61 registros. B-01. |
| 9 | Tablas Markdown y pasos indivisibles | **Cumple en los casos auditados.** La tabla GFM de 35 filas, incluida la fila sin separador, queda en un chunk. El paso largo conserva sus 14 subpasos indentados. M-04. |
| 10 | Distribución y coste de los chunks | **Cumple.** 842 de 859 chunks entre 500 y 2.000 tokens, 17 por debajo y 0 por encima. Mediana 1.601 y máximo 1.987. Distribución por capa de 843 de corpus, 14 de conocimiento y 2 de proyecto. Se encontraron 9.680 archivos con enlace duro en cada uno de `workspace/exports/private/` y `site/public/` del repositorio original. [Distribución](/home/victor/source/probe/probe-repository/reports/chunk-distribution.json:1) |
| 11 | Calibración y falsos negativos | **Cumple.** Las 45 páginas etiquetadas dan 7 TP, 0 FP, 3 FN y 35 TN. Precisión 100 %, recall 70 % y F1 0,8235. De las 40 figuras de la muestra, 31 conservan su ID y 30 coinciden con la clase esperada. N-02. [Muestra](/home/victor/source/probe/probe-repository/reports/table-and-figure-coverage-audit.json:3641) |
| 12 | Comparativa reproducible de 20 consultas sin etiquetas en el ranking | **Cumple.** Las 60 listas top-5 son idénticas tras cambiar `expectedDomains` y `applicabilityTarget` en las 20 consultas. M-05. |
| 13 | Controles de frontera y precisión por variante | **Cumple en los casos auditados.** Los tres contraejemplos regresaron `false`. Se comprobó exclusividad en modelo, motor, mercado y transmisión, y solapamiento de años. M-06. |
| 14 | Consistencia de documentación, cifras y procedimientos | **Cumple.** Coinciden las métricas de variante y los tamaños aparentes pedidos. La documentación de la auditoría histórica de páginas en blanco coincide con las fichas actuales. M-06, N-02, N-03. |

## Estado de los diez hallazgos

| ID | Estado | Evidencia |
| --- | --- | --- |
| B-01 | **Cerrado** | El origen contiene 83 referencias a `overrides/` y 5 a `corpus/`, todas `private_only` y repartidas entre 48 rutas únicas. Los dos exports públicos, el staging y el build conservan los 61 registros y su procedencia. En los cuatro se comprobó la ausencia de las rutas privadas y de referencias a ellas en los JSONL. El HTML técnico contiene 61 atribuciones y cero enlaces a dichas rutas. [Filtro](/home/victor/source/probe/probe-repository/packages/pipeline/src/technical-index/index.ts:141) · [Staging](/home/victor/source/probe/probe-repository/site/scripts/prepare-content.ts:116) · [CI](/home/victor/source/probe/probe-repository/.github/workflows/ci.yml:69) |
| M-01 | **Cerrado** | En la Ronda 9 no se reprodujo ninguno de los tres incumplimientos de la Ronda 8. OCR deja `auto_extracted` / `unverified` bajo un duplicado en otra fuente o una disputa anidada, con o sin checkpoint, en la rama OCR y en la rama en blanco. Los checkpoints reales de `552159e` se invalidan sin `--force` en conversión y figuras. La validación final devuelve solo `Duplicate overrideId` en conversión y `ok: true` en figuras. El validador supera 51/51 casos y la integración con chunks reprocesa y degrada cada variante de duplicado. [OCR](/home/victor/source/probe/probe-repository/packages/pipeline/src/ocr/index.ts:358) · [Conversión](/home/victor/source/probe/probe-repository/packages/pipeline/src/conversion/index.ts:345) · [Figuras](/home/victor/source/probe/probe-repository/packages/pipeline/src/figures/index.ts:546) |
| M-02 | **Cerrado** | El registro `tech:obd1_dtc:dtc-p0552-p0760-obd2-cont` tiene `Ford / Mazda`, `Probe / MX-6 / 626` y 1996–2001. Su nota distingue Probe/MX-6 de 1996–1997 y 626 de 1996–2001. Los seis chunks regenerados y almacenados coinciden en todos sus campos de aplicabilidad. El refinamiento conserva Ford Probe y KL-DE en la prueba con negación y el identificador de circuito 626. [OBD-II](/home/victor/source/probe/probe-repository/knowledge/_technical-index/obd1_dtc.yaml:565) · [Refinamiento](/home/victor/source/probe/probe-repository/packages/pipeline/src/chunking/index.ts:382) |
| M-03 | **Cerrado** | El índice conserva `0.0098 to 0.0026` en la holgura V6 (PDF 92) y `3.3250 to 3.261` en el diámetro del pistón V6 (PDF 93), con notas de errata. Ambos literales constan en el OCR correspondiente. El diff del override de p. 92 confirma que se retiró la conjetura de un valor de reemplazo. La cifra `0.00098` se leyó en el OCR de p. 91, en la sección de cuatro cilindros. [Override](/home/victor/source/probe/probe-repository/overrides/haynes/pages/p0092.override.json:31) · [Holgura](/home/victor/source/probe/probe-repository/knowledge/_technical-index/mechanical_tolerance.yaml:87) · [Pistón](/home/victor/source/probe/probe-repository/knowledge/_technical-index/mechanical_tolerance.yaml:148) |
| M-04 | **Cerrado** | Una tabla sin barras exteriores con 35 filas y `Single cell row 18 without pipe` en la fila 18 ocupó un único chunk de 2.861 tokens estimados, con `containsTable: true` y el texto tabular íntegro. `remark-gfm` leyó una tabla, cabecera más 35 filas, antes y después de `chunkUnit`. Un procedimiento de dos pasos produjo dos chunks. El primer paso, de 2.862 tokens, conservó los 14 subpasos numerados indentados. [Detección](/home/victor/source/probe/probe-repository/packages/pipeline/src/chunking/index.ts:113) · [Pasos](/home/victor/source/probe/probe-repository/packages/pipeline/src/chunking/index.ts:265) |
| M-05 | **Cerrado** | BM25 recibe el texto de consulta, el corte y el refuerzo técnico. Sustituir dominio esperado, años y motor en las 20 consultas conservó las 60 listas top-5. [Ranking y métricas](/home/victor/source/probe/probe-repository/packages/pipeline/src/query-eval/index.ts:329) |
| M-06 | **Cerrado** | `isVariantClean` devolvió `false` para Ford Probe ante Mazda 626 exclusivo, 626 ante MX-6 exclusivo y Europe con incertidumbre ante una consulta de frontera USDM. Pasaron los 24 casos directos de exclusividad, solapamiento y controles positivos. La incertidumbre interviene en `boundaryHonest`, que requiere un primer resultado marcado, al menos un acierto en el top-3 y banderas en todos esos aciertos. El roadmap da el valor híbrido y el informe consolidado los tres valores. Ambos usan «coincidencia estática de metadatos de variante». [Variante](/home/victor/source/probe/probe-repository/packages/pipeline/src/query-eval/index.ts:224) · [Frontera](/home/victor/source/probe/probe-repository/packages/pipeline/src/query-eval/index.ts:346) · [Roadmap](/home/victor/source/probe/probe-repository/docs/roadmap.md:40) · [Métricas](/home/victor/source/probe/probe-repository/reports/phase3-quality-storage-and-performance.md:210) |
| N-01 | **Cerrado** | La ficha y el override de PDF 60 registran folio 57, como el informe multiagente. El mismo informe atribuye 89–117 Nm a Ford Taller, PDF 544, folio `03-01B-101`. Coinciden la ficha y el OCR de esa página. [Informe multiagente](/home/victor/source/probe/probe-repository/reports/multiagent-review-report.md:69) · [Ficha 60](/home/victor/source/probe/probe-repository/corpus/ford-training-es/pages/p0060.json:5) · [OCR 544](/home/victor/source/probe/probe-repository/corpus/ford-workshop-es/raw/p0544.ocr.txt:56) |
| N-02 | **Cerrado** | Se recontaron las 52 fichas `blank_or_divider`. Las 52 pertenecen a Ford Taller, son impares, tienen `textLength === 0` y registran `blank_duplex`. El informe histórico registra 0 falsos negativos de 10 en su muestra visual. [Muestra histórica](/home/victor/source/probe/probe-repository/reports/false-negatives-audit.json:5) · [Roadmap](/home/victor/source/probe/probe-repository/docs/roadmap.md:37) |
| N-03 | **Cerrado** | El export público existente y el regenerado miden **308.453 B (301,22 KiB)** aparentes, con 49 archivos y 512 KiB asignados. Solo difieren en `generatedAt` del manifiesto técnico. El build público temporal mide **2.391.499 B (2,28 MiB)** aparentes, con **29 HTML y 132 archivos**. Ambas cifras coinciden exactamente con los dos documentos. El `site/dist/` del repositorio contiene el build privado, de 2.736.064.309 B aparentes, 159 HTML y 11.151 archivos. [Guía](/home/victor/source/probe/probe-repository/docs/storage-and-deployment.md:34) · [Informe consolidado](/home/victor/source/probe/probe-repository/reports/phase3-quality-storage-and-performance.md:32) |

## Cotejos de artefactos

### Perfil público

En el export público existente, el export regenerado, el staging y el build temporales, los JSONL generales contienen 15 filas de sección, 16 de chunk y 0 de figuras, tablas y páginas. Los diez JSONL técnicos contienen 61 filas en cada superficie y sus 61 campos `provenance` coinciden con el origen YAML. Se obtuvieron cero coincidencias de `private_only` y de rutas `corpus/` y `overrides/` en esos índices. Las cuatro superficies carecen de `manuals/`, `md/manuals/`, `md/chunks/manuals/`, `media/corpus/` y `overrides/`.

### Aplicabilidad de los seis chunks

| Chunk | Aplicabilidad observada en el índice privado y en la regeneración |
| --- | --- |
| [sec-03-03a:002](/home/victor/source/probe/probe-repository/workspace/exports/private/index/chunks.jsonl:262) | Ford Probe, FS-DE 2.0L I4, 1993–1994. |
| [sec-03-03b:004](/home/victor/source/probe/probe-repository/workspace/exports/private/index/chunks.jsonl:273) | Ford Probe, KL-DE 2.5L V6, 1993–1994. El texto incluye la cláusula «ni especifica equivalencias Mazda 626/MX-6». Una prueba directa adicional con esa cláusula y «circuito 626» conservó Ford Probe y KL-DE. |
| [sec-03-03b:007](/home/victor/source/probe/probe-repository/workspace/exports/private/index/chunks.jsonl:276) | Ford Probe, KL-DE 2.5L V6, 1993–1994. |
| [ch12…:014](/home/victor/source/probe/probe-repository/workspace/exports/private/index/chunks.jsonl:761) | Ford / Mazda, Probe / MX-6 / 626, 1993–1997. La nota comparativa remite a encabezados internos. El cuerpo distingue 24.12a/b de Probe y 24.12c de Mazda 626. |
| [ch12…:017](/home/victor/source/probe/probe-repository/workspace/exports/private/index/chunks.jsonl:764) | Conserva 1993–1997. La leyenda del módulo de airbag incluye «on 1995 and later» y «on earlier models». |
| [ch2c…:002](/home/victor/source/probe/probe-repository/workspace/exports/private/index/chunks.jsonl:808) | Ford / Mazda, Probe / MX-6 / 626, 1993–2001. La nota distingue las especificaciones generales de las filas «1998 and later only», acotadas al Mazda 626 1998–2001 de Haynes. |

### Benchmark reproducido

| Modo | Hit@1 / @3 / @5 | MRR@5 | KeywordRecall@3 | VariantPrecision@3 | BoundaryHonestyRate | Media de tokens top-3 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `sections` | 75 % / 90 % / 100 % | 0,8417 | 86,33 % | 48,3 % | 50 % | 30.666 |
| `chunks` | 90 % / 90 % / 90 % | 0,9000 | 75,25 % | 61,7 % | 100 % | 3.421 |
| `hybrid_technical_plus_chunks` | 100 % / 100 % / 100 % | 1,0000 | 99,17 % | 66,7 % | 100 % | 1.109 |

El benchmark usa 20 consultas, 141 secciones, 859 chunks y 61 registros técnicos. En los controles de frontera, q19 pasa en los tres modos y q20 pasa en chunks e híbrido. En el híbrido, el primer resultado de q19 es el registro del microtexto ilegible de la Fig. 60. El primero de q20 es el protocolo que documenta la ausencia de la tabla EVTM USDM. [Benchmark](/home/victor/source/probe/probe-repository/benchmarks/queries-v1.json:381) · [Resultados](/home/victor/source/probe/probe-repository/reports/query-evaluation.json:1)
