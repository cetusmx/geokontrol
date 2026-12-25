-- migrate:up
-- E03: señal de regreso al corralón del operador. Registra el hecho y su
-- resultado, pero nunca cierra el viaje ni escribe closed_at/closed_by/
-- close_source (E03-REQ-70..74). La señal aceptada abre o mantiene la alerta
-- `cierre_sugerido` de E05; el cierre efectivo lo confirma el supervisor.
SET lock_timeout = '5s';

CREATE TABLE mobile_close_signals (
  id UUID PRIMARY KEY,
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  trip_id UUID NOT NULL REFERENCES trips(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  -- Hora de captura del dispositivo; se evalúa contra la telemetría y la
  -- compuerta de E05 al sincronizar.
  captured_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  outcome TEXT NOT NULL CHECK (outcome IN ('aceptada', 'no_procede')),
  reason_code TEXT NOT NULL CHECK (reason_code IN (
    'corralon_probado_antes_de_compuerta',
    'trip_no_en_curso',
    'trip_no_publicado',
    'sin_prueba_corralon',
    'en_o_despues_de_compuerta'
  )),
  alert_id UUID REFERENCES alerts(id),
  alert_opened BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT mobile_close_signals_reason_ck CHECK (
    (outcome = 'aceptada'
      AND reason_code = 'corralon_probado_antes_de_compuerta'
      AND alert_id IS NOT NULL)
    OR (
      outcome = 'no_procede'
      AND reason_code IN (
        'trip_no_en_curso',
        'trip_no_publicado',
        'sin_prueba_corralon',
        'en_o_despues_de_compuerta'
      )
      AND alert_id IS NULL
      AND alert_opened = false
    )
  )
);

CREATE INDEX mobile_close_signals_trip_idx
  ON mobile_close_signals (trip_id, captured_at DESC);
CREATE INDEX mobile_close_signals_device_idx
  ON mobile_close_signals (mobile_device_id, captured_at DESC);

CREATE FUNCTION mobile_close_signals_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Tabla append-only: % no está permitido (E03-REQ-71).', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER mobile_close_signals_immutable
  BEFORE UPDATE OR DELETE ON mobile_close_signals
  FOR EACH ROW EXECUTE FUNCTION mobile_close_signals_reject_mutation();
CREATE TRIGGER mobile_close_signals_no_truncate
  BEFORE TRUNCATE ON mobile_close_signals
  FOR EACH STATEMENT EXECUTE FUNCTION mobile_close_signals_reject_mutation();

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP TABLE IF EXISTS mobile_close_signals;
DROP FUNCTION IF EXISTS mobile_close_signals_reject_mutation() CASCADE;

RESET lock_timeout;
