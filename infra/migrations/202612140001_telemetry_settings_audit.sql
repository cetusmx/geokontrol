-- migrate:up
-- Autor y hora de los parámetros del seguimiento y del corralón (`AD-39`).
--
-- `company_settings` ya tiene `updated_by`/`updated_at` genéricos, pero son los
-- de los datos de empresa: guardar el centro de distribución los mueve y el pie
-- de los parámetros del seguimiento mentiría. Los parámetros ganan su propio
-- par, igual que `dist_center_*` y `dispatch_settings_*`; el corralón gana su
-- autor de edición, que se pinta junto a `created_by`.
--
-- Las tres columnas son anulables y sin backfill a propósito: una fila sembrada
-- por migración o por SQL no tiene autor conocido, y `null` es la respuesta
-- honesta («sin cambios desde la instalación»). Escribirlas hacia atrás
-- inventaría un autor o una hora que nadie firmó.
ALTER TABLE company_settings
  ADD COLUMN telemetry_settings_updated_by UUID REFERENCES users(id),
  ADD COLUMN telemetry_settings_updated_at TIMESTAMPTZ;

ALTER TABLE geofences
  ADD COLUMN updated_by UUID REFERENCES users(id);

-- migrate:down
ALTER TABLE IF EXISTS geofences
  DROP COLUMN IF EXISTS updated_by;

ALTER TABLE IF EXISTS company_settings
  DROP COLUMN IF EXISTS telemetry_settings_updated_at,
  DROP COLUMN IF EXISTS telemetry_settings_updated_by;
