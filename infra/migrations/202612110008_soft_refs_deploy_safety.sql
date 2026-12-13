-- migrate:up
-- Endurece el despliegue de las llaves blandas de `007`, que ya existen en los
-- entornos que la aplicaron: el nombre de la llave se resuelve por catálogo
-- —pudo autogenerarlo otra migración—, el `lock_timeout` corta la espera en vez
-- de bloquear la ingesta de puntos, y `NOT VALID` + `VALIDATE` separa la toma
-- del candado breve del recorrido de la tabla, que no bloquea escrituras
-- (`E05-REQ-30`, `INV-4`). Las llaves siguen siendo `ON DELETE SET NULL`: una
-- parada borrada por E02 no puede romper la proyección ni la alerta.

SET lock_timeout = '5s';

DO $$
DECLARE
  v_table regclass := 'trip_live'::regclass;
  v_name text;
BEGIN
  FOR v_name IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.contype = 'f'
       AND c.conrelid = v_table
       AND c.conkey = ARRAY[
             (SELECT a.attnum
                FROM pg_attribute a
               WHERE a.attrelid = v_table
                 AND a.attname = 'next_stop_id')
           ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE trip_live DROP CONSTRAINT %I', v_name);
  END LOOP;
END $$;

ALTER TABLE trip_live
  ADD CONSTRAINT trip_live_next_stop_id_fkey
  FOREIGN KEY (next_stop_id) REFERENCES trip_stops (id) ON DELETE SET NULL NOT VALID;

ALTER TABLE trip_live VALIDATE CONSTRAINT trip_live_next_stop_id_fkey;

DO $$
DECLARE
  v_table regclass := 'alerts'::regclass;
  v_name text;
BEGIN
  FOR v_name IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.contype = 'f'
       AND c.conrelid = v_table
       AND c.conkey = ARRAY[
             (SELECT a.attnum
                FROM pg_attribute a
               WHERE a.attrelid = v_table
                 AND a.attname = 'trip_stop_id')
           ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE alerts DROP CONSTRAINT %I', v_name);
  END LOOP;
END $$;

ALTER TABLE alerts
  ADD CONSTRAINT alerts_trip_stop_id_fkey
  FOREIGN KEY (trip_stop_id) REFERENCES trip_stops (id) ON DELETE SET NULL NOT VALID;

ALTER TABLE alerts VALIDATE CONSTRAINT alerts_trip_stop_id_fkey;

RESET lock_timeout;

-- migrate:down
-- El `down` vuelve a la forma simple de `007` —misma semántica de borrado— y
-- corre también sobre una base recién creada donde la tabla todavía no existe:
-- los nombres se resuelven por catálogo y una tabla ausente no es un error.
SET lock_timeout = '5s';

DO $$
DECLARE
  v_table regclass := to_regclass('trip_live');
  v_name text;
BEGIN
  IF v_table IS NULL THEN
    RETURN;
  END IF;
  FOR v_name IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.contype = 'f'
       AND c.conrelid = v_table
       AND c.conkey = ARRAY[
             (SELECT a.attnum
                FROM pg_attribute a
               WHERE a.attrelid = v_table
                 AND a.attname = 'next_stop_id')
           ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE trip_live DROP CONSTRAINT %I', v_name);
  END LOOP;
  ALTER TABLE trip_live
    ADD CONSTRAINT trip_live_next_stop_id_fkey
    FOREIGN KEY (next_stop_id) REFERENCES trip_stops (id) ON DELETE SET NULL NOT VALID;
  ALTER TABLE trip_live VALIDATE CONSTRAINT trip_live_next_stop_id_fkey;
END $$;

DO $$
DECLARE
  v_table regclass := to_regclass('alerts');
  v_name text;
BEGIN
  IF v_table IS NULL THEN
    RETURN;
  END IF;
  FOR v_name IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.contype = 'f'
       AND c.conrelid = v_table
       AND c.conkey = ARRAY[
             (SELECT a.attnum
                FROM pg_attribute a
               WHERE a.attrelid = v_table
                 AND a.attname = 'trip_stop_id')
           ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE alerts DROP CONSTRAINT %I', v_name);
  END LOOP;
  ALTER TABLE alerts
    ADD CONSTRAINT alerts_trip_stop_id_fkey
    FOREIGN KEY (trip_stop_id) REFERENCES trip_stops (id) ON DELETE SET NULL NOT VALID;
  ALTER TABLE alerts VALIDATE CONSTRAINT alerts_trip_stop_id_fkey;
END $$;

RESET lock_timeout;
