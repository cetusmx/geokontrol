#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"

if [[ ! -f .env ]]; then
  echo "Error: falta .env en ${ROOT_DIR}. Copia .env.example y configura los valores del entorno." >&2
  exit 1
fi

COMPOSE="docker compose -f infra/docker-compose.yml --env-file .env"

echo "[1/4] Iniciando postgres y osrm..."
${COMPOSE} up -d postgres osrm

echo "[2/4] Aplicando migraciones dbmate..."
${COMPOSE} --profile tools run --rm migrate --wait up

echo "[3/4] Construyendo y levantando api, worker y proxy..."
${COMPOSE} up -d --build api worker proxy

echo "[4/4] Verificando salud de API..."
for i in $(seq 1 20); do
  if ${COMPOSE} exec -T api node -e "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
    echo "Despliegue completado y /health respondió OK."
    exit 0
  fi
  sleep 2
done

echo "Error: API no respondió en /health tras el despliegue." >&2
${COMPOSE} logs --tail=50 api proxy
exit 1
