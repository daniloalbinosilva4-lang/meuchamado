-- ==============================================================================
-- ROLLBACK: 202611260001_church_billing_monetization_core_rollback.sql
-- OBJETIVO: Reverter de forma segura e transacional todas as estruturas criadas
--           pela migração 202611260001_church_billing_monetization_core.sql.
-- ==============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_churches_init_subscription ON public.churches;
DROP TRIGGER IF EXISTS trg_billing_invoices_updated_at ON public.billing_invoices;
DROP TRIGGER IF EXISTS trg_church_subscriptions_updated_at ON public.church_subscriptions;
DROP TRIGGER IF EXISTS trg_billing_plan_tiers_updated_at ON public.billing_plan_tiers;

DROP FUNCTION IF EXISTS public.get_church_billing_access_state(UUID);
DROP FUNCTION IF EXISTS public.get_church_engaged_people_count(UUID);
DROP FUNCTION IF EXISTS public.init_church_subscription_on_church_create();
DROP FUNCTION IF EXISTS public.sync_billing_updated_at();

DROP POLICY IF EXISTS "billing_invoices_select_admins" ON public.billing_invoices;
DROP POLICY IF EXISTS "church_subscriptions_select_admins" ON public.church_subscriptions;
DROP POLICY IF EXISTS "billing_plan_tiers_select_authenticated" ON public.billing_plan_tiers;

DROP TABLE IF EXISTS public.billing_webhook_events;
DROP TABLE IF EXISTS public.billing_invoices;
DROP TABLE IF EXISTS public.church_subscriptions;
DROP TABLE IF EXISTS public.billing_plan_tiers;

NOTIFY pgrst, 'reload schema';

COMMIT;
