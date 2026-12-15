-- migrate:up
SET lock_timeout = '5s';

ALTER TABLE units
  ADD COLUMN fuel_reference_l100km NUMERIC(5, 2)
    CHECK (fuel_reference_l100km IS NULL
      OR (fuel_reference_l100km >= 0.01 AND fuel_reference_l100km <= 100.00)),
  ADD COLUMN fuel_reference_updated_by UUID REFERENCES users(id),
  ADD COLUMN fuel_reference_updated_at TIMESTAMPTZ,
  ADD CONSTRAINT units_fuel_reference_audit_coherent CHECK (
    (fuel_reference_updated_by IS NULL) = (fuel_reference_updated_at IS NULL)
    AND (fuel_reference_l100km IS NULL OR fuel_reference_updated_at IS NOT NULL)
  );

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

ALTER TABLE IF EXISTS units
  DROP CONSTRAINT IF EXISTS units_fuel_reference_audit_coherent;

ALTER TABLE IF EXISTS units
  DROP COLUMN IF EXISTS fuel_reference_updated_at,
  DROP COLUMN IF EXISTS fuel_reference_updated_by,
  DROP COLUMN IF EXISTS fuel_reference_l100km;

RESET lock_timeout;
