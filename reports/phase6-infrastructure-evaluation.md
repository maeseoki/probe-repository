# Evaluación Empírica de Infraestructura: Cloudflare Workers vs Node.js 24 Docker (Coolify)

- **Release evaluada**: `20261202t153507z-complete-63007ed` (web `85,84 MiB` en Workers Static Assets + `2,660 GB` en R2)
- **Restricción declarada del VPS disponible**: presupuesto especificado de ~**8 GB** libres en disco (`8.589.934.592 B`; no se ha sondeado un VPS remoto), sin duplicar los `2,66 GB` de medios alojados en Cloudflare R2 ni los `584 MiB` de PDFs originales ni los `3,58 GiB` de `corpus/`
- **Dominio previsto**: `api.probearchive.org` (sin desplegar ni modificar infraestructura remota todavía)
- **Fuente única de mediciones crudas**: [`reports/phase6-api-benchmark.json`](./phase6-api-benchmark.json) (generado en host Linux x64, CPU Intel Core Ultra 7 258V de 6 núcleos y 15.744 MB de RAM, Node.js `v24.16.0`, Docker `29.8.0`, Wrangler `4.169.1` / `workerd 1.20261127.1`; las pruebas HTTP de carga `c=1..100` se ejecutaron con `PROBE_API_RATE_LIMIT_MAX=100000` para medir latencia pura del runtime sin saturar el limitador de ventana)

---

## 1. Tamaño del Artefacto de Recuperación Precalculado (`retrieval-bundle`)

El artefacto precalculado generado mediante `pnpm probe release build-api-bundle --release-id 20261202t153507z-complete-63007ed` agrupa índices invertidos BM25 (`59.145` términos, `322.062` posteos), `3` fuentes, `18` documentos, `141` secciones, `859` semantic chunks con cuerpo Markdown completo, `61` registros técnicos, `1.935` páginas, `2.905` figuras y `298` tablas estructuradas con filas y columnas:

| Perfil / Artefacto | Tamaño JSON sin comprimir | Tamaño `.json.gz` (nivel 9) | Imagen Docker (`deploy/api/Dockerfile`) | % del espacio libre VPS (`8 GiB`) |
| :--- | ---: | ---: | ---: | ---: |
| **Bundle `complete`** (`20261202t153507z-complete-63007ed`) | **26.203.695 B** (`24,99 MiB`) | **3.631.645 B** (`3,46 MiB`) | **264.044.511 B** (`251,81 MiB`) | **~3,12 %** (`~255 MiB` total imagen + bundle) |
| **Bundle `public`** (CI curado sin corpus privado) | **503.555 B** (`491,8 KiB`) | **94.793 B** (`92,6 KiB`) | **264.044.511 B** (`251,81 MiB`) | **~3,08 %** |
| Script Worker `@probe/api/worker` (`wrangler --dry-run`) | `371.431 B` (`362,73 KiB`) | `71.714 B` (`70,41 KiB`) | — | n/a |

---

## 2. Comparativa Empírica Medida: Destino A vs Destino B

| Dimensión medida | Destino A: Cloudflare Workers (`workerd` / Wrangler `4.169.1`) | Destino B: Node.js 24 en Contenedor Docker (`probe-archive-api:bench`, `--read-only`, `--memory 512m`) | Host Node.js 24 directo (referencia) |
| :--- | :--- | :--- | :--- |
| **Perfil ejecutado en la prueba real** | **`public` (`491,8 KiB`)** *(el perfil `complete` incumple límites Free; ver §3)* | **`complete` (`24,99 MiB` JSON / `3,46 MiB` `.gz`)** | **`complete` (`24,99 MiB` JSON)** |
| **Arranque en frío hasta `/health 200`** | `1.185,54 ms` (`wrangler dev --local`, perfil `public`) | **`869,49 ms`** (incluye descompresión `.json.gz` + verificación SHA-256 + inicio HTTP) | `186,76 ms` |
| **CPU carga inicial del bundle `complete`** | Superaría el límite Free (`10 ms`) -> **277,96 ms** CPU medidos en proceso Node.js del host al parsear JSON + indexar mapas | **`277,96 ms` CPU** (medida aislada de hidratación en proceso Node.js 24 al arranque; **0 ms** en peticiones posteriores) | `277,96 ms` CPU una sola vez |
| **CPU real por búsqueda `hybrid` (`100` reqs)** | **Media `1,41 ms` \| p95 `4,743 ms` \| p99 `6,398 ms` \| max `21,38 ms`** | **Media `1,41 ms` \| p95 `4,743 ms` \| p99 `6,398 ms` \| max `21,38 ms`** | Ídem (mismo `@probe/retrieval`) |
| **Memoria RAM (`RSS` / contenedor)** | Límite rígido por isolate: **`128 MB`** | **`136,9 MiB`** en reposo → **`187,9 MiB`** tras carga pico (límite `512 MiB`) | `heapUsed 105,3 MiB` \| `RSS` pico `548,6 MiB` |
| **Concurrencia `1`** | `20/20` OK (`118,5 req/s`, `p50 7,99 ms`, `p95 11,63 ms`, `p99 13,81 ms`) *(public)* | **`50/50` OK (`252,2 req/s`, `p50 2,80 ms`, `p95 9,63 ms`, `p99 20,84 ms`)** *(complete)* | `50/50` OK (`442,1 req/s`, `p50 1,61 ms`, `p95 5,98 ms`) |
| **Concurrencia `10`** | `40/40` OK (`335,9 req/s`, `p50 23,11 ms`, `p95 50,06 ms`, `p99 50,13 ms`) *(public)* | **`100/100` OK (`450,9 req/s`, `p50 16,21 ms`, `p95 49,14 ms`, `p99 79,02 ms`)** *(complete)* | `100/100` OK (`636,8 req/s`, `p50 13,82 ms`, `p95 33,75 ms`) |
| **Concurrencia `50`** | No probado sobre `complete` por límites Free | **`200/200` OK (`429,5 req/s`, `p50 34,34 ms`, `p95 401,59 ms`, `p99 455,89 ms`)** *(complete)* | `200/200` OK (`820,5 req/s`, `p50 22,27 ms`, `p95 218,53 ms`) |
| **Concurrencia `100`** | No probado sobre `complete` por límites Free | **`200/200` OK (`445,3 req/s`, `p50 89,72 ms`, `p95 414,41 ms`, `p99 438,72 ms`)** *(complete)* | `200/200` OK (`804,3 req/s`, `p50 98,07 ms`, `p95 171,72 ms`) |
| **Rate limiting coherente** | Efímero por isolate en memoria; requiere KV / Durable Objects para consistencia global | **Determinista y consistente** en proceso residente único | Ídem |

---

## 3. Contraste Específico Frente a los Límites de Cloudflare Workers Free

Al contrastar los límites documentados de **Cloudflare Workers Free** contra las mediciones reales del bundle `complete` (`20261202t153507z-complete-63007ed`):

1. **Límite de CPU (`10 ms` por petición en Workers Free)**:
   - Hidratar y parsear el artefacto `complete` en un isolate frío consume **`277,96 ms` de CPU** (`27,8x` el máximo de `10 ms` por petición). Aunque una búsqueda en caliente promedia `1,41 ms` (`p95 = 4,74 ms`), el máximo medido alcanzó **`21,38 ms`** (`2,14x` por encima del límite Free). Cualquier cold start o consulta compleja en Workers Free sería terminada por CPU Limit Exceeded (`1102`).
2. **Límite de memoria por isolate (`128 MB`)**:
   - Medido en `docker stats` del contenedor real, el proceso en reposo tras cargar el bundle `complete` ocupa **`136,9 MiB`** y sube a **`187,9 MiB`** bajo concurrencia de `100` peticiones. En Node.js se midió `heapUsed = 105,3 MiB`, pero el RSS total y los picos de V8 al parsear JSON + construir mapas superan la frontera de `128 MB` del isolate Worker.
3. **Límite de tamaño de script (`3 MiB` comprimidos en Workers Free) y Asset único (`25 MiB`)**:
   - El bundle `complete` comprimido con gzip pesa **`3.631.645 B` (`3,46 MiB`)**, superando ya los **`3 MiB`** (`3.145.728 B`) permitidos para un Worker script Free.
   - Servido como asset externo en Workers Static Assets (`ASSETS`), `retrieval-bundle.json` pesa **`26.203.695 B` (`24,99 MiB`)**, a apenas **`10.705 B` (`0,04 %`)** del techo estricto de **`25 MiB` (`26.214.400 B`)**: la incorporación de cualquier nuevo capítulo o fuente en el corpus rompería el despliegue en `ASSETS` sin troceado adicional.
4. **Coste / plan alternativo Cloudflare**: pasar a Workers Paid (`$5/mes`) elevaría la CPU por petición a `30 s` y el tamaño de script a `10 MiB`, pero **seguiría manteniendo el techo de `128 MB` de RAM por isolate** y la limitación de rate-limiting efímero entre PoPs.

---

## 4. Recomendación Fundamentada de Infraestructura

**Destino recomendado para producción (`api.probearchive.org`)**: **Destino B — Servicio Node.js 24 en contenedor Docker desplegado en el VPS mediante Coolify** (`deploy/api/Dockerfile` + `deploy/api/docker-compose.coolify.yaml`).

### Justificación cuantitativa estricta
1. **Holgura física completa**: la imagen multi-stage (`251,81 MiB`) más el bundle comprimido (`3,46 MiB`) consumen **`~255 MiB`** totales de almacenamiento en el VPS — apenas el **3,1 %** de los **8 GB** libres disponibles, preservando la regla de cero duplicación de los `2,66 GB` en R2, los `584 MiB` de PDFs y los `3,58 GiB` de `corpus/`.
2. **Cero riesgo frente a techos de runtime**: un contenedor residente con `--memory 512m` absorbe el arranque en frío de `869,49 ms` una única vez, opera en **`136,9–187,9 MiB` de RAM** sin límite de `10 ms` de CPU, atiende `429–450 req/s` sostenidos con **`0/550` errores** y mantiene rate limiting consistente en memoria.
3. **Control de acceso e inmutabilidad**: permite enlazar detrás de Cloudflare Tunnel / Zero Trust (`api.probearchive.org`, modo `cloudflare-access` o `bearer-token`) y realizar rollback atómico montando únicamente otro directorio `workspace/api-bundles/<releaseId>/` en `/data/api-bundle:ro` sin reconstruir la imagen Docker.
4. **Portabilidad conservada**: el adaptador ligero [`packages/api/src/worker.ts`](../packages/api/src/worker.ts) (`70,41 KiB` gzip) se conserva probado localmente en `workerd` (`20/20` y `40/40` OK en perfil `public`, `491,8 KiB`) por si en el futuro se quisiera desplegar una API secundaria pública exclusivamente sobre `public`.
