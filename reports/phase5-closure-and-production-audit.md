# Informe Final de Cierre de Fase 5 y Auditoría de Producción (`Probe Archive`)

**Fecha de auditoría:** 2026-12-03  
**Release en producción auditada:** `20261202t153507z-complete-63007ed` (commit de referencia `63007ed`)  
**Orígenes productivos:** Web [`https://probearchive.org`](https://probearchive.org) (Cloudflare Worker `probe-archive`, Static Assets) · Multimedia [`https://media.probearchive.org`](https://media.probearchive.org) (bucket R2 `probe-archive-media`)

Este documento recoge las comprobaciones reales ejecutadas sobre el despliegue en producción y el repositorio local, la corrección del fallo de GitHub Actions con `rclone 1.76.0`, la auditoría de gobernanza de publicación, el análisis operativo y de recuperación 3-2-1, y las decisiones pendientes que requieren confirmación del propietario. **No se ha ejecutado ningún nuevo despliegue ni modificación remota sobre Cloudflare, R2 o el historial publicado.**

---

## 1. Resumen ejecutivo del despliegue de Fase 5

La infraestructura de producción desplegada para `20261202t153507z-complete-63007ed` funciona de extremo a extremo con paridad integral respecto al manifiesto local verificable:

| Magnitud / Componente | Valor verificado (`release-manifest.json` + HTTP real) |
| :--- | :--- |
| **Perfil / Entorno declarado** | `complete` (`complete_edition`, `mediaVersioning: "content-hash"`) · `production-access` · `noindex` |
| **Herramientas de despliegue** | `Node v24.16.0` · `pnpm 11.5.1` · `Wrangler 4.169.1` · `rclone v1.76.0` |
| **Cobertura documental** | `3` fuentes (`ford-training-es`, `ford-workshop-es`, `haynes`), `1.935` páginas físicas, `141` secciones (`126` corpus + `14` conocimiento + `1` proyecto), `859` chunks semánticos |
| **Evidencias estructuradas** | `2.905` figuras, `298` tablas, `61` registros técnicos en `10` dominios (`6` discrepancias preservadas), `93` overrides aplicados |
| **Bundle web (`Workers Static Assets`)** | `164` páginas HTML (`163` + `404.html`), `1.003` archivos Markdown, `20` índices JSON/JSONL, **`1.495` archivos web (`90.012.643 B` / `85,84 MiB`)**, archivo mayor `index/figures.jsonl` (`2.450.968 B` / `2,34 MiB`) |
| **Uso de límites Cloudflare Workers Free** | `7,48 %` de `20.000` archivos · `9,35 %` de `25 MiB` por archivo (`26.214.400 B`) |
| **Objetos multimedia R2 (`probe-archive-media`)** | **`9.680` objetos** (`4.840` maestros PNG `1.576.935.103 B` + `4.840` WebP `1.082.715.542 B` = **`2.659.650.645 B`** / `2,48 GiB` / `2,660 GB` decimales) |
| **Reutilización multimedia R2 y coste actual** | `26,60 %` de los `10 GB-mes` gratuitos de R2; `0` objetos ausentes ni discrepancias de tamaño frente a `media-objects.jsonl` |
| **Promociones automáticas a `human_verified`** | **`0`** verificadas en todos los índices JSON/JSONL y HTML en producción |

---

## 2. Corrección de GitHub Actions (`run 46758172696`) e instalación verificada de `rclone 1.76.0`

### 2.1. Diagnóstico del fallo de CI y del paquete `1.60.1-DEV`

- En la ejecución remota [`actions/runs/46758172696`](https://github.com/maeseoki/probe-repository/actions/runs/46758172696) sobre `63007ed`, [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) instalaba únicamente herramientas de PDF/OCR/fuentes por `apt`, mientras `tests/phase5-release-and-deploy.test.ts` ejecutaba `rclone copy` e invocaciones de listado real, fallando con `rclone binary not found in PATH or workspace/.tools/sysroot`.
- El paquete `rclone` de los repositorios estándar de Ubuntu distribuye **`v1.60.1-DEV`**, versión obsoleta e incompatible con ciertas comprobaciones S3 posteriores a escritura sobre **Cloudflare R2** (errores **HTTP 501 Not Implemented** durante las subidas reales) y con fallo de validación de firma al intentar `rclone selfupdate`. Además, la copia local preexistente en `workspace/.tools/sysroot/usr/bin/rclone` arrastraba esa versión `1.60.1-DEV`.

### 2.2. Solución implementada y verificación criptográfica

1. **Instalador oficial fijado ([`scripts/install-rclone.mjs`](../scripts/install-rclone.mjs))**: descarga `https://rclone.org/KEYS`, `SHA256SUMS` y `rclone-v1.76.0-linux-amd64.deb` desde las descargas oficiales de `v1.76.0` (sin Python, invocando `curl` y `gpg` con `execFileSync`), verifica:
   - Huella PGP oficial de Nick Craig-Wood (`FBF737ECE9F8AB18604BD2AC93935E02FF3B54FA`) con firma válida (`[GNUPG:] GOODSIG` y `[GNUPG:] VALIDSIG`) sobre `SHA256SUMS`.
   - Suma SHA-256 exacta fijada del paquete `rclone-v1.76.0-linux-amd64.deb`: **`9db7ee9b725bce7cdd195b9183449a4c6fb93cad3e6578e70b87c0bc7f6062e9`**.
   - Extracción limpia en `workspace/.tools/sysroot` (`dpkg-deb -x`) o instalación de sistema en CI (`dpkg -i`), comprobando que `rclone version` responde `rclone v1.76.0` (rechazando compilaciones `-DEV` o `< 1.76.0`).
2. **Integración en [`scripts/bootstrap-native-tools.mjs`](../scripts/bootstrap-native-tools.mjs) y CI**: eliminada la dependencia `rclone` del descargador `apt` de Ubuntu; [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) instala `ca-certificates curl gnupg` y ejecuta `node scripts/install-rclone.mjs --system` seguido de `pnpm probe doctor --require-release-tools`.
3. **Resolución defensiva ([`tool-resolver.ts`](../packages/pipeline/src/adapters/tool-resolver.ts) y [`cli/index.ts`](../packages/pipeline/src/cli/index.ts))**: `resolveReleaseBinary("rclone")` prioriza un binario oficial `>= 1.76.0` no-`-DEV`, y `pnpm probe doctor --require-release-tools` falla si falta `wrangler` o `rclone` oficial.
4. **Cobertura en pruebas**: ampliado [`tests/phase5-release-and-deploy.test.ts`](../tests/phase5-release-and-deploy.test.ts) para probar los helpers de validación PGP/SHA-256 y la resolución efectiva de `rclone v1.76.0` y `wrangler 4.169.1`.

> **Nota sobre verificación remota de CI:** La corrección de `.github/workflows/ci.yml` ha sido validada localmente (`--verify-only` descargando desde upstream, instalación en `sysroot`, `pnpm probe doctor --require-release-tools`, `pnpm test:unit`, `pnpm test:integration` y `pnpm test:site-build`), pero su ejecución real en un runner de GitHub Actions ocurrirá únicamente cuando el propietario ejecute `git push`.

---

## 3. Verificación del despliegue real en producción (`https://probearchive.org` + `https://media.probearchive.org`)

### 3.1. Resultados de `pnpm release:verify` (en vivo, sin `--spawn-local`) y pruebas HTTP profundas

- **Comando oficial:** `pnpm release:verify --release-id 20261202t153507z-complete-63007ed` → **`60 / 60` comprobaciones superadas (`failedChecks: 0`, `ok: true`)**, sin modificaciones al bundle `web/` ni a `media-stage/`.
- **DNS y TLS:**
  - `probearchive.org` y `media.probearchive.org` resuelven en `104.21.81.207` y `172.67.146.209` (`AAAA` vacío; `www.probearchive.org` sin registros).
  - Ambos dominios negocian `TLSv1.3` válido con cadena `Google Trust Services WE1` / `GTS Root R4` (vigente hasta marzo de 2027).
  - **Hallazgo HTTP→HTTPS y HSTS:** las peticiones sin cifrar `http://probearchive.org/` (`200 OK`, `105.674 B`) y `http://media.probearchive.org/media/...` (`200 OK`) responden directamente en HTTP en lugar de redirigir (`301`/`308`) a HTTPS, y las respuestas HTTPS carecen de cabecera `Strict-Transport-Security`. Esto corresponde a configuración pendiente en **Cloudflare SSL/TLS → Edge Certificates (*Always Use HTTPS* y *HSTS*)**.
- **Rutas HTML y 404 real:** `200 OK` en `/`, `/manuals/`, los 3 manuales (`/manuals/{ford-training-es,ford-workshop-es,haynes}/`), sección desplegable Fig. 60 (`#page-p0060` presente), `/search/`, `/diagnostics-hub/`, `/technical-index/`, `/technical-index/obd1_dtc/`, `/knowledge/`, `/projects/obd1-diagnostics/`, `/about/`, `/about/methodology/` y `/llms/`, con hashes SHA-256 idénticos a `web-files.jsonl`. Ruta inexistente `/non-existent-route-phase5-404-check/` devuelve HTTP **`404`** con `404.html` en español (`88.206 B`).
- **Cabeceras de seguridad, CSP, MIME y caché (`probearchive.org`):**
  - Presentes sin concatenación duplicada: `Content-Security-Policy` (permite `img-src` y `connect-src` hacia `https://media.probearchive.org`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Robots-Tag: noindex, nofollow, noarchive`.
  - Caché correcta por clase: `max-age=31536000, immutable` en `/_astro/*.{css,js}` y objetos R2; `max-age=3600, stale-while-revalidate=86400` en `/pagefind/*`; `max-age=300, must-revalidate` en HTML, Markdown e índices JSON/JSONL.
  - **Detalle menor MIME en Pagefind:** `_headers` fija `Content-Type: application/wasm` solo para `/pagefind/*.wasm`, pero Pagefind 1.6 emite `wasm.es.pagefind`, `wasm.unknown.pagefind` y archivos `.pf_meta` / `.pf_index` / `.pf_fragment` servidos `200 OK` sin `Content-Type` (`null`). El buscador opera mediante el respaldo `WebAssembly.instantiate`, pero conviene añadir reglas MIME explícitas en una futura compilación.
- **Pagefind real:** `/pagefind/pagefind.js`, `/pagefind/pagefind-ui.js`, `/pagefind/pagefind-entry.json` (`version: 1.6.0`, `page_count: 162`), `/pagefind/wasm.es.pagefind`, `.pf_index` y `.pf_fragment` responden `200 OK` y coinciden byte a byte con `web-files.jsonl`.
- **Consumo por LLMs e índices programáticos (`21/21` endpoints HTTP `200` + paridad SHA-256):**
  - `/llms.txt` (`33.493 B`, `text/plain; charset=utf-8`), `/llms/` (`101.222 B`, `text/html`).
  - `/index/documents.json` (`18`), `/index/sections.jsonl` (`141`), `/index/chunks.jsonl` (`859`), `/index/pages.jsonl` (`1.935`), `/index/figures.jsonl` (`2.905`), `/index/tables.jsonl` (`298`), `/index/search-catalog.json` (`202` ítems), `/index/site-stats.json` (`391 B`), `/index/technical/manifest.json` (`61` registros en `10` dominios, `6` discrepancias) y los `10` archivos `/index/technical/*.jsonl`, todos con `Access-Control-Allow-Origin: *` y sus `Content-Type` esperados (`application/json` o `application/x-ndjson`).
  - Muestreo positivo de rutas enlazadas desde índices: `/md/manuals/.../04-gestion-electronica-pcm-y-fig60.md`, `/md/chunks/.../*.md`, `/md/projects/obd1-diagnostics/index.md` y `/overrides/.../*.override.json` (`200 OK`).
- **Evidencia multimedia R2 (`12/12` muestras en 3 manuales), caché y CORS:**
  - Descargados y verificados bit a bit por SHA-256 `6` archivos `.web.webp` y `6` `.master.png` (páginas y figuras de `ford-training-es`, `ford-workshop-es` y `haynes`) contra `media-objects.jsonl`: `12/12` coincidencia exacta, HTTP `200`, `Cache-Control: public, max-age=31536000, immutable`.
  - CORS real en `media.probearchive.org`: con `Origin: https://probearchive.org`, `GET` devuelve `200` y `Access-Control-Allow-Origin: https://probearchive.org`; `OPTIONS` devuelve `204`. Con un origen externo (`https://external-agent.example`), `OPTIONS` responde **`403`** y `GET` omite `Access-Control-Allow-Origin`. Esto confirma que la política CORS configurada en el bucket R2 restringe el consumo desde navegador exclusivamente al origen web autorizado.
- **Estados duales (`extractionStatus` vs `verificationStatus`):** verificados tanto en HTML (`/manuals/ford-training-es/`, sección Fig. 60, `/about/methodology/`) como en el frontmatter YAML de `/md/...` y en el barrido exhaustivo de todos los índices JSON/JSONL (`0` registros `human_verified`).
- **Matriz de `User-Agent` (navegadores, `curl` y bots de IA):** `28/28` peticiones (`Mozilla/5.0`, `curl/8.5.0`, `GPTBot/1.1`, `ClaudeBot/1.0`, `PerplexityBot/1.0`, `Googlebot/2.1`, `OAI-SearchBot/1.0`) sobre `/`, `/llms.txt`, `/robots.txt` y `/index/chunks.jsonl` recibieron `HTTP 200`, `cf-mitigated: null` e idéntico hash SHA-256 sin inyección de directivas gestionadas (`Content-Signal`) ni retos WAF/Bot Fight Mode activos.

### 3.2. Distinción operativa: disponibilidad, indexabilidad, rastreo y acceso por agentes

| Dimensión | Estado efectivo en producción | Qué controla realmente |
| :--- | :--- | :--- |
| **1. Disponibilidad HTTP** | **Abierta** (`HTTP 200` sin autenticación en web y R2) | Cualquier cliente HTTP con DNS público puede descargar HTML, Markdown, JSONL y objetos R2 al conocer su ruta o consultar los índices. |
| **2. Indexabilidad en buscadores** | **Bloqueada por cabecera (`X-Robots-Tag`)** | `probearchive.org` emite `X-Robots-Tag: noindex, nofollow, noarchive` en `_headers`, aunque falta `<meta name="robots">` en HTML, `media.probearchive.org` no emite `X-Robots-Tag` y `sitemap-index.xml`/`sitemap-0.xml` (`163` URLs) siguen publicados y enlazados. |
| **3. Permisos de rastreo (`robots.txt`)** | **Desautorizado (`Disallow: /`)** | Solicita educadamente a crawlers obedientes no rastrear ninguna ruta; **no impide** el acceso HTTP ni protege contenido ni evita que un cliente ignore `robots.txt`. |
| **4. Recuperación por agentes externos** | **Plenamente operativa vía HTTP directo** | `curl`, fetchers de LLMs (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `OAI-SearchBot`) leen `/llms.txt`, `/index/*.json(l)` y `/md/*` sin bloqueos WAF; solo el consumo XHR/fetch desde terceros en navegador hacia `media.*` queda frenado por CORS y el listado arbitrario del bucket R2 sin rutas sigue cerrado. |

---

## 4. Auditoría de gobernanza: configuración declarada vs. estado efectivo

El diseño de `probe-repository` separa **cinco ejes ortogonales**. La auditoría constata una **divergencia activa entre el eje 1/3 declarado y el eje 3 efectivo en producción**, junto con desajustes menores en el eje 4:

| Eje ortogonal | Declaración en repo / release | Estado efectivo observado | Evaluación |
| :--- | :--- | :--- | :--- |
| **1. Derechos y procedencia documental** | [`sources/registry.yaml`](../sources/registry.yaml): las 3 fuentes (`ford-training-es`, `ford-workshop-es`, `haynes`) tienen `publicationStatus: "private_only"`. | Mismos metadatos embebidos en índices y `release-manifest.json`; `0` reclasificaciones indebidas. | Coherente; no tocar sin autorización legal. |
| **2. Perfil de selección de contenido** | [`sources/export-profiles.yaml`](../sources/export-profiles.yaml): `complete` (`includeCorpusManuals: true`, `mediaVersioning: "content-hash"`, `accessRecommendation: "authenticated_or_authorized"`); CI usa `public`. | Despliegue activo sirve el perfil `complete` (`164` HTML, `9.680` medios). CI compilando `public` en verde sin corpus privado. | Coherente en contenido; exige eje 3 acorde. |
| **3. Control de acceso HTTP** | [`AGENTS.md`](../AGENTS.md) §3, [`config.ts`](../packages/pipeline/src/release/config.ts) y `release-manifest.json` (`environment: "production-access"`) presuponen Cloudflare Access obligatorio sobre web y R2. | Propietario retiró temporalmente Cloudflare Access en el panel de Cloudflare; `release:deploy` no inspecciona ese toggle externo, y `release:verify` inicialmente no había corrido tras desplegar; al ejecutarse en este cierre marca `verifiedOk: true` aun con Access desactivado porque comprueba disponibilidad HTTP y solo falla ante redirecciones Access no autenticadas sin Service Token. | **Divergencia principal.** Requiere decisión explícita del propietario. |
| **4. Política de indexación SEO (`noindex`)** | `PROBE_INDEXING_POLICY=noindex`: `Disallow: /` en `robots.txt` + `X-Robots-Tag: noindex, nofollow, noarchive` en `_headers`. | `robots.txt` incluye comentario engañoso (`# Indexing disabled for preview, development, or provisional URLs.`) en producción; `sitemap-0.xml` (`163` URLs) sigue enlazado en `<link rel="sitemap">`; falta `<meta name="robots">`; objetos R2 sin `X-Robots-Tag`. | Coherencia parcial; requiere ajuste si se abre al público o se mantiene privado. |
| **5. Acceso programático para agentes** | `/llms.txt`, `/llms/`, `/md/...`, `/index/*.json(l)` y `ACAO: *` en Workers Static Assets para `/md/*` e `/index/*.json(l)`. | Operativo para lectura directa por agentes; `/llms.txt` y `/robots.txt` heredan `X-Robots-Tag: noindex`. | Operativo cuando el cliente dispone de acceso (actualmente abierto, o con Service Token bajo Access). |

### Opciones de resolución y decisiones pendientes del propietario

> **No se han reclasificado fuentes, ni activado Cloudflare Access, ni alterado directivas SEO o Cloudflare SSL.** Se someten al propietario las decisiones siguientes:

1. **Control de acceso sobre material `private_only` (Decisión crítica):**
   - **Opción A (Alineada con `AGENTS.md` §3 — recomendada si se conserva perfil `complete` con manuales protegidos):** reactivar **Cloudflare Access** (Email OTP / SSO autorizado + *Access Service Token* para agentes propios o `pnpm release:verify --cf-access-client-id ...`) cubriendo simultáneamente **`probearchive.org/*`** y **`media.probearchive.org/*`** en la misma organización Access.
   - **Opción B (Sitio web abierto solo con conocimiento propio y técnico):** mantener `PROBE_PROFILE=public` (`34` páginas HTML de `knowledge/`, `projects/` y los `61` registros del índice técnico sin manuales ni medios `private_only`) en el dominio público abierto, reservando el perfil `complete` para uso local o un subdominio autenticado tras Access.
   - **Opción C (Excepción explícita documentada):** si el propietario asume deliberadamente mantener la edición completa accesible sin Access de forma temporal o continuada, deberá quedar reflejado explícitamente en una adenda de gobernanza en [`AGENTS.md`](../AGENTS.md) y revisar si la política `robots.txt` / SEO debe permanecer cerrada (`noindex`).
2. **Seguridad de transporte en Cloudflare Edge (`Always Use HTTPS` + `HSTS`):** habilitar *Always Use HTTPS* (redirección `301` de `http://` a `https://` tanto en `probearchive.org` como en `media.probearchive.org`) y valorar *HSTS* en **SSL/TLS → Edge Certificates** para evitar consumo sin cifrar.
3. **Coherencia SEO / `sitemap` / `robots.txt` (solo tras decidir acceso):**
   - Si permanece en `noindex`: suprimir el sitemap en modo `noindex` (y relajar el requisito obligatorio de `sitemap-index.xml` en [`validate.ts`](../packages/pipeline/src/release/validate.ts) para `noindex`), corregir el comentario de [`deploy-headers.ts`](../site/scripts/deploy-headers.ts) para distinguir `production-access` de URLs provisionales, y valorar `<meta name="robots" content="noindex, nofollow">` + regla `X-Robots-Tag` en R2 si se quiere evitar indexación directa de imágenes.
   - Si en el futuro el sitio abierto (`public` o autorizado) busca indexabilidad controlada: fijar `PROBE_INDEXING_POLICY=allow`.

---

## 5. Auditoría operativa, reutilización incremental, seguridad en Git y recuperación ante desastres

- **Reutilización incremental verificada (`100 %`):** la comparación línea a línea entre `20261201t215621z-complete-63007ed/media-objects.jsonl` (`local-preview`) y `20261202t153507z-complete-63007ed/media-objects.jsonl` (`production-access`), validada también con `pnpm release:plan --prev`, confirma **`9.680 / 9.680` objetos idénticos (`2.659.650.645 B`, `0` nuevos, `0` desajustes)** (`mediaArtifactsHash`: `d6b2947f...`). Toda publicación posterior que no modifique imágenes reutilizará los objetos existentes en R2 mediante `rclone copy --ignore-existing`.
- **Estado de rollback reproducible en producción:**
  - Tanto [`wrangler.jsonc`](../wrangler.jsonc) como `20261202t153507z-complete-63007ed/wrangler.release.jsonc` fuerzan `"workers_dev": false` y `"preview_urls": false` (`probe-archive.workers.dev` responde `NXDOMAIN` en DNS; `probe-archive-media.r2.dev` responde `500 InternalError`, si bien la desactivación exacta del subdominio público aleatorio `*.r2.dev` solo se confirma en el panel R2).
  - El historial `workspace/releases/deployments.jsonl` solo contiene hasta ahora una única release desplegada en vivo (`20261202t153507z-complete-63007ed`); la release previa retenida (`20261201t215621z`) es `local-preview` y el guardián de seguridad de [`rollback.ts`](../packages/pipeline/src/release/rollback.ts) bloquea acertadamente revertir producción a `local-preview`. En consecuencia, **la maquinaria de rollback sin re-subida R2 está probada localmente y validada en tests, pero no existirá un objetivo productivo previo real para rollback inmediato hasta que se realice un segundo despliegue `production-access`**.
- **Higiene Git, secretos y aislamiento documental:**
  - En las `311` rutas únicas de todo el historial Git (`git log --all --name-only`) no existe ningún archivo `.env`, `rclone.conf`, `.wrangler/`, PDF original ni artefacto de `corpus/` o `workspace/`.
  - Todos los PDFs en `sources/originals/` conservan permisos `0444`; `.env` local existe fuera de Git con permisos `600`; el bundle `20261202t153507z-complete-63007ed/web/` (`1.495` archivos) tiene `0` fugas de `accountId`, `/home/`, `r2.dev` o `localhost`/`127.0.0.1`. (Nota: `accountId` figura localmente únicamente en el artefacto ignorado por Git `release-manifest.json`.)
- **Manifiesto de recuperación (`backup:manifest`) frente a copia de seguridad efectiva 3-2-1:**
  - **Distinción crítica:** `pnpm backup:manifest` y `pnpm backup:verify` solo calculan y comprueban **sumas SHA-256 locales en disco** (`Tier 1`: `275+` archivos de código, `overrides/`, `knowledge/`, `sources/originals/`; `Tier 2`: `20.830` archivos de `corpus/` + `reports/`). **No ejecutan compresión, cifrado ni copia a NAS ni a un almacenamiento remoto externo**.
  - Tampoco cubren por sí solos `.git/`, `.env`, `rclone.conf`, tokens ni la configuración manual del panel Cloudflare (Access, CORS, reglas Edge, Custom Domains). Además, los `3` PDFs originales (`584,40 MiB`) no viven en el bucket `probe-archive-media` de R2 (que solo aloja los `.web.webp` y `.master.png`).
  - Por tanto, disponer de `recovery-manifest.json` **no sustituye** a realizar y probar periódicamente copias cifradas reales en un NAS/disco externo y en un segundo emplazamiento fuera de sitio siguiendo [`docs/storage-and-deployment.md`](./storage-and-deployment.md) y [`docs/operations-and-maintenance.md`](./operations-and-maintenance.md).

---

## 6. Confirmación explícita: qué se ha verificado y qué no

- **Verificado directamente mediante ejecución real y pruebas HTTP/locales en este cierre:**
  1. Verificación criptográfica PGP (`FBF737ECE9F8AB18604BD2AC93935E02FF3B54FA`) y SHA-256 (`9db7ee9b...`) oficial de **`rclone v1.76.0`**, reemplazo en `workspace/.tools/sysroot`, integración en `ci.yml` / `bootstrap-native-tools.mjs` / `tool-resolver.ts` y superación de `pnpm probe doctor --require-release-tools`.
  2. Validación integral de la release desplegada `20261202t153507z-complete-63007ed`: `pnpm release:validate` (`1.495` archivos web, `9.680` objetos R2 por SHA-256, `9.680` URLs, `0` errores) y `pnpm release:plan --prev` (`9.680/9.680` reutilizados).
  3. Verificación HTTP en vivo contra producción (`pnpm release:verify --release-id 20261202t153507z-complete-63007ed`: **`60/60`** comprobaciones aprobadas) más sondeo externo de DNS, TLS 1.3, ausencia de redirección HTTP→HTTPS/HSTS, `404` real, `_headers`, Pagefind (`162` páginas), los `21` endpoints JSON/JSONL/`llms.txt`, `12/12` descargas binarias WebP/PNG en R2 con paridad SHA-256 exacta, CORS de R2 (`probearchive.org` permitido, origen ajeno rechazado `403`), estados duales (`0` `human_verified`) y `28/28` sondas de `User-Agent` (incluidos bots de IA).
  4. Auditoría de aislamiento Git (`311` rutas históricas), permisos (`0444` en originales, `600` en `.env`), ausencia de fugas de `accountId`/credenciales en los archivos rastreados ni en `web/` (nota: existen enlaces históricos `file:///home/...` anteriores a esta fase en reportes previos como `reports/false-negatives-audit.md`) y verificación completa de código, esquemas (`17`), typecheck, compilación `public` de CI sin fugas y suite Vitest completa.
  5. Revisión cruzada independiente completada con veredicto **APROBADO** por otro modelo (`claude-opus-5-5`, 2026-12-03), cuyos hallazgos menores quedaron incorporados antes de los commits de cierre.

- **No verificado directamente / fuera del alcance de esta auditoría (requiere panel Cloudflare o ejecución del propietario):**
  1. **Ejecución remota del workflow en GitHub Actions**: la corrección en `.github/workflows/ci.yml` solo correrá en runner `ubuntu-latest` cuando el propietario ejecute `git push`.
  2. **Estado interno del panel Cloudflare Zero Trust, SSL/TLS, WAF/Bot Settings y `*.r2.dev` del bucket**: solo pueden inspeccionarse en el dashboard de Cloudflare (aunque el comportamiento HTTP público confirma ausencia actual de bloqueo Access, ausencia de retos Bot Fight Mode, ausencia de redirección HTTP→HTTPS y rechazo de `workers.dev`).
  3. **Existencia física y prueba de restauración de copias 3-2-1 externas (NAS / bucket privado cifrado)**: este equipo solo verifica la integridad local contra `workspace/backups/recovery-manifest.json`.
  4. **Rollback real con `wrangler` sobre dos releases productivos consecutivos**: solo existe un despliegue histórico en vivo (`20261202t153507z-complete-63007ed`); el primer rollback productivo real solo podrá ejecutarse tras un segundo despliegue `production-access`.
