-- migrate:up
-- Proyecciones de lectura del seguimiento en vivo (AD-4, AD-32).
-- Ninguna tabla lleva columna de empresa (INV-15): el límite es el despliegue.

-- Una fila por unidad que solo avanza por hora de origen. Guarda su fuente para
-- que la pantalla la declare (INV-1) y su `seq` para el flujo (AD-32).
CREATE TABLE unit_live_position (
  unit_id UUID PRIMARY KEY REFERENCES units(id),
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  origin_time TIMESTAMPTZ NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('localizador', 'telefono')),
  speed_kmh NUMERIC(6, 2) CHECK (speed_kmh >= 0),
  heading_deg SMALLINT CHECK (heading_deg BETWEEN 0 AND 359),
  ignition BOOLEAN,
  point_id UUID NOT NULL,
  seq BIGINT NOT NULL CHECK (seq > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- El lector del flujo pide `seq > cursor`: sin este índice cada consulta
-- escanearía la proyección completa.
CREATE INDEX unit_live_position_seq_idx ON unit_live_position (seq);

-- El pulso de la unidad, de cualquier fuente. Se escribe con todo punto
-- aceptado —también con el atrasado— y es la fuente de `KR-3.1`; el estado de
-- reporte nunca se infiere de la posición viva (AD-32).
CREATE TABLE unit_reporting (
  unit_id UUID PRIMARY KEY REFERENCES units(id),
  last_seen_at TIMESTAMPTZ NOT NULL,
  last_valid_point_at TIMESTAMPTZ,
  last_source TEXT NOT NULL CHECK (last_source IN ('localizador', 'telefono')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Estado de trabajo de la geocerca. La evidencia durable es
-- `geofence_events`; esto solo guarda la transición dentro/fuera (AD-35).
CREATE TABLE unit_geofence_state (
  unit_id UUID NOT NULL REFERENCES units(id),
  geofence_key TEXT NOT NULL,
  inside BOOLEAN NOT NULL,
  since TIMESTAMPTZ NOT NULL,
  evidence_count SMALLINT NOT NULL DEFAULT 0,
  last_point_id UUID,
  PRIMARY KEY (unit_id, geofence_key)
);

-- Foto de lectura del viaje. La escribe solo `apps/api`, que es el único
-- proceso con OSRM; esta historia la lee y la crea vacía (AD-34).
CREATE TABLE trip_live (
  trip_id UUID PRIMARY KEY REFERENCES trips(id),
  next_stop_id UUID REFERENCES trip_stops(id),
  eta_at TIMESTAMPTZ,
  delay_minutes INTEGER,
  distance_remaining_m INTEGER,
  coverage_ratio NUMERIC(5, 4) CHECK (coverage_ratio BETWEEN 0 AND 1),
  point_origin_time TIMESTAMPTZ,
  computed_at TIMESTAMPTZ,
  seq BIGINT NOT NULL
);

CREATE INDEX trip_live_seq_idx ON trip_live (seq);

-- Un solo contador por despliegue numera las tres proyecciones; se incrementa
-- bajo bloqueo de fila, en orden de confirmación (AD-32).
CREATE TABLE telemetry_stream_seq (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_seq BIGINT NOT NULL DEFAULT 0 CHECK (last_seq >= 0)
);

-- La fila existe desde la migración: un lector no puede distinguir «sin
-- eventos» de «contador ausente».
INSERT INTO telemetry_stream_seq (id, last_seq) VALUES (1, 0);

-- migrate:down
DROP TABLE IF EXISTS telemetry_stream_seq;
DROP TABLE IF EXISTS trip_live;
DROP TABLE IF EXISTS unit_geofence_state;
DROP TABLE IF EXISTS unit_reporting;
DROP TABLE IF EXISTS unit_live_position;
