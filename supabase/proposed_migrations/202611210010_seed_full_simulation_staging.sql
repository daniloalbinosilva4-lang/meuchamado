-- ==============================================================================
-- MIGRAÇÃO / SEED IDEMPOTENTE: 202611210010_seed_full_simulation_staging.sql
-- OBJETIVO:
--   Popular de forma 100% idempotente os dados operacionais completos (Blocos 1–5)
--   nas 7 igrejas principais de homologação/demonstração do Supabase Staging
--   (shdtswqrwrqyzrcvwcgu), preservando intactas as igrejas sintéticas de teste
--   automatizado ("Igreja Estrangeira %", "Igreja Homologação Preview %", etc.)
--   e todos os dados pré-existentes.
--
-- NOTA TÉCNICA DE DIAGNÓSTICO REAL DO STAGING:
--   - Tabelas paralelas inexistentes no schema real ('care_cases',
--     'care_interactions', 'discipleship_meetings') NÃO são criadas; todo o
--     fluxo de Discipulado e Cuidados utiliza o motor canônico comprovado no
--     Staging: person_journeys, person_journey_milestones, journey_events
--     (origin = 'discipleship' / 'pastoral_care' com visibility = 'leaders' | 'pastoral'),
--     next_steps (origin = 'module'), caregiver_profiles e person_caregiver_assignments.
--
-- EXCLUSIVO PARA STAGING (shdtswqrwrqyzrcvwcgu) — NUNCA EXECUTAR EM PRODUÇÃO.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. GUARD DE AMBIENTE: Bloqueia execução em Produção (tzhtvtgzxlfdmeupcgpg)
-- ------------------------------------------------------------------------------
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
        RAISE EXCEPTION 'PROIBIDO: 202611210010_seed_full_simulation_staging NÃO pode ser executado em Produção (%).', v_project_ref;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. SEED IDEMPOTENTE COMPLETO NAS 7 IGREJAS ALVO
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_seed_tag CONSTANT TEXT := '202611210010_seed_full_simulation_staging';
    v_source_table CONSTANT TEXT := 'seed_202611210010';
    v_owner_email CONSTANT TEXT := 'daniloalbino@live.com';
    v_owner_auth_user_id UUID;
    v_owner_display_name TEXT := 'Danilo Albino';
    v_owner_phone TEXT := '(11) 99999-0000';
    v_owner_person_id UUID;
    v_has_active_primary BOOLEAN := false;

    v_target RECORD;
    v_church_id UUID;
    v_journey_model_id UUID;
    v_existing_models_count INTEGER;
    v_ministries_count INTEGER;
    v_lifes_count INTEGER;
    v_people_count INTEGER;
    v_already_seeded_people BOOLEAN;

    -- Event type IDs resolvidos por igreja
    v_evt_journey_started UUID;
    v_evt_gifts_completed UUID;
    v_evt_discipleship UUID;
    v_evt_discipleship_rec UUID;
    v_evt_pastoral_care UUID;

    -- Listas de trabalho por igreja
    v_person_ids UUID[];
    v_non_visitor_ids UUID[];
    v_visitor_ids UUID[];
    v_life_ids UUID[];
    v_ministry_ids UUID[];
    v_person RECORD;
    v_life RECORD;
    v_ministry RECORD;
    v_ms RECORD;

    -- Papéis chave resolvidos dentro da igreja
    v_pastor_id UUID;
    v_leader1_id UUID;
    v_leader2_id UUID;
    v_leader3_id UUID;
    v_volunteer_uncovered_id UUID;
    v_disciple1_id UUID;
    v_disciple2_id UUID;
    v_stale_member_id UUID;
    v_gifts_member_id UUID;
    v_extra_member_id UUID;
    v_caregiver1_profile_id UUID;
    v_caregiver2_profile_id UUID;

    -- Visitantes SLA 24h
    v_vis1_id UUID;
    v_vis2_id UUID;
    v_vis3_id UUID;
    v_vis4_id UUID;
    v_vis_step_id UUID;

    -- Auxiliares de Jornada / Dons / Eventos / Cursos / Escalas / Financeiro
    v_pj_id UUID;
    v_current_ms_id UUID;
    v_total_req INTEGER;
    v_done_req INTEGER;
    v_progress NUMERIC(5,2);
    v_participant_id UUID;
    v_result_id UUID;
    v_answers JSONB;
    v_scores JSONB;
    v_top_gifts JSONB;
    v_gift_profile_idx INTEGER;
    v_disc_target_ids UUID[];
    v_disc_id UUID;
    v_disc_idx INTEGER;
    v_disc_include_gifts BOOLEAN;
    v_disc_steps_done INTEGER;
    v_disc_responsible_id UUID;
    v_step_idx INTEGER;

    v_meeting_id UUID;
    v_scale_id UUID;
    v_scale_target_id UUID;
    v_scale_idx INTEGER;
    v_course_id UUID;
    v_mod1_id UUID;
    v_mod2_id UUID;
    v_mod3_id UUID;
    v_event_id UUID;

    v_cat_dizimos_id UUID;
    v_cat_missoes_id UUID;
    v_cat_eventos_id UUID;
    v_cat_infra_id UUID;
    v_cat_social_id UUID;
    v_cat_midia_id UUID;
    v_cc_geral_id UUID;
    v_cc_min_id UUID;
    v_cc_social_id UUID;

    v_idx INTEGER;
    v_step_id UUID;
    v_slot RECORD;
BEGIN
    -- 1.1 Localizar auth_user_id do proprietário (daniloalbino@live.com)
    SELECT au.id
    INTO v_owner_auth_user_id
    FROM auth.users au
    WHERE lower(au.email) = lower(v_owner_email)
      AND au.deleted_at IS NULL
    ORDER BY au.created_at ASC
    LIMIT 1;

    IF v_owner_auth_user_id IS NULL THEN
        SELECT up.auth_user_id
        INTO v_owner_auth_user_id
        FROM public.user_profiles up
        JOIN public.church_memberships cm
          ON cm.auth_user_id = up.auth_user_id
         AND cm.role = 'owner'
         AND cm.status = 'active'
        WHERE up.status = 'active'
        ORDER BY up.created_at ASC
        LIMIT 1;
    END IF;

    IF v_owner_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'Nenhum usuário proprietário ativo encontrado para vincular às 7 igrejas alvo.';
    END IF;

    SELECT
        COALESCE(NULLIF(pg_catalog.btrim(up.display_name), ''), 'Danilo Albino'),
        COALESCE(NULLIF(pg_catalog.btrim(up.preferences->>'phone'), ''), '(11) 99999-0000')
    INTO v_owner_display_name, v_owner_phone
    FROM public.user_profiles up
    WHERE up.auth_user_id = v_owner_auth_user_id
    LIMIT 1;

    v_owner_display_name := COALESCE(v_owner_display_name, 'Danilo Albino');
    v_owner_phone := COALESCE(v_owner_phone, '(11) 99999-0000');

    -- Garantir tipos de eventos globais complementares (idempotente)
    INSERT INTO public.journey_event_types (
        church_id, internal_key, display_name, description,
        category, icon_name, color_hex, affects_journey, is_system, is_active, settings
    )
    VALUES
        (
            NULL,
            'discipleship_meeting_recorded',
            'Encontro de Discipulado Registrado',
            'Registro estruturado de encontro e acompanhamento no discipulado.',
            'relationship',
            'HeartHandshake',
            '#9B7C39',
            false,
            true,
            true,
            jsonb_build_object('seeded_by', v_seed_tag)
        ),
        (
            NULL,
            'pastoral_care_recorded',
            'Atendimento de Cuidado Registrado',
            'Registro de acompanhamento por cuidador ou atendimento pastoral.',
            'care',
            'HeartHandshake',
            '#0D9488',
            false,
            true,
            true,
            jsonb_build_object('seeded_by', v_seed_tag)
        )
    ON CONFLICT (internal_key) WHERE (church_id IS NULL)
    DO UPDATE SET
        is_active = true,
        updated_at = now();

    -- Construir respostas canônicas válidas (90 questões '1'..'90' com valores 0..3)
    SELECT jsonb_object_agg(q::text, ((q * 7) % 4))
    INTO v_answers
    FROM generate_series(1, 90) AS q;

    -- --------------------------------------------------------------------------
    -- 2. LOOP NAS 7 IGREJAS ALVO EXATAS (NUNCA TOCA EM SINTÉTICAS DE TESTE)
    -- --------------------------------------------------------------------------
    FOR v_target IN
        SELECT *
        FROM (VALUES
            (1, 'Paz Church Mogi das Cruzes', 'paz-mogi', 'Mogi das Cruzes', 'SP'),
            (2, 'Kadosh Mogi', 'kadosh-mogi', 'Mogi das Cruzes', 'SP'),
            (3, 'Comunidade Caminho', 'caminho', 'Campinas', 'SP'),
            (4, 'Igreja Esperança Viva', 'esperanca-viva', 'São Paulo', 'SP'),
            (5, 'Comunidade Fonte de Vida', 'fonte-de-vida', 'Ribeirão Preto', 'SP'),
            (6, 'Igreja Nova Aliança', 'nova-alianca', 'Santos', 'SP'),
            (7, 'Teste Church', 'teste-church', 'Mogi das Cruzes', 'SP')
        ) AS t(ord, church_name, slug, city, state)
        ORDER BY ord
    LOOP
        SELECT c.id
        INTO v_church_id
        FROM public.churches c
        WHERE lower(pg_catalog.btrim(c.name)) = lower(v_target.church_name)
        ORDER BY c.created_at ASC
        LIMIT 1;

        IF v_church_id IS NULL THEN
            RAISE NOTICE 'Igreja alvo "%" não encontrada no ambiente — pulando.', v_target.church_name;
            CONTINUE;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.1 ACESSO DO PROPRIETÁRIO (daniloalbino@live.com)
        --     Nota: Na Paz Church Mogi das Cruzes preservamos apenas owner +
        --     ministérios reais + lifes reais, sem criar pessoa/dados fictícios.
        -- ----------------------------------------------------------------------
        v_owner_person_id := NULL;

        SELECT cm.person_id
        INTO v_owner_person_id
        FROM public.church_memberships cm
        JOIN public.people p ON p.id = cm.person_id
        WHERE cm.church_id = v_church_id
          AND cm.auth_user_id = v_owner_auth_user_id
          AND cm.person_id IS NOT NULL
          AND COALESCE(p.metadata->>'seeded_by', '') <> v_seed_tag
        LIMIT 1;

        IF v_owner_person_id IS NULL THEN
            SELECT p.id
            INTO v_owner_person_id
            FROM public.people p
            WHERE p.church_id = v_church_id
              AND lower(pg_catalog.btrim(coalesce(p.email, ''))) = lower(v_owner_email)
              AND p.situation <> 'archived'
              AND (v_target.slug <> 'paz-mogi' OR COALESCE(p.metadata->>'seeded_by', '') <> v_seed_tag)
            ORDER BY p.created_at ASC
            LIMIT 1;
        END IF;

        IF v_owner_person_id IS NULL AND v_target.slug <> 'paz-mogi' THEN
            INSERT INTO public.people (
                church_id, full_name, preferred_name, email, phone,
                city, state, origin, situation, metadata, created_at, updated_at
            ) VALUES (
                v_church_id,
                v_owner_display_name,
                split_part(v_owner_display_name, ' ', 1),
                v_owner_email,
                v_owner_phone,
                v_target.city,
                v_target.state,
                'manual',
                'active',
                jsonb_build_object('seeded_by', v_seed_tag, 'seed_role', 'owner'),
                now() - interval '180 days',
                now()
            )
            RETURNING id INTO v_owner_person_id;
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.church_memberships cm
            WHERE cm.church_id = v_church_id
              AND cm.auth_user_id = v_owner_auth_user_id
        ) THEN
            UPDATE public.church_memberships
            SET person_id = COALESCE(person_id, v_owner_person_id),
                role = 'owner',
                status = 'active',
                accepted_at = COALESCE(accepted_at, now()),
                suspended_at = NULL,
                updated_at = now()
            WHERE church_id = v_church_id
              AND auth_user_id = v_owner_auth_user_id;
        ELSE
            SELECT EXISTS (
                SELECT 1
                FROM public.church_memberships cm
                WHERE cm.auth_user_id = v_owner_auth_user_id
                  AND cm.is_primary = true
                  AND cm.status = 'active'
            )
            INTO v_has_active_primary;

            INSERT INTO public.church_memberships (
                church_id, auth_user_id, person_id, role, status,
                is_primary, invited_at, accepted_at, metadata, created_at, updated_at
            ) VALUES (
                v_church_id,
                v_owner_auth_user_id,
                v_owner_person_id,
                'owner',
                'active',
                NOT v_has_active_primary,
                now(),
                now(),
                jsonb_build_object('seeded_by', v_seed_tag),
                now(),
                now()
            );
        END IF;

        IF v_target.slug = 'paz-mogi' THEN
            RAISE NOTICE 'Igreja "%" (%): acesso owner preservado; dados fictícios de simulação ignorados (ministérios e Lifes reais intactos).', v_target.church_name, v_church_id;
            CONTINUE;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.2 MODELO DE JORNADA (10 MARCOS) & TIPOS DE EVENTO POR IGREJA
        -- ----------------------------------------------------------------------
        SELECT COUNT(*)
        INTO v_existing_models_count
        FROM public.journey_models jm
        WHERE jm.church_id = v_church_id
          AND jm.status = 'active';

        SELECT jm.id
        INTO v_journey_model_id
        FROM public.journey_models jm
        WHERE jm.church_id = v_church_id
          AND jm.is_default = true
          AND jm.status = 'active'
        ORDER BY jm.version DESC, jm.created_at ASC
        LIMIT 1;

        IF v_existing_models_count = 0 OR v_journey_model_id IS NULL THEN
            INSERT INTO public.journey_models (
                church_id, name, description, is_default, status, version, settings, created_at, updated_at
            ) VALUES (
                v_church_id,
                'Jornada Ministerial Padrão',
                'Modelo canônico de acompanhamento de visitantes e membros com 10 marcos incluindo Teste de Dons.',
                true,
                'active',
                1,
                jsonb_build_object('seeded_by', v_seed_tag),
                now(),
                now()
            )
            ON CONFLICT (church_id, name) DO UPDATE
            SET is_default = true,
                status = 'active',
                updated_at = now()
            RETURNING id INTO v_journey_model_id;

            INSERT INTO public.journey_milestones (
                journey_model_id, internal_key, display_name, description,
                position, icon_name, is_required, is_active, completion_type,
                is_archived, is_custom, created_at, updated_at
            )
            SELECT
                v_journey_model_id,
                m.internal_key,
                m.display_name,
                m.description,
                m.position,
                m.icon_name,
                m.is_required,
                true,
                m.completion_type,
                false,
                false,
                now(),
                now()
            FROM (VALUES
                ('first_contact', 'Primeiro Contato', 'Recepção, acolhimento inicial e contato nas primeiras 24h.', 1, 'handshake', true, 'manual'),
                ('integration', 'Integração', 'Conexão inicial com a igreja e visão da casa.', 2, 'compass', true, 'manual'),
                ('community_life', 'Vida em Comunidade', 'Participação ativa em um Pequeno Grupo / Life.', 3, 'users', true, 'manual'),
                ('baptism', 'Batismo', 'Batismo nas águas como passo público de fé.', 4, 'droplets', false, 'manual'),
                ('growth', 'Crescimento', 'Trilha de discipulado e fundamentos cristãos.', 5, 'book-open', true, 'manual'),
                ('spiritual_gifts_test', 'Teste de Dons', 'Conclusão automática do Teste de Dons Espirituais.', 6, 'sparkles', true, 'spiritual_gifts_test'),
                ('calling_discovery', 'Descoberta do Chamado', 'Alinhamento pastoral e vocacional de dons e propósito.', 7, 'compass', true, 'manual'),
                ('service', 'Serviço Ministerial', 'Ingresso e atuação prática em um ministério da igreja.', 8, 'heart-handshake', true, 'manual'),
                ('leadership', 'Liderança', 'Desenvolvimento e capacitação para liderança.', 9, 'award', false, 'manual'),
                ('multiplication', 'Multiplicação', 'Formação e envio de novos líderes e pequenos grupos.', 10, 'flame', false, 'manual')
            ) AS m(internal_key, display_name, description, position, icon_name, is_required, completion_type)
            WHERE NOT EXISTS (
                SELECT 1
                FROM public.journey_milestones existing_ms
                WHERE existing_ms.journey_model_id = v_journey_model_id
                  AND existing_ms.internal_key = m.internal_key
            );
        END IF;

        -- Garantir todos os journey_event_types essenciais para a igreja
        INSERT INTO public.journey_event_types (
            church_id, internal_key, display_name, description,
            category, icon_name, color_hex, affects_journey, is_system, is_active, settings
        )
        SELECT
            v_church_id,
            et.internal_key,
            et.display_name,
            et.description,
            et.category,
            et.icon_name,
            et.color_hex,
            et.affects_journey,
            true,
            true,
            jsonb_build_object('seeded_by', v_seed_tag)
        FROM (VALUES
            ('journey_started', 'Jornada Ministerial Iniciada', 'Início formal da jornada de acompanhamento na igreja.', 'journey', 'Route', '#0D9488', true),
            ('journey_milestone_completed', 'Etapa da Jornada Concluída', 'Conclusão de um marco na jornada ministerial.', 'journey', 'CheckCircle2', '#059669', true),
            ('spiritual_gifts_test_completed', 'Teste de Dons Concluído', 'Conclusão oficial do Teste de Dons Espirituais.', 'journey', 'Sparkles', '#C4A35A', true),
            ('journey_responsible_changed', 'Responsável pela Jornada Alterado', 'Registro de atribuição ou alteração do discipulador responsável.', 'leadership', 'UserRoundCheck', '#9B7C39', false),
            ('discipleship_meeting', 'Encontro de Discipulado', 'Registro de encontro presencial ou online de discipulado.', 'relationship', 'HeartHandshake', '#122B4A', false),
            ('discipleship_meeting_recorded', 'Encontro de Discipulado Registrado', 'Registro de encontro e acompanhamento no discipulado.', 'relationship', 'HeartHandshake', '#9B7C39', false),
            ('life_meeting_recorded', 'Presença em Encontro de Life', 'Registro de participação em encontro de pequeno grupo.', 'relationship', 'Users', '#122B4A', false),
            ('life_multiplied', 'Multiplicação de Life Group', 'Envio e integração em novo pequeno grupo.', 'relationship', 'Sparkles', '#C4A35A', false),
            ('pastoral_care_recorded', 'Atendimento de Cuidado Registrado', 'Registro operacional ou pastoral de acompanhamento de cuidado.', 'care', 'HeartHandshake', '#0D9488', false)
        ) AS et(internal_key, display_name, description, category, icon_name, color_hex, affects_journey)
        ON CONFLICT (church_id, internal_key) WHERE (church_id IS NOT NULL)
        DO UPDATE SET
            is_active = true,
            updated_at = now();

        SELECT id INTO v_evt_journey_started FROM public.journey_event_types WHERE church_id = v_church_id AND internal_key = 'journey_started' LIMIT 1;
        SELECT id INTO v_evt_gifts_completed FROM public.journey_event_types WHERE church_id = v_church_id AND internal_key = 'spiritual_gifts_test_completed' LIMIT 1;
        SELECT id INTO v_evt_discipleship FROM public.journey_event_types WHERE church_id = v_church_id AND internal_key = 'discipleship_meeting' LIMIT 1;
        SELECT id INTO v_evt_discipleship_rec FROM public.journey_event_types WHERE church_id = v_church_id AND internal_key = 'discipleship_meeting_recorded' LIMIT 1;
        SELECT id INTO v_evt_pastoral_care FROM public.journey_event_types WHERE church_id = v_church_id AND internal_key = 'pastoral_care_recorded' LIMIT 1;

        -- ----------------------------------------------------------------------
        -- 2.3 MINISTÉRIOS (PRESERVA PAZ CHURCH; SEMEIA 10 ONDE HOUVER 0)
        -- ----------------------------------------------------------------------
        SELECT COUNT(*) INTO v_ministries_count FROM public.ministries WHERE church_id = v_church_id;

        IF v_ministries_count = 0 THEN
            INSERT INTO public.ministries (church_id, name, description, is_active, created_at, updated_at)
            SELECT
                v_church_id,
                m.name,
                m.description,
                true,
                now(),
                now()
            FROM (VALUES
                ('Atmosfera', 'Recepção, acolhimento, acomodação no auditório e cuidado na chegada para cultos.'),
                ('Paz Kids', 'Ministério infantil focado em ensino bíblico e cuidado seguro das crianças.'),
                ('Amor em Ação', 'Projetos sociais, cestas básicas, visitas e apoio comunitário.'),
                ('Intercessão', 'Equipe dedicada à oração, clamor pelos pedidos da igreja e cobertura espiritual.'),
                ('Recepção / Informações', 'Atendimento ao público para orientações sobre cursos, eventos e pequenos grupos.'),
                ('Louvor e Adoração', 'Equipe de música, vocal, instrumental e ministração nos cultos.'),
                ('Mídia e Comunicação', 'Fotografia, transmissão ao vivo, redes sociais e comunicação visual.'),
                ('Técnica / Produção', 'Operação de áudio, iluminação, projeção e logística de palco.'),
                ('Jovens', 'Conexão, discipulado e encontros voltados a jovens e adolescentes.'),
                ('Consolidação / Integração', 'Acompanhamento inicial de novos convertidos e visitantes até o pequeno grupo.')
            ) AS m(name, description)
            WHERE NOT EXISTS (
                SELECT 1 FROM public.ministries existing_m
                WHERE existing_m.church_id = v_church_id
                  AND lower(pg_catalog.btrim(existing_m.name)) = lower(m.name)
            );
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.4 LIFES / PEQUENOS GRUPOS (SEMEIA 3 NA KADOSH MOGI QUE TEM 0)
        -- ----------------------------------------------------------------------
        SELECT COUNT(*) INTO v_lifes_count FROM public.lifes WHERE church_id = v_church_id;

        IF v_lifes_count = 0 THEN
            INSERT INTO public.lifes (
                church_id, name, neighborhood, meeting_day, meeting_time, is_active, metadata, created_at, updated_at
            ) VALUES
                (v_church_id, 'PG Esperança', 'Centro', 'quarta', '20:00', true, jsonb_build_object('seeded_by', v_seed_tag), now(), now()),
                (v_church_id, 'PG Família', 'Vila Industrial', 'quinta', '20:00', true, jsonb_build_object('seeded_by', v_seed_tag), now(), now()),
                (v_church_id, 'PG Jovens Kadosh', 'Mogilar', 'sexta', '19:30', true, jsonb_build_object('seeded_by', v_seed_tag), now(), now());
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.5 PESSOAS (SEMEIA 15 REALISTAS QUANDO < 12 PESSOAS E AINDA NÃO SEMEADO)
        -- ----------------------------------------------------------------------
        SELECT COUNT(*)
        INTO v_people_count
        FROM public.people p
        WHERE p.church_id = v_church_id
          AND p.situation <> 'archived';

        SELECT EXISTS (
            SELECT 1
            FROM public.people p
            WHERE p.church_id = v_church_id
              AND p.metadata->>'seeded_by' = v_seed_tag
        )
        INTO v_already_seeded_people;

        IF v_people_count < 12 AND NOT v_already_seeded_people THEN
            FOR v_slot IN
                SELECT * FROM (VALUES
                    (1,  'Pr. Marcos Vinícius Almeida', 'Pr. Marcos', 'sim.01.' || v_target.slug || '@meuchamado.staging', '(11) 98101-' || lpad(v_target.ord::text, 4, '0'), 'active',  'manual',  'pastor',              interval '180 days'),
                    (2,  'Camila Ferreira Nogueira',   'Camila',     'sim.02.' || v_target.slug || '@meuchamado.staging', '(11) 98102-' || lpad(v_target.ord::text, 4, '0'), 'member',  'manual',  'caregiver_leader',    interval '150 days'),
                    (3,  'Lucas Henrique Costa',       'Lucas',      'sim.03.' || v_target.slug || '@meuchamado.staging', '(11) 98103-' || lpad(v_target.ord::text, 4, '0'), 'member',  'manual',  'worship_leader',      interval '140 days'),
                    (4,  'Mariana Souza Oliveira',     'Mariana',    'sim.04.' || v_target.slug || '@meuchamado.staging', '(11) 98104-' || lpad(v_target.ord::text, 4, '0'), 'member',  'life',    'caregiver_life',      interval '130 days'),
                    (5,  'Rafael Mendes Ribeiro',      'Rafael',     'sim.05.' || v_target.slug || '@meuchamado.staging', '(11) 98105-' || lpad(v_target.ord::text, 4, '0'), 'member',  'manual',  'discipler_teacher',   interval '120 days'),
                    (6,  'Beatriz Lima Carvalho',      'Beatriz',    'sim.06.' || v_target.slug || '@meuchamado.staging', '(11) 98106-' || lpad(v_target.ord::text, 4, '0'), 'member',  'manual',  'volunteer_uncovered', interval '90 days'),
                    (7,  'Gabriel Rocha Martins',      'Gabriel',    'sim.07.' || v_target.slug || '@meuchamado.staging', '(11) 98107-' || lpad(v_target.ord::text, 4, '0'), 'member',  'visitor', 'integrating_member',  interval '60 days'),
                    (8,  'Larissa Alves Pereira',      'Larissa',    'sim.08.' || v_target.slug || '@meuchamado.staging', '(11) 98108-' || lpad(v_target.ord::text, 4, '0'), 'member',  'visitor', 'disciple_care',       interval '50 days'),
                    (9,  'Thiago Barbosa Santos',      'Thiago',     'sim.09.' || v_target.slug || '@meuchamado.staging', '(11) 98109-' || lpad(v_target.ord::text, 4, '0'), 'member',  'manual',  'stale_member',        interval '70 days'),
                    (10, 'Juliana Nogueira Dias',      'Juliana',    'sim.10.' || v_target.slug || '@meuchamado.staging', '(11) 98110-' || lpad(v_target.ord::text, 4, '0'), 'active',  'manual',  'gifts_volunteer',     interval '80 days'),
                    (11, 'Matheus Cardoso Teixeira',   'Matheus',    'sim.11.' || v_target.slug || '@meuchamado.staging', '(11) 98111-' || lpad(v_target.ord::text, 4, '0'), 'member',  'life',    'youth_member',        interval '45 days'),
                    (12, 'Fernanda Gomes Duarte',      'Fernanda',   'sim.12.' || v_target.slug || '@meuchamado.staging', '(11) 98112-' || lpad(v_target.ord::text, 4, '0'), 'visitor', 'visitor', 'visitor_sla_ok',      interval '4 hours'),
                    (13, 'Bruno César Monteiro',       'Bruno',      'sim.13.' || v_target.slug || '@meuchamado.staging', '(11) 98113-' || lpad(v_target.ord::text, 4, '0'), 'visitor', 'visitor', 'visitor_sla_warn',    interval '21 hours'),
                    (14, 'Patrícia Helena Castro',     'Patrícia',   'sim.14.' || v_target.slug || '@meuchamado.staging', '(11) 98114-' || lpad(v_target.ord::text, 4, '0'), 'visitor', 'visitor', 'visitor_sla_overdue', interval '36 hours'),
                    (15, 'Eduardo Farias Correia',     'Eduardo',    'sim.15.' || v_target.slug || '@meuchamado.staging', '(11) 98115-' || lpad(v_target.ord::text, 4, '0'), 'visitor', 'visitor', 'visitor_lgpd_denied', interval '10 hours')
                ) AS s(slot_num, full_name, preferred_name, email, phone, situation, origin, seed_role, age_offset)
            LOOP
                INSERT INTO public.people (
                    church_id, full_name, preferred_name, email, phone,
                    city, state, origin, situation, metadata, created_at, updated_at
                ) VALUES (
                    v_church_id,
                    v_slot.full_name,
                    v_slot.preferred_name,
                    v_slot.email,
                    v_slot.phone,
                    v_target.city,
                    v_target.state,
                    v_slot.origin,
                    v_slot.situation,
                    jsonb_build_object(
                        'seeded_by', v_seed_tag,
                        'seed_slot', v_slot.slot_num,
                        'seed_role', v_slot.seed_role
                    ),
                    now() - v_slot.age_offset,
                    now()
                );
            END LOOP;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.6 RESOLVER PESSOAS CHAVE DA IGREJA (SEMEADAS OU EXISTENTES)
        -- ----------------------------------------------------------------------
        SELECT array_agg(p.id ORDER BY COALESCE((p.metadata->>'seed_slot')::int, 999), p.created_at ASC)
        INTO v_non_visitor_ids
        FROM public.people p
        WHERE p.church_id = v_church_id
          AND p.situation IN ('active', 'member');

        SELECT array_agg(p.id ORDER BY COALESCE((p.metadata->>'seed_slot')::int, 999), p.created_at DESC)
        INTO v_visitor_ids
        FROM public.people p
        WHERE p.church_id = v_church_id
          AND p.situation = 'visitor';

        SELECT array_agg(l.id ORDER BY l.created_at ASC)
        INTO v_life_ids
        FROM public.lifes l
        WHERE l.church_id = v_church_id
          AND l.is_active = true;

        SELECT array_agg(m.id ORDER BY m.created_at ASC)
        INTO v_ministry_ids
        FROM public.ministries m
        WHERE m.church_id = v_church_id
          AND m.is_active = true;

        IF v_non_visitor_ids IS NULL OR array_length(v_non_visitor_ids, 1) < 5 THEN
            RAISE NOTICE 'Igreja % sem pessoas suficientes para simulação — pulando.', v_target.church_name;
            CONTINUE;
        END IF;

        -- Mapear papéis determinísticos dentro da igreja
        v_pastor_id              := v_non_visitor_ids[1];
        v_leader1_id             := v_non_visitor_ids[2];
        v_leader2_id             := v_non_visitor_ids[3];
        v_leader3_id             := v_non_visitor_ids[4];
        v_volunteer_uncovered_id := COALESCE(v_non_visitor_ids[6], v_non_visitor_ids[5]);
        v_disciple1_id           := COALESCE(v_non_visitor_ids[7], v_non_visitor_ids[4]);
        v_disciple2_id           := COALESCE(v_non_visitor_ids[8], v_non_visitor_ids[5]);
        v_stale_member_id        := COALESCE(v_non_visitor_ids[9], v_non_visitor_ids[5]);
        v_gifts_member_id        := COALESCE(v_non_visitor_ids[10], v_non_visitor_ids[3]);
        v_extra_member_id        := COALESCE(v_non_visitor_ids[11], v_non_visitor_ids[4]);

        -- ----------------------------------------------------------------------
        -- 2.7 LIDERANÇA DE LIFES + MEMBROS DE LIFES + VÍNCULOS MINISTERIAIS
        -- ----------------------------------------------------------------------
        IF v_life_ids IS NOT NULL THEN
            v_idx := 0;
            FOR v_life IN
                SELECT l.id, l.leader_person_id, l.co_leader_person_id
                FROM public.lifes l
                WHERE l.church_id = v_church_id
                  AND l.is_active = true
                ORDER BY l.created_at ASC
            LOOP
                v_idx := v_idx + 1;
                IF v_life.leader_person_id IS NULL THEN
                    UPDATE public.lifes
                    SET leader_person_id = v_non_visitor_ids[1 + ((v_idx) % LEAST(5, array_length(v_non_visitor_ids, 1)))],
                        co_leader_person_id = COALESCE(co_leader_person_id, v_non_visitor_ids[1 + ((v_idx + 1) % LEAST(5, array_length(v_non_visitor_ids, 1)))]),
                        meeting_day = COALESCE(meeting_day, CASE (v_idx % 3) WHEN 0 THEN 'quinta' WHEN 1 THEN 'quarta' ELSE 'sexta' END),
                        meeting_time = COALESCE(meeting_time, '20:00'),
                        updated_at = now()
                    WHERE id = v_life.id;
                END IF;
            END LOOP;

            -- Garantir participação em life_members para líderes e membros simulados
            FOR v_idx IN 1..LEAST(array_length(v_life_ids, 1), 4)
            LOOP
                SELECT l.leader_person_id, l.co_leader_person_id
                INTO v_life
                FROM public.lifes l
                WHERE l.id = v_life_ids[v_idx];

                IF v_life.leader_person_id IS NOT NULL THEN
                    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
                    VALUES (v_life_ids[v_idx], v_life.leader_person_id, 'leader', now() - interval '60 days')
                    ON CONFLICT (life_id, person_id) DO NOTHING;
                END IF;

                IF v_life.co_leader_person_id IS NOT NULL AND v_life.co_leader_person_id <> v_life.leader_person_id THEN
                    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
                    VALUES (v_life_ids[v_idx], v_life.co_leader_person_id, 'co_leader', now() - interval '55 days')
                    ON CONFLICT (life_id, person_id) DO NOTHING;
                END IF;
            END LOOP;

            IF array_length(v_life_ids, 1) >= 1 THEN
                INSERT INTO public.life_members (life_id, person_id, role, joined_at)
                SELECT v_life_ids[1], pid, 'member', now() - interval '30 days'
                FROM unnest(ARRAY[v_disciple1_id, v_disciple2_id, v_extra_member_id]) AS pid
                WHERE pid IS NOT NULL
                  AND NOT EXISTS (
                      SELECT 1
                      FROM public.life_members lm2
                      JOIN public.lifes l2 ON l2.id = lm2.life_id
                      WHERE l2.church_id = v_church_id
                        AND lm2.person_id = pid
                  )
                ON CONFLICT (life_id, person_id) DO NOTHING;

                IF array_length(v_life_ids, 1) >= 2 THEN
                    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
                    SELECT v_life_ids[2], v_gifts_member_id, 'member', now() - interval '40 days'
                    WHERE v_gifts_member_id IS NOT NULL
                      AND NOT EXISTS (
                          SELECT 1
                          FROM public.life_members lm2
                          JOIN public.lifes l2 ON l2.id = lm2.life_id
                          WHERE l2.church_id = v_church_id
                            AND lm2.person_id = v_gifts_member_id
                      )
                    ON CONFLICT (life_id, person_id) DO NOTHING;
                END IF;
            END IF;
        END IF;

        -- Vínculos Ministeriais (ministry_memberships) quando ausentes na igreja
        IF v_ministry_ids IS NOT NULL AND array_length(v_ministry_ids, 1) >= 1
           AND NOT EXISTS (SELECT 1 FROM public.ministry_memberships mm WHERE mm.church_id = v_church_id) THEN
            FOR v_idx IN 1..LEAST(array_length(v_ministry_ids, 1), 6)
            LOOP
                INSERT INTO public.ministry_memberships (
                    church_id, ministry_id, person_id, role, status, joined_at
                )
                SELECT
                    v_church_id,
                    v_ministry_ids[v_idx],
                    v_non_visitor_ids[1 + ((v_idx) % LEAST(5, array_length(v_non_visitor_ids, 1)))],
                    'leader',
                    'active',
                    now() - interval '60 days'
                WHERE NOT EXISTS (
                    SELECT 1 FROM public.ministry_memberships mm
                    WHERE mm.church_id = v_church_id
                      AND mm.ministry_id = v_ministry_ids[v_idx]
                      AND mm.person_id = v_non_visitor_ids[1 + ((v_idx) % LEAST(5, array_length(v_non_visitor_ids, 1)))]
                      AND mm.status = 'active'
                );
            END LOOP;

            -- Voluntário descoberto (v_volunteer_uncovered_id) para aparecer em Cobertura P1
            INSERT INTO public.ministry_memberships (church_id, ministry_id, person_id, role, status, joined_at)
            SELECT v_church_id, v_ministry_ids[LEAST(7, array_length(v_ministry_ids, 1))], v_volunteer_uncovered_id, 'member', 'active', now() - interval '25 days'
            WHERE NOT EXISTS (
                SELECT 1 FROM public.ministry_memberships mm
                WHERE mm.church_id = v_church_id
                  AND mm.ministry_id = v_ministry_ids[LEAST(7, array_length(v_ministry_ids, 1))]
                  AND mm.person_id = v_volunteer_uncovered_id
                  AND mm.status = 'active'
            );

            -- Voluntários adicionais em ministérios
            INSERT INTO public.ministry_memberships (church_id, ministry_id, person_id, role, status, joined_at)
            SELECT v_church_id, v_ministry_ids[LEAST(2, array_length(v_ministry_ids, 1))], v_gifts_member_id, 'member', 'active', now() - interval '30 days'
            WHERE NOT EXISTS (
                SELECT 1 FROM public.ministry_memberships mm
                WHERE mm.church_id = v_church_id
                  AND mm.ministry_id = v_ministry_ids[LEAST(2, array_length(v_ministry_ids, 1))]
                  AND mm.person_id = v_gifts_member_id
                  AND mm.status = 'active'
            );
        END IF;

        -- Garantir participação ativa do proprietário (v_owner_person_id) em Life e Ministério
        -- (inclusive em igrejas que já possuíam Lifes/Ministérios como Paz Church Mogi das Cruzes)
        IF v_owner_person_id IS NOT NULL THEN
            IF v_life_ids IS NOT NULL AND array_length(v_life_ids, 1) >= 1
               AND NOT EXISTS (
                   SELECT 1
                   FROM public.life_members lm_own
                   JOIN public.lifes l_own ON l_own.id = lm_own.life_id
                   WHERE l_own.church_id = v_church_id
                     AND lm_own.person_id = v_owner_person_id
               ) THEN
                INSERT INTO public.life_members (life_id, person_id, role, joined_at)
                VALUES (v_life_ids[1], v_owner_person_id, 'co_leader', now() - interval '90 days')
                ON CONFLICT (life_id, person_id) DO NOTHING;
            END IF;

            IF v_ministry_ids IS NOT NULL AND array_length(v_ministry_ids, 1) >= 1
               AND NOT EXISTS (
                   SELECT 1
                   FROM public.ministry_memberships mm_own
                   WHERE mm_own.church_id = v_church_id
                     AND mm_own.person_id = v_owner_person_id
                     AND mm_own.status = 'active'
               ) THEN
                INSERT INTO public.ministry_memberships (
                    church_id, ministry_id, person_id, role, status, joined_at
                ) VALUES (
                    v_church_id, v_ministry_ids[1], v_owner_person_id, 'leader', 'active', now() - interval '90 days'
                );
            END IF;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.8 CUIDADORES DE REFERÊNCIA & VÍNCULOS DE CUIDADO
        -- (Executa antes de next_steps para satisfazer validate_next_step_responsible_membership)
        -- ----------------------------------------------------------------------
        INSERT INTO public.caregiver_profiles (
            church_id, person_id, status, approved_by_user_id, approved_at,
            supervisor_person_id, training_notes, max_care_load, created_at, updated_at
        ) VALUES
            (
                v_church_id, v_leader1_id, 'approved', v_owner_auth_user_id, now() - interval '30 days',
                v_pastor_id, 'Capacitação oficial de Cuidadores de Referência (Simulação Staging).', 8, now() - interval '30 days', now()
            ),
            (
                v_church_id, v_leader3_id, 'approved', v_owner_auth_user_id, now() - interval '25 days',
                v_pastor_id, 'Capacitação oficial de Cuidadores de Referência (Simulação Staging).', 6, now() - interval '25 days', now()
            )
        ON CONFLICT (church_id, person_id) DO NOTHING;

        SELECT id INTO v_caregiver1_profile_id FROM public.caregiver_profiles WHERE church_id = v_church_id AND person_id = v_leader1_id LIMIT 1;
        SELECT id INTO v_caregiver2_profile_id FROM public.caregiver_profiles WHERE church_id = v_church_id AND person_id = v_leader3_id LIMIT 1;

        IF v_caregiver1_profile_id IS NOT NULL AND v_disciple1_id IS DISTINCT FROM v_leader1_id
           AND NOT EXISTS (
               SELECT 1 FROM public.person_caregiver_assignments pca
               WHERE pca.church_id = v_church_id AND pca.person_id = v_disciple1_id AND pca.status = 'active'
           ) THEN
            INSERT INTO public.person_caregiver_assignments (
                church_id, person_id, caregiver_profile_id, supervisor_person_id,
                status, started_at, handoff_notes
            ) VALUES (
                v_church_id, v_disciple1_id, v_caregiver1_profile_id, v_pastor_id,
                'active', now() - interval '14 days', 'Acompanhamento de integração inicial e participação em pequeno grupo.'
            );
        END IF;

        IF v_caregiver2_profile_id IS NOT NULL AND v_disciple2_id IS DISTINCT FROM v_leader3_id
           AND NOT EXISTS (
               SELECT 1 FROM public.person_caregiver_assignments pca
               WHERE pca.church_id = v_church_id AND pca.person_id = v_disciple2_id AND pca.status = 'active'
           ) THEN
            INSERT INTO public.person_caregiver_assignments (
                church_id, person_id, caregiver_profile_id, supervisor_person_id,
                status, started_at, handoff_notes
            ) VALUES (
                v_church_id, v_disciple2_id, v_caregiver2_profile_id, v_pastor_id,
                'active', now() - interval '10 days', 'Cuidado próximo quinzenal e encaminhamento para discipulado.'
            );
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.9 VISITANTES LGPD, SLA 24H E TENTATIVAS DE CONTATO
        -- ----------------------------------------------------------------------
        IF v_visitor_ids IS NOT NULL AND array_length(v_visitor_ids, 1) >= 1 THEN
            v_vis1_id := v_visitor_ids[1];
            v_vis2_id := CASE WHEN array_length(v_visitor_ids, 1) >= 2 THEN v_visitor_ids[2] ELSE NULL END;
            v_vis3_id := CASE WHEN array_length(v_visitor_ids, 1) >= 3 THEN v_visitor_ids[3] ELSE NULL END;
            v_vis4_id := CASE WHEN array_length(v_visitor_ids, 1) >= 4 THEN v_visitor_ids[4] ELSE NULL END;

            -- Visitante 1: Consentimento granted, SLA em dia (+20h), 1 tentativa (no_answer)
            IF v_vis1_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.person_contact_consents pcc WHERE pcc.church_id = v_church_id AND pcc.person_id = v_vis1_id
            ) THEN
                INSERT INTO public.person_contact_consents (
                    church_id, person_id, purpose, status, channel_preference, visit_origin,
                    origin_details, granted_at, registered_by_auth_user_id, notes, metadata
                ) VALUES (
                    v_church_id, v_vis1_id, 'welcome_contact', 'granted', 'whatsapp', 'sunday_service',
                    'Culto de Domingo à noite', now() - interval '4 hours', v_owner_auth_user_id,
                    'Visitante autorizou contato via WhatsApp.', jsonb_build_object('seeded_by', v_seed_tag)
                );

                INSERT INTO public.next_steps (
                    church_id, person_id, title, description, reason, priority, origin, status,
                    visibility, responsible_person_id, due_at, started_at, created_by_auth_user_id, metadata
                ) VALUES (
                    v_church_id, v_vis1_id, 'Primeiro Contato com Visitante',
                    'Boas-vindas e convite para o próximo encontro de integração.',
                    'Primeiro contato autorizado em até 24 horas (LGPD).',
                    'high', 'module', 'in_progress', 'pastoral', v_leader1_id,
                    now() + interval '20 hours', now() - interval '2 hours', v_owner_auth_user_id,
                    jsonb_build_object('module', 'visitors', 'source', 'visitor_reception', 'seeded_by', v_seed_tag)
                )
                RETURNING id INTO v_vis_step_id;

                INSERT INTO public.welcome_contact_attempts (
                    church_id, person_id, next_step_id, responsible_person_id, attempted_by_user_id,
                    attempted_at, channel, outcome, next_action, notes
                ) VALUES (
                    v_church_id, v_vis1_id, v_vis_step_id, v_leader1_id, v_owner_auth_user_id,
                    now() - interval '2 hours', 'whatsapp', 'no_answer',
                    'Enviar mensagem cordial no início da noite.', 'Primeira tentativa realizada dentro do SLA.'
                );
            END IF;

            -- Visitante 2: Consentimento granted, SLA alerta <4h (+3h), 1 tentativa (message_sent)
            IF v_vis2_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.person_contact_consents pcc WHERE pcc.church_id = v_church_id AND pcc.person_id = v_vis2_id
            ) THEN
                INSERT INTO public.person_contact_consents (
                    church_id, person_id, purpose, status, channel_preference, visit_origin,
                    origin_details, granted_at, registered_by_auth_user_id, notes, metadata
                ) VALUES (
                    v_church_id, v_vis2_id, 'welcome_contact', 'granted', 'whatsapp', 'life_group',
                    'Convidado por participante do pequeno grupo', now() - interval '21 hours', v_owner_auth_user_id,
                    'Autorizou contato para conhecer o grupo da semana.', jsonb_build_object('seeded_by', v_seed_tag)
                );

                INSERT INTO public.next_steps (
                    church_id, person_id, title, description, reason, priority, origin, status,
                    visibility, responsible_person_id, due_at, created_by_auth_user_id, metadata
                ) VALUES (
                    v_church_id, v_vis2_id, 'Primeiro Contato com Visitante',
                    'Confirmar recepção e convidar para o próximo café de integração.',
                    'SLA 24h próximo do vencimento (<4h).',
                    'high', 'module', 'pending', 'pastoral', v_leader1_id,
                    now() + interval '3 hours', v_owner_auth_user_id,
                    jsonb_build_object('module', 'visitors', 'source', 'visitor_reception', 'seeded_by', v_seed_tag)
                )
                RETURNING id INTO v_vis_step_id;

                INSERT INTO public.welcome_contact_attempts (
                    church_id, person_id, next_step_id, responsible_person_id, attempted_by_user_id,
                    attempted_at, channel, outcome, next_action, notes
                ) VALUES (
                    v_church_id, v_vis2_id, v_vis_step_id, v_leader1_id, v_owner_auth_user_id,
                    now() - interval '6 hours', 'whatsapp', 'message_sent',
                    'Aguardar confirmação de horário.', 'Mensagem de boas-vindas enviada.'
                );
            END IF;

            -- Visitante 3: Consentimento granted, SLA vencido (-12h), vínculo de cuidador + tentativa needs_callback
            IF v_vis3_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.person_contact_consents pcc WHERE pcc.church_id = v_church_id AND pcc.person_id = v_vis3_id
            ) THEN
                INSERT INTO public.person_contact_consents (
                    church_id, person_id, purpose, status, channel_preference, visit_origin,
                    origin_details, granted_at, registered_by_auth_user_id, notes, metadata
                ) VALUES (
                    v_church_id, v_vis3_id, 'welcome_contact', 'granted', 'phone_call', 'event',
                    'Culto Especial / Conferência', now() - interval '36 hours', v_owner_auth_user_id,
                    'Solicitou ligação telefônica no período da tarde.', jsonb_build_object('seeded_by', v_seed_tag)
                );

                INSERT INTO public.next_steps (
                    church_id, person_id, title, description, reason, priority, origin, status,
                    visibility, responsible_person_id, due_at, created_by_auth_user_id, metadata
                ) VALUES (
                    v_church_id, v_vis3_id, 'Primeiro Contato com Visitante',
                    'Retornar ligação de acolhimento e encaminhar para cuidador.',
                    'SLA 24h vencido — prioridade de retorno.',
                    'urgent', 'module', 'pending', 'pastoral', v_leader3_id,
                    now() - interval '12 hours', v_owner_auth_user_id,
                    jsonb_build_object('module', 'visitors', 'source', 'visitor_reception', 'seeded_by', v_seed_tag)
                )
                RETURNING id INTO v_vis_step_id;

                INSERT INTO public.welcome_contact_attempts (
                    church_id, person_id, next_step_id, responsible_person_id, attempted_by_user_id,
                    attempted_at, channel, outcome, next_action, notes
                ) VALUES (
                    v_church_id, v_vis3_id, v_vis_step_id, v_leader3_id, v_owner_auth_user_id,
                    now() - interval '18 hours', 'phone_call', 'needs_callback',
                    'Retornar às 15h conforme combinado.', 'Atendeu rapidamente e pediu retorno à tarde.'
                );
            END IF;

            -- Visitante 4: Consentimento denied (LGPD bloqueado — zero tarefas geradas)
            IF v_vis4_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.person_contact_consents pcc WHERE pcc.church_id = v_church_id AND pcc.person_id = v_vis4_id
            ) THEN
                INSERT INTO public.person_contact_consents (
                    church_id, person_id, purpose, status, channel_preference, visit_origin,
                    origin_details, granted_at, registered_by_auth_user_id, notes, metadata
                ) VALUES (
                    v_church_id, v_vis4_id, 'welcome_contact', 'denied', 'none', 'sunday_service',
                    'Culto de Domingo manhã', now() - interval '10 hours', v_owner_auth_user_id,
                    'Visitante optou por não receber contato neste momento.', jsonb_build_object('seeded_by', v_seed_tag)
                );
            END IF;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.10 JORNADAS, TESTE DE DONS, DISCIPULADO E CUIDADOS (COM SIGILO PASTORAL)
        -- ----------------------------------------------------------------------
        v_disc_target_ids := ARRAY[
            v_leader2_id,
            v_disciple1_id,
            v_disciple2_id,
            v_gifts_member_id,
            v_stale_member_id,
            v_extra_member_id
        ];

        FOR v_disc_idx IN 1..array_length(v_disc_target_ids, 1)
        LOOP
            v_disc_id := v_disc_target_ids[v_disc_idx];
            IF v_disc_id IS NULL THEN CONTINUE; END IF;

            -- Pular se esta pessoa já teve outra entrada neste array ou já possui jornada ativa
            IF EXISTS (
                SELECT 1 FROM public.person_journeys pj
                WHERE pj.person_id = v_disc_id
                  AND pj.status IN ('not_started', 'active', 'paused')
            ) THEN
                CONTINUE;
            END IF;

            -- Definir perfil de progresso e dons por índice
            v_disc_include_gifts := (v_disc_idx IN (1, 2, 4));
            v_disc_steps_done := CASE v_disc_idx
                WHEN 1 THEN 7
                WHEN 2 THEN 6
                WHEN 3 THEN 3
                WHEN 4 THEN 6
                WHEN 5 THEN 2
                ELSE 4
            END;
            v_disc_responsible_id := CASE
                WHEN v_disc_idx = 5 THEN NULL
                WHEN v_disc_idx IN (2, 3) THEN v_leader1_id
                ELSE v_leader3_id
            END;

            INSERT INTO public.person_journeys (
                church_id, person_id, journey_model_id, responsible_person_id,
                status, started_at, last_progress_at, progress_percent, notes, metadata, created_at, updated_at
            ) VALUES (
                v_church_id,
                v_disc_id,
                v_journey_model_id,
                v_disc_responsible_id,
                'active',
                now() - interval '35 days',
                CASE WHEN v_disc_idx = 5 THEN now() - interval '45 days' ELSE now() - interval '2 days' END,
                0,
                CASE
                    WHEN v_disc_idx IN (2, 3) THEN 'Acompanhamento pastoral reservado: família em adaptação à cidade; orar juntos quinzenalmente.'
                    ELSE NULL
                END,
                jsonb_build_object('seeded_by', v_seed_tag),
                now() - interval '35 days',
                now()
            )
            ON CONFLICT (person_id, journey_model_id) DO NOTHING
            RETURNING id INTO v_pj_id;

            IF v_pj_id IS NULL THEN CONTINUE; END IF;

            v_current_ms_id := NULL;
            v_total_req := 0;
            v_done_req := 0;
            v_step_idx := 0;

            FOR v_ms IN
                SELECT jm.id, jm.internal_key, jm.is_required, jm.position
                FROM public.journey_milestones jm
                WHERE jm.journey_model_id = v_journey_model_id
                  AND jm.is_archived = false
                  AND jm.is_active = true
                ORDER BY jm.position ASC
            LOOP
                v_step_idx := v_step_idx + 1;
                IF v_ms.is_required THEN
                    v_total_req := v_total_req + 1;
                END IF;

                IF (v_ms.internal_key = 'spiritual_gifts_test' AND v_disc_include_gifts)
                   OR (v_ms.internal_key <> 'spiritual_gifts_test' AND v_step_idx <= v_disc_steps_done) THEN
                    IF v_ms.is_required THEN
                        v_done_req := v_done_req + 1;
                    END IF;

                    INSERT INTO public.person_journey_milestones (
                        person_journey_id, milestone_id, status, started_at, completed_at,
                        completion_source, metadata
                    ) VALUES (
                        v_pj_id,
                        v_ms.id,
                        'completed',
                        now() - interval '25 days',
                        now() - interval '5 days',
                        CASE WHEN v_ms.internal_key = 'spiritual_gifts_test' THEN 'module' ELSE 'manual' END,
                        jsonb_build_object('seeded_by', v_seed_tag)
                    )
                    ON CONFLICT (person_journey_id, milestone_id) DO NOTHING;
                ELSE
                    IF v_current_ms_id IS NULL THEN
                        v_current_ms_id := v_ms.id;
                    END IF;

                    INSERT INTO public.person_journey_milestones (
                        person_journey_id, milestone_id, status, started_at, metadata
                    ) VALUES (
                        v_pj_id,
                        v_ms.id,
                        CASE WHEN v_current_ms_id = v_ms.id THEN 'in_progress' ELSE 'pending' END,
                        CASE WHEN v_current_ms_id = v_ms.id THEN now() - interval '3 days' ELSE NULL END,
                        jsonb_build_object('seeded_by', v_seed_tag)
                    )
                    ON CONFLICT (person_journey_id, milestone_id) DO NOTHING;
                END IF;
            END LOOP;

            v_progress := CASE
                WHEN v_total_req > 0 THEN ROUND((v_done_req::numeric / v_total_req::numeric) * 100.00, 2)
                ELSE 0
            END;

            UPDATE public.person_journeys
            SET current_milestone_id = v_current_ms_id,
                progress_percent = v_progress,
                updated_at = now()
            WHERE id = v_pj_id;

            -- Evento de início de jornada
            IF v_evt_journey_started IS NOT NULL THEN
                INSERT INTO public.journey_events (
                    church_id, person_id, person_journey_id, event_type_id,
                    title, description, occurred_at, origin, source_table, source_record_id,
                    created_by_person_id, visibility, status, metadata
                ) VALUES (
                    v_church_id, v_disc_id, v_pj_id, v_evt_journey_started,
                    'Jornada Ministerial iniciada',
                    'Pessoa integrada ao acompanhamento oficial da igreja.',
                    CASE WHEN v_disc_idx = 5 THEN now() - interval '45 days' ELSE now() - interval '30 days' END,
                    'manual', v_source_table, v_church_id::text || ':jstart:' || v_disc_id::text,
                    v_pastor_id, 'leaders', 'valid', jsonb_build_object('seeded_by', v_seed_tag)
                )
                ON CONFLICT (source_table, source_record_id) DO NOTHING;
            END IF;

            -- Teste de Dons Espirituais concluído (3 pessoas por igreja)
            IF v_disc_include_gifts AND NOT EXISTS (
                SELECT 1 FROM public.results r WHERE r.church_id = v_church_id AND r.person_id = v_disc_id
            ) THEN
                SELECT
                    p.full_name AS full_name,
                    COALESCE(NULLIF(btrim(p.phone), ''), '(11) 99000-0000') AS whatsapp,
                    COALESCE(NULLIF(btrim(p.email), ''), 'membro@meuchamado.staging') AS email
                INTO v_person
                FROM public.people p
                WHERE p.id = v_disc_id;

                v_gift_profile_idx := CASE v_disc_idx WHEN 1 THEN 1 WHEN 2 THEN 2 ELSE 3 END;

                IF v_gift_profile_idx = 1 THEN
                    v_scores := '{"fe":67,"cura":40,"ensino":60,"exortacao":73,"lideranca":87,"pastoreio":60,"sabedoria":53,"evangelismo":80,"intercessao":47,"conhecimento":67,"contribuicao":53,"misericordia":53,"administracao":67,"discernimento":60,"hospitalidade":47,"socorro_ajuda":53,"servico_pratico":60,"missionario_apostolado":67}'::jsonb;
                    v_top_gifts := '["lideranca","evangelismo","exortacao","fe","conhecimento","administracao","missionario_apostolado","ensino","pastoreio","discernimento","servico_pratico","sabedoria","contribuicao","misericordia","socorro_ajuda","intercessao","hospitalidade","cura"]'::jsonb;
                ELSIF v_gift_profile_idx = 2 THEN
                    v_scores := '{"fe":53,"cura":33,"ensino":60,"exortacao":67,"lideranca":53,"pastoreio":67,"sabedoria":53,"evangelismo":60,"intercessao":60,"conhecimento":53,"contribuicao":47,"misericordia":73,"administracao":40,"discernimento":53,"hospitalidade":87,"socorro_ajuda":80,"servico_pratico":73,"missionario_apostolado":47}'::jsonb;
                    v_top_gifts := '["hospitalidade","socorro_ajuda","misericordia","servico_pratico","exortacao","pastoreio","ensino","evangelismo","intercessao","fe","sabedoria","conhecimento","discernimento","lideranca","contribuicao","missionario_apostolado","administracao","cura"]'::jsonb;
                ELSE
                    v_scores := '{"fe":60,"cura":47,"ensino":87,"exortacao":73,"lideranca":60,"pastoreio":80,"sabedoria":73,"evangelismo":53,"intercessao":67,"conhecimento":80,"contribuicao":53,"misericordia":67,"administracao":53,"discernimento":60,"hospitalidade":60,"socorro_ajuda":53,"servico_pratico":47,"missionario_apostolado":53}'::jsonb;
                    v_top_gifts := '["ensino","pastoreio","conhecimento","exortacao","sabedoria","intercessao","misericordia","fe","lideranca","discernimento","hospitalidade","evangelismo","contribuicao","administracao","socorro_ajuda","missionario_apostolado","cura","servico_pratico"]'::jsonb;
                END IF;

                INSERT INTO public.participants (
                    name, whatsapp, email, church, city, created_at, person_id, church_id, completed_at
                ) VALUES (
                    v_person.full_name, v_person.whatsapp, v_person.email, v_target.church_name, v_target.city,
                    now() - interval '6 days', v_disc_id, v_church_id, now() - interval '5 days'
                )
                RETURNING id INTO v_participant_id;

                INSERT INTO public.results (
                    participant_id, answers, scores, top_gifts, created_at, person_id, church_id
                ) VALUES (
                    v_participant_id, v_answers, v_scores, v_top_gifts, now() - interval '5 days', v_disc_id, v_church_id
                )
                RETURNING id INTO v_result_id;

                IF v_evt_gifts_completed IS NOT NULL THEN
                    INSERT INTO public.journey_events (
                        church_id, person_id, person_journey_id, event_type_id,
                        title, description, occurred_at, origin, source_table, source_record_id,
                        created_by_person_id, visibility, status, metadata
                    ) VALUES (
                        v_church_id, v_disc_id, v_pj_id, v_evt_gifts_completed,
                        'Teste de Dons concluído',
                        'Mapeamento oficial de 18 dons espirituais concluído e sincronizado.',
                        now() - interval '5 days',
                        'assessments', v_source_table, v_church_id::text || ':gifts:' || v_disc_id::text,
                        v_disc_id, 'person', 'valid',
                        jsonb_build_object('seeded_by', v_seed_tag, 'participant_id', v_participant_id, 'result_id', v_result_id)
                    )
                    ON CONFLICT (source_table, source_record_id) DO NOTHING;
                END IF;
            END IF;

            -- Encontros de Discipulado (operacional 'leaders' + nota confidencial 'pastoral')
            IF v_disc_idx IN (2, 3, 4) AND v_evt_discipleship IS NOT NULL THEN
                INSERT INTO public.journey_events (
                    church_id, person_id, person_journey_id, event_type_id,
                    title, description, occurred_at, origin, source_table, source_record_id,
                    created_by_person_id, visibility, status, metadata
                ) VALUES (
                    v_church_id, v_disc_id, v_pj_id, v_evt_discipleship,
                    'Encontro de Discipulado — Fundamentos da Fé',
                    'Conversa presencial sobre vida devocional, leitura bíblica e comunhão no pequeno grupo.',
                    now() - interval '7 days',
                    'discipleship', v_source_table, v_church_id::text || ':disc_op:' || v_disc_id::text,
                    COALESCE(v_disc_responsible_id, v_pastor_id), 'leaders', 'valid',
                    jsonb_build_object('module', 'discipleship', 'seeded_by', v_seed_tag)
                )
                ON CONFLICT (source_table, source_record_id) DO NOTHING;

                IF v_evt_discipleship_rec IS NOT NULL THEN
                    INSERT INTO public.journey_events (
                        church_id, person_id, person_journey_id, event_type_id,
                        title, description, occurred_at, origin, source_table, source_record_id,
                        created_by_person_id, visibility, status, metadata
                    ) VALUES (
                        v_church_id, v_disc_id, v_pj_id, v_evt_discipleship_rec,
                        'Encontro de Discipulado — Consolidação Prática',
                        'Revisão de próximos passos e alinhamento de serviço voluntário na igreja.',
                        now() - interval '2 days',
                        'discipleship', v_source_table, v_church_id::text || ':disc_rec:' || v_disc_id::text,
                        COALESCE(v_disc_responsible_id, v_pastor_id), 'leaders', 'valid',
                        jsonb_build_object('module', 'discipleship', 'seeded_by', v_seed_tag)
                    )
                    ON CONFLICT (source_table, source_record_id) DO NOTHING;
                END IF;

                IF v_disc_idx IN (2, 3) THEN
                    INSERT INTO public.journey_events (
                        church_id, person_id, person_journey_id, event_type_id,
                        title, description, occurred_at, origin, source_table, source_record_id,
                        created_by_person_id, visibility, status, metadata
                    ) VALUES (
                        v_church_id, v_disc_id, v_pj_id, v_evt_discipleship,
                        'Nota Confidencial de Discipulado',
                        'Registro restrito ao corpo pastoral: compartilhou desafios emocionais recentes e solicitou cobertura em oração.',
                        now() - interval '2 days',
                        'discipleship', v_source_table, v_church_id::text || ':disc_past:' || v_disc_id::text,
                        v_pastor_id, 'pastoral', 'valid',
                        jsonb_build_object('module', 'discipleship', 'confidential', true, 'seeded_by', v_seed_tag)
                    )
                    ON CONFLICT (source_table, source_record_id) DO NOTHING;
                END IF;
            END IF;

            -- Atendimentos de Cuidado (caregiver_profiles/assignments + journey_events 'pastoral_care' com sigilo + next_steps)
            IF v_disc_idx IN (2, 3) AND v_evt_pastoral_care IS NOT NULL THEN
                INSERT INTO public.journey_events (
                    church_id, person_id, person_journey_id, event_type_id,
                    title, description, occurred_at, origin, source_table, source_record_id,
                    created_by_person_id, visibility, status, metadata
                ) VALUES
                    (
                        v_church_id, v_disc_id, v_pj_id, v_evt_pastoral_care,
                        'Acompanhamento de Cuidado Integral',
                        'Check-in de acolhimento realizado pelo cuidador de referência sem pendências urgentes.',
                        now() - interval '4 days',
                        'pastoral_care', v_source_table, v_church_id::text || ':care_op:' || v_disc_id::text,
                        v_leader1_id, 'leaders', 'valid',
                        jsonb_build_object('module', 'caregivers', 'seeded_by', v_seed_tag)
                    ),
                    (
                        v_church_id, v_disc_id, v_pj_id, v_evt_pastoral_care,
                        'Atendimento Pastoral Sigiloso',
                        'Orientação pastoral reservada sobre reconciliação familiar; visível exclusivamente para pastores e owner.',
                        now() - interval '3 days',
                        'pastoral_care', v_source_table, v_church_id::text || ':care_past:' || v_disc_id::text,
                        v_pastor_id, 'pastoral', 'valid',
                        jsonb_build_object('module', 'caregivers', 'confidential', true, 'seeded_by', v_seed_tag)
                    )
                ON CONFLICT (source_table, source_record_id) DO NOTHING;
            END IF;
        END LOOP;

        -- Próximos passos abertos e concluídos de Discipulado, Cuidados e Ministério (idempotentes)
        IF NOT EXISTS (
            SELECT 1 FROM public.next_steps ns
            WHERE ns.church_id = v_church_id
              AND ns.metadata->>'seeded_by' = v_seed_tag
              AND COALESCE(ns.metadata->>'module', '') IN ('discipleship', 'caregivers', 'ministries')
        ) THEN
            INSERT INTO public.next_steps (
                church_id, person_id, action_key, title, description, reason,
                priority, origin, status, visibility, responsible_person_id,
                due_at, completed_at, completion_notes, created_by_auth_user_id, metadata
            ) VALUES
                (
                    v_church_id, v_disciple1_id, 'start_discipleship',
                    'Acompanhamento pós-encontro de discipulado',
                    'Revisar leitura dos capítulos 1 a 3 e confirmar presença no pequeno grupo.',
                    'Continuidade combinada no encontro semanal.',
                    'medium', 'module', 'pending', 'leaders', v_leader1_id,
                    now() + interval '5 days', NULL, NULL, v_owner_auth_user_id,
                    jsonb_build_object('module', 'discipleship', 'seeded_by', v_seed_tag)
                ),
                (
                    v_church_id, v_disciple2_id, 'pastoral_care_follow_up',
                    'Encaminhamento Pastoral Solicitado (Cuidador)',
                    'Agendar conversa pastoral reservada de acompanhamento familiar.',
                    'Solicitação de intervenção pastoral pelo cuidador.',
                    'urgent', 'module', 'pending', 'pastoral', v_leader1_id,
                    now() + interval '2 days', NULL, NULL, v_owner_auth_user_id,
                    jsonb_build_object('module', 'caregivers', 'source', 'pastoral_referral', 'seeded_by', v_seed_tag)
                ),
                (
                    v_church_id, v_gifts_member_id, 'invite_to_ministry',
                    'Integração ao Ministério após Teste de Dons',
                    'Convidar para experiência prática alinhada aos dons identificados.',
                    'Perfil de dons concluído com afinidade ministerial.',
                    'medium', 'manual', 'completed', 'leaders', v_leader3_id,
                    now() - interval '6 days', now() - interval '4 days',
                    'Pessoa integrada e escalada na equipe ministerial.', v_owner_auth_user_id,
                    jsonb_build_object('module', 'ministries', 'seeded_by', v_seed_tag)
                );
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.11 BLOCO 2: ENCONTROS & PRESENÇA DE LIFES (life_meetings + attendances)
        -- ----------------------------------------------------------------------
        IF v_life_ids IS NOT NULL AND array_length(v_life_ids, 1) >= 1
           AND NOT EXISTS (SELECT 1 FROM public.life_meetings lm WHERE lm.church_id = v_church_id) THEN
            INSERT INTO public.life_meetings (
                church_id, life_id, meeting_date, topic, notes, visitors_count, created_by_user_id
            ) VALUES (
                v_church_id,
                v_life_ids[1],
                CURRENT_DATE - 7,
                'Comunhão que Transforma',
                'Encontro com dinâmica de integração e oração pelos visitantes.',
                3,
                v_owner_auth_user_id
            )
            RETURNING id INTO v_meeting_id;

            INSERT INTO public.life_meeting_attendances (church_id, meeting_id, person_id, present, notes)
            VALUES
                (v_church_id, v_meeting_id, v_leader1_id, true, 'Liderança presente'),
                (v_church_id, v_meeting_id, v_disciple1_id, true, NULL),
                (v_church_id, v_meeting_id, v_disciple2_id, true, NULL),
                (v_church_id, v_meeting_id, v_extra_member_id, false, 'Justificou ausência por trabalho')
            ON CONFLICT (meeting_id, person_id) DO NOTHING;

            INSERT INTO public.life_meetings (
                church_id, life_id, meeting_date, topic, notes, visitors_count, created_by_user_id
            ) VALUES (
                v_church_id,
                v_life_ids[LEAST(2, array_length(v_life_ids, 1))],
                CURRENT_DATE - 3,
                'Descobrindo Nosso Propósito em Cristo',
                'Estudo prático sobre dons e serviço mútuo.',
                2,
                v_owner_auth_user_id
            )
            RETURNING id INTO v_meeting_id;

            INSERT INTO public.life_meeting_attendances (church_id, meeting_id, person_id, present, notes)
            VALUES
                (v_church_id, v_meeting_id, v_leader3_id, true, 'Facilitou o estudo'),
                (v_church_id, v_meeting_id, v_gifts_member_id, true, NULL),
                (v_church_id, v_meeting_id, v_volunteer_uncovered_id, true, NULL)
            ON CONFLICT (meeting_id, person_id) DO NOTHING;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.12 BLOCO 3A: ESCALAS MINISTERIAIS (ministry_scales + scale_assignments)
        -- ----------------------------------------------------------------------
        IF v_ministry_ids IS NOT NULL AND array_length(v_ministry_ids, 1) >= 1
           AND (SELECT COUNT(*) FROM public.ministry_scales ms WHERE ms.church_id = v_church_id) < 3 THEN
            FOR v_scale_idx IN 1..3
            LOOP
                INSERT INTO public.ministry_scales (
                    church_id, ministry_id, event_name, event_date, start_time, end_time,
                    status, notes, metadata
                ) VALUES (
                    v_church_id,
                    v_ministry_ids[1 + ((v_scale_idx - 1) % array_length(v_ministry_ids, 1))],
                    CASE v_scale_idx
                        WHEN 1 THEN 'Culto de Domingo — Manhã'
                        WHEN 2 THEN 'Culto de Domingo — Noite'
                        ELSE 'Quarta da Palavra & Oração'
                    END,
                    CURRENT_DATE + (v_scale_idx * 3),
                    CASE WHEN v_scale_idx = 1 THEN TIME '09:30' ELSE TIME '19:00' END,
                    CASE WHEN v_scale_idx = 1 THEN TIME '12:00' ELSE TIME '21:00' END,
                    'published',
                    'Escala operacional preparada para homologação.',
                    jsonb_build_object('seeded_by', v_seed_tag, 'scale_slot', v_scale_idx)
                )
                RETURNING id INTO v_scale_id;

                INSERT INTO public.scale_assignments (
                    church_id, scale_id, person_id, role_name, status, confirmation_status, confirmed_at, notes
                ) VALUES
                    (
                        v_church_id, v_scale_id,
                        v_non_visitor_ids[1 + (v_scale_idx % array_length(v_non_visitor_ids, 1))],
                        CASE v_scale_idx WHEN 1 THEN 'Líder de Equipe' WHEN 2 THEN 'Ministração / Apoio' ELSE 'Intercessão' END,
                        'confirmed', 'confirmed', now() - interval '1 day', 'Presença confirmada pelo voluntário.'
                    ),
                    (
                        v_church_id, v_scale_id,
                        v_non_visitor_ids[1 + ((v_scale_idx + 4) % array_length(v_non_visitor_ids, 1))],
                        CASE v_scale_idx WHEN 1 THEN 'Recepção / Porta' WHEN 2 THEN 'Projeção / Mídia' ELSE 'Apoio Técnico' END,
                        'pending', 'pending', NULL, 'Aguardando confirmação.'
                    )
                ON CONFLICT (scale_id, person_id, role_name) DO NOTHING;
            END LOOP;
        END IF;

        -- Garantir escalas operacionais futuras e próximo passo pessoal para o proprietário
        IF v_owner_person_id IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1
                FROM public.scale_assignments sa_own
                JOIN public.ministry_scales ms_own ON ms_own.id = sa_own.scale_id
                WHERE ms_own.church_id = v_church_id
                  AND sa_own.person_id = v_owner_person_id
                  AND ms_own.status <> 'cancelled'
            ) THEN
                SELECT ms.id INTO v_scale_target_id
                FROM public.ministry_scales ms
                WHERE ms.church_id = v_church_id
                  AND ms.status <> 'cancelled'
                ORDER BY ms.event_date DESC, ms.created_at ASC
                LIMIT 1;

                IF v_scale_target_id IS NOT NULL THEN
                    INSERT INTO public.scale_assignments (
                        church_id, scale_id, person_id, role_name, status, confirmation_status, confirmed_at, notes
                    ) VALUES (
                        v_church_id, v_scale_target_id, v_owner_person_id,
                        'Coordenação / Supervisão de Culto', 'pending', 'pending', NULL,
                        'Escala aguardando confirmação no aplicativo.'
                    )
                    ON CONFLICT (scale_id, person_id, role_name) DO NOTHING;
                END IF;
            END IF;

            IF NOT EXISTS (
                SELECT 1
                FROM public.next_steps ns_own
                WHERE ns_own.church_id = v_church_id
                  AND ns_own.person_id = v_owner_person_id
                  AND ns_own.status IN ('pending', 'in_progress')
            ) THEN
                INSERT INTO public.next_steps (
                    church_id, person_id, title, description, reason, priority, origin, status,
                    visibility, responsible_person_id, due_at, created_by_auth_user_id, metadata
                ) VALUES (
                    v_church_id, v_owner_person_id, 'Acompanhar Integração dos Novos Visitantes',
                    'Revisar contatos pendentes de acolhimento da semana e confirmar próximos passos com líderes de Life.',
                    'Alinhamento semanal de pastoreio e cuidado da igreja.',
                    'high', 'manual', 'pending', 'person', v_owner_person_id,
                    now() + interval '2 days', v_owner_auth_user_id,
                    jsonb_build_object('module', 'mobile_homolog', 'seeded_by', v_seed_tag)
                );
            END IF;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.13 BLOCO 3B: CURSOS & FORMAÇÃO (courses, course_modules, course_enrollments)
        -- ----------------------------------------------------------------------
        IF (SELECT COUNT(*) FROM public.courses c WHERE c.church_id = v_church_id) < 2 THEN
            -- Curso 1
            INSERT INTO public.courses (
                church_id, title, description, instructor_person_id, workload_hours,
                category, target_role, is_active, metadata
            ) VALUES (
                v_church_id,
                'Fundamentos da Fé Cristã',
                'Trilha essencial para novos convertidos e membros em integração na igreja.',
                v_pastor_id, 8, 'discipleship', 'member', true,
                jsonb_build_object('seeded_by', v_seed_tag, 'course_slot', 1)
            )
            RETURNING id INTO v_course_id;

            INSERT INTO public.course_modules (course_id, title, order_index, description)
            VALUES (v_course_id, '1. Novo Nascimento e Graça', 1, 'Bases bíblicas da salvação em Cristo.')
            RETURNING id INTO v_mod1_id;
            INSERT INTO public.course_modules (course_id, title, order_index, description)
            VALUES (v_course_id, '2. Vida de Oração e Palavra', 2, 'Hábitos espirituais diários e estudo bíblico.')
            RETURNING id INTO v_mod2_id;
            INSERT INTO public.course_modules (course_id, title, order_index, description)
            VALUES (v_course_id, '3. Vida em Comunidade e Missão', 3, 'Participação no pequeno grupo e testemunho.')
            RETURNING id INTO v_mod3_id;

            INSERT INTO public.course_enrollments (
                course_id, person_id, status, completed_module_ids, progress_percent, completed_at, notes
            ) VALUES
                (v_course_id, v_disciple1_id, 'completed', ARRAY[v_mod1_id, v_mod2_id, v_mod3_id], 100, now() - interval '6 days', 'Concluiu toda a trilha com excelente aproveitamento.'),
                (v_course_id, v_disciple2_id, 'in_progress', ARRAY[v_mod1_id, v_mod2_id], 67, NULL, 'Falta concluir apenas o módulo final.'),
                (v_course_id, v_extra_member_id, 'enrolled', ARRAY[]::UUID[], 0, NULL, 'Matrícula confirmada para a turma atual.')
            ON CONFLICT (course_id, person_id) DO NOTHING;

            -- Curso 2
            INSERT INTO public.courses (
                church_id, title, description, instructor_person_id, workload_hours,
                category, target_role, is_active, metadata
            ) VALUES (
                v_church_id,
                'Formação de Líderes e Cuidadores',
                'Capacitação prática para liderança de pequenos grupos, discipulado e cuidado integral.',
                v_leader3_id, 12, 'leadership', 'leader', true,
                jsonb_build_object('seeded_by', v_seed_tag, 'course_slot', 2)
            )
            RETURNING id INTO v_course_id;

            INSERT INTO public.course_modules (course_id, title, order_index, description)
            VALUES (v_course_id, '1. Caráter e Serviço Cristão', 1, 'Fundamentos do coração de servo na liderança.')
            RETURNING id INTO v_mod1_id;
            INSERT INTO public.course_modules (course_id, title, order_index, description)
            VALUES (v_course_id, '2. Pastoreio de Pequenos Grupos', 2, 'Dinâmica de encontros, acolhimento e cuidado.')
            RETURNING id INTO v_mod2_id;
            INSERT INTO public.course_modules (course_id, title, order_index, description)
            VALUES (v_course_id, '3. Multiplicação Saudável', 3, 'Formação de auxiliares e envio de novos líderes.')
            RETURNING id INTO v_mod3_id;

            INSERT INTO public.course_enrollments (
                course_id, person_id, status, completed_module_ids, progress_percent, completed_at, notes
            ) VALUES
                (v_course_id, v_gifts_member_id, 'completed', ARRAY[v_mod1_id, v_mod2_id, v_mod3_id], 100, now() - interval '10 days', 'Apto para atuar como líder de pequeno grupo.'),
                (v_course_id, v_leader2_id, 'in_progress', ARRAY[v_mod1_id], 33, NULL, 'Em andamento — módulo 2 na próxima semana.')
            ON CONFLICT (course_id, person_id) DO NOTHING;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.14 BLOCO 3C: EVENTOS & CHECK-IN (events, event_registrations)
        -- ----------------------------------------------------------------------
        IF (SELECT COUNT(*) FROM public.events ev WHERE ev.church_id = v_church_id) < 2 THEN
            -- Evento 1
            INSERT INTO public.events (
                church_id, title, description, event_date, start_time, end_time,
                location, max_capacity, event_type, allows_visitor_checkin,
                requires_registration, is_published, metadata
            ) VALUES (
                v_church_id,
                'Encontro de Boas-Vindas & Integração',
                'Café especial para visitantes e novos membros conhecerem a visão e os ministérios da igreja.',
                CURRENT_DATE + 5,
                TIME '19:30',
                TIME '21:30',
                'Auditório Principal',
                120,
                'integration',
                true,
                true,
                true,
                jsonb_build_object('seeded_by', v_seed_tag, 'event_slot', 1)
            )
            RETURNING id INTO v_event_id;

            INSERT INTO public.event_registrations (
                event_id, person_id, full_name, email, phone, is_visitor, is_child,
                guardian_name, status, checked_in_at, checked_in_by_user_id, notes
            )
            SELECT
                v_event_id, p.id, p.full_name, p.email, p.phone, false, false,
                NULL, 'checked_in', now() - interval '30 minutes', v_owner_auth_user_id, 'Check-in realizado na recepção.'
            FROM public.people p WHERE p.id = v_disciple1_id
            ON CONFLICT (event_id, person_id) DO NOTHING;

            INSERT INTO public.event_registrations (
                event_id, person_id, full_name, email, phone, is_visitor, is_child,
                guardian_name, status, checked_in_at, notes
            )
            SELECT
                v_event_id, p.id, p.full_name, p.email, p.phone, false, false,
                NULL, 'confirmed', NULL, 'Inscrição confirmada.'
            FROM public.people p WHERE p.id = v_disciple2_id
            ON CONFLICT (event_id, person_id) DO NOTHING;

            IF v_vis1_id IS NOT NULL THEN
                INSERT INTO public.event_registrations (
                    event_id, person_id, full_name, email, phone, is_visitor, is_child,
                    guardian_name, status, checked_in_at, checked_in_by_user_id, notes
                )
                SELECT
                    v_event_id, p.id, p.full_name, p.email, p.phone, true, false,
                    NULL, 'checked_in', now() - interval '15 minutes', v_owner_auth_user_id, 'Visitante recepcionado no evento.'
                FROM public.people p WHERE p.id = v_vis1_id
                ON CONFLICT (event_id, person_id) DO NOTHING;
            END IF;

            INSERT INTO public.event_registrations (
                event_id, person_id, full_name, email, phone, is_visitor, is_child,
                guardian_name, status, checked_in_at, notes
            ) VALUES (
                v_event_id, NULL, 'Sofia Rocha Martins', NULL, NULL, false, true,
                'Gabriel Rocha Martins', 'confirmed', NULL, 'Inscrição infantil vinculada ao espaço Kids.'
            );

            -- Evento 2
            INSERT INTO public.events (
                church_id, title, description, event_date, start_time, end_time,
                location, max_capacity, event_type, allows_visitor_checkin,
                requires_registration, is_published, metadata
            ) VALUES (
                v_church_id,
                'Conferência de Chamado e Dons',
                'Imersão ministerial sobre descoberta de dons, serviço voluntário e liderança servidora.',
                CURRENT_DATE + 14,
                TIME '18:30',
                TIME '21:30',
                'Templo Sede',
                250,
                'conference',
                true,
                true,
                true,
                jsonb_build_object('seeded_by', v_seed_tag, 'event_slot', 2)
            )
            RETURNING id INTO v_event_id;

            INSERT INTO public.event_registrations (
                event_id, person_id, full_name, email, phone, is_visitor, is_child,
                guardian_name, status, checked_in_at, checked_in_by_user_id, notes
            )
            SELECT
                v_event_id, p.id, p.full_name, p.email, p.phone, false, false,
                NULL, 'checked_in', now() - interval '20 minutes', v_owner_auth_user_id, 'Credenciamento antecipado concluído.'
            FROM public.people p WHERE p.id = v_gifts_member_id
            ON CONFLICT (event_id, person_id) DO NOTHING;

            INSERT INTO public.event_registrations (
                event_id, person_id, full_name, email, phone, is_visitor, is_child,
                guardian_name, status, checked_in_at, notes
            )
            SELECT
                v_event_id, p.id, p.full_name, p.email, p.phone, false, false,
                NULL, 'confirmed', NULL, 'Inscrição ativa para equipe de apoio.'
            FROM public.people p WHERE p.id = v_leader2_id
            ON CONFLICT (event_id, person_id) DO NOTHING;
        END IF;

        -- ----------------------------------------------------------------------
        -- 2.15 BLOCO 4: COMUNICAÇÃO (notification_logs)
        -- ----------------------------------------------------------------------
        INSERT INTO public.notification_logs (
            church_id, recipient_email, recipient_phone, recipient_person_id,
            notification_type, channel, status, idempotency_key, payload, sent_at, created_at
        )
        SELECT
            v_church_id,
            COALESCE(NULLIF(p.email, ''), 'comunicacao@meuchamado.staging'),
            p.phone,
            p.id,
            'visitor_welcome',
            'email',
            'sent',
            'seed-202611210010-welcome-' || v_target.slug,
            jsonb_build_object(
                'subject', 'Seja bem-vindo(a) à ' || v_target.church_name,
                'segment', 'consented_visitors',
                'dryRun', true,
                'seeded_by', v_seed_tag
            ),
            now() - interval '3 hours',
            now() - interval '3 hours'
        FROM public.people p
        WHERE p.id = COALESCE(v_vis1_id, v_disciple1_id)
        ON CONFLICT (church_id, idempotency_key) DO NOTHING;

        INSERT INTO public.notification_logs (
            church_id, recipient_email, recipient_phone, recipient_person_id,
            notification_type, channel, status, idempotency_key, payload, sent_at, created_at
        )
        SELECT
            v_church_id,
            COALESCE(NULLIF(p.email, ''), 'escala@meuchamado.staging'),
            p.phone,
            p.id,
            'scale_reminder',
            'email',
            'delivered',
            'seed-202611210010-scale-' || v_target.slug,
            jsonb_build_object(
                'subject', 'Lembrete de Escala — Culto de Domingo',
                'segment', 'ministry',
                'dryRun', true,
                'seeded_by', v_seed_tag
            ),
            now() - interval '1 day',
            now() - interval '1 day'
        FROM public.people p
        WHERE p.id = v_leader2_id
        ON CONFLICT (church_id, idempotency_key) DO NOTHING;

        INSERT INTO public.notification_logs (
            church_id, recipient_email, recipient_phone, recipient_person_id,
            notification_type, channel, status, idempotency_key, payload, sent_at, created_at
        )
        SELECT
            v_church_id,
            COALESCE(NULLIF(p.email, ''), 'life@meuchamado.staging'),
            p.phone,
            p.id,
            'broadcast_announcement',
            'email',
            'queued',
            'seed-202611210010-broadcast-' || v_target.slug,
            jsonb_build_object(
                'subject', 'Agenda da Semana e Encontro de Boas-Vindas',
                'segment', 'life',
                'dryRun', true,
                'seeded_by', v_seed_tag
            ),
            NULL,
            now() - interval '30 minutes'
        FROM public.people p
        WHERE p.id = v_leader1_id
        ON CONFLICT (church_id, idempotency_key) DO NOTHING;

        -- ----------------------------------------------------------------------
        -- 2.16 BLOCO 5: FINANCEIRO ISOLADO (financial_categories, cost_centers, transactions)
        -- ----------------------------------------------------------------------
        INSERT INTO public.financial_categories (church_id, name, type, is_active)
        VALUES
            (v_church_id, 'Dízimos e Ofertas', 'income', true),
            (v_church_id, 'Ofertas de Missões', 'income', true),
            (v_church_id, 'Inscrições de Eventos', 'income', true),
            (v_church_id, 'Manutenção e Infraestrutura', 'expense', true),
            (v_church_id, 'Ação Social e Cestas', 'expense', true),
            (v_church_id, 'Equipamentos e Mídia', 'expense', true)
        ON CONFLICT (church_id, lower(name), type) DO NOTHING;

        INSERT INTO public.financial_cost_centers (church_id, name, description, is_active)
        VALUES
            (v_church_id, 'Geral / Templo', 'Despesas e receitas administrativas do templo sede.', true),
            (v_church_id, 'Ministérios & Eventos', 'Recursos destinados às equipes ministeriais e conferências.', true),
            (v_church_id, 'Ação Social & Cuidados', 'Fundo dedicado a assistência e projetos sociais.', true)
        ON CONFLICT (church_id, lower(name)) DO NOTHING;

        SELECT id INTO v_cat_dizimos_id FROM public.financial_categories WHERE church_id = v_church_id AND lower(name) = lower('Dízimos e Ofertas') AND type = 'income' LIMIT 1;
        SELECT id INTO v_cat_missoes_id FROM public.financial_categories WHERE church_id = v_church_id AND lower(name) = lower('Ofertas de Missões') AND type = 'income' LIMIT 1;
        SELECT id INTO v_cat_eventos_id FROM public.financial_categories WHERE church_id = v_church_id AND lower(name) = lower('Inscrições de Eventos') AND type = 'income' LIMIT 1;
        SELECT id INTO v_cat_infra_id   FROM public.financial_categories WHERE church_id = v_church_id AND lower(name) = lower('Manutenção e Infraestrutura') AND type = 'expense' LIMIT 1;
        SELECT id INTO v_cat_social_id  FROM public.financial_categories WHERE church_id = v_church_id AND lower(name) = lower('Ação Social e Cestas') AND type = 'expense' LIMIT 1;
        SELECT id INTO v_cat_midia_id   FROM public.financial_categories WHERE church_id = v_church_id AND lower(name) = lower('Equipamentos e Mídia') AND type = 'expense' LIMIT 1;

        SELECT id INTO v_cc_geral_id  FROM public.financial_cost_centers WHERE church_id = v_church_id AND lower(name) = lower('Geral / Templo') LIMIT 1;
        SELECT id INTO v_cc_min_id    FROM public.financial_cost_centers WHERE church_id = v_church_id AND lower(name) = lower('Ministérios & Eventos') LIMIT 1;
        SELECT id INTO v_cc_social_id FROM public.financial_cost_centers WHERE church_id = v_church_id AND lower(name) = lower('Ação Social & Cuidados') LIMIT 1;

        IF NOT EXISTS (SELECT 1 FROM public.financial_transactions ft WHERE ft.church_id = v_church_id) THEN
            INSERT INTO public.financial_transactions (
                church_id, type, category_id, cost_center_id, amount_cents,
                transaction_date, description, payment_method, status, created_by_user_id
            ) VALUES
                (v_church_id, 'income',  v_cat_dizimos_id, v_cc_geral_id,  485000, CURRENT_DATE - 12, 'Dízimos e Ofertas — Culto de Celebração', 'pix',      'paid',    v_owner_auth_user_id),
                (v_church_id, 'income',  v_cat_missoes_id, v_cc_social_id, 192000, CURRENT_DATE - 7,  'Oferta Especial de Missões e Projetos',     'transfer', 'paid',    v_owner_auth_user_id),
                (v_church_id, 'income',  v_cat_eventos_id, v_cc_min_id,    126000, CURRENT_DATE - 3,  'Inscrições Conferência de Chamado e Dons',  'card',     'paid',    v_owner_auth_user_id),
                (v_church_id, 'expense', v_cat_infra_id,   v_cc_geral_id,  145000, CURRENT_DATE - 10, 'Energia elétrica e manutenção do templo',   'boleto',   'paid',    v_owner_auth_user_id),
                (v_church_id, 'expense', v_cat_social_id,  v_cc_social_id,  89000, CURRENT_DATE - 5,  'Compra de cestas básicas — Amor em Ação',   'pix',      'paid',    v_owner_auth_user_id),
                (v_church_id, 'expense', v_cat_midia_id,   v_cc_min_id,     64000, CURRENT_DATE + 2,  'Cabos de áudio e manutenção técnica',       'card',     'pending', v_owner_auth_user_id);
        END IF;

        RAISE NOTICE 'Seed 202611210010 concluído com sucesso para igreja: % (%)', v_target.church_name, v_church_id;
    END LOOP;
END $$;

COMMIT;
