# Informe de Almacenamiento y Costes en Cloudflare (Fase 5 — `Probe Archive`)

Este informe recoge las mediciones exactas tras implementar la infraestructura de releases de Fase 5 (`release:prepare`, versionado de medios por hash de contenido, Workers Static Assets + R2 y manifiesto criptográfico de recuperación `backup:manifest`), actualizadas con la **release real desplegada en producción (`20261202t153507z-complete-63007ed`)**, así como las proyecciones de coste frente a las tarifas oficiales de Cloudflare. Para la auditoría en vivo posterior al despliegue, consulta [`phase5-closure-and-production-audit.md`](./phase5-closure-and-production-audit.md).

---

## 1. Medición exacta post-Fase 5 (edición completa vs. edición curada CI)

### 1.1. Artefactos de release web (`Cloudflare Workers Static Assets`) y multimedia (`Cloudflare R2`)

Datos medidos directamente sobre el `release-manifest.json` desplegado en producción (`20261202t153507z-complete-63007ed`, perfil `complete` con `PROBE_MEDIA_VERSIONING=content-hash` y `PUBLIC_MEDIA_BASE_URL=https://media.probearchive.org`) frente al perfil reducido `public` (`CI`):

| Métrica | Edición completa en producción (`complete`) | Edición curada CI (`public`) | Límite Cloudflare Workers Free |
| :--- | :---: | :---: | :---: |
| **Páginas HTML (`404.html` incluida)** | `164` (`163` + `404.html`) | `34` (`33` + `404.html`) | Sin límite específico de HTML |
| **Archivos estáticos en `web/`** | `1.495` | `158` (excl. internos) | `20.000` archivos (`7,48 %` usado) |
| **Peso total `web/` (Worker Assets)** | `90.012.643 B` (`85,84 MiB`) | `3.747.821 B` (`3,57 MiB`) | Sin límite de peso agregado publicado en Free; `$0/mes` almacenamiento estático |
| **Archivo individual máximo en `web/`** | `2.450.968 B` (`2,34 MiB`, `index/figures.jsonl`) | `< 0,5 MiB` | `25 MiB` (`26.214.400 B`, `9,35 %` usado) |
| **Documentos Markdown (`/md/...`)** | `1.003` (`141` unidades + `3` índices + `859` chunks) | `30` (`14` + `16` chunks) | — |
| **Índices JSON / JSONL (`/index/...`)** | `20` (incl. `10` dominios técnicos + `manifest.json`) | `20` | — |
| **Registros técnicos / Discrepancias** | `61` registros en `10` dominios | `61` registros (`publicationStatus: public`) | — |
| **Objetos multimedia en R2 (`media-stage/`)** | **`9.680`** | `0` | Ilimitado en R2 Standard |
| — Desglose maestros PNG sin pérdida (`4.840`) | `1.576.935.103 B` (`1,47 GiB` / `1,577 GB`) | `0 B` | — |
| — Desglose derivados WebP (`4.840`) | `1.082.715.542 B` (`1,01 GiB` / `1,083 GB`) | `0 B` | — |
| **Peso total en Cloudflare R2 (`media/`)** | **`2.659.650.645 B` (`2,48 GiB` / `2,660 GB` decimales)** | **`0 B`** | Free tier: **`10 GB-mes` / mes** (`26,6 %` usado) |

> **Nota de unidades**: Cloudflare R2 factura almacenamiento por **GB decimal ($10^9$ bytes = $1.000.000.000\text{ B}$)**, mientras los sistemas Linux suelen mostrar **GiB binario ($2^{30}$ bytes)**. `2.659.650.645 B` equivalen a **`2,660 GB`** decimales (`2,48 GiB`).

---

### 1.2. Uso físico de disco en el entorno local WSL2 y clasificación para backups (`recovery-manifest.json`)

Medición física real deduplicada por inodos (`du -sb`) y clasificación por criticidad (`pnpm backup:manifest`):

| Nivel de criticidad / Directorio | Archivos | Tamaño físico (`du -sb`) | Reproducibilidad |
| :--- | :---: | :---: | :--- |
| **Total físico completo del repositorio (`du -sb .`)** | — | **`5.613.871.215 B` (`5,23 GiB` / `5,61 GB`)** | Deduplica hardlinks de `workspace/releases/*/media-stage/` hacia `corpus/` |
| **Nivel 1 — Irreemplazable (`recovery-manifest.json`)** | `275` | **`~588,7 MiB` (`617,3 MB`, `>99 %` en `sources/originals/`)** | — |
| ↳ `sources/originals/` (3 PDFs `chmod 0444`) | `3` | `612.786.914 B` (`584,40 MiB`) | Irreemplazable si se pierde (custodia física del propietario) |
| ↳ Código, `overrides/`, `knowledge/`, `projects/`, `schemas/`, `docs/`, configs | `272` | `~4,3 MiB` | Replicado en Git + remoto GitHub privado/público (`~7,3 MiB` en `.git/`, fuera de `recovery-manifest.json`) |
| **Nivel 2 — Costoso de regenerar** | `20.830` | **`3.851.310.705 B` (`3,59 GiB`, ref. pre-edición final de docs)** | — |
| ↳ `corpus/` (páginas PNG/WebP, OCR TXT/TSV, figuras, tablas, secciones) | — | `3.848.683.996 B` (`3,58 GiB`) | Regenerable ejecutando el pipeline + `overrides/`, con alto coste de CPU/OCR |
| ↳ `reports/` (auditorías e informes generados) | — | `~2,5 MiB` | Versionado en Git (`Tier 2` en verificación rápida) |
| **Nivel 3 — Regenerable rápido** | — | — | — |
| ↳ `node_modules/` (raíz + `packages/*/node_modules` + `site/`) | — | `~485 MiB` | `pnpm install --frozen-lockfile` |
| ↳ `workspace/` físico (`du -sb workspace/` con `r2-local-sim` eliminado) | — | `622.196.244 B` (`593,4 MiB`) | `184,6 MB` `.tools/` (`bootstrap:tools`), `191,5 MB` en 2 releases (`web/`), `211,8 MB` `inspection/`, `5,1 MB` `backups/` |

> **Eficiencia de los hardlinks en `workspace/releases/`**: preparar un release completo copia `~85,3 MiB` reales para `web/` y enlaza los **`9.680`** objetos multimedia (`2,66 GB`) en `0,2 s` consumiendo **`0 B` adicionales en disco**.

---

## 2. Tarifas oficiales vigentes usadas como referencia

Según la documentación oficial vigente de Cloudflare (`developers.cloudflare.com`):

1. **Cloudflare Workers Static Assets** (sin script Worker por petición en [`wrangler.jsonc`](../wrangler.jsonc)):
   - **Solicitudes de activos estáticos**: gratuitas e **ilimitadas** (`$0,00 / mes`), tanto en plan Free como Paid.
   - **Almacenamiento estático (`web/`)**: **`$0,00 / mes`**.
   - **Límites por despliegue (Plan Free)**: máximo **`20.000`** archivos y **`25 MiB`** por archivo individual (Plan Workers Paid a `$5/mes`: `100.000` archivos y `25 MiB` por archivo).
2. **Cloudflare R2 Standard Storage**:
   - **Capa gratuita incluida (por cuenta Cloudflare/mes)**:
     - Almacenamiento: **`10 GB-mes`**
     - Operaciones **Clase A** (`PutObject`, `CopyObject`, `ListObjectsV2`, `CreateMultipartUpload`, etc.): **`1.000.000 / mes`**
     - Operaciones **Clase B** (`GetObject`, `HeadObject`): **`10.000.000 / mes`**
     - Tráfico saliente hacia Internet (**Egress**): **`$0,00 / GB` siempre gratuito**
   - **Tarifas sobre el exceso respecto a la capa gratuita**:
     - Almacenamiento adicional: **`$0,015 / GB-mes`**
     - Operaciones **Clase A**: **`$4,50 / millón`**
     - Operaciones **Clase B**: **`$0,36 / millón`**

---

## 3. Proyecciones de coste por tamaño de archivo (R2 Standard + Workers Static Assets)

Supuestos explícitos de la proyección:
- Se usa **versionado por hash de contenido** (`<nombre>.<sha12>.<ext>`) + **`rclone copy --ignore-existing`**: en actualizaciones incrementales solo suben objetos nuevos o corregidos.
- Retención habitual de **5 releases**: dado que el corpus histórico no cambia, la huella adicional por retener 5 releases anteriores equivale al delta de archivos modificados (estimado en `< 2 %` adicional, ~`0,05 GB` en la edición actual), nunca $5\times$ duplicado.
- La capa gratuita de **10 GB / 1M Clase A / 10M Clase B** se aplica **una sola vez por cuenta Cloudflare**. Si se crea un segundo bucket privado de backup en la **misma cuenta**, ambos buckets comparten esa misma cuota gratuita.

| Escenario de tamaño de medios R2 (`GB` decimales) | Objetos estimados (~275 KB medios/obj) | Almacenamiento R2/mes (sobre Free 10 GB) | Subida inicial única (Clase A) | Release incremental típico (500 cambios + List) | Lecturas moderadas (`2 M` Clase B/mes) | Lecturas altas (`25 M` Clase B/mes) | Workers Static Assets | **Coste total mensual estimado (uso moderado / uso alto)** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Actual (`2,66 GB`)** | `9.680` | **`$0,00`** (`7,34 GB` margen) | `$0,00` (~`9.690` ops < `1M`) | `$0,00` | `$0,00` | `$5,40` (`15M` exc.) | `$0,00` | **`$0,00/mes`** / `$5,40/mes` |
| **10 GB** | `~36.400` | **`$0,00`** (en el límite) | `$0,00` | `$0,00` | `$0,00` | `$5,40` | `$0,00` | **`$0,00/mes`** / `$5,40/mes` |
| **25 GB** | `~91.000` | **`$0,23`** (`15 × $0,015`) | `$0,00` | `$0,00` | `$0,00` | `$5,40` | `$0,00` | **`$0,23/mes`** / `$5,63/mes` |
| **50 GB** | `~182.000` | **`$0,60`** (`40 × $0,015`) | `$0,00` | `$0,00` | `$0,00` | `$5,40` | `$0,00` | **`$0,60/mes`** / `$6,00/mes` |
| **100 GB** | `~364.000` | **`$1,35`** (`90 × $0,015`) | `$0,00` | `$0,00` | `$0,00` | `$5,40` | `$0,00` | **`$1,35/mes`** / `$6,75/mes` |
| **250 GB** | `~910.000` | **`$3,60`** (`240 × $0,015`) | `$0,00`–`$2,25`* | `$0,00` | `$0,00` | `$5,40` | `$0,00` | **`$3,60/mes`** / `$9,00/mes` |

\* En `250 GB` (`~910.000` archivos), una sola subida inicial (`PutObject`) roza el millón gratuito mensual de Clase A; si se superan `1.000.000` ops (por reintentos o listados repetidos en el mismo mes), el exceso cuesta `$4,50 / millón` (~`$0,45–$2,25` puntuales en el mes de carga inicial). En meses sucesivos, `rclone copy --ignore-existing` consume apenas cientos o miles de operaciones Clase A (`$0,00`).

### Conceptos adicionales opcionales (fuera de Cloudflare Workers/R2 básico)

- **Dominio personalizado**: renovación anual típica de dominio (`.com`, `.org`, `.net` en Cloudflare Registrar al coste mayorista): **~$10–$12 USD / año** (~`$0,85–$1,00 / mes`). El DNS de Cloudflare y TLS Universal son `$0,00`.
- **Cloudflare Access (Zero Trust)**: hasta **50 usuarios gratuitos** en el plan Zero Trust Free (`$0,00 / mes`) para proteger tanto el dominio web como el dominio R2 de medios cuando se despliegue la edición completa con manuales `private_only`.
- **Bucket privado separado para backups (`Nivel 1 + Nivel 2` = `~4,47 GB`)**:
  - En la **misma cuenta**: `2,66 GB` (medios públicos/Access) + `4,47 GB` (backup privado cifrado Restic/tar+age) = **`7,13 GB` < `10 GB` gratuitos** -> **`$0,00 / mes` adicionales hoy**; cuando el corpus crezca por encima de `10 GB` totales, cada GB extra de copia de seguridad suma **`$0,015 / GB-mes`**.
  - Alternativa recomendada para la regla 3-2-1 sin consumir cuota R2 ni depender de un único proveedor: unidad SSD/HDD externa cifrada + repositorio privado en otro proveedor / Backblaze B2 (`~$0,006/GB-mes`, ~$0,03/mes para 5 GB).

---

## 4. Riesgos de facturación, cuotas compartidas y mitigación (ausencia de tope duro en R2)

1. **Ausencia de límite duro automático (*hard spending cap*) en Cloudflare R2**:
   - Las notificaciones de uso/facturación (*Billing Notifications* y alertas R2) **avisan por correo/webhook**, pero **no suspenden automáticamente un bucket** si un script desbocado o abuso de hotlinking dispara millones de operaciones Clase A/B.
   - **Mitigación implementada y operativa**:
     - Deshabilitar siempre el subdominio público por defecto `*.r2.dev` (ya rechazado por `pnpm release:validate` en producción).
     - Servir `media.*` únicamente tras dominio personalizado Cloudflare con reglas WAF/Rate Limiting y, en modo privado, **Cloudflare Access** en ambos dominios (`archive.*` y `media.*`).
     - Utilizar **claves inmutables con `Cache-Control: public, max-age=31536000, immutable`** para que la caché edge de Cloudflare absorba las lecturas repetidas y reduzca drásticamente las operaciones Clase B contra R2.
     - Mantener carga perezosa (`loading="lazy"`) en WebP y descarga de maestros `.master.png` solo bajo clic explícito (`0` maestros cargados al abrir cualquier página).
     - Configurar alertas de facturación tempranas (`$1`, `$5`, `$10`) y saber que, ante un incidente, eliminar el Custom Domain del bucket R2 corta inmediatamente el tráfico público HTTP sin borrar datos.
2. **Cuota gratuita compartida por cuenta**:
   - Todo bucket R2 y despliegue Workers dentro de la misma `CLOUDFLARE_ACCOUNT_ID` comparte `10 GB`, `1M Clase A` y `10M Clase B` al mes. Evita mezclar proyectos externos no relacionados en la misma cuenta si deseas conservar el margen completo en `$0,00`.
3. **Resiliencia en Workers Static Assets Free**:
   - La edición completa desplegada ocupa **`1.495` archivos (`7,48 %` del límite de `20.000`)**, dejando amplio margen para futuros manuales antes de requerir Workers Paid (`$5/mes`, hasta `100.000` archivos).
