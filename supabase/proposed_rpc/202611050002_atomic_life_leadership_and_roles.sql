-- ==============================================================================
-- Proposta de RPC: 202611050002_atomic_life_leadership_and_roles.sql
-- Módulo: Gestão Transacional de Liderança, Auxiliares e Papéis em Lifes
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (APLICAÇÃO STAGING AUTORIZADA NO PACOTE 75.72.5)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Procedure: public.set_life_leader
-- Transação atômica em PostgreSQL com row-level lock (FOR UPDATE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_life_leader(
    p_life_id UUID,
    p_leader_person_id UUID,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_person_record RECORD;
    v_previous_leader_id UUID;
    v_user_role TEXT;
BEGIN
    -- 1. Validação de parâmetros obrigatórios
    IF p_life_id IS NULL OR p_leader_person_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_leader.'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Resolução segura da identidade do executor (proteção contra spoofing)
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Validação RBAC estrita no banco: apenas pastores, administradores e owners
    SELECT role INTO v_user_role
    FROM public.church_memberships
    WHERE auth_user_id = v_executor_id
      AND church_id = p_church_id
      AND status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        RAISE EXCEPTION 'Permissão negada. Apenas administradores e pastores podem definir o líder do grupo.'
            USING ERRCODE = '42501';
    END IF;

    -- 4. Lock explícito na linha do grupo para evitar concorrência e race conditions
    SELECT id, church_id, leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 5. Validação da pessoa na congregação (isolamento multi-tenant)
    SELECT id, church_id, situation, full_name
    INTO v_person_record
    FROM public.people
    WHERE id = p_leader_person_id AND church_id = p_church_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pessoa não encontrada na congregação informada.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_person_record.situation = 'archived' THEN
        RAISE EXCEPTION 'A pessoa selecionada está arquivada e não pode ser definida como líder.'
            USING ERRCODE = '22000';
    END IF;

    v_previous_leader_id := v_life_record.leader_person_id;

    -- 6. Atualiza lifes.leader_person_id (fonte canônica de liderança)
    UPDATE public.lifes
    SET leader_person_id = p_leader_person_id,
        updated_at = now()
    WHERE id = p_life_id;

    -- 7. Se o novo líder constava como co_leader (auxiliar), limpa o campo titular
    IF v_life_record.co_leader_person_id = p_leader_person_id THEN
        UPDATE public.lifes
        SET co_leader_person_id = NULL,
            updated_at = now()
        WHERE id = p_life_id;
    END IF;

    -- 8. Se havia líder anterior diferente, rebaixa para participante comum ('member')
    IF v_previous_leader_id IS NOT NULL AND v_previous_leader_id <> p_leader_person_id THEN
        UPDATE public.life_members
        SET role = 'member'
        WHERE life_id = p_life_id AND person_id = v_previous_leader_id;
    END IF;

    -- 9. Assegura que o novo líder está registrado com role = 'leader'
    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_leader_person_id, 'leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'leader';

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'leader_person_id', p_leader_person_id,
        'previous_leader_person_id', v_previous_leader_id
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Procedure: public.set_life_auxiliary
-- Transação atômica em PostgreSQL para atribuição de Auxiliar
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_life_auxiliary(
    p_life_id UUID,
    p_person_id UUID,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_person_record RECORD;
    v_user_role TEXT;
    v_executor_person_id UUID;
    v_is_assigned_leader BOOLEAN := false;
BEGIN
    -- 1. Validação de parâmetros obrigatórios
    IF p_life_id IS NULL OR p_person_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_auxiliary.'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Resolução segura do usuário executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Lock explícito na linha do grupo
    SELECT id, church_id, leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 4. Validação RBAC: Gestores globais ou líder responsável deste grupo
    SELECT cm.role, cm.person_id INTO v_user_role, v_executor_person_id
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL THEN
        RAISE EXCEPTION 'Usuário sem vínculo ativo nesta congregação.'
            USING ERRCODE = '42501';
    END IF;

    IF v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        IF v_user_role = 'leader' THEN
            IF v_executor_person_id IS NOT NULL AND (
                (v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = v_executor_person_id) OR
                (v_life_record.co_leader_person_id IS NOT NULL AND v_life_record.co_leader_person_id = v_executor_person_id)
            ) THEN
                v_is_assigned_leader := true;
            END IF;

            IF NOT v_is_assigned_leader THEN
                RAISE EXCEPTION 'Você só pode gerenciar auxiliares dos seus próprios pequenos grupos.'
                    USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'Permissão negada para definir auxiliar do grupo.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 5. Validação da pessoa na congregação
    SELECT id, church_id, situation, full_name
    INTO v_person_record
    FROM public.people
    WHERE id = p_person_id AND church_id = p_church_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pessoa não encontrada na congregação informada.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_person_record.situation = 'archived' THEN
        RAISE EXCEPTION 'A pessoa selecionada está arquivada e não pode ser definida como auxiliar.'
            USING ERRCODE = '22000';
    END IF;

    -- 6. Bloqueia atribuir o próprio líder principal como auxiliar dele mesmo
    IF v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = p_person_id THEN
        RAISE EXCEPTION 'Esta pessoa já é o líder principal deste Pequeno Grupo.'
            USING ERRCODE = '22000';
    END IF;

    -- 7. Insere ou atualiza vínculo em life_members com role = 'co_leader'
    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_person_id, 'co_leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'co_leader';

    -- 8. Atualiza lifes.co_leader_person_id
    UPDATE public.lifes
    SET co_leader_person_id = p_person_id,
        updated_at = now()
    WHERE id = p_life_id;

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'co_leader_person_id', p_person_id
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. Procedure: public.update_life_member_role
-- Transação atômica em PostgreSQL para alteração de papéis em life_members
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_life_member_role(
    p_life_id UUID,
    p_member_id UUID,
    p_target_role TEXT,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_member_record RECORD;
    v_user_role TEXT;
    v_executor_person_id UUID;
    v_is_assigned_leader BOOLEAN := false;
BEGIN
    -- 1. Validação de parâmetros obrigatórios
    IF p_life_id IS NULL OR p_member_id IS NULL OR p_target_role IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para update_life_member_role.'
            USING ERRCODE = '22023';
    END IF;

    IF p_target_role NOT IN ('co_leader', 'host', 'member') THEN
        RAISE EXCEPTION 'Função inválida. Escolha entre Auxiliar, Anfitrião ou Participante.'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Resolução segura do executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Lock explícito na linha do grupo
    SELECT id, church_id, leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 4. Validação RBAC
    SELECT cm.role, cm.person_id INTO v_user_role, v_executor_person_id
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL THEN
        RAISE EXCEPTION 'Usuário sem vínculo ativo nesta congregação.'
            USING ERRCODE = '42501';
    END IF;

    IF v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        IF v_user_role = 'leader' THEN
            IF v_executor_person_id IS NOT NULL AND (
                (v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = v_executor_person_id) OR
                (v_life_record.co_leader_person_id IS NOT NULL AND v_life_record.co_leader_person_id = v_executor_person_id)
            ) THEN
                v_is_assigned_leader := true;
            END IF;

            IF NOT v_is_assigned_leader THEN
                RAISE EXCEPTION 'Você só pode alterar funções em pequenos grupos sob sua responsabilidade.'
                    USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'Permissão negada para alterar funções de participantes neste grupo.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 5. Busca o membro no grupo
    SELECT id, life_id, person_id, role
    INTO v_member_record
    FROM public.life_members
    WHERE id = p_member_id AND life_id = p_life_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Participante não encontrado neste grupo.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 6. Bloqueia alteração direta do líder titular (exige procedimento set_life_leader)
    IF v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = v_member_record.person_id THEN
        RAISE EXCEPTION 'O líder principal não pode ter sua função alterada diretamente. Substitua a liderança do grupo primeiro.'
            USING ERRCODE = '22000';
    END IF;

    -- 7. Atualiza o papel em life_members
    UPDATE public.life_members
    SET role = p_target_role
    WHERE id = p_member_id;

    -- 8. Mantém lifes.co_leader_person_id sincronizado
    IF v_member_record.role = 'co_leader' AND p_target_role <> 'co_leader' THEN
        IF v_life_record.co_leader_person_id = v_member_record.person_id THEN
            UPDATE public.lifes
            SET co_leader_person_id = NULL,
                updated_at = now()
            WHERE id = p_life_id;
        END IF;
    ELSIF p_target_role = 'co_leader' THEN
        UPDATE public.lifes
        SET co_leader_person_id = v_member_record.person_id,
            updated_at = now()
        WHERE id = p_life_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'member_id', p_member_id,
        'role', p_target_role
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. Permissões de Execução (Princípio do Menor Privilégio)
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) TO service_role;

COMMIT;
