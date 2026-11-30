# Manual Verification Overrides (`overrides/`)

Este directorio almacena **correcciones manuales verificadas visualmente** en archivos JSON ligeros versionados en Git, sin duplicar binarios pesados ni modificar los artefactos crudos en `corpus/*/raw/`.

## Estructura

- `overrides/<sourceId>/tables/<tableSlug>.override.json`: sustituye filas concretas o estado de revisión de una tabla tras cotejo visual con el máster/recorte.
- `overrides/<sourceId>/pages/pXXXX.override.json`: corrige número impreso, notas verificadas o estado de revisión de una página concreta.

## Reglas

1. Toda corrección debe indicar `verifiedBy`, `verifiedAt` y `evidencePageId` / `evidenceFigureId`.
2. El pipeline aplica estos overrides de forma determinista durante las etapas `figures` y `convert` y registra la ruta en el campo `overrideApplied`.
3. Al regenerar `corpus/` en cualquier máquina tras un `git clone`, las correcciones manuales se reaplican automáticamente.
