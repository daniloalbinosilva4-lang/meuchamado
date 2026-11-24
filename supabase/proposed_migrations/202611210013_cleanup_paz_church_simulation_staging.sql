-- ==============================================================================
-- MIGRATION IDEMPOTENTE (STAGING): 202611210013_cleanup_paz_church_simulation_staging.sql
-- OBJETIVO:
--   Remover todos os dados fictícios inseridos pela seed de simulação
--   (202611210010_seed_full_simulation_staging) especificamente na igreja
--   "Paz Church Mogi das Cruzes", preservando 100%:
--     - a igreja "Paz Church Mogi das Cruzes"
--     - os ministérios reais (13 ministérios da 202611210006 + reais criados)
--     - os Life Groups reais (4 Lifes da 202611210006 + reais criados)
--     - o modelo de jornada e tipos de evento estruturais
--     - o vínculo owner ativo de daniloalbino@live.com em church_memberships
--
-- OBS: Todas as variáveis PL/pgSQL residem estritamente no bloco DO $$ DECLARE ... BEGIN ... END $$;.
--      Não altera nenhuma das outras 6 igrejas de simulação nem Produção.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    v_seed_tag CONSTANT TEXT := '202611210010_seed_full_simulation_staging';
    v_source_table CONSTANT TEXT := 'seed_202611210010';
    v_paz_church_id UUID;
    v_seeded_people_ids UUID[];
    v_seeded_participant_ids UUID[];
    v_seeded_meeting_ids UUID[];
BEGIN
    SELECT c.id
    INTO v_paz_church_id
    FROM public.churches c
    WHERE c.settings->>'slug' = 'paz-church-mogi-das-cruzes'
       OR lower(pg_catalog.btrim(c.name)) = 'paz church mogi das cruzes'
    ORDER BY
        CASE WHEN c.settings->>'slug' = 'paz-church-mogi-das-cruzes' THEN 0 ELSE 1 END,
        c.created_at ASC
    LIMIT 1;

    IF v_paz_church_id IS NULL THEN
        RAISE NOTICE 'Paz Church Mogi das Cruzes não encontrada no ambiente — nada a limpar.';
        RETURN;
    END IF;

    -- Coletar IDs de pessoas fictícias criadas pela 202611210010 na Paz Church
    SELECT array_agg(p.id)
    INTO v_seeded_people_ids
    FROM public.people p
    WHERE p.church_id = v_paz_church_id
      AND (
          p.metadata->>'seeded_by' = v_seed_tag
          OR lower(coalesce(p.email, '')) LIKE 'sim.%.paz-mogi@meuchamado.staging'
      );

    -- Coletar IDs de participantes de Teste de Dons semeados pela 202611210010 na Paz Church
    SELECT array_agg((je.metadata->>'participant_id')::uuid)
    INTO v_seeded_participant_ids
    FROM public.journey_events je
    WHERE je.church_id = v_paz_church_id
      AND je.source_table = v_source_table
      AND je.metadata->>'seeded_by' = v_seed_tag
      AND je.metadata ? 'participant_id';

    -- Coletar IDs dos encontros de Life fictícios na Paz Church
    SELECT array_agg(lm.id)
    INTO v_seeded_meeting_ids
    FROM public.life_meetings lm
    WHERE lm.church_id = v_paz_church_id
      AND lm.topic IN (
          'Comunhão que Transforma',
          'Descobrindo Nosso Propósito em Cristo'
      );

    -- 1. Financeiro fictício da Paz Church
    DELETE FROM public.financial_transactions ft
    WHERE ft.church_id = v_paz_church_id
      AND ft.description IN (
          'Dízimos e Ofertas — Culto de Celebração',
          'Oferta Especial de Missões e Projetos',
          'Inscrições Conferência de Chamado e Dons',
          'Energia elétrica e manutenção do templo',
          'Compra de cestas básicas — Amor em Ação',
          'Cabos de áudio e manutenção técnica'
      );

    DELETE FROM public.financial_categories fc
    WHERE fc.church_id = v_paz_church_id
      AND fc.name IN (
          'Dízimos e Ofertas',
          'Ofertas de Missões',
          'Inscrições de Eventos',
          'Manutenção e Infraestrutura',
          'Ação Social e Cestas',
          'Equipamentos e Mídia'
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.financial_transactions ft WHERE ft.category_id = fc.id
      );

    DELETE FROM public.financial_cost_centers fcc
    WHERE fcc.church_id = v_paz_church_id
      AND fcc.name IN (
          'Geral / Templo',
          'Ministérios & Eventos',
          'Ação Social & Cuidados'
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.financial_transactions ft WHERE ft.cost_center_id = fcc.id
      );

    -- 2. Comunicação fictícia
    DELETE FROM public.notification_logs nl
    WHERE nl.church_id = v_paz_church_id
      AND (
          nl.payload->>'seeded_by' = v_seed_tag
          OR (v_seeded_people_ids IS NOT NULL AND nl.recipient_person_id = ANY(v_seeded_people_ids))
      );

    -- 3. Eventos fictícios (cascade remove event_registrations) + inscrições ligadas a pessoas semeadas
    IF v_seeded_people_ids IS NOT NULL THEN
        DELETE FROM public.event_registrations er
        USING public.events ev
        WHERE er.event_id = ev.id
          AND ev.church_id = v_paz_church_id
          AND er.person_id = ANY(v_seeded_people_ids);
    END IF;

    DELETE FROM public.events ev
    WHERE ev.church_id = v_paz_church_id
      AND ev.metadata->>'seeded_by' = v_seed_tag;

    -- 4. Cursos fictícios (cascade remove course_modules e course_enrollments) + matrículas via courses
    IF v_seeded_people_ids IS NOT NULL THEN
        DELETE FROM public.course_enrollments ce
        USING public.courses c
        WHERE ce.course_id = c.id
          AND c.church_id = v_paz_church_id
          AND ce.person_id = ANY(v_seeded_people_ids);
    END IF;

    DELETE FROM public.courses c
    WHERE c.church_id = v_paz_church_id
      AND c.metadata->>'seeded_by' = v_seed_tag;

    -- 5. Escalas fictícias (cascade remove scale_assignments) + alocações via ministry_scales
    IF v_seeded_people_ids IS NOT NULL THEN
        DELETE FROM public.scale_assignments sa
        USING public.ministry_scales ms
        WHERE sa.scale_id = ms.id
          AND ms.church_id = v_paz_church_id
          AND sa.person_id = ANY(v_seeded_people_ids);

        UPDATE public.scale_assignments sa
        SET substituted_by_person_id = NULL,
            updated_at = now()
        FROM public.ministry_scales ms
        WHERE sa.scale_id = ms.id
          AND ms.church_id = v_paz_church_id
          AND sa.substituted_by_person_id = ANY(v_seeded_people_ids);
    END IF;

    DELETE FROM public.ministry_scales ms
    WHERE ms.church_id = v_paz_church_id
      AND ms.metadata->>'seeded_by' = v_seed_tag;

    -- 6. Louvores e encontros de Life fictícios (preserva os 4 Life Groups reais!)
    IF to_regclass('public.life_worship_songs') IS NOT NULL THEN
        DELETE FROM public.life_worship_songs lws
        WHERE lws.church_id = v_paz_church_id
          AND (
              (v_seeded_meeting_ids IS NOT NULL AND lws.meeting_id = ANY(v_seeded_meeting_ids))
              OR (v_seeded_people_ids IS NOT NULL AND lws.suggested_by_person_id = ANY(v_seeded_people_ids))
          );
    END IF;

    IF v_seeded_people_ids IS NOT NULL THEN
        DELETE FROM public.life_meeting_attendances lma
        WHERE lma.church_id = v_paz_church_id
          AND lma.person_id = ANY(v_seeded_people_ids);
    END IF;

    IF v_seeded_meeting_ids IS NOT NULL THEN
        DELETE FROM public.life_meeting_attendances lma
        WHERE lma.church_id = v_paz_church_id
          AND lma.meeting_id = ANY(v_seeded_meeting_ids);

        DELETE FROM public.life_meetings lm
        WHERE lm.church_id = v_paz_church_id
          AND lm.id = ANY(v_seeded_meeting_ids);
    END IF;

    -- 7. Tentativas de contato e próximos passos fictícios
    DELETE FROM public.welcome_contact_attempts wca
    WHERE wca.church_id = v_paz_church_id
      AND (
          wca.next_step_id IN (
              SELECT ns.id FROM public.next_steps ns
              WHERE ns.church_id = v_paz_church_id
                AND (
                    ns.metadata->>'seeded_by' = v_seed_tag
                    OR (v_seeded_people_ids IS NOT NULL AND ns.person_id = ANY(v_seeded_people_ids))
                )
          )
          OR (v_seeded_people_ids IS NOT NULL AND wca.person_id = ANY(v_seeded_people_ids))
      );

    IF v_seeded_people_ids IS NOT NULL THEN
        UPDATE public.welcome_contact_attempts wca
        SET responsible_person_id = NULL
        WHERE wca.church_id = v_paz_church_id
          AND wca.responsible_person_id = ANY(v_seeded_people_ids);
    END IF;

    DELETE FROM public.next_steps ns
    WHERE ns.church_id = v_paz_church_id
      AND (
          ns.metadata->>'seeded_by' = v_seed_tag
          OR (v_seeded_people_ids IS NOT NULL AND ns.person_id = ANY(v_seeded_people_ids))
      );

    IF v_seeded_people_ids IS NOT NULL THEN
        UPDATE public.next_steps ns
        SET responsible_person_id = CASE WHEN ns.responsible_person_id = ANY(v_seeded_people_ids) THEN NULL ELSE ns.responsible_person_id END,
            created_by_person_id  = CASE WHEN ns.created_by_person_id = ANY(v_seeded_people_ids) THEN NULL ELSE ns.created_by_person_id END,
            completed_by_person_id = CASE WHEN ns.completed_by_person_id = ANY(v_seeded_people_ids) THEN NULL ELSE ns.completed_by_person_id END,
            updated_at = now()
        WHERE ns.church_id = v_paz_church_id
          AND (
              ns.responsible_person_id = ANY(v_seeded_people_ids)
              OR ns.created_by_person_id = ANY(v_seeded_people_ids)
              OR ns.completed_by_person_id = ANY(v_seeded_people_ids)
          );
    END IF;

    -- 8. Resultados/participantes do Teste de Dons semeados pela 202611210010
    IF v_seeded_people_ids IS NOT NULL THEN
        DELETE FROM public.results r
        WHERE r.church_id = v_paz_church_id
          AND r.person_id = ANY(v_seeded_people_ids);
    END IF;

    IF v_seeded_participant_ids IS NOT NULL THEN
        DELETE FROM public.results r
        WHERE r.participant_id = ANY(v_seeded_participant_ids);

        DELETE FROM public.participants pt
        WHERE pt.id = ANY(v_seeded_participant_ids);
    END IF;

    -- 9. Timeline e Jornadas fictícias
    DELETE FROM public.journey_events je
    WHERE je.church_id = v_paz_church_id
      AND (
          (je.source_table = v_source_table AND je.metadata->>'seeded_by' = v_seed_tag)
          OR (v_seeded_people_ids IS NOT NULL AND je.person_id = ANY(v_seeded_people_ids))
      );

    IF v_seeded_people_ids IS NOT NULL THEN
        UPDATE public.journey_events je
        SET created_by_person_id = NULL,
            updated_at = now()
        WHERE je.church_id = v_paz_church_id
          AND je.created_by_person_id = ANY(v_seeded_people_ids);
    END IF;

    DELETE FROM public.person_journey_milestones pjm
    WHERE pjm.metadata->>'seeded_by' = v_seed_tag
      AND pjm.person_journey_id IN (
          SELECT pj.id FROM public.person_journeys pj WHERE pj.church_id = v_paz_church_id
      );

    DELETE FROM public.person_journeys pj
    WHERE pj.church_id = v_paz_church_id
      AND (
          pj.metadata->>'seeded_by' = v_seed_tag
          OR (v_seeded_people_ids IS NOT NULL AND pj.person_id = ANY(v_seeded_people_ids))
      );

    IF v_seeded_people_ids IS NOT NULL THEN
        UPDATE public.person_journeys pj
        SET responsible_person_id = NULL,
            updated_at = now()
        WHERE pj.church_id = v_paz_church_id
          AND pj.responsible_person_id = ANY(v_seeded_people_ids);
    END IF;

    -- 10. Consentimentos e Cuidadores fictícios
    DELETE FROM public.person_contact_consents pcc
    WHERE pcc.church_id = v_paz_church_id
      AND (
          pcc.metadata->>'seeded_by' = v_seed_tag
          OR (v_seeded_people_ids IS NOT NULL AND pcc.person_id = ANY(v_seeded_people_ids))
      );

    DELETE FROM public.person_caregiver_assignments pca
    WHERE pca.church_id = v_paz_church_id
      AND (
          pca.handoff_notes IN (
              'Acompanhamento de integração inicial e participação em pequeno grupo.',
              'Cuidado próximo quinzenal e encaminhamento para discipulado.'
          )
          OR (
              v_seeded_people_ids IS NOT NULL
              AND (
                  pca.person_id = ANY(v_seeded_people_ids)
                  OR pca.supervisor_person_id = ANY(v_seeded_people_ids)
                  OR pca.caregiver_profile_id IN (
                      SELECT cp.id
                      FROM public.caregiver_profiles cp
                      WHERE cp.church_id = v_paz_church_id
                        AND cp.person_id = ANY(v_seeded_people_ids)
                  )
              )
          )
      );

    DELETE FROM public.caregiver_profiles cp
    WHERE cp.church_id = v_paz_church_id
      AND (
          cp.training_notes = 'Capacitação oficial de Cuidadores de Referência (Simulação Staging).'
          OR (v_seeded_people_ids IS NOT NULL AND cp.person_id = ANY(v_seeded_people_ids))
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.person_caregiver_assignments pca WHERE pca.caregiver_profile_id = cp.id
      );

    -- 11. Limpar FKs em church_memberships, lifes, life_members e ministry_memberships
    --     SEM remover os ministérios reais nem os Life Groups reais!
    IF v_seeded_people_ids IS NOT NULL THEN
        UPDATE public.church_memberships cm
        SET person_id = NULL,
            updated_at = now()
        WHERE cm.church_id = v_paz_church_id
          AND cm.person_id = ANY(v_seeded_people_ids);

        DELETE FROM public.ministry_memberships mm
        WHERE mm.church_id = v_paz_church_id
          AND mm.person_id = ANY(v_seeded_people_ids);

        DELETE FROM public.life_members lm
        WHERE lm.person_id = ANY(v_seeded_people_ids)
          AND lm.life_id IN (SELECT l.id FROM public.lifes l WHERE l.church_id = v_paz_church_id);

        UPDATE public.lifes l
        SET leader_person_id = CASE WHEN l.leader_person_id = ANY(v_seeded_people_ids) THEN NULL ELSE l.leader_person_id END,
            co_leader_person_id = CASE WHEN l.co_leader_person_id = ANY(v_seeded_people_ids) THEN NULL ELSE l.co_leader_person_id END,
            updated_at = now()
        WHERE l.church_id = v_paz_church_id
          AND (l.leader_person_id = ANY(v_seeded_people_ids) OR l.co_leader_person_id = ANY(v_seeded_people_ids));

        -- 12. Remover pessoas fictícias da Paz Church
        DELETE FROM public.people p
        WHERE p.church_id = v_paz_church_id
          AND p.id = ANY(v_seeded_people_ids);
    END IF;

    -- Garantir que daniloalbino@live.com permaneça owner ativo na Paz Church Mogi das Cruzes
    UPDATE public.church_memberships cm
    SET role = 'owner',
        status = 'active',
        accepted_at = COALESCE(cm.accepted_at, now()),
        suspended_at = NULL,
        updated_at = now()
    FROM auth.users au
    WHERE cm.auth_user_id = au.id
      AND cm.church_id = v_paz_church_id
      AND lower(pg_catalog.btrim(coalesce(au.email, ''))) = 'daniloalbino@live.com';

    RAISE NOTICE 'Limpeza concluída para Paz Church Mogi das Cruzes (%): dados fictícios removidos; ministérios reais, Lifes reais e owner preservados.', v_paz_church_id;
END $$;

COMMIT;
