-- migrate:up
CREATE TABLE osrm_validations (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  requested_by UUID NOT NULL REFERENCES users(id),
  origin_lat NUMERIC(9, 6) NOT NULL,
  origin_lng NUMERIC(9, 6) NOT NULL,
  dest_lat NUMERIC(9, 6) NOT NULL,
  dest_lng NUMERIC(9, 6) NOT NULL,
  outcome TEXT NOT NULL CHECK (
    outcome IN ('ruta_disponible', 'fuera_de_cobertura', 'ruteo_no_disponible')
  ),
  eta_seconds INTEGER,
  distance_meters INTEGER,
  snap_distance_meters INTEGER,
  http_status INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX osrm_validations_requested_by_created_idx
  ON osrm_validations (requested_by, created_at DESC);

CREATE TABLE operational_incidents (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  incident_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  osrm_validation_id UUID REFERENCES osrm_validations(id),
  detail JSONB NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX operational_incidents_created_at_idx
  ON operational_incidents (created_at DESC);

-- migrate:down
DROP TABLE IF EXISTS operational_incidents;
DROP TABLE IF EXISTS osrm_validations;
