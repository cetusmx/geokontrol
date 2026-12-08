#!/usr/bin/env bash
set -euo pipefail

# Offline script to cut a 200 km OSRM extract around the distribution center,
# compile MLD routing data, and validate ~20 fixed radial routes before swap.
# Reference: AD-13 (not part of runtime dispatch flow).

OSRM_IMAGE="${OSRM_IMAGE:-ghcr.io/project-osrm/osrm-backend:v6.0.0}"
OSMIUM_IMAGE="${OSMIUM_IMAGE:-iboates/osmium:latest}"
RADIUS_KM="${OSRM_REGION_RADIUS_KM:-200}"
OUTPUT_DIR="${OSRM_OUTPUT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/osrm-data}"
SOURCE_PBF="${1:-${OSRM_SOURCE_PBF:-}}"
CD_LAT="${CD_LAT:-}"
CD_LNG="${CD_LNG:-}"

if [[ -z "${SOURCE_PBF}" || ! -f "${SOURCE_PBF}" ]]; then
  echo "Usage: CD_LAT=<lat> CD_LNG=<lng> $0 <path-to-source.osm.pbf>" >&2
  exit 1
fi

if [[ -z "${CD_LAT}" || -z "${CD_LNG}" ]]; then
  echo "Error: CD_LAT and CD_LNG must be set (distribution center coordinates)." >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

BBOX=$(python3 - <<PY
import math
lat = float("${CD_LAT}")
lng = float("${CD_LNG}")
r = float("${RADIUS_KM}")
d_lat = r / 111.32
d_lng = r / (111.32 * max(0.1, math.cos(math.radians(lat))))
print(f"{lng - d_lng:.6f},{lat - d_lat:.6f},{lng + d_lng:.6f},{lat + d_lat:.6f}")
PY
)

echo "Cutting ${RADIUS_KM} km extract around (${CD_LAT}, ${CD_LNG}) bbox=${BBOX}..."
SOURCE_DIR="$(cd "$(dirname "${SOURCE_PBF}")" && pwd)"
SOURCE_FILE="$(basename "${SOURCE_PBF}")"

docker run --rm \
  -v "${SOURCE_DIR}:/src:ro" \
  -v "${WORK_DIR}:/work" \
  "${OSMIUM_IMAGE}" \
  extract --bbox="${BBOX}" "/src/${SOURCE_FILE}" -o /work/region.osm.pbf

echo "Running OSRM extract/partition/customize (${OSRM_IMAGE})..."
docker run --rm -v "${WORK_DIR}:/data" "${OSRM_IMAGE}" osrm-extract -p /opt/car.lua /data/region.osm.pbf
docker run --rm -v "${WORK_DIR}:/data" "${OSRM_IMAGE}" osrm-partition /data/region.osrm
docker run --rm -v "${WORK_DIR}:/data" "${OSRM_IMAGE}" osrm-customize /data/region.osrm

echo "Validating ~20 fixed radial routes against ephemeral osrm-routed..."
CONTAINER_NAME="gk-osrm-validate-$$"
docker run -d --rm --name "${CONTAINER_NAME}" -v "${WORK_DIR}:/data:ro" "${OSRM_IMAGE}" \
  osrm-routed --algorithm mld /data/region.osrm >/dev/null

stop_validator() {
  docker stop "${CONTAINER_NAME}" >/dev/null 2>&1 || true
}
trap 'stop_validator; cleanup' EXIT

sleep 3

VALIDATION_FAILED=0
for i in $(seq 1 20); do
  TARGET_COORDS=$(python3 - <<PY
import math
lat = float("${CD_LAT}")
lng = float("${CD_LNG}")
angle = (2 * math.pi * (${i} - 1)) / 20.0
dist_km = 5.0 + (${i} % 5) * 15.0
d_lat = (dist_km * math.sin(angle)) / 111.32
d_lng = (dist_km * math.cos(angle)) / (111.32 * max(0.1, math.cos(math.radians(lat))))
print(f"{lng + d_lng:.6f},{lat + d_lat:.6f}")
PY
)
  RESP=$(docker exec "${CONTAINER_NAME}" curl -sf \
    "http://localhost:5000/route/v1/driving/${CD_LNG},${CD_LAT};${TARGET_COORDS}?overview=false" || true)
  if [[ -z "${RESP}" || "${RESP}" != *'"code":"Ok"'* ]]; then
    echo "Warning: validation route ${i} (${TARGET_COORDS}) did not return code=Ok" >&2
    VALIDATION_FAILED=$((VALIDATION_FAILED + 1))
  fi
done

stop_validator

if [[ "${VALIDATION_FAILED}" -ge 10 ]]; then
  echo "Aborting swap: ${VALIDATION_FAILED}/20 validation routes failed." >&2
  exit 1
fi

mkdir -p "${OUTPUT_DIR}"
rm -f "${OUTPUT_DIR}"/region.osrm* "${OUTPUT_DIR}"/region.osm.pbf
cp "${WORK_DIR}"/region.osrm* "${OUTPUT_DIR}/"
echo "OSRM extract successfully built and installed in ${OUTPUT_DIR} (failed checks: ${VALIDATION_FAILED}/20)."
