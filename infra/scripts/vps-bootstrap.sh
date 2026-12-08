#!/usr/bin/env bash
set -euo pipefail

# Bootstrap inicial para VPS Ubuntu (22.04/24.04) — ejecutar como root o con sudo.
# Instala Docker Engine + Compose v2, Git, clona el repo y prepara .env para producción HTTPS.

REPO_URL="${REPO_URL:-https://github.com/cetusmx/geokontrol.git}"
DEPLOY_PATH="${DEPLOY_PATH:-/opt/geokontrol}"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Ejecuta este script con sudo: sudo bash $0" >&2
  exit 1
fi

apt-get update
apt-get install -y ca-certificates curl git gnupg

if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
    ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 22/tcp
  ufw allow 80/tcp
  ufw allow 443/tcp
fi

if [[ ! -d "${DEPLOY_PATH}/.git" ]]; then
  git clone "${REPO_URL}" "${DEPLOY_PATH}"
fi

cd "${DEPLOY_PATH}"
if [[ ! -f .env ]]; then
  cp .env.example .env
  sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=true/' .env
  sed -i 's/^SITE_ADDRESS=.*/SITE_ADDRESS=cambia-tu-subdominio.ejemplo.com/' .env
  sed -i 's/^PROXY_HTTP_PORT=.*/PROXY_HTTP_PORT=80/' .env
  sed -i 's/^PROXY_HTTPS_PORT=.*/PROXY_HTTPS_PORT=443/' .env
  echo "Se creó ${DEPLOY_PATH}/.env desde .env.example."
fi

cat <<EOF

Bootstrap base completado en ${DEPLOY_PATH}.

Siguientes pasos manuales en el VPS:
1. Edita ${DEPLOY_PATH}/.env:
   - POSTGRES_PASSWORD=<clave-fuerte>
   - DATABASE_URL=postgres://geokontrol:<clave-fuerte>@localhost:5432/geokontrol?sslmode=disable
   - SITE_ADDRESS=<tu-subdominio.tudominio.com>
   - CORS_ORIGIN=https://<tu-subdominio.tudominio.com>
   - COOKIE_SECURE=true
   - PROXY_HTTP_PORT=80
   - PROXY_HTTPS_PORT=443
   - VITE_GOOGLE_MAPS_API_KEY=<tu-api-key>
2. Ejecuta el primer despliegue:
   cd ${DEPLOY_PATH} && bash infra/scripts/deploy.sh
3. Siembra el primer administrador:
   docker compose -f infra/docker-compose.yml --env-file .env exec -e SEED_ADMIN_PASSWORD='<clave-admin>' api node apps/api/dist/admin/seed-cli.js
4. Configura los secrets en GitHub (Settings -> Secrets and variables -> Actions):
   - VPS_HOST, VPS_USER, VPS_SSH_KEY (y opcionales VPS_PORT, VPS_DEPLOY_PATH)
EOF
