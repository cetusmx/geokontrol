-- migrate:up
-- E07 Dispositivos S1: el lote parcial persiste también las filas rechazadas.
-- Una captura manual sin confirmación debe poder quedar auditada como
-- rechazada con sus orígenes `manual` y `manual_confirmed=false`; la variante
-- `otra` también se conserva para explicar el rechazo. Las filas aceptadas o
-- existentes siguen exigiendo la misma coherencia original.
SET lock_timeout = '5s';

ALTER TABLE device_intake_rows
  DROP CONSTRAINT IF EXISTS device_intake_rows_manual_exception_check,
  ADD CONSTRAINT device_intake_rows_manual_exception_check CHECK (
    status = 'rechazada'
    OR (
      (imei_capture_source = 'manual' OR iccid_capture_source = 'manual')
      = manual_confirmed
    )
  ),
  DROP CONSTRAINT IF EXISTS device_intake_rows_variant_confirmed_check,
  ADD CONSTRAINT device_intake_rows_variant_confirmed_check CHECK (
    variant_confirmed IS NULL OR variant_confirmed IN ('MCIB0', 'otra')
  );

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

ALTER TABLE IF EXISTS device_intake_rows
  DROP CONSTRAINT IF EXISTS device_intake_rows_variant_confirmed_check,
  ADD CONSTRAINT device_intake_rows_variant_confirmed_check CHECK (
    variant_confirmed IS NULL OR variant_confirmed = 'MCIB0'
  ) NOT VALID,
  DROP CONSTRAINT IF EXISTS device_intake_rows_manual_exception_check,
  ADD CONSTRAINT device_intake_rows_manual_exception_check CHECK (
    (imei_capture_source = 'manual' OR iccid_capture_source = 'manual')
    = manual_confirmed
  ) NOT VALID;

RESET lock_timeout;
