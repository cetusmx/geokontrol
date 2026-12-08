#!/usr/bin/env bash
set -euo pipefail

# Bootstrap seguro para VPS Ubuntu compartido (22.04/24.04) donde ya existen Docker y Nginx.
# No detiene ni modifica contenedores ni sitios Nginx existentes.

REPO_URL="${REPO_URL:-https://github.com/cetusmx/geokontrol.git}"
DEPLOY_PATH="${DEPLOY_PATH:-/opt/geokontrol}"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Ejecuta este script con sudo: sudo bash $0" >&2
  exit 1
fi

if ! command -v git >/dev/null 2>&1; then
  apt-get update && apt-get install -y git
fi

if ! command -v docker >/dev/null 2>&1; then
  apt-get update
  apt-get install -y ca-certificates curl gnupg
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

if [[ ! -d "${DEPLOY_PATH}/.git" ]]; then
  git clone "${REPO_URL}" "${DEPLOY_PATH}"
fi

cd "${DEPLOY_PATH}"
if [[ ! -f .env ]]; then
  cp .env.example .env
  sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=true/' .env
  sed -i 's/^SITE_ADDRESS=.*/SITE_ADDRESS=:80/' .env
  sed -i 's/^PROXY_BIND_HOST=.*/PROXY_BIND_HOST=127.0.0.1/' .env
  sed -i 's/^PROXY_HTTP_PORT=.*/PROXY_HTTP_PORT=8088/' .env
  echo "Se creó ${DEPLOY_PATH}/.env desde .env.example (puerto interno por defecto 127.0.0.1:8088)."
fi

cat <<EOF

Bootstrap completado en ${DEPLOY_PATH} sin alterar contenedores ni puertos existentes.

Verifica primero un puerto libre en el VPS (por defecto .env usa 127.0.0.1:8088):
  ss -tulpn | grep -E ':(8088|80|443)\b'

Siguientes pasos:
1. Edita ${DEPLOY_PATH}/.env:
   - POSTGRES_PASSWORD=<clave-fuerte>
   - DATABASE_URL=postgres://geokontrol:<clave-fuerte>@localhost:5432/geokontrol?sslmode=disable
   - PROXY_BIND_HOST=127.0.0.1
   - PROXY_HTTP_PORT=<puerto-libre-ej-8088>
   - COOKIE_SECURE=true
   - CORS_ORIGIN=https://<tu-subdominio.tudominio.com>
   - VITE_GOOGLE_MAPS_API_KEY=<tu-api-key>
2. Despliega los contenedores:
   cd ${DEPLOY_PATH} && bash infra/scripts/deploy.sh
3. Configura Nginx en el host (proxy_pass http://127.0.0.1:<puerto-libre>) y certbot --nginx.
4. Siembra el primer administrador:
   docker compose -f infra/docker-compose.yml --env-file .env exec -e SEED_ADMIN_PASSWORD='<clave-admin>' api node apps/api/dist/admin/seed-cli.js
EOF
