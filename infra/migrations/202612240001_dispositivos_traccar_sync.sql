-- migrate:up
-- E07 Dispositivos delta v1.2.0 (AD-81): estado de sincronización del
-- localizador con Traccar. Una fila por localizador; no guarda el id interno
-- de Traccar (`device.id` / `position.deviceId`) porque la identidad es el
-- IMEI (`uniqueId`). No lleva columna de empresa (AD-1, INV-15) ni toca
-- tablas de E05, E02 o E09.
SET lock_timeout = '5s';

CREATE TABLE device_traccar_sync (
  device_id UUID PRIMARY KEY REFERENCES devices(id),
  status TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (status IN ('registrado', 'pendiente', 'error')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- El job devices-traccar-sync busca los activos que no están `registrado`.
CREATE INDEX device_traccar_sync_pending_idx
  ON device_traccar_sync (status, device_id)
  WHERE status IN ('pendiente', 'error');

-- Los localizadores existentes entran al reintento automático del job. El job
-- solo procesa los activos; los inactivos permanecen como estaban y nunca se
-- borran ni se crean en Traccar. El alta por lote crea la fila en su misma
-- transacción; una fila rechazada no crea `devices` ni esta fila.
INSERT INTO device_traccar_sync (device_id, status)
SELECT id, 'pendiente'
  FROM devices
ON CONFLICT (device_id) DO NOTHING;

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP INDEX IF EXISTS device_traccar_sync_pending_idx;
DROP TABLE IF EXISTS device_traccar_sync;

RESET lock_timeout;
