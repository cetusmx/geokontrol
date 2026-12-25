-- migrate:up
-- E07 Dispositivos delta v1.3.0 (AD-82): soporte de FMC003-MCIB0 como segundo
-- modelo. `devices.model` es aditiva; el DEFAULT 'FMC130' hace el backfill de
-- las filas existentes (solo existía FMC130) y mantiene compatibles los
-- insertos legados de E05. El enum lógico `device_model` se implementa como
-- TEXT + CHECK, igual que los demás enums de E07. No toca E05/E02/E09 ni
-- escribe telemetría (INV-10, INV-15, INV-17).
SET lock_timeout = '5s';

ALTER TABLE devices
  ADD COLUMN model TEXT NOT NULL DEFAULT 'FMC130',
  ADD CONSTRAINT devices_model_ck CHECK (model IN ('FMC130', 'FMC003'));

-- El alta guarda el modelo confirmado por fila cuando es válido. Las filas
-- históricas quedan NULL (son anteriores a FMC003 y la tabla es append-only);
-- una fila rechazada por modelo ausente o desconocido también queda NULL con
-- su reason_code.
ALTER TABLE device_intake_rows
  ADD COLUMN model TEXT,
  ADD CONSTRAINT device_intake_rows_model_ck CHECK (
    model IS NULL OR model IN ('FMC130', 'FMC003')
  );

-- Evidencia fotográfica por modelo: FMC130 usa montaje + fusible; FMC003 usa
-- montaje + conexion_obd. La correspondencia modelo/tipo la valida la API.
ALTER TABLE device_installation_photos
  DROP CONSTRAINT IF EXISTS device_installation_photos_kind_check;
ALTER TABLE device_installation_photos
  ADD CONSTRAINT device_installation_photos_kind_ck
  CHECK (kind IN ('montaje', 'fusible', 'conexion_obd'));

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

-- El CHECK anterior queda NOT VALID para revertir sin borrar evidencia ya
-- capturada con `conexion_obd`; la API revertida solo admite montaje/fusible.
ALTER TABLE IF EXISTS device_installation_photos
  DROP CONSTRAINT IF EXISTS device_installation_photos_kind_ck,
  ADD CONSTRAINT device_installation_photos_kind_check
    CHECK (kind IN ('montaje', 'fusible')) NOT VALID;

ALTER TABLE IF EXISTS device_intake_rows
  DROP CONSTRAINT IF EXISTS device_intake_rows_model_ck,
  DROP COLUMN IF EXISTS model;

ALTER TABLE IF EXISTS devices
  DROP CONSTRAINT IF EXISTS devices_model_ck,
  DROP COLUMN IF EXISTS model;

RESET lock_timeout;
