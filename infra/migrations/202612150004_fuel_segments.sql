-- migrate:up
SET lock_timeout = '5s';

CREATE TABLE fuel_segments (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  unit_id UUID NOT NULL REFERENCES units(id),
  opened_by_load_id UUID NOT NULL UNIQUE REFERENCES fuel_loads(id),
  closed_by_load_id UUID UNIQUE REFERENCES fuel_loads(id),
  opened_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'abierto'
    CHECK (status IN ('abierto', 'cerrado')),
  liters NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (liters >= 0),
  cost_mxn NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (cost_mxn >= 0),
  observed_distance_m BIGINT NOT NULL DEFAULT 0 CHECK (observed_distance_m >= 0),
  estimated_distance_m BIGINT NOT NULL DEFAULT 0 CHECK (estimated_distance_m >= 0),
  distance_m BIGINT NOT NULL DEFAULT 0
    CHECK (distance_m >= 0 AND distance_m = observed_distance_m + estimated_distance_m),
  completeness TEXT NOT NULL DEFAULT 'sin_calcular'
    CHECK (completeness IN ('sin_calcular', 'completo', 'incompleto')),
  incomplete_reasons JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(incomplete_reasons) = 'array'),
  frozen_at TIMESTAMPTZ,
  calculated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fuel_segments_closure_coherent CHECK (
    (status = 'cerrado') = (closed_by_load_id IS NOT NULL)
    AND (status = 'cerrado') = (closed_at IS NOT NULL)
    AND (closed_at IS NULL OR closed_at > opened_at)
    AND (status = 'abierto' OR frozen_at IS NULL OR frozen_at >= closed_at)
  ),
  CONSTRAINT fuel_segments_closed_totals CHECK (
    status = 'abierto' OR (liters > 0 AND cost_mxn > 0)
  ),
  CONSTRAINT fuel_segments_open_not_frozen CHECK (
    status = 'cerrado' OR frozen_at IS NULL
  )
);

CREATE UNIQUE INDEX fuel_segments_open_unit_uidx
  ON fuel_segments (unit_id) WHERE status = 'abierto';
CREATE INDEX fuel_segments_unit_opened_idx
  ON fuel_segments (unit_id, opened_at DESC);
CREATE INDEX fuel_segments_closed_idx
  ON fuel_segments (status, closed_at DESC) WHERE status = 'cerrado';
CREATE INDEX fuel_segments_freeze_candidates_idx
  ON fuel_segments (closed_at) WHERE status = 'cerrado' AND frozen_at IS NULL;

CREATE TABLE fuel_segment_trips (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  segment_id UUID NOT NULL REFERENCES fuel_segments(id) ON DELETE CASCADE,
  trip_id UUID NOT NULL REFERENCES trips(id),
  portion TEXT NOT NULL
    CHECK (portion IN ('completa', 'antes_del_cierre', 'despues_de_apertura', 'entre_cortes')),
  distance_observed_m BIGINT NOT NULL CHECK (distance_observed_m >= 0),
  distance_estimated_m BIGINT NOT NULL CHECK (distance_estimated_m >= 0),
  distance_m BIGINT NOT NULL
    CHECK (distance_m >= 0 AND distance_m = distance_observed_m + distance_estimated_m),
  estimated_gaps JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(estimated_gaps) = 'array'),
  unestimated_gaps JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(unestimated_gaps) = 'array'),
  verdict TEXT CHECK (verdict IS NULL OR verdict IN ('completo', 'incompleto', 'excluido')),
  share_ratio NUMERIC(9, 8) NOT NULL CHECK (share_ratio BETWEEN 0 AND 1),
  liters_attributed NUMERIC(10, 2) NOT NULL CHECK (liters_attributed >= 0),
  cost_mxn_attributed NUMERIC(14, 2) NOT NULL CHECK (cost_mxn_attributed >= 0),
  attribution_kind TEXT NOT NULL DEFAULT 'reparto_del_tramo'
    CHECK (attribution_kind = 'reparto_del_tramo'),
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fuel_segment_trips_segment_trip_key UNIQUE (segment_id, trip_id)
);
CREATE INDEX fuel_segment_trips_trip_idx
  ON fuel_segment_trips (trip_id, segment_id);

CREATE TABLE fuel_segment_comparisons (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  segment_id UUID NOT NULL REFERENCES fuel_segments(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reference_l100km NUMERIC(5, 2)
    CHECK (reference_l100km IS NULL OR (reference_l100km >= 0.01 AND reference_l100km <= 100.00)),
  consumption_l100km NUMERIC(8, 4)
    CHECK (consumption_l100km IS NULL OR consumption_l100km > 0),
  deviation_pct NUMERIC(8, 2),
  is_complete BOOLEAN NOT NULL,
  incomplete_reasons JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(incomplete_reasons) = 'array'),
  is_current BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT fuel_segment_comparisons_segment_version_key UNIQUE (segment_id, version),
  CONSTRAINT fuel_segment_comparisons_complete_coherent CHECK (
    is_complete = (
      reference_l100km IS NOT NULL
      AND consumption_l100km IS NOT NULL
      AND deviation_pct IS NOT NULL
    )
    AND (is_complete OR deviation_pct IS NULL)
  )
);
CREATE UNIQUE INDEX fuel_segment_comparisons_current_uidx
  ON fuel_segment_comparisons (segment_id) WHERE is_current;

CREATE FUNCTION fuel_segments_block_frozen()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.frozen_at IS NOT NULL THEN
    RAISE EXCEPTION 'fuel_segments: el tramo % está congelado', OLD.id;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER fuel_segments_block_frozen_trigger
  BEFORE UPDATE OR DELETE ON fuel_segments
  FOR EACH ROW EXECUTE FUNCTION fuel_segments_block_frozen();

CREATE FUNCTION fuel_segment_children_block_frozen()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_segment_id UUID;
  v_frozen TIMESTAMPTZ;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_segment_id := OLD.segment_id;
    SELECT frozen_at INTO v_frozen FROM fuel_segments WHERE id = v_segment_id;
    IF v_frozen IS NOT NULL THEN
      RAISE EXCEPTION 'fuel_segments: el tramo % está congelado', v_segment_id;
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_segment_id := NEW.segment_id;
    SELECT frozen_at INTO v_frozen FROM fuel_segments WHERE id = v_segment_id;
    IF v_frozen IS NOT NULL THEN
      RAISE EXCEPTION 'fuel_segments: el tramo % está congelado', v_segment_id;
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER fuel_segment_trips_block_frozen_trigger
  BEFORE INSERT OR UPDATE OR DELETE ON fuel_segment_trips
  FOR EACH ROW EXECUTE FUNCTION fuel_segment_children_block_frozen();

CREATE TRIGGER fuel_segment_comparisons_block_frozen_trigger
  BEFORE INSERT OR UPDATE OR DELETE ON fuel_segment_comparisons
  FOR EACH ROW EXECUTE FUNCTION fuel_segment_children_block_frozen();

RESET lock_timeout;

-- migrate:down
DROP TRIGGER IF EXISTS fuel_segment_comparisons_block_frozen_trigger ON fuel_segment_comparisons;
DROP TRIGGER IF EXISTS fuel_segment_trips_block_frozen_trigger ON fuel_segment_trips;
DROP FUNCTION IF EXISTS fuel_segment_children_block_frozen();
DROP TRIGGER IF EXISTS fuel_segments_block_frozen_trigger ON fuel_segments;
DROP FUNCTION IF EXISTS fuel_segments_block_frozen();
DROP TABLE IF EXISTS fuel_segment_comparisons;
DROP TABLE IF EXISTS fuel_segment_trips;
DROP TABLE IF EXISTS fuel_segments;
