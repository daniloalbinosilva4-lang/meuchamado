-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611090002_atomic_journey_position_management.sql
-- PACOTE 75.73.7 — CORREÇÃO DEFINITIVA DO ARQUIVAMENTO E INTEGRIDADE DAS POSIÇÕES DA JORNADA
-- Objetivo:
--   1. Eliminar definitivamente qualquer colisão no índice único parcial
--      uq_journey_milestones_active_position (journey_model_id, position) WHERE (is_archived = false).
--   2. Criar a procedure canônica de recompactação atômica e segura:
--      recompact_church_journey_milestones_positions(p_model_id UUID).
--   3. Corrigir archive_church_journey_milestone para utilizar a recompactação atômica.
--   4. Corrigir restore_church_journey_milestone com desambiguação de chaves e recompactação.
--   5. Corrigir create_church_journey_milestone para inserção intermediária sem colisão.
--   6. Recompactar e padronizar reorder_church_journey_milestones.
--   7. Preservar estritamente SECURITY DEFINER, search_path = public, pg_temp,
--      isolamento multi-tenant, bloqueios FOR UPDATE e privilégios mínimos (sem acesso anon).
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. PROCEDURE CANÔNICA DE RECOMPACTAÇÃO ATÔMICA DE POSIÇÕES ATIVAS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recompact_church_journey_milestones_positions(p_model_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_offset INTEGER;
  v_count INTEGER;
BEGIN
  -- Contagem de etapas ativas reais no modelo
  SELECT count(*) INTO v_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  IF v_count <= 0 THEN
    RETURN 0;
  END IF;

  -- Passo 1: Deslocar todas as etapas ativas deste modelo para uma faixa estritamente positiva (> 10000)
  -- Isso garante que nenhuma etapa ocupe a faixa 1..N durante a atualização e satisfaz CHECK (position > 0)
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Passo 2: Reatribuir posições sequenciais contíguas 1..N respeitando a ordenação prévia
  WITH ordered AS (
    SELECT id, row_number() OVER (ORDER BY position ASC, created_at ASC) AS new_pos
    FROM public.journey_milestones
    WHERE journey_model_id = p_model_id
      AND is_archived = false
  )
  UPDATE public.journey_milestones jm
  SET position = o.new_pos,
      updated_at = now()
  FROM ordered o
  WHERE jm.id = o.id;

  RETURN v_count;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. PROCEDURE ATÔMICA: archive_church_journey_milestone (Soft Archive Blindado)
-- -----------------------------------------------------------------------------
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
  v_model_id UUID;
  v_recompacted_count INTEGER;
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

  v_model_id := v_milestone.journey_model_id;

  -- Bloquear o modelo concorrente
  PERFORM 1 FROM public.journey_models
  WHERE id = v_model_id
  FOR UPDATE;

  -- REGRA CRÍTICA P0: Bloquear arquivamento da etapa vinculada ao Teste de Dons
  IF v_milestone.completion_type = 'spiritual_gifts_test' OR v_milestone.internal_key IN ('spiritual_gifts_test', 'spiritual_gifts') THEN
    RAISE EXCEPTION 'A etapa vinculada ao Teste de Dons é canônica e não pode ser arquivada.' USING ERRCODE = 'MC400';
  END IF;

  -- Garantir que a igreja não fique sem nenhuma etapa ativa
  SELECT count(*) INTO v_active_count
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  IF v_active_count <= 1 THEN
    RAISE EXCEPTION 'Não é permitido arquivar a única etapa ativa da jornada da igreja.' USING ERRCODE = 'MC400';
  END IF;

  -- 1. Arquivamento lógico (soft archive): position = 0 e is_archived = true
  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE id = p_milestone_id;

  -- 2. Recompactar de forma atômica e segura as posições das etapas ativas restantes (1..N)
  v_recompacted_count := public.recompact_church_journey_milestones_positions(v_model_id);

  -- 3. Incrementar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  -- 4. Recalcular o progresso das pessoas vinculado ao modelo ativo se a etapa for obrigatória
  IF v_milestone.is_required THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'archived_milestone_id', p_milestone_id,
    'model_id', v_model_id,
    'remaining_active_count', v_recompacted_count
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. PROCEDURE ATÔMICA: restore_church_journey_milestone (Restauração Blindada)
-- -----------------------------------------------------------------------------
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
  v_model_id UUID;
  v_max_pos INTEGER;
  v_recompacted_count INTEGER;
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

  v_model_id := v_milestone.journey_model_id;

  -- Bloquear o modelo concorrente
  PERFORM 1 FROM public.journey_models
  WHERE id = v_model_id
  FOR UPDATE;

  -- Verificar se já existe etapa ativa com a mesma chave identificadora
  IF EXISTS (
    SELECT 1 FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND internal_key = v_milestone.internal_key
      AND is_archived = false
      AND id <> p_milestone_id
  ) THEN
    -- Desambiguar chave com timestamp para permitir restauração segura sem violar uq_journey_milestones_active_key
    UPDATE public.journey_milestones
    SET internal_key = internal_key || '_restored_' || to_char(now(), 'YYYYMMDDHH24MISS')
    WHERE id = p_milestone_id;
  END IF;

  -- Calcular próxima posição ordinal
  SELECT coalesce(max(position), 0) + 1 INTO v_max_pos
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  -- Restaurar etapa para a trilha ativa
  UPDATE public.journey_milestones
  SET is_archived = false,
      is_active = true,
      archived_at = NULL,
      position = v_max_pos,
      updated_at = now()
  WHERE id = p_milestone_id;

  -- Recompactar para garantir contiguidade absoluta (1..N)
  v_recompacted_count := public.recompact_church_journey_milestones_positions(v_model_id);

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  IF v_milestone.is_required THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'restored_milestone_id', p_milestone_id,
    'model_id', v_model_id,
    'new_position', v_recompacted_count
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PROCEDURE ATÔMICA: create_church_journey_milestone (Inserção Intermediária Segura)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_church_journey_milestone(
  p_church_id UUID,
  p_display_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT true,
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
  v_offset INTEGER;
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

  -- 2. Localizar modelo ativo com bloqueio FOR UPDATE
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

  -- 3. Gerar ou validar internal_key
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

  -- 4. Validar unicidade de internal_key entre etapas ativas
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

  -- REGRA P0: Se completion_type = spiritual_gifts_test, impedir duplicidade de marco de dons ativo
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

  -- 5. Definir posição ordinal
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

  -- Deslocar posições subsequentes de forma atômica e segura se inserido no meio
  IF v_final_position <= v_max_position THEN
    SELECT coalesce(max(position), 0) + 10000 INTO v_offset
    FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND is_archived = false;

    UPDATE public.journey_milestones
    SET position = position + v_offset
    WHERE journey_model_id = v_model_id
      AND is_archived = false;

    WITH ordered AS (
      SELECT id,
             CASE
               WHEN (position - v_offset) < v_final_position THEN (position - v_offset)
               ELSE (position - v_offset) + 1
             END AS new_pos
      FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND is_archived = false
    )
    UPDATE public.journey_milestones jm
    SET position = o.new_pos,
        updated_at = now()
    FROM ordered o
    WHERE jm.id = o.id;
  END IF;

  -- 6. Inserir o novo marco na posição desocupada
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

  -- 7. Garantir recompactação ordinal 1..N
  PERFORM public.recompact_church_journey_milestones_positions(v_model_id);

  -- 8. Incrementar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  -- 9. Recalcular progresso das jornadas ativas se o marco for obrigatório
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

-- -----------------------------------------------------------------------------
-- 5. PROCEDURE ATÔMICA: reorder_church_journey_milestones (Reordenação Reforçada)
-- -----------------------------------------------------------------------------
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

  -- Passo 1: Deslocar posições para faixa positiva segura (> 10000)
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Passo 2: Atribuir posições sequenciais ordinais 1..N na ordem de p_milestone_ids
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

  -- Passo 3: Recompactação de segurança garantindo 1..N contíguo
  PERFORM public.recompact_church_journey_milestones_positions(p_model_id);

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

-- -----------------------------------------------------------------------------
-- 6. PRIVILÉGIOS E PERMISSÕES (EXECUTE MÍNIMO)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.recompact_church_journey_milestones_positions(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recompact_church_journey_milestones_positions(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.recompact_church_journey_milestones_positions(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. RECOMPACTAÇÃO INICIAL DE MODELOS ATIVOS
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (SELECT id FROM public.journey_models WHERE status = 'active')
  LOOP
    PERFORM public.recompact_church_journey_milestones_positions(r.id);
  END LOOP;
END $$;

COMMIT;
