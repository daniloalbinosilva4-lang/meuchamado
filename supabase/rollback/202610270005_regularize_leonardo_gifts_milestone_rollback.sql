-- ==============================================================================
-- ROLLBACK: PACOTE 75.22 — REGULARIZAÇÃO TESTE DE DONS DE LEONARDO
-- Arquivo: supabase/rollback/202610270005_regularize_leonardo_gifts_milestone_rollback.sql
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_person_journey_id uuid := '8c84fa67-e56f-4e89-98de-aaeadc98dfcb';
  v_milestone_id uuid := 'deb9d116-4547-4588-bb14-7aff09589c66';

  v_total_milestones integer;
  v_completed_milestones integer;
  v_dynamic_progress numeric;
BEGIN
  -- 1. Restaura o marco Teste de Dons para completed (estado pós-homologação v8)
  UPDATE public.person_journey_milestones
  SET
    status = 'completed',
    completed_at = '2026-10-27T17:14:52.180064+00:00'::timestamptz,
    completion_source = 'manual',
    completed_by = 'a54b4c36-0a77-499b-9f95-a63805e59818'::uuid,
    notes = NULL,
    updated_at = timezone('utc'::text, now())
  WHERE person_journey_id = v_person_journey_id
    AND milestone_id = v_milestone_id;

  -- 2. Recalcula o progresso dinamicamente
  SELECT count(*)
  INTO v_total_milestones
  FROM public.journey_milestones jm
  JOIN public.person_journeys pj ON pj.journey_model_id = jm.journey_model_id
  WHERE pj.id = v_person_journey_id
    AND jm.is_active = true;

  IF v_total_milestones IS NULL OR v_total_milestones = 0 THEN
    v_total_milestones := 10;
  END IF;

  SELECT count(*)
  INTO v_completed_milestones
  FROM public.person_journey_milestones pjm
  WHERE pjm.person_journey_id = v_person_journey_id
    AND pjm.status = 'completed';

  v_dynamic_progress := round((v_completed_milestones::numeric / v_total_milestones::numeric) * 100, 2);

  UPDATE public.person_journeys
  SET
    progress_percent = v_dynamic_progress,
    updated_at = timezone('utc'::text, now())
  WHERE id = v_person_journey_id;

  -- 3. Remove o evento de regularização inserido pelo script
  DELETE FROM public.journey_events
  WHERE person_journey_id = v_person_journey_id
    AND metadata->>'action' = 'regularize_spiritual_gifts_milestone';
END $$;

COMMIT;
