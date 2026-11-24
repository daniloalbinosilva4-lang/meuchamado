-- ==============================================================================
-- PACOTE 75.22 — REGULARIZAÇÃO SUPERVISIONADA: TESTE DE DONS DE LEONARDO
-- Arquivo: supabase/proposed_rpc/202610270005_regularize_leonardo_gifts_milestone.sql
-- NOTA: ESTE SCRIPT NÃO FOI EXECUTADO REMOTAMENTE. AGUARDA APROVAÇÃO DO DBA.
-- Objetivo: Retornar o marco spiritual_gifts_test de Leonardo Casagrande ao status
--           pendente (Regra Crítica P0: ausência de teste psicométrico real persistido),
--           recalculando DINAMICAMENTE o progresso a partir das conclusões persistidas,
--           sem presumir percentuais fixos e registrando auditoria imutável.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_person_journey_id uuid := '8c84fa67-e56f-4e89-98de-aaeadc98dfcb';
  v_person_id uuid := '9c9aa311-4612-4186-899b-8321857f0f05';
  v_church_id uuid := '91b66075-0300-461f-a731-4f2f337f8332';
  v_milestone_id uuid := 'deb9d116-4547-4588-bb14-7aff09589c66';

  v_total_milestones integer;
  v_completed_milestones integer;
  v_dynamic_progress numeric;
  v_event_type_id uuid;
BEGIN
  -- 1. Reverter marco Teste de Dons para pending
  UPDATE public.person_journey_milestones
  SET
    status = 'pending',
    completed_at = NULL,
    completion_source = NULL,
    completed_by = NULL,
    notes = 'Regularização Pacote 75.22 (Regra P0): marco retornado a pendente devido à ausência de teste psicométrico realizado.',
    updated_at = timezone('utc'::text, now())
  WHERE person_journey_id = v_person_journey_id
    AND milestone_id = v_milestone_id;

  -- 2. Calcular dinamicamente o total de etapas ativas do modelo
  SELECT count(*)
  INTO v_total_milestones
  FROM public.journey_milestones jm
  JOIN public.person_journeys pj ON pj.journey_model_id = jm.journey_model_id
  WHERE pj.id = v_person_journey_id
    AND jm.is_active = true;

  IF v_total_milestones IS NULL OR v_total_milestones = 0 THEN
    v_total_milestones := 10;
  END IF;

  -- 3. Calcular dinamicamente as conclusões efetivamente persistidas na jornada
  SELECT count(*)
  INTO v_completed_milestones
  FROM public.person_journey_milestones pjm
  WHERE pjm.person_journey_id = v_person_journey_id
    AND pjm.status = 'completed';

  v_dynamic_progress := round((v_completed_milestones::numeric / v_total_milestones::numeric) * 100, 2);

  -- 4. Atualizar person_journeys com o percentual estritamente calculado
  UPDATE public.person_journeys
  SET
    progress_percent = v_dynamic_progress,
    updated_at = timezone('utc'::text, now())
  WHERE id = v_person_journey_id;

  -- 5. Localizar event_type_id para satisfazer a foreign key de journey_events
  SELECT jet.id
  INTO v_event_type_id
  FROM public.journey_event_types jet
  WHERE jet.internal_key = 'journey_milestone_completed'
    AND (jet.church_id IS NULL OR jet.church_id = v_church_id)
  ORDER BY CASE WHEN jet.church_id = v_church_id THEN 0 ELSE 1 END, jet.created_at
  LIMIT 1;

  IF v_event_type_id IS NULL THEN
    SELECT jet.id INTO v_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.is_active = true
    LIMIT 1;
  END IF;

  -- 6. Registrar evento de auditoria imutável na timeline
  IF v_event_type_id IS NOT NULL THEN
    INSERT INTO public.journey_events (
      church_id,
      person_id,
      person_journey_id,
      event_type_id,
      title,
      description,
      metadata,
      occurred_at,
      status
    )
    VALUES (
      v_church_id,
      v_person_id,
      v_person_journey_id,
      v_event_type_id,
      'Regularização de Marco: Teste de Dons',
      'Marco retornado ao status pendente para refletir a ausência de resultado real respondido no sistema (Regra Crítica P0). Progresso recalculado dinamicamente.',
      jsonb_build_object(
        'action', 'regularize_spiritual_gifts_milestone',
        'milestone_id', v_milestone_id,
        'previous_status', 'completed',
        'new_status', 'pending',
        'completed_milestones_count', v_completed_milestones,
        'total_milestones_count', v_total_milestones,
        'recalculated_progress', v_dynamic_progress,
        'reason', 'Ausência de registro psicométrico em public.results'
      ),
      timezone('utc'::text, now()),
      'valid'
    );
  END IF;
END $$;

COMMIT;