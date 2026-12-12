-- migrate:up
-- Geocercas y alertas (AD-35, AD-36). La historia 3 les da comportamiento; la
-- historia 2 crea el almacén porque el `snapshot` del flujo ya declara
-- `alerts` y un lector no puede pintar una lista cuyo almacén no existe.
-- Ninguna tabla lleva columna de empresa (INV-15).

-- Solo el corralón es una fila. El corredor se deriva de la ruta planeada
-- vigente y la parada de su pin; su radio es el único radio de corralón del
-- sistema (AD-35).
CREATE TABLE geofences (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  kind TEXT NOT NULL CHECK (kind IN ('corralon', 'sitio')),
  name TEXT NOT NULL,
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  radius_m INTEGER NOT NULL CHECK (radius_m BETWEEN 10 AND 5000),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX geofences_kind_name_uidx ON geofences (kind, lower(name));

-- Evidencia durable de una entrada o salida, append-only (INV-4, INV-17).
-- `geofence_key` es estable y legible: `corralon:<id>`, `corredor:<trip>:<v>`,
-- `parada:<tripStopId>`.
CREATE TABLE geofence_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  unit_id UUID NOT NULL REFERENCES units(id),
  trip_id UUID REFERENCES trips(id),
  geofence_kind TEXT NOT NULL CHECK (geofence_kind IN ('corredor', 'parada', 'corralon', 'sitio')),
  geofence_key TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('entrada', 'salida')),
  origin_time TIMESTAMPTZ NOT NULL,
  point_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- La evaluación por punto es idempotente: el mismo cruce no se duplica.
  CONSTRAINT geofence_events_idempotent UNIQUE (geofence_key, unit_id, event, origin_time)
);

CREATE INDEX geofence_events_unit_time_idx ON geofence_events (unit_id, origin_time DESC);
CREATE INDEX geofence_events_trip_idx ON geofence_events (trip_id, geofence_kind);

CREATE TRIGGER geofence_events_immutable
  BEFORE UPDATE OR DELETE ON geofence_events
  FOR EACH ROW EXECUTE FUNCTION telemetry_reject_mutation();

CREATE TRIGGER geofence_events_no_truncate
  BEFORE TRUNCATE ON geofence_events
  FOR EACH STATEMENT EXECUTE FUNCTION telemetry_reject_mutation();

-- Una alerta es una fila con ciclo de vida y una llave de deduplicación: el
-- índice parcial único deja una sola alerta activa por condición, aunque el
-- ingestor vuelva a ver la misma salida cinco veces (AD-36).
CREATE TABLE alerts (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  type TEXT NOT NULL CHECK (type IN (
    'arranque_sin_telemetria', 'demora', 'salida_de_corredor',
    'corralon_fuera_de_hora', 'envios_abiertos',
    'cierre_sugerido', 'viaje_sin_cerrar')),
  status TEXT NOT NULL DEFAULT 'activa'
    CHECK (status IN ('activa', 'resuelta', 'descartada')),
  unit_id UUID NOT NULL REFERENCES units(id),
  trip_id UUID REFERENCES trips(id),
  trip_stop_id UUID REFERENCES trip_stops(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Hora del hecho —la del punto que la disparó—, no la del reloj del servidor.
  origin_time TIMESTAMPTZ NOT NULL,
  dedupe_key TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Se toma al abrir y al resolver, para que la resolución también viaje por
  -- el flujo (AD-32).
  seq BIGINT NOT NULL CHECK (seq > 0),
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES users(id),
  resolution_note TEXT
);

CREATE UNIQUE INDEX alerts_active_dedupe_uidx ON alerts (dedupe_key) WHERE status = 'activa';
CREATE INDEX alerts_status_opened_idx ON alerts (status, opened_at DESC);
CREATE INDEX alerts_trip_idx ON alerts (trip_id);
CREATE INDEX alerts_seq_idx ON alerts (seq);

-- El corralón se siembra desde el centro de distribución solo cuando ya está
-- configurado y no hay fila. Sin centro, el ingestor no inventa una geocerca:
-- no evalúa corralón y `GET /telemetry/ingest/status` lo declara ausente.
INSERT INTO geofences (kind, name, lat, lng, radius_m)
SELECT 'corralon', 'Corralón', cs.dist_center_lat, cs.dist_center_lng, 200
  FROM company_settings cs
 WHERE cs.id = 1
   AND cs.dist_center_lat IS NOT NULL
   AND cs.dist_center_lng IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM geofences g WHERE g.kind = 'corralon');

-- migrate:down
DROP TABLE IF EXISTS alerts;
DROP TABLE IF EXISTS geofence_events;
DROP TABLE IF EXISTS geofences;
