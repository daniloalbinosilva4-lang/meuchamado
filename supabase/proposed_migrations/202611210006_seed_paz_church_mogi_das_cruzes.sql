-- ==============================================================================
-- MIGRAÇÃO / SEED IDEMPOTENTE: 202611210006_seed_paz_church_mogi_das_cruzes.sql
-- OBJETIVO:
--   1. Criar ou atualizar a igreja "Paz Church Mogi das Cruzes" (idempotente via
--      settings->>'slug' = 'paz-church-mogi-das-cruzes' e nome).
--   2. Vincular de forma segura um perfil proprietário disponível (owner) em
--      public.church_memberships caso exista usuário ativo em auth.users/user_profiles,
--      respeitando church_memberships_one_primary_per_user_idx.
--   3. Garantir modelo padrão de Jornada (10 etapas) + tipos de evento essenciais
--      para a igreja recém-semeada (caso ainda não possua).
--   4. Criar/garantir os 13 ministérios oficiais com nome e descrição exatos.
--   5. Criar/garantir os 4 Life Groups oficiais em public.lifes.
--
-- OBS: 100% idempotente — pode ser executado múltiplas vezes no SQL Editor do
--      Supabase Staging sem duplicar registros nem falhar em ambiente vazio.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    v_church_slug CONSTANT TEXT := 'paz-church-mogi-das-cruzes';
    v_church_name CONSTANT TEXT := 'Paz Church Mogi das Cruzes';
    v_seed_tag CONSTANT TEXT := '202611210006_seed_paz_church_mogi_das_cruzes';
    v_church_id UUID;
    v_owner_auth_user_id UUID;
    v_has_active_primary BOOLEAN := false;
    v_linked_owner_count INTEGER := 0;
    v_owner RECORD;
    v_journey_model_id UUID;
    v_ministry RECORD;
    v_life RECORD;
BEGIN
    -- --------------------------------------------------------------------------
    -- 1. Criar ou atualizar a igreja "Paz Church Mogi das Cruzes"
    -- --------------------------------------------------------------------------
    -- Nota de schema: public.churches possui colunas
    -- (id, name, short_name, city, state, small_group_term, status, settings, created_at, updated_at).
    -- Armazenamos slug em settings->>'slug' para lookup determinístico sem alterar schema.
    SELECT c.id
    INTO v_church_id
    FROM public.churches c
    WHERE c.settings->>'slug' = v_church_slug
       OR lower(pg_catalog.btrim(c.name)) = lower(v_church_name)
    ORDER BY
        CASE WHEN c.settings->>'slug' = v_church_slug THEN 0 ELSE 1 END,
        c.created_at ASC
    LIMIT 1;

    IF v_church_id IS NULL THEN
        INSERT INTO public.churches (
            name,
            short_name,
            city,
            state,
            small_group_term,
            status,
            settings,
            created_at,
            updated_at
        ) VALUES (
            v_church_name,
            'Paz Mogi',
            'Mogi das Cruzes',
            'SP',
            'Life Group',
            'active',
            jsonb_build_object(
                'slug', v_church_slug,
                'seeded_by', v_seed_tag
            ),
            now(),
            now()
        )
        RETURNING id INTO v_church_id;
    ELSE
        UPDATE public.churches
        SET name = v_church_name,
            short_name = COALESCE(NULLIF(pg_catalog.btrim(short_name), ''), 'Paz Mogi'),
            city = COALESCE(NULLIF(pg_catalog.btrim(city), ''), 'Mogi das Cruzes'),
            state = COALESCE(NULLIF(pg_catalog.btrim(state), ''), 'SP'),
            small_group_term = 'Life Group',
            status = 'active',
            settings = COALESCE(settings, '{}'::jsonb) || jsonb_build_object(
                'slug', v_church_slug,
                'seeded_by', v_seed_tag
            ),
            updated_at = now()
        WHERE id = v_church_id;
    END IF;

    -- --------------------------------------------------------------------------
    -- 2. Vincular perfis proprietários (owner) disponíveis de forma segura
    -- --------------------------------------------------------------------------
    -- Garante que todo owner ativo do ambiente (ex.: dono de Teste Church) tenha
    -- acesso ativo e aceito à Paz Church Mogi das Cruzes para alternância na sidebar,
    -- respeitando church_memberships_one_primary_per_user_idx.
    FOR v_owner IN
        SELECT DISTINCT up.auth_user_id
        FROM public.user_profiles up
        JOIN auth.users au
          ON au.id = up.auth_user_id
        JOIN public.church_memberships cm
          ON cm.auth_user_id = up.auth_user_id
         AND cm.role = 'owner'
         AND cm.status = 'active'
         AND cm.accepted_at IS NOT NULL
        WHERE up.status = 'active'
          AND au.deleted_at IS NULL
    LOOP
        v_linked_owner_count := v_linked_owner_count + 1;

        IF EXISTS (
            SELECT 1
            FROM public.church_memberships cm
            WHERE cm.church_id = v_church_id
              AND cm.auth_user_id = v_owner.auth_user_id
        ) THEN
            UPDATE public.church_memberships
            SET role = 'owner',
                status = 'active',
                accepted_at = COALESCE(accepted_at, now()),
                suspended_at = NULL,
                updated_at = now()
            WHERE church_id = v_church_id
              AND auth_user_id = v_owner.auth_user_id;
        ELSE
            SELECT EXISTS (
                SELECT 1
                FROM public.church_memberships cm
                WHERE cm.auth_user_id = v_owner.auth_user_id
                  AND cm.is_primary = true
                  AND cm.status = 'active'
            )
            INTO v_has_active_primary;

            INSERT INTO public.church_memberships (
                church_id,
                auth_user_id,
                person_id,
                role,
                status,
                is_primary,
                invited_at,
                accepted_at,
                metadata,
                created_at,
                updated_at
            ) VALUES (
                v_church_id,
                v_owner.auth_user_id,
                NULL,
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
    END LOOP;

    -- Fallback: caso ainda não exista nenhum owner no ambiente, vincula o primeiro usuário ativo
    IF v_linked_owner_count = 0 AND NOT EXISTS (
        SELECT 1
        FROM public.church_memberships cm
        WHERE cm.church_id = v_church_id
          AND cm.role = 'owner'
          AND cm.status = 'active'
    ) THEN
        SELECT up.auth_user_id
        INTO v_owner_auth_user_id
        FROM public.user_profiles up
        JOIN auth.users au
          ON au.id = up.auth_user_id
        WHERE up.status = 'active'
          AND au.deleted_at IS NULL
        ORDER BY up.created_at ASC
        LIMIT 1;

        IF v_owner_auth_user_id IS NULL THEN
            SELECT au.id
            INTO v_owner_auth_user_id
            FROM auth.users au
            WHERE au.deleted_at IS NULL
            ORDER BY au.created_at ASC
            LIMIT 1;
        END IF;

        IF v_owner_auth_user_id IS NOT NULL THEN
            SELECT EXISTS (
                SELECT 1
                FROM public.church_memberships cm
                WHERE cm.auth_user_id = v_owner_auth_user_id
                  AND cm.is_primary = true
                  AND cm.status = 'active'
            )
            INTO v_has_active_primary;

            INSERT INTO public.church_memberships (
                church_id,
                auth_user_id,
                person_id,
                role,
                status,
                is_primary,
                invited_at,
                accepted_at,
                metadata,
                created_at,
                updated_at
            ) VALUES (
                v_church_id,
                v_owner_auth_user_id,
                NULL,
                'owner',
                'active',
                NOT v_has_active_primary,
                now(),
                now(),
                jsonb_build_object('seeded_by', v_seed_tag),
                now(),
                now()
            )
            ON CONFLICT (church_id, auth_user_id) DO UPDATE
            SET role = 'owner',
                status = 'active',
                accepted_at = COALESCE(public.church_memberships.accepted_at, now()),
                suspended_at = NULL,
                updated_at = now();
        ELSE
            RAISE NOTICE 'Seed Paz Church Mogi das Cruzes: nenhum auth.users ativo encontrado para vincular owner automaticamente.';
        END IF;
    END IF;

    -- --------------------------------------------------------------------------
    -- 3. Garantir modelo padrão de Jornada + tipos de evento essenciais para a igreja
    -- --------------------------------------------------------------------------
    SELECT jm.id
    INTO v_journey_model_id
    FROM public.journey_models jm
    WHERE jm.church_id = v_church_id
      AND jm.is_default = true
      AND jm.status = 'active'
    ORDER BY jm.version DESC, jm.created_at ASC
    LIMIT 1;

    IF v_journey_model_id IS NULL THEN
        INSERT INTO public.journey_models (
            church_id,
            name,
            description,
            is_default,
            status,
            version,
            settings,
            created_at,
            updated_at
        ) VALUES (
            v_church_id,
            'Jornada Ministerial Padrão',
            'Modelo canônico de acompanhamento de visitantes e membros da Paz Church Mogi das Cruzes.',
            true,
            'active',
            1,
            jsonb_build_object('seeded_by', v_seed_tag),
            now(),
            now()
        )
        RETURNING id INTO v_journey_model_id;

        INSERT INTO public.journey_milestones (
            journey_model_id,
            internal_key,
            display_name,
            description,
            position,
            icon_name,
            is_required,
            is_active,
            completion_type,
            is_archived,
            is_custom,
            created_at,
            updated_at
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
            ('community_life', 'Vida em Comunidade', 'Participação ativa em um Life Group.', 3, 'users', true, 'manual'),
            ('baptism', 'Batismo', 'Batismo nas águas como passo público de fé.', 4, 'droplets', false, 'manual'),
            ('growth', 'Crescimento', 'Trilha de discipulado e fundamentos cristãos.', 5, 'book-open', true, 'manual'),
            ('spiritual_gifts_test', 'Teste de Dons', 'Conclusão automática do Teste de Dons Espirituais.', 6, 'sparkles', true, 'spiritual_gifts_test'),
            ('calling_discovery', 'Descoberta do Chamado', 'Alinhamento pastoral e vocacional de dons e propósito.', 7, 'compass', true, 'manual'),
            ('service', 'Serviço Ministerial', 'Ingresso e atuação prática em um ministério da igreja.', 8, 'heart-handshake', true, 'manual'),
            ('leadership', 'Liderança', 'Desenvolvimento e capacitação para liderança.', 9, 'award', false, 'manual'),
            ('multiplication', 'Multiplicação', 'Formação e envio de novos líderes e Life Groups.', 10, 'flame', false, 'manual')
        ) AS m(internal_key, display_name, description, position, icon_name, is_required, completion_type)
        WHERE NOT EXISTS (
            SELECT 1
            FROM public.journey_milestones existing_ms
            WHERE existing_ms.journey_model_id = v_journey_model_id
              AND existing_ms.internal_key = m.internal_key
        );
    END IF;

    -- Tipos de eventos operacionais por igreja (idempotente)
    IF NOT EXISTS (
        SELECT 1 FROM public.journey_event_types
        WHERE church_id = v_church_id AND internal_key = 'journey_responsible_changed'
    ) THEN
        INSERT INTO public.journey_event_types (
            church_id, internal_key, display_name, description,
            category, icon_name, color_hex, affects_journey, is_system, is_active, settings
        ) VALUES (
            v_church_id,
            'journey_responsible_changed',
            'Responsável pela Jornada Alterado',
            'Registro de atribuição ou alteração do discipulador / líder responsável pela jornada.',
            'leadership',
            'UserRoundCheck',
            '#9B7C39',
            false,
            true,
            true,
            jsonb_build_object('seeded_by', v_seed_tag)
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.journey_event_types
        WHERE church_id = v_church_id AND internal_key = 'discipleship_meeting'
    ) THEN
        INSERT INTO public.journey_event_types (
            church_id, internal_key, display_name, description,
            category, icon_name, color_hex, affects_journey, is_system, is_active, settings
        ) VALUES (
            v_church_id,
            'discipleship_meeting',
            'Encontro de Discipulado',
            'Registro de encontro presencial ou online de discipulado.',
            'relationship',
            'HeartHandshake',
            '#122B4A',
            false,
            true,
            true,
            jsonb_build_object('seeded_by', v_seed_tag)
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.journey_event_types
        WHERE church_id = v_church_id AND internal_key = 'spiritual_gifts_test_completed'
    ) THEN
        INSERT INTO public.journey_event_types (
            church_id, internal_key, display_name, description,
            category, icon_name, color_hex, affects_journey, is_system, is_active, settings
        ) VALUES (
            v_church_id,
            'spiritual_gifts_test_completed',
            'Teste de Dons Concluído',
            'Conclusão do teste oficial de Dons Espirituais.',
            'journey',
            'Sparkles',
            '#C4A35A',
            false,
            true,
            true,
            jsonb_build_object('seeded_by', v_seed_tag)
        );
    END IF;

    -- --------------------------------------------------------------------------
    -- 4. Criar / garantir os 13 Ministérios oficiais
    -- --------------------------------------------------------------------------
    FOR v_ministry IN
        SELECT *
        FROM (VALUES
            -- Ministérios de Entrada (Voluntariado Geral)
            (
                'Atmosfera',
                'Recepção, acolhimento, acomodação no auditório, estacionamento e cuidado para que visitantes e membros tenham uma boa experiência nos cultos.'
            ),
            (
                'Paz Kids',
                'Ministério infantil focado no ensino bíblico e cuidado das crianças durante as celebrações.'
            ),
            (
                'Amor em Ação',
                'Projetos sociais, arrecadação e entrega de cestas básicas, distribuição de marmitas, visitas a asilos/hospitais e apoio a pessoas em vulnerabilidade.'
            ),
            (
                'Paz Prayer',
                'Equipe dedicada à intercessão, salas de oração e atendimento de pedidos de oração (presencial e online).'
            ),
            (
                'Balcão de Informações',
                'Atendimento ao público para orientações sobre cursos, eventos, Life Groups e funcionamento da igreja.'
            ),
            -- Ministérios Especializados e Frentes de Atuação
            (
                'Louvor e Adoração (Paz Music)',
                'Equipe de música, canto e ministração nos cultos.'
            ),
            (
                'Mídia e Comunicação',
                'Fotografia, filmagem, redes sociais, transmissão online e criação visual.'
            ),
            (
                'Técnica / Produção',
                'Operação de som, iluminação, projeção e painéis de LED.'
            ),
            (
                'DIFLEN',
                'Ministério voltado para jovens e universitários.'
            ),
            (
                'DIFLEN Start',
                'Ministério voltado para adolescentes e pré-adolescentes.'
            ),
            (
                'PAZ Woman',
                'Frente ministerial dedicada ao discipulado, encontros e conferências para mulheres.'
            ),
            (
                'C2B (Connect to Business)',
                'Frente voltada para empreendedores, profissionais e networking cristão.'
            ),
            (
                'Consolidação / Integração',
                'Acompanhamento inicial de novos convertidos e visitantes até a integração em um Life Group.'
            )
        ) AS t(name, description)
    LOOP
        IF EXISTS (
            SELECT 1
            FROM public.ministries m
            WHERE m.church_id = v_church_id
              AND lower(pg_catalog.btrim(m.name)) = lower(v_ministry.name)
        ) THEN
            UPDATE public.ministries
            SET name = v_ministry.name,
                description = v_ministry.description,
                is_active = true,
                updated_at = now()
            WHERE church_id = v_church_id
              AND lower(pg_catalog.btrim(name)) = lower(v_ministry.name);
        ELSE
            INSERT INTO public.ministries (
                church_id,
                name,
                description,
                is_active,
                created_at,
                updated_at
            ) VALUES (
                v_church_id,
                v_ministry.name,
                v_ministry.description,
                true,
                now(),
                now()
            );
        END IF;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 5. Criar / garantir os 4 Life Groups oficiais em public.lifes
    -- --------------------------------------------------------------------------
    FOR v_life IN
        SELECT *
        FROM (VALUES
            ('Start + Diflen', 'Mogi das Cruzes'),
            ('Brisas', 'Mogi das Cruzes'),
            ('Vila Oliveira', 'Vila Oliveira'),
            ('Talmidim', 'Mogi das Cruzes')
        ) AS lg(name, neighborhood)
    LOOP
        IF EXISTS (
            SELECT 1
            FROM public.lifes l
            WHERE l.church_id = v_church_id
              AND lower(pg_catalog.btrim(l.name)) = lower(v_life.name)
        ) THEN
            UPDATE public.lifes
            SET name = v_life.name,
                is_active = true,
                metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('seeded_by', v_seed_tag),
                updated_at = now()
            WHERE church_id = v_church_id
              AND lower(pg_catalog.btrim(name)) = lower(v_life.name);
        ELSE
            INSERT INTO public.lifes (
                church_id,
                name,
                neighborhood,
                is_active,
                metadata,
                created_at,
                updated_at
            ) VALUES (
                v_church_id,
                v_life.name,
                v_life.neighborhood,
                true,
                jsonb_build_object('seeded_by', v_seed_tag),
                now(),
                now()
            );
        END IF;
    END LOOP;
END $$;

COMMIT;
