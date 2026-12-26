-- migrate:up
-- E03 v1.3.0 (decisiones del dueño 2026-12-26): salida contractual para
-- errores permanentes de la cola. Extiende la instrucción de descarte del
-- supervisor con scope='elemento' (identificador, tipo, error y motivo),
-- entrega por canje/route-sheet/sync, acuse por elemento, último inventario
-- reportado por el teléfono para validar sin inspeccionar SQLite y auditoría
-- append-only del reemplazo nuevo con UUIDv7. Conserva la instrucción por
-- cantidad y no edita migraciones aplicadas ni toca telemetry_points (E05).
SET lock_timeout = '5s';

ALTER TABLE mobile_discard_instructions
  ADD COLUMN scope TEXT NOT NULL DEFAULT 'cantidad',
  ADD COLUMN item_id UUID,
  ADD COLUMN item_kind TEXT,
  ADD COLUMN item_error_code TEXT,
  ADD COLUMN reason TEXT,
  ADD COLUMN delivered_via TEXT,
  ADD COLUMN applied_via TEXT,
  ADD COLUMN ack_item_id UUID,
  ADD COLUMN ack_item_kind TEXT;

-- Backfill de instrucciones existentes: antes solo se entregaban en el canje
-- y solo se aplicaban por el acuse de sincronización.
UPDATE mobile_discard_instructions
   SET delivered_via = CASE WHEN delivered_at IS NOT NULL THEN 'canje' ELSE NULL END,
       applied_via = CASE WHEN applied_at IS NOT NULL THEN 'sync' ELSE NULL END;

ALTER TABLE mobile_discard_instructions
  ADD CONSTRAINT mobile_discard_instructions_scope_ck CHECK (
    scope IN ('cantidad', 'elemento')
  ),
  ADD CONSTRAINT mobile_discard_instructions_item_kind_ck CHECK (
    item_kind IS NULL OR item_kind IN ('delivery_event', 'gps_point', 'close_signal')
  ),
  ADD CONSTRAINT mobile_discard_instructions_item_error_ck CHECK (
    item_error_code IS NULL
    OR char_length(item_error_code) BETWEEN 1 AND 100
  ),
  ADD CONSTRAINT mobile_discard_instructions_reason_ck CHECK (
    reason IS NULL
    OR (char_length(reason) BETWEEN 1 AND 500 AND reason = btrim(reason))
  ),
  ADD CONSTRAINT mobile_discard_instructions_delivery_via_ck CHECK (
    delivered_via IS NULL OR delivered_via IN ('canje', 'route_sheet', 'sync')
  ),
  ADD CONSTRAINT mobile_discard_instructions_applied_via_ck CHECK (
    applied_via IS NULL OR applied_via = 'sync'
  ),
  -- delivered_via/applied_via son aditivas: una fila histórica o escrita por
  -- una versión anterior puede conservar delivered_at/applied_at sin via. Si
  -- vienen, exigen la fecha correspondiente; el código v1.3.0 siempre las fija.
  ADD CONSTRAINT mobile_discard_instructions_delivery_via_coherent_ck CHECK (
    delivered_via IS NULL OR delivered_at IS NOT NULL
  ),
  ADD CONSTRAINT mobile_discard_instructions_applied_via_coherent_ck CHECK (
    applied_via IS NULL OR applied_at IS NOT NULL
  ),
  ADD CONSTRAINT mobile_discard_instructions_scope_fields_ck CHECK (
    (
      scope = 'cantidad'
      AND item_id IS NULL
      AND item_kind IS NULL
      AND item_error_code IS NULL
      AND reason IS NULL
      AND ack_item_id IS NULL
      AND ack_item_kind IS NULL
    )
    OR (
      scope = 'elemento'
      AND quantity = 1
      AND item_id IS NOT NULL
      AND item_kind IS NOT NULL
      AND item_error_code IS NOT NULL
      AND reason IS NOT NULL
      AND (
        applied_at IS NULL
        OR (ack_item_id = item_id AND ack_item_kind = item_kind)
      )
    )
  ),
  ADD CONSTRAINT mobile_discard_instructions_ack_ck CHECK (
    (
      applied_at IS NULL
      AND ack_item_id IS NULL
      AND ack_item_kind IS NULL
    )
    OR (
      applied_at IS NOT NULL
      AND (
        (
          scope = 'cantidad'
          AND ack_item_id IS NULL
          AND ack_item_kind IS NULL
        )
        OR (
          scope = 'elemento'
          AND ack_item_id = item_id
          AND ack_item_kind = item_kind
        )
      )
    )
  );

-- Una sola instrucción activa (no aplicada) por elemento y teléfono.
CREATE UNIQUE INDEX mobile_discard_instructions_active_item_uidx
  ON mobile_discard_instructions (mobile_device_id, item_id)
  WHERE scope = 'elemento' AND applied_at IS NULL;
CREATE INDEX mobile_discard_instructions_item_idx
  ON mobile_discard_instructions (item_id)
  WHERE item_id IS NOT NULL;

-- Último inventario de cola reportado por el teléfono (queue-status / sync).
-- Es una caché de lectura del servidor, no la cola real: no borra ni escribe
-- nada en SQLite. Se reemplaza en cada reporte que trae queue.items.
CREATE TABLE mobile_queue_reported_items (
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  item_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('delivery_event', 'gps_point', 'close_signal')),
  status TEXT NOT NULL CHECK (status IN ('pendiente', 'error')),
  error_code TEXT,
  error_message TEXT,
  trip_id UUID,
  unit_id UUID,
  captured_at TIMESTAMPTZ,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (mobile_device_id, item_id),
  CONSTRAINT mobile_queue_reported_items_error_ck CHECK (
    (
      status = 'pendiente'
      AND error_code IS NULL
      AND error_message IS NULL
    )
    OR (
      status = 'error'
      AND error_code IS NOT NULL
      AND char_length(error_code) BETWEEN 1 AND 100
    )
  )
);

CREATE INDEX mobile_queue_reported_items_error_idx
  ON mobile_queue_reported_items (mobile_device_id, status, error_code);

-- Auditoría append-only del reemplazo nuevo con UUIDv7 generado tras un
-- descarte explícito por elemento. Un descarte tiene como máximo un reemplazo
-- y un UUID de reemplazo solo se audita una vez.
CREATE TABLE mobile_discard_replacements (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  instruction_id UUID NOT NULL UNIQUE REFERENCES mobile_discard_instructions(id),
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  original_item_id UUID NOT NULL,
  original_item_kind TEXT NOT NULL
    CHECK (original_item_kind IN ('delivery_event', 'gps_point', 'close_signal')),
  replacement_item_id UUID NOT NULL UNIQUE,
  replacement_item_kind TEXT NOT NULL
    CHECK (replacement_item_kind IN ('delivery_event', 'gps_point', 'close_signal')),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mobile_discard_replacements_new_id_ck CHECK (
    replacement_item_id <> original_item_id
  ),
  CONSTRAINT mobile_discard_replacements_same_kind_ck CHECK (
    replacement_item_kind = original_item_kind
  )
);

CREATE INDEX mobile_discard_replacements_device_idx
  ON mobile_discard_replacements (mobile_device_id, reported_at DESC);

CREATE FUNCTION mobile_discard_replacements_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Tabla append-only: % no está permitido (E03-REQ-17).', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER mobile_discard_replacements_immutable
  BEFORE UPDATE OR DELETE ON mobile_discard_replacements
  FOR EACH ROW EXECUTE FUNCTION mobile_discard_replacements_reject_mutation();
CREATE TRIGGER mobile_discard_replacements_no_truncate
  BEFORE TRUNCATE ON mobile_discard_replacements
  FOR EACH STATEMENT EXECUTE FUNCTION mobile_discard_replacements_reject_mutation();

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('mobile_discard_replacements') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS mobile_discard_replacements_no_truncate
      ON mobile_discard_replacements;
    DROP TRIGGER IF EXISTS mobile_discard_replacements_immutable
      ON mobile_discard_replacements;
  END IF;
END $$;
DROP TABLE IF EXISTS mobile_discard_replacements;
DROP FUNCTION IF EXISTS mobile_discard_replacements_reject_mutation() CASCADE;

DROP INDEX IF EXISTS mobile_queue_reported_items_error_idx;
DROP TABLE IF EXISTS mobile_queue_reported_items;

DROP INDEX IF EXISTS mobile_discard_instructions_item_idx;
DROP INDEX IF EXISTS mobile_discard_instructions_active_item_uidx;

DO $$
BEGIN
  IF to_regclass('mobile_discard_instructions') IS NOT NULL THEN
    ALTER TABLE mobile_discard_instructions
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_ack_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_scope_fields_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_applied_via_coherent_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_delivery_via_coherent_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_applied_via_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_delivery_via_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_reason_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_item_error_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_item_kind_ck,
      DROP CONSTRAINT IF EXISTS mobile_discard_instructions_scope_ck,
      DROP COLUMN IF EXISTS ack_item_kind,
      DROP COLUMN IF EXISTS ack_item_id,
      DROP COLUMN IF EXISTS applied_via,
      DROP COLUMN IF EXISTS delivered_via,
      DROP COLUMN IF EXISTS reason,
      DROP COLUMN IF EXISTS item_error_code,
      DROP COLUMN IF EXISTS item_kind,
      DROP COLUMN IF EXISTS item_id,
      DROP COLUMN IF EXISTS scope;
  END IF;
END $$;

RESET lock_timeout;
