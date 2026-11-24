-- ==============================================================================
-- MIGRAÇÃO: 202611210002_caregiver_profiles_and_assignments.sql
-- PACOTE 75.74.3 — CUIDADOR DE REFERÊNCIA (APROVAÇÃO, VÍNCULO RESTRITO E PAINEL)
-- Objetivo:
--   1. Criar public.caregiver_profiles e public.person_caregiver_assignments
--      com RLS estrito por church_id e isolamento de sigilo pastoral.
--   2. Garantir no máximo 1 vínculo 'active' por (church_id, person_id),
--      preservando histórico de substituições ('transferred' / 'ended').
--   3. Criar RPCs SECURITY DEFINER para aprovar/gerir cuidadores, designar
--      cuidador aprovado (sem tocar em people.primary_leader_id) e solicitar
--      encaminhamento pastoral ao supervisor/pastor.
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. PERFIS DE CUIDADORES DE REFERÊNCIA
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.caregiver_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    approved_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    supervisor_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    training_notes TEXT,
    max_care_load INTEGER NOT NULL DEFAULT 5,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT caregiver_profiles_status_check
        CHECK (status IN ('pending', 'approved', 'suspended', 'revoked')),
    CONSTRAINT caregiver_profiles_max_load_check
        CHECK (max_care_load >= 1 AND max_care_load <= 50),
    CONSTRAINT uq_caregiver_profiles_church_person
        UNIQUE (church_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_caregiver_profiles_church_status
    ON public.caregiver_profiles (church_id, status);

ALTER TABLE public.caregiver_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS caregiver_profiles_select_policy ON public.caregiver_profiles;
CREATE POLICY caregiver_profiles_select_policy ON public.caregiver_profiles
    FOR SELECT
    TO authenticated
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND (
                cm.role IN ('owner', 'administrator', 'pastor', 'leader')
                OR cm.person_id = caregiver_profiles.person_id
              )
        )
    );

DROP POLICY IF EXISTS caregiver_profiles_insert_policy ON public.caregiver_profiles;
CREATE POLICY caregiver_profiles_insert_policy ON public.caregiver_profiles
    FOR INSERT
    TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS caregiver_profiles_update_policy ON public.caregiver_profiles;
CREATE POLICY caregiver_profiles_update_policy ON public.caregiver_profiles
    FOR UPDATE
    TO authenticated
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
-- 2. VÍNCULOS DE PESSOAS COM CUIDADOR DE REFERÊNCIA
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.person_caregiver_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    caregiver_profile_id UUID NOT NULL REFERENCES public.caregiver_profiles(id) ON DELETE RESTRICT,
    supervisor_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ,
    handoff_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT person_caregiver_assignments_status_check
        CHECK (status IN ('active', 'transferred', 'ended')),
    CONSTRAINT person_caregiver_assignments_period_check
        CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- No máximo 1 vínculo ativo por pessoa na igreja
CREATE UNIQUE INDEX IF NOT EXISTS uq_person_caregiver_active_assignment
    ON public.person_caregiver_assignments (church_id, person_id)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_person_caregiver_assignments_caregiver
    ON public.person_caregiver_assignments (church_id, caregiver_profile_id, status);

ALTER TABLE public.person_caregiver_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS person_caregiver_assignments_select_policy ON public.person_caregiver_assignments;
CREATE POLICY person_caregiver_assignments_select_policy ON public.person_caregiver_assignments
    FOR SELECT
    TO authenticated
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
        OR (
            status = 'active'
            AND EXISTS (
                SELECT 1
                FROM public.caregiver_profiles cp
                JOIN public.church_memberships cm
                  ON cm.church_id = cp.church_id
                 AND cm.person_id = cp.person_id
                WHERE cp.id = person_caregiver_assignments.caregiver_profile_id
                  AND cp.church_id = person_caregiver_assignments.church_id
                  AND cp.status = 'approved'
                  AND cm.auth_user_id = auth.uid()
                  AND cm.status = 'active'
                  AND cm.accepted_at IS NOT NULL
            )
        )
    );

DROP POLICY IF EXISTS person_caregiver_assignments_insert_policy ON public.person_caregiver_assignments;
CREATE POLICY person_caregiver_assignments_insert_policy ON public.person_caregiver_assignments
    FOR INSERT
    TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS person_caregiver_assignments_update_policy ON public.person_caregiver_assignments;
CREATE POLICY person_caregiver_assignments_update_policy ON public.person_caregiver_assignments
    FOR UPDATE
    TO authenticated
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
-- 3. RPC ATÔMICA: upsert_caregiver_profile
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_caregiver_profile(
    p_church_id UUID,
    p_person_id UUID,
    p_status TEXT DEFAULT 'approved',
    p_supervisor_person_id UUID DEFAULT NULL,
    p_training_notes TEXT DEFAULT NULL,
    p_max_care_load INTEGER DEFAULT 5,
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
    v_clean_status TEXT;
    v_profile_id UUID;
    v_load INTEGER;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja e pessoa são obrigatórias.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_status := lower(trim(coalesce(p_status, 'approved')));
    IF v_clean_status NOT IN ('pending', 'approved', 'suspended', 'revoked') THEN
        RAISE EXCEPTION 'Status de cuidador inválido.' USING ERRCODE = 'MC400';
    END IF;

    v_load := coalesce(p_max_care_load, 5);
    IF v_load < 1 OR v_load > 50 THEN
        RAISE EXCEPTION 'Carga máxima deve estar entre 1 e 50 pessoas.' USING ERRCODE = 'MC400';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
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
      AND coalesce(c.status, 'active') NOT IN ('suspended', 'inactive', 'archived')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: apenas liderança/pastores podem gerir cuidadores.' USING ERRCODE = 'MC403';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = p_person_id AND p.church_id = p_church_id AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Pessoa selecionada não pertence à igreja ou está arquivada.' USING ERRCODE = 'MC404';
    END IF;

    IF p_supervisor_person_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.people s
        WHERE s.id = p_supervisor_person_id AND s.church_id = p_church_id AND s.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Supervisor informado não pertence à mesma igreja.' USING ERRCODE = 'MC400';
    END IF;

    INSERT INTO public.caregiver_profiles (
        church_id,
        person_id,
        status,
        approved_by_user_id,
        approved_at,
        supervisor_person_id,
        training_notes,
        max_care_load,
        updated_at
    ) VALUES (
        p_church_id,
        p_person_id,
        v_clean_status,
        CASE WHEN v_clean_status = 'approved' THEN v_executor_id ELSE NULL END,
        CASE WHEN v_clean_status = 'approved' THEN now() ELSE NULL END,
        p_supervisor_person_id,
        nullif(trim(coalesce(p_training_notes, '')), ''),
        v_load,
        now()
    )
    ON CONFLICT (church_id, person_id) DO UPDATE SET
        status = EXCLUDED.status,
        approved_by_user_id = CASE
            WHEN EXCLUDED.status = 'approved' THEN v_executor_id
            ELSE caregiver_profiles.approved_by_user_id
        END,
        approved_at = CASE
            WHEN EXCLUDED.status = 'approved' THEN coalesce(caregiver_profiles.approved_at, now())
            ELSE caregiver_profiles.approved_at
        END,
        supervisor_person_id = coalesce(EXCLUDED.supervisor_person_id, caregiver_profiles.supervisor_person_id),
        training_notes = coalesce(EXCLUDED.training_notes, caregiver_profiles.training_notes),
        max_care_load = EXCLUDED.max_care_load,
        updated_at = now()
    RETURNING id INTO v_profile_id;

    RETURN jsonb_build_object(
        'success', true,
        'caregiver_profile_id', v_profile_id,
        'person_id', p_person_id,
        'status', v_clean_status
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. RPC ATÔMICA: assign_person_caregiver
--    (Nunca altera people.primary_leader_id; preserva histórico ao substituir)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_person_caregiver(
    p_church_id UUID,
    p_person_id UUID,
    p_caregiver_profile_id UUID DEFAULT NULL,
    p_handoff_notes TEXT DEFAULT NULL,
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
    v_profile RECORD;
    v_active_count INTEGER;
    v_new_assignment_id UUID := NULL;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja e pessoa são obrigatórias.' USING ERRCODE = 'MC400';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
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
      AND coalesce(c.status, 'active') NOT IN ('suspended', 'inactive', 'archived')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: apenas liderança/pastores podem designar cuidadores.' USING ERRCODE = 'MC403';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = p_person_id AND p.church_id = p_church_id AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Pessoa não encontrada ou arquivada nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    -- Se p_caregiver_profile_id for NULL, encerra o vínculo ativo sem designar novo
    IF p_caregiver_profile_id IS NULL THEN
        UPDATE public.person_caregiver_assignments
        SET status = 'ended',
            ended_at = now(),
            handoff_notes = coalesce(nullif(trim(coalesce(p_handoff_notes, '')), ''), handoff_notes)
        WHERE church_id = p_church_id
          AND person_id = p_person_id
          AND status = 'active';

        RETURN jsonb_build_object(
            'success', true,
            'assignment_id', null,
            'cleared', true
        );
    END IF;

    SELECT cp.id, cp.person_id, cp.status, cp.supervisor_person_id, cp.max_care_load
    INTO v_profile
    FROM public.caregiver_profiles cp
    WHERE cp.id = p_caregiver_profile_id
      AND cp.church_id = p_church_id
    FOR UPDATE;

    IF v_profile.id IS NULL THEN
        RAISE EXCEPTION 'Cuidador não encontrado nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    IF v_profile.status <> 'approved' THEN
        RAISE EXCEPTION 'Somente cuidadores com status "approved" podem ser designados.' USING ERRCODE = 'MC400';
    END IF;

    IF v_profile.person_id = p_person_id THEN
        RAISE EXCEPTION 'Uma pessoa não pode ser designada como cuidadora de si mesma.' USING ERRCODE = 'MC400';
    END IF;

    SELECT count(*) INTO v_active_count
    FROM public.person_caregiver_assignments pca
    WHERE pca.church_id = p_church_id
      AND pca.caregiver_profile_id = v_profile.id
      AND pca.status = 'active'
      AND pca.person_id <> p_person_id;

    IF v_active_count >= v_profile.max_care_load THEN
        RAISE EXCEPTION 'Este cuidador já atingiu sua carga máxima configurada (% pessoas).', v_profile.max_care_load USING ERRCODE = 'MC400';
    END IF;

    -- Transferir vínculo ativo anterior preservando histórico
    UPDATE public.person_caregiver_assignments
    SET status = 'transferred',
        ended_at = now()
    WHERE church_id = p_church_id
      AND person_id = p_person_id
      AND status = 'active';

    INSERT INTO public.person_caregiver_assignments (
        church_id,
        person_id,
        caregiver_profile_id,
        supervisor_person_id,
        status,
        started_at,
        handoff_notes
    ) VALUES (
        p_church_id,
        p_person_id,
        v_profile.id,
        v_profile.supervisor_person_id,
        'active',
        now(),
        nullif(trim(coalesce(p_handoff_notes, '')), '')
    )
    RETURNING id INTO v_new_assignment_id;

    RETURN jsonb_build_object(
        'success', true,
        'assignment_id', v_new_assignment_id,
        'caregiver_profile_id', v_profile.id,
        'supervisor_person_id', v_profile.supervisor_person_id,
        'cleared', false
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPC ATÔMICA: request_caregiver_pastoral_referral
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_caregiver_pastoral_referral(
    p_church_id UUID,
    p_person_id UUID,
    p_mode TEXT DEFAULT 'follow_up', -- 'follow_up' | 'pastoral_referral'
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
    v_membership RECORD;
    v_assignment RECORD;
    v_clean_mode TEXT;
    v_clean_notes TEXT;
    v_next_step_id UUID;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja e pessoa são obrigatórias.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_mode := lower(trim(coalesce(p_mode, 'follow_up')));
    IF v_clean_mode NOT IN ('follow_up', 'pastoral_referral') THEN
        RAISE EXCEPTION 'Modo de registro inválido.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_notes := nullif(trim(coalesce(p_notes, '')), '');

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role, cm.person_id INTO v_membership
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND coalesce(c.status, 'active') NOT IN ('suspended', 'inactive', 'archived')
    LIMIT 1;

    IF v_membership.role IS NULL THEN
        RAISE EXCEPTION 'Acesso negado à igreja.' USING ERRCODE = 'MC403';
    END IF;

    SELECT pca.id, pca.supervisor_person_id, cp.person_id AS caregiver_person_id
    INTO v_assignment
    FROM public.person_caregiver_assignments pca
    JOIN public.caregiver_profiles cp ON cp.id = pca.caregiver_profile_id
    WHERE pca.church_id = p_church_id
      AND pca.person_id = p_person_id
      AND pca.status = 'active'
    LIMIT 1;

    IF v_membership.role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        IF v_assignment.id IS NULL OR v_assignment.caregiver_person_id IS DISTINCT FROM v_membership.person_id THEN
            RAISE EXCEPTION 'Acesso negado: você só pode registrar acompanhamento de pessoas ativamente vinculadas a você.' USING ERRCODE = 'MC403';
        END IF;
    END IF;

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
        responsible_person_id,
        due_at,
        created_by_auth_user_id,
        metadata
    ) VALUES (
        p_church_id,
        p_person_id,
        CASE
            WHEN v_clean_mode = 'pastoral_referral' THEN 'Encaminhamento Pastoral Solicitado (Cuidador)'
            ELSE 'Acompanhamento de Cuidador de Referência'
        END,
        coalesce(v_clean_notes, 'Registro operacional de cuidado contínuo.'),
        CASE
            WHEN v_clean_mode = 'pastoral_referral' THEN 'Solicitação de intervenção ou orientação pastoral do supervisor.'
            ELSE 'Continuidade do acolhimento próximo pelo cuidador de referência.'
        END,
        CASE WHEN v_clean_mode = 'pastoral_referral' THEN 'urgent' ELSE 'medium' END,
        'module',
        'pending',
        CASE WHEN v_clean_mode = 'pastoral_referral' THEN 'pastoral' ELSE 'leaders' END,
        CASE WHEN v_clean_mode = 'pastoral_referral' THEN v_assignment.supervisor_person_id ELSE v_assignment.caregiver_person_id END,
        CASE WHEN v_clean_mode = 'pastoral_referral' THEN now() + interval '24 hours' ELSE now() + interval '7 days' END,
        v_executor_id,
        jsonb_build_object(
            'module', 'caregivers',
            'source', v_clean_mode,
            'assignment_id', v_assignment.id
        )
    )
    RETURNING id INTO v_next_step_id;

    RETURN jsonb_build_object(
        'success', true,
        'next_step_id', v_next_step_id,
        'mode', v_clean_mode
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. PRIVILÉGIOS MÍNIMOS
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.upsert_caregiver_profile(UUID, UUID, TEXT, UUID, TEXT, INTEGER, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.upsert_caregiver_profile(UUID, UUID, TEXT, UUID, TEXT, INTEGER, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.upsert_caregiver_profile(UUID, UUID, TEXT, UUID, TEXT, INTEGER, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.assign_person_caregiver(UUID, UUID, UUID, TEXT, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assign_person_caregiver(UUID, UUID, UUID, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.assign_person_caregiver(UUID, UUID, UUID, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.request_caregiver_pastoral_referral(UUID, UUID, TEXT, TEXT, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.request_caregiver_pastoral_referral(UUID, UUID, TEXT, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.request_caregiver_pastoral_referral(UUID, UUID, TEXT, TEXT, UUID) TO authenticated, service_role;

COMMIT;
