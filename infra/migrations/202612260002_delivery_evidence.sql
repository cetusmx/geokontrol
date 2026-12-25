-- migrate:up
-- E03: evento de entrega append-only, firma vectorial de campo y fotografía
-- del documento firmado. La firma y la fotografía se sirven solo por API
-- autenticada (patrón E04/E07, nunca URL pública). Sin columna de empresa
-- (AD-1, INV-15) y sin cambiar el estado de los pedidos de E01/E02.
SET lock_timeout = '5s';

CREATE FUNCTION delivery_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Tabla append-only: % no está permitido (INV-16).', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

-- Firma de campo: trazo vectorial normalizado en un viewBox propio. Se
-- comparte entre varios pedidos de la misma parada sin duplicar el trazo.
CREATE TABLE delivery_signatures (
  id UUID PRIMARY KEY,
  mobile_device_id UUID NOT NULL REFERENCES mobile_devices(id),
  view_box_width INTEGER NOT NULL CHECK (view_box_width BETWEEN 100 AND 10000),
  view_box_height INTEGER NOT NULL CHECK (view_box_height BETWEEN 100 AND 10000),
  strokes JSONB NOT NULL,
  stroke_count INTEGER NOT NULL CHECK (stroke_count BETWEEN 1 AND 8),
  point_count INTEGER NOT NULL CHECK (point_count BETWEEN 2 AND 2000),
  sha256 BYTEA NOT NULL CHECK (octet_length(sha256) = 32),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 65536),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Fotografía del documento firmado (mostrador): contenido en PostgreSQL,
-- inmutable, con metadatos de tipo, tamaño y huella.
CREATE TABLE delivery_document_photos (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  media_type TEXT NOT NULL
    CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 BYTEA NOT NULL CHECK (octet_length(sha256) = 32),
  content BYTEA NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT delivery_document_photos_size_matches
    CHECK (octet_length(content) = byte_size)
);

-- Un evento por pedido entregado. El canal y el tipo de evidencia son
-- excluyentes y coherentes con sus referencias (INV-8, INV-16). El operador
-- no se guarda aquí: se resuelve de la tripulación vigente del viaje (AD-5).
CREATE TABLE delivery_events (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES orders(id),
  trip_id UUID NOT NULL REFERENCES trips(id),
  trip_stop_id UUID NOT NULL REFERENCES trip_stops(id),
  channel TEXT NOT NULL CHECK (channel IN ('campo', 'mostrador')),
  evidence_type TEXT NOT NULL CHECK (evidence_type IN ('firma', 'foto_documento')),
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recipient_name TEXT,
  recipient_role TEXT,
  recipient_note TEXT,
  missing_items_note TEXT,
  counter_observation TEXT,
  signature_id UUID REFERENCES delivery_signatures(id),
  photo_id UUID REFERENCES delivery_document_photos(id),
  mobile_device_id UUID REFERENCES mobile_devices(id),
  recorded_by_user_id UUID REFERENCES users(id),
  CONSTRAINT delivery_events_one_per_order UNIQUE (order_id),
  CONSTRAINT delivery_events_channel_evidence_ck CHECK (
    (
      channel = 'campo'
      AND evidence_type = 'firma'
      AND signature_id IS NOT NULL
      AND photo_id IS NULL
      AND mobile_device_id IS NOT NULL
      AND recorded_by_user_id IS NULL
      AND recipient_name IS NOT NULL
      AND char_length(btrim(recipient_name)) BETWEEN 1 AND 120
      AND counter_observation IS NULL
    )
    OR (
      channel = 'mostrador'
      AND evidence_type = 'foto_documento'
      AND photo_id IS NOT NULL
      AND signature_id IS NULL
      AND mobile_device_id IS NULL
      AND recorded_by_user_id IS NOT NULL
      AND recipient_name IS NULL
      AND recipient_role IS NULL
      AND recipient_note IS NULL
      AND missing_items_note IS NULL
    )
  ),
  CONSTRAINT delivery_events_mostrador_server_time_ck CHECK (
    channel <> 'mostrador' OR occurred_at = received_at
  ),
  CONSTRAINT delivery_events_text_bounds_ck CHECK (
    (recipient_name IS NULL OR char_length(btrim(recipient_name)) <= 120)
    AND (recipient_role IS NULL OR char_length(btrim(recipient_role)) BETWEEN 1 AND 80)
    AND (recipient_note IS NULL OR char_length(btrim(recipient_note)) BETWEEN 1 AND 300)
    AND (missing_items_note IS NULL
         OR char_length(btrim(missing_items_note)) BETWEEN 1 AND 500)
    AND (counter_observation IS NULL
         OR char_length(btrim(counter_observation)) BETWEEN 1 AND 500)
  )
);

CREATE INDEX delivery_events_trip_idx
  ON delivery_events (trip_id, trip_stop_id, occurred_at);
CREATE INDEX delivery_events_mobile_device_idx
  ON delivery_events (mobile_device_id)
  WHERE mobile_device_id IS NOT NULL;
CREATE INDEX delivery_events_signature_idx
  ON delivery_events (signature_id)
  WHERE signature_id IS NOT NULL;
CREATE INDEX delivery_events_photo_idx
  ON delivery_events (photo_id)
  WHERE photo_id IS NOT NULL;
CREATE INDEX delivery_events_received_idx ON delivery_events (received_at DESC);

-- La evidencia no se edita ni se borra después de guardada (INV-16).
CREATE TRIGGER delivery_signatures_immutable
  BEFORE UPDATE OR DELETE ON delivery_signatures
  FOR EACH ROW EXECUTE FUNCTION delivery_reject_mutation();
CREATE TRIGGER delivery_signatures_no_truncate
  BEFORE TRUNCATE ON delivery_signatures
  FOR EACH STATEMENT EXECUTE FUNCTION delivery_reject_mutation();

CREATE TRIGGER delivery_document_photos_immutable
  BEFORE UPDATE OR DELETE ON delivery_document_photos
  FOR EACH ROW EXECUTE FUNCTION delivery_reject_mutation();
CREATE TRIGGER delivery_document_photos_no_truncate
  BEFORE TRUNCATE ON delivery_document_photos
  FOR EACH STATEMENT EXECUTE FUNCTION delivery_reject_mutation();

CREATE TRIGGER delivery_events_immutable
  BEFORE UPDATE OR DELETE ON delivery_events
  FOR EACH ROW EXECUTE FUNCTION delivery_reject_mutation();
CREATE TRIGGER delivery_events_no_truncate
  BEFORE TRUNCATE ON delivery_events
  FOR EACH STATEMENT EXECUTE FUNCTION delivery_reject_mutation();

-- Lectura estable para E08: una fila por pedido con el evento de entrega.
-- La ausencia de fila es un dato opcional (`deliveryEvent = null`) y no un
-- motivo de incompletitud (E03-REQ-44, E03-REQ-45).
CREATE VIEW delivery_event_analysis_v AS
SELECT e.id AS delivery_event_id,
       e.order_id,
       e.trip_id,
       e.occurred_at,
       e.received_at,
       e.channel,
       e.evidence_type AS evidence,
       e.signature_id,
       e.photo_id
  FROM delivery_events e;

-- La bandeja de evidencia filtra por fecha operativa y ordena por salida
-- planeada; incluye viajes abiertos y cerrados, no solo terminales.
CREATE INDEX trips_evidence_list_idx
  ON trips (operational_date DESC, planned_departure_at DESC, trip_number DESC, id DESC);

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP INDEX IF EXISTS trips_evidence_list_idx;
DROP VIEW IF EXISTS delivery_event_analysis_v;
DROP TABLE IF EXISTS delivery_events;
DROP TABLE IF EXISTS delivery_document_photos;
DROP TABLE IF EXISTS delivery_signatures;
DROP FUNCTION IF EXISTS delivery_reject_mutation() CASCADE;

RESET lock_timeout;
