# Rendimiento, Despliegue Estático y Limitaciones — Fase 4 (`Probe Archive`)

Este informe recoge las mediciones reales de compilación, peso de bundles JavaScript/CSS, tamaño de índices Pagefind/JSON, estrategia de carga de medios, portabilidad estática (`site/dist/`) y limitaciones técnicas conocidas tras completar la Fase 4.

---

## 1. Perfiles de compilación y huella de disco medida

| Perfil de compilación | Páginas HTML | Archivos en `site/dist/` | Tamaño total lógico en `site/dist/` | Mayor archivo en `site/dist/` | Cumple límite `< 25 MiB` por archivo (Cloudflare Pages) |
| :--- | :---: | :---: | :---: | :--- | :---: |
| **`PROBE_PROFILE=public`** | `34` | `155` | `3.714.109 B` (`3,54 MiB`) | `index/search-catalog.json` (`192.124 B`) | **Sí** |
| **`PROBE_PROFILE=private` + `PUBLIC_MEDIA_BASE_URL` (R2)** | `164` | `1.491` | `88.988.953 B` (`84,87 MiB`) | `manuals/.../sec-03-01b/index.html` (`2.403.901 B`) | **Sí** |
| **`PROBE_PROFILE=private` completo local (con `media/`)** | `164` | `11.171` (`9.680` medios) | `2.746.691.914 B` (`2,56 GiB`) | Activos multimedia bajo `site/dist/media/` (`2.659.650.645 B`) | No aplica (medios locales; separar a R2 para Pages) |

- **Tiempo de compilación medido**:
  - `PROBE_PROFILE=public pnpm --filter @probe/site build`: **`6,50 s`–`7,18 s`** (`astro build`; indexación Pagefind sobre `34` páginas en `84 ms`).
  - Limpieza + `PROBE_PROFILE=private pnpm --filter @probe/site build`: **`1m5,607s`** reales totales (`astro build`: `58,69 s` copiando los `9.680` archivos multimedia de `site/public/media/` a `site/dist/media/` e indexando `164` páginas HTML en `1,15 s` con Pagefind).
  - `PROBE_PROFILE=private PUBLIC_MEDIA_BASE_URL="..." pnpm --filter @probe/site build`: **`39,21 s`** (`astro build`).
- **Portabilidad e independencia de `site/dist/`**:
  - Archivos con enlaces duros (`find site/dist -type f -links +1 | wc -l`): **`0`**. Aunque `prepare-content.ts` enlaza en disco dentro de `site/public/media/` para ahorrar E/S local intermedia, `astro build` emite archivos regulares independientes dentro de `site/dist/`.
  - Rutas absolutas del entorno local (`rg -l "/home/victor" site/dist | wc -l`): **`0`**.
- **Invariantes de privacidad en `PROBE_PROFILE=public`**:
  - Ausencia verificada de `site/dist/media/corpus/`, `site/dist/md/manuals/`, `site/dist/md/chunks/manuals/`, `site/dist/manuals/` y `site/dist/overrides/`.
  - `site/dist/llms.txt` declara `Perfil activo: public`, `site/dist/index/pages.jsonl` tiene `0` bytes útiles, y los archivos JSON/JSONL (`/index/*.json(l)`, `/index/technical/*.jsonl`, `search-catalog.json`, `page-routes.json`, `site-stats.json`) contienen `0` entradas `private_only`, `corpus/` u `overrides/`.

---

## 2. Huella de JavaScript, CSS e índices de búsqueda

La suma de todos los bundles generados en `site/dist/_astro/` en la compilación completa es de apenas **`273.046 B` (`266,6 KiB`)** sin compresión entre todos los scripts y hojas de estilo:

| Artefacto en `site/dist/_astro/` | Tamaño sin comprimir | Tamaño gzip (reportado por Vite) | Alcance / carga |
| :--- | :---: | :---: | :--- |
| `ui-core.*.js` | `97.570 B` | `28,23 kB` | Núcleo estándar de interfaz Astro/Starlight |
| `SearchExplorer.*.js` | `16.447 B` | `6,39 kB` | Cargado solo en `/search/` |
| `ZoomLightbox.*.js` | `8.284 B` | `2,99 kB` | Visor modal con zoom/pan/hoja clara (singleton en footer) |
| `DocumentWorkspace.*.js` | `6.685 B` | `2,46 kB` | Cargado solo en páginas con visor paralelo de secciones |
| `Search.*.js` + `page.*.js` + TOC + ExpressiveCode JS | `10.179 B` | `~4,76 kB` | Scripts auxiliares de búsqueda rápida e índice |
| `index.*.css` + estilos scoped + `print.*.css` + `ec.*.css` | `133.881 B` | `~25+ kB` | Hojas locales (`0` CSS/fuentes externas) |

- **Índice Pagefind estático (`site/dist/pagefind/`)**: **`242` archivos**, **`4.521.912 B` (`4,31 MiB`)** totales particionados en chunks WASM por rango léxico (`162` páginas indexadas en español bajo `version: "1.6.0"`, excluyendo `/search/` y `/404.html`), de modo que cada consulta solo descarga el diccionario y los fragmentos necesarios bajo demanda.
- **Catálogo ligero de metadatos (`/index/search-catalog.json`)**: **`443.465 B` (`433,1 KiB`)** en compilación completa para `202` ítems (`141` secciones + `61` registros técnicos) y **`192.124 B` (`187,6 KiB`)** en perfil `public` (`76` ítems), evitando cargar nunca `sections.jsonl`, `chunks.jsonl` ni cuerpos Markdown completos en memoria del navegador.

---

## 3. Carga diferida de escaneos, CLS y despliegue Pages + R2

- **Imágenes activas y CLS**: todas las miniaturas, portadas, figuras embebidas y paneles de página original incluyen atributos explícitos `width` y `height` (además de `aspect-ratio`, `loading="lazy"` y `decoding="async"`).
- **Descarga bajo demanda de maestros `.master.png`**: confirmado mediante `performance.getEntriesByType('resource')` en navegador Chromium sobre `04-gestion-electronica-pcm-y-fig60/#page-p0060`: inicialmente se cargó solo la vista WebP necesaria (`0` archivos `.master.png`), descargando `p0060.master.png` exclusivamente al pulsar «Cargar maestro PNG aquí» o «Cargar maestro sin pérdida» en el lightbox.
- **Reescritura `PUBLIC_MEDIA_BASE_URL` para Cloudflare R2**: validada con `PUBLIC_MEDIA_BASE_URL="https://media.probe-kb.example"`:
  - Omite la creación de `site/public/media/` y `site/dist/media/`, reduciendo `site/dist/` de `2,56 GiB` a **`84,87 MiB`** (`1.491` archivos, todos `< 25 MiB`), conservando `/overrides/` al compilar en `private`, compatible con **Cloudflare Pages**, **Vercel** (salida estática), **GitHub Pages** (`PROBE_PROFILE=public`) y cualquier servidor HTTP estático.
  - Reescribe todas las referencias `/media/...` en HTML, MDX, `/md/...`, `/md/chunks/...`, `/index/{sections,chunks,figures,tables,pages}.jsonl` y `llms.txt` hacia `${PUBLIC_MEDIA_BASE_URL}/media/...` (mientras `/index/technical/*.jsonl` conserva las rutas canónicas relativas al repositorio bajo `corpus/` y `overrides/` para trazabilidad).

---

## 4. Limitaciones honestas conocidas

1. **Verificación humana pendiente del corpus (`0` `human_verified`)**: aunque existen `93` overrides declarativos verificados mediante inspección visual multimodal con IA (`41` `multi_agent_cross_checked`, `48` `agent_reviewed`, `4` `unresolved_illegible`), el corpus conserva **`1.834` ítems abiertos** en [`reports/review-queue.jsonl`](../reports/review-queue.jsonl) y **`0` registros certificados como `human_verified`** conforme a [`AGENTS.md`](../AGENTS.md).
2. **Calidad de OCR e ilustraciones complejas**: esquemas eléctricos de grano fino (como la Fig. 60 a 50,4 % OCR o tramas densas del manual de taller) y tablas sin rejilla clara requieren contraste visual en el visor paralelo / maestro PNG sin pérdida para lectura definitiva de pines o cotas críticas.
3. **Metadatos editoriales no confirmados**: el manual [`haynes`](../sources/registry.yaml) mantiene `publicationDate: "unknown"` porque la página legal original `0-2` fue omitida en el PDF de origen; numerosas unidades de conocimiento/proyecto conservan campos `unknown` en años, transmisiones o mercados.
4. **Búsqueda estática sin backend semántico**: al operar 100 % sin servidores ni vectores externos, el buscador depende de concordancia léxica normalizada en catálogo y segmentación por palabras de Pagefind (sin lematización morfológica avanzada ni corrección ortográfica difusa compleja para términos abreviados inéditos), si bien responde las consultas operativas de taller probadas con alta pertinencia.
5. **Requisitos de vista previa en hosts WSL2 mínimos**: el visor embebido interno del IDE (`preview_open`) requiere `libasound.so.2` instalada en el sistema; cuando esa librería de sistema no está presente, la compilación estática y la vista previa HTTP estándar (`pnpm site:preview`) funcionan normalmente en cualquier navegador de escritorio/móvil.
