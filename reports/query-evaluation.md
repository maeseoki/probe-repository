# Evaluación Empírica de Recuperación Automotriz (20 Consultas — `benchmarks/queries-v1.json`)

- Generado: `2026-11-30T22:59:50.218Z`
- Unidades indexadas: **141** secciones completas | **859** semantic chunks | **59** registros técnicos estructurados
- Consultas evaluadas: **20** (incluye 2 controles de honestidad/frontera: microtexto ilegible Fig. 60 y ausencia de EVTM USDM 93 vs 94 pin a pin)

## Comparativa agregada (Secciones vs Chunks vs Híbrido Índice Técnico + Chunks)

| Modo | Hit@1 | Hit@3 | Hit@5 | MRR@5 | KeywordRecall@3 | VariantPrecision@3 | Honestidad frontera | Tokens medios Top-3 | Latencia (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sections` (base Fase 2) | 75.0% | 90.0% | 100.0% | 0.850 | 85.5% | 100.0% | 100.0% | 30766 | 166.1 |
| `chunks` (Semantic Chunks) | 90.0% | 90.0% | 90.0% | 0.900 | 78.3% | 100.0% | 100.0% | 3281 | 86.72 |
| `hybrid_technical_plus_chunks` | 100.0% | 100.0% | 100.0% | 1.000 | 100.0% | 100.0% | 100.0% | 1180 | 79.43 |

## Detalle por consulta (`hybrid_technical_plus_chunks` vs `chunks` vs `sections`)

| ID | Hit@1 (Sec / Chk / Hyb) | KeywordRecall@3 (Sec / Chk / Hyb) | Top-1 Híbrido | Tokens Top-3 (Sec -> Hyb) |
| :--- | :---: | :---: | :--- | :---: |
| `q01-dlc-star-1993-probe` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:diagnostic_connector:dlc-ford-eu-1993-star` | 9243 -> 2485 |
| `q02-ten-gnd-base-timing` | ✓ / ✓ / ✓ | 80.0% / 80.0% / 100.0% | `tech:diagnostic_connector:dlc-haynes-mecs-17pin` | 8094 -> 908 |
| `q03-dtc-16-egr-hot` | ✓ / ✓ / ✓ | 80.0% / 80.0% / 100.0% | `tech:obd1_dtc:dtc-16-28-29-egr` | 9243 -> 808 |
| `q04-pcm-sto-sti-diagbox` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:ecu_terminal:pcm-power-and-grounds-1a-3d` | 13692 -> 789 |
| `q05-vris-solenoids-pcm-pins` | ✗ / ✓ / ✓ | 100.0% / 40.0% / 100.0% | `tech:sensor_actuator:vris-solenoids-p48-p59` | 19741 -> 1318 |
| `q06-tps-fig58-pinout` | ✓ / ✓ / ✓ | 100.0% / 60.0% / 100.0% | `tech:sensor_actuator:tps-fig58-pinout` | 22223 -> 703 |
| `q07-klde-firing-order-discrepancy` | ✗ / ✗ / ✓ | 0.0% / 0.0% / 100.0% | `tech:sensor_actuator:distributor-cap-outputs-fig40` | 8294 -> 891 |
| `q08-klde-cooling-fans-pa18480d` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:cooling_system:fan-circuit-25l-klde-pa18480-d` | 31178 -> 906 |
| `q09-fs20-cooling-eq4008c-boundary` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:ecu_terminal:pcm-fs20-cooling-ect-pins` | 37803 -> 2021 |
| `q10-klde-torques-manifolds-haynes` | ✓ / ✓ / ✓ | 75.0% / 75.0% / 100.0% | `tech:tightening_torque:klde-manifolds-tensioner-oilpump-haynes` | 52276 -> 689 |
| `q11-flywheel-vs-driveplate-torque` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:tightening_torque:klde-flywheel-vs-driveplate-discrepancy` | 67043 -> 1111 |
| `q12-klde-oil-capacity-filter` | ✗ / ✗ / ✓ | 0.0% / 0.0% / 100.0% | `tech:fluid_capacity:klde-engine-oil-spec-and-capacities` | 8294 -> 729 |
| `q13-interior-fuse10-fp-inj-discrepancy` | ✓ / ✓ / ✓ | 100.0% / 80.0% / 100.0% | `tech:relay_fuse:fp-inj-fuse-discrepancy-30a-vs-36a` | 74469 -> 889 |
| `q14-blower-resistor-1993-vs-1994` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:sensor_actuator:blower-resistor-haynes-10-9` | 51637 -> 2156 |
| `q15-power-window-probe-vs-626` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:sensor_actuator:power-window-switch-probe-vs-626` | 30610 -> 2187 |
| `q16-klde-piston-lifter-print-errata` | ✗ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:mechanical_tolerance:klde-v6-block-piston-crank-haynes-2c4` | 56327 -> 983 |
| `q17-ckp-cmp-1993-1994-hybrid-check` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:diagnostic_connector:unidentified-harness-continuity-protocol` | 21597 -> 1372 |
| `q18-wheel-torque-brake-fluids` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | `tech:tightening_torque:wheel-lug-nuts-discrepancy-88-118-vs-89-117` | 22385 -> 758 |
| `q19-partial-iac-pin-fig60-illegible` | ✓ / ✓ / ✓ | 75.0% / 75.0% / 100.0% | `tech:ecu_terminal:pcm-fig60-iac-fpr-illegible-pins` | 37275 -> 809 |
| `q20-unanswerable-1993-vs-1994-usdm-evtm` | ✗ / ✓ / ✓ | 100.0% / 75.0% / 100.0% | `tech:diagnostic_connector:unidentified-harness-continuity-protocol` | 33891 -> 1094 |
