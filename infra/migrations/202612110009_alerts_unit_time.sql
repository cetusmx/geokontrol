-- migrate:up
-- La jornada lee las alertas por unidad y hora de origen (`E05-REQ-41`). Los
-- índices de la 5.2 cubren el tablero (`status, opened_at`), el viaje y el
-- cursor del flujo, pero no esa ventana: sin este índice la jornada recorre las
-- alertas de todas las unidades del día. Compone con el de `telemetry_points`
-- `(unit_id, origin_time DESC)`, que sirve el mismo patrón de consulta.
--
-- `CREATE INDEX` sin `CONCURRENTLY` bloquea las escrituras de `alerts` mientras
-- corre: con `lock_timeout` corto la migración falla y se reintenta en vez de
-- dejar la ingesta esperando sin límite.
SET LOCAL lock_timeout = '5s';

CREATE INDEX alerts_unit_time_idx ON alerts (unit_id, origin_time DESC);

-- migrate:down
DROP INDEX IF EXISTS alerts_unit_time_idx;
