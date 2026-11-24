-- ==============================================================================
-- MIGRATION: 202611210012_life_attendance_worship_and_ministry_criteria.sql
-- OBJETIVOS:
--   1. Fluxo de presença em encontros de Life com separação membro x líder:
--      - Membro marca presença/ausência como 'pending_validation'.
--      - Líder/liderança autorizada valida presenças ('validated' / 'rejected').
--   2. Louvores sugeridos e anexos/cifras nos Lifes:
--      - Tabela public.life_worship_songs com RLS multi-tenant (church_id).
--      - Bucket privado Storage 'life-worship-assets' isolado por church_id.
--   3. Critérios da Jornada 360° em public.ministries:
--      - Coluna journey_criteria JSONB (marcos obrigatórios, Teste de Dons, progresso mínimo).
-- EXCLUSIVO PARA STAGING (shdtswqrwrqyzrcvwcgu) — NUNCA EXECUTAR EM PRODUÇÃO.
-- ==============================================================================

BEGIN;

-- Guard de segurança anti-Produção
DO $$
DECLARE
    v_project_ref TEXT;
BEGIN
    BEGIN
        v_project_ref := current_setting('app.supabase_project_ref', true);
    EXCEPTION WHEN OTHERS THEN
        v_project_ref := NULL;
    END;

    IF v_project_ref = 'tzhtvtgzxlfdmeupcgpg' THEN
        RAISE EXCEPTION 'PROIBIDO: 202611210012 NÃO pode ser executado em Produção.';
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. PRESENÇA COM VALIDAÇÃO DO LÍDER (public.life_meeting_attendances)
-- ------------------------------------------------------------------------------
ALTER TABLE public.life_meeting_attendances
    ADD COLUMN IF NOT EXISTS attendance_status TEXT NOT NULL DEFAULT 'validated',
    ADD COLUMN IF NOT EXISTS marked_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS validated_by_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS validated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'life_meeting_attendances_status_check'
    ) THEN
        ALTER TABLE public.life_meeting_attendances
            ADD CONSTRAINT life_meeting_attendances_status_check
            CHECK (attendance_status IN ('pending_validation', 'validated', 'rejected'));
    END IF;
END $$;

-- Permitir que membro do Life marque sua própria presença como 'pending_validation'
DROP POLICY IF EXISTS "life_meeting_attendances_member_self_mark" ON public.life_meeting_attendances;
CREATE POLICY "life_meeting_attendances_member_self_mark"
    ON public.life_meeting_attendances
    FOR INSERT
    TO authenticated
    WITH CHECK (
        attendance_status = 'pending_validation'
        AND person_id IN (
            SELECT cm.person_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.church_id = life_meeting_attendances.church_id
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.person_id IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "life_meeting_attendances_member_self_update" ON public.life_meeting_attendances;
CREATE POLICY "life_meeting_attendances_member_self_update"
    ON public.life_meeting_attendances
    FOR UPDATE
    TO authenticated
    USING (
        attendance_status = 'pending_validation'
        AND person_id IN (
            SELECT cm.person_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.church_id = life_meeting_attendances.church_id
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.person_id IS NOT NULL
        )
    )
    WITH CHECK (attendance_status = 'pending_validation');

-- Atualizar record_life_meeting_with_attendance para gravar status 'validated' pelo líder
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
        church_id, life_id, meeting_date, topic, notes, visitors_count,
        created_by_user_id, created_at, updated_at
    ) VALUES (
        v_life.church_id, v_life.id, v_meeting_date, v_clean_topic, v_clean_notes, v_visitors_cnt,
        v_auth_uid, now(), now()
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

            IF v_att_person_id IS NULL THEN CONTINUE; END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.people p
                WHERE p.id = v_att_person_id AND p.church_id = v_life.church_id AND p.situation <> 'archived'
            ) THEN
                CONTINUE;
            END IF;

            v_att_present := coalesce((v_att->>'present')::BOOLEAN, false);
            v_att_notes := nullif(pg_catalog.btrim(coalesce(v_att->>'notes', '')), '');

            INSERT INTO public.life_meeting_attendances (
                church_id, meeting_id, person_id, present, notes,
                attendance_status, marked_by_auth_user_id, validated_by_person_id, validated_at, updated_at
            ) VALUES (
                v_life.church_id, v_meeting_id, v_att_person_id, v_att_present, v_att_notes,
                'validated', v_auth_uid, v_membership.person_id, now(), now()
            )
            ON CONFLICT (meeting_id, person_id)
            DO UPDATE SET
                present = EXCLUDED.present,
                notes = EXCLUDED.notes,
                attendance_status = 'validated',
                validated_by_person_id = v_membership.person_id,
                validated_at = now(),
                updated_at = now();

            IF v_att_present THEN
                v_present_count := v_present_count + 1;
                IF v_event_type_id IS NOT NULL THEN
                    INSERT INTO public.journey_events (
                        church_id, person_id, event_type_id, title, description,
                        occurred_at, origin, source_table, source_record_id,
                        created_by_person_id, visibility, status, metadata
                    ) VALUES (
                        v_life.church_id, v_att_person_id, v_event_type_id,
                        'Encontro no Life: ' || v_life.name,
                        'Tema: ' || v_clean_topic || ' (' || to_char(v_meeting_date, 'DD/MM/YYYY') || ')',
                        (v_meeting_date::timestamp AT TIME ZONE 'UTC'),
                        'small_groups', 'life_meetings', v_meeting_id::text,
                        v_membership.person_id, 'leaders', 'valid',
                        jsonb_build_object('life_id', v_life.id, 'meeting_id', v_meeting_id, 'meeting_date', v_meeting_date)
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

-- RPC para membro marcar sua própria presença como pendente de validação
CREATE OR REPLACE FUNCTION public.mark_life_meeting_attendance(
    p_meeting_id UUID,
    p_present BOOLEAN DEFAULT true,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_meeting RECORD;
    v_membership RECORD;
    v_clean_notes TEXT := nullif(pg_catalog.btrim(coalesce(p_notes, '')), '');
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT lm.id, lm.church_id, lm.life_id
    INTO v_meeting
    FROM public.life_meetings lm
    WHERE lm.id = p_meeting_id;

    IF v_meeting.id IS NULL THEN
        RAISE EXCEPTION 'Encontro de Life não encontrado.' USING ERRCODE = 'MC404';
    END IF;

    SELECT cm.person_id
    INTO v_membership
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_auth_uid
      AND cm.church_id = v_meeting.church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.person_id IS NOT NULL
    LIMIT 1;

    IF v_membership.person_id IS NULL THEN
        RAISE EXCEPTION 'Vincule sua ficha de membro na congregação para registrar presença.' USING ERRCODE = 'MC403';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.life_members m
        WHERE m.life_id = v_meeting.life_id AND m.person_id = v_membership.person_id
    ) AND NOT EXISTS (
        SELECT 1 FROM public.lifes l
        WHERE l.id = v_meeting.life_id
          AND (l.leader_person_id = v_membership.person_id OR l.co_leader_person_id = v_membership.person_id)
    ) THEN
        RAISE EXCEPTION 'Você não participa deste Life.' USING ERRCODE = 'MC403';
    END IF;

    INSERT INTO public.life_meeting_attendances (
        church_id, meeting_id, person_id, present, notes,
        attendance_status, marked_by_auth_user_id, validated_by_person_id, validated_at, updated_at
    ) VALUES (
        v_meeting.church_id, v_meeting.id, v_membership.person_id, coalesce(p_present, true), v_clean_notes,
        'pending_validation', v_auth_uid, NULL, NULL, now()
    )
    ON CONFLICT (meeting_id, person_id)
    DO UPDATE SET
        present = EXCLUDED.present,
        notes = coalesce(EXCLUDED.notes, public.life_meeting_attendances.notes),
        attendance_status = CASE
            WHEN public.life_meeting_attendances.attendance_status = 'validated' THEN 'validated'
            ELSE 'pending_validation'
        END,
        marked_by_auth_user_id = v_auth_uid,
        updated_at = now();

    RETURN jsonb_build_object(
        'meeting_id', v_meeting.id,
        'person_id', v_membership.person_id,
        'present', coalesce(p_present, true),
        'attendance_status', 'pending_validation'
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_life_meeting_attendance(UUID, BOOLEAN, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.mark_life_meeting_attendance(UUID, BOOLEAN, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.mark_life_meeting_attendance(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- RPC para líder validar presenças individuais ou em lote
CREATE OR REPLACE FUNCTION public.validate_life_meeting_attendances(
    p_meeting_id UUID,
    p_person_ids UUID[] DEFAULT NULL,
    p_status TEXT DEFAULT 'validated'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_meeting RECORD;
    v_life RECORD;
    v_membership RECORD;
    v_clean_status TEXT := lower(pg_catalog.btrim(coalesce(p_status, 'validated')));
    v_updated_count INTEGER := 0;
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    IF v_clean_status NOT IN ('validated', 'rejected') THEN
        RAISE EXCEPTION 'Status de validação inválido.' USING ERRCODE = 'MC400';
    END IF;

    SELECT lm.id, lm.church_id, lm.life_id
    INTO v_meeting
    FROM public.life_meetings lm
    WHERE lm.id = p_meeting_id;

    IF v_meeting.id IS NULL THEN
        RAISE EXCEPTION 'Encontro de Life não encontrado.' USING ERRCODE = 'MC404';
    END IF;

    SELECT l.id, l.leader_person_id, l.co_leader_person_id
    INTO v_life
    FROM public.lifes l
    WHERE l.id = v_meeting.life_id;

    SELECT cm.id, cm.person_id, cm.role
    INTO v_membership
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_auth_uid
      AND cm.church_id = v_meeting.church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
    LIMIT 1;

    IF v_membership.id IS NULL THEN
        RAISE EXCEPTION 'Apenas líderes ou pastores podem validar presenças.' USING ERRCODE = 'MC403';
    END IF;

    IF v_membership.role = 'leader' AND NOT (
        v_life.leader_person_id = v_membership.person_id
        OR v_life.co_leader_person_id = v_membership.person_id
    ) THEN
        RAISE EXCEPTION 'Líderes só podem validar presenças dos seus próprios grupos.' USING ERRCODE = 'MC403';
    END IF;

    UPDATE public.life_meeting_attendances lma
    SET attendance_status = v_clean_status,
        validated_by_person_id = v_membership.person_id,
        validated_at = now(),
        updated_at = now()
    WHERE lma.meeting_id = v_meeting.id
      AND lma.church_id = v_meeting.church_id
      AND (p_person_ids IS NULL OR lma.person_id = ANY(p_person_ids));

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    RETURN jsonb_build_object(
        'meeting_id', v_meeting.id,
        'attendance_status', v_clean_status,
        'updated_count', v_updated_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.validate_life_meeting_attendances(UUID, UUID[], TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.validate_life_meeting_attendances(UUID, UUID[], TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.validate_life_meeting_attendances(UUID, UUID[], TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 2. LOUVORES SUGERIDOS & ANEXOS NO LIFE (public.life_worship_songs + Storage)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.life_worship_songs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    life_id UUID NOT NULL REFERENCES public.lifes(id) ON DELETE CASCADE,
    meeting_id UUID REFERENCES public.life_meetings(id) ON DELETE SET NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    artist TEXT,
    musical_key TEXT,
    external_link TEXT,
    notes TEXT,
    attachment_path TEXT,
    attachment_name TEXT,
    attachment_mime_type TEXT,
    suggested_by_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    created_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_life_worship_songs_church_life
    ON public.life_worship_songs(church_id, life_id, created_at DESC);

ALTER TABLE public.life_worship_songs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_worship_songs_select_isolation" ON public.life_worship_songs;
CREATE POLICY "life_worship_songs_select_isolation"
    ON public.life_worship_songs
    FOR SELECT
    TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "life_worship_songs_insert_isolation" ON public.life_worship_songs;
CREATE POLICY "life_worship_songs_insert_isolation"
    ON public.life_worship_songs
    FOR INSERT
    TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "life_worship_songs_modify_leader_isolation" ON public.life_worship_songs;
CREATE POLICY "life_worship_songs_modify_leader_isolation"
    ON public.life_worship_songs
    FOR ALL
    TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.life_worship_songs TO authenticated;
GRANT ALL ON TABLE public.life_worship_songs TO service_role;

-- Bucket de Storage privado para cifras/anexos/áudios de louvor (isolado por pasta church_id)
DO $$
BEGIN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
        'life-worship-assets',
        'life-worship-assets',
        false,
        15728640,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'audio/mpeg', 'audio/mp4', 'audio/wav']
    )
    ON CONFLICT (id) DO NOTHING;

    DROP POLICY IF EXISTS "life_worship_assets_select" ON storage.objects;
    CREATE POLICY "life_worship_assets_select"
        ON storage.objects FOR SELECT TO authenticated
        USING (
            bucket_id = 'life-worship-assets'
            AND (storage.foldername(name))[1] IN (
                SELECT church_id::text FROM public.church_memberships
                WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
            )
        );

    DROP POLICY IF EXISTS "life_worship_assets_insert" ON storage.objects;
    CREATE POLICY "life_worship_assets_insert"
        ON storage.objects FOR INSERT TO authenticated
        WITH CHECK (
            bucket_id = 'life-worship-assets'
            AND (storage.foldername(name))[1] IN (
                SELECT church_id::text FROM public.church_memberships
                WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
            )
        );
EXCEPTION WHEN insufficient_privilege OR undefined_table THEN
    RAISE NOTICE 'Storage bucket/policy life-worship-assets ignorado por privilégio neste contexto.';
END $$;

-- ------------------------------------------------------------------------------
-- 3. CRITÉRIOS DA JORNADA 360° POR MINISTÉRIO (public.ministries)
-- ------------------------------------------------------------------------------
ALTER TABLE public.ministries
    ADD COLUMN IF NOT EXISTS journey_criteria JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Backfill idempotente apenas em ministérios com journey_criteria vazio ('{}')
UPDATE public.ministries m
SET journey_criteria = CASE
    WHEN lower(m.name) ~ '(louvor|música|adoração|ensino|escola|discipulado|cuidados|pastoral)' THEN
        jsonb_build_object(
            'require_gifts_test', true,
            'required_milestone_keys', jsonb_build_array('integration', 'baptism'),
            'min_progress_percent', 30
        )
    WHEN lower(m.name) ~ '(kids|infantil|mídia|comunicação|intercessão|diaconia)' THEN
        jsonb_build_object(
            'require_gifts_test', true,
            'required_milestone_keys', jsonb_build_array('integration'),
            'min_progress_percent', 20
        )
    ELSE
        jsonb_build_object(
            'require_gifts_test', false,
            'required_milestone_keys', jsonb_build_array('first_contact', 'integration'),
            'min_progress_percent', 10
        )
END
WHERE m.journey_criteria = '{}'::jsonb;

COMMIT;
