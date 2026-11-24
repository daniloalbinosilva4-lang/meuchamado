-- ==============================================================================
-- Proposta de Migração: 202610190005_notifications_and_preferences.sql
-- Módulo: Comunicação e Notificações Transacionais
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.notification_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    recipient_phone TEXT,
    recipient_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    notification_type TEXT NOT NULL, -- 'visitor_welcome', 'scale_reminder', 'prayer_alert', 'next_step_assigned'
    channel TEXT NOT NULL DEFAULT 'email', -- 'email', 'sms', 'whatsapp', 'push'
    status TEXT NOT NULL DEFAULT 'queued', -- 'queued', 'sent', 'failed', 'delivered'
    idempotency_key TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT notification_logs_idempotency_unique UNIQUE (church_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_notifications_church ON public.notification_logs(church_id);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notification_logs(recipient_person_id);
CREATE INDEX IF NOT EXISTS idx_notifications_status ON public.notification_logs(status);

ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_isolation" ON public.notification_logs;
CREATE POLICY "notifications_select_isolation" ON public.notification_logs
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "notifications_insert_isolation" ON public.notification_logs;
CREATE POLICY "notifications_insert_isolation" ON public.notification_logs
    FOR INSERT TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

GRANT SELECT, INSERT ON TABLE public.notification_logs TO authenticated;
GRANT ALL ON TABLE public.notification_logs TO service_role;

COMMIT;
