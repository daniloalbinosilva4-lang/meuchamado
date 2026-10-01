-- Nova operaÃ§Ã£o transacional para concluir PrÃ³xima AÃ§Ã£o e, opcionalmente, avanÃ§ar a Jornada
-- Combina logicamente as validaÃ§Ãµes de ambas as operaÃ§Ãµes numa Ãºnica transaÃ§Ã£o atÃ´mica.

CREATE OR REPLACE FUNCTION public.complete_next_step_with_optional_milestone(
  target_next_step_id uuid,
  target_person_journey_id uuid DEFAULT NULL,
  target_milestone_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_ns_result record;
  v_mj_result record;
  v_final_result jsonb;
  v_next_step record;
  v_person_journey record;
  v_milestone_state record;
BEGIN
  -- 1. ValidaÃ§Ã£o de parÃ¢metros opcionais
  IF (target_person_journey_id IS NOT NULL AND target_milestone_id IS NULL) OR
     (target_person_journey_id IS NULL AND target_milestone_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ParÃ¢metros de jornada incompletos. ForneÃ§a ambos person_journey_id e milestone_id, ou nenhum deles.';
  END IF;

  -- 2. ValidaÃ§Ãµes relacionais rigorosas caso haja avanÃ§o de jornada
  IF target_person_journey_id IS NOT NULL AND target_milestone_id IS NOT NULL THEN
    -- Obter o prÃ³ximo passo (jÃ¡ com RLS aplicado pelo Security Invoker)
    SELECT * INTO v_next_step FROM public.next_steps WHERE id = target_next_step_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PrÃ³ximo passo nÃ£o encontrado ou acesso negado.';
    END IF;

    -- Impedir cruzamento de vÃ­nculos de jornada e etapa da aÃ§Ã£o, se estiverem persistidos
    IF v_next_step.person_journey_id IS NOT NULL AND v_next_step.person_journey_id <> target_person_journey_id THEN
      RAISE EXCEPTION 'PrÃ³ximo passo vinculado a outra jornada.';
    END IF;

    IF v_next_step.milestone_id IS NOT NULL AND v_next_step.milestone_id <> target_milestone_id THEN
      RAISE EXCEPTION 'PrÃ³ximo passo vinculado a outra etapa.';
    END IF;

    -- Obter a jornada (jÃ¡ com RLS aplicado)
    SELECT * INTO v_person_journey FROM public.person_journeys WHERE id = target_person_journey_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Jornada nÃ£o encontrada ou acesso negado.';
    END IF;

    -- Impedir cruzamento de pessoa/igreja (mesmo que o usuÃ¡rio seja admin em vÃ¡rias)
    IF v_next_step.person_id <> v_person_journey.person_id THEN
      RAISE EXCEPTION 'O prÃ³ximo passo pertence a uma pessoa diferente da jornada.';
    END IF;

    IF v_next_step.church_id <> v_person_journey.church_id THEN
      RAISE EXCEPTION 'O prÃ³ximo passo pertence a uma igreja diferente da jornada.';
    END IF;

    -- Validar se o target_milestone Ã© o current_milestone atual
    IF v_person_journey.current_milestone_id <> target_milestone_id THEN
      RAISE EXCEPTION 'A etapa informada nÃ£o Ã© a etapa atual da jornada desta pessoa.';
    END IF;

    -- Validar o estado da milestone (deve existir e estar in_progress)
    SELECT * INTO v_milestone_state 
    FROM public.person_journey_milestones 
    WHERE person_journey_id = target_person_journey_id AND milestone_id = target_milestone_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Estado da etapa nÃ£o encontrado para esta jornada.';
    END IF;

    IF v_milestone_state.status <> 'in_progress' THEN
      RAISE EXCEPTION 'A etapa precisa estar em progresso (in_progress) para ser concluÃ­da simultaneamente com a aÃ§Ã£o.';
    END IF;
  END IF;

  -- 3. Completar o prÃ³ximo passo
  SELECT * INTO v_ns_result 
  FROM public.change_next_step_status(
    target_next_step_id, 
    'completed', 
    NULL
  );

  v_final_result := pg_catalog.jsonb_build_object(
    'next_step_id', v_ns_result.next_step_id,
    'person_id', v_ns_result.person_id,
    'previous_status', v_ns_result.previous_status,
    'new_status', v_ns_result.new_status
  );

  -- 4. Completar a milestone da Jornada (opcional)
  IF target_person_journey_id IS NOT NULL AND target_milestone_id IS NOT NULL THEN
    SELECT * INTO v_mj_result 
    FROM public.complete_journey_milestone(
      target_person_journey_id, 
      target_milestone_id
    );
    
    v_final_result := v_final_result || pg_catalog.jsonb_build_object(
      'person_journey_id', v_mj_result.person_journey_id,
      'completed_milestone_id', v_mj_result.completed_milestone_id,
      'completed_milestone_name', v_mj_result.completed_milestone_name,
      'next_milestone_id', v_mj_result.next_milestone_id,
      'next_milestone_name', v_mj_result.next_milestone_name,
      'progress_percent', v_mj_result.progress_percent,
      'journey_completed', v_mj_result.journey_completed
    );
  END IF;

  RETURN v_final_result;
END;
$$;

-- SeguranÃ§a
REVOKE ALL ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) TO authenticated;
