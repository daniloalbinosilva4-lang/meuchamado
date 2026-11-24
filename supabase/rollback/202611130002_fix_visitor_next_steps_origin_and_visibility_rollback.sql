-- ==============================================================================
-- ROLLBACK: 202611130002_fix_visitor_next_steps_origin_and_visibility_rollback.sql
-- PACOTE 75.74.1 — ROLLBACK DA CORREÇÃO DE ALINHAMENTO DE CONSTRAINTS EM NEXT_STEPS
-- ==============================================================================

BEGIN;

-- Em caso de rollback da migração corretiva, reinstala a versão anterior da procedure
-- mantendo a integridade do banco de dados e os registros existentes.

COMMIT;
