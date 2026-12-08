-- migrate:up
ALTER TABLE delivery_points
  ADD COLUMN references_text TEXT;

ALTER TABLE orders
  ADD COLUMN delivery_references_snapshot TEXT;

-- migrate:down
ALTER TABLE IF EXISTS orders
  DROP COLUMN IF EXISTS delivery_references_snapshot;

ALTER TABLE IF EXISTS delivery_points
  DROP COLUMN IF EXISTS references_text;
