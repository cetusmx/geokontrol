-- migrate:up
-- E07 Dispositivos: ampliación aditiva de `devices` (AD-41) y parámetros de
-- empresa que E07 solo lee (AD-76). No renombra ni cambia el tipo ni la
-- nulabilidad de `imei`, `unit_id`, `is_active`, `last_seen_at` ni
-- `last_point_at`. Ninguna tabla lleva columna de empresa (AD-1, INV-15).
SET lock_timeout = '5s';

-- Voltaje del último reporte del localizador. E05 lo captura en el
-- normalizador existente desde los atributos del sobre Teltonika/Traccar y lo
-- persiste en el punto; no hay una segunda ingesta (AD-71). Un punto sin
-- voltaje guarda NULL; la columna es aditiva sobre la tabla particionada.
ALTER TABLE telemetry_points
  ADD COLUMN voltage_v NUMERIC(5, 2)
    CHECK (voltage_v IS NULL OR voltage_v BETWEEN 0 AND 60);

-- Identidad, captura, firmware, SIM, salud proyectada y baja del localizador.
-- Las cinco columnas fijadas por E05 (`imei`, `unit_id`, `is_active`,
-- `last_seen_at`, `last_point_at`) no se tocan.
ALTER TABLE devices
  ADD COLUMN iccid TEXT,
  ADD COLUMN variant TEXT,
  ADD COLUMN firmware TEXT,
  ADD COLUMN firmware_recorded_by UUID REFERENCES users(id),
  ADD COLUMN firmware_recorded_at TIMESTAMPTZ,
  ADD COLUMN sim_status TEXT,
  ADD COLUMN sim_status_updated_by UUID REFERENCES users(id),
  ADD COLUMN sim_status_updated_at TIMESTAMPTZ,
  -- Último voltaje de salud: lo escribe E05 cuando llega un reporte y E07
  -- cuando se captura en sitio. `last_reported_*` guarda solo la sugerencia
  -- del reporte; el firmware registrado es `firmware` y exige auditoría.
  ADD COLUMN last_voltage_v NUMERIC(5, 2),
  ADD COLUMN last_voltage_at TIMESTAMPTZ,
  ADD COLUMN last_voltage_source TEXT,
  ADD COLUMN last_reported_firmware TEXT,
  ADD COLUMN last_reported_firmware_at TIMESTAMPTZ,
  -- Captura por escaneo o por excepción manual confirmada y auditada.
  ADD COLUMN imei_capture_source TEXT,
  ADD COLUMN iccid_capture_source TEXT,
  ADD COLUMN manual_exception BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN manual_exception_confirmed_at TIMESTAMPTZ,
  ADD COLUMN label_confirmed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN registered_by UUID REFERENCES users(id),
  -- Baja lógica del localizador: conserva su historia y evidencia.
  ADD COLUMN deactivated_by UUID REFERENCES users(id),
  ADD COLUMN deactivated_at TIMESTAMPTZ;

ALTER TABLE devices
  ADD CONSTRAINT devices_variant_ck CHECK (variant IS NULL OR variant = 'MCIB0'),
  ADD CONSTRAINT devices_sim_status_ck CHECK (
    sim_status IS NULL OR sim_status IN ('activa', 'sin_datos', 'suspendida')),
  ADD CONSTRAINT devices_last_voltage_ck CHECK (
    last_voltage_v IS NULL OR last_voltage_v BETWEEN 0 AND 60),
  ADD CONSTRAINT devices_last_voltage_source_ck CHECK (
    last_voltage_source IS NULL OR last_voltage_source IN ('reporte', 'sitio')),
  ADD CONSTRAINT devices_capture_source_ck CHECK (
    (imei_capture_source IS NULL OR imei_capture_source IN ('escaneo', 'manual'))
    AND (iccid_capture_source IS NULL OR iccid_capture_source IN ('escaneo', 'manual'))
  ),
  ADD CONSTRAINT devices_manual_exception_coherent CHECK (
    manual_exception = (
      imei_capture_source = 'manual' OR iccid_capture_source = 'manual'
    )
  );

-- Un ICCID asignado no se repite; los equipos legados de E05 pueden no tenerlo.
CREATE UNIQUE INDEX devices_iccid_uidx ON devices (iccid) WHERE iccid IS NOT NULL;

-- Configuración que el administrador edita por la vía de seguimiento existente
-- (AD-76). El cierre de jornada reutiliza `corralon_expected_arrival` como
-- única hora; no se crea una segunda hora que pueda contradecirla.
ALTER TABLE company_settings
  ADD COLUMN device_city_radius_km INTEGER NOT NULL DEFAULT 100
    CHECK (device_city_radius_km BETWEEN 1 AND 1000),
  ADD COLUMN device_gate_phase TEXT NOT NULL DEFAULT 'fase_1'
    CHECK (device_gate_phase IN ('fase_1', 'fase_2_plus'));

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

ALTER TABLE IF EXISTS company_settings
  DROP COLUMN IF EXISTS device_gate_phase,
  DROP COLUMN IF EXISTS device_city_radius_km;

DROP INDEX IF EXISTS devices_iccid_uidx;

ALTER TABLE IF EXISTS devices
  DROP CONSTRAINT IF EXISTS devices_manual_exception_coherent,
  DROP CONSTRAINT IF EXISTS devices_capture_source_ck,
  DROP CONSTRAINT IF EXISTS devices_last_voltage_source_ck,
  DROP CONSTRAINT IF EXISTS devices_last_voltage_ck,
  DROP CONSTRAINT IF EXISTS devices_sim_status_ck,
  DROP CONSTRAINT IF EXISTS devices_variant_ck;

ALTER TABLE IF EXISTS devices
  DROP COLUMN IF EXISTS deactivated_at,
  DROP COLUMN IF EXISTS deactivated_by,
  DROP COLUMN IF EXISTS registered_by,
  DROP COLUMN IF EXISTS label_confirmed,
  DROP COLUMN IF EXISTS manual_exception_confirmed_at,
  DROP COLUMN IF EXISTS manual_exception,
  DROP COLUMN IF EXISTS iccid_capture_source,
  DROP COLUMN IF EXISTS imei_capture_source,
  DROP COLUMN IF EXISTS last_reported_firmware_at,
  DROP COLUMN IF EXISTS last_reported_firmware,
  DROP COLUMN IF EXISTS last_voltage_source,
  DROP COLUMN IF EXISTS last_voltage_at,
  DROP COLUMN IF EXISTS last_voltage_v,
  DROP COLUMN IF EXISTS sim_status_updated_at,
  DROP COLUMN IF EXISTS sim_status_updated_by,
  DROP COLUMN IF EXISTS sim_status,
  DROP COLUMN IF EXISTS firmware_recorded_at,
  DROP COLUMN IF EXISTS firmware_recorded_by,
  DROP COLUMN IF EXISTS firmware,
  DROP COLUMN IF EXISTS variant,
  DROP COLUMN IF EXISTS iccid;

ALTER TABLE IF EXISTS telemetry_points
  DROP COLUMN IF EXISTS voltage_v;

RESET lock_timeout;
