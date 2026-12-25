-- migrate:up
-- E03 (costura aditiva con E02): el historial de correcciones de tripulación
-- vive en dispatch_events como `crew_corrected`. Se blinda la bitácora del
-- despacho como append-only para que las correcciones anteriores no se puedan
-- editar ni borrar (E03-REQ-102, INV-19). No cambia el esquema de despacho.
SET lock_timeout = '5s';

CREATE FUNCTION dispatch_events_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bitácora append-only: % no está permitido (E03-REQ-102).', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER dispatch_events_immutable
  BEFORE UPDATE OR DELETE ON dispatch_events
  FOR EACH ROW EXECUTE FUNCTION dispatch_events_reject_mutation();
CREATE TRIGGER dispatch_events_no_truncate
  BEFORE TRUNCATE ON dispatch_events
  FOR EACH STATEMENT EXECUTE FUNCTION dispatch_events_reject_mutation();

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DROP TRIGGER IF EXISTS dispatch_events_no_truncate ON dispatch_events;
DROP TRIGGER IF EXISTS dispatch_events_immutable ON dispatch_events;
DROP FUNCTION IF EXISTS dispatch_events_reject_mutation() CASCADE;

RESET lock_timeout;
