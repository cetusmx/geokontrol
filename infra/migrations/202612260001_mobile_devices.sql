-- migrate:up
-- E03: teléfonos del operador, credenciales de dispositivo, códigos de
-- emparejamiento, publicaciones de viaje y descarte explícito de cola.
-- El teléfono no es un localizador de `devices` (E07 sigue siendo dueño de
-- esos equipos). Sin columna de empresa: una instalación por empresa (AD-1,
-- INV-15). No guarda sesiones ni cuentas de operador (AD-5).
SET lock_timeout = '5s';

CREATE TABLE mobile_devices (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  -- Alias operativo editable por el supervisor; no identifica al operador.
  alias TEXT NOT NULL CHECK (char_length(btrim(alias)) BETWEEN 1 AND 60),
  status TEXT NOT NULL DEFAULT 'pendiente_canje'
    CHECK (status IN ('pendiente_canje', 'vinculado', 'revocado')),
  -- Viaje visible en la hoja de ruta del teléfono. Cambia solo al canjear un
  -- código válido (publicar o publicar otro viaje).
  published_trip_id UUID REFERENCES trips(id),
  published_at TIMESTAMPTZ,
  app_version TEXT,
  app_build INTEGER CHECK (app_build IS NULL OR app_build >= 0),
  device_model TEXT,
  os_version TEXT,
  last_contact_at TIMESTAMPTZ,
  last_sync_at TIMESTAMPTZ,
  -- Último conteo conocido de la cola local, reportado en el último contacto
  -- autenticado. Sin conexión la web no conoce el estado actual (E03-REQ-55).
  last_queue_count INTEGER CHECK (last_queue_count IS NULL OR last_queue_count >= 0),
  last_queue_pending INTEGER CHECK (last_queue_pending IS NULL OR last_queue_pending >= 0),
  last_queue_error INTEGER CHECK (last_queue_error IS NULL OR last_queue_error >= 0),
  last_queue_deliveries INTEGER
    CHECK (last_queue_deliveries IS NULL OR last_queue_deliveries >= 0),
  last_queue_points INTEGER CHECK (last_queue_points IS NULL OR last_queue_points >= 0),
  last_queue_close_signals INTEGER
    CHECK (last_queue_close_signals IS NULL OR last_queue_close_signals >= 0),
  last_queue_oldest_at TIMESTAMPTZ,
  last_queue_reported_at TIMESTAMPTZ,
  last_revoked_at TIMESTAMPTZ,
  last_revoked_by UUID REFERENCES users(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mobile_devices_vinculado_trip_ck
    CHECK (status <> 'vinculado' OR published_trip_id IS NOT NULL),
  CONSTRAINT mobile_devices_queue_total_ck CHECK (
    last_queue_count IS NULL
    OR (
      last_queue_pending IS NOT NULL
      AND last_queue_error IS NOT NULL
      AND last_queue_count = last_queue_pending + last_queue_error
    )
  ),
  CONSTRAINT mobile_devices_queue_reported_ck CHECK (
    last_queue_reported_at IS NULL
    OR (
      last_queue_count IS NOT NULL
      AND last_queue_pending IS NOT NULL
      AND last_queue_error IS NOT NULL
    )
  ),
  CONSTRAINT mobile_devices_revoked_ck CHECK (
    (last_revoked_at IS NULL) = (last_revoked_by IS NULL)
  )
);

CREATE INDEX mobile_devices_status_idx ON mobile_devices (status, updated_at DESC);
CREATE INDEX mobile_devices_published_trip_idx
  ON mobile_devices (published_trip_id)
  WHERE published_trip_id IS NOT NULL;

-- Una credencial vigente por teléfono; las anteriores se conservan revocadas
-- para que la revocación sea inmediata y auditable. El token nunca se guarda
-- en claro: solo su SHA-256.
CREATE TABLE mobile_device_credentials (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  token_hash BYTEA NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  -- Identidad estable de la instalación de la app en la llave de contenido de
  -- E05 (AD-8, AD-29). No es la identidad del operador (AD-5).
  client_id UUID NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES users(id),
  revoke_reason TEXT
    CHECK (revoke_reason IS NULL OR revoke_reason IN ('revocacion', 'revinculacion')),
  CONSTRAINT mobile_device_credentials_revoke_coherent CHECK (
    (revoked_at IS NULL AND revoke_reason IS NULL)
    OR (revoked_at IS NOT NULL AND revoke_reason IS NOT NULL)
  ),
  CONSTRAINT mobile_device_credentials_revoker_ck CHECK (
    revoked_at IS NOT NULL OR revoked_by IS NULL
  )
);

CREATE UNIQUE INDEX mobile_device_credentials_active_uidx
  ON mobile_device_credentials (mobile_device_id)
  WHERE revoked_at IS NULL;
CREATE INDEX mobile_device_credentials_device_idx
  ON mobile_device_credentials (mobile_device_id, issued_at DESC);

-- Códigos temporales de un solo uso. Solo se guarda el hash; el texto del
-- código se devuelve una vez al emitirlo. Un solo código activo (no consumido
-- y no invalidado) por teléfono; reemitir o revocar invalida el anterior.
CREATE TABLE mobile_pairing_codes (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  -- Viaje que se publica al canjear el código. Al canjearse pasa a ser el
  -- `published_trip_id` del teléfono.
  trip_id UUID NOT NULL REFERENCES trips(id),
  code_hash BYTEA NOT NULL UNIQUE CHECK (octet_length(code_hash) = 32),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  consumed_by_credential_id UUID REFERENCES mobile_device_credentials(id),
  invalidated_at TIMESTAMPTZ,
  invalidated_by UUID REFERENCES users(id),
  invalidation_reason TEXT
    CHECK (invalidation_reason IS NULL OR invalidation_reason IN ('reemitido', 'revocado')),
  CONSTRAINT mobile_pairing_codes_ttl_ck CHECK (expires_at > created_at),
  CONSTRAINT mobile_pairing_codes_single_outcome_ck CHECK (
    NOT (consumed_at IS NOT NULL AND invalidated_at IS NOT NULL)
  ),
  CONSTRAINT mobile_pairing_codes_consumed_ck CHECK (
    (consumed_at IS NULL) = (consumed_by_credential_id IS NULL)
  ),
  CONSTRAINT mobile_pairing_codes_invalidated_ck CHECK (
    (invalidated_at IS NULL AND invalidation_reason IS NULL)
    OR (invalidated_at IS NOT NULL AND invalidation_reason IS NOT NULL
        AND invalidated_by IS NOT NULL)
  )
);

CREATE UNIQUE INDEX mobile_pairing_codes_active_uidx
  ON mobile_pairing_codes (mobile_device_id)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX mobile_pairing_codes_device_idx
  ON mobile_pairing_codes (mobile_device_id, created_at DESC);
CREATE INDEX mobile_pairing_codes_trip_active_idx
  ON mobile_pairing_codes (trip_id)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;

-- Historial de viajes publicados a cada teléfono. Habilita la regla de
-- re-vinculación: se sincroniza lo pendiente de viajes de la misma unidad y
-- se conserva el resto para otra re-vinculación o descarte explícito.
CREATE TABLE mobile_publications (
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  trip_id UUID NOT NULL REFERENCES trips(id),
  first_published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_credential_id UUID REFERENCES mobile_device_credentials(id),
  PRIMARY KEY (mobile_device_id, trip_id)
);

CREATE INDEX mobile_publications_trip_idx ON mobile_publications (trip_id);

-- Instrucción registrada del supervisor para descartar pendientes no
-- sincronizables. No borra nada de forma remota: se entrega al teléfono al
-- re-vincular y la app confirma cuántos elementos aplicó y cuántos quedaron.
CREATE TABLE mobile_discard_instructions (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  known_queue_count INTEGER NOT NULL CHECK (known_queue_count >= 1),
  requested_by UUID NOT NULL REFERENCES users(id),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ,
  delivered_credential_id UUID REFERENCES mobile_device_credentials(id),
  applied_at TIMESTAMPTZ,
  applied_count INTEGER CHECK (applied_count IS NULL OR applied_count >= 0),
  applied_remaining_count INTEGER
    CHECK (applied_remaining_count IS NULL OR applied_remaining_count >= 0),
  CONSTRAINT mobile_discard_instructions_quantity_ck CHECK (quantity <= known_queue_count),
  CONSTRAINT mobile_discard_instructions_delivery_ck CHECK (
    (delivered_at IS NULL) = (delivered_credential_id IS NULL)
  ),
  CONSTRAINT mobile_discard_instructions_applied_ck CHECK (
    applied_at IS NULL
    OR (
      delivered_at IS NOT NULL
      AND applied_count IS NOT NULL
      AND applied_remaining_count IS NOT NULL
      AND applied_count <= quantity
    )
  )
);

CREATE INDEX mobile_discard_instructions_device_idx
  ON mobile_discard_instructions (mobile_device_id, requested_at DESC);
CREATE INDEX mobile_discard_instructions_pending_delivery_idx
  ON mobile_discard_instructions (mobile_device_id, requested_at)
  WHERE delivered_at IS NULL;

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP INDEX IF EXISTS mobile_discard_instructions_pending_delivery_idx;
DROP INDEX IF EXISTS mobile_discard_instructions_device_idx;
DROP TABLE IF EXISTS mobile_discard_instructions;

DROP INDEX IF EXISTS mobile_publications_trip_idx;
DROP TABLE IF EXISTS mobile_publications;

DROP INDEX IF EXISTS mobile_pairing_codes_trip_active_idx;
DROP INDEX IF EXISTS mobile_pairing_codes_device_idx;
DROP INDEX IF EXISTS mobile_pairing_codes_active_uidx;
DROP TABLE IF EXISTS mobile_pairing_codes;

DROP INDEX IF EXISTS mobile_device_credentials_device_idx;
DROP INDEX IF EXISTS mobile_device_credentials_active_uidx;
DROP TABLE IF EXISTS mobile_device_credentials;

DROP INDEX IF EXISTS mobile_devices_published_trip_idx;
DROP INDEX IF EXISTS mobile_devices_status_idx;
DROP TABLE IF EXISTS mobile_devices;

RESET lock_timeout;
