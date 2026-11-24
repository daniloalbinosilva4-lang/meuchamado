-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611130001_visitor_consent_and_reception_foundation.sql
-- PACOTE 75.74.1 — MVP DE ACOLHIMENTO: CADASTRO CONSENTIDO E FUNDAÇÃO SEGURA
-- Objetivo:
--   1. Criar a estrutura relacional de auditoria de consentimento LGPD:
--      public.person_contact_consents.
--   2. Criar a procedure atômica public.register_visitor_with_consent para
--      persistência transacional consistente entre Visitante, Consentimento e Próximo Passo.
--   3. Garantir que a ausência de consentimento impeça a criação de tarefas de contato.
--   4. Criar a procedure atômica public.revoke_visitor_contact_consent para revogação
--      segura e cancelamento das tarefas abertas.
--   5. Preservar estritamente isolamento multi-tenant (church_id), RLS, SECURITY DEFINER
--      e privilégios mínimos (sem acesso anon).
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. TABELA RELACIONAL DE CONSENTIMENTO E PRIVACIDADE (AUDITORIA LGPD)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.person_contact_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL DEFAULT 'welcome_contact',
    status TEXT NOT NULL DEFAULT 'granted',
    channel_preference TEXT NOT NULL DEFAULT 'whatsapp',
    visit_origin TEXT NOT NULL DEFAULT 'sunday_service',
    origin_details TEXT,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ,
    registered_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    revoked_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT person_contact_consents_purpose_check
        CHECK (purpose IN ('welcome_contact', 'pastoral_care', 'ministry_invite', 'general_contact')),
    CONSTRAINT person_contact_consents_status_check
        CHECK (status IN ('granted', 'denied', 'revoked')),
    CONSTRAINT person_contact_consents_channel_check
        CHECK (channel_preference IN ('whatsapp', 'phone_call', 'email', 'none')),
    CONSTRAINT person_contact_consents_origin_check
        CHECK (visit_origin IN ('sunday_service', 'weekday_service', 'life_group', 'event', 'referral', 'other'))
);

-- Índices otimizados para busca e auditoria
CREATE INDEX IF NOT EXISTS idx_person_contact_consents_lookup
    ON public.person_contact_consents (church_id, person_id, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_person_contact_consents_status
    ON public.person_contact_consents (church_id, status, purpose);

-- -----------------------------------------------------------------------------
-- 2. POLÍTICAS DE ROW LEVEL SECURITY (RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.person_contact_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS person_contact_consents_select_policy ON public.person_contact_consents;
CREATE POLICY person_contact_consents_select_policy ON public.person_contact_consents
    FOR SELECT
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

DROP POLICY IF EXISTS person_contact_consents_insert_policy ON public.person_contact_consents;
CREATE POLICY person_contact_consents_insert_policy ON public.person_contact_consents
    FOR INSERT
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

DROP POLICY IF EXISTS person_contact_consents_update_policy ON public.person_contact_consents;
CREATE POLICY person_contact_consents_update_policy ON public.person_contact_consents
    FOR UPDATE
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

-- -----------------------------------------------------------------------------
-- 3. PROCEDURE ATÔMICA: register_visitor_with_consent
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_visitor_with_consent(
    p_church_id UUID,
    p_full_name TEXT,
    p_preferred_name TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_city TEXT DEFAULT NULL,
    p_state TEXT DEFAULT NULL,
    p_consent_status TEXT DEFAULT 'denied',
    p_channel_preference TEXT DEFAULT 'whatsapp',
    p_visit_origin TEXT DEFAULT 'sunday_service',
    p_origin_details TEXT DEFAULT NULL,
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
    v_clean_name TEXT;
    v_clean_pref_name TEXT;
    v_clean_phone TEXT := NULL;
    v_clean_email TEXT := NULL;
    v_clean_consent TEXT;
    v_clean_channel TEXT;
    v_clean_origin TEXT;
    v_existing_person RECORD;
    v_person_id UUID;
    v_consent_id UUID;
    v_next_step_id UUID := NULL;
    v_is_existing BOOLEAN := false;
    v_is_idempotent BOOLEAN := false;
    v_existing_step_id UUID;
BEGIN
    -- 1. Validações de entrada
    IF p_church_id IS NULL THEN
        RAISE EXCEPTION 'O identificador da igreja é obrigatório.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_name := trim(p_full_name);
    IF v_clean_name IS NULL OR length(v_clean_name) < 2 OR length(v_clean_name) > 150 THEN
        RAISE EXCEPTION 'O nome completo do visitante deve ter entre 2 e 150 caracteres.' USING ERRCODE = 'MC400';
    END IF;

    IF p_preferred_name IS NOT NULL AND trim(p_preferred_name) <> '' THEN
        v_clean_pref_name := trim(p_preferred_name);
        IF length(v_clean_pref_name) > 100 THEN
            RAISE EXCEPTION 'O nome preferido não pode exceder 100 caracteres.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    IF p_phone IS NOT NULL AND trim(p_phone) <> '' THEN
        v_clean_phone := trim(p_phone);
        IF length(v_clean_phone) > 30 THEN
            RAISE EXCEPTION 'O telefone não pode exceder 30 caracteres.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    IF p_email IS NOT NULL AND trim(p_email) <> '' THEN
        v_clean_email := lower(trim(p_email));
        IF length(v_clean_email) > 255 OR v_clean_email !~ '^[a-zA-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$' THEN
            RAISE EXCEPTION 'Formato de e-mail inválido.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    -- Normalização de status de consentimento: Ausência de consentimento = 'denied'
    v_clean_consent := coalesce(lower(trim(p_consent_status)), 'denied');
    IF v_clean_consent NOT IN ('granted', 'denied') THEN
        RAISE EXCEPTION 'Status de consentimento inválido: deve ser "granted" ou "denied".' USING ERRCODE = 'MC400';
    END IF;

    -- Se consentimento for concedido ('granted'), exige ao menos um meio de contato
    IF v_clean_consent = 'granted' AND v_clean_phone IS NULL AND v_clean_email IS NULL THEN
        RAISE EXCEPTION 'Para autorizar contato de acolhimento, informe ao menos um telefone ou e-mail.' USING ERRCODE = 'MC400';
    END IF;

    -- Normalização de canal preferencial
    v_clean_channel := coalesce(lower(trim(p_channel_preference)), 'whatsapp');
    IF v_clean_channel NOT IN ('whatsapp', 'phone_call', 'email', 'none') THEN
        v_clean_channel := 'whatsapp';
    END IF;

    -- Se não autorizou contato, o canal é automaticamente 'none'
    IF v_clean_consent = 'denied' THEN
        v_clean_channel := 'none';
    END IF;

    -- Normalização de origem da visita
    v_clean_origin := coalesce(lower(trim(p_visit_origin)), 'sunday_service');
    IF v_clean_origin NOT IN ('sunday_service', 'weekday_service', 'life_group', 'event', 'referral', 'other') THEN
        v_clean_origin := 'sunday_service';
    END IF;

    -- 2. Resolução segura do executor (anti-spoofing)
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    -- 3. Validação RBAC estrita na igreja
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
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para cadastrar visitantes nesta igreja.' USING ERRCODE = 'MC403';
    END IF;

    -- 4. Locks transacionais contra concorrência por e-mail, telefone ou nome
    IF v_clean_email IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_email:' || p_church_id::text || ':' || v_clean_email));
    ELSIF v_clean_phone IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_phone:' || p_church_id::text || ':' || v_clean_phone));
    ELSE
        PERFORM pg_advisory_xact_lock(hashtext('church_name:' || p_church_id::text || ':' || lower(v_clean_name)));
    END IF;

    -- 5. Checagem de pessoa já existente e idempotência contra duplo clique recente (60s)
    IF v_clean_email IS NOT NULL OR v_clean_phone IS NOT NULL THEN
        SELECT p.id, p.full_name, p.situation, p.created_at
        INTO v_existing_person
        FROM public.people p
        WHERE p.church_id = p_church_id
          AND (
            (v_clean_email IS NOT NULL AND (lower(p.email) = v_clean_email OR p.email_normalized = public.normalize_identity_email(v_clean_email)))
            OR
            (v_clean_phone IS NOT NULL AND (p.phone = v_clean_phone OR p.phone_normalized = public.normalize_identity_phone(v_clean_phone)))
          )
        ORDER BY p.created_at DESC
        LIMIT 1;

        IF v_existing_person.id IS NOT NULL THEN
            -- Se criada nos últimos 60 segundos com o mesmo nome, trata como idempotente (duplo clique)
            IF v_existing_person.created_at > (now() - interval '60 seconds')
               AND lower(trim(v_existing_person.full_name)) = lower(v_clean_name) THEN
                v_person_id := v_existing_person.id;
                v_is_idempotent := true;
                v_is_existing := true;

                -- Obter consentimento recente se houver
                SELECT id INTO v_consent_id
                FROM public.person_contact_consents
                WHERE church_id = p_church_id AND person_id = v_person_id
                ORDER BY created_at DESC LIMIT 1;

                -- Obter próximo passo recente se houver
                SELECT id INTO v_next_step_id
                FROM public.next_steps
                WHERE church_id = p_church_id AND person_id = v_person_id AND status = 'pending'
                ORDER BY created_at DESC LIMIT 1;

                RETURN jsonb_build_object(
                    'success', true,
                    'person_id', v_person_id,
                    'consent_id', v_consent_id,
                    'consent_status', v_clean_consent,
                    'channel_preference', v_clean_channel,
                    'next_step_id', v_next_step_id,
                    'task_created', (v_next_step_id IS NOT NULL),
                    'is_existing_person', true,
                    'is_idempotent', true
                );
            END IF;

            -- Pessoa já existe na igreja: reutiliza o person_id sem duplicar
            v_person_id := v_existing_person.id;
            v_is_existing := true;
        END IF;
    END IF;

    -- 6. Inserir ou atualizar registro de pessoa
    IF v_person_id IS NULL THEN
        INSERT INTO public.people (
            church_id,
            full_name,
            preferred_name,
            email,
            phone,
            city,
            state,
            situation,
            origin,
            metadata,
            created_at,
            updated_at
        ) VALUES (
            p_church_id,
            v_clean_name,
            v_clean_pref_name,
            v_clean_email,
            v_clean_phone,
            trim(p_city),
            trim(p_state),
            'visitor',
            'visitor',
            jsonb_build_object(
                'registered_by', v_executor_id,
                'visit_origin', v_clean_origin,
                'origin_details', trim(p_origin_details)
            ),
            now(),
            now()
        )
        RETURNING id INTO v_person_id;
    ELSE
        -- Se a pessoa já existia e era 'visitor', atualiza dados complementares se fornecidos
        UPDATE public.people
        SET preferred_name = coalesce(v_clean_pref_name, preferred_name),
            city = coalesce(trim(p_city), city),
            state = coalesce(trim(p_state), state),
            updated_at = now()
        WHERE id = v_person_id;
    END IF;

    -- 7. Registrar formalmente o histórico de consentimento auditável
    INSERT INTO public.person_contact_consents (
        church_id,
        person_id,
        purpose,
        status,
        channel_preference,
        visit_origin,
        origin_details,
        granted_at,
        registered_by_auth_user_id,
        notes,
        metadata
    ) VALUES (
        p_church_id,
        v_person_id,
        'welcome_contact',
        v_clean_consent,
        v_clean_channel,
        v_clean_origin,
        trim(p_origin_details),
        now(),
        v_executor_id,
        trim(p_notes),
        jsonb_build_object(
            'has_phone', (v_clean_phone IS NOT NULL),
            'has_email', (v_clean_email IS NOT NULL),
            'ip_or_source', 'web_visitor_registration'
        )
    )
    RETURNING id INTO v_consent_id;

    -- 8. REGRA CRÍTICA P0: Criação condicional de Próximo Passo
    -- Apenas gera tarefa no next_steps se o consentimento for estritamente 'granted'
    -- E a pessoa NÃO for membro pré-existente
    IF v_clean_consent = 'granted' AND (v_existing_person.situation IS NULL OR v_existing_person.situation <> 'member') THEN
        -- Verificar se a pessoa já possui tarefa de primeiro acolhimento pendente
        SELECT id INTO v_existing_step_id
        FROM public.next_steps
        WHERE church_id = p_church_id
          AND person_id = v_person_id
          AND status IN ('pending', 'in_progress')
          AND (origin = 'visitor_welcome' OR title = 'Primeiro Contato com Visitante')
        LIMIT 1;

        IF v_existing_step_id IS NULL THEN
            INSERT INTO public.next_steps (
                church_id,
                person_id,
                title,
                description,
                reason,
                priority,
                origin,
                status,
                visibility,
                due_at,
                created_by_auth_user_id,
                metadata,
                created_at,
                updated_at,
                status_updated_at
            ) VALUES (
                p_church_id,
                v_person_id,
                'Primeiro Contato com Visitante',
                'Acolhimento e boas-vindas do visitante ' || v_clean_name || ' (' || coalesce(trim(p_origin_details), v_clean_origin) || '). Preferência: ' || v_clean_channel,
                'Primeiro contato de acolhimento pastoral autorizado em até 24 horas.',
                'high',
                'visitor_welcome',
                'pending',
                'public',
                now() + interval '24 hours', -- SLA de 24 horas corridas
                v_executor_id,
                jsonb_build_object(
                    'consent_id', v_consent_id,
                    'channel_preference', v_clean_channel,
                    'visit_origin', v_clean_origin,
                    'origin_details', trim(p_origin_details)
                ),
                now(),
                now(),
                now()
            )
            RETURNING id INTO v_next_step_id;
        ELSE
            v_next_step_id := v_existing_step_id;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'person_id', v_person_id,
        'consent_id', v_consent_id,
        'consent_status', v_clean_consent,
        'channel_preference', v_clean_channel,
        'next_step_id', v_next_step_id,
        'task_created', (v_next_step_id IS NOT NULL),
        'is_existing_person', v_is_existing,
        'is_idempotent', false
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PROCEDURE ATÔMICA: revoke_visitor_contact_consent
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_visitor_contact_consent(
    p_church_id UUID,
    p_person_id UUID,
    p_purpose TEXT DEFAULT 'welcome_contact',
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
    v_revoked_count INTEGER := 0;
    v_cancelled_tasks INTEGER := 0;
BEGIN
    -- 1. Resolução segura do executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    -- 2. Validação RBAC estrita na igreja
    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para revogar consentimento nesta igreja.' USING ERRCODE = 'MC403';
    END IF;

    -- 3. Revogar consentimentos ativos concedidos anteriormente para esta finalidade
    UPDATE public.person_contact_consents
    SET status = 'revoked',
        revoked_at = now(),
        revoked_by_auth_user_id = v_executor_id,
        notes = coalesce(notes || ' | Revogado: ' || trim(p_notes), trim(p_notes)),
        updated_at = now()
    WHERE church_id = p_church_id
      AND person_id = p_person_id
      AND purpose = coalesce(p_purpose, 'welcome_contact')
      AND status = 'granted';

    GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

    -- Se não havia consentimento 'granted', registra consentimento explícito 'revoked' para histórico
    IF v_revoked_count = 0 THEN
        INSERT INTO public.person_contact_consents (
            church_id,
            person_id,
            purpose,
            status,
            channel_preference,
            visit_origin,
            revoked_at,
            registered_by_auth_user_id,
            revoked_by_auth_user_id,
            notes
        ) VALUES (
            p_church_id,
            p_person_id,
            coalesce(p_purpose, 'welcome_contact'),
            'revoked',
            'none',
            'other',
            now(),
            v_executor_id,
            v_executor_id,
            coalesce('Revogação direta: ' || trim(p_notes), 'Consentimento revogado pelo titular.')
        );
        v_revoked_count := 1;
    END IF;

    -- 4. Cancelar tarefas de contato pendentes dependentes da autorização revogada
    UPDATE public.next_steps
    SET status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = 'Consentimento de contato revogado pelo titular/visitante.',
        cancelled_by_auth_user_id = v_executor_id,
        status_updated_at = now()
    WHERE church_id = p_church_id
      AND person_id = p_person_id
      AND status IN ('pending', 'in_progress')
      AND (
        origin = 'visitor_welcome'
        OR title = 'Primeiro Contato com Visitante'
        OR (metadata->>'consent_id') IS NOT NULL
      );

    GET DIAGNOSTICS v_cancelled_tasks = ROW_COUNT;

    RETURN jsonb_build_object(
        'success', true,
        'person_id', p_person_id,
        'revoked_count', v_revoked_count,
        'cancelled_tasks_count', v_cancelled_tasks
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. PRIVILÉGIOS E PERMISSÕES (EXECUTE MÍNIMO)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) TO authenticated, service_role;

COMMIT;
