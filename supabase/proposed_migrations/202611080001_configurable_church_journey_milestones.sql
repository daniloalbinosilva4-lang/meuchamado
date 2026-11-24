-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611080001_configurable_church_journey_milestones.sql
-- PACOTE 75.73.2 — FUNDAÇÃO DA JORNADA PERSONALIZÁVEL POR IGREJA
-- Objetivo:
--   1. Evoluir a estrutura de journey_milestones para suportar personalização por igreja:
--      - is_archived (soft archive / preservação histórica)
--      - archived_at (timestamp de arquivamento lógico)
--      - is_custom (identificação de marco customizado vs canônico)
--      - completion_type (manual, spiritual_gifts_test, course_completion, event_attendance)
--      - estimated_days (prazo estimado em dias)
--   2. Garantir os tipos de eventos de auditoria em public.journey_event_types.
--   3. Implementar as 6 procedures atômicas de gestão da jornada e a procedure
--      de recálculo canônico de progresso:
--      - create_church_journey_milestone
--      - update_church_journey_milestone
--      - reorder_church_journey_milestones
--      - archive_church_journey_milestone
--      - restore_church_journey_milestone
--      - apply_journey_model_template
--      - recalculate_church_journeys_progress
--   4. Preservar estritamente o isolamento multi-tenant, autorização RBAC
--      (['owner', 'administrator', 'pastor'] / ['owner', 'administrator']),
--      e a REGRA CRÍTICA P0 do Teste de Dons (bloqueio de conclusão manual).
-- Status: PROPOSTO LOCALMENTE (NÃO APLICAR REMOTAMENTE NO STAGING OU PRODUÇÃO)
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. ESTRUTURA: Adicionar novas colunas em public.journey_milestones
-- -----------------------------------------------------------------------------
ALTER TABLE public.journey_milestones 
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS is_custom BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS completion_type TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS estimated_days INTEGER NULL;

-- Constraints de validação para novos campos
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'journey_milestones_completion_type_check'
  ) THEN
    ALTER TABLE public.journey_milestones
      ADD CONSTRAINT journey_milestones_completion_type_check
      CHECK (completion_type IN ('manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'journey_milestones_estimated_days_check'
  ) THEN
    ALTER TABLE public.journey_milestones
      ADD CONSTRAINT journey_milestones_estimated_days_check
      CHECK (estimated_days IS NULL OR (estimated_days > 0 AND estimated_days <= 3650));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. AJUSTE DE CONSTRAINTS PARA SOFT ARCHIVE
-- -----------------------------------------------------------------------------
-- Substituir unicidade rígida por índices parciais ativos (apenas is_archived = false)
ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_key_unique;
ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_position_unique;

-- Ajustar constraint de posição para permitir position = 0 quando arquivado
ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_position_check;
ALTER TABLE public.journey_milestones ADD CONSTRAINT journey_milestones_position_check 
  CHECK (is_archived = true OR position > 0);

-- Índices parciais de unicidade e performance
DROP INDEX IF EXISTS public.uq_journey_milestones_active_key;
CREATE UNIQUE INDEX uq_journey_milestones_active_key 
ON public.journey_milestones (journey_model_id, internal_key) 
WHERE (is_archived = false);

DROP INDEX IF EXISTS public.uq_journey_milestones_active_position;
CREATE UNIQUE INDEX uq_journey_milestones_active_position 
ON public.journey_milestones (journey_model_id, position) 
WHERE (is_archived = false);

CREATE INDEX IF NOT EXISTS idx_journey_milestones_model_pos 
ON public.journey_milestones (journey_model_id, position) 
WHERE (is_archived = false);

-- Atualizar completion_type para marcos de dons já existentes
UPDATE public.journey_milestones
SET completion_type = 'spiritual_gifts_test'
WHERE internal_key IN ('spiritual_gifts_test', 'spiritual_gifts', 'descobrir_dons')
  AND completion_type = 'manual';

-- -----------------------------------------------------------------------------
-- 3. TIPOS DE EVENTOS DE AUDITORIA EM public.journey_event_types
-- -----------------------------------------------------------------------------
INSERT INTO public.journey_event_types (
  id, church_id, internal_key, display_name, description, category,
  icon_name, color_hex, affects_journey, is_system, is_active, settings, created_at, updated_at
) VALUES
  ('40000000-0000-4000-8000-000000000010', NULL, 'journey_milestone_created', 'Etapa Criada', 'Etapa adicionada à jornada ministerial.', 'journey', 'plus-circle', '#0D9488', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000011', NULL, 'journey_milestone_updated', 'Etapa Atualizada', 'Configurações de etapa ministerial atualizadas.', 'journey', 'edit-3', '#2563EB', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000012', NULL, 'journey_milestone_reordered', 'Etapas Reordenadas', 'Ordem da trilha ministerial reorganizada.', 'journey', 'arrow-up-down', '#4F46E5', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000013', NULL, 'journey_milestone_archived', 'Etapa Arquivada', 'Etapa ministerial arquivada logicamente.', 'journey', 'archive', '#D97706', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000014', NULL, 'journey_milestone_restored', 'Etapa Restaurada', 'Etapa ministerial desarquivada e reativada.', 'journey', 'refresh-cw', '#059669', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000015', NULL, 'journey_template_applied', 'Template Aplicado', 'Novo modelo padrão de etapas aplicado à igreja.', 'journey', 'layers', '#9333EA', false, true, true, '{}'::jsonb, now(), now())
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  is_system = true,
  is_active = true,
  updated_at = now();

-- -----------------------------------------------------------------------------
-- 4. PROCEDURE AUXILIAR: recalculate_church_journeys_progress
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalculate_church_journeys_progress(
  p_church_id UUID,
  p_model_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total_required INTEGER;
BEGIN
  -- Obter total de marcos obrigatórios ativos no modelo
  SELECT count(*) INTO v_total_required
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_required = true
    AND is_active = true
    AND is_archived = false;

  -- Se não houver marcos obrigatórios, define 0.00% (jornada não configurada) sem divisão por zero
  IF v_total_required IS NULL OR v_total_required = 0 THEN
    UPDATE public.person_journeys pj
    SET progress_percent = 0.00,
        updated_at = now()
    WHERE pj.church_id = p_church_id
      AND pj.journey_model_id = p_model_id;
    RETURN;
  END IF;

  -- Atualizar todas as person_journeys com base nas etapas obrigatórias ativas concluídas
  WITH person_counts AS (
    SELECT 
      pj.id AS person_journey_id,
      count(pjm.id) AS completed_required_count
    FROM public.person_journeys pj
    LEFT JOIN public.person_journey_milestones pjm 
      ON pjm.person_journey_id = pj.id
      AND pjm.status = 'completed'
    JOIN public.journey_milestones jm 
      ON jm.id = pjm.milestone_id
      AND jm.journey_model_id = p_model_id
      AND jm.is_required = true
      AND jm.is_active = true
      AND jm.is_archived = false
    WHERE pj.church_id = p_church_id
      AND pj.journey_model_id = p_model_id
    GROUP BY pj.id
  )
  UPDATE public.person_journeys pj
  SET progress_percent = round(
        (least(coalesce(pc.completed_required_count, 0), v_total_required)::numeric / v_total_required::numeric) * 100.00, 
        2
      ),
      status = CASE 
        WHEN coalesce(pc.completed_required_count, 0) >= v_total_required THEN 'completed'
        ELSE 'active'
      END,
      completed_at = CASE
        WHEN coalesce(pc.completed_required_count, 0) >= v_total_required THEN coalesce(pj.completed_at, now())
        ELSE NULL
      END,
      last_progress_at = now(),
      updated_at = now()
  FROM person_counts pc
  WHERE pj.id = pc.person_journey_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. PROCEDURE ATÔMICA: create_church_journey_milestone
-- -----------------------------------------------------------------------------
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
  v_final_key TEXT;
  v_final_position INTEGER;
  v_new_milestone_id UUID;
  v_max_position INTEGER;
  v_clean_name TEXT;
BEGIN
  -- 1. Validar autenticação
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  -- 2. Validar autorização RBAC (liderança sênior)
  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para gerenciar a jornada desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  v_clean_name := trim(coalesce(p_display_name, ''));
  IF length(v_clean_name) < 2 OR length(v_clean_name) > 100 THEN
    RAISE EXCEPTION 'Nome da etapa deve ter entre 2 e 100 caracteres.' USING ERRCODE = 'MC400';
  END IF;

  IF p_completion_type NOT IN ('manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance') THEN
    RAISE EXCEPTION 'Tipo de conclusão inválido: "%".', p_completion_type USING ERRCODE = 'MC400';
  END IF;

  -- 3. Obter e travar modelo ativo da igreja (FOR UPDATE)
  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id
    AND is_default = true
    AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    RAISE EXCEPTION 'Modelo de jornada ativo não encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  -- 4. Tratar e validar internal_key
  IF p_internal_key IS NULL OR trim(p_internal_key) = '' THEN
    v_final_key := lower(regexp_replace(v_clean_name, '[^a-zA-Z0-9]+', '_', 'g'));
    v_final_key := trim(both '_' from v_final_key);
    IF v_final_key = '' THEN
      v_final_key := 'etapa';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.journey_milestones 
      WHERE journey_model_id = v_model_id 
        AND internal_key = v_final_key 
        AND is_archived = false
    ) THEN
      v_final_key := v_final_key || '_' || substr(md5(random()::text), 1, 4);
    END IF;
  ELSE
    v_final_key := lower(regexp_replace(trim(p_internal_key), '[^a-zA-Z0-9_]+', '', 'g'));
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones 
      WHERE journey_model_id = v_model_id 
        AND internal_key = v_final_key 
        AND is_archived = false
    ) THEN
      RAISE EXCEPTION 'Já existe uma etapa ativa com a chave identificadora "%".', v_final_key USING ERRCODE = 'MC409';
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

  -- Deslocar posições subsequentes se inserido no meio
  IF v_final_position <= v_max_position THEN
    UPDATE public.journey_milestones
    SET position = position + 1,
        updated_at = now()
    WHERE journey_model_id = v_model_id
      AND position >= v_final_position
      AND is_archived = false;
  END IF;

  -- 6. Inserir o novo marco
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

  -- 7. Incrementar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  -- 8. Recalcular progresso das jornadas ativas se o marco for obrigatório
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
-- 6. PROCEDURE ATÔMICA: update_church_journey_milestone
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID,
  p_display_name TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT NULL,
  p_icon_name TEXT DEFAULT NULL,
  p_color_hex TEXT DEFAULT NULL,
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_curr_milestone RECORD;
  v_required_changed BOOLEAN := false;
  v_clean_name TEXT;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para alterar a jornada desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_curr_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = false
  FOR UPDATE OF jm;

  IF v_curr_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa não encontrada ou já arquivada nesta igreja.' USING ERRCODE = 'MC404';
  END IF;

  IF p_display_name IS NOT NULL THEN
    v_clean_name := trim(p_display_name);
    IF length(v_clean_name) < 2 OR length(v_clean_name) > 100 THEN
      RAISE EXCEPTION 'Nome da etapa deve ter entre 2 e 100 caracteres.' USING ERRCODE = 'MC400';
    END IF;
  ELSE
    v_clean_name := v_curr_milestone.display_name;
  END IF;

  IF p_is_required IS NOT NULL AND p_is_required <> v_curr_milestone.is_required THEN
    v_required_changed := true;
  END IF;

  UPDATE public.journey_milestones
  SET display_name = v_clean_name,
      description = coalesce(trim(p_description), description),
      is_required = coalesce(p_is_required, is_required),
      icon_name = coalesce(p_icon_name, icon_name),
      color_hex = coalesce(p_color_hex, color_hex),
      estimated_days = coalesce(p_estimated_days, estimated_days),
      updated_at = now()
  WHERE id = p_milestone_id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_curr_milestone.journey_model_id;

  IF v_required_changed THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_curr_milestone.journey_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', p_milestone_id,
    'recalculated', v_required_changed
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. PROCEDURE ATÔMICA: reorder_church_journey_milestones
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

  -- Deslocar posições para faixa negativa para evitar colisão na constraint/índice de unicidade
  UPDATE public.journey_milestones
  SET position = -1 * (position + 1000)
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Atribuir posições sequenciais ordinais 1..N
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

-- -----------------------------------------------------------------------------
-- 8. PROCEDURE ATÔMICA: archive_church_journey_milestone (Soft Archive)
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

  -- Garantir que a igreja não fique sem nenhuma etapa ativa
  SELECT count(*) INTO v_active_count
  FROM public.journey_milestones
  WHERE journey_model_id = v_milestone.journey_model_id
    AND is_archived = false;

  IF v_active_count <= 1 THEN
    RAISE EXCEPTION 'Não é permitido arquivar a única etapa ativa da jornada da igreja.' USING ERRCODE = 'MC400';
  END IF;

  -- Arquivamento lógico (soft archive): preserva 100% dos registros de person_journey_milestones
  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE id = p_milestone_id;

  -- Recompactar as posições ordinais das etapas ativas restantes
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

  -- Incrementar versão
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_milestone.journey_model_id;

  -- Recalcular o progresso das pessoas vinculado ao modelo ativo
  PERFORM public.recalculate_church_journeys_progress(p_church_id, v_milestone.journey_model_id);

  RETURN jsonb_build_object(
    'success', true,
    'archived_milestone_id', p_milestone_id,
    'model_id', v_milestone.journey_model_id
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. PROCEDURE ATÔMICA: restore_church_journey_milestone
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

  -- Calcular próxima posição ordinal ativa
  SELECT coalesce(max(position), 0) + 1 INTO v_max_pos
  FROM public.journey_milestones
  WHERE journey_model_id = v_milestone.journey_model_id
    AND is_archived = false;

  -- Restaurar etapa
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

  IF v_milestone.is_required THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_milestone.journey_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'restored_milestone_id', p_milestone_id,
    'new_position', v_max_pos
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. PROCEDURE ATÔMICA: apply_journey_model_template
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_journey_model_template(
  p_church_id UUID,
  p_template_key TEXT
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
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  -- Apenas proprietários e administradores podem aplicar templates de jornada
  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator']) THEN
    RAISE EXCEPTION 'Apenas Proprietários e Administradores podem aplicar templates à jornada da igreja.' USING ERRCODE = 'MC403';
  END IF;

  IF p_template_key NOT IN ('padrao_nacional', 'paz_church', 'quadrangular') THEN
    RAISE EXCEPTION 'Template inválido: "%". Opções: padrao_nacional, paz_church, quadrangular.', p_template_key USING ERRCODE = 'MC400';
  END IF;

  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    RAISE EXCEPTION 'Modelo ativo não localizado para esta igreja.' USING ERRCODE = 'MC404';
  END IF;

  -- Arquivamento seguro de todas as etapas ativas anteriores (SEM perda de histórico de membros)
  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  -- Inserir marcos do template escolhido
  IF p_template_key = 'padrao_nacional' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'primeira_visita', 'Primeira Visita', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'novo_convertido', 'Decisão por Jesus', 2, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'integrado_life', 'Integração em Pequeno Grupo', 3, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'discipulado', 'Discipulado Inicial', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'batismo', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'membro_oficial', 'Membro Oficial', 6, true, 'award', '#7C3AED', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descoberta de Dons', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'voluntario', 'Voluntariado Ministerial', 8, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'escola_lideres', 'Escola de Líderes', 9, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lider_life', 'Liderança de Life', 10, false, 'crown', '#EA580C', 'manual');

  ELSIF p_template_key = 'paz_church' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante_culto', 'Visitante no Culto', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'participante_life', 'Participante de Life', 2, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'decisao_cristo', 'Decisão por Cristo', 3, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'encontro_com_deus', 'Encontro com Deus', 4, true, 'sun', '#EA580C', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'escola_vida', 'Escola da Vida', 6, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'descobrir_dons', 'Teste de Dons Ministeriais', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'lider_treinamento', 'Líder em Treinamento', 8, true, 'shield-check', '#7C3AED', 'manual'),
      (v_model_id, 'lider_life_ativo', 'Líder de Life Ativo', 9, false, 'crown', '#059669', 'manual');

  ELSIF p_template_key = 'quadrangular' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante', 'Visitante', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'salvacao', 'Jesus Salva (Decisão)', 2, true, 'cross', '#DC2626', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 3, true, 'droplet', '#2563EB', 'manual'),
      (v_model_id, 'discipulado_crescimento', 'Discipulado de Crescimento', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'comunhao_pg', 'Comunhão no Grupo Missionário', 5, true, 'users', '#0D9488', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descobrir Dons Espirituais', 6, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'servico_cristao', 'Serviço Cristão', 7, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'instituto_teologico', 'ITQ / Formação de Líderes', 8, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lideranca_ativa', 'Liderança de Grupo / Departamento', 9, false, 'crown', '#EA580C', 'manual');
  END IF;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  -- Recalcular progresso das pessoas da igreja
  PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);

  RETURN jsonb_build_object(
    'success', true,
    'template_applied', p_template_key,
    'model_id', v_model_id,
    'new_version', v_model_version + 1
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. PRIVILÉGIOS E PERMISSÕES (EXECUTE MÍNIMO)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.recalculate_church_journeys_progress(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recalculate_church_journeys_progress(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.recalculate_church_journeys_progress(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_church_journey_milestone(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_church_journey_milestone(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT, TEXT, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_church_journey_milestone(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT, TEXT, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.apply_journey_model_template(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_journey_model_template(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.apply_journey_model_template(UUID, TEXT) TO authenticated, service_role;

COMMIT;
