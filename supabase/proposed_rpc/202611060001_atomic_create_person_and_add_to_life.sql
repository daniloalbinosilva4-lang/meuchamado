-- ==============================================================================
-- Proposta de RPC: 202611060001_atomic_create_person_and_add_to_life.sql
-- Módulo: Cadastro Atômico e Vinculação de Pessoa Diretamente ao Pequeno Grupo (Life)
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (ESTRITAMENTE LOCAL / NÃO APLICADO REMOTAMENTE)
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.create_person_and_add_to_life(
    p_life_id UUID,
    p_church_id UUID,
    p_full_name TEXT,
    p_preferred_name TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_situation TEXT DEFAULT 'active',
    p_role TEXT DEFAULT 'member',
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
    v_executor_person_id UUID;
    v_life_record RECORD;
    v_clean_email TEXT := NULL;
    v_clean_phone TEXT := NULL;
    v_clean_situation TEXT;
    v_clean_role TEXT;
    v_existing_person_id UUID;
    v_existing_person_name TEXT;
    v_existing_created_at TIMESTAMPTZ;
    v_existing_member_id UUID;
    v_new_person_id UUID;
    v_new_member_id UUID;
BEGIN
    -- 1. Validação de parâmetros obrigatórios
    IF p_life_id IS NULL OR p_church_id IS NULL OR p_full_name IS NULL OR trim(p_full_name) = '' THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para create_person_and_add_to_life.'
            USING ERRCODE = '22023';
    END IF;

    IF length(trim(p_full_name)) > 150 THEN
        RAISE EXCEPTION 'O nome não pode exceder 150 caracteres.'
            USING ERRCODE = '22000';
    END IF;

    IF p_preferred_name IS NOT NULL AND length(trim(p_preferred_name)) > 100 THEN
        RAISE EXCEPTION 'O nome preferido não pode exceder 100 caracteres.'
            USING ERRCODE = '22000';
    END IF;

    IF p_phone IS NOT NULL AND length(trim(p_phone)) > 30 THEN
        RAISE EXCEPTION 'O telefone não pode exceder 30 caracteres.'
            USING ERRCODE = '22000';
    END IF;

    IF p_phone IS NOT NULL AND trim(p_phone) <> '' THEN
        v_clean_phone := trim(p_phone);
    END IF;

    IF p_email IS NOT NULL AND trim(p_email) <> '' THEN
        v_clean_email := lower(trim(p_email));
        IF length(v_clean_email) > 255 OR v_clean_email !~ '^[a-zA-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$' THEN
            RAISE EXCEPTION 'Formato de e-mail inválido.'
                USING ERRCODE = '22000';
        END IF;
    END IF;

    -- Normalização e validação de situation
    IF p_situation IS NULL OR p_situation NOT IN ('active', 'visitor', 'member', 'inactive', 'archived') THEN
        v_clean_situation := 'active';
    ELSE
        v_clean_situation := p_situation;
    END IF;

    -- Normalização e validação de role
    IF p_role IS NULL OR p_role NOT IN ('member', 'co_leader', 'host') THEN
        v_clean_role := 'member';
    ELSE
        v_clean_role := p_role;
    END IF;

    -- 2. Resolução segura da identidade do executor (anti-spoofing)
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Validação RBAC estrita na igreja informada
    SELECT cm.role, cm.person_id INTO v_user_role, v_executor_person_id
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND coalesce(c.status, 'active') NOT IN ('suspended', 'inactive', 'archived')
    LIMIT 1;

    IF v_user_role IS NULL THEN
        RAISE EXCEPTION 'Permissão negada. Usuário não possui vínculo ativo com esta congregação.'
            USING ERRCODE = '42501';
    END IF;

    -- 4. Validação e Lock explícito do Pequeno Grupo (isolamento multi-tenant + concorrência)
    SELECT id, church_id, leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    -- Locks adicionais contra concorrência por e-mail ou telefone na mesma igreja
    IF v_clean_email IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_email:' || p_church_id::text || ':' || v_clean_email));
    END IF;
    IF v_clean_phone IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_phone:' || p_church_id::text || ':' || v_clean_phone));
    END IF;

    -- 5. Checagem de permissão sobre o Life específico para líderes
    IF v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        IF v_user_role = 'leader' THEN
            IF v_life_record.leader_person_id IS DISTINCT FROM v_executor_person_id
               AND v_life_record.co_leader_person_id IS DISTINCT FROM v_executor_person_id THEN
                RAISE EXCEPTION 'Você só pode cadastrar e adicionar pessoas aos seus próprios pequenos grupos.'
                    USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'Permissão negada para cadastrar pessoas neste grupo.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 6. Prevenção de duplicidade por e-mail na mesma igreja e recuperação idempotente
    IF v_clean_email IS NOT NULL THEN
        SELECT id, full_name, created_at INTO v_existing_person_id, v_existing_person_name, v_existing_created_at
        FROM public.people
        WHERE church_id = p_church_id
          AND (
            lower(email) = v_clean_email
            OR email_normalized = public.normalize_identity_email(v_clean_email)
          )
        LIMIT 1;

        IF FOUND THEN
            -- Verifica se já está vinculado a este mesmo grupo
            SELECT id INTO v_existing_member_id
            FROM public.life_members
            WHERE life_id = p_life_id AND person_id = v_existing_person_id;

            IF FOUND THEN
                -- Se foi criado recentemente (últimos 60 segundos), trata como duplo clique idempotente
                IF v_existing_created_at > (now() - interval '60 seconds') THEN
                    RETURN jsonb_build_object(
                        'success', true,
                        'person_id', v_existing_person_id,
                        'member_id', v_existing_member_id,
                        'full_name', trim(p_full_name),
                        'email', v_clean_email,
                        'phone', v_clean_phone,
                        'situation', v_clean_situation,
                        'role', v_clean_role,
                        'is_idempotent', true
                    );
                END IF;

                RAISE EXCEPTION 'A pessoa % já está cadastrada e participa deste Pequeno Grupo.', v_existing_person_name
                    USING ERRCODE = '23505';
            ELSE
                RAISE EXCEPTION 'Já existe uma pessoa cadastrada com o e-mail % nesta congregação. Localize-a na opção "Pessoa Existente".', v_clean_email
                    USING ERRCODE = '23505';
            END IF;
        END IF;
    END IF;

    -- 7. Proteção anti-dupla submissão recente por telefone ou nome na janela de 60 segundos
    IF v_clean_phone IS NOT NULL THEN
        SELECT id, created_at INTO v_existing_person_id, v_existing_created_at
        FROM public.people
        WHERE church_id = p_church_id
          AND lower(trim(full_name)) = lower(trim(p_full_name))
          AND (
            phone = v_clean_phone
            OR phone_normalized = public.normalize_identity_phone(v_clean_phone)
          )
          AND created_at > (now() - interval '60 seconds')
        LIMIT 1;

        IF FOUND THEN
            SELECT id INTO v_existing_member_id
            FROM public.life_members
            WHERE life_id = p_life_id AND person_id = v_existing_person_id;

            IF FOUND THEN
                RETURN jsonb_build_object(
                    'success', true,
                    'person_id', v_existing_person_id,
                    'member_id', v_existing_member_id,
                    'full_name', trim(p_full_name),
                    'email', v_clean_email,
                    'phone', v_clean_phone,
                    'situation', v_clean_situation,
                    'role', v_clean_role,
                    'is_idempotent', true
                );
            END IF;
        END IF;
    ELSIF v_clean_email IS NULL AND v_clean_phone IS NULL THEN
        -- Caso sem e-mail e sem telefone: previne duplo clique com mesmo nome nos últimos 60 segundos
        SELECT id, created_at INTO v_existing_person_id, v_existing_created_at
        FROM public.people
        WHERE church_id = p_church_id
          AND lower(trim(full_name)) = lower(trim(p_full_name))
          AND email IS NULL
          AND phone IS NULL
          AND origin = 'life'
          AND created_at > (now() - interval '60 seconds')
        LIMIT 1;

        IF FOUND THEN
            SELECT id INTO v_existing_member_id
            FROM public.life_members
            WHERE life_id = p_life_id AND person_id = v_existing_person_id;

            IF FOUND THEN
                RETURN jsonb_build_object(
                    'success', true,
                    'person_id', v_existing_person_id,
                    'member_id', v_existing_member_id,
                    'full_name', trim(p_full_name),
                    'email', v_clean_email,
                    'phone', v_clean_phone,
                    'situation', v_clean_situation,
                    'role', v_clean_role,
                    'is_idempotent', true
                );
            END IF;
        END IF;
    END IF;

    -- 8. Inserção Atômica em public.people
    INSERT INTO public.people (
        church_id,
        full_name,
        preferred_name,
        email,
        phone,
        situation,
        origin,
        metadata,
        created_at,
        updated_at
    ) VALUES (
        p_church_id,
        trim(p_full_name),
        nullif(trim(p_preferred_name), ''),
        v_clean_email,
        v_clean_phone,
        v_clean_situation,
        'life',
        jsonb_build_object(
            'created_via', 'life_detail_modal',
            'life_id', p_life_id,
            'created_by_role', v_user_role
        ),
        now(),
        now()
    )
    RETURNING id INTO v_new_person_id;

    -- 9. Inserção Atômica em public.life_members
    INSERT INTO public.life_members (
        life_id,
        person_id,
        role,
        joined_at
    ) VALUES (
        p_life_id,
        v_new_person_id,
        v_clean_role,
        now()
    )
    RETURNING id INTO v_new_member_id;

    -- 10. Atualização do titular de auxiliar caso aplicável
    IF v_clean_role = 'co_leader' AND v_life_record.co_leader_person_id IS NULL THEN
        UPDATE public.lifes
        SET co_leader_person_id = v_new_person_id,
            updated_at = now()
        WHERE id = p_life_id;
    END IF;

    -- 11. Retorno estruturado de sucesso
    RETURN jsonb_build_object(
        'success', true,
        'person_id', v_new_person_id,
        'member_id', v_new_member_id,
        'full_name', trim(p_full_name),
        'email', v_clean_email,
        'phone', v_clean_phone,
        'situation', v_clean_situation,
        'role', v_clean_role,
        'is_atomic', true
    );
END;
$$;

-- Permissões mínimas necessárias
REVOKE ALL ON FUNCTION public.create_person_and_add_to_life(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_person_and_add_to_life(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_person_and_add_to_life(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated, service_role;

COMMENT ON FUNCTION public.create_person_and_add_to_life(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) IS
'Cadastra atomicamente uma pessoa em public.people e a vincula a public.life_members com isolamento multi-tenant, row-level lock e RBAC estrito.';

COMMIT;
