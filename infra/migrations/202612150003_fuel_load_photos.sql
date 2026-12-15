-- migrate:up
SET lock_timeout = '5s';

CREATE TABLE fuel_load_photos (
  fuel_load_id UUID PRIMARY KEY REFERENCES fuel_loads(id),
  media_type TEXT NOT NULL
    CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  sha256 BYTEA NOT NULL CHECK (octet_length(sha256) = 32),
  content BYTEA NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fuel_load_photos_size_matches CHECK (octet_length(content) = byte_size)
);

RESET lock_timeout;

-- migrate:down
DROP TABLE IF EXISTS fuel_load_photos;
