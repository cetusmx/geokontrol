-- migrate:up
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION trip_verdicts_fuel_enqueue()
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
    attempts = 0,
    last_error = NULL;
  RETURN NEW;
END;
$$;

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION trip_verdicts_fuel_enqueue()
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

RESET lock_timeout;
