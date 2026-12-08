-- migrate:up
CREATE TABLE order_board_notices (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  order_id UUID NOT NULL REFERENCES orders(id),
  notice_type TEXT NOT NULL CHECK (
    notice_type IN ('direct_cancellation_notice', 'cancellation_requested')
  ),
  status TEXT NOT NULL CHECK (
    status IN ('info', 'pending', 'resolved')
  ),
  erp_folio_snapshot TEXT NOT NULL,
  customer_name_snapshot TEXT NOT NULL,
  reason TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX order_board_notices_pending_idx
  ON order_board_notices (status, created_at DESC)
  WHERE status = 'pending';

CREATE INDEX order_board_notices_created_id_idx
  ON order_board_notices (created_at DESC, id DESC);

CREATE INDEX order_board_notices_order_idx
  ON order_board_notices (order_id);

-- migrate:down
DROP TABLE IF EXISTS order_board_notices;
