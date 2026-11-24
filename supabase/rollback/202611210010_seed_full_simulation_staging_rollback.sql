-- ==============================================================================
-- ROLLBACK: 202611210010_seed_full_simulation_staging_rollback.sql
-- OBJETIVO: Reverter de forma segura e cirúrgica apenas os registros criados por
--           202611210010_seed_full_simulation_staging.sql nas 7 igrejas alvo do
--           Staging (shdtswqrwrqyzrcvwcgu), preservando dados pré-existentes.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    v_seed_tag CONSTANT TEXT := '202611210010_seed_full_simulation_staging';
    v_source_table CONSTANT TEXT := 'seed_202611210010';
    v_target_church_ids UUID[];
    v_non_paz_church_ids UUID[];
    v_seeded_people_ids UUID[];
    v_seeded_participant_ids UUID[];
BEGIN
    SELECT array_agg(c.id)
    INTO v_target_church_ids
    FROM public.churches c
    WHERE lower(pg_catalog.btrim(c.name)) IN (
        'paz church mogi das cruzes',
        'kadosh mogi',
        'comunidade caminho',
        'igreja esperança viva',
        'comunidade fonte de vida',
        'igreja nova aliança',
        'teste church'
    );

    IF v_target_church_ids IS NULL THEN
        RETURN;
    END IF;

    SELECT array_agg(c.id)
    INTO v_non_paz_church_ids
    FROM public.churches c
    WHERE c.id = ANY(v_target_church_ids)
      AND lower(pg_catalog.btrim(c.name)) <> 'paz church mogi das cruzes';

    SELECT array_agg(p.id)
    INTO v_seeded_people_ids
    FROM public.people p
    WHERE p.church_id = ANY(v_target_church_ids)
      AND p.metadata->>'seeded_by' = v_seed_tag;

    SELECT array_agg((je.metadata->>'participant_id')::uuid)
    INTO v_seeded_participant_ids
    FROM public.journey_events je
    WHERE je.church_id = ANY(v_target_church_ids)
      AND je.source_table = v_source_table
      AND je.metadata->>'seeded_by' = v_seed_tag
      AND je.metadata ? 'participant_id';

    -- 1. Financeiro
    DELETE FROM public.financial_transactions ft
    WHERE ft.church_id = ANY(v_target_church_ids)
      AND ft.description IN (
          'Dízimos e Ofertas — Culto de Celebração',
          'Oferta Especial de Missões e Projetos',
          'Inscrições Conferência de Chamado e Dons',
          'Energia elétrica e manutenção do templo',
          'Compra de cestas básicas — Amor em Ação',
          'Cabos de áudio e manutenção técnica'
      );

    DELETE FROM public.financial_categories fc
    WHERE fc.church_id = ANY(v_target_church_ids)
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
    WHERE fcc.church_id = ANY(v_target_church_ids)
      AND fcc.name IN (
          'Geral / Templo',
          'Ministérios & Eventos',
          'Ação Social & Cuidados'
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.financial_transactions ft WHERE ft.cost_center_id = fcc.id
      );

    -- 2. Comunicação
    DELETE FROM public.notification_logs nl
    WHERE nl.church_id = ANY(v_target_church_ids)
      AND nl.payload->>'seeded_by' = v_seed_tag;

    -- 3. Eventos (cascade remove event_registrations)
    DELETE FROM public.events ev
    WHERE ev.church_id = ANY(v_target_church_ids)
      AND ev.metadata->>'seeded_by' = v_seed_tag;

    -- 4. Cursos (cascade remove course_modules e course_enrollments)
    DELETE FROM public.courses c
    WHERE c.church_id = ANY(v_target_church_ids)
      AND c.metadata->>'seeded_by' = v_seed_tag;

    -- 5. Escalas (cascade remove scale_assignments)
    DELETE FROM public.ministry_scales ms
    WHERE ms.church_id = ANY(v_target_church_ids)
      AND ms.metadata->>'seeded_by' = v_seed_tag;

    -- 6. Encontros de Life (cascade remove life_meeting_attendances)
    DELETE FROM public.life_meetings lm
    WHERE lm.church_id = ANY(v_target_church_ids)
      AND lm.topic IN (
          'Comunhão que Transforma',
          'Descobrindo Nosso Propósito em Cristo'
      );

    -- 7. Tentativas de contato e próximos passos
    DELETE FROM public.welcome_contact_attempts wca
    WHERE wca.church_id = ANY(v_target_church_ids)
      AND wca.next_step_id IN (
          SELECT ns.id FROM public.next_steps ns
          WHERE ns.church_id = ANY(v_target_church_ids)
            AND ns.metadata->>'seeded_by' = v_seed_tag
      );

    DELETE FROM public.next_steps ns
    WHERE ns.church_id = ANY(v_target_church_ids)
      AND ns.metadata->>'seeded_by' = v_seed_tag;

    -- 8. Dons Espirituais (participants cascade -> results)
    IF v_seeded_participant_ids IS NOT NULL THEN
        DELETE FROM public.participants p
        WHERE p.id = ANY(v_seeded_participant_ids);
    END IF;

    -- 9. Timeline e Jornadas semeadas
    DELETE FROM public.journey_events je
    WHERE je.church_id = ANY(v_target_church_ids)
      AND je.source_table = v_source_table
      AND je.metadata->>'seeded_by' = v_seed_tag;

    DELETE FROM public.person_journey_milestones pjm
    WHERE pjm.metadata->>'seeded_by' = v_seed_tag;

    DELETE FROM public.person_journeys pj
    WHERE pj.church_id = ANY(v_target_church_ids)
      AND pj.metadata->>'seeded_by' = v_seed_tag;

    -- 10. Consentimentos e Cuidadores semeados
    DELETE FROM public.person_contact_consents pcc
    WHERE pcc.church_id = ANY(v_target_church_ids)
      AND pcc.metadata->>'seeded_by' = v_seed_tag;

    DELETE FROM public.person_caregiver_assignments pca
    WHERE pca.church_id = ANY(v_target_church_ids)
      AND pca.handoff_notes IN (
          'Acompanhamento de integração inicial e participação em pequeno grupo.',
          'Cuidado próximo quinzenal e encaminhamento para discipulado.'
      );

    DELETE FROM public.caregiver_profiles cp
    WHERE cp.church_id = ANY(v_target_church_ids)
      AND cp.training_notes = 'Capacitação oficial de Cuidadores de Referência (Simulação Staging).'
      AND NOT EXISTS (
          SELECT 1 FROM public.person_caregiver_assignments pca WHERE pca.caregiver_profile_id = cp.id
      );

    -- 11. Vínculos ministeriais e de Lifes com pessoas semeadas
    IF v_seeded_people_ids IS NOT NULL THEN
        DELETE FROM public.ministry_memberships mm
        WHERE mm.person_id = ANY(v_seeded_people_ids);

        DELETE FROM public.life_members lm
        WHERE lm.person_id = ANY(v_seeded_people_ids);

        UPDATE public.lifes l
        SET leader_person_id = CASE WHEN l.leader_person_id = ANY(v_seeded_people_ids) THEN NULL ELSE l.leader_person_id END,
            co_leader_person_id = CASE WHEN l.co_leader_person_id = ANY(v_seeded_people_ids) THEN NULL ELSE l.co_leader_person_id END
        WHERE l.church_id = ANY(v_target_church_ids)
          AND (l.leader_person_id = ANY(v_seeded_people_ids) OR l.co_leader_person_id = ANY(v_seeded_people_ids));
    END IF;

    IF v_non_paz_church_ids IS NOT NULL THEN
        DELETE FROM public.ministry_memberships mm
        WHERE mm.church_id = ANY(v_non_paz_church_ids)
          AND mm.ministry_id IN (
              SELECT m.id FROM public.ministries m
              WHERE m.church_id = ANY(v_non_paz_church_ids)
                AND m.name IN (
                    'Atmosfera', 'Paz Kids', 'Amor em Ação', 'Intercessão',
                    'Recepção / Informações', 'Louvor e Adoração',
                    'Mídia e Comunicação', 'Técnica / Produção',
                    'Jovens', 'Consolidação / Integração'
                )
          );
    END IF;

    -- 12. Pessoas semeadas (somente onde não restarem dependências externas)
    IF v_seeded_people_ids IS NOT NULL THEN
        DELETE FROM public.people p
        WHERE p.id = ANY(v_seeded_people_ids)
          AND NOT EXISTS (SELECT 1 FROM public.person_journeys pj WHERE pj.person_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM public.journey_events je WHERE je.person_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM public.next_steps ns WHERE ns.person_id = p.id);
    END IF;

    -- 13. Lifes semeadas (Kadosh Mogi) e Ministérios semeados (exceto Paz Church)
    DELETE FROM public.lifes l
    WHERE l.church_id = ANY(v_target_church_ids)
      AND l.metadata->>'seeded_by' = v_seed_tag
      AND NOT EXISTS (SELECT 1 FROM public.life_members lm WHERE lm.life_id = l.id)
      AND NOT EXISTS (SELECT 1 FROM public.life_meetings mt WHERE mt.life_id = l.id);

    IF v_non_paz_church_ids IS NOT NULL THEN
        DELETE FROM public.ministries m
        WHERE m.church_id = ANY(v_non_paz_church_ids)
          AND m.name IN (
              'Atmosfera', 'Paz Kids', 'Amor em Ação', 'Intercessão',
              'Recepção / Informações', 'Louvor e Adoração',
              'Mídia e Comunicação', 'Técnica / Produção',
              'Jovens', 'Consolidação / Integração'
          )
          AND NOT EXISTS (SELECT 1 FROM public.ministry_memberships mm WHERE mm.ministry_id = m.id)
          AND NOT EXISTS (SELECT 1 FROM public.ministry_scales ms WHERE ms.ministry_id = m.id);
    END IF;

    -- 14. Tipos de evento, modelos de jornada e memberships semeados por 202611210010
    DELETE FROM public.journey_event_types jet
    WHERE jet.settings->>'seeded_by' = v_seed_tag
      AND NOT EXISTS (SELECT 1 FROM public.journey_events je WHERE je.event_type_id = jet.id);

    DELETE FROM public.journey_models jm
    WHERE jm.settings->>'seeded_by' = v_seed_tag
      AND NOT EXISTS (SELECT 1 FROM public.person_journeys pj WHERE pj.journey_model_id = jm.id);

    DELETE FROM public.church_memberships cm
    WHERE cm.church_id = ANY(v_target_church_ids)
      AND cm.metadata->>'seeded_by' = v_seed_tag;
END $$;

COMMIT;
