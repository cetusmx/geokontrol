-- migrate:up
-- E03 v1.1.0 (decisiones del dueño 2026-12-25):
--   1. Un solo teléfono activo (vinculado) por viaje publicado. Un teléfono
--      pendiente_canje no tiene credencial activa ni hoja operativa; su
--      reserva se valida en el servicio y el canje vuelve a comprobar el
--      conflicto antes de pasar a vinculado.
--   2. Tiempo crudo del dispositivo y offset de reloj aplicado para auditoría
--      (INV-2) en eventos, firmas, señal de cierre y puntos del teléfono.
-- Los puntos siguen en telemetry_points (E05) sin cambios de esquema; su
-- auditoría de reloj vive en una tabla propia de E03.
SET lock_timeout = '5s';

DO $$
DECLARE
  v_dup INTEGER;
BEGIN
  SELECT count(*) INTO v_dup
    FROM (
      SELECT published_trip_id
        FROM mobile_devices
       WHERE published_trip_id IS NOT NULL
         AND status = 'vinculado'
       GROUP BY published_trip_id
      HAVING count(*) > 1
    ) d;
  IF v_dup > 0 THEN
    RAISE EXCEPTION
      'mobile_devices_active_trip_uidx: % viaje(s) tienen más de un teléfono vinculado publicado',
      v_dup;
  END IF;
END $$;

CREATE UNIQUE INDEX mobile_devices_active_trip_uidx
  ON mobile_devices (published_trip_id)
  WHERE status = 'vinculado' AND published_trip_id IS NOT NULL;

-- Auditoría de reloj de eventos de entrega de campo. En mostrador el tiempo es
-- del servidor y no hay tiempo crudo de dispositivo.
ALTER TABLE delivery_events
  ADD COLUMN device_occurred_at TIMESTAMPTZ,
  ADD COLUMN clock_offset_ms INTEGER;

UPDATE delivery_events
   SET device_occurred_at = occurred_at,
       clock_offset_ms = 0
 WHERE channel = 'campo';

ALTER TABLE delivery_events
  ADD CONSTRAINT delivery_events_clock_audit_ck CHECK (
    (
      channel = 'campo'
      AND device_occurred_at IS NOT NULL
      AND clock_offset_ms IS NOT NULL
      AND occurred_at = device_occurred_at + (clock_offset_ms * interval '1 millisecond')
    )
    OR (
      channel = 'mostrador'
      AND device_occurred_at IS NULL
      AND clock_offset_ms IS NULL
    )
  );

-- Auditoría de reloj de la firma de campo (tiempo de captura de la firma).
ALTER TABLE delivery_signatures
  ADD COLUMN device_captured_at TIMESTAMPTZ,
  ADD COLUMN clock_offset_ms INTEGER,
  ADD COLUMN captured_at TIMESTAMPTZ;

UPDATE delivery_signatures
   SET device_captured_at = received_at,
       clock_offset_ms = 0,
       captured_at = received_at;

ALTER TABLE delivery_signatures
  ALTER COLUMN device_captured_at SET NOT NULL,
  ALTER COLUMN clock_offset_ms SET NOT NULL,
  ALTER COLUMN captured_at SET NOT NULL,
  ADD CONSTRAINT delivery_signatures_clock_audit_ck CHECK (
    captured_at = device_captured_at + (clock_offset_ms * interval '1 millisecond')
  );

-- Auditoría de reloj de la señal de cierre sugerido: captured_at es el tiempo
-- corregido que se evalúa contra telemetría y compuerta; el crudo se conserva.
ALTER TABLE mobile_close_signals
  ADD COLUMN device_captured_at TIMESTAMPTZ,
  ADD COLUMN clock_offset_ms INTEGER;

UPDATE mobile_close_signals
   SET device_captured_at = captured_at,
       clock_offset_ms = 0;

ALTER TABLE mobile_close_signals
  ALTER COLUMN device_captured_at SET NOT NULL,
  ALTER COLUMN clock_offset_ms SET NOT NULL,
  ADD CONSTRAINT mobile_close_signals_clock_audit_ck CHECK (
    captured_at = device_captured_at + (clock_offset_ms * interval '1 millisecond')
  );

-- Auditoría de reloj de puntos del teléfono. telemetry_points sigue siendo de
-- E05 y no gana columnas; esta tabla referencia el point_id devuelto por
-- normalizeAndStore y solo se inserta cuando el punto es aceptado.
CREATE TABLE mobile_point_clock_audit (
  point_id UUID PRIMARY KEY,
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  mobile_credential_id UUID REFERENCES mobile_device_credentials(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  device_captured_at TIMESTAMPTZ NOT NULL,
  clock_offset_ms INTEGER NOT NULL,
  origin_time TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mobile_point_clock_audit_formula_ck CHECK (
    origin_time = device_captured_at + (clock_offset_ms * interval '1 millisecond')
  )
);

CREATE INDEX mobile_point_clock_audit_device_idx
  ON mobile_point_clock_audit (mobile_device_id, origin_time DESC);
CREATE INDEX mobile_point_clock_audit_unit_idx
  ON mobile_point_clock_audit (unit_id, origin_time DESC);

CREATE FUNCTION mobile_point_clock_audit_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Tabla append-only: % no está permitido (INV-2).', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER mobile_point_clock_audit_immutable
  BEFORE UPDATE OR DELETE ON mobile_point_clock_audit
  FOR EACH ROW EXECUTE FUNCTION mobile_point_clock_audit_reject_mutation();
CREATE TRIGGER mobile_point_clock_audit_no_truncate
  BEFORE TRUNCATE ON mobile_point_clock_audit
  FOR EACH STATEMENT EXECUTE FUNCTION mobile_point_clock_audit_reject_mutation();

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP TABLE IF EXISTS mobile_point_clock_audit;
DROP FUNCTION IF EXISTS mobile_point_clock_audit_reject_mutation() CASCADE;

ALTER TABLE IF EXISTS mobile_close_signals
  DROP CONSTRAINT IF EXISTS mobile_close_signals_clock_audit_ck,
  DROP COLUMN IF EXISTS clock_offset_ms,
  DROP COLUMN IF EXISTS device_captured_at;

ALTER TABLE IF EXISTS delivery_signatures
  DROP CONSTRAINT IF EXISTS delivery_signatures_clock_audit_ck,
  DROP COLUMN IF EXISTS captured_at,
  DROP COLUMN IF EXISTS clock_offset_ms,
  DROP COLUMN IF EXISTS device_captured_at;

ALTER TABLE IF EXISTS delivery_events
  DROP CONSTRAINT IF EXISTS delivery_events_clock_audit_ck,
  DROP COLUMN IF EXISTS clock_offset_ms,
  DROP COLUMN IF EXISTS device_occurred_at;

DROP INDEX IF EXISTS mobile_devices_active_trip_uidx;

RESET lock_timeout;
