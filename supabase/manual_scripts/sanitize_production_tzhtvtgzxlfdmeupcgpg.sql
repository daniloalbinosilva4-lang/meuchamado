-- ============================================================================
-- SCRIPT CIRÚRGICO DE SANEAMENTO DE PRODUÇÃO (Meu Chamado)
-- Alvo EXCLUSIVO: Supabase Produção (tzhtvtgzxlfdmeupcgpg)
-- EXECUÇÃO MANUAL APÓS REVISÃO NO SQL EDITOR DO SUPABASE
-- ============================================================================
-- OBJETIVO:
--   1. Remover integralmente as 2 igrejas antigas de teste e todos os seus
--      registros filhos respeitando chaves estrangeiras ON DELETE RESTRICT:
--        - 9195f3b0-a709-4b14-8b2c-57361424d91c (DA SILVA)
--        - 91c24319-83c2-4f8e-b1e3-73241b46d197 (Paz Mogi 1 - teste)
--   2. Limpar registros antigos de teste da igreja real "Paz Church Mogi"
--      (4584223c-b995-4837-9976-5385ff6f6d27):
--        - people (19 pessoas de teste)
--        - results (18 resultados de teste)
--        - participants
--        - person_journeys / person_journey_milestones / journey_events /
--          next_steps / ministry_memberships / person_photo_intents
--   3. PRESERVAR INTEGRALMENTE:
--        - A igreja real "Paz Church Mogi" (4584223c-b995-4837-9976-5385ff6f6d27)
--        - Seus ministérios (public.ministries) e modelos de jornada
--          (journey_models, journey_milestones, journey_event_types)
--        - Os vínculos ativos em public.church_memberships (especialmente o
--          owner daniloalbino@live.com, apenas zerando person_id = NULL)
--        - Os operadores ativos em public.platform_operators (se existir)
--
-- DICA DE SEGURANÇA:
--   Para ensaiar antes de efetivar, substitua o `COMMIT;` final por `ROLLBACK;`
--   na primeira execução e confira as mensagens `RAISE NOTICE`.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_paz_church_id CONSTANT uuid := '4584223c-b995-4837-9976-5385ff6f6d27'::uuid;
  v_obsolete_church_ids CONSTANT uuid[] := ARRAY[
    '9195f3b0-a709-4b14-8b2c-57361424d91c'::uuid,
    '91c24319-83c2-4f8e-b1e3-73241b46d197'::uuid
  ];
  v_all_target_church_ids CONSTANT uuid[] := ARRAY[
    '4584223c-b995-4837-9976-5385ff6f6d27'::uuid,
    '9195f3b0-a709-4b14-8b2c-57361424d91c'::uuid,
    '91c24319-83c2-4f8e-b1e3-73241b46d197'::uuid
  ];

  v_count bigint;
  v_paz_exists boolean;
  v_danilo_user_id uuid;
BEGIN
  -- 0. Checagem defensiva pré-execução
  SELECT EXISTS (
    SELECT 1 FROM public.churches WHERE id = v_paz_church_id
  ) INTO v_paz_exists;

  IF NOT v_paz_exists THEN
    RAISE EXCEPTION 'ABORTADO: Igreja Paz Church Mogi (%) não encontrada neste banco. Verifique se o alvo é Produção (tzhtvtgzxlfdmeupcgpg).', v_paz_church_id;
  END IF;

  SELECT id
  INTO v_danilo_user_id
  FROM auth.users
  WHERE lower(email) = 'daniloalbino@live.com'
  LIMIT 1;

  RAISE NOTICE 'Iniciando saneamento. Paz Church Mogi encontrada (%). User Danilo=%',
    v_paz_church_id, COALESCE(v_danilo_user_id::text, 'não encontrado em auth.users');

  -- 1. Limpar tabelas operacionais mais novas caso já tenham sido aplicadas em Produção
  IF to_regclass('public.person_caregiver_assignments') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.person_caregiver_assignments WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.caregiver_profiles') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.caregiver_profiles WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.welcome_contact_attempts') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.welcome_contact_attempts WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.person_contact_consents') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.person_contact_consents WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.life_worship_songs') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.life_worship_songs WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.life_meeting_attendances') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.life_meeting_attendances WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.life_meetings') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.life_meetings WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.life_members') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.life_members WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.lifes') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.lifes WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.scale_assignments') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.scale_assignments WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.ministry_scales') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.ministry_scales WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.event_registrations') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.event_registrations WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.events') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.events WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.course_enrollments') IS NOT NULL AND to_regclass('public.courses') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.course_enrollments ce USING public.courses c WHERE c.id = ce.course_id AND c.church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.course_modules') IS NOT NULL AND to_regclass('public.courses') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.course_modules cm USING public.courses c WHERE c.id = cm.course_id AND c.church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.courses') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.courses WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.leadership_movement_log') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.leadership_movement_log WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.leadership_assignments') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.leadership_assignments WHERE church_id = ANY($1)'
      USING v_all_target_church_ids;
  END IF;

  IF to_regclass('public.leadership_levels') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.leadership_levels WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.notification_logs') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.notification_logs WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.device_push_tokens') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.device_push_tokens WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.financial_transactions') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.financial_transactions WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.financial_cost_centers') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.financial_cost_centers WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.financial_categories') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.financial_categories WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.church_onboarding_links') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.church_onboarding_links WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.platform_church_onboardings') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.platform_church_onboardings WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.platform_church_owner_invitation_dispatches') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.platform_church_owner_invitation_dispatches WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  IF to_regclass('public.church_team_initial_password_intents') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.church_team_initial_password_intents WHERE church_id = ANY($1)'
      USING v_obsolete_church_ids;
  END IF;

  -- 2. Remover registros vinculados a pessoas/testes nas 3 igrejas-alvo (Paz Church Mogi + 2 antigas)
  DELETE FROM public.person_photo_intents
  WHERE church_id = ANY(v_all_target_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'person_photo_intents removidos: %', v_count;

  DELETE FROM public.next_steps
  WHERE church_id = ANY(v_all_target_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'next_steps removidos: %', v_count;

  DELETE FROM public.journey_events
  WHERE church_id = ANY(v_all_target_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'journey_events removidos: %', v_count;

  DELETE FROM public.person_journey_milestones
  WHERE person_journey_id IN (
    SELECT id FROM public.person_journeys WHERE church_id = ANY(v_all_target_church_ids)
  );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'person_journey_milestones removidos: %', v_count;

  DELETE FROM public.person_journeys
  WHERE church_id = ANY(v_all_target_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'person_journeys removidos: %', v_count;

  DELETE FROM public.ministry_memberships
  WHERE church_id = ANY(v_all_target_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'ministry_memberships removidos: %', v_count;

  -- Ministérios são removidos APENAS das 2 igrejas obsoletas (Paz Church Mogi é preservada)
  DELETE FROM public.ministries
  WHERE church_id = ANY(v_obsolete_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'ministries removidos (apenas igrejas de teste): %', v_count;

  -- 3. Desvincular referências circulares antes de apagar results / participants / people
  UPDATE public.church_memberships
  SET person_id = NULL,
      updated_at = now()
  WHERE church_id = ANY(v_all_target_church_ids)
    AND person_id IS NOT NULL;

  UPDATE public.people
  SET primary_leader_id = NULL,
      legacy_participant_id = NULL
  WHERE church_id = ANY(v_all_target_church_ids)
    AND (primary_leader_id IS NOT NULL OR legacy_participant_id IS NOT NULL);

  -- Apagar results antes de participants/people (ON DELETE RESTRICT)
  DELETE FROM public.results
  WHERE church_id = ANY(v_all_target_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'results removidos: %', v_count;

  DELETE FROM public.participants
  WHERE church_id = ANY(v_all_target_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'participants removidos: %', v_count;

  DELETE FROM public.people
  WHERE church_id = ANY(v_all_target_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'people removidos: %', v_count;

  -- 4. Remover integralmente as 2 igrejas antigas de teste (DA SILVA e Paz Mogi 1 - teste)
  DELETE FROM public.church_team_audit_logs
  WHERE church_id = ANY(v_obsolete_church_ids);

  DELETE FROM public.church_team_invitations
  WHERE church_id = ANY(v_obsolete_church_ids);

  DELETE FROM public.church_memberships
  WHERE church_id = ANY(v_obsolete_church_ids);

  DELETE FROM public.journey_milestones
  WHERE journey_model_id IN (
    SELECT id FROM public.journey_models WHERE church_id = ANY(v_obsolete_church_ids)
  );

  DELETE FROM public.journey_models
  WHERE church_id = ANY(v_obsolete_church_ids);

  DELETE FROM public.journey_event_types
  WHERE church_id = ANY(v_obsolete_church_ids);

  DELETE FROM public.churches
  WHERE id = ANY(v_obsolete_church_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'churches obsoletas removidas: %', v_count;

  -- 5. Garantir integridade dos vínculos ativos da Paz Church Mogi (ex.: daniloalbino@live.com como primary)
  IF v_danilo_user_id IS NOT NULL THEN
    -- Caso existissem vínculos em outras igrejas removidas, garantir que Paz Church Mogi seja ativa e primária
    UPDATE public.church_memberships
    SET status = 'active',
        is_primary = true,
        updated_at = now()
    WHERE user_id = v_danilo_user_id
      AND church_id = v_paz_church_id;

    -- Garantir operador de plataforma ativo caso a tabela já esteja criada
    IF to_regclass('public.platform_operators') IS NOT NULL THEN
      UPDATE public.platform_operators
      SET status = 'active',
          updated_at = now()
      WHERE user_id = v_danilo_user_id;
    END IF;
  END IF;

  RAISE NOTICE 'Saneamento concluído dentro da transação. Verifique o resumo abaixo.';
END $$;

-- Verificação pós-saneamento (ainda dentro da transação)
SELECT id, name, slug, created_at
FROM public.churches
ORDER BY created_at;

SELECT
  c.name AS church_name,
  (SELECT count(*) FROM public.ministries m WHERE m.church_id = c.id) AS ministries_count,
  (SELECT count(*) FROM public.people p WHERE p.church_id = c.id) AS people_count,
  (SELECT count(*) FROM public.participants pa WHERE pa.church_id = c.id) AS participants_count,
  (SELECT count(*) FROM public.results r WHERE r.church_id = c.id) AS results_count,
  (SELECT count(*) FROM public.church_memberships cm WHERE cm.church_id = c.id AND cm.status = 'active') AS active_memberships_count
FROM public.churches c
ORDER BY c.name;

COMMIT;
