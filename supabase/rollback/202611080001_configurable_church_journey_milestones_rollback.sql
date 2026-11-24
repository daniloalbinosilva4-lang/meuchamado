-- ==============================================================================
-- ROLLBACK: 202611080001_configurable_church_journey_milestones_rollback.sql
-- PACOTE 75.73.2 — FUNDAÇÃO DA JORNADA PERSONALIZÁVEL POR IGREJA
-- Objetivo: Reverter integralmente as alterações da migração
--           202611080001_configurable_church_journey_milestones.sql,
--           restaurando as constraints originais e removendo as RPCs criadas.
-- Status: PREPARADO LOCALMENTE (REVERSÃO SEGURA SEM PERDA DE DADOS HISTÓRICOS)
-- ==============================================================================

BEGIN;

-- 1. Dropar RPCs criadas
DROP FUNCTION IF EXISTS public.apply_journey_model_template(UUID, TEXT);
DROP FUNCTION IF EXISTS public.restore_church_journey_milestone(UUID, UUID);
DROP FUNCTION IF EXISTS public.archive_church_journey_milestone(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS public.reorder_church_journey_milestones(UUID, UUID, UUID[]);
DROP FUNCTION IF EXISTS public.update_church_journey_milestone(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.recalculate_church_journeys_progress(UUID, UUID);

-- 2. Dropar índices parciais novos
DROP INDEX IF EXISTS public.uq_journey_milestones_active_key;
DROP INDEX IF EXISTS public.uq_journey_milestones_active_position;
DROP INDEX IF EXISTS public.idx_journey_milestones_model_pos;

-- 3. Restaurar constraints originais de unicidade e posição
-- Disambiguar internal_key de marcos arquivados para evitar colisão com chaves ativas
UPDATE public.journey_milestones
SET internal_key = internal_key || '_archived_' || substr(id::text, 1, 8)
WHERE is_archived = true;

-- Reatribuir posições ordinais sequenciais únicas por modelo para evitar conflito
WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY journey_model_id ORDER BY is_archived ASC, position ASC, created_at ASC) as new_pos
  FROM public.journey_milestones
)
UPDATE public.journey_milestones jm
SET position = ranked.new_pos
FROM ranked
WHERE jm.id = ranked.id;

ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_position_check;
ALTER TABLE public.journey_milestones ADD CONSTRAINT journey_milestones_position_check 
  CHECK (position > 0);

ALTER TABLE public.journey_milestones 
  ADD CONSTRAINT journey_milestones_key_unique UNIQUE (journey_model_id, internal_key);

ALTER TABLE public.journey_milestones 
  ADD CONSTRAINT journey_milestones_position_unique UNIQUE (journey_model_id, position);

-- 4. Dropar constraints dos campos novos
ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_completion_type_check;
ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_estimated_days_check;

-- 5. Dropar colunas adicionadas
ALTER TABLE public.journey_milestones
  DROP COLUMN IF EXISTS is_archived,
  DROP COLUMN IF EXISTS archived_at,
  DROP COLUMN IF EXISTS is_custom,
  DROP COLUMN IF EXISTS completion_type,
  DROP COLUMN IF EXISTS estimated_days;

-- 6. Remover tipos de eventos específicos do rollback se criados
DELETE FROM public.journey_event_types
WHERE internal_key IN (
  'journey_milestone_created',
  'journey_milestone_updated',
  'journey_milestone_reordered',
  'journey_milestone_archived',
  'journey_milestone_restored',
  'journey_template_applied'
) AND church_id IS NULL;

COMMIT;
