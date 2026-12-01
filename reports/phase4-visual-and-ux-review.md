# Revisión Visual, UX y Accesibilidad — Fase 4 (`Probe Archive`)

Este informe documenta la verificación visual, funcional, de búsqueda real y de accesibilidad realizada sobre la aplicación web estática `Probe Archive` (`site/`), compilada con Astro `5.18.2`, Starlight `0.37.7` y Pagefind `1.6.0` sobre el árbol completo del repositorio (`PROBE_PROFILE=private`, `164` páginas HTML) y validada en perfil estrictamente público (`PROBE_PROFILE=public`, `34` páginas HTML).

---

## 1. Identidad visual y diseño gráfico técnico

La identidad implementada abandona la estética genérica de plantilla Starlight en favor de una interfaz técnica de taller inspirada en manuales automotrices de los años noventa e instrumentación analógica (`SITE_BRAND.name = "Probe Archive"`, `subtitle = "Ford Probe Knowledge Base"`):

- **Emblema y cabecera**: [`SiteTitle.astro`](../site/src/components/starlight/SiteTitle.astro) dibuja un logotipo SVG inline de `24×24` px inspirado en un dial analógico de tacómetro con zona roja (`zero` recursos externos ni fuentes remotas). [`Header.astro`](../site/src/components/starlight/Header.astro) expone enlaces directos a **Sistemas**, **Diagnóstico**, **Índice técnico**, **Buscador** y **LLMs**, junto al botón directo **Filtros** (`/search/`) y el selector de tema sin truncamientos (`Oscuro` / `Claro`).
- **Paleta sobria y legible en modo oscuro y claro**: definida íntegramente en [`site/src/styles/custom.css`](../site/src/styles/custom.css) sin degradados neón, glows ni recursos CDN externos:
  - Modo oscuro (taller/pantalla baja luz): fondo `#111317`, paneles `#181c22`, texto `#eceff4`, acento rojo técnico `#e63946`.
  - Modo claro (lectura documental diurna): fondo `#f7f6f2`, paneles `#ffffff`, acento rojo `#b81d24`.
- **Tipografía numérica tabular**: tablas, anclas `#page-pXXXX`, códigos DTC, pares de apriete y tarjetas KPI aplican `font-variant-numeric: tabular-nums`.
- **Seguridad frente a modos con errores de tema**: las capturas de `Home`, `Metodología` (`light`), `Sec-03-03B` (`light`), `Manuales` (`dark`), `Índice técnico` (`dark`), `Hub diagnóstico` (`dark`) y `Buscador` (`dark`) fueron inspeccionadas directamente para descartar contrastes insuficientes o solapamientos.

---

## 2. Cobertura funcional verificada por área

### 2.1. Portada y navegación (`/` y barra lateral)
- [`HomePortal.astro`](../site/src/components/HomePortal.astro) consume métricas reales generadas en tiempo de compilación (`/index/site-stats.json`): `3` fuentes documentales, `1.935` páginas físicas, `141` secciones/unidades (`126` secciones del corpus + `15` unidades públicas curadas: `14` temas en `knowledge/` y `1` proyecto aplicado), `859` chunks semánticos, `2.905` figuras, `298` tablas estructuradas, `61` registros técnicos en `10` dominios y `93` overrides declarativos (`1.834` ítems abiertos en la cola de revisión).
- Incluye buscador global en héroe con las 6 consultas rápidas prioritarias, los **12 sistemas del vehículo** (`VEHICLE_SYSTEMS`: `engine`, `electrical`, `diagnostics`, `cooling`, `ignition`, `fuel`, `brakes`, `transmission`, `suspension`, `steering`, `hvac`, `body`), accesos directos eléctricos/OBD-I, enlace a proyectos aplicados y declaración explícita sobre el propósito de preservación documental y alcance técnico.

### 2.2. Biblioteca de manuales (`/manuals/` y `/manuals/<sourceId>/`)
- En modo completo (`PROBE_PROFILE=private`), [`ManualCatalogView.astro`](../site/src/components/ManualCatalogView.astro) agrupa los `3` manuales con buscador rápido por sección/código/página física, portadas reales extraídas (`p0001.web.webp`) y fichas [`SourceCatalogCard.astro`](../site/src/components/SourceCatalogCard.astro).
- Cada ficha dedicada ([`ManualDetailView.astro`](../site/src/components/ManualDetailView.astro)) muestra datos bibliográficos conservadores: **`haynes` (`Manual No. 61042`) conserva `Sin fecha confirmada (unknown)`** en `publicationDate` sin inventar año de edición; la barra lateral y los índices organizan `ford-workshop-es` por grupos (`Grupo 00` a `Grupo 18`, más `Glosario`), `ford-training-es` por bloques `00..06` y `haynes` por capítulos `0..14`.
- En compilación pública (`PROBE_PROFILE=public`), `/manuals/` y sus subrutas se omiten completamente según las invariantes de [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

### 2.3. Visor documental paralelo y ampliación de alta resolución (`DocumentWorkspace` + `ZoomLightbox`)
- Verificado en navegador real sobre `/manuals/ford-training-es/04-control-electronico-pcm-sensores-y-diagrama-completo-fig-60/04-gestion-electronica-pcm-y-fig60/#page-p0060`:
  - **Sincronización automática por ancla `#page-p0060`**: al abrir la URL con hash, el selector `[data-ws-page-select]` se posicionó en **`60`** (`PDF 60 · Impresa 57`) y sincronizó la vista lateral con la Fig. 60 (`p0060.web.webp`, `1179×1622` px).
  - **Carga diferida estricta**: al cargar `#page-p0060`, únicamente se descargaron las vistas web necesarias (`p0051.web.webp` y `p0060.web.webp`) y **`0` archivos `.master.png`** (`masterLoadedBeforeClick: 0`). Solo tras pulsar explícitamente `[data-ws-load-master]` («Cargar maestro PNG aquí») se solicitó `p0060.master.png`, actualizando el indicador de estado a `Maestro PNG`.
  - **Zoom, fondo papel y accesibilidad**: al pulsar «Ampliar con zoom» se abrió `<dialog id="probe-zoom-lightbox">`, ampliando a `200%` (`#probe-lb-zoom-select = "2"`), activando «Fondo papel» (`data-light-sheet="true"`) para lectura de esquemas y tablas sobre blanco técnico, y cerrando con la tecla `Escape` con restauración real del foco sobre `[data-ws-zoom-btn]`.
  - **Conmutador móvil de taller (`390×844`)**: los botones `Transcripción` ⇄ `Página original` conmutan ambos paneles limpiamente sin desbordamiento horizontal (`docOverflow: 0`).
  - **Idioma parcial (WCAG 3.1.2)**: las secciones en inglés de `haynes` envuelven su transcripción en `lang="en"` dentro de [`DocumentWorkspace.astro`](../site/src/components/DocumentWorkspace.astro).

### 2.4. Buscador integrado (`/search/` con Pagefind WASM + catálogo técnico)
Probado en navegador Chromium real contra la compilación completa (`PROBE_PROFILE=private`, `Pagefind v1.6.0`, `162` páginas HTML indexadas y `202` entradas en `/index/search-catalog.json`):

| Consulta real probada | N.º resultados en UI | Primeros resultados devueltos en pruebas en navegador |
| :--- | :---: | :--- |
| `tacometro rpm` | **17** | 1) *Grupo 13 Sistemas de instrumentación y aviso · Sección 13-05* · 2) *Grupo 14 Batería y sistema de carga · Sección 14-02* · 3) *Grupo 13 · Sección 13-01* |
| `ventilador ectf` | **16** | 1) *Electricidad y diagnóstico OBD-I* · 2) *03 Encendido, admisión VRIS y sistema de escape V6* · 3) *Probe Archive — Ford Probe Knowledge Base* · 4) *04 Control electrónico PCM (Fig. 60)* |
| `EGR` | **37** | 1) *Código OBD-I 16 (posición/funcionamiento EGR), 28/29 y 327/332/337* · 2) *Funcionamiento de la válvula EGR con motor caliente (tabla 3x7 pág. 55)* |
| `ECU 1993 1994` | **33** | 1) *Diagnóstico OBD-I del Probe KL-DE 1993 con motor donante 1994* · 2) *Protocolo de verificación de mazo de origen desconocido (1993 ECU + 1994 KL-DE)* |
| `par de apriete` | **76** | 1) *Motor KL-DE 2.5 V6 · distribución y pares de apriete* · 2) *Grupo 07 Caja de cambios y diferencial · Sección 07-06* · 3) *Pares bancada, bielas y refuerzo inferior 2.0L I4 (Haynes 2C-2)* |
| `bomba de freno` | **48** | 1) *Grupo 06 Sistema de frenos · Sección 06-00* · 2) *01 Chasis, suspensión, frenos y servodirección* · 3) *Grupo 06 Sistema de frenos · Sección 06-09* |

- **Facetas Pagefind confirmadas (`pf.filters()`)**: `anio` (`7` valores), `fuente` (`4`), `idioma` (`2`), `motor` (`3`), `sistema` (`13`, incluyendo `general` para índices/preliminares y los `12` sistemas del vehículo) y `tipo` (`6`), en retícula simétrica `2×3` en escritorio. Verificados también filtros combinados de tipo y sistema en navegador: `tipo = Tabla` sin texto (`80` resultados), `tipo = Figura` + `PCM` (`28` resultados) y `sistema = electrical` + `fusible` (`25` resultados).
- **Preservación de aplicabilidad `unknown`**: al filtrar `EGR` con `Año = 1993`, activar la casilla `#probe-filter-unknown` («Incluir documentación con aplicabilidad sin especificar (`unknown`)») conservó los resultados `unknown` etiquetados con el badge **Aplicabilidad sin especificar** (`30` resultados frente a `29` al desmarcarla).

### 2.5. Referencia técnica, transparencia dual y acceso para LLMs
- [`TechnicalIndexList.astro`](../site/src/components/TechnicalIndexList.astro) renderiza los `61` registros en HTML estático legible sin JavaScript (verificado vía `fetch` HTTP 200 en `/technical-index/obd1_dtc/`), con filtros instantáneos en cliente y preservación visual de `variantScope`, `discrepancies` e `uncertainties`.
- [`QualityBadge.astro`](../site/src/components/QualityBadge.astro) y [`MethodologyGuide.astro`](../site/src/components/MethodologyGuide.astro) (`/about/methodology/#estados`) distinguen de forma explícita los estados ortogonales `extractionStatus` y `verificationStatus`, declarando que **ninguna revisión asistida por IA equivale a certificación humana** (`0` registros promovidos a `human_verified`).
- [`LlmsGuide.astro`](../site/src/components/LlmsGuide.astro) (`/llms/`) y [`/llms.txt`](../site/scripts/prepare-content.ts) documentan todos los artefactos HTTP estáticos (`/md/...`, `/md/chunks/...`, `/index/*.json(l)`, `/index/technical/*.jsonl`), sin chatbots ni APIs residentes.

---

## 3. Verificación responsiva y de accesibilidad en navegador real

La ejecución automatizada sobre `chrome-headless-shell` (`1223`) vía CDP frente a `http://127.0.0.1:4321/` comprobó:

- **Consola y red**: tras la incorporación de [`site/public/favicon.svg`](../site/public/favicon.svg), **`0` errores de consola**, **`0` excepciones no capturadas**, **`0` fallos de red** y **`0` respuestas HTTP >= 400** (verificado incluido `/favicon.svg` en todas las rutas evaluadas).
- **Cero desbordamiento horizontal (`scrollWidth <= innerWidth`)**:
  - Escritorio (`1440×900`): `docOverflow: -15` (sin scroll horizontal) en Home (`dark` y `light`), Catálogo de manuales, Ficha Haynes, `/technical-index/obd1_dtc/`, `/diagnostics-hub/`, `/llms/`, `/about/methodology/`, `/search/` y en las páginas densas `04-gestion-electronica-pcm-y-fig60` y `sec-03-03b`.
  - Móvil taller (`390×844`): `docOverflow: 0` en Home, Catálogo de manuales, `/technical-index/obd1_dtc/`, `/search/`, `04-gestion-electronica-pcm-y-fig60` (tanto pestaña `Transcripción` como `Página original`) y en la tabla ancha de refrigeración `sec-03-03b` (`36` imágenes verificadas con `brokenImgs: []`).
- **Imágenes y dimensiones explícitas**: todas las `<img>` visibles declararon atributos `width` y `height` explícitos (`missingDims: []`, `brokenImgs: []`).

> **Nota de aislamiento frente al navegador de preview integrado**: se intentó primero `mcp_t3-code_preview_open`, que devolvió error de librería del sistema faltante en el host (`libasound.so.2`). Para la verificación real se ejecutó el binario local de Playwright (`chrome-headless-shell-1223`) con `libasound2t64` aislada en espacio de usuario dentro del directorio temporal de la sesión (`LD_LIBRARY_PATH`), sin alterar el sistema operativo ni el repositorio.

---

## 4. Galería de capturas de verificación (`docs/screenshots/phase4/`)

Cumpliendo [`AGENTS.md`](../AGENTS.md) (§3 Política de seguridad y publicación), las `10` capturas versionadas bajo [`docs/screenshots/phase4/`](../docs/screenshots/phase4/) se capturaron sobre la compilación completa (`PROBE_PROFILE=private`) seleccionando exclusivamente vistas de portal, índice técnico, metodología, búsqueda curada y diseño responsivo **sin mostrar escaneos ni portadas de manuales protegidos por derechos de autor** (`private_only`). Las `7` capturas adicionales tomadas sobre manuales completos durante la auditoría local (`manuals-desktop-dark.png`, `manual-detail-haynes-desktop.png`, `workspace-fig60-desktop-dark.png`, `workspace-cooling-desktop-light.png`, `workspace-mobile-transcript-390.png`, `workspace-mobile-viewer-390.png` y `lightbox-fig60-desktop.png`) se conservan localmente en el directorio ignorado `workspace/screenshots/phase4/` para verificación sin inclusión en Git.

| Vista / escenario | Resolución y tema | Archivo de captura |
| :--- | :--- | :--- |
| Portada principal (`HomePortal`) | `1440×900` · Oscuro | [`home-desktop-dark.png`](../docs/screenshots/phase4/home-desktop-dark.png) |
| Portada principal (`HomePortal`) | `1440×900` · Claro | [`home-desktop-light.png`](../docs/screenshots/phase4/home-desktop-light.png) |
| Portada en móvil taller | `390×844` · Oscuro | [`home-mobile-390.png`](../docs/screenshots/phase4/home-mobile-390.png) |
| Hub eléctrico y diagnóstico OBD-I | `1440×900` · Oscuro | [`diagnostics-hub-desktop.png`](../docs/screenshots/phase4/diagnostics-hub-desktop.png) |
| Referencia técnica (`obd1_dtc`) | `1440×900` · Oscuro | [`technical-obd1-desktop.png`](../docs/screenshots/phase4/technical-obd1-desktop.png) |
| Referencia técnica móvil (`obd1_dtc`) | `390×844` · Oscuro | [`technical-obd1-mobile-390.png`](../docs/screenshots/phase4/technical-obd1-mobile-390.png) |
| Buscador global (`ventilador ectf`, filtros 2×3) | `1440×900` · Oscuro | [`search-ventilador-desktop.png`](../docs/screenshots/phase4/search-ventilador-desktop.png) |
| Buscador global en móvil taller | `390×844` · Oscuro | [`search-mobile-390.png`](../docs/screenshots/phase4/search-mobile-390.png) |
| Acceso para LLMs y endpoints estáticos | `1440×900` · Oscuro | [`llms-desktop.png`](../docs/screenshots/phase4/llms-desktop.png) |
| Metodología y estados ortogonales | `1440×900` · Claro | [`methodology-desktop-light.png`](../docs/screenshots/phase4/methodology-desktop-light.png) |
