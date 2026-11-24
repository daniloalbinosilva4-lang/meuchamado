-- ==============================================================================
-- MIGRAÇÃO: 202611210004_visitor_visibility_and_caregiver_responsibles.sql
-- OBJETIVO:
--   1. Permitir que papéis de recepção ('leader', 'volunteer') visualizem
--      visitantes (situation = 'visitor') da própria igreja via RLS.
--   2. Permitir que Cuidadores de Referência aprovados (caregiver_profiles
--      status = 'approved') sejam designados como responsáveis em next_steps
--      (trigger validate_next_step_responsible_membership e RPC escalate_welcome_next_step),
--      sem alterar people.primary_leader_id.
--   3. Corrigir register_visitor_with_consent para ignorar cadastros arquivados
--      na busca por contato e nunca reutilizar silenciosamente uma pessoa com
--      outro nome/situação fingindo ter criado o novo visitante.
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. RLS SELECT PARA RECEPÇÃO DE VISITANTES ('leader', 'volunteer')
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS people_select_visitors_reception_roles ON public.people;
CREATE POLICY people_select_visitors_reception_roles ON public.people
    FOR SELECT
    TO authenticated
    USING (
        situation = 'visitor'
        AND public.has_church_role(church_id, ARRAY['leader'::text, 'volunteer'::text])
    );

-- -----------------------------------------------------------------------------
-- 2. TRIGGER DE RESPONSÁVEL EM next_steps INCLUINDO CUIDADORES APROVADOS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_next_step_responsible_membership()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.responsible_person_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.church_memberships cm
        WHERE cm.church_id = NEW.church_id
          AND cm.person_id = NEW.responsible_person_id
          AND cm.status = 'active'
          AND cm.role IN (
            'owner',
            'administrator',
            'pastor',
            'leader',
            'discipler',
            'cell_leader'
          )
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.caregiver_profiles cp
        JOIN public.people p ON p.id = cp.person_id
        WHERE cp.church_id = NEW.church_id
          AND cp.person_id = NEW.responsible_person_id
          AND cp.status = 'approved'
          AND p.church_id = NEW.church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION
            'O responsável selecionado não é um líder interno ativo ou cuidador aprovado desta igreja.';
    END IF;

    RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC escalate_welcome_next_step ACEITANDO CUIDADORES APROVADOS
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

    -- Validar líder interno ativo OU cuidador aprovado da mesma igreja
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
        SELECT p.full_name INTO v_responsible_name
        FROM public.caregiver_profiles cp
        JOIN public.people p ON p.id = cp.person_id
        WHERE cp.church_id = p_church_id
          AND cp.person_id = p_new_responsible_person_id
          AND cp.status = 'approved'
          AND p.church_id = p_church_id
          AND p.situation <> 'archived'
        LIMIT 1;
    END IF;

    IF v_responsible_name IS NULL THEN
        RAISE EXCEPTION 'O responsável selecionado não é um líder interno ativo ou cuidador aprovado nesta igreja.' USING ERRCODE = 'MC400';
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
-- 4. RPC register_visitor_with_consent SEM SILENCIAR DUPLICIDADE / ARQUIVADOS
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
    v_existing_step_id UUID;
BEGIN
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

    v_clean_consent := coalesce(lower(trim(p_consent_status)), 'denied');
    IF v_clean_consent NOT IN ('granted', 'denied') THEN
        RAISE EXCEPTION 'Status de consentimento inválido: deve ser "granted" ou "denied".' USING ERRCODE = 'MC400';
    END IF;

    IF v_clean_consent = 'granted' AND v_clean_phone IS NULL AND v_clean_email IS NULL THEN
        RAISE EXCEPTION 'Para autorizar contato de acolhimento, informe ao menos um telefone ou e-mail.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_channel := coalesce(lower(trim(p_channel_preference)), 'whatsapp');
    IF v_clean_channel NOT IN ('whatsapp', 'phone_call', 'email', 'none') THEN
        v_clean_channel := 'whatsapp';
    END IF;
    IF v_clean_consent = 'denied' THEN
        v_clean_channel := 'none';
    END IF;

    v_clean_origin := coalesce(lower(trim(p_visit_origin)), 'sunday_service');
    IF v_clean_origin NOT IN ('sunday_service', 'weekday_service', 'life_group', 'event', 'referral', 'other') THEN
        v_clean_origin := 'sunday_service';
    END IF;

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

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para cadastrar visitantes nesta igreja.' USING ERRCODE = 'MC403';
    END IF;

    IF v_clean_email IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_email:' || p_church_id::text || ':' || v_clean_email));
    ELSIF v_clean_phone IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_phone:' || p_church_id::text || ':' || v_clean_phone));
    ELSE
        PERFORM pg_advisory_xact_lock(hashtext('church_name:' || p_church_id::text || ':' || lower(v_clean_name)));
    END IF;

    IF v_clean_email IS NOT NULL OR v_clean_phone IS NOT NULL THEN
        SELECT p.id, p.full_name, p.situation, p.created_at
        INTO v_existing_person
        FROM public.people p
        WHERE p.church_id = p_church_id
          AND p.situation <> 'archived'
          AND (
            (v_clean_email IS NOT NULL AND (lower(p.email) = v_clean_email OR p.email_normalized = public.normalize_identity_email(v_clean_email)))
            OR
            (v_clean_phone IS NOT NULL AND (p.phone = v_clean_phone OR p.phone_normalized = public.normalize_identity_phone(v_clean_phone)))
          )
        ORDER BY p.created_at DESC
        LIMIT 1;

        IF v_existing_person.id IS NOT NULL THEN
            IF v_existing_person.created_at > (now() - interval '60 seconds')
               AND lower(trim(v_existing_person.full_name)) = lower(v_clean_name) THEN
                v_person_id := v_existing_person.id;

                SELECT id INTO v_consent_id
                FROM public.person_contact_consents
                WHERE church_id = p_church_id AND person_id = v_person_id
                ORDER BY created_at DESC LIMIT 1;

                SELECT id INTO v_next_step_id
                FROM public.next_steps
                WHERE church_id = p_church_id AND person_id = v_person_id AND status IN ('pending', 'in_progress')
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

            -- Se o contato já pertence a outra pessoa (nome diferente ou não visitante), impedir criação silenciosa enganosa
            IF lower(trim(v_existing_person.full_name)) <> lower(v_clean_name)
               OR v_existing_person.situation <> 'visitor' THEN
                RAISE EXCEPTION 'Já existe um cadastro ativo nesta igreja (%) com este telefone ou e-mail.', v_existing_person.full_name
                    USING ERRCODE = 'MC409';
            END IF;

            v_person_id := v_existing_person.id;
            v_is_existing := true;
        END IF;
    END IF;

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
        UPDATE public.people
        SET preferred_name = coalesce(v_clean_pref_name, preferred_name),
            city = coalesce(trim(p_city), city),
            state = coalesce(trim(p_state), state),
            updated_at = now()
        WHERE id = v_person_id;
    END IF;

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

    IF v_clean_consent = 'granted' THEN
        SELECT id INTO v_existing_step_id
        FROM public.next_steps
        WHERE church_id = p_church_id
          AND person_id = v_person_id
          AND status IN ('pending', 'in_progress')
          AND (
            title = 'Primeiro Contato com Visitante'
            OR (origin = 'module' AND (metadata->>'module') = 'visitors')
            OR (origin = 'visitor_welcome')
          )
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
                'module',
                'pending',
                'pastoral',
                now() + interval '24 hours',
                v_executor_id,
                jsonb_build_object(
                    'source', 'visitor_reception',
                    'module', 'visitors',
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

REVOKE ALL ON FUNCTION public.escalate_welcome_next_step(UUID, UUID, UUID, TEXT, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.escalate_welcome_next_step(UUID, UUID, UUID, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.escalate_welcome_next_step(UUID, UUID, UUID, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated, service_role;

COMMIT;
