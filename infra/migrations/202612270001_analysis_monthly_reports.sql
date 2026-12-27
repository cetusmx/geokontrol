-- migrate:up
-- E06 Comparación histórica: periodo mensual cerrado, informe inmutable de
-- consumo/referencia y auditoría de exportaciones. Ninguna tabla lleva
-- columna de empresa (AD-1, INV-15). Solo E06 escribe estas tablas; lee sin
-- recalcular tablas de E02/E04/E05/E07/E08.
SET lock_timeout = '5s';

ALTER TABLE company_settings
  ADD COLUMN monthly_min_comparable_trips INTEGER NOT NULL DEFAULT 3
    CHECK (monthly_min_comparable_trips BETWEEN 1 AND 100),
  ADD COLUMN monthly_min_comparable_km NUMERIC(10, 1) NOT NULL DEFAULT 100.0
    CHECK (monthly_min_comparable_km >= 0 AND monthly_min_comparable_km <= 100000);

CREATE FUNCTION analysis_immutable_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Tabla inmutable de análisis E06: % no está permitido.', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TABLE analysis_monthly_reports (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  period_month DATE NOT NULL UNIQUE
    CHECK (period_month = date_trunc('month', period_month)::date),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ NOT NULL CHECK (closed_at <= generated_at),
  close_reason TEXT NOT NULL CHECK (close_reason IN ('viajes_congelados', 'ventana_vencida')),
  timezone TEXT NOT NULL DEFAULT 'America/Mexico_City',
  reconciliation_hours INTEGER NOT NULL CHECK (reconciliation_hours BETWEEN 1 AND 720),
  min_comparable_trips INTEGER NOT NULL CHECK (min_comparable_trips BETWEEN 1 AND 100),
  min_comparable_km NUMERIC(10, 1) NOT NULL CHECK (min_comparable_km >= 0),
  calculator_version INTEGER NOT NULL CHECK (calculator_version >= 1),
  tracker_definition_code TEXT NOT NULL CHECK (tracker_definition_code IN ('vinculo_vigente_en_mes')),
  tracker_definition_status TEXT NOT NULL CHECK (tracker_definition_status IN ('propuesta_pendiente', 'aprobada')),
  method_note TEXT NOT NULL CHECK (length(btrim(method_note)) > 0),
  empty BOOLEAN NOT NULL,
  source_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_snapshot) = 'object'),
  coverage JSONB NOT NULL CHECK (jsonb_typeof(coverage) = 'object'),
  fleet_context JSONB NOT NULL CHECK (jsonb_typeof(fleet_context) = 'object'),
  fleet_metrics JSONB NOT NULL CHECK (jsonb_typeof(fleet_metrics) = 'object'),
  unit_coverage JSONB NOT NULL CHECK (jsonb_typeof(unit_coverage) = 'object'),
  out_of_period JSONB NOT NULL DEFAULT '{"count":0,"trips":[]}'::jsonb
    CHECK (jsonb_typeof(out_of_period) = 'object')
);

CREATE TABLE analysis_monthly_unit_reports (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  report_id UUID NOT NULL REFERENCES analysis_monthly_reports(id) ON DELETE CASCADE,
  period_month DATE NOT NULL REFERENCES analysis_monthly_reports(period_month) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES units(id),
  unit_code TEXT NOT NULL,
  unit_plate TEXT,
  unit_is_active BOOLEAN NOT NULL,
  has_tracker BOOLEAN NOT NULL DEFAULT false,
  comparability_state TEXT NOT NULL CHECK (comparability_state IN
    ('comparable', 'sin_referencia', 'muestra_insuficiente', 'sin_datos_suficientes')),
  comparable BOOLEAN NOT NULL CHECK (comparable = (comparability_state = 'comparable')),
  sample_status TEXT NOT NULL CHECK (sample_status IN ('suficiente', 'insuficiente', 'sin_datos')),
  comparable_trips INTEGER NOT NULL CHECK (comparable_trips >= 0),
  total_trips INTEGER NOT NULL CHECK (total_trips >= 0),
  period_distance_km NUMERIC(12, 2) NOT NULL CHECK (period_distance_km >= 0),
  has_reference BOOLEAN NOT NULL CHECK (has_reference = (reference_l100km IS NOT NULL)),
  reference_l100km NUMERIC(5, 2) CHECK (reference_l100km IS NULL OR reference_l100km BETWEEN 0.01 AND 100.00),
  reference_source TEXT NOT NULL CHECK (reference_source IN ('fuel_segment_comparisons', 'units_snapshot', 'ninguna')),
  consumption JSONB NOT NULL CHECK (jsonb_typeof(consumption) = 'object'),
  deviation JSONB NOT NULL CHECK (jsonb_typeof(deviation) = 'object'),
  expected_time JSONB NOT NULL CHECK (jsonb_typeof(expected_time) = 'object'),
  arrival JSONB NOT NULL CHECK (jsonb_typeof(arrival) = 'object'),
  comparisons JSONB NOT NULL CHECK (jsonb_typeof(comparisons) = 'object'),
  coverage JSONB NOT NULL CHECK (jsonb_typeof(coverage) = 'object'),
  raw_data JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(raw_data) = 'object'),
  CONSTRAINT analysis_monthly_unit_reports_report_unit_key UNIQUE (report_id, unit_id),
  CONSTRAINT analysis_monthly_unit_reports_period_unit_key UNIQUE (period_month, unit_id),
  CONSTRAINT analysis_monthly_unit_reports_trips_check CHECK (comparable_trips <= total_trips),
  CONSTRAINT analysis_monthly_unit_reports_reference_check CHECK ((reference_l100km IS NULL) = (reference_source = 'ninguna'))
);

CREATE TABLE analysis_monthly_report_trips (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  report_id UUID NOT NULL REFERENCES analysis_monthly_reports(id) ON DELETE CASCADE,
  period_month DATE NOT NULL,
  unit_id UUID NOT NULL REFERENCES units(id),
  trip_id UUID NOT NULL REFERENCES trips(id),
  trip_number INTEGER NOT NULL,
  operational_date DATE NOT NULL,
  trip_status TEXT NOT NULL CHECK (trip_status IN ('asignado', 'en_curso', 'cerrado', 'cancelado')),
  comparable BOOLEAN NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('comparable','cancelado','excluido','incompleto','sin_veredicto','resumen_pendiente','resumen_en_calculo','sin_congelar','viaje_abierto','sin_ruta','evidencia_insuficiente','fuera_de_periodo')),
  reason_code TEXT CHECK (reason_code IS NULL OR reason_code IN ('cancelado','excluido','incompleto','sin_veredicto','resumen_pendiente','resumen_en_calculo','sin_congelar','viaje_abierto','sin_ruta_planeada','sin_puntos_validos','puntos_insuficientes','tiempo_incompleto','fuera_de_periodo')),
  reason_detail TEXT,
  is_load_only BOOLEAN NOT NULL DEFAULT false,
  delivery_stop_count INTEGER NOT NULL DEFAULT 0 CHECK (delivery_stop_count >= 0),
  verdict TEXT CHECK (verdict IS NULL OR verdict IN ('completo','incompleto','excluido')),
  verdict_frozen_at TIMESTAMPTZ,
  excluded_by UUID REFERENCES users(id),
  excluded_by_name TEXT,
  excluded_at TIMESTAMPTZ,
  exclusion_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  summary_status TEXT CHECK (summary_status IS NULL OR summary_status IN ('pendiente','en_calculo','listo')),
  summary_calculated_at TIMESTAMPTZ,
  content_frozen_at TIMESTAMPTZ,
  fuel_frozen_at TIMESTAMPTZ,
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metrics) = 'object'),
  fuel JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(fuel) = 'object'),
  CONSTRAINT analysis_monthly_report_trips_report_trip_key UNIQUE (report_id, trip_id),
  CONSTRAINT analysis_monthly_report_trips_comparable_check CHECK (
    comparable = (label = 'comparable')
    AND ((comparable AND reason_code IS NULL) OR (NOT comparable AND reason_code IS NOT NULL))
  ),
  CONSTRAINT analysis_monthly_report_trips_period_check CHECK (
    (reason_code = 'fuera_de_periodo' AND label = 'fuera_de_periodo' AND NOT comparable)
    OR (reason_code IS DISTINCT FROM 'fuera_de_periodo'
        AND operational_date >= date_trunc('month', period_month)::date
        AND operational_date < (period_month + interval '1 month')::date)
  )
);

CREATE TABLE analysis_monthly_report_segments (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  report_id UUID NOT NULL REFERENCES analysis_monthly_reports(id) ON DELETE CASCADE,
  period_month DATE NOT NULL,
  unit_id UUID NOT NULL REFERENCES units(id),
  segment_id UUID NOT NULL,
  segment_status TEXT NOT NULL CHECK (segment_status IN ('abierto', 'cerrado')),
  opened_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  liters NUMERIC(12, 2) CHECK (liters IS NULL OR liters >= 0),
  cost_mxn NUMERIC(14, 2) CHECK (cost_mxn IS NULL OR cost_mxn >= 0),
  completeness TEXT NOT NULL CHECK (completeness IN ('sin_calcular', 'completo', 'incompleto')),
  incomplete_reasons JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(incomplete_reasons) = 'array'),
  reason_codes JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(reason_codes) = 'array'),
  frozen_at TIMESTAMPTZ,
  calculated_at TIMESTAMPTZ,
  attribution_kind TEXT NOT NULL DEFAULT 'reparto_del_tramo' CHECK (attribution_kind = 'reparto_del_tramo'),
  CONSTRAINT analysis_monthly_report_segments_report_segment_key UNIQUE (report_id, segment_id),
  CONSTRAINT analysis_monthly_report_segments_open_check CHECK ((segment_status = 'abierto') = (closed_at IS NULL))
);

CREATE TABLE analysis_manager_decisions (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 500),
  metric TEXT NOT NULL CHECK (metric IN ('consumo','desvio_sostenido','diferencia_esperada_tiempo','arribo_por_parada')),
  scope TEXT NOT NULL,
  unit_id UUID REFERENCES units(id),
  effect_period DATE NOT NULL CHECK (effect_period = date_trunc('month', effect_period)::date),
  before_period DATE NOT NULL CHECK (before_period = (effect_period - interval '1 month')::date),
  before_state TEXT NOT NULL CHECK (before_state IN ('comparable', 'no_comparable', 'pendiente_cierre')),
  before_value JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(before_value) = 'object'),
  after_period DATE NOT NULL CHECK (after_period = effect_period),
  after_state TEXT NOT NULL DEFAULT 'pendiente_cierre' CHECK (after_state IN ('pendiente_cierre', 'comparable', 'no_comparable')),
  after_value JSONB CHECK (after_value IS NULL OR jsonb_typeof(after_value) = 'object'),
  after_filled_at TIMESTAMPTZ,
  next_period DATE NOT NULL CHECK (next_period = (effect_period + interval '1 month')::date),
  next_state TEXT NOT NULL DEFAULT 'pendiente_cierre' CHECK (next_state IN ('pendiente_cierre', 'comparable', 'no_comparable')),
  next_value JSONB CHECK (next_value IS NULL OR jsonb_typeof(next_value) = 'object'),
  next_result TEXT NOT NULL DEFAULT 'pendiente' CHECK (next_result IN ('pendiente', 'sostiene', 'no_sostiene', 'no_medible')),
  next_evaluated_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'en_seguimiento', 'medido', 'no_medible')),
  effect_state TEXT NOT NULL DEFAULT 'pendiente' CHECK (effect_state IN ('pendiente', 'medido', 'no_medible')),
  effect_value JSONB CHECK (effect_value IS NULL OR jsonb_typeof(effect_value) = 'object'),
  effect_measured_at TIMESTAMPTZ,
  cites_decision_id UUID REFERENCES analysis_manager_decisions(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_by UUID REFERENCES users(id),
  published_at TIMESTAMPTZ,
  CONSTRAINT analysis_manager_decisions_scope_check CHECK (
    (scope = 'unidad' AND unit_id IS NOT NULL) OR (scope = 'flota' AND unit_id IS NULL)
  ),
  CONSTRAINT analysis_manager_decisions_citation_self_check CHECK (cites_decision_id IS NULL OR cites_decision_id <> id),
  CONSTRAINT analysis_manager_decisions_publication_check CHECK (
    (status = 'borrador' AND published_at IS NULL AND published_by IS NULL)
    OR (status <> 'borrador' AND published_at IS NOT NULL AND published_by IS NOT NULL)
  ),
  CONSTRAINT analysis_manager_decisions_effect_check CHECK (
    (status = 'borrador' AND effect_state = 'pendiente' AND after_state = 'pendiente_cierre' AND after_value IS NULL AND next_result = 'pendiente')
    OR (status = 'en_seguimiento' AND effect_state = 'pendiente' AND after_state = 'pendiente_cierre')
    OR (status = 'medido' AND effect_state = 'medido' AND after_state = 'comparable'
        AND effect_value IS NOT NULL AND after_value IS NOT NULL)
    OR (status = 'no_medible' AND effect_state = 'no_medible' AND after_state = 'no_comparable'
        AND effect_value IS NOT NULL AND after_value IS NOT NULL)
  ),
  CONSTRAINT analysis_manager_decisions_after_check CHECK (
    (after_state = 'pendiente_cierre') = (after_value IS NULL)
    AND ((after_value IS NULL) = (after_filled_at IS NULL))
  ),
  CONSTRAINT analysis_manager_decisions_next_check CHECK (
    (next_state = 'pendiente_cierre') = (next_value IS NULL)
    AND (next_result = 'pendiente' OR next_value IS NOT NULL)
  ),
  CONSTRAINT analysis_manager_decisions_effect_coherent CHECK (
    (effect_state = 'pendiente') = (effect_value IS NULL)
    AND (effect_state = 'pendiente') = (effect_measured_at IS NULL)
  )
);

CREATE TABLE analysis_decision_audit_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  decision_id UUID NOT NULL REFERENCES analysis_manager_decisions(id),
  action TEXT NOT NULL CHECK (action IN ('creada','actualizada','publicada','correccion_creada','citada_por','antes_capturado','despues_calculado','periodo_siguiente_evaluado','estado_cambiado')),
  actor_id UUID REFERENCES users(id),
  actor_name TEXT NOT NULL CHECK (length(btrim(actor_name)) > 0),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  scope_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(scope_snapshot) = 'object'),
  detail JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object')
);

CREATE TABLE analysis_export_audit_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  report_id UUID NOT NULL REFERENCES analysis_monthly_reports(id),
  period_month DATE NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('csv', 'impresion')),
  scope TEXT NOT NULL CHECK (scope IN ('flota', 'unidad')),
  unit_id UUID REFERENCES units(id),
  unit_code TEXT,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(filters) = 'object'),
  row_count INTEGER CHECK (row_count IS NULL OR row_count >= 0),
  actor_id UUID NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL CHECK (length(btrim(actor_name)) > 0),
  exported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT analysis_export_audit_scope_check CHECK (
    (scope = 'unidad' AND unit_id IS NOT NULL) OR (scope = 'flota' AND unit_id IS NULL)
  ),
  CONSTRAINT analysis_export_audit_row_count_check CHECK (format = 'csv' OR row_count IS NULL)
);

CREATE TABLE analysis_monthly_close_queue (
  period_month DATE PRIMARY KEY CHECK (period_month = date_trunc('month', period_month)::date),
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_proceso')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  first_deferred_at TIMESTAMPTZ,
  CONSTRAINT analysis_monthly_close_queue_claim_check CHECK (status <> 'en_proceso' OR started_at IS NOT NULL)
);

CREATE INDEX analysis_monthly_unit_reports_report_order_idx
  ON analysis_monthly_unit_reports (report_id, unit_is_active DESC, unit_code ASC);
CREATE INDEX analysis_monthly_unit_reports_period_state_idx
  ON analysis_monthly_unit_reports (period_month, comparability_state);
CREATE INDEX analysis_monthly_report_trips_report_order_idx
  ON analysis_monthly_report_trips (report_id, operational_date DESC, trip_number DESC, trip_id DESC);
CREATE INDEX analysis_monthly_report_trips_noncomp_idx
  ON analysis_monthly_report_trips (report_id, reason_code, unit_id) WHERE comparable = false;
CREATE INDEX analysis_monthly_report_trips_unit_period_idx
  ON analysis_monthly_report_trips (period_month, unit_id) WHERE comparable = true;
CREATE INDEX analysis_monthly_report_segments_report_unit_idx
  ON analysis_monthly_report_segments (report_id, unit_id);
CREATE INDEX analysis_monthly_report_segments_period_unit_idx
  ON analysis_monthly_report_segments (period_month, unit_id);
CREATE INDEX analysis_manager_decisions_list_idx
  ON analysis_manager_decisions (created_at DESC, id DESC);
CREATE INDEX analysis_manager_decisions_effect_period_idx
  ON analysis_manager_decisions (effect_period DESC, status, metric);
CREATE INDEX analysis_manager_decisions_cites_idx
  ON analysis_manager_decisions (cites_decision_id) WHERE cites_decision_id IS NOT NULL;
CREATE INDEX analysis_manager_decisions_pending_measure_idx
  ON analysis_manager_decisions (effect_period, next_period)
  WHERE published_at IS NOT NULL AND (effect_state = 'pendiente' OR next_result = 'pendiente');
CREATE INDEX analysis_decision_audit_events_decision_idx
  ON analysis_decision_audit_events (decision_id, occurred_at ASC, id ASC);
CREATE INDEX analysis_export_audit_events_time_idx
  ON analysis_export_audit_events (exported_at DESC, id DESC);
CREATE INDEX analysis_export_audit_events_report_idx
  ON analysis_export_audit_events (report_id, exported_at DESC);
CREATE INDEX analysis_monthly_close_queue_due_idx
  ON analysis_monthly_close_queue (next_attempt_at, period_month) WHERE status = 'pendiente';
CREATE INDEX analysis_monthly_close_queue_claim_idx
  ON analysis_monthly_close_queue (started_at) WHERE status = 'en_proceso';

CREATE TRIGGER analysis_monthly_reports_immutable
  BEFORE UPDATE OR DELETE ON analysis_monthly_reports
  FOR EACH ROW EXECUTE FUNCTION analysis_immutable_reject_mutation();
CREATE TRIGGER analysis_monthly_reports_no_truncate
  BEFORE TRUNCATE ON analysis_monthly_reports
  FOR EACH STATEMENT EXECUTE FUNCTION analysis_immutable_reject_mutation();

CREATE TRIGGER analysis_monthly_unit_reports_immutable
  BEFORE UPDATE OR DELETE ON analysis_monthly_unit_reports
  FOR EACH ROW EXECUTE FUNCTION analysis_immutable_reject_mutation();
CREATE TRIGGER analysis_monthly_unit_reports_no_truncate
  BEFORE TRUNCATE ON analysis_monthly_unit_reports
  FOR EACH STATEMENT EXECUTE FUNCTION analysis_immutable_reject_mutation();

CREATE TRIGGER analysis_monthly_report_trips_immutable
  BEFORE UPDATE OR DELETE ON analysis_monthly_report_trips
  FOR EACH ROW EXECUTE FUNCTION analysis_immutable_reject_mutation();
CREATE TRIGGER analysis_monthly_report_trips_no_truncate
  BEFORE TRUNCATE ON analysis_monthly_report_trips
  FOR EACH STATEMENT EXECUTE FUNCTION analysis_immutable_reject_mutation();

CREATE TRIGGER analysis_monthly_report_segments_immutable
  BEFORE UPDATE OR DELETE ON analysis_monthly_report_segments
  FOR EACH ROW EXECUTE FUNCTION analysis_immutable_reject_mutation();
CREATE TRIGGER analysis_monthly_report_segments_no_truncate
  BEFORE TRUNCATE ON analysis_monthly_report_segments
  FOR EACH STATEMENT EXECUTE FUNCTION analysis_immutable_reject_mutation();

CREATE TRIGGER analysis_decision_audit_events_immutable
  BEFORE UPDATE OR DELETE ON analysis_decision_audit_events
  FOR EACH ROW EXECUTE FUNCTION analysis_immutable_reject_mutation();
CREATE TRIGGER analysis_decision_audit_events_no_truncate
  BEFORE TRUNCATE ON analysis_decision_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION analysis_immutable_reject_mutation();

CREATE TRIGGER analysis_export_audit_events_immutable
  BEFORE UPDATE OR DELETE ON analysis_export_audit_events
  FOR EACH ROW EXECUTE FUNCTION analysis_immutable_reject_mutation();
CREATE TRIGGER analysis_export_audit_events_no_truncate
  BEFORE TRUNCATE ON analysis_export_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION analysis_immutable_reject_mutation();

CREATE FUNCTION analysis_manager_decisions_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'analysis_manager_decisions: la decisión no se borra.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.id <> OLD.id
     OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at
     OR NEW.cites_decision_id IS DISTINCT FROM OLD.cites_decision_id THEN
    RAISE EXCEPTION 'analysis_manager_decisions: identidad y cita son inmutables.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status <> 'borrador' THEN
    IF NEW.title <> OLD.title
       OR NEW.metric <> OLD.metric
       OR NEW.scope <> OLD.scope
       OR NEW.unit_id IS DISTINCT FROM OLD.unit_id
       OR NEW.effect_period <> OLD.effect_period
       OR NEW.before_period <> OLD.before_period
       OR NEW.before_state <> OLD.before_state
       OR NEW.before_value IS DISTINCT FROM OLD.before_value
       OR NEW.after_period <> OLD.after_period
       OR NEW.next_period <> OLD.next_period
       OR NEW.published_by IS DISTINCT FROM OLD.published_by
       OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'analysis_manager_decisions: una decisión publicada es inmutable.'
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD.after_state <> 'pendiente_cierre' AND (
      NEW.after_state IS DISTINCT FROM OLD.after_state
      OR NEW.after_value IS DISTINCT FROM OLD.after_value
      OR NEW.after_filled_at IS DISTINCT FROM OLD.after_filled_at
    ) THEN
      RAISE EXCEPTION 'analysis_manager_decisions: el valor después ya fue completado.'
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD.effect_state <> 'pendiente' AND (
      NEW.effect_state IS DISTINCT FROM OLD.effect_state
      OR NEW.effect_value IS DISTINCT FROM OLD.effect_value
      OR NEW.effect_measured_at IS DISTINCT FROM OLD.effect_measured_at
    ) THEN
      RAISE EXCEPTION 'analysis_manager_decisions: el efecto ya fue medido.'
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD.next_result <> 'pendiente' AND (
      NEW.next_state IS DISTINCT FROM OLD.next_state
      OR NEW.next_value IS DISTINCT FROM OLD.next_value
      OR NEW.next_result IS DISTINCT FROM OLD.next_result
      OR NEW.next_evaluated_at IS DISTINCT FROM OLD.next_evaluated_at
    ) THEN
      RAISE EXCEPTION 'analysis_manager_decisions: el periodo siguiente ya fue evaluado.'
        USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER analysis_manager_decisions_guard_trigger
  BEFORE UPDATE OR DELETE ON analysis_manager_decisions
  FOR EACH ROW EXECUTE FUNCTION analysis_manager_decisions_guard();

CREATE FUNCTION analysis_manager_decisions_citation_guard() RETURNS trigger AS $$
DECLARE
  v_status TEXT;
BEGIN
  IF NEW.cites_decision_id IS NOT NULL THEN
    IF NEW.cites_decision_id = NEW.id THEN
      RAISE EXCEPTION 'analysis_manager_decisions: una decisión no se cita a sí misma.'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT status INTO v_status
      FROM analysis_manager_decisions
     WHERE id = NEW.cites_decision_id;
    IF NOT FOUND OR v_status = 'borrador' THEN
      RAISE EXCEPTION 'analysis_manager_decisions: la cita debe referir una decisión publicada existente.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER analysis_manager_decisions_citation_guard_trigger
  BEFORE INSERT OR UPDATE OF cites_decision_id ON analysis_manager_decisions
  FOR EACH ROW EXECUTE FUNCTION analysis_manager_decisions_citation_guard();

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('analysis_monthly_reports') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS analysis_monthly_reports_no_truncate ON analysis_monthly_reports;
    DROP TRIGGER IF EXISTS analysis_monthly_reports_immutable ON analysis_monthly_reports;
  END IF;
  IF to_regclass('analysis_monthly_unit_reports') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS analysis_monthly_unit_reports_no_truncate ON analysis_monthly_unit_reports;
    DROP TRIGGER IF EXISTS analysis_monthly_unit_reports_immutable ON analysis_monthly_unit_reports;
  END IF;
  IF to_regclass('analysis_monthly_report_trips') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS analysis_monthly_report_trips_no_truncate ON analysis_monthly_report_trips;
    DROP TRIGGER IF EXISTS analysis_monthly_report_trips_immutable ON analysis_monthly_report_trips;
  END IF;
  IF to_regclass('analysis_monthly_report_segments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS analysis_monthly_report_segments_no_truncate ON analysis_monthly_report_segments;
    DROP TRIGGER IF EXISTS analysis_monthly_report_segments_immutable ON analysis_monthly_report_segments;
  END IF;
  IF to_regclass('analysis_decision_audit_events') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS analysis_decision_audit_events_no_truncate ON analysis_decision_audit_events;
    DROP TRIGGER IF EXISTS analysis_decision_audit_events_immutable ON analysis_decision_audit_events;
  END IF;
  IF to_regclass('analysis_export_audit_events') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS analysis_export_audit_events_no_truncate ON analysis_export_audit_events;
    DROP TRIGGER IF EXISTS analysis_export_audit_events_immutable ON analysis_export_audit_events;
  END IF;
  IF to_regclass('analysis_manager_decisions') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS analysis_manager_decisions_citation_guard_trigger ON analysis_manager_decisions;
    DROP TRIGGER IF EXISTS analysis_manager_decisions_guard_trigger ON analysis_manager_decisions;
  END IF;
END $$;

DROP TABLE IF EXISTS analysis_export_audit_events;
DROP TABLE IF EXISTS analysis_decision_audit_events;
DROP TABLE IF EXISTS analysis_monthly_close_queue;
DROP TABLE IF EXISTS analysis_manager_decisions;
DROP TABLE IF EXISTS analysis_monthly_report_segments;
DROP TABLE IF EXISTS analysis_monthly_report_trips;
DROP TABLE IF EXISTS analysis_monthly_unit_reports;
DROP TABLE IF EXISTS analysis_monthly_reports;

DROP FUNCTION IF EXISTS analysis_manager_decisions_citation_guard() CASCADE;
DROP FUNCTION IF EXISTS analysis_manager_decisions_guard() CASCADE;
DROP FUNCTION IF EXISTS analysis_immutable_reject_mutation() CASCADE;

DO $$
BEGIN
  IF to_regclass('company_settings') IS NOT NULL THEN
    ALTER TABLE company_settings
      DROP COLUMN IF EXISTS monthly_min_comparable_km,
      DROP COLUMN IF EXISTS monthly_min_comparable_trips;
  END IF;
END $$;

RESET lock_timeout;
