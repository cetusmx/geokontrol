-- migrate:up
-- E07 Dispositivos: operación, verificación, evidencia, línea diaria y
-- exportaciones del fixture. Ninguna tabla lleva columna de empresa
-- (AD-1, INV-15). No se escribe telemetry_points, trips, trip_planned_routes
-- ni trip_verdicts (AD-2, INV-17).
SET lock_timeout = '5s';

-- Rechazo genérico de mutación para tablas append-only de E07.
CREATE FUNCTION dispositivos_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Tabla append-only de dispositivos: % no está permitido.', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------------ --
-- Alta por lote: cabecera y resultado por fila (E07-REQ-12..30)
-- ------------------------------------------------------------------ --
CREATE TABLE device_intake_batches (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_count INTEGER NOT NULL CHECK (row_count >= 1),
  accepted_count INTEGER NOT NULL DEFAULT 0 CHECK (accepted_count >= 0),
  rejected_count INTEGER NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
  existing_count INTEGER NOT NULL DEFAULT 0 CHECK (existing_count >= 0),
  CONSTRAINT device_intake_batches_counts_check CHECK (
    accepted_count + rejected_count + existing_count = row_count
  )
);

CREATE TABLE device_intake_rows (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  batch_id UUID NOT NULL REFERENCES device_intake_batches(id) ON DELETE CASCADE,
  row_index INTEGER NOT NULL CHECK (row_index >= 0),
  imei TEXT NOT NULL,
  iccid TEXT NOT NULL,
  imei_capture_source TEXT NOT NULL CHECK (imei_capture_source IN ('escaneo', 'manual')),
  iccid_capture_source TEXT NOT NULL CHECK (iccid_capture_source IN ('escaneo', 'manual')),
  manual_confirmed BOOLEAN NOT NULL DEFAULT false,
  variant_confirmed TEXT CHECK (variant_confirmed IS NULL OR variant_confirmed = 'MCIB0'),
  label_confirmed BOOLEAN NOT NULL DEFAULT false,
  firmware TEXT,
  sim_status TEXT CHECK (
    sim_status IS NULL OR sim_status IN ('activa', 'sin_datos', 'suspendida')),
  unit_id UUID REFERENCES units(id),
  status TEXT NOT NULL CHECK (status IN ('aceptada', 'rechazada', 'existente')),
  reason_code TEXT,
  reason_text TEXT,
  device_id UUID REFERENCES devices(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT device_intake_rows_batch_row_uidx UNIQUE (batch_id, row_index),
  CONSTRAINT device_intake_rows_reject_reason_check CHECK (
    status <> 'rechazada' OR (reason_code IS NOT NULL AND reason_text IS NOT NULL)
  ),
  CONSTRAINT device_intake_rows_manual_exception_check CHECK (
    (imei_capture_source = 'manual' OR iccid_capture_source = 'manual')
    = manual_confirmed
  )
);

CREATE INDEX device_intake_rows_batch_idx ON device_intake_rows (batch_id, row_index);

CREATE TRIGGER device_intake_batches_immutable
  BEFORE UPDATE OR DELETE ON device_intake_batches
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

CREATE TRIGGER device_intake_rows_immutable
  BEFORE UPDATE OR DELETE ON device_intake_rows
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

-- ------------------------------------------------------------------ --
-- Vínculo vigente e historial (E07-REQ-31..40, AD-2)
-- ------------------------------------------------------------------ --
-- `devices.unit_id` sigue siendo la proyección que lee el normalizador de
-- E05. El historial y la unicidad del vínculo vigente viven aquí; un
-- vínculo cerrado no se modifica ni se borra.
CREATE TABLE device_links (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  device_id UUID NOT NULL REFERENCES devices(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  linked_by UUID NOT NULL REFERENCES users(id),
  unlinked_at TIMESTAMPTZ,
  unlinked_by UUID REFERENCES users(id),
  close_reason TEXT CHECK (
    close_reason IS NULL
    OR close_reason IN ('reasignacion', 'repuesto', 'baja_vinculo', 'baja_localizador')
  ),
  replaced_device_id UUID REFERENCES devices(id),
  replaced_by_device_id UUID REFERENCES devices(id),
  CONSTRAINT device_links_close_coherent CHECK (
    (unlinked_at IS NULL AND unlinked_by IS NULL AND close_reason IS NULL)
    OR (unlinked_at IS NOT NULL AND unlinked_by IS NOT NULL AND close_reason IS NOT NULL)
  )
);

CREATE UNIQUE INDEX device_links_active_unit_uidx
  ON device_links (unit_id) WHERE unlinked_at IS NULL;
CREATE UNIQUE INDEX device_links_active_device_uidx
  ON device_links (device_id) WHERE unlinked_at IS NULL;
CREATE INDEX device_links_device_time_idx ON device_links (device_id, linked_at DESC);
CREATE INDEX device_links_unit_time_idx ON device_links (unit_id, linked_at DESC);

CREATE FUNCTION dispositivos_links_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'device_links: el historial de vínculos no se borra.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.unlinked_at IS NOT NULL THEN
    RAISE EXCEPTION 'device_links: un vínculo cerrado es inmutable.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.id <> OLD.id
     OR NEW.device_id <> OLD.device_id
     OR NEW.unit_id <> OLD.unit_id
     OR NEW.linked_at <> OLD.linked_at
     OR NEW.linked_by <> OLD.linked_by
     OR NEW.replaced_device_id IS DISTINCT FROM OLD.replaced_device_id THEN
    RAISE EXCEPTION 'device_links: solo se permite cerrar el vínculo vigente.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER device_links_guard
  BEFORE UPDATE OR DELETE ON device_links
  FOR EACH ROW EXECUTE FUNCTION dispositivos_links_guard();

-- ------------------------------------------------------------------ --
-- Auditoría de firmware y estado de SIM (E07-REQ-21..24)
-- ------------------------------------------------------------------ --
CREATE TABLE device_firmware_changes (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  device_id UUID NOT NULL REFERENCES devices(id),
  previous_firmware TEXT,
  new_firmware TEXT NOT NULL CHECK (length(btrim(new_firmware)) > 0),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) > 0),
  actor_id UUID NOT NULL REFERENCES users(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT device_firmware_changes_distinct CHECK (
    previous_firmware IS DISTINCT FROM new_firmware
  )
);

CREATE INDEX device_firmware_changes_device_idx
  ON device_firmware_changes (device_id, changed_at DESC);

CREATE TABLE device_sim_changes (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  device_id UUID NOT NULL REFERENCES devices(id),
  previous_sim_status TEXT CHECK (
    previous_sim_status IS NULL
    OR previous_sim_status IN ('activa', 'sin_datos', 'suspendida')
  ),
  new_sim_status TEXT NOT NULL CHECK (new_sim_status IN ('activa', 'sin_datos', 'suspendida')),
  actor_id UUID NOT NULL REFERENCES users(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT device_sim_changes_distinct CHECK (
    previous_sim_status IS DISTINCT FROM new_sim_status
  )
);

CREATE INDEX device_sim_changes_device_idx
  ON device_sim_changes (device_id, changed_at DESC);

CREATE TRIGGER device_firmware_changes_immutable
  BEFORE UPDATE OR DELETE ON device_firmware_changes
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

CREATE TRIGGER device_sim_changes_immutable
  BEFORE UPDATE OR DELETE ON device_sim_changes
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

-- ------------------------------------------------------------------ --
-- Verificación en sitio, revisión del mismo día y defectos
-- (E07-REQ-57..78)
-- ------------------------------------------------------------------ --
CREATE TABLE device_installations (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  device_id UUID NOT NULL UNIQUE REFERENCES devices(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_by UUID NOT NULL REFERENCES users(id),
  voltage_off_v NUMERIC(5, 2) CHECK (
    voltage_off_v IS NULL OR voltage_off_v BETWEEN 0 AND 60),
  voltage_on_v NUMERIC(5, 2) CHECK (
    voltage_on_v IS NULL OR voltage_on_v BETWEEN 0 AND 60),
  voltage_off_source TEXT CHECK (
    voltage_off_source IS NULL OR voltage_off_source IN ('reporte', 'sitio')),
  voltage_on_source TEXT CHECK (
    voltage_on_source IS NULL OR voltage_on_source IN ('reporte', 'sitio')),
  firmware TEXT,
  firmware_source TEXT CHECK (
    firmware_source IS NULL OR firmware_source IN ('reporte', 'sitio')),
  readings_recorded_by UUID REFERENCES users(id),
  readings_recorded_at TIMESTAMPTZ,
  -- Instantánea congelada de la evaluación de los cinco pasos al firmar.
  step_evaluation JSONB,
  signed_by UUID REFERENCES users(id),
  signer_name TEXT,
  signed_at TIMESTAMPTZ,
  local_date DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT device_installations_sign_coherent CHECK (
    (signed_at IS NULL AND signed_by IS NULL AND signer_name IS NULL
       AND local_date IS NULL AND step_evaluation IS NULL)
    OR (
      signed_at IS NOT NULL AND signed_by IS NOT NULL AND signer_name IS NOT NULL
      AND local_date IS NOT NULL AND step_evaluation IS NOT NULL
      AND firmware IS NOT NULL AND voltage_off_v IS NOT NULL AND voltage_on_v IS NOT NULL
      AND voltage_off_source IS NOT NULL AND voltage_on_source IS NOT NULL
      AND firmware_source IS NOT NULL
    )
  )
);

CREATE FUNCTION dispositivos_installations_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.signed_at IS NOT NULL THEN
      RAISE EXCEPTION 'device_installations: una instalación firmada es inmutable.'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.signed_at IS NOT NULL THEN
    RAISE EXCEPTION 'device_installations: una instalación firmada es inmutable.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.device_id <> OLD.device_id OR NEW.unit_id <> OLD.unit_id THEN
    RAISE EXCEPTION 'device_installations: el localizador y la unidad no cambian en el borrador.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER device_installations_guard
  BEFORE UPDATE OR DELETE ON device_installations
  FOR EACH ROW EXECUTE FUNCTION dispositivos_installations_guard();

CREATE TABLE device_reviews (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  installation_id UUID NOT NULL UNIQUE REFERENCES device_installations(id),
  device_id UUID NOT NULL REFERENCES devices(id),
  reviewed_by_name TEXT NOT NULL CHECK (length(btrim(reviewed_by_name)) > 0),
  -- Usuario de sesión que registra la revisión; el revisor es el nombre capturado.
  recorded_by UUID NOT NULL REFERENCES users(id),
  result TEXT NOT NULL CHECK (result IN ('sin_defectos', 'con_defectos')),
  review_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  signed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  local_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX device_reviews_device_idx ON device_reviews (device_id, signed_at DESC);
CREATE INDEX device_reviews_local_date_idx ON device_reviews (local_date);

CREATE FUNCTION dispositivos_review_validate() RETURNS trigger AS $$
DECLARE
  inst RECORD;
BEGIN
  SELECT device_id, signer_name, local_date, signed_at
    INTO inst
    FROM device_installations
   WHERE id = NEW.installation_id;
  IF NOT FOUND OR inst.signed_at IS NULL THEN
    RAISE EXCEPTION 'device_reviews: la instalación debe estar firmada antes de la revisión.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.device_id <> inst.device_id THEN
    RAISE EXCEPTION 'device_reviews: la revisión debe pertenecer al mismo localizador.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.local_date <> inst.local_date THEN
    RAISE EXCEPTION 'device_reviews: la revisión debe ser del mismo día que la instalación.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF lower(btrim(NEW.reviewed_by_name)) = lower(btrim(inst.signer_name)) THEN
    RAISE EXCEPTION 'device_reviews: el revisor debe ser una persona distinta de quien instaló.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER device_reviews_validate
  BEFORE INSERT ON device_reviews
  FOR EACH ROW EXECUTE FUNCTION dispositivos_review_validate();

CREATE TRIGGER device_reviews_immutable
  BEFORE UPDATE OR DELETE ON device_reviews
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

-- Defectos de instalación. Los de la revisión del mismo día (`revision_dia`)
-- son los únicos que cuentan para la señal de defectos de la puerta Fase 1.
-- Una corrección posterior se registra como fila nueva `posterior` con autor
-- y hora; nunca edita la verificación firmada (E07-REQ-76..78).
CREATE TABLE device_review_defects (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  installation_id UUID NOT NULL REFERENCES device_installations(id),
  review_id UUID REFERENCES device_reviews(id),
  phase TEXT NOT NULL CHECK (phase IN ('revision_dia', 'posterior')),
  description TEXT NOT NULL CHECK (length(btrim(description)) > 0),
  correction TEXT,
  status TEXT NOT NULL CHECK (status IN ('sin_corregir', 'corregido')),
  recorded_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  corrected_by UUID REFERENCES users(id),
  corrected_at TIMESTAMPTZ,
  CONSTRAINT device_review_defects_correction_coherent CHECK (
    (
      status = 'corregido'
      AND correction IS NOT NULL AND length(btrim(correction)) > 0
      AND corrected_by IS NOT NULL AND corrected_at IS NOT NULL
    )
    OR (
      status = 'sin_corregir'
      AND corrected_by IS NULL AND corrected_at IS NULL
    )
  ),
  CONSTRAINT device_review_defects_phase_review_check CHECK (
    (phase = 'revision_dia' AND review_id IS NOT NULL)
    OR (phase = 'posterior' AND review_id IS NULL)
  )
);

CREATE INDEX device_review_defects_installation_idx
  ON device_review_defects (installation_id, recorded_at DESC);
CREATE INDEX device_review_defects_review_idx
  ON device_review_defects (review_id);

CREATE TRIGGER device_review_defects_immutable
  BEFORE UPDATE OR DELETE ON device_review_defects
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

-- ------------------------------------------------------------------ --
-- Fotos de instalación (E07-REQ-68..71, AD-75)
-- ------------------------------------------------------------------ --
CREATE TABLE device_installation_photos (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  device_id UUID NOT NULL REFERENCES devices(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  installation_id UUID NOT NULL REFERENCES device_installations(id),
  kind TEXT NOT NULL CHECK (kind IN ('montaje', 'fusible')),
  media_type TEXT NOT NULL CHECK (
    media_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 BYTEA NOT NULL CHECK (octet_length(sha256) = 32),
  content BYTEA NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Se sella al firmar la instalación; una foto sellada no se reemplaza ni se borra.
  locked_at TIMESTAMPTZ,
  CONSTRAINT device_installation_photos_size_matches CHECK (
    octet_length(content) = byte_size
  ),
  CONSTRAINT device_installation_photos_device_kind_uidx UNIQUE (device_id, kind)
);

CREATE FUNCTION dispositivos_photos_guard_locked() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.locked_at IS NOT NULL THEN
      RAISE EXCEPTION 'device_installation_photos: una foto firmada es inmutable.'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'device_installation_photos: una foto firmada es inmutable.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER device_installation_photos_guard_locked
  BEFORE UPDATE OR DELETE ON device_installation_photos
  FOR EACH ROW EXECUTE FUNCTION dispositivos_photos_guard_locked();

-- ------------------------------------------------------------------ --
-- Línea diaria, escalamientos y acuse (E07-REQ-79..95, AD-77)
-- ------------------------------------------------------------------ --
CREATE TABLE device_daily_lines (
  close_date DATE PRIMARY KEY,
  closed_at TIMESTAMPTZ NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL,
  close_time TIME NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  item_count INTEGER NOT NULL CHECK (item_count >= 0),
  escalated_count INTEGER NOT NULL CHECK (escalated_count >= 0),
  CONSTRAINT device_daily_lines_window_check CHECK (
    window_start = closed_at - interval '24 hours'
  ),
  CONSTRAINT device_daily_lines_counts_check CHECK (escalated_count <= item_count)
);

CREATE TRIGGER device_daily_lines_immutable
  BEFORE UPDATE OR DELETE ON device_daily_lines
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

CREATE TABLE device_daily_line_escalations (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  device_id UUID NOT NULL REFERENCES devices(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  close_date DATE NOT NULL REFERENCES device_daily_lines(close_date),
  previous_close_date DATE NOT NULL,
  imei TEXT NOT NULL,
  unit_code TEXT NOT NULL,
  unit_plate TEXT,
  status TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (status IN ('pendiente', 'atendido')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  acknowledged_by UUID REFERENCES users(id),
  acknowledged_at TIMESTAMPTZ,
  CONSTRAINT device_daily_line_escalations_device_date_uidx UNIQUE (device_id, close_date),
  CONSTRAINT device_daily_line_escalations_consecutive_check CHECK (
    previous_close_date = close_date - 1
  ),
  CONSTRAINT device_daily_line_escalations_ack_coherent CHECK (
    (status = 'pendiente' AND acknowledged_by IS NULL AND acknowledged_at IS NULL)
    OR (status = 'atendido' AND acknowledged_by IS NOT NULL AND acknowledged_at IS NOT NULL)
  )
);

CREATE INDEX device_daily_line_escalations_status_idx
  ON device_daily_line_escalations (status, close_date DESC);

CREATE FUNCTION dispositivos_escalations_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'device_daily_line_escalations: el aviso no se borra.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status <> 'pendiente' THEN
    RAISE EXCEPTION 'device_daily_line_escalations: el aviso ya fue atendido.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.id <> OLD.id
     OR NEW.device_id <> OLD.device_id
     OR NEW.unit_id <> OLD.unit_id
     OR NEW.close_date <> OLD.close_date
     OR NEW.previous_close_date <> OLD.previous_close_date
     OR NEW.imei <> OLD.imei
     OR NEW.unit_code <> OLD.unit_code
     OR NEW.unit_plate IS DISTINCT FROM OLD.unit_plate
     OR NEW.created_at <> OLD.created_at
     OR NEW.status <> 'atendido'
     OR NEW.acknowledged_by IS NULL
     OR NEW.acknowledged_at IS NULL THEN
    RAISE EXCEPTION 'device_daily_line_escalations: solo se permite registrar el acuse.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER device_daily_line_escalations_guard
  BEFORE UPDATE OR DELETE ON device_daily_line_escalations
  FOR EACH ROW EXECUTE FUNCTION dispositivos_escalations_guard();

CREATE TABLE device_daily_line_items (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  close_date DATE NOT NULL REFERENCES device_daily_lines(close_date),
  device_id UUID NOT NULL REFERENCES devices(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  imei TEXT NOT NULL,
  unit_code TEXT NOT NULL,
  unit_plate TEXT,
  last_seen_at TIMESTAMPTZ,
  last_seen_age_seconds INTEGER CHECK (
    last_seen_age_seconds IS NULL OR last_seen_age_seconds >= 0),
  never_reported BOOLEAN NOT NULL,
  escalated BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT device_daily_line_items_date_device_uidx UNIQUE (close_date, device_id),
  CONSTRAINT device_daily_line_items_never_reported_check CHECK (
    (never_reported AND last_seen_at IS NULL AND last_seen_age_seconds IS NULL)
    OR (NOT never_reported AND last_seen_at IS NOT NULL AND last_seen_age_seconds IS NOT NULL)
  )
);

CREATE INDEX device_daily_line_items_date_order_idx
  ON device_daily_line_items (close_date, escalated DESC, unit_code, imei);

CREATE TRIGGER device_daily_line_items_immutable
  BEFORE UPDATE OR DELETE ON device_daily_line_items
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

-- ------------------------------------------------------------------ --
-- Exportaciones del fixture de traza real para E08 (E07-REQ-103..112)
-- ------------------------------------------------------------------ --
CREATE TABLE device_fixture_exports (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  trip_id UUID NOT NULL REFERENCES trips(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  route_version_id UUID REFERENCES trip_planned_routes(id),
  schema_name TEXT NOT NULL CHECK (schema_name = 'geokontrol.trace-fixture'),
  schema_version INTEGER NOT NULL CHECK (schema_version = 1),
  filename TEXT NOT NULL,
  sha256 BYTEA NOT NULL CHECK (octet_length(sha256) = 32),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  content JSONB NOT NULL,
  exported_by UUID NOT NULL REFERENCES users(id),
  exported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  gate_open_at_export BOOLEAN NOT NULL
);

CREATE INDEX device_fixture_exports_trip_idx
  ON device_fixture_exports (trip_id, exported_at DESC);
CREATE INDEX device_fixture_exports_exported_at_idx
  ON device_fixture_exports (exported_at DESC);

CREATE TRIGGER device_fixture_exports_immutable
  BEFORE UPDATE OR DELETE ON device_fixture_exports
  FOR EACH ROW EXECUTE FUNCTION dispositivos_reject_mutation();

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP TABLE IF EXISTS device_fixture_exports;
DROP TRIGGER IF EXISTS device_daily_line_items_immutable ON device_daily_line_items;
DROP TABLE IF EXISTS device_daily_line_items;
DROP TRIGGER IF EXISTS device_daily_line_escalations_guard ON device_daily_line_escalations;
DROP TABLE IF EXISTS device_daily_line_escalations;
DROP TRIGGER IF EXISTS device_daily_lines_immutable ON device_daily_lines;
DROP TABLE IF EXISTS device_daily_lines;
DROP FUNCTION IF EXISTS dispositivos_escalations_guard();
DROP TRIGGER IF EXISTS device_installation_photos_guard_locked ON device_installation_photos;
DROP TABLE IF EXISTS device_installation_photos;
DROP FUNCTION IF EXISTS dispositivos_photos_guard_locked();
DROP TRIGGER IF EXISTS device_review_defects_immutable ON device_review_defects;
DROP TABLE IF EXISTS device_review_defects;
DROP TRIGGER IF EXISTS device_reviews_immutable ON device_reviews;
DROP TRIGGER IF EXISTS device_reviews_validate ON device_reviews;
DROP TABLE IF EXISTS device_reviews;
DROP FUNCTION IF EXISTS dispositivos_review_validate();
DROP TRIGGER IF EXISTS device_installations_guard ON device_installations;
DROP TABLE IF EXISTS device_installations;
DROP FUNCTION IF EXISTS dispositivos_installations_guard();
DROP TRIGGER IF EXISTS device_firmware_changes_immutable ON device_firmware_changes;
DROP TABLE IF EXISTS device_firmware_changes;
DROP TRIGGER IF EXISTS device_sim_changes_immutable ON device_sim_changes;
DROP TABLE IF EXISTS device_sim_changes;
DROP TRIGGER IF EXISTS device_links_guard ON device_links;
DROP TABLE IF EXISTS device_links;
DROP FUNCTION IF EXISTS dispositivos_links_guard();
DROP TRIGGER IF EXISTS device_intake_rows_immutable ON device_intake_rows;
DROP TABLE IF EXISTS device_intake_rows;
DROP TRIGGER IF EXISTS device_intake_batches_immutable ON device_intake_batches;
DROP TABLE IF EXISTS device_intake_batches;
DROP FUNCTION IF EXISTS dispositivos_reject_mutation();

RESET lock_timeout;
