-- migrate:up
SET lock_timeout = '5s';

CREATE TABLE fuel_segment_recalc_requests (
  segment_id UUID PRIMARY KEY REFERENCES fuel_segments(id) ON DELETE CASCADE,
  reason TEXT NOT NULL
    CHECK (reason IN ('carga', 'correccion', 'punto_atrasado', 'veredicto', 'reintento_osrm')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT
);
CREATE INDEX fuel_segment_recalc_due_idx
  ON fuel_segment_recalc_requests (next_attempt_at);

CREATE TABLE fuel_gap_estimates (
  from_point_id UUID NOT NULL,
  from_origin_time TIMESTAMPTZ NOT NULL,
  to_point_id UUID NOT NULL,
  to_origin_time TIMESTAMPTZ NOT NULL,
  from_lat NUMERIC(9, 6) NOT NULL,
  from_lng NUMERIC(9, 6) NOT NULL,
  to_lat NUMERIC(9, 6) NOT NULL,
  to_lng NUMERIC(9, 6) NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ruta_disponible', 'fuera_de_cobertura')),
  distance_m INTEGER CHECK (distance_m IS NULL OR distance_m >= 0),
  estimated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (from_point_id, from_origin_time, to_point_id, to_origin_time),
  CONSTRAINT fuel_gap_estimates_outcome_distance CHECK (
    (outcome = 'ruta_disponible') = (distance_m IS NOT NULL)
  )
);

CREATE FUNCTION trip_verdicts_fuel_enqueue()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO fuel_segment_recalc_requests (
    segment_id, reason, requested_at, next_attempt_at, attempts, last_error
  )
  SELECT DISTINCT s.id, 'veredicto', now(), now(), 0, NULL
    FROM fuel_segment_trips st
    JOIN fuel_segments s ON s.id = st.segment_id
   WHERE st.trip_id = NEW.trip_id
     AND s.status = 'cerrado'
     AND s.frozen_at IS NULL
  ON CONFLICT (segment_id) DO UPDATE SET
    reason = EXCLUDED.reason,
    requested_at = now(),
    next_attempt_at = now(),
    last_error = NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trip_verdicts_fuel_enqueue_trigger
  AFTER INSERT OR UPDATE OF verdict ON trip_verdicts
  FOR EACH ROW EXECUTE FUNCTION trip_verdicts_fuel_enqueue();

RESET lock_timeout;

-- migrate:down
DROP TRIGGER IF EXISTS trip_verdicts_fuel_enqueue_trigger ON trip_verdicts;
DROP FUNCTION IF EXISTS trip_verdicts_fuel_enqueue();
DROP TABLE IF EXISTS fuel_gap_estimates;
DROP TABLE IF EXISTS fuel_segment_recalc_requests;
