-- migrate:up
-- Liberación de pedidos de un viaje cerrado (cierre automático seguro y
-- resolución de pedidos abiertos). La fila de trip_stop_orders se conserva como
-- historia: la liberación marca autor, hora y motivo opcional (máx. 500).
ALTER TABLE trip_stop_orders
  ADD COLUMN released_at TIMESTAMPTZ,
  ADD COLUMN released_by UUID REFERENCES users(id),
  ADD COLUMN release_reason TEXT;

ALTER TABLE trip_stop_orders
  ADD CONSTRAINT trip_stop_orders_release_coherent
    CHECK (
      (released_at IS NULL AND released_by IS NULL AND release_reason IS NULL)
      OR (released_at IS NOT NULL AND released_by IS NOT NULL)
    ),
  ADD CONSTRAINT trip_stop_orders_release_reason_length
    CHECK (release_reason IS NULL OR char_length(release_reason) <= 500);

-- migrate:down
ALTER TABLE IF EXISTS trip_stop_orders
  DROP CONSTRAINT IF EXISTS trip_stop_orders_release_reason_length,
  DROP CONSTRAINT IF EXISTS trip_stop_orders_release_coherent;

ALTER TABLE IF EXISTS trip_stop_orders
  DROP COLUMN IF EXISTS release_reason,
  DROP COLUMN IF EXISTS released_by,
  DROP COLUMN IF EXISTS released_at;
