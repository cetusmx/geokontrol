-- migrate:up
-- Las proyecciones y las alertas referencian paradas de E02 con llaves blandas:
-- la cancelación de un viaje `en_curso` y la conclusión de una cancelación
-- borran la parada, y ninguna de esas transiciones puede fallar por una llave
-- foránea (`E05-REQ-30`, `INV-4`). `ON DELETE SET NULL` conserva la fila —la
-- proyección sin siguiente parada, la alerta sin parada— y deja intacta la
-- transición de E02.
ALTER TABLE trip_live DROP CONSTRAINT IF EXISTS trip_live_next_stop_id_fkey;

ALTER TABLE trip_live
  ADD CONSTRAINT trip_live_next_stop_id_fkey
  FOREIGN KEY (next_stop_id) REFERENCES trip_stops (id) ON DELETE SET NULL;

-- Una `demora` guarda su parada; si esa parada se retira, la alerta sigue
-- siendo la decisión que el supervisor tomó y solo pierde la referencia.
ALTER TABLE alerts DROP CONSTRAINT IF EXISTS alerts_trip_stop_id_fkey;

ALTER TABLE alerts
  ADD CONSTRAINT alerts_trip_stop_id_fkey
  FOREIGN KEY (trip_stop_id) REFERENCES trip_stops (id) ON DELETE SET NULL;

-- migrate:down
-- Un `down` corre en orden inverso, también sobre una base recién creada donde
-- la tabla todavía no existe: por eso el `ALTER TABLE IF EXISTS`.
ALTER TABLE IF EXISTS alerts DROP CONSTRAINT IF EXISTS alerts_trip_stop_id_fkey;

ALTER TABLE IF EXISTS alerts
  ADD CONSTRAINT alerts_trip_stop_id_fkey
  FOREIGN KEY (trip_stop_id) REFERENCES trip_stops (id);

ALTER TABLE IF EXISTS trip_live DROP CONSTRAINT IF EXISTS trip_live_next_stop_id_fkey;

ALTER TABLE IF EXISTS trip_live
  ADD CONSTRAINT trip_live_next_stop_id_fkey
  FOREIGN KEY (next_stop_id) REFERENCES trip_stops (id);
