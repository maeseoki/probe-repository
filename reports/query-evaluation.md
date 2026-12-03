# Evaluación Empírica de Recuperación Automotriz (20 Consultas — `benchmarks/queries-v1.json`)

- Generado: `2026-12-03T20:07:47.578Z`
- Unidades indexadas: **141** secciones completas | **859** semantic chunks | **61** registros técnicos estructurados
- Consultas evaluadas: **20**

## Comparativa agregada (Secciones vs Chunks vs Híbrido Índice Técnico + Chunks)

| Modo | Hit@1 | Hit@3 | Hit@5 | MRR@5 | KeywordRecall@3 | VariantPrecision@3 (estricto) | CompatibleVariant@3 | Honestidad frontera | Tokens medios Top-3 | Latencia (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sections` | 80.0% | 90.0% | 100.0% | 0.875 | 82.5% | 51.7% | 98.3% | 100.0% | 25318 | 183.8 |
| `chunks` | 85.0% | 90.0% | 90.0% | 0.875 | 75.3% | 68.3% | 98.3% | 100.0% | 3320 | 52.38 |
| `hybrid_technical_plus_chunks` | 100.0% | 100.0% | 100.0% | 1.000 | 100.0% | 70.0% | 100.0% | 100.0% | 1270 | 44.5 |

## Detalle por consulta (`hybrid_technical_plus_chunks` vs `chunks` vs `sections`)

| ID | Hit@1 (Sec / Chk / Hyb) | KeywordRecall@3 (Sec / Chk / Hyb) | CompatibleVariant@3 (Hyb) | Top-1 Híbrido | Tokens Top-3 (Sec -> Hyb) |
| :--- | :---: | :---: | :---: | :--- | :---: |
| `q01-dlc-star-1993-probe` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:diagnostic_connector:dlc-ford-eu-1993-star` | 15300 -> 2486 |
| `q02-ten-gnd-base-timing` | ✓ / ✓ / ✓ | 80.0% / 60.0% / 100.0% | 100.0% | `tech:sensor_actuator:distributor-cap-outputs-fig40` | 8094 -> 912 |
| `q03-dtc-16-egr-hot` | ✓ / ✓ / ✓ | 80.0% / 60.0% / 100.0% | 100.0% | `tech:obd1_dtc:dtc-16-28-29-egr` | 9243 -> 851 |
| `q04-pcm-sto-sti-diagbox` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:ecu_terminal:pcm-power-and-grounds-1a-3d` | 13692 -> 793 |
| `q05-vris-solenoids-pcm-pins` | ✗ / ✗ / ✓ | 60.0% / 40.0% / 100.0% | 100.0% | `tech:sensor_actuator:vris-solenoids-p48-p59` | 14107 -> 1319 |
| `q06-tps-fig58-pinout` | ✓ / ✓ / ✓ | 100.0% / 60.0% / 100.0% | 100.0% | `tech:obd1_dtc:dtc-12-121-tps` | 22223 -> 706 |
| `q07-klde-firing-order-discrepancy` | ✗ / ✗ / ✓ | 0.0% / 0.0% / 100.0% | 100.0% | `tech:sensor_actuator:distributor-cap-outputs-fig40` | 8294 -> 895 |
| `q08-klde-cooling-fans-pa18480d` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:cooling_system:fan-circuit-25l-klde-pa18480-d` | 31178 -> 2339 |
| `q09-fs20-cooling-eq4008c-boundary` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:ecu_terminal:pcm-fs20-cooling-ect-pins` | 37803 -> 623 |
| `q10-klde-torques-manifolds-haynes` | ✓ / ✓ / ✓ | 75.0% / 75.0% / 100.0% | 100.0% | `tech:tightening_torque:klde-manifolds-tensioner-oilpump-haynes` | 24365 -> 693 |
| `q11-flywheel-vs-driveplate-torque` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:tightening_torque:klde-flywheel-vs-driveplate-discrepancy` | 8294 -> 1114 |
| `q12-klde-oil-capacity-filter` | ✗ / ✗ / ✓ | 0.0% / 0.0% / 100.0% | 100.0% | `tech:fluid_capacity:klde-engine-oil-spec-and-capacities` | 8294 -> 734 |
| `q13-interior-fuse10-fp-inj-discrepancy` | ✓ / ✓ / ✓ | 100.0% / 80.0% / 100.0% | 100.0% | `tech:relay_fuse:fp-inj-fuse-discrepancy-30a-vs-36a` | 64993 -> 2218 |
| `q14-blower-resistor-1993-vs-1994` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:sensor_actuator:blower-resistor-haynes-10-9` | 51637 -> 2164 |
| `q15-power-window-probe-vs-626` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:sensor_actuator:power-window-switch-probe-vs-626` | 50719 -> 2149 |
| `q16-klde-piston-lifter-print-errata` | ✗ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:mechanical_tolerance:klde-v6-block-piston-crank-haynes-2c4` | 56327 -> 992 |
| `q17-ckp-cmp-1993-1994-hybrid-check` | ✓ / ✓ / ✓ | 80.0% / 80.0% / 100.0% | 100.0% | `tech:diagnostic_connector:unidentified-harness-continuity-protocol` | 8294 -> 1375 |
| `q18-wheel-torque-brake-fluids` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:tightening_torque:wheel-lug-nuts-discrepancy-88-118-vs-89-117` | 14030 -> 760 |
| `q19-partial-iac-pin-fig60-illegible` | ✓ / ✓ / ✓ | 75.0% / 75.0% / 100.0% | 100.0% | `tech:ecu_terminal:pcm-fig60-iac-fpr-illegible-pins` | 25573 -> 1183 |
| `q20-unanswerable-1993-vs-1994-usdm-evtm` | ✓ / ✓ / ✓ | 100.0% / 75.0% / 100.0% | 100.0% | `tech:diagnostic_connector:unidentified-harness-continuity-protocol` | 33891 -> 1096 |
