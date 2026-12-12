-- migrate:up
-- Equipos de localización: la resolución IMEI -> unidad. El esquema lo fija
-- E05 y lo administra E07 sin renombrar ni cambiar la nulabilidad de
-- `imei`, `unit_id`, `is_active`, `last_seen_at` ni `last_point_at` (AD-41).
CREATE TABLE devices (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  imei TEXT NOT NULL,
  -- Nulo a propósito: un equipo puede darse de alta antes de tener unidad y
  -- mientras siga nulo el normalizador lo manda a cuarentena.
  unit_id UUID REFERENCES units(id),
  is_active BOOLEAN NOT NULL DEFAULT true,
  -- Última posición aceptada, con o sin fix: salud del equipo para E07.
  last_seen_at TIMESTAMPTZ,
  -- Última posición con fix válido.
  last_point_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Una identidad por equipo: el IMEI no se repite.
CREATE UNIQUE INDEX devices_imei_uidx ON devices (imei);

-- Varios equipos pueden apuntar a la misma unidad (el repuesto); cambiar de
-- equipo no crea ni divide la historia de la unidad (AD-2).
CREATE INDEX devices_unit_idx ON devices (unit_id) WHERE is_active;

-- migrate:down
DROP TABLE IF EXISTS devices;
