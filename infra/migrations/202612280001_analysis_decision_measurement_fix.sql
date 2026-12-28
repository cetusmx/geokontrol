-- migrate:up
SET lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('analysis_manager_decisions') IS NOT NULL THEN
    ALTER TABLE analysis_manager_decisions
      DROP CONSTRAINT IF EXISTS analysis_manager_decisions_effect_check;
    ALTER TABLE analysis_manager_decisions
      ADD CONSTRAINT analysis_manager_decisions_effect_check CHECK (
        (status = 'borrador'
          AND effect_state = 'pendiente'
          AND after_state = 'pendiente_cierre'
          AND after_value IS NULL
          AND next_result = 'pendiente')
        OR (status = 'en_seguimiento'
          AND effect_state = 'pendiente'
          AND after_state = 'pendiente_cierre')
        OR (status = 'medido'
          AND effect_state = 'medido'
          AND after_state = 'comparable'
          AND effect_value IS NOT NULL
          AND after_value IS NOT NULL)
        OR (status = 'no_medible'
          AND effect_state = 'no_medible'
          AND effect_value IS NOT NULL
          AND after_value IS NOT NULL)
      );
    DROP TRIGGER IF EXISTS analysis_manager_decisions_no_truncate ON analysis_manager_decisions;
    CREATE TRIGGER analysis_manager_decisions_no_truncate
      BEFORE TRUNCATE ON analysis_manager_decisions
      FOR EACH STATEMENT EXECUTE FUNCTION analysis_immutable_reject_mutation();
  END IF;
END $$;

RESET lock_timeout;

-- migrate:down
SET lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('analysis_manager_decisions') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS analysis_manager_decisions_no_truncate ON analysis_manager_decisions;
    ALTER TABLE analysis_manager_decisions
      DROP CONSTRAINT IF EXISTS analysis_manager_decisions_effect_check;
    ALTER TABLE analysis_manager_decisions
      ADD CONSTRAINT analysis_manager_decisions_effect_check CHECK (
        (status = 'borrador'
          AND effect_state = 'pendiente'
          AND after_state = 'pendiente_cierre'
          AND after_value IS NULL
          AND next_result = 'pendiente')
        OR (status = 'en_seguimiento'
          AND effect_state = 'pendiente'
          AND after_state = 'pendiente_cierre')
        OR (status = 'medido'
          AND effect_state = 'medido'
          AND after_state = 'comparable'
          AND effect_value IS NOT NULL
          AND after_value IS NOT NULL)
        OR (status = 'no_medible'
          AND effect_state = 'no_medible'
          AND after_state = 'no_comparable'
          AND effect_value IS NOT NULL
          AND after_value IS NOT NULL)
      ) NOT VALID;
  END IF;
END $$;

RESET lock_timeout;
