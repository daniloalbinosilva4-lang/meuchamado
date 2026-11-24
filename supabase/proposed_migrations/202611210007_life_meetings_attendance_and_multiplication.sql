-- ==============================================================================
-- MIGRAÇÃO: 202611210007_life_meetings_attendance_and_multiplication.sql
-- FASE 3 COMPLETA — Encontros, Presença e Multiplicação de Lifes / Pequenos Grupos
-- OBJETIVO:
--   1. Evoluir public.lifes com parent_life_id e multiplied_at (rastreabilidade).
--   2. Criar public.life_meetings e public.life_meeting_attendances com RLS estrita
--      por church_id.
--   3. Garantir os journey_event_types 'life_meeting_recorded' e 'life_multiplied'
--      com category = 'relationship' (respeitando journey_event_types_category_check).
--   4. Criar RPCs SECURITY DEFINER:
--      - public.record_life_meeting_with_attendance(...)
--      - public.multiply_life_group(...)
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. RASTREABILIDADE DE MULTIPLICAÇÃO EM public.lifes
-- -----------------------------------------------------------------------------
ALTER TABLE public.lifes
    ADD COLUMN IF NOT EXISTS parent_life_id UUID REFERENCES public.lifes(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS multiplied_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_lifes_parent_life_id ON public.lifes(parent_life_id);

-- -----------------------------------------------------------------------------
-- 2. TABELA DE ENCONTROS DE LIFE (public.life_meetings)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.life_meetings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
    life_id UUID NOT NULL REFERENCES public.lifes(id) ON DELETE CASCADE,
    meeting_date DATE NOT NULL DEFAULT CURRENT_DATE,
    topic TEXT NOT NULL,
    notes TEXT,
    visitors_count INTEGER NOT NULL DEFAULT 0 CHECK (visitors_count >= 0),
    created_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_life_meetings_church_id ON public.life_meetings(church_id);
CREATE INDEX IF NOT EXISTS idx_life_meetings_life_date ON public.life_meetings(life_id, meeting_date DESC);

ALTER TABLE public.life_meetings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_meetings_select_isolation" ON public.life_meetings;
CREATE POLICY "life_meetings_select_isolation" ON public.life_meetings
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "life_meetings_modify_isolation" ON public.life_meetings;
CREATE POLICY "life_meetings_modify_isolation" ON public.life_meetings
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.life_meetings TO authenticated;
GRANT ALL ON TABLE public.life_meetings TO service_role;

-- -----------------------------------------------------------------------------
-- 3. TABELA DE PRESENÇAS EM ENCONTROS DE LIFE (public.life_meeting_attendances)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.life_meeting_attendances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
    meeting_id UUID NOT NULL REFERENCES public.life_meetings(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    present BOOLEAN NOT NULL DEFAULT true,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT life_meeting_attendances_meeting_person_unique UNIQUE (meeting_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_life_meeting_attendances_church_id ON public.life_meeting_attendances(church_id);
CREATE INDEX IF NOT EXISTS idx_life_meeting_attendances_meeting_id ON public.life_meeting_attendances(meeting_id);
CREATE INDEX IF NOT EXISTS idx_life_meeting_attendances_person_id ON public.life_meeting_attendances(person_id);

ALTER TABLE public.life_meeting_attendances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_meeting_attendances_select_isolation" ON public.life_meeting_attendances;
CREATE POLICY "life_meeting_attendances_select_isolation" ON public.life_meeting_attendances
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "life_meeting_attendances_modify_isolation" ON public.life_meeting_attendances;
CREATE POLICY "life_meeting_attendances_modify_isolation" ON public.life_meeting_attendances
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.life_meeting_attendances TO authenticated;
GRANT ALL ON TABLE public.life_meeting_attendances TO service_role;

-- -----------------------------------------------------------------------------
-- 4. TIPOS DE EVENTOS CANÔNICOS NA JORNADA (category = 'relationship')
-- -----------------------------------------------------------------------------
INSERT INTO public.journey_event_types (
    id, church_id, internal_key, display_name, description,
    category, icon_name, color_hex, affects_journey, is_system, is_active, settings, created_at, updated_at
)
VALUES
    (
        '40000000-0000-4000-8000-000000000004',
        NULL,
        'life_meeting_recorded',
        'Presença em Encontro de Life',
        'Registro de participação presencial em encontro de Pequeno Grupo / Life.',
        'relationship',
        'Users',
        '#122B4A',
        false,
        true,
        true,
        '{}'::jsonb,
        now(),
        now()
    ),
    (
        '40000000-0000-4000-8000-000000000005',
        NULL,
        'life_multiplied',
        'Multiplicação de Life Group',
        'Envio e integração em novo Pequeno Grupo gerado por multiplicação.',
        'relationship',
        'Sparkles',
        '#C4A35A',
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

-- -----------------------------------------------------------------------------
-- 5. RPC: record_life_meeting_with_attendance
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_life_meeting_with_attendance(
    p_life_id UUID,
    p_meeting_date DATE,
    p_topic TEXT,
    p_notes TEXT DEFAULT NULL,
    p_visitors_count INTEGER DEFAULT 0,
    p_attendances JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_membership RECORD;
    v_life RECORD;
    v_clean_topic TEXT := pg_catalog.btrim(coalesce(p_topic, ''));
    v_clean_notes TEXT := nullif(pg_catalog.btrim(coalesce(p_notes, '')), '');
    v_visitors_cnt INTEGER := greatest(0, coalesce(p_visitors_count, 0));
    v_meeting_date DATE := coalesce(p_meeting_date, CURRENT_DATE);
    v_meeting_id UUID;
    v_event_type_id UUID;
    v_att JSONB;
    v_att_person_id UUID;
    v_att_present BOOLEAN;
    v_att_notes TEXT;
    v_present_count INTEGER := 0;
    v_absent_count INTEGER := 0;
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    IF v_clean_topic = '' THEN
        RAISE EXCEPTION 'Informe o tema do encontro.' USING ERRCODE = 'MC400';
    END IF;

    SELECT l.id, l.church_id, l.name, l.leader_person_id, l.co_leader_person_id
    INTO v_life
    FROM public.lifes l
    WHERE l.id = p_life_id;

    IF v_life.id IS NULL THEN
        RAISE EXCEPTION 'Pequeno grupo não encontrado.' USING ERRCODE = 'MC404';
    END IF;

    SELECT cm.id, cm.church_id, cm.person_id, cm.role
    INTO v_membership
    FROM public.church_memberships cm
    JOIN public.user_profiles up ON up.auth_user_id = cm.auth_user_id AND up.status = 'active'
    WHERE cm.auth_user_id = v_auth_uid
      AND cm.church_id = v_life.church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
    LIMIT 1;

    IF v_membership.id IS NULL THEN
        RAISE EXCEPTION 'Permissão insuficiente para registrar encontro neste grupo.' USING ERRCODE = 'MC403';
    END IF;

    IF v_membership.role = 'leader' AND NOT (
        v_life.leader_person_id = v_membership.person_id
        OR v_life.co_leader_person_id = v_membership.person_id
    ) THEN
        RAISE EXCEPTION 'Líderes só podem registrar encontros dos seus próprios grupos.' USING ERRCODE = 'MC403';
    END IF;

    INSERT INTO public.life_meetings (
        church_id,
        life_id,
        meeting_date,
        topic,
        notes,
        visitors_count,
        created_by_user_id,
        created_at,
        updated_at
    ) VALUES (
        v_life.church_id,
        v_life.id,
        v_meeting_date,
        v_clean_topic,
        v_clean_notes,
        v_visitors_cnt,
        v_auth_uid,
        now(),
        now()
    )
    RETURNING id INTO v_meeting_id;

    SELECT jet.id INTO v_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.internal_key = 'life_meeting_recorded'
      AND (jet.church_id = v_life.church_id OR jet.church_id IS NULL)
      AND jet.is_active = true
    ORDER BY (jet.church_id = v_life.church_id) DESC
    LIMIT 1;

    IF jsonb_typeof(coalesce(p_attendances, '[]'::jsonb)) = 'array' THEN
        FOR v_att IN SELECT value FROM jsonb_array_elements(coalesce(p_attendances, '[]'::jsonb))
        LOOP
            BEGIN
                v_att_person_id := (v_att->>'person_id')::UUID;
            EXCEPTION WHEN invalid_text_representation THEN
                v_att_person_id := NULL;
            END;

            IF v_att_person_id IS NULL THEN
                CONTINUE;
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.people p
                WHERE p.id = v_att_person_id
                  AND p.church_id = v_life.church_id
                  AND p.situation <> 'archived'
            ) THEN
                CONTINUE;
            END IF;

            v_att_present := coalesce((v_att->>'present')::BOOLEAN, false);
            v_att_notes := nullif(pg_catalog.btrim(coalesce(v_att->>'notes', '')), '');

            INSERT INTO public.life_meeting_attendances (
                church_id,
                meeting_id,
                person_id,
                present,
                notes
            ) VALUES (
                v_life.church_id,
                v_meeting_id,
                v_att_person_id,
                v_att_present,
                v_att_notes
            )
            ON CONFLICT (meeting_id, person_id)
            DO UPDATE SET
                present = EXCLUDED.present,
                notes = EXCLUDED.notes;

            IF v_att_present THEN
                v_present_count := v_present_count + 1;
                IF v_event_type_id IS NOT NULL THEN
                    INSERT INTO public.journey_events (
                        church_id,
                        person_id,
                        event_type_id,
                        title,
                        description,
                        occurred_at,
                        origin,
                        source_table,
                        source_record_id,
                        created_by_person_id,
                        visibility,
                        status,
                        metadata
                    ) VALUES (
                        v_life.church_id,
                        v_att_person_id,
                        v_event_type_id,
                        'Encontro no Life: ' || v_life.name,
                        'Tema: ' || v_clean_topic || ' (' || to_char(v_meeting_date, 'DD/MM/YYYY') || ')',
                        (v_meeting_date::timestamp AT TIME ZONE 'UTC'),
                        'small_groups',
                        'life_meetings',
                        v_meeting_id::text,
                        v_membership.person_id,
                        'leaders',
                        'valid',
                        jsonb_build_object(
                            'life_id', v_life.id,
                            'meeting_id', v_meeting_id,
                            'meeting_date', v_meeting_date
                        )
                    );
                END IF;
            ELSE
                v_absent_count := v_absent_count + 1;
            END IF;
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'meeting_id', v_meeting_id,
        'life_id', v_life.id,
        'present_count', v_present_count,
        'absent_count', v_absent_count,
        'visitors_count', v_visitors_cnt
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.record_life_meeting_with_attendance(UUID, DATE, TEXT, TEXT, INTEGER, JSONB) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_life_meeting_with_attendance(UUID, DATE, TEXT, TEXT, INTEGER, JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_life_meeting_with_attendance(UUID, DATE, TEXT, TEXT, INTEGER, JSONB) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. RPC: multiply_life_group
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.multiply_life_group(
    p_source_life_id UUID,
    p_new_name TEXT,
    p_new_leader_person_id UUID DEFAULT NULL,
    p_neighborhood TEXT DEFAULT NULL,
    p_meeting_day TEXT DEFAULT 'quarta',
    p_meeting_time TEXT DEFAULT '20:00',
    p_member_person_ids UUID[] DEFAULT ARRAY[]::UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_membership RECORD;
    v_source RECORD;
    v_clean_name TEXT := pg_catalog.btrim(coalesce(p_new_name, ''));
    v_clean_neighborhood TEXT := nullif(pg_catalog.btrim(coalesce(p_neighborhood, '')), '');
    v_clean_day TEXT := coalesce(nullif(pg_catalog.btrim(coalesce(p_meeting_day, '')), ''), 'quarta');
    v_clean_time TEXT := coalesce(nullif(pg_catalog.btrim(coalesce(p_meeting_time, '')), ''), '20:00');
    v_new_life_id UUID;
    v_event_type_id UUID;
    v_member_id UUID;
    v_transferred_count INTEGER := 0;
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Informe o nome do novo Life multiplicado.' USING ERRCODE = 'MC400';
    END IF;

    SELECT l.id, l.church_id, l.name, l.leader_person_id, l.co_leader_person_id, l.neighborhood, l.meeting_day, l.meeting_time
    INTO v_source
    FROM public.lifes l
    WHERE l.id = p_source_life_id;

    IF v_source.id IS NULL THEN
        RAISE EXCEPTION 'Grupo de origem não encontrado.' USING ERRCODE = 'MC404';
    END IF;

    SELECT cm.id, cm.church_id, cm.person_id, cm.role
    INTO v_membership
    FROM public.church_memberships cm
    JOIN public.user_profiles up ON up.auth_user_id = cm.auth_user_id AND up.status = 'active'
    WHERE cm.auth_user_id = v_auth_uid
      AND cm.church_id = v_source.church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
    LIMIT 1;

    IF v_membership.id IS NULL THEN
        RAISE EXCEPTION 'Permissão insuficiente para multiplicar este grupo.' USING ERRCODE = 'MC403';
    END IF;

    IF v_membership.role = 'leader' AND NOT (
        v_source.leader_person_id = v_membership.person_id
        OR v_source.co_leader_person_id = v_membership.person_id
    ) THEN
        RAISE EXCEPTION 'Líderes só podem multiplicar grupos sob sua liderança.' USING ERRCODE = 'MC403';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.lifes ex
        WHERE ex.church_id = v_source.church_id
          AND lower(pg_catalog.btrim(ex.name)) = lower(v_clean_name)
    ) THEN
        RAISE EXCEPTION 'Já existe um grupo com este nome nesta igreja.' USING ERRCODE = 'MC409';
    END IF;

    IF p_new_leader_person_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = p_new_leader_person_id
          AND p.church_id = v_source.church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Líder selecionado não pertence à igreja ativa.' USING ERRCODE = 'MC400';
    END IF;

    INSERT INTO public.lifes (
        church_id,
        name,
        leader_person_id,
        neighborhood,
        meeting_day,
        meeting_time,
        is_active,
        parent_life_id,
        multiplied_at,
        metadata,
        created_at,
        updated_at
    ) VALUES (
        v_source.church_id,
        v_clean_name,
        p_new_leader_person_id,
        coalesce(v_clean_neighborhood, v_source.neighborhood),
        v_clean_day,
        v_clean_time,
        true,
        v_source.id,
        now(),
        jsonb_build_object(
            'multiplied_from_life_id', v_source.id,
            'multiplied_from_life_name', v_source.name
        ),
        now(),
        now()
    )
    RETURNING id INTO v_new_life_id;

    SELECT jet.id INTO v_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.internal_key = 'life_multiplied'
      AND (jet.church_id = v_source.church_id OR jet.church_id IS NULL)
      AND jet.is_active = true
    ORDER BY (jet.church_id = v_source.church_id) DESC
    LIMIT 1;

    -- Garante novo líder como membro ativo com papel 'leader'
    IF p_new_leader_person_id IS NOT NULL THEN
        INSERT INTO public.life_members (life_id, person_id, role, joined_at)
        VALUES (v_new_life_id, p_new_leader_person_id, 'leader', now())
        ON CONFLICT (life_id, person_id) DO UPDATE SET role = 'leader';

        DELETE FROM public.life_members
        WHERE life_id = v_source.id
          AND person_id = p_new_leader_person_id;
    END IF;

    -- Transfere os membros selecionados preservando histórico de life_meeting_attendances e journey_events
    IF p_member_person_ids IS NOT NULL AND array_length(p_member_person_ids, 1) > 0 THEN
        FOREACH v_member_id IN ARRAY p_member_person_ids
        LOOP
            IF NOT EXISTS (
                SELECT 1 FROM public.people p
                WHERE p.id = v_member_id
                  AND p.church_id = v_source.church_id
                  AND p.situation <> 'archived'
            ) THEN
                CONTINUE;
            END IF;

            INSERT INTO public.life_members (life_id, person_id, role, joined_at)
            VALUES (
                v_new_life_id,
                v_member_id,
                CASE WHEN v_member_id = p_new_leader_person_id THEN 'leader' ELSE 'member' END,
                now()
            )
            ON CONFLICT (life_id, person_id) DO NOTHING;

            DELETE FROM public.life_members
            WHERE life_id = v_source.id
              AND person_id = v_member_id;

            v_transferred_count := v_transferred_count + 1;

            IF v_event_type_id IS NOT NULL THEN
                INSERT INTO public.journey_events (
                    church_id,
                    person_id,
                    event_type_id,
                    title,
                    description,
                    occurred_at,
                    origin,
                    source_table,
                    source_record_id,
                    created_by_person_id,
                    visibility,
                    status,
                    metadata
                ) VALUES (
                    v_source.church_id,
                    v_member_id,
                    v_event_type_id,
                    'Multiplicação de Life: ' || v_clean_name,
                    'Transferido do grupo ' || v_source.name || ' na multiplicação.',
                    now(),
                    'small_groups',
                    'lifes',
                    v_new_life_id::text,
                    v_membership.person_id,
                    'leaders',
                    'valid',
                    jsonb_build_object(
                        'source_life_id', v_source.id,
                        'new_life_id', v_new_life_id
                    )
                );
            END IF;
        END LOOP;
    END IF;

    -- Garante registro na jornada do novo líder caso não estivesse na lista de transferidos
    IF p_new_leader_person_id IS NOT NULL
       AND (p_member_person_ids IS NULL OR NOT (p_new_leader_person_id = ANY(p_member_person_ids)))
       AND v_event_type_id IS NOT NULL
    THEN
        INSERT INTO public.journey_events (
            church_id,
            person_id,
            event_type_id,
            title,
            description,
            occurred_at,
            origin,
            source_table,
            source_record_id,
            created_by_person_id,
            visibility,
            status,
            metadata
        ) VALUES (
            v_source.church_id,
            p_new_leader_person_id,
            v_event_type_id,
            'Liderança de novo Life multiplicado: ' || v_clean_name,
            'Novo grupo originado de ' || v_source.name || '.',
            now(),
            'small_groups',
            'lifes',
            v_new_life_id::text,
            v_membership.person_id,
            'leaders',
            'valid',
            jsonb_build_object(
                'source_life_id', v_source.id,
                'new_life_id', v_new_life_id
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'new_life_id', v_new_life_id,
        'new_life_name', v_clean_name,
        'source_life_id', v_source.id,
        'transferred_count', v_transferred_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.multiply_life_group(UUID, TEXT, UUID, TEXT, TEXT, TEXT, UUID[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.multiply_life_group(UUID, TEXT, UUID, TEXT, TEXT, TEXT, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.multiply_life_group(UUID, TEXT, UUID, TEXT, TEXT, TEXT, UUID[]) TO authenticated, service_role;

COMMIT;
