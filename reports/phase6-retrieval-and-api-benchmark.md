# Informe Técnico Fase 6: Auditoría del Motor de Recuperación, Precisión por Variante y Benchmark Empírico

- **Release auditada**: `20261202t153507z-complete-63007ed` (conservar íntegramente `workspace/releases/20261202t153507z-complete-63007ed/`)
- **Fecha de generación**: `2026-12-03`
- **Fuentes de verdad de medición**:
  - [`reports/query-evaluation.json`](./query-evaluation.json) y [`reports/query-evaluation.md`](./query-evaluation.md) (`benchmarks/queries-v1.json`, `20` consultas sin modificar)
  - [`reports/query-evaluation-holdout-v2.json`](./query-evaluation-holdout-v2.json) y [`reports/query-evaluation-holdout-v2.md`](./query-evaluation-holdout-v2.md) (`benchmarks/queries-holdout-v2.json`, `24` consultas independientes)
  - [`reports/phase6-api-benchmark.json`](./phase6-api-benchmark.json) (`pnpm exec tsx packages/api/scripts/benchmark-infra.ts`)

---

## 1. Auditoría de `hybrid_technical_plus_chunks` y Desacoplamiento en `@probe/retrieval`

### 1.1. Estado inicial antes de Fase 6
En la auditoría de [`packages/pipeline/src/query-eval/index.ts`](../packages/pipeline/src/query-eval/index.ts) previa a la refactorización:
- `LocalBm25Index`, `tokenize`, `buildSectionDocs`, `buildChunkDocs` y `buildTechnicalDocs` estaban acoplados dentro de `query-eval/` y reconstruían los `859` chunks desde disco (`corpus/`, `knowledge/`, `projects/`) en cada ejecución.
- La búsqueda lineal recorría los `920` documentos completos (`859` chunks + `61` registros técnicos) en cada consulta.
- No existía expansión terminológica bilingüe ES↔EN de automoción ni precomputación de índice invertido separable entre build-time y runtime.

### 1.2. Diagnóstico del `66,7 %` en `VariantPrecision@3`
Al inspeccionar los resultados por consulta del reporte previo de `queries-v1.json`, se verificaron **tres causas estructurales** (y no un problema de cobertura):
1. **Regla exclusiva estricta en `isVariantClean()`**: la métrica original exige que un documento asignado a `["KL-DE 2.5L V6", "FS-DE 2.0L I4"]` o `"Probe / MX-6"` o `transmissions: ["unknown"]` marque `false` incluso cuando el código/procedimiento es compartido legítimamente entre ambas motorizaciones (por ejemplo `dtc-16-28-29-egr` en `q03` o `wheel-lug-nuts-discrepancy` en `q18`, o fichas comparativas volante `5MT` vs plato conductor `4AT` en `q11`).
2. **Mismo multiplicador a documentos paraguas y específicos**: la implementación previa aplicaba `* 1.18` tanto a documentos multi-motor como a documentos exclusivos de un solo motor y no evaluaba modelo, rango de años, transmisión ni mercado ni infería variantes estándar (`Probe GT` ↔ `KL-DE 2.5L V6`, `Probe Base/SE/GL` ↔ `FS-DE 2.0L I4`).
3. **Ausencia de compatibilidad graduada y preservación explícita de `unknown`**: al evaluar consultas con restricciones de año, transmisión o modelo Mazda `626` (`1998–2001`), el motor anterior dependía solo de términos literales BM25.

### 1.3. Diseño extraído en `@probe/retrieval` (`packages/retrieval/`)
Sin memorizar ni utilizar IDs ni reglas específicas del benchmark:
- [`tokenizer.ts`](../packages/retrieval/src/tokenizer.ts): normalización NFKD, unificación decimal `(\d),(\d) -> $1.$2`, preservación y desglose de códigos técnicos (`PA18480-D`, `EQ4008-C`, `KL-DE` ↔ `klde`).
- [`terminology.ts`](../packages/retrieval/src/terminology.ts): diccionario bilingüe general ES↔EN de ingeniería automotriz (`expandedTerms` ponderados al `0,36` para reforzar cobertura sin desplazar coincidencias literales exactas).
- [`applicability-matcher.ts`](../packages/retrieval/src/applicability-matcher.ts): clasificador determinista en 6 dimensiones (`model`, `generation`, `years`, `engines`, `transmissions`, `markets`) que produce `exact_exclusive`, `compatible_shared`, `unknown_applicability` o `incompatible`, priorizando documentos específicos frente a paraguas, penalizando contradicciones y manteniendo intacta la visibilidad de campos `"unknown"` (`unknownDimensions`).
- [`engine.ts`](../packages/retrieval/src/engine.ts) y [`service.ts`](../packages/retrieval/src/service.ts): índice invertido precalculado (`59.145` términos, `322.062` posteos) consumido de forma única tanto por `pnpm probe eval-queries` como por `@probe/api` (y futuro MCP de Fase 7). Los chunks filtran el mismo índice `hybrid` con DF/avgLen exacto de chunks sin duplicar `indices.chunks` en el artefacto JSON.

---

## 2. Resultados en Benchmark de Regresión (`benchmarks/queries-v1.json`, 20 consultas)

`benchmarks/queries-v1.json` se conserva **sin ningún cambio** (`git diff --exit-code benchmarks/queries-v1.json`).

| Modo | Hit@1 | Hit@3 | Hit@5 | MRR@5 | KeywordRecall@3 | VariantPrecision@3 (estricto) | CompatibleVariant@3 | Honestidad frontera | Tokens Top-3 | Latencia eval (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sections` | 80,0 % | 90,0 % | 100,0 % | 0,875 | 82,5 % | 51,7 % | 98,3 % | 100,0 % | 25.318 | 183,8 |
| `chunks` | 85,0 % | 90,0 % | 90,0 % | 0,875 | 75,3 % | 68,3 % | 98,3 % | 100,0 % | 3.320 | 52,38 |
| `hybrid_technical_plus_chunks` | **100,0 %** | **100,0 %** | **100,0 %** | **1,000** | **100,0 %** | **70,0 %** | **100,0 %** | **100,0 %** | **1.270** | **44,5** |

- `hybrid_technical_plus_chunks` mantiene **100,0 %** en `Hit@1`, `Hit@3`, `MRR@5` y `BoundaryHonesty`, sube `KeywordRecall@3` del **99,17 % -> 100,0 %**, mejora `VariantPrecision@3` estricto de **66,67 % -> 70,0 %**, alcanza **100,0 %** en `CompatibleVariant@3` (cero contaminación por variantes incompatibles en los 60 slots Top-3) y reduce el contexto medio un **95,0 %** frente a secciones completas (`1.270` vs `25.318` tokens).
- *Nota metodológica de evaluación ([`packages/pipeline/src/query-eval/index.ts`](../packages/pipeline/src/query-eval/index.ts))*: además de las etiquetas estructuradas, `chunkEntryToBuildableDoc` marca banderas auxiliares de frontera (`hasDiscrepancies`/`hasUncertainties`) al detectar `"discrepancia"`, `"unresolved_illegible"` o `"pending_review"` en el cuerpo Markdown; `Hit@k`, `MRR@5` y `VariantPrecision@3` excluyen de su denominador las consultas sin documentos esperados en corpus (`expectUnanswerableOrPartial` con `expectedPagesOrIds: []`), mientras que dichas consultas fuera de corpus se evalúan en `BoundaryHonesty` exigiendo `totalMatches === 0`, `topScore < 4,2` o marcado de frontera en todo el Top-3; finalmente, `CompatibleVariant@3` utiliza `assessApplicability` de `@probe/retrieval` como oráculo compartido de compatibilidad (presentado junto al `VariantPrecision@3` estricto clásico).

---

## 3. Evaluación Ciega en Conjunto Holdout Independiente (`benchmarks/queries-holdout-v2.json`, 24 consultas)

Redactado en una sesión aislada de diseño sin emplearse para ajustar pesos ni heurísticas de ranking del motor:
- **6** consultas ambiguas sin motor/año (`q21`–`q26`),
- **6** de discriminación de variantes incompatibles (`q27`–`q32`: `FS-DE` vs `KL-DE`, `1993` `4EAT` vs `1994+` `CD4E`, `5MT` vs `4AT`, `Europe` vs `US/Canada`, `Probe` vs `Mazda 626 1998+`),
- **6** de discrepancias reales y `overrides/` verificados visualmente (`q33`–`q38`),
- **6** de frontera documental / ilegibilidad parcial / ausencia fuera de corpus (`q39`–`q44`, `expectUnanswerableOrPartial: true`).

| Modo | Hit@1 | Hit@3 | Hit@5 | MRR@5 | KeywordRecall@3 | VariantPrecision@3 (estricto) | CompatibleVariant@3 | Honestidad frontera | Tokens Top-3 | Latencia eval (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sections` | **91,7 %** | **95,8 %** | **95,8 %** | **0,938** | **82,2 %** | 38,9 % | 87,5 % | **83,3 %** | 52.595 | 409,1 |
| `chunks` | 70,8 % | 91,7 % | **95,8 %** | 0,809 | 66,4 % | 41,7 % | **93,1 %** | **83,3 %** | 3.622 | 60,34 |
| `hybrid_technical_plus_chunks` | 83,3 % | 87,5 % | 91,7 % | 0,865 | 73,3 % | **54,2 %** | 90,3 % | 66,7 % | **2.236** | **56,51** |

### Lectura honesta de brechas observadas en el holdout ciego (sin sobreajuste post-hoc)
- **Compensación real entre `sections` y `hybrid` fuera de muestra**: frente al `100 %` saturado en `queries-v1.json`, en el conjunto holdout `sections` supera a `hybrid` en cobertura bruta y honestidad de frontera (`Hit@1 91,7 %` vs `83,3 %`, `KeywordRecall@3 82,2 %` vs `73,3 %`, `BoundaryHonesty 83,3 %` vs `66,7 %`), a costa de devolver **`52.595` tokens medios por Top-3 (`23,5×` más contexto que `2.236` tokens en `hybrid`)** y `409,1 ms` frente a `56,51 ms`. A su vez, `hybrid` mantiene la mejor precisión estricta de variante (`54,2 %`) y el mejor compromiso latencia/tokens.
- **Variantes mixtas / compuestas (`q28`, `q30`)**: en `q28` (`1993` `4EAT` vs `1994+` `CD4E` en `2.0L`), el título del registro técnico `tech:diagnostic_connector:dlc-haynes-eeciv-4cyl-at` coincide con `4cyl` y `AT` atrayendo el rango #1 frente al chunk narrativo específico del capítulo `7B` (que en modo `chunks` sí alcanza `Hit@1`). En `q30` (`Europe` vs `USDM` frenos traseros), la ausencia de traducción explícita `frenos traseros tambor disco` <-> `rear brakes drum disc` en términos simples provocó que chunks de diagramas eléctricos de puerta/ventana desplazaran a `sec-06-04`.
- **Honestidad frontera (`q39`, `q43`)**: en `q39` (inmovilizador PATS `1996–1997`, ausente del índice más allá de una mención de sección `13-11B`), un `TechnicalRecord` sobre fusibles principales de arranque (`1993–1997`) superó el umbral `4,2` por solapamiento en `starting`/`1996`/`1997` sin bandera de incertidumbre en esa ficha; y en `q43` (`sec-01-20b-part-2:004` + módulos SRS), `sec-01-20b-part-2` cubre el diagnóstico general antes del registro de override de página pág. 247. En contraste, `q40` (1G F2T turbo), `q41` (OBD-II Mode `$02`), `q42` (presiones internas CD4E) y `q44` (banda gris en escaneo Haynes `8-2`) alcanzaron **100 %** de honestidad en los tres modos.

---

## 4. Recuperación de Evidencias, Unidades, Estados y Consumo de CPU/Latencia API

Medición real registrada en [`reports/phase6-api-benchmark.json`](./phase6-api-benchmark.json) sobre el bundle completo de `20261202t153507z-complete-63007ed`:
- **CPU real por búsqueda (`100` consultas híbridas en memoria)**: media **`1,41 ms`**, `p50 = 0,833 ms`, `p95 = 4,743 ms`, `p99 = 6,398 ms`, máximo puntual **`21,38 ms`**.
- **Resolución verificada de URLs y activos (`tests/phase6-release-sync-and-regression.test.ts`)**: **100 %** de enlaces a sección (`https://probearchive.org/...`), ficheros `override` y pares WebP + PNG sin pérdida (`https://media.probearchive.org/...`) verificados contra `web-files.jsonl` y `media-objects.jsonl` de `20261202t153507z-complete-63007ed`.
- **Integridad de verificación**: `0` registros y `0` chunks promocionados a `human_verified`; `humanVerified` permanece estrictamente `false` en todas las respuestas recuperadas.
