-- ==============================================================================
-- Rollback de RPC: 202611060001_atomic_create_person_and_add_to_life_rollback.sql
-- Módulo: Cadastro Atômico e Vinculação de Pessoa Diretamente ao Pequeno Grupo (Life)
-- Autor: Antigravity / Meu Chamado
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.create_person_and_add_to_life(
    UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
);

COMMIT;
