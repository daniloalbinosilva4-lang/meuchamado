-- ==============================================================================
-- ROLLBACK: 202611090002_atomic_journey_position_management_rollback.sql
-- PACOTE 75.73.7 — CORREÇÃO DEFINITIVA DO ARQUIVAMENTO E INTEGRIDADE DAS POSIÇÕES DA JORNADA
-- ==============================================================================

BEGIN;

-- 1. Restaurar create_church_journey_milestone para o estado do Pacote 75.73.5
CREATE OR REPLACE FUNCTION public.create_church_journey_milestone(
  p_church_id UUID,
  p_display_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT TRUE,
  p_position INTEGER DEFAULT NULL,
  p_internal_key TEXT DEFAULT NULL,
  p_icon_name TEXT DEFAULT 'check-circle',
  p_color_hex TEXT DEFAULT '#0D9488',
  p_completion_type TEXT DEFAULT 'manual',
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
  v_clean_name TEXT;
  v_final_key TEXT;
  v_max_position INTEGER;
  v_final_position INTEGER;
  v_new_milestone_id UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para adicionar etapas nesta igreja.' USING ERRCODE = 'MC403';
  END IF;

  v_clean_name := trim(p_display_name);
  IF v_clean_name IS NULL OR length(v_clean_name) < 2 OR length(v_clean_name) > 100 THEN
    RAISE EXCEPTION 'O nome da etapa deve ter entre 2 e 100 caracteres.' USING ERRCODE = 'MC400';
  END IF;

  IF p_completion_type NOT IN ('manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance') THEN
    RAISE EXCEPTION 'Tipo de conclusão inválido: "%".', p_completion_type USING ERRCODE = 'MC400';
  END IF;

  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id AND status = 'active'
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_model_id IS NULL THEN
    RAISE EXCEPTION 'Nenhum modelo ativo encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  IF p_internal_key IS NOT NULL AND trim(p_internal_key) <> '' THEN
    v_final_key := lower(regexp_replace(trim(p_internal_key), '[^a-zA-Z0-9_]', '_', 'g'));
  ELSE
    v_final_key := lower(regexp_replace(v_clean_name, '[^a-zA-Z0-9_]', '_', 'g'));
    v_final_key := regexp_replace(v_final_key, '_+', '_', 'g');
    v_final_key := trim(BOTH '_' FROM v_final_key);
    IF length(v_final_key) < 2 THEN
      v_final_key := 'etapa_' || substr(gen_random_uuid()::text, 1, 8);
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND internal_key = v_final_key
      AND is_archived = false
  ) THEN
    IF p_internal_key IS NOT NULL AND trim(p_internal_key) <> '' THEN
      RAISE EXCEPTION 'Já existe uma etapa ativa com a chave identificadora "%".', v_final_key USING ERRCODE = 'MC409';
    ELSE
      v_final_key := v_final_key || '_' || substr(gen_random_uuid()::text, 1, 6);
    END IF;
  END IF;

  IF p_completion_type = 'spiritual_gifts_test' OR v_final_key IN ('spiritual_gifts_test', 'spiritual_gifts') THEN
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND (completion_type = 'spiritual_gifts_test' OR internal_key IN ('spiritual_gifts_test', 'spiritual_gifts'))
        AND is_archived = false
    ) THEN
      RAISE EXCEPTION 'A jornada já possui uma etapa ativa vinculada ao Teste de Dons.' USING ERRCODE = 'MC400';
    END IF;
  END IF;

  SELECT coalesce(max(position), 0) INTO v_max_position
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  IF p_position IS NULL OR p_position > (v_max_position + 1) THEN
    v_final_position := v_max_position + 1;
  ELSIF p_position < 1 THEN
    v_final_position := 1;
  ELSE
    v_final_position := p_position;
  END IF;

  IF v_final_position <= v_max_position THEN
    UPDATE public.journey_milestones
    SET position = position + 1,
        updated_at = now()
    WHERE journey_model_id = v_model_id
      AND is_archived = false
      AND position >= v_final_position;
  END IF;

  INSERT INTO public.journey_milestones (
    journey_model_id,
    internal_key,
    display_name,
    description,
    position,
    is_required,
    is_active,
    is_archived,
    is_custom,
    completion_type,
    estimated_days,
    icon_name,
    color_hex,
    created_at,
    updated_at
  ) VALUES (
    v_model_id,
    v_final_key,
    v_clean_name,
    trim(p_description),
    v_final_position,
    coalesce(p_is_required, true),
    true,
    false,
    true,
    coalesce(p_completion_type, 'manual'),
    p_estimated_days,
    coalesce(p_icon_name, 'check-circle'),
    coalesce(p_color_hex, '#0D9488'),
    now(),
    now()
  )
  RETURNING id INTO v_new_milestone_id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  IF coalesce(p_is_required, true) THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', v_new_milestone_id,
    'model_id', v_model_id,
    'internal_key', v_final_key,
    'position', v_final_position,
    'version', v_model_version + 1
  );
END;
$$;

-- 2. Restaurar archive_church_journey_milestone para o estado do Pacote 75.73.5
CREATE OR REPLACE FUNCTION public.archive_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_milestone RECORD;
  v_active_count INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para arquivar etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = false
  FOR UPDATE OF jm;

  IF v_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa não encontrada ou já arquivada.' USING ERRCODE = 'MC404';
  END IF;

  SELECT count(*) INTO v_active_count
  FROM public.journey_milestones
  WHERE journey_model_id = v_milestone.journey_model_id
    AND is_archived = false;

  IF v_active_count <= 1 THEN
    RAISE EXCEPTION 'Não é permitido arquivar a única etapa ativa da jornada da igreja.' USING ERRCODE = 'MC400';
  END IF;

  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE id = p_milestone_id;

  WITH ordered AS (
    SELECT id, row_number() OVER (ORDER BY position ASC) AS new_pos
    FROM public.journey_milestones
    WHERE journey_model_id = v_milestone.journey_model_id
      AND is_archived = false
  )
  UPDATE public.journey_milestones jm
  SET position = o.new_pos,
      updated_at = now()
  FROM ordered o
  WHERE jm.id = o.id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_milestone.journey_model_id;

  PERFORM public.recalculate_church_journeys_progress(p_church_id, v_milestone.journey_model_id);

  RETURN jsonb_build_object(
    'success', true,
    'archived_milestone_id', p_milestone_id,
    'model_id', v_milestone.journey_model_id
  );
END;
$$;

-- 3. Restaurar restore_church_journey_milestone para o estado do Pacote 75.73.5
CREATE OR REPLACE FUNCTION public.restore_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_milestone RECORD;
  v_max_pos INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para restaurar etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = true
  FOR UPDATE OF jm;

  IF v_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa arquivada não encontrada.' USING ERRCODE = 'MC404';
  END IF;

  SELECT coalesce(max(position), 0) + 1 INTO v_max_pos
  FROM public.journey_milestones
  WHERE journey_model_id = v_milestone.journey_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET is_archived = false,
      is_active = true,
      archived_at = NULL,
      position = v_max_pos,
      updated_at = now()
  WHERE id = p_milestone_id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_milestone.journey_model_id;

  PERFORM public.recalculate_church_journeys_progress(p_church_id, v_milestone.journey_model_id);

  RETURN jsonb_build_object(
    'success', true,
    'restored_milestone_id', p_milestone_id,
    'model_id', v_milestone.journey_model_id,
    'new_position', v_max_pos
  );
END;
$$;

-- 4. Restaurar reorder_church_journey_milestones para o estado do Pacote 75.73.6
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

  SELECT count(*) INTO v_expected_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  v_given_count := coalesce(array_length(p_milestone_ids, 1), 0);

  IF v_expected_count <> v_given_count THEN
    RAISE EXCEPTION 'A lista fornecida (%) não corresponde ao total de etapas ativas da jornada (%).', 
      v_given_count, v_expected_count USING ERRCODE = 'MC400';
  END IF;

  IF v_expected_count <= 1 THEN
    RETURN jsonb_build_object(
      'success', true,
      'reordered_count', v_expected_count
    );
  END IF;

  SELECT count(DISTINCT m_id) INTO v_unique_count
  FROM unnest(p_milestone_ids) AS m_id;

  IF v_unique_count <> v_expected_count THEN
    RAISE EXCEPTION 'A lista de reordenação contém identificadores duplicados.' USING ERRCODE = 'MC400';
  END IF;

  SELECT count(*) INTO v_matched_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false
    AND id = ANY(p_milestone_ids);

  IF v_matched_count <> v_expected_count THEN
    RAISE EXCEPTION 'Um ou mais identificadores fornecidos não pertencem às etapas ativas deste modelo.' USING ERRCODE = 'MC400';
  END IF;

  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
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

-- 5. Remover helper de recompactação
DROP FUNCTION IF EXISTS public.recompact_church_journey_milestones_positions(UUID);

COMMIT;
