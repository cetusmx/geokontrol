-- migrate:up
CREATE TABLE units (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  code TEXT NOT NULL,
  plate TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX units_code_uidx ON units (code);

CREATE TABLE operators (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  full_name TEXT NOT NULL,
  phone TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX operators_active_idx ON operators (is_active);

CREATE TABLE assistants (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  full_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX assistants_active_idx ON assistants (is_active);

CREATE TABLE fuel_stations (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  name TEXT NOT NULL,
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX fuel_stations_active_idx ON fuel_stations (is_active);

CREATE TABLE warehouses (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  name TEXT NOT NULL,
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  loading_minutes INTEGER NOT NULL DEFAULT 30
    CHECK (loading_minutes BETWEEN 1 AND 480),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX warehouses_active_idx ON warehouses (is_active);

ALTER TABLE company_settings
  ADD COLUMN stop_service_minutes INTEGER NOT NULL DEFAULT 15
    CHECK (stop_service_minutes BETWEEN 1 AND 240),
  ADD COLUMN dispatch_reservation_minutes INTEGER NOT NULL DEFAULT 20
    CHECK (dispatch_reservation_minutes BETWEEN 1 AND 240),
  ADD COLUMN dispatch_settings_updated_by UUID REFERENCES users(id),
  ADD COLUMN dispatch_settings_updated_at TIMESTAMPTZ;

-- migrate:down
ALTER TABLE IF EXISTS company_settings
  DROP COLUMN IF EXISTS dispatch_settings_updated_at,
  DROP COLUMN IF EXISTS dispatch_settings_updated_by,
  DROP COLUMN IF EXISTS dispatch_reservation_minutes,
  DROP COLUMN IF EXISTS stop_service_minutes;

DROP TABLE IF EXISTS warehouses;
DROP TABLE IF EXISTS fuel_stations;
DROP TABLE IF EXISTS assistants;
DROP TABLE IF EXISTS operators;
DROP TABLE IF EXISTS units;
