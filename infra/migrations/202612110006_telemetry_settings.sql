-- migrate:up
-- Parámetros del seguimiento (AD-39). El contrato los atribuye a la migración
-- del veredicto (`202612110005_trip_verdicts`), que todavía no existe; la
-- historia 5.3 los necesita ya para evaluar corredor, parada y corralón, así
-- que la 5.5 encontrará estas cuatro columnas creadas.
--
-- Son columnas y no constantes porque el dueño todavía no firmó los valores
-- (OQ-8, OQ-12): cambiarlos es editar configuración, no migrar. El radio del
-- corralón no se duplica aquí: vive en `geofences.radius_m` (AD-35).
ALTER TABLE company_settings
  ADD COLUMN telemetry_corridor_width_m INTEGER NOT NULL DEFAULT 500
    CHECK (telemetry_corridor_width_m BETWEEN 100 AND 5000),
  ADD COLUMN telemetry_stop_radius_m INTEGER NOT NULL DEFAULT 150
    CHECK (telemetry_stop_radius_m BETWEEN 20 AND 1000),
  ADD COLUMN corralon_expected_arrival TIME NOT NULL DEFAULT '20:00',
  ADD COLUMN corralon_tolerance_minutes INTEGER NOT NULL DEFAULT 90
    CHECK (corralon_tolerance_minutes BETWEEN 0 AND 720);

-- migrate:down
ALTER TABLE IF EXISTS company_settings
  DROP COLUMN IF EXISTS corralon_tolerance_minutes,
  DROP COLUMN IF EXISTS corralon_expected_arrival,
  DROP COLUMN IF EXISTS telemetry_stop_radius_m,
  DROP COLUMN IF EXISTS telemetry_corridor_width_m;
