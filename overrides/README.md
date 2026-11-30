# Declarative Overrides (`overrides/`)

Este directorio versiona **correcciones declarativas y trazables** sobre páginas, tablas, figuras, secciones y especificaciones del corpus privado (`corpus/`), sin mutar nunca los PDFs originales ni mezclar contenido privado de copyright en Git de forma desestructurada.

## Contrato canónico

Todo archivo `*.override.json` dentro de `overrides/<sourceId>/{pages,tables,figures,specs}/` debe validar contra [`schemas/v1/declarative-override.schema.json`](../schemas/v1/declarative-override.schema.json) (`DeclarativeOverrideSchema`):

- **`overrideId` / `targetKind` / `targetId` / `sourceId` / `physicalPage`**
- **`reviewer`**: autor real (`reviewerType`: `"human" | "multimodal_agent" | "pipeline_heuristic"`), modelo o rol y marca temporal.
- **`crossCheck`** *(opcional)*: segunda opinión independiente para alcanzar `multi_agent_cross_checked`.
- **`validationStatus`**: `"unverified" | "agent_reviewed" | "multi_agent_cross_checked" | "disputed" | "human_verified" | "unresolved_illegible"`.
  - **Regla inmutable**: el estado `"human_verified"` queda reservado **exclusivamente** para revisiones con `reviewer.reviewerType === "human"` (o `crossCheck.reviewerType === "human"`). Ningún agente o LLM puede emitir `"human_verified"`.
- **`visualEvidence`**: rutas verificables a activos visuales (`.master.png`, `.web.webp`, figuras).
- **`originalExtractedContent`** y **`correctedContent`**: antes y después estructurados, más `correctionReason` y `pendingUncertainties`.
- **`suppress`**: cuando es `true` en un override de figura o tabla, suprime falsos positivos del índice y conversión sin editar el código del detector.

## Política de invalidación de caché

`figures`, `convert` y `ocr` incorporan en su `inputHash` el digest SHA-256 de todos los archivos `*.override.json` aplicables a la página/fuente. Al editar o añadir un override, basta ejecutar `pnpm probe figures --resume && pnpm probe convert --resume` sin necesidad de `--force`.
