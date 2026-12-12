-- migrate:up
-- Telemetría: historia append-only, particionada por mes (AD-3, INV-17).
-- La tabla padre no guarda filas: solo declara la forma, los índices y el
-- disparador de inmutabilidad que PostgreSQL replica a cada partición.
CREATE TABLE telemetry_points (
  id UUID NOT NULL DEFAULT uuidv7(),
  unit_id UUID NOT NULL REFERENCES units(id),
  device_id UUID REFERENCES devices(id),
  source TEXT NOT NULL CHECK (source IN ('localizador', 'telefono')),
  -- Hora del equipo (o del teléfono corregida) en UTC (INV-2).
  origin_time TIMESTAMPTZ NOT NULL,
  -- Hora del servidor: nunca ordena la historia, solo audita la llegada.
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  speed_kmh NUMERIC(6, 2) CHECK (speed_kmh >= 0),
  heading_deg SMALLINT CHECK (heading_deg BETWEEN 0 AND 359),
  ignition BOOLEAN,
  -- Un punto sin fix se guarda con `valid` en falso: es evidencia, no basura.
  valid BOOLEAN NOT NULL DEFAULT true,
  accuracy_m SMALLINT,
  content_hash BYTEA NOT NULL,
  -- La partición obliga a que la llave primaria incluya la clave de partición.
  PRIMARY KEY (id, origin_time),
  -- Única llave de idempotencia del push y del barrido (AD-29, D-5).
  CONSTRAINT telemetry_points_content_key UNIQUE (origin_time, content_hash)
) PARTITION BY RANGE (origin_time);

-- Se declaran en el padre: PostgreSQL las replica a cada partición.
CREATE INDEX telemetry_points_unit_time_idx ON telemetry_points (unit_id, origin_time DESC);
CREATE INDEX telemetry_points_device_time_idx ON telemetry_points (device_id, origin_time DESC);

-- Inmutabilidad (INV-17). El disparador de fila del padre se clona
-- automáticamente en cada partición, presente y futura; el de TRUNCATE no, y
-- por eso cada partición lleva además su propio guardia de truncado.
CREATE FUNCTION telemetry_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Tabla append-only: % no está permitido (INV-17).', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER telemetry_points_immutable
  BEFORE UPDATE OR DELETE ON telemetry_points
  FOR EACH ROW EXECUTE FUNCTION telemetry_reject_mutation();

CREATE TRIGGER telemetry_points_no_truncate
  BEFORE TRUNCATE ON telemetry_points
  FOR EACH STATEMENT EXECUTE FUNCTION telemetry_reject_mutation();

-- Lo que no resuelve no se tira (D-6). `imei` es nullable porque un sobre
-- inválido puede no traerlo.
CREATE TABLE telemetry_quarantine (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  imei TEXT,
  source TEXT NOT NULL CHECK (source IN ('localizador', 'telefono')),
  origin_time TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reason TEXT NOT NULL
    CHECK (reason IN ('imei_sin_unidad', 'payload_invalido', 'fuera_de_ventana')),
  payload JSONB NOT NULL
);

CREATE TRIGGER telemetry_quarantine_immutable
  BEFORE UPDATE OR DELETE ON telemetry_quarantine
  FOR EACH ROW EXECUTE FUNCTION telemetry_reject_mutation();

CREATE TRIGGER telemetry_quarantine_no_truncate
  BEFORE TRUNCATE ON telemetry_quarantine
  FOR EACH STATEMENT EXECUTE FUNCTION telemetry_reject_mutation();

CREATE INDEX telemetry_quarantine_received_idx ON telemetry_quarantine (received_at DESC);

-- La deduplicación del normalizador busca por (imei, source, origin_time, reason)
-- y por el payload: sin este índice, cada sobre repetido escanea una tabla que
-- no admite limpieza (INV-17).
CREATE INDEX telemetry_quarantine_dedup_idx
  ON telemetry_quarantine (imei, source, origin_time, reason);

-- El cursor vive en la base porque `api` y `worker` son procesos distintos y
-- cualquiera puede reiniciarse (AD-11, AD-30).
CREATE TABLE ingest_cursors (
  device_id UUID PRIMARY KEY REFERENCES devices(id),
  last_origin_time TIMESTAMPTZ NOT NULL,
  last_swept_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Una fila por corrida del barrido; `finished_at` nulo es una corrida en curso
-- y `error` escrito es una corrida que no confirmó el cursor.
CREATE TABLE ingest_runs (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  devices INTEGER NOT NULL DEFAULT 0,
  accepted INTEGER NOT NULL DEFAULT 0,
  duplicated INTEGER NOT NULL DEFAULT 0,
  quarantined INTEGER NOT NULL DEFAULT 0,
  error TEXT
);

CREATE INDEX ingest_runs_started_idx ON ingest_runs (started_at DESC);

-- El mantenimiento cierra las corridas abiertas con `finished_at IS NULL`; el
-- índice parcial evita escanear la tabla entera cada arranque.
CREATE INDEX ingest_runs_open_idx ON ingest_runs (started_at) WHERE finished_at IS NULL;

-- Particiones del mes en curso y los tres siguientes. Los límites van en UTC
-- explícito para que el mes no dependa de la zona de la sesión.
CREATE TABLE telemetry_points_2026_12 PARTITION OF telemetry_points
  FOR VALUES FROM ('2026-12-01 00:00:00+00') TO ('2027-01-01 00:00:00+00');
CREATE TABLE telemetry_points_2027_01 PARTITION OF telemetry_points
  FOR VALUES FROM ('2027-01-01 00:00:00+00') TO ('2027-02-01 00:00:00+00');
CREATE TABLE telemetry_points_2027_02 PARTITION OF telemetry_points
  FOR VALUES FROM ('2027-02-01 00:00:00+00') TO ('2027-03-01 00:00:00+00');
CREATE TABLE telemetry_points_2027_03 PARTITION OF telemetry_points
  FOR VALUES FROM ('2027-03-01 00:00:00+00') TO ('2027-04-01 00:00:00+00');

CREATE TRIGGER telemetry_points_2026_12_no_truncate
  BEFORE TRUNCATE ON telemetry_points_2026_12
  FOR EACH STATEMENT EXECUTE FUNCTION telemetry_reject_mutation();
CREATE TRIGGER telemetry_points_2027_01_no_truncate
  BEFORE TRUNCATE ON telemetry_points_2027_01
  FOR EACH STATEMENT EXECUTE FUNCTION telemetry_reject_mutation();
CREATE TRIGGER telemetry_points_2027_02_no_truncate
  BEFORE TRUNCATE ON telemetry_points_2027_02
  FOR EACH STATEMENT EXECUTE FUNCTION telemetry_reject_mutation();
CREATE TRIGGER telemetry_points_2027_03_no_truncate
  BEFORE TRUNCATE ON telemetry_points_2027_03
  FOR EACH STATEMENT EXECUTE FUNCTION telemetry_reject_mutation();

-- migrate:down
-- Desprender particiones y archivarlas es administración aparte (INV-20);
-- sumar o quitar tablas de telemetría no toca las particiones ya archivadas.
DROP TABLE IF EXISTS ingest_runs;
DROP TABLE IF EXISTS ingest_cursors;
DROP TABLE IF EXISTS telemetry_quarantine;
DROP TABLE IF EXISTS telemetry_points;
-- `CASCADE`: una partición archivada (desprendida del padre) conserva sus
-- disparadores y seguiría referenciando la función; sin cascada el `down` se
-- cae por esa dependencia y la reversión deja de funcionar.
DROP FUNCTION IF EXISTS telemetry_reject_mutation() CASCADE;
