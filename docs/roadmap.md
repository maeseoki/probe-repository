# Hoja de Ruta (`docs/roadmap.md`)

Plan evolutivo por fases para la preservación, curación y aplicación práctica del conocimiento técnico del Ford Probe. Consulta [`AGENTS.md`](../AGENTS.md) para las reglas de rigor y [`architecture.md`](./architecture.md) para el diseño técnico.

---

## Fase 1 — Piloto actual (Infraestructura y validación base)

**Objetivo**: Establecer el monorepo reproducible, los contratos de datos y el flujo completo sobre un subconjunto piloto.

- Monorepo `pnpm` con `@probe/core`, `@probe/pipeline` y `@probe/site`.
- Contratos Zod v3.24 y generación automática de `schemas/v1/*.schema.json`.
- Adaptadores nativos (`qpdf`, `poppler-utils`, `tesseract-ocr`, `sharp`) con bootstrap local en `workspace/.tools/sysroot/` y diagnóstico via `pnpm probe doctor`.
- Registro maestro inicial en [`sources/registry.yaml`](../sources/registry.yaml) para los 3 PDFs originales.
- Sitio estático Astro 5 + Starlight + Pagefind con separación `PROBE_PROFILE=public`, exportación `/md/...`, `/index/*.json(l)`, `/llms.txt` y pipeline de CI en GitHub Actions.

---

## Fase 2 — Ingesta completa de los 3 manuales

**Objetivo**: Procesar integralmente el corpus privado en `corpus/` con trazabilidad página a página y checkpoints reanudables.

1. **`ford-training-es`** (`Capacitacion oficial ford probe 24.pdf`, 99 páginas, ES): inspección visual de portada, segmentación, OCR y extracción de diagramas.
2. **`ford-workshop-es`** (`MANUAL DE TALLER OFICIAL FORD PROBE EN ESPAÑOL.pdf`, 1,493 páginas a 600 DPI 1-bit CCITTFax, ES): ingesta por lotes con control de memoria, detección de capítulos y preservación sin pérdida de esquemas eléctricos.
3. **`haynes`** (`haynes_ford_probe__mazda_mx6_9.pdf`, 343 páginas, EN): ingesta completa, normalización de MediaBox sintético (`1200x1600 pt`) y vinculación de figuras.

**Criterio de salida**: 100 % de páginas inventariadas, segmentadas y validadas contra `schemas/v1/`, con `printedPages` verificadas donde sea posible y discrepancias marcadas.

---

## Fase 3 — Curación tematica multi-fuente y diccionario técnico

**Objetivo**: Transformar las extracciones privadas en conocimiento público verificable dentro de [`knowledge/`](../knowledge/) (12 dominios).

- Síntesis multi-fuente cruzando manual oficial Ford (ES), capacitación (ES) y Haynes (EN) sin mezclar generaciones (1G/2G), motorizaciones ni mercados.
- **Diccionario técnico bilingüe ES/EN** y mapa de sinónimos (terminología Ford Europa vs Ford US / Mazda MX-6).
- **Catálogo unificado de códigos DTC** (OBD-I de 2 y 3 dígitos) con condiciones de disparo y procedimientos de verificación.
- Conciliación documentada de especificaciones (pares de apriete, tolerancias, capacidades) manteniendo `pending_review` o `disputed` ante cualquier divergencia no resuelta.

---

## Fase 4 — Hardware y diagnóstico OBD-I (`MECS` / `EEC-IV`)

**Objetivo**: Aplicar el conocimiento curado al diagnóstico real de vehículos en [`projects/obd1-diagnostics/`](../projects/obd1-diagnostics/).

- Documentación verificada de conectores de diagnóstico (DLC / `TEN` / `GND` / `FEN` en Mazda MECS y `STI` / `STO` en Ford EEC-IV), diferenciando estrictamente año, motor y mercado.
- Guías de lectura de códigos por destellos (LED / MIL / puenteo seguro) y protocolos de captura de señal.
- Integración con herramientas de hardware o analizadores lógicos de bajo nivel documentados con procedimientos reproducibles y seguros para la ECU.
