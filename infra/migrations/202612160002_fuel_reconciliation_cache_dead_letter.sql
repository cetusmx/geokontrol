-- migrate:up
SET lock_timeout = '5s';

ALTER TABLE fuel_gap_estimates
  ADD COLUMN routing_version TEXT NOT NULL DEFAULT 'v1';
ALTER TABLE fuel_gap_estimates
  DROP CONSTRAINT fuel_gap_estimates_pkey,
  ADD CONSTRAINT fuel_gap_estimates_pkey
    PRIMARY KEY (routing_version, from_point_id, from_origin_time, to_point_id, to_origin_time);

ALTER TABLE fuel_segment_recalc_requests
  ADD COLUMN dead_lettered_at TIMESTAMPTZ,
  ADD COLUMN terminal_reason TEXT
    CHECK (terminal_reason IS NULL OR terminal_reason IN ('ruteo_no_disponible')),
  ADD CONSTRAINT fuel_segment_recalc_requests_terminal_coherent
    CHECK ((dead_lettered_at IS NULL) = (terminal_reason IS NULL));

DROP INDEX fuel_segment_recalc_due_idx;
CREATE INDEX fuel_segment_recalc_due_pending_idx
  ON fuel_segment_recalc_requests (next_attempt_at)
  WHERE dead_lettered_at IS NULL;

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
    last_error = NULL,
    dead_lettered_at = NULL,
    terminal_reason = NULL;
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
    attempts = 0,
    last_error = NULL;
  RETURN NEW;
END;
$$;

DROP INDEX IF EXISTS fuel_segment_recalc_due_pending_idx;
DO $$
BEGIN
  IF to_regclass('fuel_segment_recalc_requests') IS NOT NULL THEN
    EXECUTE
      'CREATE INDEX fuel_segment_recalc_due_idx ON fuel_segment_recalc_requests (next_attempt_at)';
  END IF;
END;
$$;

DO $$
BEGIN
  IF to_regclass('fuel_gap_estimates') IS NOT NULL THEN
    EXECUTE $delete$
      DELETE FROM fuel_gap_estimates
       WHERE ctid IN (
         SELECT ctid
           FROM (
             SELECT ctid,
                    ROW_NUMBER() OVER (
                      PARTITION BY from_point_id, from_origin_time, to_point_id, to_origin_time
                      ORDER BY estimated_at DESC, routing_version DESC
                    ) AS rn
               FROM fuel_gap_estimates
           ) ranked
          WHERE rn > 1
       )
    $delete$;
  END IF;
END;
$$;

DO $$
BEGIN
  IF to_regclass('fuel_segment_recalc_requests') IS NOT NULL THEN
    EXECUTE
      'DELETE FROM fuel_segment_recalc_requests WHERE dead_lettered_at IS NOT NULL';
  END IF;
END;
$$;

ALTER TABLE IF EXISTS fuel_segment_recalc_requests
  DROP CONSTRAINT IF EXISTS fuel_segment_recalc_requests_terminal_coherent,
  DROP COLUMN IF EXISTS terminal_reason,
  DROP COLUMN IF EXISTS dead_lettered_at;

ALTER TABLE IF EXISTS fuel_gap_estimates
  DROP CONSTRAINT IF EXISTS fuel_gap_estimates_pkey;
ALTER TABLE IF EXISTS fuel_gap_estimates
  DROP COLUMN IF EXISTS routing_version;
DO $$
BEGIN
  IF to_regclass('fuel_gap_estimates') IS NOT NULL THEN
    EXECUTE
      'ALTER TABLE fuel_gap_estimates ADD CONSTRAINT fuel_gap_estimates_pkey
         PRIMARY KEY (from_point_id, from_origin_time, to_point_id, to_origin_time)';
  END IF;
END;
$$;

RESET lock_timeout;
