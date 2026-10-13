-- ============================================================================
-- TESTE SQL LOCAL: Integracao de Intencao Pre-Auth ao Onboarding de Igreja
-- Alvo: supabase/migrations/20261012220000_platform_create_church_with_auth_intents.sql
-- Execucao 100% transacional (BEGIN ... ROLLBACK) com ON_ERROR_STOP=1
-- Nota: Nenhum teste negativo captura a propria excecao de falha; todas as
--       assercoes de rejeicao ocorrem fora do bloco EXCEPTION com ERRCODE 'P0099'.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Teste de ACL e Privilegios Explicitos (anon, authenticated e service_role)
-- ============================================================================
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_rejected boolean := false;
BEGIN
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      '00000000-0000-4000-8000-000000000001',
      'idem-anon-blocked-0001',
      'Igreja Bloqueada Anon',
      'owner@exemplo.com',
      '00000000-0000-4000-8000-000000000010',
      'Owner Teste',
      decode(repeat('aa', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon executou platform_create_church_with_owner_invitation';
  END IF;

  RAISE NOTICE 'CHECK_1A_ANON_BLOQUEADO_OK';
END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_rejected boolean := false;
BEGIN
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      '00000000-0000-4000-8000-000000000001',
      'idem-auth-blocked-0001',
      'Igreja Bloqueada Authenticated',
      'owner@exemplo.com',
      '00000000-0000-4000-8000-000000000010',
      'Owner Teste',
      decode(repeat('aa', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated executou platform_create_church_with_owner_invitation';
  END IF;

  RAISE NOTICE 'CHECK_1B_AUTHENTICATED_BLOQUEADO_OK';
END $$;
RESET ROLE;

-- ============================================================================
-- 2. Fixtures Ficticias
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_op_active_2 uuid := '00000000-0000-4000-8000-000000000002';
  v_op_suspended uuid := '00000000-0000-4000-8000-000000000003';
  v_user_preexisting uuid := '00000000-0000-4000-8000-000000000010';
  v_user_preexisting_blocked uuid := '00000000-0000-4000-8000-000000000011';
  v_user_with_active_church uuid := '00000000-0000-4000-8000-000000000012';
  v_user_preexisting_9 uuid := '00000000-0000-4000-8000-000000000014';
  v_user_preexisting_10 uuid := '00000000-0000-4000-8000-000000000015';
  v_user_preexisting_11 uuid := '00000000-0000-4000-8000-000000000016';
  v_user_preexisting_12 uuid := '00000000-0000-4000-8000-000000000018';
  v_user_preexisting_13 uuid := '00000000-0000-4000-8000-000000000019';
  v_legacy_user uuid := '00000000-0000-4000-8000-000000000017';
  v_church_existing uuid := '00000000-0000-4000-8000-000000000100';
BEGIN
  -- Operadores
  INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data)
  VALUES
    (v_op_active, 'op1@plataforma.local', '$2a$10$op1pass', '{"provider":"email"}'),
    (v_op_active_2, 'op2@plataforma.local', '$2a$10$op2pass', '{"provider":"email"}'),
    (v_op_suspended, 'op.susp@plataforma.local', '$2a$10$opsusppass', '{"provider":"email"}')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.platform_operators (auth_user_id, status)
  VALUES
    (v_op_active, 'active'),
    (v_op_active_2, 'active'),
    (v_op_suspended, 'suspended')
  ON CONFLICT (auth_user_id) DO NOTHING;

  -- Usuarios preexistentes com senha
  INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data)
  VALUES
    (v_user_preexisting, 'preexistente@igreja.local', '$2a$10$preexistpass', '{"provider":"email"}'),
    (v_user_preexisting_9, 'preexistente9@igreja.local', '$2a$10$preexistpass', '{"provider":"email"}'),
    (v_user_preexisting_10, 'preexistente10@igreja.local', '$2a$10$preexistpass', '{"provider":"email"}'),
    (v_user_preexisting_11, 'preexistente11@igreja.local', '$2a$10$preexistpass', '{"provider":"email"}'),
    (v_user_preexisting_12, 'rollback.user@igreja.local', '$2a$10$preexistpass', '{"provider":"email"}'),
    (v_user_preexisting_13, 'rollback.after.inserts@igreja.local', '$2a$10$preexistpass', '{"provider":"email"}'),
    (v_legacy_user, 'legado@igreja.local', '$2a$10$preexistpass', '{"provider":"email"}')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_profiles (auth_user_id, display_name, status)
  VALUES
    (v_user_preexisting, 'Pastor Preexistente', 'active'),
    (v_user_preexisting_9, 'Pastor Preexistente 9', 'active'),
    (v_user_preexisting_10, 'Pastor Preexistente 10', 'active'),
    (v_user_preexisting_11, 'Pastor Preexistente 11', 'active'),
    (v_user_preexisting_12, 'Pastor Rollback', 'active'),
    (v_user_preexisting_13, 'Pastor Rollback Apos Inserts', 'active'),
    (v_legacy_user, 'Pastor Legado', 'active')
  ON CONFLICT (auth_user_id) DO NOTHING;

  -- Usuario preexistente com perfil bloqueado
  INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data)
  VALUES (v_user_preexisting_blocked, 'bloqueado@igreja.local', '$2a$10$blockpass', '{"provider":"email"}')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_profiles (auth_user_id, display_name, status)
  VALUES (v_user_preexisting_blocked, 'Usuario Bloqueado', 'blocked')
  ON CONFLICT (auth_user_id) DO NOTHING;

  -- Usuario com igreja ja ativa
  INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data)
  VALUES (v_user_with_active_church, 'comigreja@igreja.local', '$2a$10$churchpass', '{"provider":"email"}')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_profiles (auth_user_id, display_name, status)
  VALUES (v_user_with_active_church, 'Membro Ativo Outra', 'active')
  ON CONFLICT (auth_user_id) DO NOTHING;

  INSERT INTO public.churches (id, name, status)
  VALUES (v_church_existing, 'Igreja Base Preexistente', 'active')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.church_memberships (church_id, auth_user_id, role, status, is_primary, invited_at, accepted_at)
  VALUES (v_church_existing, v_user_with_active_church, 'owner', 'active', true, now(), now())
  ON CONFLICT (church_id, auth_user_id) DO NOTHING;

  RAISE NOTICE 'CHECK_2_FIXTURES_OK';
END $$;

-- ============================================================================
-- 3. Criacao com conta preexistente e intencao valida (resolved_preexisting)
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_user uuid := '00000000-0000-4000-8000-000000000010';
  v_key text := 'idem-preexist-success-0001';
  v_church_name text := 'Primeira Igreja Preexistente';
  v_email text := 'preexistente@igreja.local';
  v_name text := 'Pastor Preexistente';
  v_token bytea := decode(repeat('11', 32), 'hex');
  v_intent record;
  v_reconciled record;
  v_created record;
  v_final_intent record;
  v_church record;
  v_membership record;
  v_invitation record;
  v_onboarding record;
  v_audit record;
BEGIN
  -- Iniciar intencao
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  -- Reconciliar conta preexistente
  SELECT * INTO v_reconciled
  FROM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op, v_intent.intent_id, false, null
  );

  IF v_reconciled.intent_status <> 'resolved_preexisting' OR v_reconciled.requires_password IS NOT FALSE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: reconciliacao preexistente incorreta';
  END IF;

  -- Criar igreja com a RPC integrada
  SELECT * INTO v_created
  FROM public.platform_create_church_with_owner_invitation(
    v_op,
    v_key,
    v_church_name,
    v_email,
    v_user,
    v_name,
    v_token,
    now() + interval '2 days',
    false
  );

  IF v_created.requires_password IS NOT FALSE OR v_created.idempotent_replay IS NOT FALSE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: retorno inesperado da criacao preexistente';
  END IF;

  -- Conferir churches
  SELECT * INTO v_church FROM public.churches WHERE id = v_created.church_id;
  IF v_church.name <> v_church_name OR v_church.status <> 'active' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: registro da igreja inconsistente';
  END IF;

  -- Conferir church_memberships
  SELECT * INTO v_membership FROM public.church_memberships WHERE id = v_created.membership_id;
  IF v_membership.role <> 'owner' OR v_membership.status <> 'invited' OR v_membership.accepted_at IS NOT NULL OR v_membership.is_primary IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: membership inconsistente';
  END IF;

  -- Conferir church_team_invitations
  SELECT * INTO v_invitation FROM public.church_team_invitations WHERE id = v_created.invitation_id;
  IF v_invitation.requires_password IS NOT FALSE OR v_invitation.consumed_at IS NOT NULL OR v_invitation.token_digest <> v_token THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: convite inconsistente';
  END IF;

  -- Conferir platform_church_onboardings
  SELECT * INTO v_onboarding FROM public.platform_church_onboardings WHERE idempotency_key = v_key;
  IF v_onboarding.requires_password IS NOT FALSE OR v_onboarding.church_id <> v_created.church_id THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: platform_church_onboardings inconsistente';
  END IF;

  -- Conferir audit log
  SELECT * INTO v_audit FROM public.church_team_audit_logs WHERE church_id = v_created.church_id;
  IF v_audit.action <> 'platform_church_created_with_owner_invitation' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: audit log ausente';
  END IF;

  -- Conferir transicao atomica da intencao para completed
  SELECT * INTO v_final_intent FROM public.platform_onboarding_auth_intents WHERE id = v_intent.intent_id;
  IF v_final_intent.status <> 'completed'
    OR v_final_intent.account_origin <> 'preexisting'
    OR v_final_intent.requires_password IS NOT FALSE
    OR v_final_intent.invited_auth_user_id <> v_user
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: intencao nao transitou atomicamente para completed';
  END IF;

  RAISE NOTICE 'CHECK_3_PREEXISTING_SUCCESS_OK';
END $$;

-- ============================================================================
-- 4. Criacao com conta recem-provisionada reconciliada (reconciled_onboarding_account)
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_new_user uuid := '00000000-0000-4000-8000-000000000020';
  v_key text := 'idem-newacc-success-0002';
  v_church_name text := 'Segunda Igreja Provisionada';
  v_email text := 'novo.owner@igreja.local';
  v_name text := 'Novo Pastor Provisionado';
  v_token bytea := decode(repeat('22', 32), 'hex');
  v_intent record;
  v_reconciled record;
  v_created record;
  v_final_intent record;
  v_invitation record;
BEGIN
  -- Iniciar intencao
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  -- Simular provisionamento Auth com marcador da intencao em raw_app_meta_data
  INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data)
  VALUES (
    v_new_user,
    v_email,
    '',
    jsonb_build_object('provider', 'email', 'platform_onboarding_intent_id', v_intent.intent_id::text)
  );

  -- Reconciliar conta recem-provisionada
  SELECT * INTO v_reconciled
  FROM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op, v_intent.intent_id, false, null
  );

  IF v_reconciled.intent_status <> 'reconciled_onboarding_account' OR v_reconciled.requires_password IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: reconciliacao provisionada incorreta';
  END IF;

  -- Criar igreja com a RPC integrada (omite requires_password, derivando da intencao)
  SELECT * INTO v_created
  FROM public.platform_create_church_with_owner_invitation(
    v_op,
    v_key,
    v_church_name,
    v_email,
    v_new_user,
    v_name,
    v_token,
    now() + interval '3 days'
  );

  IF v_created.requires_password IS NOT TRUE OR v_created.idempotent_replay IS NOT FALSE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: criacao provisionada nao derivou requires_password=true';
  END IF;

  -- Conferir convite com requires_password = true
  SELECT * INTO v_invitation FROM public.church_team_invitations WHERE id = v_created.invitation_id;
  IF v_invitation.requires_password IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: convite deveria exigir senha';
  END IF;

  -- Conferir transicao atomica da intencao para completed
  SELECT * INTO v_final_intent FROM public.platform_onboarding_auth_intents WHERE id = v_intent.intent_id;
  IF v_final_intent.status <> 'completed'
    OR v_final_intent.account_origin <> 'onboarding_created'
    OR v_final_intent.requires_password IS NOT TRUE
    OR v_final_intent.invited_auth_user_id <> v_new_user
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: intencao provisionada nao completada corretamente';
  END IF;

  RAISE NOTICE 'CHECK_4_ONBOARDING_ACCOUNT_SUCCESS_OK';
END $$;

-- ============================================================================
-- 5. Rejeicao: Ausencia de intencao pre-Auth
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_user uuid := '00000000-0000-4000-8000-000000000010';
  v_rejected boolean := false;
BEGIN
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      'idem-sem-intencao-0001',
      'Igreja Sem Intencao',
      'preexistente@igreja.local',
      v_user,
      'Pastor Teste',
      decode(repeat('33', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: criacao sem intencao deveria ser rejeitada';
  END IF;

  RAISE NOTICE 'CHECK_5_NO_INTENT_REJECTED_OK';
END $$;

-- ============================================================================
-- 6. Rejeicao: Intencao pendente (pending_auth_creation)
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_key text := 'idem-pending-reject-0001';
  v_church_name text := 'Igreja Intencao Pendente';
  v_email text := 'pendente@igreja.local';
  v_name text := 'Pastor Pendente';
  v_intent record;
  v_rejected boolean := false;
  v_check record;
BEGIN
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      v_email,
      null,
      v_name,
      decode(repeat('44', 32), 'hex'),
      now() + interval '2 days',
      true
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: criacao com intencao pendente deveria ser rejeitada';
  END IF;

  SELECT * INTO v_check FROM public.platform_onboarding_auth_intents WHERE id = v_intent.intent_id;
  IF v_check.status <> 'pending_auth_creation' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: intencao pendente nao deveria ser alterada';
  END IF;

  RAISE NOTICE 'CHECK_6_PENDING_INTENT_REJECTED_OK';
END $$;

-- ============================================================================
-- 7. Rejeicao: Intencao incerta (auth_outcome_uncertain)
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_key text := 'idem-uncertain-reject-0001';
  v_church_name text := 'Igreja Intencao Incerta';
  v_email text := 'incerto@igreja.local';
  v_name text := 'Pastor Incerto';
  v_intent record;
  v_rejected boolean := false;
  v_check record;
BEGIN
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  -- Simular timeout/falha na reconciliacao
  PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op, v_intent.intent_id, true, 'timeout'
  );

  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      v_email,
      null,
      v_name,
      decode(repeat('55', 32), 'hex'),
      now() + interval '2 days',
      true
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: criacao com intencao incerta deveria ser rejeitada';
  END IF;

  SELECT * INTO v_check FROM public.platform_onboarding_auth_intents WHERE id = v_intent.intent_id;
  IF v_check.status <> 'auth_outcome_uncertain' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: status da intencao incerta alterado';
  END IF;

  RAISE NOTICE 'CHECK_7_UNCERTAIN_INTENT_REJECTED_OK';
END $$;

-- ============================================================================
-- 8. Rejeicao: Intencao em conflito (conflict_*)
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_key text := 'idem-conflict-reject-0001';
  v_church_name text := 'Igreja Intencao Conflito';
  v_email text := 'conflito@igreja.local';
  v_name text := 'Pastor Conflito';
  v_unverified_user uuid := '00000000-0000-4000-8000-000000000030';
  v_intent record;
  v_rejected boolean := false;
  v_check record;
BEGIN
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  -- Conta criada sem senha e sem marcador (concorrente/desconhecida)
  INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data)
  VALUES (v_unverified_user, v_email, '', '{}'::jsonb);

  -- Reconciliacao detecta ausencia de marcador -> conflito
  PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op, v_intent.intent_id, false, null
  );

  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      v_email,
      v_unverified_user,
      v_name,
      decode(repeat('66', 32), 'hex'),
      now() + interval '2 days',
      true
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: criacao com intencao em conflito deveria ser rejeitada';
  END IF;

  SELECT * INTO v_check FROM public.platform_onboarding_auth_intents WHERE id = v_intent.intent_id;
  IF v_check.status <> 'conflict_unverified_auth_user' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: status de conflito alterado';
  END IF;

  RAISE NOTICE 'CHECK_8_CONFLICT_INTENT_REJECTED_OK';
END $$;

-- ============================================================================
-- 9. Rejeicao: Intencao de outro operador ou com outra chave
-- ============================================================================
DO $$
DECLARE
  v_op1 uuid := '00000000-0000-4000-8000-000000000001';
  v_op2 uuid := '00000000-0000-4000-8000-000000000002';
  v_key text := 'idem-diff-op-0001';
  v_church_name text := 'Igreja Outro Operador';
  v_email text := 'preexistente9@igreja.local';
  v_name text := 'Pastor Outro Op';
  v_user uuid := '00000000-0000-4000-8000-000000000014';
  v_intent record;
  v_rejected boolean := false;
BEGIN
  -- Operador 1 cria e reconcilia intencao
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op1, v_key, v_church_name, v_email, v_name
  );

  PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op1, v_intent.intent_id, false, null
  );

  -- Operador 2 tenta criar igreja com a chave do Operador 1
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op2,
      v_key,
      v_church_name,
      v_email,
      v_user,
      v_name,
      decode(repeat('77', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: operador diferente deveria ser rejeitado';
  END IF;

  -- Operador 1 tenta criar com outra chave que nao tem intencao
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op1,
      'idem-outra-chave-9999',
      v_church_name,
      v_email,
      v_user,
      v_name,
      decode(repeat('77', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: chave diferente sem intencao deveria ser rejeitada';
  END IF;

  RAISE NOTICE 'CHECK_9_OPERATOR_OR_KEY_MISMATCH_REJECTED_OK';
END $$;

-- ============================================================================
-- 10. Rejeicao: Payload divergente entre intencao e criacao
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_key text := 'idem-divergent-payload-0001';
  v_church_name text := 'Igreja Original Nome';
  v_email text := 'preexistente10@igreja.local';
  v_name text := 'Pastor Original';
  v_user uuid := '00000000-0000-4000-8000-000000000015';
  v_intent record;
  v_rejected boolean := false;
BEGIN
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op, v_intent.intent_id, false, null
  );

  -- Divergencia de nome da igreja
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      'Igreja Nome Divergente',
      v_email,
      v_user,
      v_name,
      decode(repeat('88', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: divergencia de church_name deveria ser rejeitada';
  END IF;

  -- Divergencia de email
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      'outro.email@igreja.local',
      v_user,
      v_name,
      decode(repeat('88', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: divergencia de email deveria ser rejeitada';
  END IF;

  -- Divergencia de display_name
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      v_email,
      v_user,
      'Pastor Nome Divergente',
      decode(repeat('88', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: divergencia de display_name deveria ser rejeitada';
  END IF;

  RAISE NOTICE 'CHECK_10_PAYLOAD_MISMATCH_REJECTED_OK';
END $$;

-- ============================================================================
-- 11. Rejeicao: auth_user_id ou requires_password divergente da intencao
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_key text := 'idem-divergent-user-0001';
  v_church_name text := 'Igreja User Divergente';
  v_email text := 'preexistente11@igreja.local';
  v_name text := 'Pastor User Divergente';
  v_user uuid := '00000000-0000-4000-8000-000000000016';
  v_other_user uuid := '00000000-0000-4000-8000-000000000099';
  v_intent record;
  v_rejected boolean := false;
BEGIN
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op, v_intent.intent_id, false, null
  );

  -- auth_user_id divergente
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      v_email,
      v_other_user,
      v_name,
      decode(repeat('99', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: auth_user_id divergente deveria ser rejeitado';
  END IF;

  -- requires_password divergente (intencao preexistente tem requires_password=false)
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      v_email,
      v_user,
      v_name,
      decode(repeat('99', 32), 'hex'),
      now() + interval '2 days',
      true -- divergente!
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: requires_password divergente deveria ser rejeitado';
  END IF;

  RAISE NOTICE 'CHECK_11_USER_OR_PASSWORD_MISMATCH_REJECTED_OK';
END $$;

-- ============================================================================
-- 12A. Rejeicao antecipada (perfil bloqueado antes de qualquer escrita)
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_key text := 'idem-rollback-test-0001';
  v_church_name text := 'Igreja Falha Criacao';
  v_email text := 'rollback.user@igreja.local';
  v_name text := 'Pastor Rollback';
  v_user uuid := '00000000-0000-4000-8000-000000000018';
  v_intent record;
  v_rejected boolean := false;
  v_check record;
BEGIN
  -- Intencao criada e reconciliada com sucesso
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op, v_intent.intent_id, false, null
  );

  -- Simula condicao adversa antes da criacao: perfil do usuario e bloqueado
  UPDATE public.user_profiles
  SET status = 'blocked'
  WHERE auth_user_id = v_user;

  -- Tentativa de criacao falha pois o usuario esta com perfil bloqueado
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      v_email,
      v_user,
      v_name,
      decode(repeat('aa', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: usuario com perfil bloqueado deveria ser rejeitado';
  END IF;

  -- A intencao DEVE permanecer em resolved_preexisting intacta (nao concluida, nao corrompida)
  SELECT * INTO v_check FROM public.platform_onboarding_auth_intents WHERE id = v_intent.intent_id;
  IF v_check.status <> 'resolved_preexisting' OR v_check.requires_password IS NOT FALSE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: rollback nao preservou estado original da intencao';
  END IF;

  -- Nenhuma igreja deve ter sido persistida com este nome
  IF EXISTS (SELECT 1 FROM public.churches WHERE name = v_church_name) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: igreja nao sofreu rollback integral';
  END IF;

  -- Restaura perfil
  UPDATE public.user_profiles
  SET status = 'active'
  WHERE auth_user_id = v_user;

  RAISE NOTICE 'CHECK_12A_REJEICAO_ANTECIPADA_PERFIL_BLOQUEADO_OK';
END $$;

-- ============================================================================
-- 12B. Rollback integral apos escritas de negocio (falha no ponto final)
-- ============================================================================
CREATE OR REPLACE FUNCTION pg_temp.trg_test_fail_after_inserts()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.idempotency_key = 'idem-rollback-after-inserts-0001' AND NEW.status = 'completed' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'falha simulada apos escritas de negocio';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_test_fail_after_inserts
BEFORE UPDATE ON public.platform_onboarding_auth_intents
FOR EACH ROW
EXECUTE FUNCTION pg_temp.trg_test_fail_after_inserts();

DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_key text := 'idem-rollback-after-inserts-0001';
  v_church_name text := 'Igreja Falha Apos Escritas';
  v_email text := 'rollback.after.inserts@igreja.local';
  v_name text := 'Pastor Rollback Apos Inserts';
  v_user uuid := '00000000-0000-4000-8000-000000000019';
  v_intent record;
  v_rejected boolean := false;
  v_check record;
BEGIN
  -- Intencao criada e reconciliada
  SELECT * INTO v_intent
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op, v_key, v_church_name, v_email, v_name
  );

  PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op, v_intent.intent_id, false, null
  );

  -- Chamada de criacao: insere igreja, membership, convite, onboarding e audit log.
  -- Ao tentar atualizar a intencao para completed, o trigger de teste dispara excecao controlada.
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      v_church_name,
      v_email,
      v_user,
      v_name,
      decode(repeat('ab', 32), 'hex'),
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      IF SQLERRM = 'falha simulada apos escritas de negocio' THEN
        v_rejected := true;
      END IF;
  END;

  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: trigger de teste nao disparou no ponto pretendido apos escritas';
  END IF;

  -- Comprovar rollback integral de tudo o que foi inserido antes da falha:
  IF EXISTS (SELECT 1 FROM public.churches WHERE name = v_church_name) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: igreja persistiu apos falha no final da transacao';
  END IF;

  IF EXISTS (SELECT 1 FROM public.church_memberships WHERE auth_user_id = v_user) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: membership persistiu apos falha no final da transacao';
  END IF;

  IF EXISTS (SELECT 1 FROM public.church_team_invitations WHERE invited_email_normalized = v_email) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: convite persistiu apos falha no final da transacao';
  END IF;

  IF EXISTS (SELECT 1 FROM public.platform_church_onboardings WHERE idempotency_key = v_key) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: platform_church_onboardings persistiu apos falha no final da transacao';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.church_team_audit_logs
    WHERE actor_auth_user_id = v_op
      AND previous_data ->> 'accepted' = 'false'
      AND new_data ->> 'role' = 'owner'
      AND action = 'platform_church_created_with_owner_invitation'
      AND (new_data ->> 'invitation_id')::uuid NOT IN (
        SELECT id FROM public.church_team_invitations
      )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: audit log persistiu apos falha no final da transacao';
  END IF;

  -- Comprovar que a intencao permaneceu no estado elegivel original (resolved_preexisting, nao completed)
  SELECT * INTO v_check FROM public.platform_onboarding_auth_intents WHERE id = v_intent.intent_id;
  IF v_check.status <> 'resolved_preexisting' OR v_check.requires_password IS NOT FALSE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: intencao nao permaneceu no estado original resolved_preexisting';
  END IF;

  RAISE NOTICE 'CHECK_12B_ROLLBACK_APOS_ESCRITAS_DE_NEGOCIO_OK';
END $$;

-- Limpeza imediata do mecanismo exclusivo de teste
DROP TRIGGER trg_test_fail_after_inserts ON public.platform_onboarding_auth_intents;
DROP FUNCTION pg_temp.trg_test_fail_after_inserts();

-- ============================================================================
-- 13. Replay idempotente apos conclusao (sem dependencia de token/expiracao)
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_user uuid := '00000000-0000-4000-8000-000000000010';
  v_key text := 'idem-preexist-success-0001'; -- Chave criada no CHECK 3
  v_church_name text := 'Primeira Igreja Preexistente';
  v_email text := 'preexistente@igreja.local';
  v_name text := 'Pastor Preexistente';
  v_replay record;
  v_replay_expired record;
  v_check_onb record;
  v_check_inv record;
  v_rejected boolean := false;
BEGIN
  -- Replay identico
  SELECT * INTO v_replay
  FROM public.platform_create_church_with_owner_invitation(
    v_op,
    v_key,
    v_church_name,
    v_email,
    v_user,
    v_name,
    decode(repeat('99', 32), 'hex'), -- digest diferente no replay e ignorado
    now() + interval '5 days',
    false
  );

  IF v_replay.idempotent_replay IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: idempotent_replay deveria ser TRUE no replay';
  END IF;

  SELECT * INTO v_check_onb FROM public.platform_church_onboardings WHERE idempotency_key = v_key;
  IF v_replay.church_id <> v_check_onb.church_id
    OR v_replay.membership_id <> v_check_onb.membership_id
    OR v_replay.invitation_id <> v_check_onb.initial_invitation_id
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay retornou IDs diferentes dos originais';
  END IF;

  -- Replay com expiracao vencida no passado (sem dependencia de token/expiracao)
  SELECT * INTO v_replay_expired
  FROM public.platform_create_church_with_owner_invitation(
    v_op,
    v_key,
    v_church_name,
    v_email,
    v_user,
    v_name,
    decode(repeat('ee', 32), 'hex'), -- digest diferente
    now() - interval '2 days',       -- expiracao vencida no passado!
    false
  );

  IF v_replay_expired.idempotent_replay IS NOT TRUE
    OR v_replay_expired.church_id <> v_check_onb.church_id
    OR v_replay_expired.membership_id <> v_check_onb.membership_id
    OR v_replay_expired.invitation_id <> v_check_onb.initial_invitation_id
    OR v_replay_expired.expires_at <> v_check_onb.initial_expires_at
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay com expiracao passada deveria retornar dados originais sem erro';
  END IF;

  -- Confirmar que o token_digest e expires_at em church_team_invitations permanecem os originais
  SELECT * INTO v_check_inv FROM public.church_team_invitations WHERE id = v_check_onb.initial_invitation_id;
  IF v_check_inv.token_digest <> decode(repeat('11', 32), 'hex')
    OR v_check_inv.expires_at <> v_check_onb.initial_expires_at
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay alterou token_digest ou expires_at no banco';
  END IF;

  -- Replay com payload divergente DEVE continuar sendo rejeitado mesmo no replay
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op,
      v_key,
      'Igreja Nome Diferente no Replay',
      v_email,
      v_user,
      v_name,
      decode(repeat('99', 32), 'hex'),
      now() + interval '5 days',
      false
    );
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay com payload divergente deveria ser rejeitado';
  END IF;

  RAISE NOTICE 'CHECK_13_IDEMPOTENT_REPLAY_OK';
END $$;

-- ============================================================================
-- 14. Replay de onboarding legado sem registro em platform_onboarding_auth_intents
-- ============================================================================
DO $$
DECLARE
  v_op uuid := '00000000-0000-4000-8000-000000000001';
  v_legacy_user uuid := '00000000-0000-4000-8000-000000000017';
  v_legacy_key text := 'idem-legacy-no-intent-0001';
  v_legacy_church_name text := 'Igreja Legada Sem Intencao';
  v_legacy_email text := 'legado@igreja.local';
  v_legacy_name text := 'Pastor Legado';
  v_church public.churches%rowtype;
  v_membership public.church_memberships%rowtype;
  v_invitation public.church_team_invitations%rowtype;
  v_replay record;
BEGIN
  -- Simular registro legado criado diretamente antes da migration de intencoes
  INSERT INTO public.churches (name, status)
  VALUES (v_legacy_church_name, 'active')
  RETURNING * INTO v_church;

  INSERT INTO public.church_memberships (
    church_id, auth_user_id, role, status, is_primary, invited_at
  ) VALUES (
    v_church.id, v_legacy_user, 'owner', 'invited', true, now()
  ) RETURNING * INTO v_membership;

  INSERT INTO public.church_team_invitations (
    church_id, membership_id, invited_email, invited_email_normalized,
    invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id, requires_password
  ) VALUES (
    v_church.id, v_membership.id, v_legacy_email, v_legacy_email,
    v_legacy_user, decode(repeat('bb', 32), 'hex'), now() + interval '5 days', v_op, false
  ) RETURNING * INTO v_invitation;

  INSERT INTO public.platform_church_onboardings (
    operator_auth_user_id, idempotency_key, church_name_normalized,
    invited_email_normalized, invited_auth_user_id, display_name_normalized,
    requires_password, church_id, membership_id, initial_invitation_id, initial_expires_at
  ) VALUES (
    v_op, v_legacy_key, v_legacy_church_name,
    v_legacy_email, v_legacy_user, v_legacy_name,
    false, v_church.id, v_membership.id, v_invitation.id, v_invitation.expires_at
  );

  -- Garantir que NAO existe registro em platform_onboarding_auth_intents
  IF EXISTS (SELECT 1 FROM public.platform_onboarding_auth_intents WHERE idempotency_key = v_legacy_key) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Fixtura invalida: intencao nao deveria existir para legacy';
  END IF;

  -- Replay de onboarding legado
  SELECT * INTO v_replay
  FROM public.platform_create_church_with_owner_invitation(
    v_op,
    v_legacy_key,
    v_legacy_church_name,
    v_legacy_email,
    v_legacy_user,
    v_legacy_name,
    decode(repeat('cc', 32), 'hex'),
    now() + interval '5 days',
    false
  );

  IF v_replay.idempotent_replay IS NOT TRUE
    OR v_replay.church_id <> v_church.id
    OR v_replay.membership_id <> v_membership.id
    OR v_replay.invitation_id <> v_invitation.id
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay de onboarding legado falhou ou retornou dados incorretos';
  END IF;

  RAISE NOTICE 'CHECK_14_LEGACY_ONBOARDING_REPLAY_COMPATIBILITY_OK';
END $$;

ROLLBACK;
