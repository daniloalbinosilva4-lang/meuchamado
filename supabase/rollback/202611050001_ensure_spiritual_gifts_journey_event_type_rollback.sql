-- ==============================================================================
-- Rollback: 202611050001_ensure_spiritual_gifts_journey_event_type_rollback.sql
-- Módulo: Teste de Dons Espirituais / Jornada Ministerial
-- Finalidade: Reverter o registro de sistema 'spiritual_gifts_test_completed'
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_type_id uuid;
  v_count integer;
BEGIN
  SELECT id INTO v_type_id
  FROM public.journey_event_types
  WHERE church_id IS NULL
    AND internal_key = 'spiritual_gifts_test_completed';

  IF v_type_id IS NOT NULL THEN
    SELECT count(*) INTO v_count
    FROM public.journey_events
    WHERE event_type_id = v_type_id;

    IF v_count = 0 THEN
      DELETE FROM public.journey_event_types WHERE id = v_type_id;
    ELSE
      UPDATE public.journey_event_types
      SET is_active = false, updated_at = now()
      WHERE id = v_type_id;
    END IF;
  END IF;
END $$;

COMMIT;
