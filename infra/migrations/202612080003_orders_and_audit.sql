-- migrate:up
CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  erp_folio TEXT NOT NULL,
  probable_delivery_date DATE NOT NULL,
  customer_id UUID NOT NULL REFERENCES customers(id),
  customer_name_snapshot TEXT NOT NULL,
  delivery_point_id UUID NOT NULL REFERENCES delivery_points(id),
  delivery_address_snapshot TEXT NOT NULL,
  delivery_lat NUMERIC(9, 6) NOT NULL,
  delivery_lng NUMERIC(9, 6) NOT NULL,
  contact_phone TEXT NOT NULL,
  delivery_window_text TEXT NOT NULL,
  notes TEXT,
  dist_center_lat NUMERIC(9, 6) NOT NULL,
  dist_center_lng NUMERIC(9, 6) NOT NULL,
  initial_eta_seconds INTEGER NOT NULL,
  initial_distance_meters INTEGER NOT NULL,
  osrm_snap_distance_meters INTEGER NOT NULL,
  osrm_validation_id UUID NOT NULL UNIQUE REFERENCES osrm_validations(id),
  joint_delivery_group_id UUID,
  status TEXT NOT NULL CHECK (
    status IN ('capturado', 'asignado', 'cancelacion_solicitada', 'cancelado')
  ),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_by UUID REFERENCES users(id),
  cancelled_at TIMESTAMPTZ
);

CREATE INDEX orders_created_at_idx ON orders (created_at DESC);
CREATE INDEX orders_customer_created_at_idx ON orders (customer_id, created_at DESC);
CREATE INDEX orders_joint_delivery_group_idx
  ON orders (joint_delivery_group_id)
  WHERE joint_delivery_group_id IS NOT NULL;

CREATE TABLE order_audit_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  order_id UUID NOT NULL REFERENCES orders(id),
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX order_audit_events_order_created_idx
  ON order_audit_events (order_id, created_at ASC);

-- migrate:down
DROP TABLE IF EXISTS order_audit_events;
DROP TABLE IF EXISTS orders;
