# Infraestructura y Despliegue CI/CD (Geokontrol)

## 1. Desarrollo local (mismo stack que el VPS)

1. Copia `.env.example` a `.env` (gitignored) y deja:
   - `COOKIE_SECURE=false`
   - `SITE_ADDRESS=:80`
   - `PROXY_BIND_HOST=127.0.0.1`
   - `PROXY_HTTP_PORT=8080`
2. Levanta y migra el stack local:
   ```bash
   bash infra/scripts/deploy.sh
   ```
3. Siembra el primer administrador (idempotente):
   ```bash
   docker compose -f infra/docker-compose.yml --env-file .env exec -e SEED_ADMIN_PASSWORD="TuClaveSegura123!" api node apps/api/dist/admin/seed-cli.js
   ```
4. Abre `http://localhost:8080`.

## 2. Despliegue en VPS Ubuntu compartido (con Nginx ya activo en 80/443)

Geokontrol no expone puertos de `postgres`, `osrm`, `api` ni `worker` al host; únicamente `proxy` publica un puerto en `127.0.0.1:${PROXY_HTTP_PORT}` para que el Nginx existente del VPS le reenvíe el subdominio por HTTPS.

1. Verifica un puerto libre en el VPS (ej. `8088`):
   ```bash
   ss -tulpn | grep 8088
   ```
2. Apunta el registro DNS `A` de `tu-subdominio.tudominio.com` a la IP del VPS.
3. Clona el repo en `/opt/geokontrol` (si es privado, autenticado) y corre:
   ```bash
   sudo bash /opt/geokontrol/infra/scripts/vps-bootstrap.sh
   ```
4. Edita `/opt/geokontrol/.env` con:
   - `POSTGRES_PASSWORD=<clave-fuerte>` y `DATABASE_URL` acorde
   - `PROXY_BIND_HOST=127.0.0.1` y `PROXY_HTTP_PORT=8088` (el puerto libre elegido)
   - `SITE_ADDRESS=:80`
   - `COOKIE_SECURE=true`
   - `CORS_ORIGIN=https://tu-subdominio.tudominio.com`
   - `VITE_GOOGLE_MAPS_API_KEY=<tu-api-key>`
5. Ejecuta el primer despliegue:
   ```bash
   cd /opt/geokontrol && bash infra/scripts/deploy.sh
   ```
6. Crea el sitio Nginx en `/etc/nginx/sites-available/geokontrol`:
   ```nginx
   server {
       listen 80;
       server_name tu-subdominio.tudominio.com;

       location / {
           proxy_pass http://127.0.0.1:8088;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
           proxy_buffering off;
       }
   }
   ```
   Activa y emite certificado TLS (si Nginx corre en Docker en lugar del host, agrega este server block a la configuración de tu contenedor Nginx apuntando al IP del gateway o comparte red):
   ```bash
   sudo ln -s /etc/nginx/sites-available/geokontrol /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d tu-subdominio.tudominio.com
   ```
7. Siembra el primer administrador:
   ```bash
   docker compose -f infra/docker-compose.yml --env-file .env exec \
     -e SEED_ADMIN_USERNAME=admin \
     -e SEED_ADMIN_FULL_NAME="Administrador Inicial" \
     -e SEED_ADMIN_PASSWORD="TuPasswordAdminSegura123!" \
     -e SEED_ADMIN_MUST_CHANGE_PASSWORD=true \
     api node apps/api/dist/admin/seed-cli.js
   ```

## 3. CI/CD con GitHub Actions

El workflow [ci-cd.yml](../.github/workflows/ci-cd.yml) corre en cada `push` a `main`:
1. **CI:** `typecheck`, builds, tests `core`/`telemetry`/`analysis`/`fuel`/`worker`/`web`, tests de integración/concurrencia `api` contra `postgres:18-alpine` y validación de Compose.
2. **CD:** Si están configurados los secrets en GitHub (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, opcionales `VPS_PORT`, `VPS_DEPLOY_PATH`), actualiza `/opt/geokontrol` por SSH y ejecuta `bash infra/scripts/deploy.sh`.

## 4. Reconstrucción periódica del extracto OSRM

Si reconstruyes `infra/osrm-data` con `infra/scripts/osrm-build-extract.sh`, actualiza `OSRM_ROUTING_VERSION` en `.env` a un valor nuevo para el extracto/perfil y recrea `osrm` y `api` para que la caché de huecos use la versión nueva (`AD-57`):
```bash
# editar .env: OSRM_ROUTING_VERSION=v2 (o la fecha/versión del extracto)
docker compose -f infra/docker-compose.yml --env-file .env up -d --force-recreate osrm api
```

### Recuperación de solicitudes dead-letter de combustible

Tras corregir OSRM o cambiar `OSRM_ROUTING_VERSION`, reencola las solicitudes dead-letter de tramos no congelados con el runbook SQL versionado:
```bash
docker compose -f infra/docker-compose.yml --env-file .env exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' \
  < infra/scripts/requeue-fuel-dead-letter.sql
```
Un tramo ya congelado no se reabre; la fila dead-letter de un tramo congelado permanece solo como evidencia.
