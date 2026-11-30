# `sources/originals/` — Documentos fuente originales (inmutables)

Este directorio contiene los documentos PDF originales utilizados como fuentes primarias del proyecto.

## Reglas de custodia e inmutabilidad

1. **Solo lectura (`chmod 0444`)**: Todo archivo PDF depositado en este directorio debe protegerse con permisos `0444` para evitar modificaciones accidentales.
2. **Integridad por SHA-256**: Cada archivo debe estar registrado en [`../registry.yaml`](../registry.yaml) con su `sha256`, `sizeBytes`, `pageCount` y `publicationStatus` exactos.
3. **Excluido de Git**: Los binarios PDF están excluidos mediante [`.gitignore`](../../.gitignore) para evitar inflar el repositorio y no redistribuir material protegido por derechos de autor.

## Inventario esperado

| `sourceId` | Archivo | Tamaño (bytes) | Páginas | Estado |
| :--- | :--- | ---: | ---: | :--- |
| `ford-training-es` | `Capacitacion oficial ford probe 24.pdf` | 18,616,543 | 99 | `private_only` |
| `ford-workshop-es` | `MANUAL DE TALLER OFICIAL FORD PROBE EN ESPAÑOL.pdf` | 457,126,854 | 1,493 | `private_only` |
| `haynes` | `haynes_ford_probe__mazda_mx6_9.pdf` | 137,042,234 | 343 | `private_only` |

Para incorporar una nueva fuente, sigue el procedimiento descrito en [`AGENTS.md`](../../AGENTS.md).
