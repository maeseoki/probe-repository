# Evaluación Empírica de Recuperación Automotriz (24 Consultas — `benchmarks/queries-holdout-v2.json`)

- Generado: `2026-12-03T20:07:51.411Z`
- Unidades indexadas: **141** secciones completas | **859** semantic chunks | **61** registros técnicos estructurados
- Consultas evaluadas: **24**

## Comparativa agregada (Secciones vs Chunks vs Híbrido Índice Técnico + Chunks)

| Modo | Hit@1 | Hit@3 | Hit@5 | MRR@5 | KeywordRecall@3 | VariantPrecision@3 (estricto) | CompatibleVariant@3 | Honestidad frontera | Tokens medios Top-3 | Latencia (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sections` | 91.7% | 95.8% | 95.8% | 0.938 | 82.2% | 38.9% | 87.5% | 83.3% | 52595 | 409.1 |
| `chunks` | 70.8% | 91.7% | 95.8% | 0.809 | 66.4% | 41.7% | 93.1% | 83.3% | 3622 | 60.34 |
| `hybrid_technical_plus_chunks` | 83.3% | 87.5% | 91.7% | 0.865 | 73.3% | 54.2% | 90.3% | 66.7% | 2236 | 56.51 |

## Detalle por consulta (`hybrid_technical_plus_chunks` vs `chunks` vs `sections`)

| ID | Hit@1 (Sec / Chk / Hyb) | KeywordRecall@3 (Sec / Chk / Hyb) | CompatibleVariant@3 (Hyb) | Top-1 Híbrido | Tokens Top-3 (Sec -> Hyb) |
| :--- | :---: | :---: | :---: | :--- | :---: |
| `q21-ambiguous-spark-plugs-and-base-timing` | ✓ / ✗ / ✗ | 20.0% / 20.0% / 20.0% | 100.0% | `chk:ignition:distributor-and-ignition-timing:001` | 11065 -> 3461 |
| `q22-ambiguous-ac-refrigerant-and-capacity` | ✓ / ✓ / ✓ | 100.0% / 60.0% / 60.0% | 100.0% | `chk:haynes:ch03-chapter-3-cooling-heating-and-air-conditioning-systems:009` | 68521 -> 4705 |
| `q23-ambiguous-compression-and-oil-pressure` | ✓ / ✓ / ✓ | 66.7% / 66.7% / 100.0% | 100.0% | `tech:mechanical_tolerance:klde-v6-general-compression-oilpressure` | 93046 -> 749 |
| `q24-ambiguous-obd-dlc-self-test-jumper` | ✓ / ✗ / ✓ | 100.0% / 100.0% / 60.0% | 100.0% | `tech:diagnostic_connector:dlc-ford-eu-1993-star` | 34084 -> 3413 |
| `q25-ambiguous-transaxle-lubricant-and-capacity` | ✓ / ✓ / ✓ | 33.3% / 33.3% / 33.3% | 100.0% | `tech:fluid_capacity:transmission-power-steering-mercon` | 46179 -> 3530 |
| `q26-ambiguous-main-and-rod-bearing-torques` | ✓ / ✗ / ✓ | 100.0% / 20.0% / 100.0% | 100.0% | `tech:tightening_torque:klde-main-rod-bolts-haynes-2c4` | 66796 -> 475 |
| `q27-variant-fsde-vs-klde-bore-journals-bottom-end` | ✗ / ✓ / ✓ | 80.0% / 80.0% / 100.0% | 66.7% | `tech:mechanical_tolerance:fs20-i4-general-specs-and-clearances` | 67945 -> 633 |
| `q28-variant-1993-vs-1994-4cyl-at-cd4e-vs-4eat` | ✓ / ✓ / ✗ | 100.0% / 66.7% / 0.0% | 100.0% | `tech:diagnostic_connector:dlc-haynes-eeciv-4cyl-at` | 28706 -> 568 |
| `q29-variant-5mt-vs-4at-starting-circuit-switches` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:relay_fuse:main-fuses-starting-charging-1993-1997` | 25747 -> 2628 |
| `q30-variant-europe-vs-usdm-rear-brakes` | ✓ / ✗ / ✗ | 100.0% / 0.0% / 0.0% | 100.0% | `chk:electrical:wiring-diagrams-and-interior-fuse-box:001` | 8405 -> 1285 |
| `q31-variant-probe-vs-626-1998-charging-fuses` | ✓ / ✓ / ✓ | 50.0% / 33.3% / 100.0% | 66.7% | `tech:relay_fuse:charging-fuses-1998-plus-mazda-626` | 55025 -> 688 |
| `q32-variant-probe-hydraulic-lifters-vs-1998-626-valve-clearance` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 40.0% | 33.3% | `tech:mechanical_tolerance:fs20-i4-general-specs-and-clearances` | 93046 -> 931 |
| `q33-discrepancy-srs-step-a4-resistance-vs-10v` | ✓ / ✓ / ✓ | 80.0% / 40.0% / 80.0% | 100.0% | `tech:component_ref:srs-step-a4-self-contradiction-p0261` | 85532 -> 2544 |
| `q34-discrepancy-g25mr-oil-mercon-vs-gl4-gl5` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `tech:fluid_capacity:transmission-power-steering-mercon` | 39858 -> 1569 |
| `q35-discrepancy-klde-oil-spec-capacity-and-timing-eu-vs-us` | ✓ / ✗ / ✓ | 42.9% / 0.0% / 71.4% | 100.0% | `tech:fluid_capacity:klde-engine-oil-spec-and-capacities` | 12961 -> 936 |
| `q36-override-body-width-1773-vs-1373-ocr` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `chk:body:index:001` | 11035 -> 1730 |
| `q37-override-door-lock-pl8-pl10-voltage-correction` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `chk:ford-workshop-es:sec-01-14:003` | 61924 -> 3792 |
| `q38-override-srs-sensor-fig76-vs-fig78-erratum` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `chk:ford-training-es:05-diagnostico-obd1-y-transmision:005` | 74093 -> 2580 |
| `q39-boundary-1996-1997-pats-transponder-programming` | ✗ / ✗ / ✗ | 33.3% / 33.3% / 33.3% | 100.0% | `tech:relay_fuse:main-fuses-starting-charging-1993-1997` | 67541 -> 1611 |
| `q40-boundary-1g-1989-1992-f2t-turbo-boost-solenoid` | ✓ / ✗ / ✓ | 66.7% / 100.0% / 100.0% | 0.0% | `chk:cooling:coolants-and-thermal-specs:001` | 13635 -> 1949 |
| `q41-boundary-1996-obd2-mode02-freeze-frame-pids` | ✓ / ✓ / ✓ | 100.0% / 80.0% / 100.0% | 100.0% | `tech:obd1_dtc:dtc-p0552-p0760-obd2-cont` | 64073 -> 3351 |
| `q42-boundary-cd4e-valve-body-hydraulic-pressures` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `chk:haynes:ch7b-chapter-7-part-b-automatic-transaxle:002` | 70786 -> 3771 |
| `q43-boundary-srs-14b056-internal-pcb-and-p0247-label` | ✓ / ✓ / ✓ | 100.0% / 60.0% / 60.0% | 100.0% | `chk:ford-workshop-es:sec-01-20b-part-2:004` | 87821 -> 2072 |
| `q44-boundary-haynes-8-2-damaged-scan-gray-band` | ✓ / ✓ / ✓ | 100.0% / 100.0% / 100.0% | 100.0% | `chk:haynes:ch08-chapter-8-clutch-and-driveaxles:001` | 74457 -> 4701 |
