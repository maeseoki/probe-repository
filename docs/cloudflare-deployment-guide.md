# Guía Completa de Despliegue y Seguridad en Cloudflare (`docs/cloudflare-deployment-guide.md`)

Esta guía describe paso a paso cómo preparar una cuenta de Cloudflare, crear los recursos mínimos (**Workers Static Assets** + **Cloudflare R2** + **Cloudflare Access** opcional), emitir **tokens con privilegios mínimos separados por función**, configurar las herramientas locales (`wrangler` y `rclone`) sin exponer secretos y ejecutar publicaciones, verificaciones y rollbacks reproducibles en `Probe Archive`.

> **Importante**: ninguna automatización ni agente de este repositorio crea recursos en Cloudflare ni ejecuta `git push` o subidas externas automáticamente. Todos los comandos destructivos o remotos requieren configuración y ejecución explícita del propietario en su shell local.

---

## 1. Arquitectura de producción

```text
  [ Repositorio GitHub ]           [ Entorno Local WSL2 ]
  código, esquemas, overrides,     custodia PDFs originales (0444),
  knowledge/, benchmarks/, CI      corpus/, pnpm release:* + rclone + wrangler
          │                                       │
          │                        ┌──────────────┴──────────────┐
          │                        ▼                             ▼
          │           [ rclone copy --ignore-existing ]   [ wrangler deploy ]
          │                        │                             │
          │                        ▼                             ▼
          │           ┌──────────────────────────┐  ┌────────────────────────────┐
          │           │ Cloudflare R2 Standard   │  │ Cloudflare Workers         │
          │           │ Bucket: probe-archive-   │  │ Static Assets (asset-only, │
          │           │ media                    │  │ sin script Worker activo)  │
          │           │ Dominio: media.tu-dom.es │  │ Dominio: archive.tu-dom.es │
          │           │ Cache: 1 año (immutable) │  │ _headers + 404.html (404)  │
          │           └────────────┬─────────────┘  └─────────────┬──────────────┘
          │                        │                              │
          └────────────────────────┴───────────┬──────────────────┘
                                               ▼
                             [ Cloudflare Access (Zero Trust) ]
                     Obligatorio en ambos dominios si se publica la
                     edición completa (`complete`) con fuentes `private_only`.
```

---

## 2. Creación paso a paso en el panel de Cloudflare

### 2.1. Zona DNS, dominio personalizado y SSL/TLS en Cloudflare Edge
1. Añade tu dominio raíz en Cloudflare DNS y espera a que el estado sea **Active** (instancia real desplegada en producción: Worker `probe-archive` en `https://probearchive.org` y bucket `probe-archive-media` en `https://media.probearchive.org`).
2. Define los dos subdominios/orígenes separados que exige el despliegue:
   - Web estática (Workers Static Assets): `https://probearchive.org` (o `https://archive.tudominio.com`)
   - Medios binarios R2: `https://media.probearchive.org` (o `https://media.tudominio.com`)
3. En **SSL/TLS → Edge Certificates**, activa **Always Use HTTPS** (redirección `301`/`308` de `http://` a `https://`) y configura **HSTS** (*Strict-Transport-Security*) tras verificar el correcto funcionamiento de TLS en ambos orígenes (en la auditoría inicial sin esta regla edge, `http://` respondía `200 OK` sin redirección).

### 2.2. Crear el bucket Cloudflare R2 (medios inmutables)
1. En el panel de Cloudflare: **R2 Object Storage → Create bucket**.
2. Nombre recomendado: **`probe-archive-media`** (ubicación automática o WNAM/EEUR según proximidad).
3. En **Settings → Public Development URL (`*.r2.dev`)**: mantenlo **Deshabilitado** (*Disabled*). No uses nunca URLs `r2.dev` en producción (`pnpm release:validate` bloquea cualquier compilación productiva con `r2.dev`).
4. En **Settings → Custom Domains → Add**: vincula **`media.tudominio.com`**. Cloudflare creará el registro DNS proxied y emitirá el certificado TLS automáticamente.
5. En **Settings → CORS Policy**: configura una política mínima de solo lectura (`GET`, `HEAD`) restringida a tu origen web (o `*` únicamente si el contenido fuera abierto):

```json
[
  {
    "AllowedOrigins": [
      "https://archive.tudominio.com"
    ],
    "AllowedMethods": [
      "GET",
      "HEAD"
    ],
    "AllowedHeaders": [
      "Content-Type",
      "If-None-Match",
      "Range"
    ],
    "ExposeHeaders": [
      "Content-Length",
      "ETag",
      "Cache-Control"
    ],
    "MaxAgeSeconds": 86400
  }
]
```

> Nota: `rclone copy --header-upload "Cache-Control: public, max-age=31536000, immutable"` fija la cabecera de caché larga en cada objeto `.web.webp` y `.master.png`. Como cada objeto incluye los 12 primeros caracteres de su SHA-256 (`<nombre>.<sha12>.<ext>`), nunca se sobrescriben objetos anteriores.

### 2.3. Crear el proyecto Cloudflare Workers Static Assets (web sin Worker JS)
A diferencia de Cloudflare Pages (legado), el despliegue estático moderno en Cloudflare utiliza **Workers Static Assets** definido en [`wrangler.jsonc`](../wrangler.jsonc) sin propiedad `main`:

1. El primer despliegue con `wrangler deploy --config workspace/releases/<releaseId>/wrangler.release.jsonc` crea el Worker `probe-archive` en modo puramente estático (`assets.directory = "./web"`, `html_handling = "auto-trailing-slash"`, `not_found_handling = "404-page"`).
2. Tanto [`wrangler.jsonc`](../wrangler.jsonc) como el generado `wrangler.release.jsonc` fijan obligatoriamente `"workers_dev": false` y `"preview_urls": false` para evitar exposiciones fuera del dominio protegido por Access; no elimines estas claves al desplegar fuentes `private_only`. Además, `pnpm release:deploy` y `pnpm release:rollback` bloquean despliegues reales si existen fuentes no públicas fuera de `PROBE_ENV=production-access`.
3. Tras el primer despliegue (o al crear el Worker vacío en **Workers & Pages → Create Worker**), ve a **Settings → Domains & Routes → Add → Custom Domain** y asigna **`archive.tudominio.com`** (asegúrate en el panel de que `workers.dev` y *Preview URLs* permanecen deshabilitados).
4. No habilites *Single Page Application (`single-page-application`)*: los 404 genuinos deben servirse con HTTP `404` mediante `/404.html` generado por `prepare-content.ts`.

### 2.4. Protección obligatoria con Cloudflare Access para edición completa (`private_only`)
Si despliegas el perfil **`complete`** (que incluye textos, escaneos, figuras y tablas de manuales con copyright `publicationStatus: "private_only"`), **es obligatorio proteger ambos dominios** detrás de **Cloudflare Zero Trust → Access → Applications**:

1. Crea una aplicación **Self-hosted** para **`archive.tudominio.com`** (ruta `/*`) con método de autenticación autorizado (Email OTP, GitHub, Google u SSO privado) restringido explícitamente a tu correo o lista blanca.
2. Crea o incluye en la misma política de acceso **`media.tudominio.com`** (ruta `/*`) **usando el mismo dominio de sesión/organización Access**, de modo que al autenticarse en `archive.*` el navegador incluya la cookie de autorización o política compatible al cargar `<img src="https://media.tudominio.com/...">` (o sirviendo ambos en subdominios del mismo dominio raíz bajo Access).
3. Para uso estrictamente abierto al público sin credenciales ni material protegido, utiliza exclusivamente **`PROBE_PROFILE=public`** (`--allow-reduced` si se exige explícitamente en entorno productivo `production-public`).

### 2.5. Alertas de facturación (mitigación ante ausencia de *hard cap*)
1. En **Manage Account → Billing → Billing Notifications**, crea alertas tempranas para **R2 Storage / Class A / Class B** en umbrales bajos (por ejemplo `$1`, `$5` y `$10 USD`).
2. Ten presente que las alertas notifican pero **no detienen el servicio automáticamente**. Si alguna vez detectaras tráfico anómalo, retira temporalmente el Custom Domain del bucket R2 (`media.*`) mientras diagnosticas; los objetos permanecen intactos.

---

## 3. Tokens y credenciales con mínimo privilegio (separación por rol)

**Nunca utilices la *Global API Key*** ni reutilices el mismo token entre roles. Crea credenciales independientes:

| Rol operativo | Tipo de credencial | Permisos mínimos estrictos | Ámbito | Dónde se guarda |
| :--- | :--- | :--- | :--- | :--- |
| **1. Despliegue web (`wrangler`)** | API Token (Cloudflare Dashboard → *My Profile → API Tokens*) | `Account : Workers Scripts : Edit`, `Zone : Workers Routes : Edit` (y `Access: Apps` solo si automatizas Access) | Solo cuenta + zona del dominio | Variable `CLOUDFLARE_API_TOKEN` en `.env` local (`chmod 0600`) o shell de sesión |
| **2. Subida R2 (`rclone copy`)** | R2 API Token (S3 Auth) — *R2 → Manage R2 API Tokens* | **Object Read & Write** | **Solo bucket `probe-archive-media`** | `~/.config/rclone/rclone.conf` (`chmod 0600`) |
| **3. Auditoría / verificación HTTP** | Token de solo lectura (si Access está activo: Service Token) | **Read-only** o *Access Service Token* (`CF-Access-Client-Id` / `Secret`) | Solo lectura sobre rutas HTTP | Shell temporal durante `release:verify` |
| **4. Bucket privado de backup (opcional)** | R2 API Token S3 dedicado | **Object Read & Write** | **Solo bucket `probe-archive-backups`** (nunca el bucket público/media) | Perfil separado `[r2-probe-backup]` en `rclone.conf` (`chmod 0600`) |

---

## 4. Configuración local segura (`rclone`, `wrangler` y `.env`)

### 4.1. Archivo `.env` local (excluido de Git)
Copia la plantilla versionada [`.env.example`](../.env.example) a `.env` y restringe permisos:

```bash
cp .env.example .env
chmod 0600 .env
```

Rellena con tus valores reales de producción (para la edición completa tras Cloudflare Access):

```dotenv
PROBE_PROFILE=complete
PROBE_ENV=production-access
PROBE_INDEXING_POLICY=noindex
PROBE_MEDIA_VERSIONING=content-hash

SITE_URL=https://archive.tudominio.com
PUBLIC_MEDIA_BASE_URL=https://media.tudominio.com

CLOUDFLARE_ACCOUNT_ID=<tu-account-id-32-hex>
CLOUDFLARE_PROJECT_NAME=probe-archive
R2_BUCKET_NAME=probe-archive-media
R2_S3_ENDPOINT=https://<tu-account-id-32-hex>.r2.cloudflarestorage.com
RCLONE_REMOTE_NAME=r2-probe
R2_UPLOAD_TRANSFERS=16
R2_UPLOAD_CHECKERS=32
```

Y exporta en tu sesión (sin guardarlo en archivos rastreados):

```bash
export CLOUDFLARE_API_TOKEN="<token-deploy-workers-minimo>"
```

### 4.2. Configuración segura de `rclone` oficial `v1.76.0` (`~/.config/rclone/rclone.conf`)
Verifica que dispones de **`rclone` oficial `v1.76.0` o superior** (no `rclone 1.60.1-DEV` de Ubuntu `apt`, que falla con **HTTP 501** en comprobaciones S3 de Cloudflare R2 y falla al actualizarse con `selfupdate` por firma inválida). Puedes instalar y verificar por GPG + SHA-256 la versión oficial `1.76.0`:

```bash
# En local dentro de workspace/.tools/sysroot (sin sudo) o vía pnpm bootstrap:tools:
node scripts/install-rclone.mjs --sysroot workspace/.tools/sysroot
# O a nivel de sistema (como usa GitHub Actions CI):
# node scripts/install-rclone.mjs --system
pnpm probe doctor --require-release-tools
```

```bash
mkdir -p ~/.config/rclone
chmod 0700 ~/.config/rclone
```

Crea o edita `~/.config/rclone/rclone.conf` (`chmod 0600`):

```ini
[r2-probe]
type = s3
provider = Cloudflare
access_key_id = <R2_ACCESS_KEY_ID>
secret_access_key = <R2_SECRET_ACCESS_KEY>
endpoint = https://<CLOUDFLARE_ACCOUNT_ID>.r2.cloudflarestorage.com
acl = private
no_check_bucket = true
```

```bash
chmod 0600 ~/.config/rclone/rclone.conf
```

> Verifica conectividad de solo listado antes de subir nada:
> `workspace/.tools/sysroot/usr/bin/rclone lsjson r2-probe:probe-archive-media`

---

## 5. Flujo operativo estándar de publicación y rollback

### 5.1. Preparar, validar y previsualizar en dos orígenes antes de tocar Cloudflare

```bash
# 1. Preparar release inmutable bajo workspace/releases/<releaseId>/
pnpm release:prepare --verify-originals

# 2. Validar hashes, límites Workers (<=20.000 archivos, <=25 MiB), _headers, 404 y 100 % URLs multimedia
pnpm release:validate

# 3. Probar localmente con dos servidores independientes (web + media R2 simulado)
pnpm release:preview
```

### 5.2. Planificar y subir medios nuevos a R2 sin sobrescribir ni borrar versiones previas

```bash
# 4. Calcular diff exacto respecto al bucket R2 real (objetos nuevos vs reutilizados)
R2_USE_REMOTE_PLAN=1 pnpm release:plan

# 5. Simulación dry-run (0 transferencias reales)
pnpm release:upload-media --dry-run

# 6. Subida incremental idempotente (usa rclone copy --ignore-existing, NUNCA sync --delete)
pnpm release:upload-media
```

### 5.3. Desplegar Workers Static Assets y verificar por HTTP real

```bash
# 7. Validar con Wrangler en dry-run
pnpm release:deploy --dry-run

# 8. Desplegar web estática a Cloudflare (bloquea si mediaUploaded=false)
pnpm release:deploy

# 9. Verificar HTTP 200/404, MIME (.md, .jsonl, .wasm), Cache-Control, CSP, JSONL técnicos e imágenes R2
# Con Cloudflare Access activo, exporta CF_ACCESS_CLIENT_ID y CF_ACCESS_CLIENT_SECRET (Service Token):
# CF_ACCESS_CLIENT_ID="..." CF_ACCESS_CLIENT_SECRET="..." pnpm release:verify
pnpm release:verify
```

### 5.4. Rollback coordinado inmediato (sin re-subir medios)
Como cada imagen en R2 incluye `<sha12>` en su ruta (`p0060.<sha12>.web.webp`), el release anterior sigue teniendo todos sus medios íntegros en R2:

```bash
# Listar releases retenidos
pnpm release:list

# Comprobar y ejecutar rollback al release anterior (0 B multimedia re-subidos)
pnpm release:rollback --to <releaseId-anterior> --dry-run
pnpm release:rollback --to <releaseId-anterior>
```

### 5.5. Limpieza segura de objetos huérfanos en R2
Calcula siempre la unión de todos los objetos referenciados por los últimos `N` releases retenidos antes de proponer borrados. **Por defecto solo simula (`dryRun: true`)**:

```bash
pnpm release:prune-media --keep-last 5 --dry-run
# Solo cuando decidas ejecutar la limpieza real tras revisar la lista de huérfanos:
# pnpm release:prune-media --keep-last 5 --execute-delete --confirm-target "r2-probe:probe-archive-media"
```
