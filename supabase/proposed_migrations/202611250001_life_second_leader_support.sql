-- ==============================================================================
-- MIGRAÇÃO: 202611250001_life_second_leader_support.sql
-- OBJETIVO:
--   1. Suportar até 2 líderes por Pequeno Grupo (ex.: casal / coliderança) via
--      coluna idempotente public.lifes.secondary_leader_person_id + índice.
--   2. Criar RPC atômica public.set_life_secondary_leader(life_id, person_id, church_id, performed_by)
--      permitindo definir, substituir ou remover (NULL) o 2º líder com isolamento por church_id.
--   3. Atualizar set_life_leader, set_life_auxiliary e update_life_member_role para
--      manter consistência entre leader_person_id, secondary_leader_person_id, co_leader_person_id
--      e life_members.role.
-- ==============================================================================

BEGIN;

ALTER TABLE public.lifes
    ADD COLUMN IF NOT EXISTS secondary_leader_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_lifes_secondary_leader_id
    ON public.lifes(secondary_leader_person_id);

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
    IF p_life_id IS NULL OR p_leader_person_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_leader.'
            USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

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

    SELECT id, church_id, leader_person_id, secondary_leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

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

    UPDATE public.lifes
    SET leader_person_id = p_leader_person_id,
        secondary_leader_person_id = CASE
            WHEN secondary_leader_person_id = p_leader_person_id THEN NULL
            ELSE secondary_leader_person_id
        END,
        co_leader_person_id = CASE
            WHEN co_leader_person_id = p_leader_person_id THEN NULL
            ELSE co_leader_person_id
        END,
        updated_at = now()
    WHERE id = p_life_id;

    IF v_previous_leader_id IS NOT NULL
       AND v_previous_leader_id <> p_leader_person_id
       AND v_previous_leader_id IS DISTINCT FROM v_life_record.secondary_leader_person_id THEN
        UPDATE public.life_members
        SET role = 'member'
        WHERE life_id = p_life_id AND person_id = v_previous_leader_id;
    END IF;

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

CREATE OR REPLACE FUNCTION public.set_life_secondary_leader(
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
    v_previous_secondary_id UUID;
    v_user_role TEXT;
BEGIN
    IF p_life_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_secondary_leader.'
            USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_user_role
    FROM public.church_memberships
    WHERE auth_user_id = v_executor_id
      AND church_id = p_church_id
      AND status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        RAISE EXCEPTION 'Permissão negada. Apenas administradores e pastores podem definir o 2º líder do grupo.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id, church_id, leader_person_id, secondary_leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    v_previous_secondary_id := v_life_record.secondary_leader_person_id;

    -- Remoção do 2º líder quando p_leader_person_id IS NULL
    IF p_leader_person_id IS NULL THEN
        UPDATE public.lifes
        SET secondary_leader_person_id = NULL,
            updated_at = now()
        WHERE id = p_life_id;

        IF v_previous_secondary_id IS NOT NULL
           AND v_previous_secondary_id IS DISTINCT FROM v_life_record.leader_person_id THEN
            UPDATE public.life_members
            SET role = 'member'
            WHERE life_id = p_life_id AND person_id = v_previous_secondary_id;
        END IF;

        RETURN jsonb_build_object(
            'success', true,
            'life_id', p_life_id,
            'secondary_leader_person_id', NULL,
            'previous_secondary_leader_person_id', v_previous_secondary_id
        );
    END IF;

    IF v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = p_leader_person_id THEN
        RAISE EXCEPTION 'Esta pessoa já é o 1º líder deste Pequeno Grupo.'
            USING ERRCODE = '22000';
    END IF;

    SELECT id, church_id, situation, full_name
    INTO v_person_record
    FROM public.people
    WHERE id = p_leader_person_id AND church_id = p_church_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pessoa não encontrada na congregação informada.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_person_record.situation = 'archived' THEN
        RAISE EXCEPTION 'A pessoa selecionada está arquivada e não pode ser definida como 2º líder.'
            USING ERRCODE = '22000';
    END IF;

    UPDATE public.lifes
    SET secondary_leader_person_id = p_leader_person_id,
        co_leader_person_id = CASE
            WHEN co_leader_person_id = p_leader_person_id THEN NULL
            ELSE co_leader_person_id
        END,
        updated_at = now()
    WHERE id = p_life_id;

    IF v_previous_secondary_id IS NOT NULL
       AND v_previous_secondary_id <> p_leader_person_id
       AND v_previous_secondary_id IS DISTINCT FROM v_life_record.leader_person_id THEN
        UPDATE public.life_members
        SET role = 'member'
        WHERE life_id = p_life_id AND person_id = v_previous_secondary_id;
    END IF;

    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_leader_person_id, 'leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'leader';

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'secondary_leader_person_id', p_leader_person_id,
        'previous_secondary_leader_person_id', v_previous_secondary_id
    );
END;
$$;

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
    IF p_life_id IS NULL OR p_person_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_auxiliary.'
            USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id, church_id, leader_person_id, secondary_leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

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
                v_life_record.leader_person_id = v_executor_person_id OR
                v_life_record.secondary_leader_person_id = v_executor_person_id OR
                v_life_record.co_leader_person_id = v_executor_person_id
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

    IF (v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = p_person_id)
       OR (v_life_record.secondary_leader_person_id IS NOT NULL AND v_life_record.secondary_leader_person_id = p_person_id) THEN
        RAISE EXCEPTION 'Esta pessoa já é líder deste Pequeno Grupo.'
            USING ERRCODE = '22000';
    END IF;

    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_person_id, 'co_leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'co_leader';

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
    IF p_life_id IS NULL OR p_member_id IS NULL OR p_target_role IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para update_life_member_role.'
            USING ERRCODE = '22023';
    END IF;

    IF p_target_role NOT IN ('co_leader', 'host', 'member') THEN
        RAISE EXCEPTION 'Função inválida. Escolha entre Auxiliar, Anfitrião ou Participante.'
            USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id, church_id, leader_person_id, secondary_leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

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
                v_life_record.leader_person_id = v_executor_person_id OR
                v_life_record.secondary_leader_person_id = v_executor_person_id OR
                v_life_record.co_leader_person_id = v_executor_person_id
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

    SELECT id, life_id, person_id, role
    INTO v_member_record
    FROM public.life_members
    WHERE id = p_member_id AND life_id = p_life_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Participante não encontrado neste grupo.'
            USING ERRCODE = 'P0002';
    END IF;

    IF (v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = v_member_record.person_id)
       OR (v_life_record.secondary_leader_person_id IS NOT NULL AND v_life_record.secondary_leader_person_id = v_member_record.person_id) THEN
        RAISE EXCEPTION 'Os líderes do grupo não podem ter sua função alterada diretamente. Substitua ou remova a liderança primeiro.'
            USING ERRCODE = '22000';
    END IF;

    UPDATE public.life_members
    SET role = p_target_role
    WHERE id = p_member_id;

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

REVOKE ALL ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_life_secondary_leader(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_secondary_leader(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_secondary_leader(UUID, UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) TO anon;
GRANT EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
