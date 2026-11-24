-- ==============================================================================
-- Rollback de RPC: 202611050002_atomic_life_leadership_and_roles_rollback.sql
-- Módulo: Gestão Transacional de Liderança, Auxiliares e Papéis em Lifes
-- Autor: Antigravity / Meu Chamado
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID);
DROP FUNCTION IF EXISTS public.set_life_auxiliary(UUID, UUID, UUID, UUID);
DROP FUNCTION IF EXISTS public.set_life_leader(UUID, UUID, UUID, UUID);

COMMIT;
