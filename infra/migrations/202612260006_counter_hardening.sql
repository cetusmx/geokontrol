-- migrate:up
-- E03 endurecimiento de mostrador y elegibles (v1.2.0):
--   1. Ciclo de vida de fotos de mostrador: pendiente -> referenciada|
--      expirada. Las fotos referenciadas por eventos guardados son inmutables.
--   2. Unicidad de huella SHA-256 entre fotos activas y limpieza controlada de
--      huérfanas vencidas (contenido purgado, metadatos conservados).
--   3. Idempotencia de POST /counter por request_id, con respuesta previa
--      almacenada y sin duplicar eventos.
--   4. Serialización total de la escritura de trip_verdicts con la captura en
--      mostrador mediante bloqueo de la fila del viaje.
-- No edita migraciones aplicadas ni toca telemetry_points (E05), E02, E04,
-- E07 ni E08. Sin columna de empresa (AD-1, INV-15).
SET lock_timeout = '5s';

-- 1) Ciclo de vida de delivery_document_photos.
-- El trigger append-only original rechaza todo UPDATE/DELETE; se sustituye
-- por un guardián que solo admite las transiciones pendiente ->
-- referenciada (al insertar un evento) y pendiente -> expirada (limpieza).
DROP TRIGGER IF EXISTS delivery_document_photos_immutable ON delivery_document_photos;

ALTER TABLE delivery_document_photos
  ADD COLUMN status TEXT,
  ADD COLUMN expires_at TIMESTAMPTZ,
  ADD COLUMN referenced_at TIMESTAMPTZ,
  ADD COLUMN purged_at TIMESTAMPTZ;

ALTER TABLE delivery_document_photos
  ALTER COLUMN content DROP NOT NULL;

ALTER TABLE delivery_document_photos
  DROP CONSTRAINT IF EXISTS delivery_document_photos_size_matches;

UPDATE delivery_document_photos ph
   SET status = CASE
         WHEN EXISTS (SELECT 1 FROM delivery_events e WHERE e.photo_id = ph.id)
           THEN 'referenciada'
         ELSE 'pendiente'
       END,
       referenced_at = (
         SELECT min(e.received_at)
           FROM delivery_events e
          WHERE e.photo_id = ph.id
       ),
       expires_at = ph.uploaded_at + interval '24 hours',
       purged_at = NULL;

-- Duplicados activos preexistentes: una pendiente con la misma huella que una
-- foto ya referenciada es huérfana y se purga; entre pendientes duplicadas se
-- conserva la más antigua. Así el índice parcial único puede crearse sin fallar
-- y sin tocar ninguna foto referenciada.
UPDATE delivery_document_photos ph
   SET status = 'expirada',
       content = NULL,
       purged_at = now()
 WHERE ph.status = 'pendiente'
   AND EXISTS (
     SELECT 1
       FROM delivery_document_photos ref
      WHERE ref.sha256 = ph.sha256
        AND ref.status = 'referenciada'
   );

WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY sha256
           ORDER BY uploaded_at ASC, id ASC
         ) AS rn
    FROM delivery_document_photos
   WHERE status = 'pendiente'
)
UPDATE delivery_document_photos ph
   SET status = 'expirada',
       content = NULL,
       purged_at = now()
  FROM ranked r
 WHERE ph.id = r.id
   AND r.rn > 1;

ALTER TABLE delivery_document_photos
  ALTER COLUMN status SET NOT NULL,
  ALTER COLUMN status SET DEFAULT 'pendiente',
  ALTER COLUMN expires_at SET NOT NULL,
  ALTER COLUMN expires_at SET DEFAULT (now() + interval '24 hours');

ALTER TABLE delivery_document_photos
  ADD CONSTRAINT delivery_document_photos_status_ck
    CHECK (status IN ('pendiente', 'referenciada', 'expirada')),
  ADD CONSTRAINT delivery_document_photos_lifecycle_ck CHECK (
    (
      status = 'pendiente'
      AND content IS NOT NULL
      AND referenced_at IS NULL
      AND purged_at IS NULL
      AND octet_length(content) = byte_size
      AND expires_at > uploaded_at
    )
    OR (
      status = 'referenciada'
      AND content IS NOT NULL
      AND referenced_at IS NOT NULL
      AND purged_at IS NULL
      AND octet_length(content) = byte_size
      AND expires_at > uploaded_at
    )
    OR (
      status = 'expirada'
      AND content IS NULL
      AND referenced_at IS NULL
      AND purged_at IS NOT NULL
      AND expires_at > uploaded_at
    )
  );

-- La política de vigencia vive en la base: toda foto nace con 24 h de vida
-- pendiente calculadas desde uploaded_at, aunque el cliente no envíe expires_at.
CREATE FUNCTION delivery_document_photos_set_expiry() RETURNS trigger AS $$
BEGIN
  NEW.expires_at := NEW.uploaded_at + interval '24 hours';
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER delivery_document_photos_set_expiry
  BEFORE INSERT ON delivery_document_photos
  FOR EACH ROW EXECUTE FUNCTION delivery_document_photos_set_expiry();

-- Un solo pendiente por huella; la API serializa además la búsqueda y creación
-- por huella y rechaza cualquier huella activa (pendiente o referenciada).
CREATE UNIQUE INDEX delivery_document_photos_pending_sha_uidx
  ON delivery_document_photos (sha256)
  WHERE status = 'pendiente';
CREATE INDEX delivery_document_photos_active_sha_idx
  ON delivery_document_photos (sha256)
  WHERE status IN ('pendiente', 'referenciada');
CREATE INDEX delivery_document_photos_purge_idx
  ON delivery_document_photos (expires_at)
  WHERE status = 'pendiente';

CREATE FUNCTION delivery_document_photos_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Tabla append-only: DELETE no está permitido (INV-16).'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.media_type IS DISTINCT FROM OLD.media_type
     OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256
     OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
     OR NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
  THEN
    RAISE EXCEPTION 'Los metadatos y el contenido de la foto son inmutables (INV-16).'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF OLD.status = 'pendiente' AND NEW.status = 'referenciada' THEN
    IF NEW.content IS DISTINCT FROM OLD.content
       OR NEW.referenced_at IS NULL
       OR NEW.purged_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Transición inválida de foto de mostrador pendiente a referenciada.'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'pendiente' AND NEW.status = 'expirada' THEN
    IF OLD.expires_at > now()
       OR EXISTS (SELECT 1 FROM delivery_events e WHERE e.photo_id = OLD.id)
       OR NEW.content IS NOT NULL
       OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
       OR NEW.referenced_at IS NOT NULL
       OR NEW.purged_at IS NULL
    THEN
      RAISE EXCEPTION 'Solo una foto pendiente vencida y sin eventos puede expirarse.'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Tabla append-only: % no está permitido (INV-16).', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER delivery_document_photos_immutable
  BEFORE UPDATE OR DELETE ON delivery_document_photos
  FOR EACH ROW EXECUTE FUNCTION delivery_document_photos_guard();

-- Limpieza controlada: solo fotos pendientes vencidas y sin eventos. Devuelve
-- la cantidad de filas purgadas; no borra metadatos ni filas referenciadas.
CREATE FUNCTION delivery_document_photos_purge_expired(p_limit INTEGER DEFAULT 100)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 THEN
    RAISE EXCEPTION 'p_limit debe ser mayor o igual a 1.'
      USING ERRCODE = 'check_violation';
  END IF;

  WITH candidates AS (
    SELECT ph.id
      FROM delivery_document_photos ph
     WHERE ph.status = 'pendiente'
       AND ph.expires_at <= now()
       AND NOT EXISTS (
         SELECT 1 FROM delivery_events e WHERE e.photo_id = ph.id
       )
     ORDER BY ph.expires_at ASC, ph.id ASC
     LIMIT p_limit
     FOR UPDATE SKIP LOCKED
  )
  UPDATE delivery_document_photos ph
     SET status = 'expirada',
         content = NULL,
         purged_at = now()
    FROM candidates c
   WHERE ph.id = c.id;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 2) Un evento de mostrador nunca referencia una foto expirada y, al
-- insertarse, marca la foto pendiente como referenciada (inmutable desde ese
-- momento). El bloqueo FOR SHARE serializa la inserción con la purga.
CREATE FUNCTION delivery_events_photo_reference_guard() RETURNS trigger AS $$
DECLARE
  v_status TEXT;
BEGIN
  IF NEW.photo_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT ph.status
    INTO v_status
    FROM delivery_document_photos ph
   WHERE ph.id = NEW.photo_id
   FOR SHARE;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_status = 'expirada' THEN
    RAISE EXCEPTION 'La fotografía de mostrador expiró y no puede referenciarse.'
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'delivery_events_photo_active_ck';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER delivery_events_photo_reference_guard
  BEFORE INSERT ON delivery_events
  FOR EACH ROW EXECUTE FUNCTION delivery_events_photo_reference_guard();

CREATE FUNCTION delivery_events_mark_photo_referenced() RETURNS trigger AS $$
BEGIN
  IF NEW.photo_id IS NULL THEN
    RETURN NEW;
  END IF;

  UPDATE delivery_document_photos
     SET status = 'referenciada',
         referenced_at = now()
   WHERE id = NEW.photo_id
     AND status = 'pendiente';

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER delivery_events_mark_photo_referenced
  AFTER INSERT ON delivery_events
  FOR EACH ROW EXECUTE FUNCTION delivery_events_mark_photo_referenced();

-- 3) Idempotencia de POST /counter: una fila por request_id con la huella del
-- request canónico y la respuesta almacenada. Append-only: no se edita ni se
-- borra. Una foto solo puede respaldar una captura registrada (varios eventos
-- dentro de la misma captura comparten el mismo request_id).
CREATE TABLE delivery_counter_capture_requests (
  request_id UUID PRIMARY KEY,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  trip_id UUID NOT NULL REFERENCES trips(id),
  photo_id UUID NOT NULL REFERENCES delivery_document_photos(id),
  request_hash BYTEA NOT NULL CHECK (octet_length(request_hash) = 32),
  response JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX delivery_counter_capture_requests_photo_uidx
  ON delivery_counter_capture_requests (photo_id);
CREATE INDEX delivery_counter_capture_requests_trip_idx
  ON delivery_counter_capture_requests (trip_id, created_at DESC);

CREATE TRIGGER delivery_counter_capture_requests_immutable
  BEFORE UPDATE OR DELETE ON delivery_counter_capture_requests
  FOR EACH ROW EXECUTE FUNCTION delivery_reject_mutation();
CREATE TRIGGER delivery_counter_capture_requests_no_truncate
  BEFORE TRUNCATE ON delivery_counter_capture_requests
  FOR EACH STATEMENT EXECUTE FUNCTION delivery_reject_mutation();

-- 4) Serialización total de veredicto (inserción, actualización o exclusión)
-- con la captura en mostrador. La captura bloquea la fila de trips FOR SHARE;
-- cualquier escritura de trip_verdicts toma primero la misma fila FOR NO KEY
-- UPDATE, incompatible con FOR SHARE. La cancelación de viaje ya bloquea trips
-- FOR UPDATE y la de pedido bloquea orders FOR UPDATE; la captura bloquea en
-- lote las filas de orders/trip_stops/trip_stop_orders FOR SHARE.
CREATE FUNCTION trip_verdicts_serialize_with_counter() RETURNS trigger AS $$
DECLARE
  v_trip_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_trip_id := OLD.trip_id;
  ELSE
    v_trip_id := NEW.trip_id;
  END IF;

  PERFORM 1
     FROM trips
    WHERE id = v_trip_id
      FOR NO KEY UPDATE;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trip_verdicts_serialize_counter
  BEFORE INSERT OR UPDATE OR DELETE ON trip_verdicts
  FOR EACH ROW EXECUTE FUNCTION trip_verdicts_serialize_with_counter();

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

-- El down debe poder ejecutarse en una base vacía o ya bajada (prepareDatabase
-- hace down de todas las migraciones antes de su primer up). Se toleran
-- relaciones ausentes sin perder la reversibilidad cuando sí existen.
DO $$
BEGIN
  IF to_regclass('trip_verdicts') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trip_verdicts_serialize_counter ON trip_verdicts;
  END IF;
END $$;
DROP FUNCTION IF EXISTS trip_verdicts_serialize_with_counter();

DO $$
BEGIN
  IF to_regclass('delivery_counter_capture_requests') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS delivery_counter_capture_requests_no_truncate
      ON delivery_counter_capture_requests;
    DROP TRIGGER IF EXISTS delivery_counter_capture_requests_immutable
      ON delivery_counter_capture_requests;
  END IF;
END $$;
DROP INDEX IF EXISTS delivery_counter_capture_requests_trip_idx;
DROP INDEX IF EXISTS delivery_counter_capture_requests_photo_uidx;
DROP TABLE IF EXISTS delivery_counter_capture_requests;

DO $$
BEGIN
  IF to_regclass('delivery_events') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS delivery_events_mark_photo_referenced ON delivery_events;
    DROP TRIGGER IF EXISTS delivery_events_photo_reference_guard ON delivery_events;
  END IF;
END $$;
DROP FUNCTION IF EXISTS delivery_events_mark_photo_referenced();
DROP FUNCTION IF EXISTS delivery_events_photo_reference_guard();

DROP FUNCTION IF EXISTS delivery_document_photos_purge_expired(INTEGER);

DROP INDEX IF EXISTS delivery_document_photos_purge_idx;
DROP INDEX IF EXISTS delivery_document_photos_active_sha_idx;
DROP INDEX IF EXISTS delivery_document_photos_pending_sha_uidx;

DO $$
BEGIN
  IF to_regclass('delivery_document_photos') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS delivery_document_photos_set_expiry ON delivery_document_photos;
    DROP TRIGGER IF EXISTS delivery_document_photos_immutable ON delivery_document_photos;
  END IF;
END $$;
DROP FUNCTION IF EXISTS delivery_document_photos_set_expiry();
DROP FUNCTION IF EXISTS delivery_document_photos_guard();

DO $$
BEGIN
  IF to_regclass('delivery_document_photos') IS NOT NULL THEN
    -- Las filas expiradas ya no tienen contenido; se retiran para poder
    -- restaurar content NOT NULL y el CHECK original. Las referenciadas nunca
    -- se tocan. Si la columna status ya no existe (down repetido), no hay nada
    -- que retirar.
    IF EXISTS (
      SELECT 1
        FROM pg_attribute
       WHERE attrelid = to_regclass('delivery_document_photos')
         AND attname = 'status'
         AND NOT attisdropped
    ) THEN
      DELETE FROM delivery_document_photos WHERE status = 'expirada';
    END IF;

    ALTER TABLE delivery_document_photos
      DROP CONSTRAINT IF EXISTS delivery_document_photos_lifecycle_ck,
      DROP CONSTRAINT IF EXISTS delivery_document_photos_status_ck;

    ALTER TABLE delivery_document_photos
      DROP COLUMN IF EXISTS purged_at,
      DROP COLUMN IF EXISTS referenced_at,
      DROP COLUMN IF EXISTS expires_at,
      DROP COLUMN IF EXISTS status;

    ALTER TABLE delivery_document_photos
      ALTER COLUMN content SET NOT NULL;

    IF NOT EXISTS (
      SELECT 1
        FROM pg_constraint
       WHERE conrelid = to_regclass('delivery_document_photos')
         AND conname = 'delivery_document_photos_size_matches'
    ) THEN
      ALTER TABLE delivery_document_photos
        ADD CONSTRAINT delivery_document_photos_size_matches
          CHECK (octet_length(content) = byte_size);
    END IF;

    IF to_regprocedure('delivery_reject_mutation()') IS NOT NULL
       AND NOT EXISTS (
         SELECT 1
           FROM pg_trigger
          WHERE tgrelid = to_regclass('delivery_document_photos')
            AND tgname = 'delivery_document_photos_immutable'
            AND NOT tgisinternal
       )
    THEN
      CREATE TRIGGER delivery_document_photos_immutable
        BEFORE UPDATE OR DELETE ON delivery_document_photos
        FOR EACH ROW EXECUTE FUNCTION delivery_reject_mutation();
    END IF;
  END IF;
END $$;

RESET lock_timeout;
