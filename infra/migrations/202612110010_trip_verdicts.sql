-- migrate:up
-- El cierre del viaje y su veredicto de continuidad (`AD-37`, `AD-38`).
--
-- El contrato de la épica atribuye estas alteraciones a
-- `202612110005_trip_verdicts`, pero en el repositorio ese número ya es el
-- índice del corralón y la migración de los parámetros se adelantó a la `006`
-- (desvío registrado en `deferred-work.md`): la migración del veredicto es la
-- `010`. Los cuatro parámetros de corredor, parada y corralón ya existen y
-- aquí solo se añaden los dos del veredicto (`AD-39`).
--
-- `CREATE TABLE` y los `ALTER` bloquean escrituras mientras corren: con
-- `lock_timeout` corto la migración falla y se reintenta en vez de dejar la
-- ingesta esperando sin límite.
SET lock_timeout = '5s';

CREATE TABLE trip_verdicts (
  trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  verdict TEXT NOT NULL CHECK (verdict IN ('completo', 'incompleto', 'excluido')),
  coverage_ratio NUMERIC(5, 4),
  -- El umbral con el que se calculó, no el vigente: un cambio de parámetro no
  -- reescribe la historia (INV-9).
  threshold NUMERIC(5, 4) NOT NULL,
  rule_version SMALLINT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Congelado al vencer la ventana de reconciliación o al excluirse: un
  -- veredicto congelado no se recalcula (E05-REQ-59).
  frozen_at TIMESTAMPTZ,
  excluded_by UUID REFERENCES users(id),
  exclusion_reason TEXT,
  CONSTRAINT trip_verdicts_coverage_range CHECK (
    coverage_ratio IS NULL OR coverage_ratio BETWEEN 0 AND 1),
  CONSTRAINT trip_verdicts_threshold_range CHECK (threshold BETWEEN 0 AND 1),
  CONSTRAINT trip_verdicts_rule_version_positive CHECK (rule_version >= 1),
  -- Un excluido siempre declara por qué; los demás no declaran exclusión. El
  -- autor es nulo cuando la exclusión viene del sistema —el viaje cancelado— y
  -- lleva autor cuando la decide una persona (`E05-REQ-57`).
  CONSTRAINT trip_verdicts_exclusion_coherent CHECK (
    (verdict = 'excluido' AND exclusion_reason IS NOT NULL
       AND length(btrim(exclusion_reason)) > 0)
    OR (verdict <> 'excluido' AND exclusion_reason IS NULL AND excluded_by IS NULL))
);

ALTER TABLE trips
  ADD COLUMN closed_by UUID REFERENCES users(id),
  ADD COLUMN close_source TEXT
    CHECK (close_source IS NULL OR close_source IN ('automatico', 'manual'));

-- `trips_close_coherent` no puede darse por bueno si hubiera viajes `cerrado`
-- sin `closed_at`: se verifica antes para que la migración falle en ensayo y no
-- en producción (el mensaje nombra las filas incoherentes).
DO $$
DECLARE
  v_bad INTEGER;
BEGIN
  SELECT count(*) INTO v_bad
    FROM trips t
   WHERE (t.status = 'cerrado') <> (t.closed_at IS NOT NULL)
      OR (t.close_source IS NOT NULL AND t.closed_at IS NULL);
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'trips_close_coherent: % viaje(s) incoherentes entre status, closed_at y close_source', v_bad;
  END IF;
END $$;

ALTER TABLE trips
  ADD CONSTRAINT trips_close_coherent CHECK (
    (status = 'cerrado') = (closed_at IS NOT NULL)
    AND (close_source IS NULL OR closed_at IS NOT NULL));

ALTER TABLE company_settings
  ADD COLUMN verdict_min_coverage NUMERIC(5, 4) NOT NULL DEFAULT 0.8000
    CHECK (verdict_min_coverage BETWEEN 0 AND 1),
  ADD COLUMN verdict_reconciliation_hours INTEGER NOT NULL DEFAULT 72
    CHECK (verdict_reconciliation_hours BETWEEN 1 AND 720);

-- La ventana de reconciliación y el guardián de los trabajos recorren los
-- viajes por cierre; la cobertura los lee por unidad y salida real.
CREATE INDEX trips_unit_started_idx ON trips (unit_id, started_at);
CREATE INDEX trips_closed_at_idx ON trips (closed_at) WHERE closed_at IS NOT NULL;

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP INDEX IF EXISTS trips_closed_at_idx;
DROP INDEX IF EXISTS trips_unit_started_idx;

ALTER TABLE IF EXISTS company_settings
  DROP COLUMN IF EXISTS verdict_reconciliation_hours,
  DROP COLUMN IF EXISTS verdict_min_coverage;

ALTER TABLE IF EXISTS trips
  DROP CONSTRAINT IF EXISTS trips_close_coherent;

ALTER TABLE IF EXISTS trips
  DROP COLUMN IF EXISTS close_source,
  DROP COLUMN IF EXISTS closed_by;

DROP TABLE IF EXISTS trip_verdicts;

RESET lock_timeout;
