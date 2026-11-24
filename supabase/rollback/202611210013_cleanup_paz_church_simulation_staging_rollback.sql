-- ==============================================================================
-- ROLLBACK NOTE: 202611210013_cleanup_paz_church_simulation_staging_rollback.sql
-- OBJETIVO: Documentar reversão caso seja necessário restaurar simulação apenas em Staging.
--           (Paz Church Mogi das Cruzes deve permanecer limpa por diretiva de produto;
--            para repovoar qualquer igreja de simulação em Staging, reexecute
--            supabase/proposed_migrations/202611210010_seed_full_simulation_staging.sql).
-- ==============================================================================

SELECT '202611210013 cleanup is intentional for Paz Church Mogi das Cruzes; no automatic re-seed needed.' AS info;
