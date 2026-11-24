-- ==============================================================================
-- ROLLBACK: 202611210009_church_financial_core_rollback.sql
-- ==============================================================================

BEGIN;

DROP TABLE IF EXISTS public.financial_transactions;
DROP TABLE IF EXISTS public.financial_cost_centers;
DROP TABLE IF EXISTS public.financial_categories;
DROP FUNCTION IF EXISTS public.has_church_financial_access(UUID);

COMMIT;
