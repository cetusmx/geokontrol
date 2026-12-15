-- migrate:up
SET lock_timeout = '5s';

CREATE TABLE fuel_loads (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  unit_id UUID NOT NULL REFERENCES units(id),
  occurred_at TIMESTAMPTZ NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  captured_by UUID NOT NULL REFERENCES users(id),
  liters NUMERIC(9, 2) NOT NULL
    CHECK (liters > 0 AND liters = round(liters, 2)),
  cost_mxn NUMERIC(12, 2) NOT NULL
    CHECK (cost_mxn > 0 AND cost_mxn = round(cost_mxn, 2)),
  is_full BOOLEAN NOT NULL,
  note TEXT CHECK (note IS NULL OR (char_length(note) <= 1000 AND length(btrim(note)) > 0)),
  corrected_by UUID REFERENCES users(id),
  corrected_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  CONSTRAINT fuel_loads_no_retroactive CHECK (occurred_at >= captured_at),
  CONSTRAINT fuel_loads_correction_coherent CHECK (
    (corrected_by IS NULL) = (corrected_at IS NULL)
    AND (corrected_at IS NULL OR corrected_at >= captured_at)
  )
);

CREATE INDEX fuel_loads_unit_timeline_idx
  ON fuel_loads (unit_id, occurred_at, captured_at, id);
CREATE INDEX fuel_loads_unit_occurred_idx
  ON fuel_loads (unit_id, occurred_at DESC, id DESC);

CREATE TABLE fuel_load_revisions (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  fuel_load_id UUID NOT NULL REFERENCES fuel_loads(id),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  action TEXT NOT NULL
    CHECK (action IN ('captura', 'correccion', 'foto_adjuntada', 'foto_retirada')),
  actor_id UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_fields TEXT[] NOT NULL DEFAULT '{}',
  snapshot JSONB NOT NULL,
  CONSTRAINT fuel_load_revisions_load_revision_key UNIQUE (fuel_load_id, revision)
);

CREATE INDEX fuel_load_revisions_load_idx
  ON fuel_load_revisions (fuel_load_id, revision DESC);

CREATE FUNCTION fuel_reject_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'fuel_load_revisions es append-only: no admite %', TG_OP;
END;
$$;

CREATE TRIGGER fuel_load_revisions_reject_mutation_trigger
  BEFORE UPDATE OR DELETE ON fuel_load_revisions
  FOR EACH ROW EXECUTE FUNCTION fuel_reject_mutation();

CREATE TRIGGER fuel_load_revisions_reject_truncate_trigger
  BEFORE TRUNCATE ON fuel_load_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION fuel_reject_mutation();

CREATE FUNCTION fuel_loads_no_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'fuel_loads no admite borrado: las cargas se conservan';
END;
$$;

CREATE TRIGGER fuel_loads_no_delete_trigger
  BEFORE DELETE ON fuel_loads
  FOR EACH ROW EXECUTE FUNCTION fuel_loads_no_delete();

RESET lock_timeout;

-- migrate:down
DROP TRIGGER IF EXISTS fuel_loads_no_delete_trigger ON fuel_loads;
DROP FUNCTION IF EXISTS fuel_loads_no_delete();
DROP TRIGGER IF EXISTS fuel_load_revisions_reject_truncate_trigger ON fuel_load_revisions;
DROP TRIGGER IF EXISTS fuel_load_revisions_reject_mutation_trigger ON fuel_load_revisions;
DROP FUNCTION IF EXISTS fuel_reject_mutation();
DROP TABLE IF EXISTS fuel_load_revisions;
DROP TABLE IF EXISTS fuel_loads;
