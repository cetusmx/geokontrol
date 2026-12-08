# Infraestructura y Despliegue CI/CD (Geokontrol)

## 1. Desarrollo local (mismo stack que el VPS)

1. Copia `.env.example` a `.env` (gitignored) y deja:
   - `COOKIE_SECURE=false`
   - `SITE_ADDRESS=:80`
   - `PROXY_HTTP_PORT=8080`
   - `PROXY_HTTPS_PORT=8443`
2. Levanta y migra el stack local:
   ```bash
   bash infra/scripts/deploy.sh
   ```
3. Siembra el primer administrador (idempotente):
   ```bash
   docker compose -f infra/docker-compose.yml --env-file .env exec -e SEED_ADMIN_PASSWORD="TuClaveSegura123!" api node apps/api/dist/admin/seed-cli.js
   ```
4. Abre `http://localhost:8080`.

## 2. Aprovisionamiento único del VPS Ubuntu

1. Apunta el registro DNS `A` de tu subdominio a la IP del VPS.
2. En el VPS ejecuta:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/cetusmx/geokontrol/main/infra/scripts/vps-bootstrap.sh | sudo bash
   ```
   (o clona el repo y ejecuta `sudo bash infra/scripts/vps-bootstrap.sh`).
3. Edita `/opt/geokontrol/.env` con `SITE_ADDRESS=tu-subdominio.tudominio.com`, `COOKIE_SECURE=true`, `PROXY_HTTP_PORT=80`, `PROXY_HTTPS_PORT=443`, `POSTGRES_PASSWORD` fuerte y `VITE_GOOGLE_MAPS_API_KEY`.
   Caddy obtendrá y renovará automáticamente el certificado TLS (Let's Encrypt).
4. Ejecuta `bash /opt/geokontrol/infra/scripts/deploy.sh` y siembra el administrador inicial con `seed-cli.js`.

## 3. CI/CD con GitHub Actions

El workflow [ci-cd.yml](../.github/workflows/ci-cd.yml) corre en cada `push` a `main`:
1. **CI:** `typecheck`, builds, tests `core`/`web`, tests de integración/concurrencia `api` contra `postgres:18-alpine` y validación de Compose.
2. **CD:** Si están configurados los secrets de repositorio en GitHub:
   - `VPS_HOST` (IP o dominio del VPS)
   - `VPS_USER` (usuario SSH con permisos Docker, ej. `ubuntu` o `deploy`)
   - `VPS_SSH_KEY` (llave privada SSH sin passphrase para despliegue)
   - `VPS_PORT` (opcional, default `22`)
   - `VPS_DEPLOY_PATH` (opcional, default `/opt/geokontrol`)

   GitHub Actions se conecta por SSH, actualiza `main` y ejecuta `bash infra/scripts/deploy.sh`.
