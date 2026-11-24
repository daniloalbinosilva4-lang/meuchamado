-- ==============================================================================
-- MIGRAÇÃO: 202611210005_fix_journey_responsible_event_type.sql
-- OBJETIVO:
--   1. Seed idempotente de 'journey_responsible_changed' em public.journey_event_types
--      (registro global + todas as igrejas existentes).
--   2. Atualizar public.assign_journey_responsible com fallback automático de criação
--      do tipo de evento (eliminando definitivamente "O tipo de evento de responsável
--      não está configurado.") e aceitar membros internos ativos, líderes/auxiliares
--      de Life (lifes) e cuidadores aprovados (caregiver_profiles.status = 'approved')
--      da mesma igreja (people.situation <> 'archived').
--   3. Atualizar trigger validate_next_step_responsible_membership() para também
--      aceitar líderes/auxiliares de Life além de membros internos e cuidadores aprovados.
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. SEED IDEMPOTENTE: journey_responsible_changed (GLOBAL E POR IGREJA)
-- -----------------------------------------------------------------------------
INSERT INTO public.journey_event_types (
    id,
    church_id,
    internal_key,
    display_name,
    description,
    category,
    icon_name,
    color_hex,
    affects_journey,
    is_system,
    is_active,
    settings,
    created_at,
    updated_at
)
VALUES (
    '40000000-0000-4000-8000-000000000003',
    NULL,
    'journey_responsible_changed',
    'Responsável pela Jornada Alterado',
    'Registro de atribuição ou alteração do discipulador / líder responsável pela jornada.',
    'leadership',
    'UserRoundCheck',
    '#9B7C39',
    false,
    true,
    true,
    '{}'::jsonb,
    now(),
    now()
)
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
    display_name = EXCLUDED.display_name,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    icon_name = EXCLUDED.icon_name,
    color_hex = EXCLUDED.color_hex,
    is_system = true,
    is_active = true,
    updated_at = now();

INSERT INTO public.journey_event_types (
    church_id,
    internal_key,
    display_name,
    description,
    category,
    icon_name,
    color_hex,
    affects_journey,
    is_system,
    is_active,
    settings,
    created_at,
    updated_at
)
SELECT
    c.id,
    'journey_responsible_changed',
    'Responsável pela Jornada Alterado',
    'Registro de atribuição ou alteração do discipulador / líder responsável pela jornada.',
    'leadership',
    'UserRoundCheck',
    '#9B7C39',
    false,
    true,
    true,
    '{}'::jsonb,
    now(),
    now()
FROM public.churches c
ON CONFLICT (church_id, internal_key) WHERE (church_id IS NOT NULL)
DO UPDATE SET
    is_active = true,
    updated_at = now();

-- -----------------------------------------------------------------------------
-- 2. TRIGGER DE RESPONSÁVEL EM next_steps (+ LÍDERES/AUXILIARES DE LIFE)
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
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.lifes l
        JOIN public.people p ON p.id = NEW.responsible_person_id
        WHERE l.church_id = NEW.church_id
          AND l.is_active = true
          AND (
            l.leader_person_id = NEW.responsible_person_id
            OR l.co_leader_person_id = NEW.responsible_person_id
          )
          AND p.church_id = NEW.church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION
            'O responsável selecionado não é um líder interno ativo, líder de Life ou cuidador aprovado desta igreja.';
    END IF;

    RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC assign_journey_responsible COM FALLBACK DE EVENT TYPE E ELEGIBILIDADE AMPLIADA
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_journey_responsible(
    target_person_journey_id UUID,
    target_membership_id UUID DEFAULT NULL::UUID
)
RETURNS TABLE(
    person_journey_id UUID,
    person_id UUID,
    church_id UUID,
    previous_responsible_person_id UUID,
    responsible_person_id UUID,
    responsible_name TEXT,
    assignment_cleared BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    current_auth_user_id UUID;
    resolved_person_id UUID;
    resolved_church_id UUID;
    resolved_journey_status TEXT;
    resolved_previous_person_id UUID;
    resolved_previous_name TEXT;
    resolved_new_person_id UUID;
    resolved_new_name TEXT;
    resolved_membership_role TEXT;
    resolved_membership_ref UUID;
    resolved_event_type_id UUID;
BEGIN
    current_auth_user_id := auth.uid();

    IF current_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'É necessário estar autenticado para definir o responsável.';
    END IF;

    SELECT
        pj.person_id,
        pj.church_id,
        pj.status,
        pj.responsible_person_id
    INTO
        resolved_person_id,
        resolved_church_id,
        resolved_journey_status,
        resolved_previous_person_id
    FROM public.person_journeys pj
    WHERE pj.id = target_person_journey_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'A jornada informada não foi encontrada.';
    END IF;

    IF NOT public.has_church_role(
        resolved_church_id,
        ARRAY['owner', 'administrator', 'pastor', 'leader']
    ) THEN
        RAISE EXCEPTION 'Você não possui permissão para definir o responsável.';
    END IF;

    IF resolved_journey_status NOT IN ('not_started', 'active', 'paused') THEN
        RAISE EXCEPTION 'Não é possível alterar o responsável de uma jornada encerrada.';
    END IF;

    IF resolved_previous_person_id IS NOT NULL THEN
        SELECT previous_person.full_name
        INTO resolved_previous_name
        FROM public.people previous_person
        WHERE previous_person.id = resolved_previous_person_id;
    END IF;

    IF target_membership_id IS NOT NULL THEN
        -- 3.1 Tentativa canônica por church_memberships.id
        SELECT
            cm.person_id,
            cm.role,
            responsible.full_name,
            cm.id
        INTO
            resolved_new_person_id,
            resolved_membership_role,
            resolved_new_name,
            resolved_membership_ref
        FROM public.church_memberships cm
        JOIN public.people responsible
          ON responsible.id = cm.person_id
        WHERE cm.id = target_membership_id
          AND cm.church_id = resolved_church_id
          AND cm.status = 'active'
          AND cm.person_id IS NOT NULL
          AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
          AND responsible.church_id = resolved_church_id
          AND responsible.situation <> 'archived'
        LIMIT 1;

        -- 3.2 Alternativa por person_id para membros internos ativos
        IF resolved_new_person_id IS NULL THEN
            SELECT
                cm.person_id,
                cm.role,
                responsible.full_name,
                cm.id
            INTO
                resolved_new_person_id,
                resolved_membership_role,
                resolved_new_name,
                resolved_membership_ref
            FROM public.church_memberships cm
            JOIN public.people responsible
              ON responsible.id = cm.person_id
            WHERE cm.person_id = target_membership_id
              AND cm.church_id = resolved_church_id
              AND cm.status = 'active'
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
              AND responsible.church_id = resolved_church_id
              AND responsible.situation <> 'archived'
            LIMIT 1;
        END IF;

        -- 3.3 Líder ou auxiliar de Life ativo na mesma igreja
        IF resolved_new_person_id IS NULL THEN
            SELECT
                responsible.id,
                'life_leader',
                responsible.full_name,
                NULL
            INTO
                resolved_new_person_id,
                resolved_membership_role,
                resolved_new_name,
                resolved_membership_ref
            FROM public.lifes l
            JOIN public.people responsible
              ON responsible.id = target_membership_id
            WHERE l.church_id = resolved_church_id
              AND l.is_active = true
              AND (
                l.leader_person_id = target_membership_id
                OR l.co_leader_person_id = target_membership_id
              )
              AND responsible.church_id = resolved_church_id
              AND responsible.situation <> 'archived'
            LIMIT 1;
        END IF;

        -- 3.4 Cuidador de Referência aprovado na mesma igreja
        IF resolved_new_person_id IS NULL THEN
            SELECT
                responsible.id,
                'caregiver',
                responsible.full_name,
                NULL
            INTO
                resolved_new_person_id,
                resolved_membership_role,
                resolved_new_name,
                resolved_membership_ref
            FROM public.caregiver_profiles cp
            JOIN public.people responsible
              ON responsible.id = cp.person_id
            WHERE cp.church_id = resolved_church_id
              AND cp.person_id = target_membership_id
              AND cp.status = 'approved'
              AND responsible.church_id = resolved_church_id
              AND responsible.situation <> 'archived'
            LIMIT 1;
        END IF;

        IF resolved_new_person_id IS NULL THEN
            RAISE EXCEPTION 'O líder selecionado não está disponível para esta igreja.';
        END IF;
    ELSE
        resolved_new_person_id := NULL;
        resolved_new_name := NULL;
        resolved_membership_role := NULL;
        resolved_membership_ref := NULL;
    END IF;

    IF resolved_previous_person_id IS NOT DISTINCT FROM resolved_new_person_id THEN
        RETURN QUERY
        SELECT
            target_person_journey_id,
            resolved_person_id,
            resolved_church_id,
            resolved_previous_person_id,
            resolved_new_person_id,
            resolved_new_name,
            resolved_new_person_id IS NULL;
        RETURN;
    END IF;

    UPDATE public.person_journeys pj_update
    SET
        responsible_person_id = resolved_new_person_id,
        metadata = coalesce(pj_update.metadata, '{}'::jsonb) || jsonb_build_object(
            'responsible_changed_at', now(),
            'responsible_changed_by_auth_user_id', current_auth_user_id,
            'responsible_membership_id', resolved_membership_ref,
            'responsible_membership_role', resolved_membership_role
        ),
        updated_at = now()
    WHERE pj_update.id = target_person_journey_id;

    -- Resolução segura + fallback automático para garantir que journey_responsible_changed exista
    SELECT jet.id
    INTO resolved_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.internal_key = 'journey_responsible_changed'
      AND jet.is_active = true
      AND (jet.church_id IS NULL OR jet.church_id = resolved_church_id)
    ORDER BY
        CASE WHEN jet.church_id = resolved_church_id THEN 0 ELSE 1 END,
        jet.created_at
    LIMIT 1;

    IF resolved_event_type_id IS NULL THEN
        INSERT INTO public.journey_event_types (
            church_id,
            internal_key,
            display_name,
            description,
            category,
            icon_name,
            color_hex,
            affects_journey,
            is_system,
            is_active,
            settings,
            created_at,
            updated_at
        )
        VALUES (
            resolved_church_id,
            'journey_responsible_changed',
            'Responsável pela Jornada Alterado',
            'Registro de atribuição ou alteração do discipulador / líder responsável pela jornada.',
            'leadership',
            'UserRoundCheck',
            '#9B7C39',
            false,
            true,
            true,
            '{}'::jsonb,
            now(),
            now()
        )
        ON CONFLICT (church_id, internal_key) WHERE (church_id IS NOT NULL)
        DO UPDATE SET
            is_active = true,
            updated_at = now()
        RETURNING id INTO resolved_event_type_id;
    END IF;

    INSERT INTO public.journey_events (
        church_id,
        person_id,
        person_journey_id,
        event_type_id,
        title,
        description,
        occurred_at,
        origin,
        source_table,
        source_record_id,
        visibility,
        status,
        metadata
    )
    VALUES (
        resolved_church_id,
        resolved_person_id,
        target_person_journey_id,
        resolved_event_type_id,
        CASE
            WHEN resolved_new_person_id IS NULL THEN 'Responsável removido da jornada'
            WHEN resolved_previous_person_id IS NULL THEN 'Líder responsável definido'
            ELSE 'Líder responsável alterado'
        END,
        CASE
            WHEN resolved_new_person_id IS NULL THEN format('O responsável %s foi removido da jornada.', coalesce(resolved_previous_name, 'anterior'))
            WHEN resolved_previous_person_id IS NULL THEN format('%s foi definido como líder responsável pela jornada.', resolved_new_name)
            ELSE format('O responsável pela jornada foi alterado de %s para %s.', coalesce(resolved_previous_name, 'Não definido'), resolved_new_name)
        END,
        now(),
        'manual',
        'person_journeys',
        target_person_journey_id::text,
        'leaders',
        'valid',
        jsonb_build_object(
            'previous_responsible_person_id', resolved_previous_person_id,
            'previous_responsible_name', resolved_previous_name,
            'responsible_person_id', resolved_new_person_id,
            'responsible_name', resolved_new_name,
            'responsible_membership_id', resolved_membership_ref,
            'responsible_membership_role', resolved_membership_role,
            'changed_by_auth_user_id', current_auth_user_id
        )
    );

    RETURN QUERY
    SELECT
        target_person_journey_id,
        resolved_person_id,
        resolved_church_id,
        resolved_previous_person_id,
        resolved_new_person_id,
        resolved_new_name,
        resolved_new_person_id IS NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_journey_responsible(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assign_journey_responsible(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.assign_journey_responsible(UUID, UUID) TO authenticated, service_role;

COMMIT;
