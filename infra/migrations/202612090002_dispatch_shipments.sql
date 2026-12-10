-- migrate:up
CREATE TABLE dispatch_shipments (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  delivery_point_id UUID REFERENCES delivery_points(id),
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- La coordenada es la identidad operativa del envío (AD-20): agrupar por
-- delivery_point_id nunca uniría a dos clientes en el mismo predio.
CREATE UNIQUE INDEX dispatch_shipments_lat_lng_uidx ON dispatch_shipments (lat, lng);

ALTER TABLE orders ADD COLUMN shipment_id UUID REFERENCES dispatch_shipments(id);

CREATE INDEX orders_shipment_id_idx ON orders (shipment_id);

CREATE TABLE dispatch_reservations (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  shipment_id UUID NOT NULL REFERENCES dispatch_shipments(id) ON DELETE CASCADE,
  draft_id UUID NOT NULL,
  supervisor_id UUID NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  last_action_at TIMESTAMPTZ NOT NULL,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un envío solo puede estar reservado por un supervisor a la vez (AD-24).
CREATE UNIQUE INDEX dispatch_reservations_active_shipment_uidx
  ON dispatch_reservations (shipment_id)
  WHERE released_at IS NULL;

CREATE INDEX dispatch_reservations_active_draft_idx
  ON dispatch_reservations (draft_id)
  WHERE released_at IS NULL;

CREATE TABLE dispatch_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('trip', 'shipment')),
  entity_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX dispatch_events_entity_idx
  ON dispatch_events (entity_type, entity_id, created_at ASC);

-- migrate:down
DROP TABLE IF EXISTS dispatch_events;

ALTER TABLE IF EXISTS orders DROP COLUMN IF EXISTS shipment_id;

DROP TABLE IF EXISTS dispatch_reservations;
DROP TABLE IF EXISTS dispatch_shipments;
