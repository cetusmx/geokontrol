-- migrate:up
-- Resumen materializado planeado contra real (E08-S1, AD-59..AD-62).
-- Solo encola señales de origen; el constructor vive en apps/api (módulo analysis)
-- y es el único que escribe content/fuel. Sin columna de empresa (AD-1, INV-15).
SET lock_timeout = '5s';

CREATE TABLE analysis_trip_summaries (
  trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (status IN ('pendiente', 'en_calculo', 'listo')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  requested_reason TEXT NOT NULL DEFAULT 'cierre'
    CHECK (requested_reason IN (
      'cierre', 'cancelacion', 'veredicto', 'puntos',
      'combustible', 'backfill', 'version')),
  request_version BIGINT NOT NULL DEFAULT 1 CHECK (request_version >= 1),
  started_at TIMESTAMPTZ,
  started_version BIGINT,
  calculated_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  calculator_version INTEGER NOT NULL DEFAULT 1 CHECK (calculator_version >= 1),
  content_frozen_at TIMESTAMPTZ,
  fuel_frozen_at TIMESTAMPTZ,
  content JSONB,
  fuel JSONB,
  CONSTRAINT analysis_summary_claim_coherent CHECK (
    status <> 'en_calculo' OR (started_at IS NOT NULL AND started_version IS NOT NULL)
  ),
  CONSTRAINT analysis_summary_listo_coherent CHECK (
    status <> 'listo'
    OR (calculated_at IS NOT NULL AND content IS NOT NULL AND fuel IS NOT NULL)
  )
);

CREATE INDEX analysis_trip_summaries_pending_idx
  ON analysis_trip_summaries (next_attempt_at, trip_id)
  WHERE status = 'pendiente';

CREATE INDEX analysis_trip_summaries_claim_idx
  ON analysis_trip_summaries (started_at)
  WHERE status = 'en_calculo';

CREATE INDEX trips_analysis_list_idx
  ON trips (operational_date DESC, planned_departure_at DESC, trip_number DESC, id DESC)
  WHERE status IN ('cerrado', 'cancelado');

CREATE FUNCTION analysis_request_summary(p_trip_id UUID, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  -- Solo los viajes terminales tienen resumen consultable; las señales de
  -- combustible o veredicto de un viaje abierto no crean filas huérfanas.
  IF NOT EXISTS (
    SELECT 1 FROM trips t
     WHERE t.id = p_trip_id
       AND t.status IN ('cerrado', 'cancelado')
  ) THEN
    RETURN;
  END IF;

  INSERT INTO analysis_trip_summaries (
    trip_id, status, requested_at, requested_reason, request_version,
    started_at, started_version, next_attempt_at, last_error
  )
  VALUES (p_trip_id, 'pendiente', now(), p_reason, 1, NULL, NULL, now(), NULL)
  ON CONFLICT (trip_id) DO UPDATE
    SET status = 'pendiente',
        requested_at = now(),
        requested_reason = EXCLUDED.requested_reason,
        request_version = analysis_trip_summaries.request_version + 1,
        started_at = NULL,
        started_version = NULL,
        next_attempt_at = now(),
        last_error = NULL
  WHERE analysis_trip_summaries.content_frozen_at IS NULL
     OR analysis_trip_summaries.fuel_frozen_at IS NULL;
END;
$$;

CREATE FUNCTION trips_analysis_enqueue()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IN ('cerrado', 'cancelado') THEN
    PERFORM analysis_request_summary(
      NEW.id,
      CASE WHEN NEW.status = 'cancelado' THEN 'cancelacion' ELSE 'cierre' END
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trips_analysis_enqueue
  AFTER UPDATE OF status, closed_at, closed_by, close_source, cancelled_at,
    cancel_reason, started_at, planned_departure_at, planned_return_at ON trips
  FOR EACH ROW
  EXECUTE FUNCTION trips_analysis_enqueue();

CREATE FUNCTION trip_verdicts_analysis_enqueue()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM analysis_request_summary(NEW.trip_id, 'veredicto');
  RETURN NEW;
END;
$$;

CREATE TRIGGER trip_verdicts_analysis_enqueue
  AFTER INSERT OR UPDATE OF verdict, frozen_at, excluded_by, exclusion_reason, evaluated_at
  ON trip_verdicts
  FOR EACH ROW
  EXECUTE FUNCTION trip_verdicts_analysis_enqueue();

CREATE FUNCTION fuel_segment_trips_analysis_enqueue()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM analysis_request_summary(NEW.trip_id, 'combustible');
  END IF;
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.trip_id IS DISTINCT FROM NEW.trip_id) THEN
    PERFORM analysis_request_summary(OLD.trip_id, 'combustible');
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER fuel_segment_trips_analysis_enqueue
  AFTER INSERT OR UPDATE OR DELETE ON fuel_segment_trips
  FOR EACH ROW
  EXECUTE FUNCTION fuel_segment_trips_analysis_enqueue();

CREATE FUNCTION fuel_segments_analysis_enqueue()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_trip_id UUID;
BEGIN
  FOR v_trip_id IN
    SELECT t.id
      FROM trips t
     WHERE t.unit_id = NEW.unit_id
       AND t.status IN ('cerrado', 'cancelado')
       AND COALESCE(t.started_at, t.planned_departure_at)
             <= COALESCE(NEW.closed_at, now())
       AND COALESCE(t.closed_at, now()) >= NEW.opened_at
       AND NOT EXISTS (
             SELECT 1
               FROM analysis_trip_summaries s
              WHERE s.trip_id = t.id
                AND s.fuel_frozen_at IS NOT NULL
           )
  LOOP
    PERFORM analysis_request_summary(v_trip_id, 'combustible');
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER fuel_segments_analysis_enqueue
  AFTER UPDATE OF status, closed_at, completeness, incomplete_reasons, frozen_at, calculated_at
  ON fuel_segments
  FOR EACH ROW
  EXECUTE FUNCTION fuel_segments_analysis_enqueue();

CREATE FUNCTION fuel_recalc_requests_analysis_enqueue()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_segment_id UUID;
  v_trip_id UUID;
BEGIN
  v_segment_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.segment_id ELSE NEW.segment_id END;
  FOR v_trip_id IN
    SELECT DISTINCT st.trip_id
      FROM fuel_segment_trips st
     WHERE st.segment_id = v_segment_id
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM analysis_trip_summaries s
       WHERE s.trip_id = v_trip_id
         AND s.fuel_frozen_at IS NOT NULL
    ) THEN
      PERFORM analysis_request_summary(v_trip_id, 'combustible');
    END IF;
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER fuel_recalc_requests_analysis_enqueue
  AFTER INSERT OR UPDATE OR DELETE ON fuel_segment_recalc_requests
  FOR EACH ROW
  EXECUTE FUNCTION fuel_recalc_requests_analysis_enqueue();

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP TRIGGER IF EXISTS fuel_recalc_requests_analysis_enqueue ON fuel_segment_recalc_requests;
DROP TRIGGER IF EXISTS fuel_segments_analysis_enqueue ON fuel_segments;
DROP TRIGGER IF EXISTS fuel_segment_trips_analysis_enqueue ON fuel_segment_trips;
DROP TRIGGER IF EXISTS trip_verdicts_analysis_enqueue ON trip_verdicts;
DROP TRIGGER IF EXISTS trips_analysis_enqueue ON trips;

DROP FUNCTION IF EXISTS fuel_recalc_requests_analysis_enqueue();
DROP FUNCTION IF EXISTS fuel_segments_analysis_enqueue();
DROP FUNCTION IF EXISTS fuel_segment_trips_analysis_enqueue();
DROP FUNCTION IF EXISTS trip_verdicts_analysis_enqueue();
DROP FUNCTION IF EXISTS trips_analysis_enqueue();
DROP FUNCTION IF EXISTS analysis_request_summary(UUID, TEXT);

DROP INDEX IF EXISTS trips_analysis_list_idx;
DROP TABLE IF EXISTS analysis_trip_summaries;

RESET lock_timeout;
