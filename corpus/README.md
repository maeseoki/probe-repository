# `corpus/` — Corpus privado extraído por fuente

Este directorio almacena la extracción fiel, página por página y sección por sección, de cada fuente documental registrada en [`sources/registry.yaml`](../sources/registry.yaml), manteniendo el **idioma original** de cada manual.

## Subdirectorios por fuente

- `ford-training-es/` — Extracción de `Capacitacion oficial ford probe 24.pdf` (ES)
- `ford-workshop-es/` — Extracción de `MANUAL DE TALLER OFICIAL FORD PROBE EN ESPAÑOL.pdf` (ES)
- `haynes/` — Extracción de `haynes_ford_probe__mazda_mx6_9.pdf` (EN)

## Privacidad y exclusión de Git

- Todo el contenido generado dentro de `corpus/*/` está marcado como `private_only` por defecto y **excluido de Git** en [`.gitignore`](../.gitignore).
- Los artefactos de `corpus/` nunca se publican en despliegues con `PROBE_PROFILE=public` (ver [`AGENTS.md`](../AGENTS.md) y [`docs/architecture.md`](../docs/architecture.md)).
- El conocimiento verificable, curado y publicable se sintetiza de forma independiente en [`knowledge/`](../knowledge/).
