-- ==============================================================================
-- ROLLBACK: 202611090001_fix_reorder_church_journey_milestones_rollback.sql
-- PACOTE 75.73.6 — CORREÇÕES DE ESTABILIDADE E UX DA JORNADA PERSONALIZÁVEL
-- ==============================================================================

BEGIN;

-- Em caso de rollback, restaura a versão anterior da procedure
CREATE OR REPLACE FUNCTION public.reorder_church_journey_milestones(
  p_church_id UUID,
  p_model_id UUID,
  p_milestone_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_expected_count INTEGER;
  v_given_count INTEGER;
  v_idx INTEGER;
  v_mid UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para reordenar as etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  PERFORM 1 FROM public.journey_models 
  WHERE id = p_model_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo de jornada não encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  SELECT count(*) INTO v_expected_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  v_given_count := coalesce(array_length(p_milestone_ids, 1), 0);

  IF v_expected_count <> v_given_count THEN
    RAISE EXCEPTION 'A lista fornecida (%) não corresponde ao total de etapas ativas da jornada (%).', 
      v_given_count, v_expected_count USING ERRCODE = 'MC400';
  END IF;

  UPDATE public.journey_milestones
  SET position = -1 * (position + 1000)
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  v_idx := 1;
  FOREACH v_mid IN ARRAY p_milestone_ids
  LOOP
    UPDATE public.journey_milestones
    SET position = v_idx,
        updated_at = now()
    WHERE id = v_mid
      AND journey_model_id = p_model_id
      AND is_archived = false;
    
    IF NOT FOUND THEN
      RAISE EXCEPTION 'O identificador "%" não pertence às etapas ativas deste modelo.', v_mid USING ERRCODE = 'MC400';
    END IF;

    v_idx := v_idx + 1;
  END LOOP;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = p_model_id;

  RETURN jsonb_build_object(
    'success', true,
    'reordered_count', v_given_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) TO authenticated, service_role;

COMMIT;
