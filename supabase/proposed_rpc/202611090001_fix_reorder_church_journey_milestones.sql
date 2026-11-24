-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611090001_fix_reorder_church_journey_milestones.sql
-- PACOTE 75.73.6 — CORREÇÕES DE ESTABILIDADE E UX DA JORNADA PERSONALIZÁVEL
-- Objetivo:
--   1. Corrigir a procedure public.reorder_church_journey_milestones para eliminar
--      a violação da constraint journey_milestones_position_check.
--   2. Em vez de deslocar posições para números negativos (o que viola position > 0),
--      deslocar para uma faixa estritamente positiva (position + offset positivo),
--      onde offset = max(position) + 10000.
--   3. Validar duplicidade de IDs, integridade dos IDs pertencentes ao modelo e contagem.
--   4. Reatribuir posições sequenciais contíguas 1..N de forma atômica e segura.
--   5. Incrementar a versão do modelo (journey_models.version).
--   6. Preservar estritamente SECURITY DEFINER, search_path = public, pg_temp,
--      e privilégios mínimos (sem acesso anon ou PUBLIC).
-- ==============================================================================

BEGIN;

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
  v_unique_count INTEGER;
  v_matched_count INTEGER;
  v_offset INTEGER;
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

  -- Contagem de etapas ativas reais no modelo
  SELECT count(*) INTO v_expected_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  v_given_count := coalesce(array_length(p_milestone_ids, 1), 0);

  IF v_expected_count <> v_given_count THEN
    RAISE EXCEPTION 'A lista fornecida (%) não corresponde ao total de etapas ativas da jornada (%).', 
      v_given_count, v_expected_count USING ERRCODE = 'MC400';
  END IF;

  -- Se houver 0 ou 1 etapa ativa, a reordenação é trivial e já está concluída
  IF v_expected_count <= 1 THEN
    RETURN jsonb_build_object(
      'success', true,
      'reordered_count', v_expected_count
    );
  END IF;

  -- Validar se não há IDs duplicados na lista fornecida
  SELECT count(DISTINCT m_id) INTO v_unique_count
  FROM unnest(p_milestone_ids) AS m_id;

  IF v_unique_count <> v_expected_count THEN
    RAISE EXCEPTION 'A lista de reordenação contém identificadores duplicados.' USING ERRCODE = 'MC400';
  END IF;

  -- Validar se todos os IDs pertencem a etapas ativas deste modelo
  SELECT count(*) INTO v_matched_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false
    AND id = ANY(p_milestone_ids);

  IF v_matched_count <> v_expected_count THEN
    RAISE EXCEPTION 'Um ou mais identificadores fornecidos não pertencem às etapas ativas deste modelo.' USING ERRCODE = 'MC400';
  END IF;

  -- Calcular deslocamento estritamente positivo para não violar journey_milestones_position_check (> 0)
  -- e não colidir com uq_journey_milestones_active_position
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Atribuir posições sequenciais ordinais 1..N na ordem de p_milestone_ids
  v_idx := 1;
  FOREACH v_mid IN ARRAY p_milestone_ids
  LOOP
    UPDATE public.journey_milestones
    SET position = v_idx,
        updated_at = now()
    WHERE id = v_mid
      AND journey_model_id = p_model_id
      AND is_archived = false;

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
