-- ============================================================================
-- TESTE SQL LOCAL: Rastreabilidade Pre-Auth e Reconciliacao de Intencoes
-- Alvo: supabase/migrations/20261012213000_platform_onboarding_auth_intents.sql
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
  v_rejected boolean;
BEGIN
  v_rejected := false;
  BEGIN
    PERFORM public.platform_begin_owner_onboarding_auth_intent(
      '00000000-0000-4000-8000-000000000001',
      'idem-anon-intent-0001',
      'Igreja Bloqueada Anon',
      'owner@exemplo.com',
      'Owner Teste'
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon executou platform_begin_owner_onboarding_auth_intent';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000999',
      false,
      null
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon executou platform_reconcile_owner_onboarding_auth_intent';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_get_owner_onboarding_auth_intent(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000999',
      null
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon executou platform_get_owner_onboarding_auth_intent';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM count(*) FROM public.platform_onboarding_auth_intents;
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon leu platform_onboarding_auth_intents';
  END IF;

  RAISE NOTICE 'CHECK_1A_ANON_BLOQUEADO_OK';
END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_rejected boolean;
BEGIN
  v_rejected := false;
  BEGIN
    PERFORM public.platform_begin_owner_onboarding_auth_intent(
      '00000000-0000-4000-8000-000000000001',
      'idem-auth-intent-0001',
      'Igreja Bloqueada Auth',
      'owner@exemplo.com',
      'Owner Teste'
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated executou platform_begin_owner_onboarding_auth_intent';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_reconcile_owner_onboarding_auth_intent(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000999',
      false,
      null
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated executou platform_reconcile_owner_onboarding_auth_intent';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_get_owner_onboarding_auth_intent(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000999',
      null
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated executou platform_get_owner_onboarding_auth_intent';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM count(*) FROM public.platform_onboarding_auth_intents;
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated leu platform_onboarding_auth_intents';
  END IF;

  RAISE NOTICE 'CHECK_1B_AUTHENTICATED_BLOQUEADO_OK';
END $$;
RESET ROLE;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_rejected boolean;
BEGIN
  -- service_role nao possui acesso direto a tabela (apenas via RPCs SECURITY DEFINER)
  v_rejected := false;
  BEGIN
    PERFORM count(*) FROM public.platform_onboarding_auth_intents;
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: service_role leu diretamente platform_onboarding_auth_intents';
  END IF;

  RAISE NOTICE 'CHECK_1C_SERVICE_ROLE_TABELA_DIRETA_BLOQUEADA_OK';
END $$;
RESET ROLE;

-- ============================================================================
-- 2. Preparacao de Fixtures Ficticias (como postgres)
-- ============================================================================
DO $$
DECLARE
  v_op_active_1 uuid := '00000000-0000-4000-8000-000000000001';
  v_op_active_2 uuid := '00000000-0000-4000-8000-000000000002';
  v_op_suspended uuid := '00000000-0000-4000-8000-000000000003';
  v_non_operator uuid := '00000000-0000-4000-8000-000000000004';
  v_preexisting_with_pwd uuid := '00000000-0000-4000-8000-000000000010';
  v_preexisting_no_pwd uuid := '00000000-0000-4000-8000-000000000011';
  v_foreign_marked_user uuid := '00000000-0000-4000-8000-000000000012';
BEGIN
  INSERT INTO auth.users (
    id,
    email,
    encrypted_password,
    raw_app_meta_data,
    raw_user_meta_data
  ) VALUES
    (
      v_op_active_1,
      'op1@plataforma.org',
      '$2a$10$op1_hash',
      '{"provider":"email"}'::jsonb,
      '{}'::jsonb
    ),
    (
      v_op_active_2,
      'op2@plataforma.org',
      '$2a$10$op2_hash',
      '{"provider":"email"}'::jsonb,
      '{}'::jsonb
    ),
    (
      v_op_suspended,
      'op.suspenso@plataforma.org',
      '$2a$10$opsusp_hash',
      '{"provider":"email"}'::jsonb,
      '{}'::jsonb
    ),
    (
      v_non_operator,
      'comum@igreja.org',
      '$2a$10$comum_hash',
      '{"provider":"email"}'::jsonb,
      '{}'::jsonb
    ),
    -- Conta preexistente COM senha
    (
      v_preexisting_with_pwd,
      'preexistente.com.senha@igreja.org',
      '$2a$10$preexisting_password_hash_intact',
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"display_name":"Pastor Com Senha"}'::jsonb
    ),
    -- Conta preexistente SEM senha (ex.: magiclink / OAuth)
    (
      v_preexisting_no_pwd,
      'preexistente.sem.senha@igreja.org',
      '',
      '{"provider":"magiclink","providers":["email"]}'::jsonb,
      '{"display_name":"Pastora Sem Senha"}'::jsonb
    ),
    -- Conta criada com marcador de outra intencao nao vinculada
    (
      v_foreign_marked_user,
      'marcador.alheio@igreja.org',
      '',
      '{"provider":"email","platform_onboarding_intent_id":"00000000-0000-4000-8000-999999999999"}'::jsonb,
      '{"display_name":"Usuario Marcador Alheio"}'::jsonb
    );

  INSERT INTO public.platform_operators (auth_user_id, status)
  VALUES
    (v_op_active_1, 'active'),
    (v_op_active_2, 'active'),
    (v_op_suspended, 'suspended');
END $$;

-- ============================================================================
-- 3. Operador Nao Autorizado (suspenso ou inexistente)
-- ============================================================================
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_op_suspended uuid := '00000000-0000-4000-8000-000000000003';
  v_non_operator uuid := '00000000-0000-4000-8000-000000000004';
  v_rejected boolean;
BEGIN
  v_rejected := false;
  BEGIN
    PERFORM public.platform_begin_owner_onboarding_auth_intent(
      v_op_suspended,
      'idem-suspenso-bloqueado-01',
      'Igreja Suspensa',
      'novo@igreja.org',
      'Novo Owner'
    );
  EXCEPTION
    WHEN raise_exception THEN
      v_rejected := (SQLSTATE = 'P0001');
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: operador suspenso iniciou intencao';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_begin_owner_onboarding_auth_intent(
      v_non_operator,
      'idem-nao-op-bloqueado-01',
      'Igreja Nao Operador',
      'novo@igreja.org',
      'Novo Owner'
    );
  EXCEPTION
    WHEN raise_exception THEN
      v_rejected := (SQLSTATE = 'P0001');
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: usuario comum iniciou intencao';
  END IF;

  RAISE NOTICE 'CHECK_2_OPERADOR_NAO_AUTORIZADO_BLOQUEADO_OK';
END $$;
RESET ROLE;

-- ============================================================================
-- 4. Conta Preexistente COM e SEM Senha (requires_password = false preservado)
-- ============================================================================
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_op_active_1 uuid := '00000000-0000-4000-8000-000000000001';
  v_preexisting_with_pwd uuid := '00000000-0000-4000-8000-000000000010';
  v_preexisting_no_pwd uuid := '00000000-0000-4000-8000-000000000011';
  v_res_with_pwd record;
  v_res_no_pwd record;
  v_replay_no_pwd record;
BEGIN
  -- 4A. Conta preexistente COM senha
  SELECT *
  INTO v_res_with_pwd
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_1,
    'idem-preexisting-with-pwd-01',
    '  Igreja Preexistente Com Senha  ',
    '  PREEXISTENTE.COM.SENHA@IGREJA.ORG ',
    '  Pastor Com Senha  '
  );

  IF v_res_with_pwd.intent_status <> 'resolved_preexisting'
    OR v_res_with_pwd.account_origin <> 'preexisting'
    OR v_res_with_pwd.invited_auth_user_id IS DISTINCT FROM v_preexisting_with_pwd
    OR v_res_with_pwd.requires_password IS DISTINCT FROM false
    OR v_res_with_pwd.conflict_reason IS NOT NULL
    OR v_res_with_pwd.idempotent_replay IS DISTINCT FROM false
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta preexistente com senha nao retornou resolved_preexisting / requires_password=false';
  END IF;

  -- 4B. Conta preexistente SEM senha (encrypted_password = '')
  SELECT *
  INTO v_res_no_pwd
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_1,
    'idem-preexisting-no-pwd-01',
    'Igreja Preexistente Sem Senha',
    'preexistente.sem.senha@igreja.org',
    'Pastora Sem Senha'
  );

  IF v_res_no_pwd.intent_status <> 'resolved_preexisting'
    OR v_res_no_pwd.account_origin <> 'preexisting'
    OR v_res_no_pwd.invited_auth_user_id IS DISTINCT FROM v_preexisting_no_pwd
    OR v_res_no_pwd.requires_password IS DISTINCT FROM false
    OR v_res_no_pwd.conflict_reason IS NOT NULL
    OR v_res_no_pwd.idempotent_replay IS DISTINCT FROM false
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta preexistente sem senha nao manteve requires_password=false';
  END IF;

  -- Replay idempotente da conta preexistente sem senha
  SELECT *
  INTO v_replay_no_pwd
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_1,
    'idem-preexisting-no-pwd-01',
    'Igreja Preexistente Sem Senha',
    'PREEXISTENTE.SEM.SENHA@IGREJA.ORG',
    'Pastora Sem Senha'
  );

  IF v_replay_no_pwd.intent_id IS DISTINCT FROM v_res_no_pwd.intent_id
    OR v_replay_no_pwd.requires_password IS DISTINCT FROM false
    OR v_replay_no_pwd.idempotent_replay IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay de conta preexistente sem senha divergiu';
  END IF;

  RAISE NOTICE 'CHECK_3_CONTA_PREEXISTENTE_COM_E_SEM_SENHA_OK';
END $$;
RESET ROLE;

-- ============================================================================
-- 5. Intencao sem Conta, Marcador Correspondente e Recuperacao apos Resultado Incerto
-- ============================================================================
DO $$
DECLARE
  v_op_active_1 uuid := '00000000-0000-4000-8000-000000000001';
  v_created_auth_user uuid := '00000000-0000-4000-8000-000000000020';
  v_begin_res record;
  v_uncertain_res record;
  v_query_res record;
  v_reconciled_res record;
  v_church_res record;
  v_completed_replay record;
BEGIN
  -- 5A. Iniciar intencao quando a conta ainda nao existe em auth.users
  SET LOCAL ROLE service_role;
  SELECT *
  INTO v_begin_res
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_1,
    'idem-onboarding-novo-0001',
    'Igreja Nova Esperanca',
    'novo.owner@esperanca.org',
    'Pastor Novo Owner'
  );

  IF v_begin_res.intent_status <> 'pending_auth_creation'
    OR v_begin_res.account_origin <> 'onboarding_created'
    OR v_begin_res.invited_auth_user_id IS NOT NULL
    OR v_begin_res.requires_password IS DISTINCT FROM true
    OR v_begin_res.idempotent_replay IS DISTINCT FROM false
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: intencao sem conta nao iniciou como pending_auth_creation / requires_password=true';
  END IF;

  -- 5B. Simular resultado incerto (timeout na chamada Auth antes da conta aparecer)
  SELECT *
  INTO v_uncertain_res
  FROM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op_active_1,
    v_begin_res.intent_id,
    true,
    'auth_request_timeout'
  );

  IF v_uncertain_res.intent_status <> 'auth_outcome_uncertain'
    OR v_uncertain_res.invited_auth_user_id IS NOT NULL
    OR v_uncertain_res.requires_password IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: resultado incerto sem conta nao persistiu auth_outcome_uncertain';
  END IF;

  SELECT *
  INTO v_query_res
  FROM public.platform_get_owner_onboarding_auth_intent(
    v_op_active_1,
    v_begin_res.intent_id,
    null
  );

  IF v_query_res.intent_status <> 'auth_outcome_uncertain'
    OR v_query_res.last_failure_code <> 'auth_request_timeout'
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: consulta da intencao nao refletiu auth_outcome_uncertain';
  END IF;

  -- 5C. Simular efetivacao da criacao pela API Admin (como postgres no lab)
  --     contendo exatamente raw_app_meta_data.platform_onboarding_intent_id = intent_id
  RESET ROLE;
  INSERT INTO auth.users (
    id,
    email,
    encrypted_password,
    raw_app_meta_data,
    raw_user_meta_data
  ) VALUES (
    v_created_auth_user,
    'novo.owner@esperanca.org',
    '',
    jsonb_build_object(
      'provider', 'email',
      'platform_onboarding_intent_id', v_begin_res.intent_id::text
    ),
    jsonb_build_object('display_name', 'Pastor Novo Owner')
  );

  -- 5D. Recuperacao apos resultado incerto via reconciliacao automatica
  SET LOCAL ROLE service_role;
  SELECT *
  INTO v_reconciled_res
  FROM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op_active_1,
    v_begin_res.intent_id,
    false,
    null
  );

  IF v_reconciled_res.intent_status <> 'reconciled_onboarding_account'
    OR v_reconciled_res.account_origin <> 'onboarding_created'
    OR v_reconciled_res.invited_auth_user_id IS DISTINCT FROM v_created_auth_user
    OR v_reconciled_res.requires_password IS DISTINCT FROM true
    OR v_reconciled_res.conflict_reason IS NOT NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: reconciliacao com marcador exato nao atribuiu a conta ao onboarding';
  END IF;

  -- 5E. Concluir criacao da igreja com a RPC commitada e simular definicao de senha posterior pelo usuario;
  --     confirmar que requires_password original (true) permanece preservado nas consultas e replays
  SELECT *
  INTO v_church_res
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active_1,
    'idem-onboarding-novo-0001',
    'Igreja Nova Esperanca',
    'novo.owner@esperanca.org',
    v_created_auth_user,
    'Pastor Novo Owner',
    decode(repeat('11', 32), 'hex'),
    now() + interval '3 days',
    v_reconciled_res.requires_password
  );

  RESET ROLE;
  UPDATE auth.users
  SET encrypted_password = '$2a$10$user_defined_password_after_accept'
  WHERE id = v_created_auth_user;

  SET LOCAL ROLE service_role;
  SELECT *
  INTO v_completed_replay
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_1,
    'idem-onboarding-novo-0001',
    'Igreja Nova Esperanca',
    'novo.owner@esperanca.org',
    'Pastor Novo Owner'
  );

  IF v_completed_replay.intent_status <> 'completed'
    OR v_completed_replay.requires_password IS DISTINCT FROM true
    OR v_completed_replay.invited_auth_user_id IS DISTINCT FROM v_created_auth_user
    OR v_completed_replay.idempotent_replay IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: operacao concluida nao preservou requires_password=true original';
  END IF;

  RAISE NOTICE 'CHECK_4_INTENCAO_MARCADOR_INCERTO_E_PRESERVACAO_OK';
END $$;
RESET ROLE;

-- ============================================================================
-- 6. Cadastro Concorrente SEM Marcador (incluindo falsificacao em raw_user_meta_data)
--    e COM Marcador Diferente + Concorrencia entre Operadores
-- ============================================================================
DO $$
DECLARE
  v_op_active_1 uuid := '00000000-0000-4000-8000-000000000001';
  v_op_active_2 uuid := '00000000-0000-4000-8000-000000000002';
  v_concurrent_unmarked_user uuid := '00000000-0000-4000-8000-000000000021';
  v_concurrent_other_op_user uuid := '00000000-0000-4000-8000-000000000022';
  v_intent_unmarked record;
  v_reconcile_unmarked record;
  v_intent_op1 record;
  v_intent_op2_blocked record;
  v_intent_mismatch record;
  v_reconcile_mismatch record;
  v_begin_foreign_marker record;
BEGIN
  -- 6A. Iniciar intencao quando conta nao existe; antes da criacao Auth do onboarding,
  --     um cadastro externo concorrente cria a conta SEM marcador em raw_app_meta_data,
  --     mas tentando forjar platform_onboarding_intent_id em raw_user_meta_data!
  SET LOCAL ROLE service_role;
  SELECT *
  INTO v_intent_unmarked
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_1,
    'idem-concorrente-sem-marcador-01',
    'Igreja Concorrente Externa',
    'externo.concorrente@igreja.org',
    'Usuario Externo'
  );

  RESET ROLE;
  INSERT INTO auth.users (
    id,
    email,
    encrypted_password,
    raw_app_meta_data,
    raw_user_meta_data
  ) VALUES (
    v_concurrent_unmarked_user,
    'externo.concorrente@igreja.org',
    '',
    '{"provider":"email"}'::jsonb,
    jsonb_build_object(
      'display_name', 'Usuario Externo',
      'platform_onboarding_intent_id', v_intent_unmarked.intent_id::text
    )
  );

  SET LOCAL ROLE service_role;
  SELECT *
  INTO v_reconcile_unmarked
  FROM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op_active_1,
    v_intent_unmarked.intent_id,
    false,
    'email_exists'
  );

  IF v_reconcile_unmarked.intent_status <> 'conflict_unverified_auth_user'
    OR v_reconcile_unmarked.conflict_reason <> 'concurrent_unmarked_account'
    OR v_reconcile_unmarked.invited_auth_user_id IS NOT NULL
    OR v_reconcile_unmarked.requires_password IS NOT NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta concorrente sem marcador em raw_app_meta_data foi aceita indevidamente';
  END IF;

  -- 6B. Concorrencia entre dois operadores para o mesmo e-mail enquanto a primeira intencao esta ativa
  SELECT *
  INTO v_intent_op1
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_1,
    'idem-op1-disputa-email-01',
    'Igreja Disputa Op1',
    'disputa@igreja.org',
    'Owner Disputa'
  );

  SELECT *
  INTO v_intent_op2_blocked
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_2,
    'idem-op2-disputa-email-01',
    'Igreja Disputa Op2',
    'disputa@igreja.org',
    'Owner Disputa'
  );

  IF v_intent_op1.intent_status <> 'pending_auth_creation'
    OR v_intent_op2_blocked.intent_status <> 'conflict_concurrent_intent'
    OR v_intent_op2_blocked.conflict_reason <> 'active_intent_for_email'
    OR v_intent_op2_blocked.invited_auth_user_id IS NOT NULL
    OR v_intent_op2_blocked.requires_password IS NOT NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: segundo operador concorrente nao recebeu conflict_concurrent_intent';
  END IF;

  -- 6C. Conta aparece com marcador de OUTRA intencao durante reconciliacao
  RESET ROLE;
  INSERT INTO auth.users (
    id,
    email,
    encrypted_password,
    raw_app_meta_data,
    raw_user_meta_data
  ) VALUES (
    v_concurrent_other_op_user,
    'disputa@igreja.org',
    '',
    '{"provider":"email","platform_onboarding_intent_id":"00000000-0000-4000-8000-888888888888"}'::jsonb,
    '{}'::jsonb
  );

  SET LOCAL ROLE service_role;
  SELECT *
  INTO v_reconcile_mismatch
  FROM public.platform_reconcile_owner_onboarding_auth_intent(
    v_op_active_1,
    v_intent_op1.intent_id,
    false,
    null
  );

  IF v_reconcile_mismatch.intent_status <> 'conflict_unverified_auth_user'
    OR v_reconcile_mismatch.conflict_reason <> 'mismatched_intent_marker'
    OR v_reconcile_mismatch.invited_auth_user_id IS NOT NULL
    OR v_reconcile_mismatch.requires_password IS NOT NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta com marcador diferente nao gerou conflict_unverified_auth_user / mismatched_intent_marker';
  END IF;

  -- 6D. Iniciar nova intencao contra conta que ja possui marcador de outra intencao nao vinculada
  SELECT *
  INTO v_begin_foreign_marker
  FROM public.platform_begin_owner_onboarding_auth_intent(
    v_op_active_1,
    'idem-foreign-marker-check-01',
    'Igreja Marcador Alheio',
    'marcador.alheio@igreja.org',
    'Usuario Marcador Alheio'
  );

  IF v_begin_foreign_marker.intent_status <> 'conflict_unverified_auth_user'
    OR v_begin_foreign_marker.conflict_reason <> 'mismatched_intent_marker'
    OR v_begin_foreign_marker.invited_auth_user_id IS NOT NULL
    OR v_begin_foreign_marker.requires_password IS NOT NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta com marcador alheio foi tratada como preexistente em vez de conflito';
  END IF;

  RAISE NOTICE 'CHECK_5_CONCORRENCIA_SEM_MARCADOR_E_MARCADOR_DIFERENTE_OK';
END $$;
RESET ROLE;

-- ============================================================================
-- 7. Conflito de Payload na Mesma Chave de Idempotencia
-- ============================================================================
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_op_active_1 uuid := '00000000-0000-4000-8000-000000000001';
  v_rejected boolean;
BEGIN
  -- Mesma chave 'idem-preexisting-no-pwd-01' com nome de igreja diferente
  v_rejected := false;
  BEGIN
    PERFORM public.platform_begin_owner_onboarding_auth_intent(
      v_op_active_1,
      'idem-preexisting-no-pwd-01',
      'Outro Nome de Igreja',
      'preexistente.sem.senha@igreja.org',
      'Pastora Sem Senha'
    );
  EXCEPTION
    WHEN raise_exception THEN
      v_rejected := (SQLSTATE = 'P0001' AND SQLERRM = 'idempotency key payload mismatch');
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de church_name na mesma chave nao rejeitado';
  END IF;

  -- Mesma chave com e-mail diferente
  v_rejected := false;
  BEGIN
    PERFORM public.platform_begin_owner_onboarding_auth_intent(
      v_op_active_1,
      'idem-preexisting-no-pwd-01',
      'Igreja Preexistente Sem Senha',
      'outro.email@igreja.org',
      'Pastora Sem Senha'
    );
  EXCEPTION
    WHEN raise_exception THEN
      v_rejected := (SQLSTATE = 'P0001' AND SQLERRM = 'idempotency key payload mismatch');
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de invited_email na mesma chave nao rejeitado';
  END IF;

  -- Mesma chave com display_name diferente
  v_rejected := false;
  BEGIN
    PERFORM public.platform_begin_owner_onboarding_auth_intent(
      v_op_active_1,
      'idem-preexisting-no-pwd-01',
      'Igreja Preexistente Sem Senha',
      'preexistente.sem.senha@igreja.org',
      'Outro Nome Exibicao'
    );
  EXCEPTION
    WHEN raise_exception THEN
      v_rejected := (SQLSTATE = 'P0001' AND SQLERRM = 'idempotency key payload mismatch');
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de display_name na mesma chave nao rejeitado';
  END IF;

  RAISE NOTICE 'CHECK_6_CONFLITO_PAYLOAD_IDEMPOTENCIA_OK';
END $$;
RESET ROLE;

-- ============================================================================
-- 8. Verificacao de Intacto (Nenhuma Alteracao ou Exclusao de Contas Existentes)
-- ============================================================================
DO $$
DECLARE
  v_preexisting_with_pwd uuid := '00000000-0000-4000-8000-000000000010';
  v_preexisting_no_pwd uuid := '00000000-0000-4000-8000-000000000011';
  v_foreign_marked_user uuid := '00000000-0000-4000-8000-000000000012';
  v_concurrent_unmarked_user uuid := '00000000-0000-4000-8000-000000000021';
  v_row record;
BEGIN
  SELECT * INTO v_row FROM auth.users WHERE id = v_preexisting_with_pwd;
  IF NOT FOUND
    OR v_row.encrypted_password <> '$2a$10$preexisting_password_hash_intact'
    OR v_row.raw_app_meta_data <> '{"provider":"email","providers":["email"]}'::jsonb
    OR v_row.raw_user_meta_data <> '{"display_name":"Pastor Com Senha"}'::jsonb
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta preexistente com senha foi alterada ou excluida';
  END IF;

  SELECT * INTO v_row FROM auth.users WHERE id = v_preexisting_no_pwd;
  IF NOT FOUND
    OR v_row.encrypted_password <> ''
    OR v_row.raw_app_meta_data <> '{"provider":"magiclink","providers":["email"]}'::jsonb
    OR v_row.raw_user_meta_data <> '{"display_name":"Pastora Sem Senha"}'::jsonb
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta preexistente sem senha foi alterada ou excluida';
  END IF;

  SELECT * INTO v_row FROM auth.users WHERE id = v_foreign_marked_user;
  IF NOT FOUND
    OR v_row.encrypted_password <> ''
    OR (v_row.raw_app_meta_data ->> 'platform_onboarding_intent_id') <> '00000000-0000-4000-8000-999999999999'
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta com marcador alheio foi alterada ou excluida';
  END IF;

  SELECT * INTO v_row FROM auth.users WHERE id = v_concurrent_unmarked_user;
  IF NOT FOUND
    OR v_row.encrypted_password <> ''
    OR v_row.raw_app_meta_data <> '{"provider":"email"}'::jsonb
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conta concorrente sem marcador foi alterada ou excluida';
  END IF;

  RAISE NOTICE 'CHECK_7_CONTAS_EXISTENTES_INTACTAS_OK';
END $$;

-- ============================================================================
-- 9. Testes Negativos de Consistencia de Estado (CHECK IS TRUE)
--    Garante que account_origin e requires_password nao aceitam NULL nos
--    estados que os exigem (pending_auth_creation, auth_outcome_uncertain,
--    reconciled_onboarding_account, resolved_preexisting, completed).
-- ============================================================================
DO $$
DECLARE
  v_op_active_1 uuid := '00000000-0000-4000-8000-000000000001';
  v_user_id uuid := '00000000-0000-4000-8000-000000000020';
  v_rejected boolean;
BEGIN
  -- 9A. pending_auth_creation: account_origin = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0001', 'Igreja Check Fail',
      'check.fail.1@igreja.org', 'Pastor Check Fail',
      'pending_auth_creation', null, null, true, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: pending_auth_creation aceitou account_origin = NULL';
  END IF;

  -- 9B. pending_auth_creation: requires_password = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0002', 'Igreja Check Fail',
      'check.fail.2@igreja.org', 'Pastor Check Fail',
      'pending_auth_creation', 'onboarding_created', null, null, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: pending_auth_creation aceitou requires_password = NULL';
  END IF;

  -- 9C. auth_outcome_uncertain: account_origin = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0003', 'Igreja Check Fail',
      'check.fail.3@igreja.org', 'Pastor Check Fail',
      'auth_outcome_uncertain', null, null, true, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: auth_outcome_uncertain aceitou account_origin = NULL';
  END IF;

  -- 9D. auth_outcome_uncertain: requires_password = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0004', 'Igreja Check Fail',
      'check.fail.4@igreja.org', 'Pastor Check Fail',
      'auth_outcome_uncertain', 'onboarding_created', null, null, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: auth_outcome_uncertain aceitou requires_password = NULL';
  END IF;

  -- 9E. reconciled_onboarding_account: account_origin = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0005', 'Igreja Check Fail',
      'check.fail.5@igreja.org', 'Pastor Check Fail',
      'reconciled_onboarding_account', null, v_user_id, true, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: reconciled_onboarding_account aceitou account_origin = NULL';
  END IF;

  -- 9F. reconciled_onboarding_account: requires_password = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0006', 'Igreja Check Fail',
      'check.fail.6@igreja.org', 'Pastor Check Fail',
      'reconciled_onboarding_account', 'onboarding_created', v_user_id, null, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: reconciled_onboarding_account aceitou requires_password = NULL';
  END IF;

  -- 9G. resolved_preexisting: account_origin = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0007', 'Igreja Check Fail',
      'check.fail.7@igreja.org', 'Pastor Check Fail',
      'resolved_preexisting', null, v_user_id, false, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: resolved_preexisting aceitou account_origin = NULL';
  END IF;

  -- 9H. resolved_preexisting: requires_password = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0008', 'Igreja Check Fail',
      'check.fail.8@igreja.org', 'Pastor Check Fail',
      'resolved_preexisting', 'preexisting', v_user_id, null, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: resolved_preexisting aceitou requires_password = NULL';
  END IF;

  -- 9I. completed: account_origin = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0009', 'Igreja Check Fail',
      'check.fail.9@igreja.org', 'Pastor Check Fail',
      'completed', null, v_user_id, true, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: completed aceitou account_origin = NULL';
  END IF;

  -- 9J. completed: requires_password = NULL deve falhar
  v_rejected := false;
  BEGIN
    INSERT INTO public.platform_onboarding_auth_intents (
      operator_auth_user_id, idempotency_key, church_name_normalized,
      invited_email_normalized, display_name_normalized,
      status, account_origin, invited_auth_user_id, requires_password, conflict_reason
    ) VALUES (
      v_op_active_1, 'idem-check-fail-0010', 'Igreja Check Fail',
      'check.fail.10@igreja.org', 'Pastor Check Fail',
      'completed', 'onboarding_created', v_user_id, null, null
    );
  EXCEPTION
    WHEN check_violation THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: completed aceitou requires_password = NULL';
  END IF;

  RAISE NOTICE 'CHECK_9_CONSTRAINT_CONSISTENCIA_ESTADO_IS_TRUE_OK';
END $$;

ROLLBACK;
