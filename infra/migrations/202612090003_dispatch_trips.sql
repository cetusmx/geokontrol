-- migrate:up
CREATE TABLE trips (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  operational_date DATE NOT NULL,
  trip_number INTEGER NOT NULL CHECK (trip_number >= 1),
  unit_id UUID NOT NULL REFERENCES units(id),
  operator_id UUID NOT NULL REFERENCES operators(id),
  status TEXT NOT NULL DEFAULT 'asignado'
    CHECK (status IN ('asignado', 'en_curso', 'cerrado', 'cancelado')),
  planned_departure_at TIMESTAMPTZ NOT NULL,
  planned_return_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  started_by UUID REFERENCES users(id),
  start_source TEXT CHECK (start_source IS NULL OR start_source IN ('manual', 'telemetria')),
  closed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id),
  cancel_reason TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- La fuente de arranque solo existe si hay hora real de salida (AD-21).
  CHECK (start_source IS NULL OR started_at IS NOT NULL)
);

-- Folio consecutivo por fecha operativa; el número se asigna bajo advisory lock.
CREATE UNIQUE INDEX trips_operational_date_trip_number_uidx
  ON trips (operational_date, trip_number);

-- Una unidad no puede tener dos viajes abiertos (E02-REQ-38, AD-21).
CREATE UNIQUE INDEX trips_open_unit_uidx
  ON trips (unit_id)
  WHERE status IN ('asignado', 'en_curso');

CREATE INDEX trips_operational_date_idx ON trips (operational_date, trip_number DESC);

CREATE TABLE trip_assistants (
  trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  assistant_id UUID NOT NULL REFERENCES assistants(id),
  position SMALLINT NOT NULL CHECK (position BETWEEN 1 AND 5),
  PRIMARY KEY (trip_id, assistant_id),
  CONSTRAINT trip_assistants_trip_position_key UNIQUE (trip_id, position)
);

CREATE TABLE trip_stops (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  stop_type TEXT NOT NULL
    CHECK (stop_type IN ('entrega', 'gasolinera', 'comida', 'almacen')),
  delivery_point_id UUID REFERENCES delivery_points(id),
  fuel_station_id UUID REFERENCES fuel_stations(id),
  warehouse_id UUID REFERENCES warehouses(id),
  label TEXT,
  lat NUMERIC(9, 6),
  lng NUMERIC(9, 6),
  service_minutes INTEGER NOT NULL DEFAULT 0 CHECK (service_minutes BETWEEN 0 AND 480),
  eta_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Diferible para poder reordenar dentro de una transacción.
  CONSTRAINT trip_stops_trip_sequence_key UNIQUE (trip_id, sequence)
    DEFERRABLE INITIALLY DEFERRED,
  -- La comida no es punto de ruteo y no tiene pin (E02-REQ-34).
  CONSTRAINT trip_stops_coordinates_check
    CHECK (stop_type = 'comida' OR (lat IS NOT NULL AND lng IS NOT NULL)),
  -- Coherencia de referencia: solo entrega trae punto, solo gasolinera trae
  -- gasolinera y solo almacén trae almacén (AD-23).
  CONSTRAINT trip_stops_reference_check CHECK (
    (stop_type = 'entrega' AND fuel_station_id IS NULL AND warehouse_id IS NULL)
    OR (
      stop_type = 'gasolinera'
      AND fuel_station_id IS NOT NULL
      AND delivery_point_id IS NULL
      AND warehouse_id IS NULL
    )
    OR (
      stop_type = 'almacen'
      AND warehouse_id IS NOT NULL
      AND delivery_point_id IS NULL
      AND fuel_station_id IS NULL
    )
    OR (
      stop_type = 'comida'
      AND delivery_point_id IS NULL
      AND fuel_station_id IS NULL
      AND warehouse_id IS NULL
    )
  )
);

CREATE INDEX trip_stops_trip_idx ON trip_stops (trip_id, sequence);

CREATE TABLE trip_stop_orders (
  trip_stop_id UUID NOT NULL REFERENCES trip_stops(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id),
  PRIMARY KEY (trip_stop_id, order_id)
);

CREATE INDEX trip_stop_orders_order_idx ON trip_stop_orders (order_id);

CREATE TABLE trip_planned_routes (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  is_current BOOLEAN NOT NULL DEFAULT true,
  order_mode TEXT NOT NULL CHECK (order_mode IN ('propuesto', 'manual')),
  osrm_service TEXT NOT NULL CHECK (osrm_service IN ('trip', 'route')),
  geometry JSONB NOT NULL,
  legs JSONB NOT NULL,
  total_duration_seconds INTEGER NOT NULL CHECK (total_duration_seconds >= 0),
  total_distance_meters INTEGER NOT NULL CHECK (total_distance_meters >= 0),
  service_seconds INTEGER NOT NULL CHECK (service_seconds >= 0),
  computed_by UUID REFERENCES users(id),
  computed_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT trip_planned_routes_trip_version_key UNIQUE (trip_id, version)
);

-- Exactamente una versión vigente y todo el historial conservado (AD-23).
CREATE UNIQUE INDEX trip_planned_routes_current_uidx
  ON trip_planned_routes (trip_id)
  WHERE is_current;

-- migrate:down
DROP TABLE IF EXISTS trip_planned_routes;
DROP TABLE IF EXISTS trip_stop_orders;
DROP TABLE IF EXISTS trip_stops;
DROP TABLE IF EXISTS trip_assistants;
DROP TABLE IF EXISTS trips;
