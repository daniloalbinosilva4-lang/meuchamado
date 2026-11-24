-- ==============================================================================
-- Migração: 202611050001_ensure_spiritual_gifts_journey_event_type.sql
-- Módulo: Teste de Dons Espirituais / Jornada Ministerial
-- Finalidade: Assegurar a existência do tipo de evento canônico de sistema
--             'spiritual_gifts_test_completed' em public.journey_event_types,
--             garantindo a integridade transacional de complete_spiritual_gifts_assessment.
-- Status: PREPARADA LOCALMENTE (NÃO APLICADA REMOTAMENTE SEM AUTORIZAÇÃO)
-- ==============================================================================

BEGIN;

INSERT INTO public.journey_event_types (
  id,
  church_id,
  internal_key,
  display_name,
  description,
  category,
  icon_name,
  color_hex,
  affects_journey,
  is_system,
  is_active,
  settings,
  created_at,
  updated_at
)
VALUES (
  '40000000-0000-4000-8000-000000000001',
  NULL,
  'spiritual_gifts_test_completed',
  'Teste de Dons concluído',
  'Registro oficial de conclusão do Teste de Dons Espirituais.',
  'journey',
  'Sparkles',
  '#C4A35A',
  false,
  true,
  true,
  '{}'::jsonb,
  now(),
  now()
)
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  icon_name = EXCLUDED.icon_name,
  color_hex = EXCLUDED.color_hex,
  is_system = true,
  is_active = true,
  updated_at = now();

COMMIT;
