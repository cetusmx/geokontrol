-- migrate:up
-- Un solo corralón activo por instalación (AD-35, E05-REQ-39). Vive en su
-- propia migración porque `202612110004` ya se aplicó: cambiarla no llegaría a
-- las instalaciones existentes.
--
-- El radio del corralón es el único radio del sistema, así que dos filas
-- activas serían dos verdades para el mismo patio. Un corralón dado de baja no
-- compite con el activo.
CREATE UNIQUE INDEX geofences_active_corralon_uidx
  ON geofences (kind)
  WHERE kind = 'corralon' AND is_active;

-- migrate:down
DROP INDEX IF EXISTS geofences_active_corralon_uidx;
