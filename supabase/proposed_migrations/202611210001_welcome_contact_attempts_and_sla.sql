-- ==============================================================================
-- MIGRAÇÃO: 202611210001_welcome_contact_attempts_and_sla.sql
-- PACOTE 75.74.2 — SLA 24H, REGISTRO DE TENTATIVAS, ALERTAS E ESCALONAMENTO
-- Objetivo:
--   1. Criar a tabela public.welcome_contact_attempts com RLS por church_id.
--   2. Criar RPC SECURITY DEFINER register_welcome_contact_attempt(...) validando
--      consentimento 'granted', registrando histórico e atualizando next_steps.
--   3. Criar RPC SECURITY DEFINER escalate_welcome_next_step(...) para atribuir
--      ou escalar tarefas vencidas/sem responsável preservando histórico em metadata.
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. TABELA DE HISTÓRICO DE TENTATIVAS DE CONTATO DE ACOLHIMENTO
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.welcome_contact_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    next_step_id UUID REFERENCES public.next_steps(id) ON DELETE SET NULL,
    responsible_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    attempted_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    channel TEXT NOT NULL,
    outcome TEXT NOT NULL,
    next_action TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT welcome_contact_attempts_channel_check
        CHECK (channel IN ('whatsapp', 'phone_call', 'email', 'in_person')),
    CONSTRAINT welcome_contact_attempts_outcome_check
        CHECK (outcome IN (
            'contacted',
            'no_answer',
            'message_sent',
            'wrong_phone',
            'opted_out',
            'needs_callback',
            'pastoral_referral'
        ))
);

CREATE INDEX IF NOT EXISTS idx_welcome_contact_attempts_person
    ON public.welcome_contact_attempts (church_id, person_id, attempted_at DESC);

CREATE INDEX IF NOT EXISTS idx_welcome_contact_attempts_step
    ON public.welcome_contact_attempts (church_id, next_step_id, attempted_at DESC);

ALTER TABLE public.welcome_contact_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS welcome_contact_attempts_select_policy ON public.welcome_contact_attempts;
CREATE POLICY welcome_contact_attempts_select_policy ON public.welcome_contact_attempts
    FOR SELECT
    TO authenticated
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer')
        )
    );

DROP POLICY IF EXISTS welcome_contact_attempts_insert_policy ON public.welcome_contact_attempts;
CREATE POLICY welcome_contact_attempts_insert_policy ON public.welcome_contact_attempts
    FOR INSERT
    TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer')
        )
    );

-- -----------------------------------------------------------------------------
-- 2. RPC ATÔMICA: register_welcome_contact_attempt
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_welcome_contact_attempt(
    p_church_id UUID,
    p_person_id UUID,
    p_next_step_id UUID DEFAULT NULL,
    p_channel TEXT DEFAULT 'whatsapp',
    p_outcome TEXT DEFAULT 'contacted',
    p_next_action TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_clean_channel TEXT;
    v_clean_outcome TEXT;
    v_clean_next_action TEXT;
    v_clean_notes TEXT;
    v_consent_status TEXT;
    v_target_step_id UUID;
    v_step_responsible_id UUID;
    v_step_status TEXT;
    v_step_metadata JSONB;
    v_attempt_id UUID;
    v_attempts_count INTEGER;
    v_new_step_status TEXT;
    v_cancelled_count INTEGER := 0;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Identificador da igreja e da pessoa são obrigatórios.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_channel := lower(trim(coalesce(p_channel, '')));
    IF v_clean_channel NOT IN ('whatsapp', 'phone_call', 'email', 'in_person') THEN
        RAISE EXCEPTION 'Canal de contato inválido.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_outcome := lower(trim(coalesce(p_outcome, '')));
    IF v_clean_outcome NOT IN (
        'contacted',
        'no_answer',
        'message_sent',
        'wrong_phone',
        'opted_out',
        'needs_callback',
        'pastoral_referral'
    ) THEN
        RAISE EXCEPTION 'Resultado da tentativa inválido.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_next_action := nullif(trim(coalesce(p_next_action, '')), '');
    v_clean_notes := nullif(trim(coalesce(p_notes, '')), '');

    -- Resolução segura do executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    -- Validação RBAC estrita
    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para registrar tentativa de acolhimento.' USING ERRCODE = 'MC403';
    END IF;

    -- Validar pessoa pertence à igreja
    IF NOT EXISTS (
        SELECT 1
        FROM public.people p
        WHERE p.id = p_person_id
          AND p.church_id = p_church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Pessoa não encontrada ou arquivada nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    -- Validar consentimento LGPD estrito para welcome_contact
    SELECT pcc.status INTO v_consent_status
    FROM public.person_contact_consents pcc
    WHERE pcc.church_id = p_church_id
      AND pcc.person_id = p_person_id
      AND pcc.purpose = 'welcome_contact'
    ORDER BY pcc.created_at DESC
    LIMIT 1;

    IF v_consent_status IS DISTINCT FROM 'granted' THEN
        RAISE EXCEPTION 'Contato bloqueado: esta pessoa não possui consentimento ativo (granted) para acolhimento.' USING ERRCODE = 'MC403';
    END IF;

    -- Localizar next_step vinculado
    IF p_next_step_id IS NOT NULL THEN
        SELECT ns.id, ns.responsible_person_id, ns.status, ns.metadata
        INTO v_target_step_id, v_step_responsible_id, v_step_status, v_step_metadata
        FROM public.next_steps ns
        WHERE ns.id = p_next_step_id
          AND ns.church_id = p_church_id
          AND ns.person_id = p_person_id
        FOR UPDATE;

        IF v_target_step_id IS NULL THEN
            RAISE EXCEPTION 'Tarefa de acolhimento informada não encontrada para esta pessoa.' USING ERRCODE = 'MC404';
        END IF;
    ELSE
        SELECT ns.id, ns.responsible_person_id, ns.status, ns.metadata
        INTO v_target_step_id, v_step_responsible_id, v_step_status, v_step_metadata
        FROM public.next_steps ns
        WHERE ns.church_id = p_church_id
          AND ns.person_id = p_person_id
          AND ns.status IN ('pending', 'in_progress')
          AND (
            ns.title = 'Primeiro Contato com Visitante'
            OR (ns.origin = 'module' AND (ns.metadata->>'module') = 'visitors')
          )
        ORDER BY ns.created_at DESC
        LIMIT 1
        FOR UPDATE;
    END IF;

    -- Inserir tentativa preservando histórico completo
    INSERT INTO public.welcome_contact_attempts (
        church_id,
        person_id,
        next_step_id,
        responsible_person_id,
        attempted_by_user_id,
        attempted_at,
        channel,
        outcome,
        next_action,
        notes
    ) VALUES (
        p_church_id,
        p_person_id,
        v_target_step_id,
        v_step_responsible_id,
        v_executor_id,
        now(),
        v_clean_channel,
        v_clean_outcome,
        v_clean_next_action,
        v_clean_notes
    )
    RETURNING id INTO v_attempt_id;

    v_new_step_status := coalesce(v_step_status, 'pending');

    IF v_clean_outcome = 'contacted' AND v_target_step_id IS NOT NULL THEN
        v_attempts_count := coalesce((v_step_metadata->>'attempts_count')::int, 0) + 1;
        v_new_step_status := 'completed';

        UPDATE public.next_steps
        SET status = 'completed',
            completed_at = now(),
            completed_by_auth_user_id = v_executor_id,
            completion_notes = coalesce(v_clean_notes, 'Primeiro contato de acolhimento realizado.'),
            status_updated_at = now(),
            updated_at = now(),
            updated_by_auth_user_id = v_executor_id,
            metadata = coalesce(v_step_metadata, '{}'::jsonb) || jsonb_build_object(
                'last_attempt_id', v_attempt_id,
                'last_attempt_at', now(),
                'last_attempt_channel', v_clean_channel,
                'last_attempt_outcome', v_clean_outcome,
                'last_attempt_next_action', v_clean_next_action,
                'attempts_count', v_attempts_count
            )
        WHERE id = v_target_step_id;

    ELSIF v_clean_outcome = 'opted_out' THEN
        v_new_step_status := 'cancelled';

        UPDATE public.person_contact_consents
        SET status = 'revoked',
            revoked_at = now(),
            revoked_by_auth_user_id = v_executor_id,
            notes = coalesce(notes || ' | ', '') || coalesce('Opt-out na tentativa de contato: ' || v_clean_notes, 'Opt-out informado durante tentativa de acolhimento.'),
            updated_at = now()
        WHERE church_id = p_church_id
          AND person_id = p_person_id
          AND purpose = 'welcome_contact'
          AND status = 'granted';

        UPDATE public.next_steps
        SET status = 'cancelled',
            cancelled_at = now(),
            cancellation_reason = 'Visitante optou por não receber novos contatos (opted_out).',
            cancelled_by_auth_user_id = v_executor_id,
            status_updated_at = now(),
            updated_at = now(),
            updated_by_auth_user_id = v_executor_id,
            metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
                'last_attempt_id', v_attempt_id,
                'last_attempt_at', now(),
                'last_attempt_channel', v_clean_channel,
                'last_attempt_outcome', v_clean_outcome
            )
        WHERE church_id = p_church_id
          AND person_id = p_person_id
          AND status IN ('pending', 'in_progress')
          AND (
            id = v_target_step_id
            OR title = 'Primeiro Contato com Visitante'
            OR (metadata->>'consent_id') IS NOT NULL
            OR (origin = 'module' AND (metadata->>'module') = 'visitors')
          );

        GET DIAGNOSTICS v_cancelled_count = ROW_COUNT;

    ELSIF v_target_step_id IS NOT NULL THEN
        v_attempts_count := coalesce((v_step_metadata->>'attempts_count')::int, 0) + 1;
        v_new_step_status := CASE WHEN v_step_status = 'pending' THEN 'in_progress' ELSE v_step_status END;

        UPDATE public.next_steps
        SET status = v_new_step_status,
            started_at = coalesce(started_at, now()),
            started_by_auth_user_id = coalesce(started_by_auth_user_id, v_executor_id),
            priority = CASE WHEN v_clean_outcome = 'pastoral_referral' THEN 'urgent' ELSE priority END,
            status_updated_at = now(),
            updated_at = now(),
            updated_by_auth_user_id = v_executor_id,
            metadata = coalesce(v_step_metadata, '{}'::jsonb) || jsonb_build_object(
                'last_attempt_id', v_attempt_id,
                'last_attempt_at', now(),
                'last_attempt_channel', v_clean_channel,
                'last_attempt_outcome', v_clean_outcome,
                'last_attempt_next_action', v_clean_next_action,
                'attempts_count', v_attempts_count
            )
        WHERE id = v_target_step_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'attempt_id', v_attempt_id,
        'next_step_id', v_target_step_id,
        'next_step_status', v_new_step_status,
        'outcome', v_clean_outcome,
        'consent_revoked', (v_clean_outcome = 'opted_out'),
        'cancelled_tasks_count', v_cancelled_count
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC ATÔMICA: escalate_welcome_next_step
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.escalate_welcome_next_step(
    p_church_id UUID,
    p_next_step_id UUID,
    p_new_responsible_person_id UUID,
    p_reason TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_step RECORD;
    v_responsible_name TEXT;
    v_was_overdue BOOLEAN;
    v_escalation_entry JSONB;
    v_prev_history JSONB;
    v_clean_reason TEXT;
BEGIN
    IF p_church_id IS NULL OR p_next_step_id IS NULL OR p_new_responsible_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja, tarefa e novo responsável são obrigatórios.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Escalonamento operacional de SLA / atribuição.');

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: apenas liderança/pastores podem atribuir ou escalar tarefas.' USING ERRCODE = 'MC403';
    END IF;

    SELECT ns.id, ns.person_id, ns.responsible_person_id, ns.due_at, ns.status, ns.priority, ns.metadata
    INTO v_step
    FROM public.next_steps ns
    WHERE ns.id = p_next_step_id
      AND ns.church_id = p_church_id
      AND ns.status IN ('pending', 'in_progress')
    FOR UPDATE;

    IF v_step.id IS NULL THEN
        RAISE EXCEPTION 'Tarefa ativa não encontrada nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    -- Validar que o novo responsável é membro interno ativo elegível (compatível com trigger de next_steps)
    SELECT p.full_name INTO v_responsible_name
    FROM public.church_memberships cm
    JOIN public.people p ON p.id = cm.person_id
    WHERE cm.church_id = p_church_id
      AND cm.person_id = p_new_responsible_person_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
      AND p.church_id = p_church_id
      AND p.situation <> 'archived'
    LIMIT 1;

    IF v_responsible_name IS NULL THEN
        RAISE EXCEPTION 'O responsável selecionado não é um usuário interno ativo elegível nesta igreja.' USING ERRCODE = 'MC400';
    END IF;

    v_was_overdue := (v_step.due_at IS NOT NULL AND v_step.due_at < now());
    v_prev_history := coalesce(v_step.metadata->'escalation_history', '[]'::jsonb);
    IF jsonb_typeof(v_prev_history) <> 'array' THEN
        v_prev_history := '[]'::jsonb;
    END IF;

    v_escalation_entry := jsonb_build_object(
        'escalated_at', now(),
        'escalated_by_auth_user_id', v_executor_id,
        'previous_responsible_person_id', v_step.responsible_person_id,
        'new_responsible_person_id', p_new_responsible_person_id,
        'new_responsible_name', v_responsible_name,
        'was_overdue', v_was_overdue,
        'reason', v_clean_reason
    );

    UPDATE public.next_steps
    SET responsible_person_id = p_new_responsible_person_id,
        priority = CASE WHEN v_was_overdue THEN 'urgent' ELSE priority END,
        updated_at = now(),
        updated_by_auth_user_id = v_executor_id,
        metadata = coalesce(v_step.metadata, '{}'::jsonb) || jsonb_build_object(
            'last_escalated_at', now(),
            'last_escalated_to', p_new_responsible_person_id,
            'last_escalation_reason', v_clean_reason,
            'escalation_history', v_prev_history || jsonb_build_array(v_escalation_entry)
        )
    WHERE id = v_step.id;

    RETURN jsonb_build_object(
        'success', true,
        'next_step_id', v_step.id,
        'person_id', v_step.person_id,
        'previous_responsible_person_id', v_step.responsible_person_id,
        'new_responsible_person_id', p_new_responsible_person_id,
        'new_responsible_name', v_responsible_name,
        'was_overdue', v_was_overdue
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PRIVILÉGIOS MÍNIMOS (SEM ANON)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.register_welcome_contact_attempt(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.register_welcome_contact_attempt(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_welcome_contact_attempt(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.escalate_welcome_next_step(
    UUID, UUID, UUID, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.escalate_welcome_next_step(
    UUID, UUID, UUID, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.escalate_welcome_next_step(
    UUID, UUID, UUID, TEXT, UUID
) TO authenticated, service_role;

COMMIT;
