-- ============================================================================
-- TESTE SQL LOCAL: Controle de Senha Inicial e Retomada do Aceite
-- Alvo: supabase/migrations/20261015110000_platform_initial_password_and_acceptance_resumption.sql
-- Execucao 100% transacional (BEGIN ... ROLLBACK) com ON_ERROR_STOP=1
--
-- Cobertura:
-- 1. Permissoes e ACLs (anon, authenticated, service_role)
-- 2. Fixture e Massa de Dados para Testes
-- 3. Aquisicao concorrente de tentativa de senha (lease ativo)
-- 4. Confirmacao de tentativa atual e idempotencia
-- 5. Confirmacao antiga/conflitante rejeitada
-- 6. Expiracao mantendo resultado desconhecido (fail-closed, bloqueio de sobrescrita)
-- 7. Persistencia do estado de senha apos reenvio e bloqueio durante in_progress
-- 8. Bloqueio no aceite para estado de senha incerto e aceite normal/preexistente
-- 9. Aceite repetido do mesmo convite e destinatario (idempotencia estrita)
-- 10. Resposta perdida e consulta historica (Resumption State RPC)
-- 11. Teste explicito de falha intermediaria com rollback de efeitos parciais
-- 12. Token revogado ou substituido rejeitado
-- 13. Usuario divergente rejeitado
-- 14. Vinculo suspenso ou revogado nao reativa
-- 15. Limpeza transacional (ROLLBACK 100% limpo)
-- ============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- ============================================================================
-- 1. ACL e Permissoes Restritas
-- ============================================================================

-- 1A: anon bloqueado nas novas RPCs
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_rej integer := 0;
BEGIN
  BEGIN
    PERFORM public.platform_acquire_initial_password_attempt(
      '00000000-0000-4000-8000-000000000001',
      decode(repeat('aa', 32), 'hex'),
      '00000000-0000-4000-8000-000000000002',
      60
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_confirm_initial_password_attempt(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_record_initial_password_attempt_unknown(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
      'timeout'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_get_team_invitation_resumption_state(
      decode(repeat('aa', 32), 'hex'),
      '00000000-0000-4000-8000-000000000002'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  IF v_rej <> 4 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon nao teve as 4 RPCs bloqueadas por insufficient_privilege';
  END IF;

  RAISE NOTICE 'CHECK_1A_ANON_BLOQUEADO_OK';
END $$;
RESET ROLE;

-- 1B: authenticated bloqueado nas novas RPCs
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_rej integer := 0;
BEGIN
  BEGIN
    PERFORM public.platform_acquire_initial_password_attempt(
      '00000000-0000-4000-8000-000000000001',
      decode(repeat('aa', 32), 'hex'),
      '00000000-0000-4000-8000-000000000002',
      60
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_confirm_initial_password_attempt(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_record_initial_password_attempt_unknown(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
      'timeout'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_get_team_invitation_resumption_state(
      decode(repeat('aa', 32), 'hex'),
      '00000000-0000-4000-8000-000000000002'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  IF v_rej <> 4 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated nao teve as 4 RPCs bloqueadas por insufficient_privilege';
  END IF;

  RAISE NOTICE 'CHECK_1B_AUTHENTICATED_BLOQUEADO_OK';
END $$;
RESET ROLE;

-- 1C: service_role possui EXECUTE mas tabela eh estritamente encapsulada
DO $$
BEGIN
  IF NOT has_function_privilege('service_role', 'public.platform_acquire_initial_password_attempt(uuid, bytea, uuid, integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.platform_confirm_initial_password_attempt(uuid, uuid, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.platform_record_initial_password_attempt_unknown(uuid, uuid, uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.platform_get_team_invitation_resumption_state(bytea, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: service_role nao tem privilegio de EXECUTE nas novas RPCs';
  END IF;

  IF has_table_privilege('service_role', 'public.church_team_initial_password_intents', 'SELECT')
     OR has_table_privilege('service_role', 'public.church_team_initial_password_intents', 'INSERT')
     OR has_table_privilege('service_role', 'public.church_team_initial_password_intents', 'UPDATE')
     OR has_table_privilege('service_role', 'public.church_team_initial_password_intents', 'DELETE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: service_role possui acesso direto nao encapsulado a church_team_initial_password_intents';
  END IF;

  RAISE NOTICE 'CHECK_1C_SERVICE_ROLE_ENCAPSULAMENTO_OK';
END $$;

-- ============================================================================
-- 2. Fixture e Massa de Dados para Testes
-- ============================================================================
DO $$
DECLARE
  v_op_id uuid := '00000000-0000-4000-8000-000000000001';
  v_user_a uuid := '00000000-0000-4000-8000-000000000010';
  v_user_b uuid := '00000000-0000-4000-8000-000000000020';
  v_user_c uuid := '00000000-0000-4000-8000-000000000030';
  v_user_d uuid := '00000000-0000-4000-8000-000000000040';
  v_user_e uuid := '00000000-0000-4000-8000-000000000050';
  v_user_f uuid := '00000000-0000-4000-8000-000000000060';

  v_church_a uuid := '00000000-0000-4000-8000-000000000100';
  v_church_b uuid := '00000000-0000-4000-8000-000000000200';
  v_church_c uuid := '00000000-0000-4000-8000-000000000300';
  v_church_d uuid := '00000000-0000-4000-8000-000000000400';
  v_church_e uuid := '00000000-0000-4000-8000-000000000500';

  v_mem_a uuid := '00000000-0000-4000-8000-000000000110';
  v_mem_b uuid := '00000000-0000-4000-8000-000000000210';
  v_mem_c uuid := '00000000-0000-4000-8000-000000000310';
  v_mem_d uuid := '00000000-0000-4000-8000-000000000410';
  v_mem_e uuid := '00000000-0000-4000-8000-000000000510';

  v_inv_a uuid := '00000000-0000-4000-8000-000000000120';
  v_inv_b uuid := '00000000-0000-4000-8000-000000000220';
  v_inv_c uuid := '00000000-0000-4000-8000-000000000320';
  v_inv_d uuid := '00000000-0000-4000-8000-000000000420';
  v_inv_e uuid := '00000000-0000-4000-8000-000000000520';

  v_token_a bytea := decode(repeat('11', 32), 'hex');
  v_token_b bytea := decode(repeat('22', 32), 'hex');
  v_token_c bytea := decode(repeat('33', 32), 'hex');
  v_token_d bytea := decode(repeat('44', 32), 'hex');
  v_token_e bytea := decode(repeat('55', 32), 'hex');
BEGIN
  -- 1. Inserir usuarios de auth
  insert into auth.users (id, email) values
    (v_op_id, 'operador@plataforma.local'),
    (v_user_a, 'pastor.a@igreja.local'),
    (v_user_b, 'pastor.b@igreja.local'),
    (v_user_c, 'pastor.c@igreja.local'),
    (v_user_d, 'pastor.d@igreja.local'),
    (v_user_e, 'pastor.e@igreja.local'),
    (v_user_f, 'pastor.f@igreja.local')
  on conflict (id) do update set email = excluded.email;

  -- 2. Inserir operador
  insert into public.platform_operators (auth_user_id, status) values
    (v_op_id, 'active')
  on conflict (auth_user_id) do update set status = 'active';

  -- 3. Inserir igrejas
  insert into public.churches (id, name, status) values
    (v_church_a, 'Igreja Alpha', 'active'),
    (v_church_b, 'Igreja Beta', 'active'),
    (v_church_c, 'Igreja Gamma', 'active'),
    (v_church_d, 'Igreja Delta', 'active'),
    (v_church_e, 'Igreja Epsilon', 'active')
  on conflict (id) do update set status = 'active';

  -- 4. Inserir memberships
  insert into public.church_memberships (id, church_id, auth_user_id, role, status, is_primary) values
    (v_mem_a, v_church_a, v_user_a, 'owner', 'invited', true),
    (v_mem_b, v_church_b, v_user_b, 'owner', 'invited', true),
    (v_mem_c, v_church_c, v_user_c, 'owner', 'invited', true),
    (v_mem_d, v_church_d, v_user_d, 'owner', 'invited', true),
    (v_mem_e, v_church_e, v_user_e, 'owner', 'invited', true)
  on conflict (id) do nothing;

  -- 5. Inserir convites
  -- A: requires_password = true
  insert into public.church_team_invitations (
    id, church_id, membership_id, invited_email, invited_email_normalized,
    invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id,
    requires_password
  ) values (
    v_inv_a, v_church_a, v_mem_a, 'pastor.a@igreja.local', 'pastor.a@igreja.local',
    v_user_a, v_token_a, now() + interval '2 days', v_op_id, true
  );

  -- B: requires_password = false (conta preexistente)
  insert into public.church_team_invitations (
    id, church_id, membership_id, invited_email, invited_email_normalized,
    invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id,
    requires_password
  ) values (
    v_inv_b, v_church_b, v_mem_b, 'pastor.b@igreja.local', 'pastor.b@igreja.local',
    v_user_b, v_token_b, now() + interval '2 days', v_op_id, false
  );

  -- C: requires_password = true (teste de timeout/unknown_outcome)
  insert into public.church_team_invitations (
    id, church_id, membership_id, invited_email, invited_email_normalized,
    invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id,
    requires_password
  ) values (
    v_inv_c, v_church_c, v_mem_c, 'pastor.c@igreja.local', 'pastor.c@igreja.local',
    v_user_c, v_token_c, now() + interval '2 days', v_op_id, true
  );

  -- D: requires_password = true (teste de aceite e idempotencia)
  insert into public.church_team_invitations (
    id, church_id, membership_id, invited_email, invited_email_normalized,
    invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id,
    requires_password
  ) values (
    v_inv_d, v_church_d, v_mem_d, 'pastor.d@igreja.local', 'pastor.d@igreja.local',
    v_user_d, v_token_d, now() + interval '2 days', v_op_id, true
  );

  -- E: requires_password = true (teste de reenvio bloqueado durante in_progress)
  insert into public.church_team_invitations (
    id, church_id, membership_id, invited_email, invited_email_normalized,
    invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id,
    requires_password
  ) values (
    v_inv_e, v_church_e, v_mem_e, 'pastor.e@igreja.local', 'pastor.e@igreja.local',
    v_user_e, v_token_e, now() + interval '2 days', v_op_id, true
  );

  -- 6. Inserir onboardings
  insert into public.platform_church_onboardings (
    operator_auth_user_id, idempotency_key, church_name_normalized,
    invited_email_normalized, invited_auth_user_id, display_name_normalized,
    requires_password, church_id, membership_id, initial_invitation_id, initial_expires_at
  ) values
    (v_op_id, 'idemp-key-church-alpha-0001', 'igreja alpha', 'pastor.a@igreja.local', v_user_a, 'pastor a', true, v_church_a, v_mem_a, v_inv_a, now() + interval '2 days'),
    (v_op_id, 'idemp-key-church-beta-000002', 'igreja beta', 'pastor.b@igreja.local', v_user_b, 'pastor b', false, v_church_b, v_mem_b, v_inv_b, now() + interval '2 days'),
    (v_op_id, 'idemp-key-church-gamma-00003', 'igreja gamma', 'pastor.c@igreja.local', v_user_c, 'pastor c', true, v_church_c, v_mem_c, v_inv_c, now() + interval '2 days'),
    (v_op_id, 'idemp-key-church-delta-00004', 'igreja delta', 'pastor.d@igreja.local', v_user_d, 'pastor d', true, v_church_d, v_mem_d, v_inv_d, now() + interval '2 days'),
    (v_op_id, 'idemp-key-church-epsil-00005', 'igreja epsilon', 'pastor.e@igreja.local', v_user_e, 'pastor e', true, v_church_e, v_mem_e, v_inv_e, now() + interval '2 days')
  on conflict do nothing;

  RAISE NOTICE 'CHECK_2_FIXTURE_SETUP_OK';
END $$;

-- ============================================================================
-- 3. Teste: Aquisição Concorrente de Tentativa de Senha (Lease Ativo)
-- ============================================================================
DO $$
DECLARE
  v_mem_a uuid := '00000000-0000-4000-8000-000000000110';
  v_user_a uuid := '00000000-0000-4000-8000-000000000010';
  v_token_a bytea := decode(repeat('11', 32), 'hex');

  v_attempt_1 uuid;
  v_state_1 text;
  v_allowed_1 boolean;

  v_attempt_2 uuid;
  v_state_2 text;
  v_allowed_2 boolean;
  v_rej_2 text;
BEGIN
  -- 1ª aquisição: permitida
  select attempt_id, state, allowed
  into v_attempt_1, v_state_1, v_allowed_1
  from public.platform_acquire_initial_password_attempt(v_mem_a, v_token_a, v_user_a, 60);

  if not v_allowed_1 or v_attempt_1 is null or v_state_1 <> 'in_progress' then
    raise exception using errcode = 'P0099', message = 'Falha: 1a aquisicao deveria ser permitida com in_progress';
  end if;

  -- 2ª aquisição concorrente com lease ativo: BLOQUEADA
  select attempt_id, state, allowed, rejection_reason
  into v_attempt_2, v_state_2, v_allowed_2, v_rej_2
  from public.platform_acquire_initial_password_attempt(v_mem_a, v_token_a, v_user_a, 60);

  if v_allowed_2 or v_attempt_2 is not null or v_rej_2 <> 'attempt_in_progress' then
    raise exception using errcode = 'P0099', message = 'Falha: 2a aquisicao concorrente deveria ser bloqueada por attempt_in_progress';
  end if;

  RAISE NOTICE 'CHECK_3_AQUISICAO_CONCORRENTE_BLOQUEADA_OK';
END $$;

-- ============================================================================
-- 4. Teste: Confirmação da Tentativa Atual e Idempotência
-- ============================================================================
DO $$
DECLARE
  v_mem_a uuid := '00000000-0000-4000-8000-000000000110';
  v_user_a uuid := '00000000-0000-4000-8000-000000000010';
  v_token_a bytea := decode(repeat('11', 32), 'hex');

  v_current_attempt uuid;
  v_confirmed boolean;
  v_state text;

  v_allowed_after boolean;
  v_rej_after text;
BEGIN
  select current_attempt_id
  into v_current_attempt
  from public.church_team_initial_password_intents
  where membership_id = v_mem_a;

  -- Confirmar com attempt_id correto
  select confirmed, state
  into v_confirmed, v_state
  from public.platform_confirm_initial_password_attempt(v_mem_a, v_user_a, v_current_attempt);

  if not v_confirmed or v_state <> 'confirmed' then
    raise exception using errcode = 'P0099', message = 'Falha: confirmacao da tentativa atual falhou';
  end if;

  -- Confirmar novamente com mesmo attempt_id: idempotente
  select confirmed, state
  into v_confirmed, v_state
  from public.platform_confirm_initial_password_attempt(v_mem_a, v_user_a, v_current_attempt);

  if not v_confirmed or v_state <> 'confirmed' then
    raise exception using errcode = 'P0099', message = 'Falha: confirmacao repetida deveria ser idempotente';
  end if;

  -- Tentar adquirir nova tentativa apos confirmacao: rejeitado
  select allowed, rejection_reason
  into v_allowed_after, v_rej_after
  from public.platform_acquire_initial_password_attempt(v_mem_a, v_token_a, v_user_a, 60);

  if v_allowed_after or v_rej_after <> 'password_already_confirmed' then
    raise exception using errcode = 'P0099', message = 'Falha: aquisicao apos confirmacao deveria ser rejeitada por password_already_confirmed';
  end if;

  RAISE NOTICE 'CHECK_4_CONFIRMACAO_E_IDEMPOTENCIA_OK';
END $$;

-- ============================================================================
-- 5. Teste: Confirmação Antiga / Conflitante Rejeitada
-- ============================================================================
DO $$
DECLARE
  v_mem_c uuid := '00000000-0000-4000-8000-000000000310';
  v_user_c uuid := '00000000-0000-4000-8000-000000000030';
  v_token_c bytea := decode(repeat('33', 32), 'hex');

  v_attempt_c uuid;
  v_fake_attempt uuid := '00000000-0000-4000-8000-999999999999';
  v_confirmed boolean;
  v_rej text;
  v_state_check text;
BEGIN
  -- Adquirir tentativa legitima para Membro C
  select attempt_id
  into v_attempt_c
  from public.platform_acquire_initial_password_attempt(v_mem_c, v_token_c, v_user_c, 60);

  -- Tentar confirmar com attempt_id incorreto/antigo
  select confirmed, rejection_reason
  into v_confirmed, v_rej
  from public.platform_confirm_initial_password_attempt(v_mem_c, v_user_c, v_fake_attempt);

  if v_confirmed or v_rej <> 'attempt_mismatch' then
    raise exception using errcode = 'P0099', message = 'Falha: confirmacao conflitante deveria ser rejeitada por attempt_mismatch';
  end if;

  -- Verificar que o estado continua in_progress
  select state into v_state_check
  from public.church_team_initial_password_intents
  where membership_id = v_mem_c;

  if v_state_check <> 'in_progress' then
    raise exception using errcode = 'P0099', message = 'Falha: estado deveria permanecer in_progress apos tentativa de confirmacao invalida';
  end if;

  RAISE NOTICE 'CHECK_5_CONFIRMACAO_CONFLITANTE_REJEITADA_OK';
END $$;

-- ============================================================================
-- 6. Teste: Expiração Mantendo Resultado Desconhecido (Fail-Closed)
-- ============================================================================
DO $$
DECLARE
  v_mem_c uuid := '00000000-0000-4000-8000-000000000310';
  v_user_c uuid := '00000000-0000-4000-8000-000000000030';
  v_token_c bytea := decode(repeat('33', 32), 'hex');

  v_allowed boolean;
  v_state text;
  v_rej text;
BEGIN
  -- Forçar expiracao do lease no banco
  update public.church_team_initial_password_intents
  set lease_expires_at = pg_catalog.clock_timestamp() - interval '10 seconds'
  where membership_id = v_mem_c;

  -- Nova aquisicao detecta expiracao do lease -> transita para unknown_outcome e NAO autoriza
  select allowed, state, rejection_reason
  into v_allowed, v_state, v_rej
  from public.platform_acquire_initial_password_attempt(v_mem_c, v_token_c, v_user_c, 60);

  if v_allowed or v_state <> 'unknown_outcome' or v_rej <> 'lease_expired_uncertain' then
    raise exception using errcode = 'P0099', message = 'Falha: lease expirado deveria transitar para unknown_outcome e rejeitar com lease_expired_uncertain';
  end if;

  -- Nova tentativa subsequente em unknown_outcome permanece bloqueada
  select allowed, state, rejection_reason
  into v_allowed, v_state, v_rej
  from public.platform_acquire_initial_password_attempt(v_mem_c, v_token_c, v_user_c, 60);

  if v_allowed or v_rej <> 'password_state_uncertain' then
    raise exception using errcode = 'P0099', message = 'Falha: unknown_outcome deve bloquear novas tentativas por password_state_uncertain';
  end if;

  RAISE NOTICE 'CHECK_6_EXPIRACAO_FAIL_CLOSED_OK';
END $$;

-- ============================================================================
-- 7. Teste: Persistência do Estado de Senha no Reenvio e Bloqueio Durante in_progress
-- ============================================================================
DO $$
DECLARE
  v_op_id uuid := '00000000-0000-4000-8000-000000000001';
  v_church_a uuid := '00000000-0000-4000-8000-000000000100';
  v_mem_a uuid := '00000000-0000-4000-8000-000000000110';
  v_new_token_a bytea := decode(repeat('1a', 32), 'hex');

  v_church_c uuid := '00000000-0000-4000-8000-000000000300';
  v_mem_c uuid := '00000000-0000-4000-8000-000000000310';
  v_new_token_c bytea := decode(repeat('3c', 32), 'hex');

  v_church_e uuid := '00000000-0000-4000-8000-000000000500';
  v_mem_e uuid := '00000000-0000-4000-8000-000000000510';
  v_user_e uuid := '00000000-0000-4000-8000-000000000050';
  v_token_e bytea := decode(repeat('55', 32), 'hex');
  v_new_token_e bytea := decode(repeat('5e', 32), 'hex');

  v_req_pwd_a boolean;
  v_req_pwd_c boolean;
  v_state_a text;
  v_state_c text;
  v_caught boolean := false;
  v_inv_e_open boolean;
BEGIN
  -- CASO 7A: Membro A tinha senha confirmada. Reenviar convite:
  select requires_password
  into v_req_pwd_a
  from public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_id, v_church_a, v_mem_a, v_new_token_a, now() + interval '3 days', 30, 15
  );

  -- O novo convite DEVE ter requires_password = false
  if v_req_pwd_a is distinct from false then
    raise exception using errcode = 'P0099', message = 'Falha: convite reenviado para usuario com senha confirmada nao pode exigir senha';
  end if;

  select state into v_state_a
  from public.church_team_initial_password_intents
  where membership_id = v_mem_a;

  if v_state_a <> 'confirmed' then
    raise exception using errcode = 'P0099', message = 'Falha: estado em church_team_initial_password_intents deveria permanecer confirmed';
  end if;

  -- CASO 7B: Membro C tinha resultado desconhecido (unknown_outcome). Reenviar convite:
  select requires_password
  into v_req_pwd_c
  from public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_id, v_church_c, v_mem_c, v_new_token_c, now() + interval '3 days', 30, 15
  );

  -- O novo convite DEVE ter requires_password = false para impedir sobrescrita de senha incerta
  if v_req_pwd_c is distinct from false then
    raise exception using errcode = 'P0099', message = 'Falha: reenvio para unknown_outcome nao pode autorizar definicao de senha';
  end if;

  select state into v_state_c
  from public.church_team_initial_password_intents
  where membership_id = v_mem_c;

  if v_state_c <> 'unknown_outcome' then
    raise exception using errcode = 'P0099', message = 'Falha: estado em church_team_initial_password_intents deveria permanecer unknown_outcome';
  end if;

  -- CASO 7C: Membro E inicia tentativa (in_progress com lease ativo)
  PERFORM public.platform_acquire_initial_password_attempt(v_mem_e, v_token_e, v_user_e, 60);

  -- Reenvio DURANTE tentativa em andamento DEVE ser rejeitado e NÃO pode revogar o convite anterior!
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      v_op_id, v_church_e, v_mem_e, v_new_token_e, now() + interval '3 days', 30, 15
    );
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: reenvio durante tentativa em andamento deveria ser bloqueado com P0001';
  end if;

  -- Verificar que o convite original do Membro E permanece ABERTO (nao foi revogado)
  select (revoked_at is null and consumed_at is null)
  into v_inv_e_open
  from public.church_team_invitations
  where token_digest = v_token_e;

  if not v_inv_e_open then
    raise exception using errcode = 'P0099', message = 'Falha: convite anterior foi indevidamente revogado apos falha no reenvio';
  end if;

  RAISE NOTICE 'CHECK_7_PERSISTENCIA_NO_REENVIO_E_BLOQUEIO_IN_PROGRESS_OK';
END $$;

-- ============================================================================
-- 8. Teste: Bloqueio de Aceite para Estado de Senha Incerto e Aceite Legítimo
-- ============================================================================
DO $$
DECLARE
  v_church_c uuid := '00000000-0000-4000-8000-000000000300';
  v_mem_c uuid := '00000000-0000-4000-8000-000000000310';
  v_user_c uuid := '00000000-0000-4000-8000-000000000030';
  v_new_token_c bytea := decode(repeat('3c', 32), 'hex');

  v_church_b uuid := '00000000-0000-4000-8000-000000000200';
  v_mem_b uuid := '00000000-0000-4000-8000-000000000210';
  v_user_b uuid := '00000000-0000-4000-8000-000000000020';
  v_token_b bytea := decode(repeat('22', 32), 'hex');

  v_church_a uuid := '00000000-0000-4000-8000-000000000100';
  v_mem_a uuid := '00000000-0000-4000-8000-000000000110';
  v_user_a uuid := '00000000-0000-4000-8000-000000000010';
  v_new_token_a bytea := decode(repeat('1a', 32), 'hex');

  v_church_e uuid := '00000000-0000-4000-8000-000000000500';
  v_mem_e uuid := '00000000-0000-4000-8000-000000000510';
  v_user_e uuid := '00000000-0000-4000-8000-000000000050';
  v_token_e bytea := decode(repeat('55', 32), 'hex');

  v_caught boolean := false;
  v_res_church uuid;
  v_res_mem uuid;
BEGIN
  -- 8A: Membro C esta em unknown_outcome. O novo convite v_new_token_c tem requires_password=false.
  -- O aceite DEVE SER BLOQUEADO porque o estado de senha esta incerto!
  BEGIN
    PERFORM public.accept_team_invitation(v_new_token_c, v_user_c, 'Pastor C');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: accept_team_invitation deveria bloquear unknown_outcome mesmo com requires_password=false';
  end if;

  -- 8B: Membro E esta em in_progress. O aceite DEVE SER BLOQUEADO!
  v_caught := false;
  BEGIN
    PERFORM public.accept_team_invitation(v_token_e, v_user_e, 'Pastor E');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: accept_team_invitation deveria bloquear in_progress';
  end if;

  -- 8C: Membro B eh conta preexistente (requires_password=false de origem, sem intent).
  -- O aceite DEVE TER SUCESSO normal!
  select accepted_church_id, accepted_membership_id
  into v_res_church, v_res_mem
  from public.accept_team_invitation(v_token_b, v_user_b, 'Pastor Bernardo');

  if v_res_church <> v_church_b or v_res_mem <> v_mem_b then
    raise exception using errcode = 'P0099', message = 'Falha: aceite de conta preexistente falhou';
  end if;

  -- 8D: Membro A tinha senha confirmada (confirmed) e recebeu v_new_token_a.
  -- O aceite DEVE TER SUCESSO!
  select accepted_church_id, accepted_membership_id
  into v_res_church, v_res_mem
  from public.accept_team_invitation(v_new_token_a, v_user_a, 'Pastor Alexandre');

  if v_res_church <> v_church_a or v_res_mem <> v_mem_a then
    raise exception using errcode = 'P0099', message = 'Falha: aceite apos confirmacao de senha falhou';
  end if;

  RAISE NOTICE 'CHECK_8_BLOQUEIO_E_ACEITE_LEGITIMO_OK';
END $$;

-- ============================================================================
-- 9. Teste: Aceite Repetido do Mesmo Convite e Destinatário (Idempotência Estrita)
-- ============================================================================
DO $$
DECLARE
  v_church_d uuid := '00000000-0000-4000-8000-000000000400';
  v_mem_d uuid := '00000000-0000-4000-8000-000000000410';
  v_user_d uuid := '00000000-0000-4000-8000-000000000040';
  v_token_d bytea := decode(repeat('44', 32), 'hex');

  v_res_church_1 uuid;
  v_res_mem_1 uuid;

  v_res_church_2 uuid;
  v_res_mem_2 uuid;

  v_log_count integer;
BEGIN
  -- 1º aceite: sucesso normal
  select accepted_church_id, accepted_membership_id
  into v_res_church_1, v_res_mem_1
  from public.accept_team_invitation(v_token_d, v_user_d, 'Pastor David');

  if v_res_church_1 <> v_church_d or v_res_mem_1 <> v_mem_d then
    raise exception using errcode = 'P0099', message = 'Falha: 1o aceite retornou dados inesperados';
  end if;

  select count(*) into v_log_count
  from public.church_team_audit_logs
  where target_membership_id = v_mem_d and action = 'team_invitation_accepted';

  if v_log_count <> 1 then
    raise exception using errcode = 'P0099', message = 'Falha: esperado exatamente 1 log de auditoria apos 1o aceite';
  end if;

  -- 2º aceite repetido pelo mesmo usuario e token: IDEMPOTENTE
  select accepted_church_id, accepted_membership_id
  into v_res_church_2, v_res_mem_2
  from public.accept_team_invitation(v_token_d, v_user_d, 'Pastor David');

  if v_res_church_2 <> v_church_d or v_res_mem_2 <> v_mem_d then
    raise exception using errcode = 'P0099', message = 'Falha: 2o aceite (repetido) retornou dados divergentes';
  end if;

  -- Nao pode duplicar log de auditoria
  select count(*) into v_log_count
  from public.church_team_audit_logs
  where target_membership_id = v_mem_d and action = 'team_invitation_accepted';

  if v_log_count <> 1 then
    raise exception using errcode = 'P0099', message = 'Falha: aceite repetido duplicou log de auditoria';
  end if;

  RAISE NOTICE 'CHECK_9_ACEITE_REPETIDO_IDEMPOTENTE_OK';
END $$;

-- ============================================================================
-- 10. Teste: Resposta Perdida e Consulta Histórica (Resumption State RPC)
-- ============================================================================
DO $$
DECLARE
  v_user_d uuid := '00000000-0000-4000-8000-000000000040';
  v_token_d bytea := decode(repeat('44', 32), 'hex');

  v_user_b uuid := '00000000-0000-4000-8000-000000000020';
  v_token_b bytea := decode(repeat('22', 32), 'hex');

  v_user_c uuid := '00000000-0000-4000-8000-000000000030';
  v_new_token_c bytea := decode(repeat('3c', 32), 'hex');

  v_can_resume boolean;
  v_is_already_accepted boolean;
  v_requires_pwd boolean;
  v_pwd_state text;
  v_church_id uuid;
  v_membership_id uuid;
  v_rej text;
BEGIN
  -- 10A: Convite de Membro B (conta preexistente) ja consumido
  -- password_state DEVE ser 'not_required' (NUNCA 'confirmed' falso!)
  select can_resume, is_already_accepted, requires_password, password_state
  into v_can_resume, v_is_already_accepted, v_requires_pwd, v_pwd_state
  from public.platform_get_team_invitation_resumption_state(v_token_b, v_user_b);

  if not v_can_resume or not v_is_already_accepted or v_requires_pwd or v_pwd_state <> 'not_required' then
    raise exception using errcode = 'P0099', message = 'Falha: resumption para conta preexistente deve retornar password_state = not_required';
  end if;

  -- 10B: Convite de Membro D ja consumido: forçar expires_at no passado
  update public.church_team_invitations
  set expires_at = pg_catalog.clock_timestamp() - interval '1 hour'
  where token_digest = v_token_d;

  -- Consulta historica do token consumido DEVE continuar retornando aceite concluido com sucesso!
  select can_resume, is_already_accepted, requires_password
  into v_can_resume, v_is_already_accepted, v_requires_pwd
  from public.platform_get_team_invitation_resumption_state(v_token_d, v_user_d);

  if not v_can_resume or not v_is_already_accepted or v_requires_pwd then
    raise exception using errcode = 'P0099', message = 'Falha: token consumido no passado deve continuar comprovando aceite mesmo apos expires_at';
  end if;

  -- 10C: Convite com unknown_outcome (Membro C)
  select can_resume, is_already_accepted, password_state, rejection_reason
  into v_can_resume, v_is_already_accepted, v_pwd_state, v_rej
  from public.platform_get_team_invitation_resumption_state(v_new_token_c, v_user_c);

  if v_can_resume or v_is_already_accepted or v_pwd_state <> 'unknown_outcome' or v_rej <> 'password_state_uncertain' then
    raise exception using errcode = 'P0099', message = 'Falha: resumption RPC nao bloqueou unknown_outcome';
  end if;

  RAISE NOTICE 'CHECK_10_RESUMPTION_HISTORICO_E_BLOQUEIOS_OK';
END $$;

-- ============================================================================
-- 11. Teste Explícito de Falha Intermediária com Reversão de Efeitos Parciais
-- ============================================================================
DO $$
DECLARE
  v_count_before integer;
  v_count_after integer;
  v_user_f uuid := '00000000-0000-4000-8000-000000000060';
  v_church_a uuid := '00000000-0000-4000-8000-000000000100';
  v_mem_dummy uuid := '00000000-0000-4000-8000-000000000999';
  v_caught boolean := false;
BEGIN
  -- Salvar contagem antes
  select count(*) into v_count_before from public.church_team_initial_password_intents;

  -- Criar membership dummy temporaria para teste de subtransacao
  insert into public.church_memberships (id, church_id, auth_user_id, role, status)
  values (v_mem_dummy, v_church_a, v_user_f, 'owner', 'invited');

  BEGIN
    -- 1. Primeira operacao da subtransacao (valida)
    insert into public.church_team_initial_password_intents (
      church_id,
      membership_id,
      auth_user_id,
      state
    ) values (
      v_church_a,
      v_mem_dummy,
      v_user_f,
      'not_started'
    );

    -- 2. Segunda operacao forçando falha com violacao de check constraint
    insert into public.church_team_initial_password_intents (
      church_id,
      membership_id,
      auth_user_id,
      state
    ) values (
      v_church_a,
      v_mem_dummy,
      v_user_f,
      'estado_invalido_que_causa_erro'
    );
  EXCEPTION WHEN check_violation THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: check_violation esperada nao foi disparada';
  end if;

  -- Limpar membership dummy
  delete from public.church_memberships where id = v_mem_dummy;

  -- Verificar contagem apos o erro capturado: a subtransacao reverteu completamente a 1ª insercao!
  select count(*) into v_count_after from public.church_team_initial_password_intents;

  if v_count_before <> v_count_after then
    raise exception using errcode = 'P0099', message = 'Falha: falha intermediaria deixou efeitos parciais na tabela church_team_initial_password_intents';
  end if;

  RAISE NOTICE 'CHECK_11_FALHA_INTERMEDIARIA_ROLLBACK_COMPROVADO_OK';
END $$;

-- ============================================================================
-- 12. Teste: Token Revogado ou Substituído Rejeitado
-- ============================================================================
DO $$
DECLARE
  v_user_a uuid := '00000000-0000-4000-8000-000000000010';
  v_old_token_a bytea := decode(repeat('11', 32), 'hex');
  v_caught boolean := false;
BEGIN
  -- v_old_token_a foi revogado pelo reenvio no Check 7
  BEGIN
    PERFORM public.accept_team_invitation(v_old_token_a, v_user_a, 'Pastor A');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: token revogado deveria ser rejeitado com P0001';
  end if;

  RAISE NOTICE 'CHECK_12_TOKEN_REVOGADO_REJEITADO_OK';
END $$;

-- ============================================================================
-- 13. Teste: Usuário Divergente Rejeitado
-- ============================================================================
DO $$
DECLARE
  v_user_f uuid := '00000000-0000-4000-8000-000000000060';
  v_token_d bytea := decode(repeat('44', 32), 'hex');
  v_caught boolean := false;
BEGIN
  -- Tentar aceitar convite do Membro D usando a sessao de Membro F
  BEGIN
    PERFORM public.accept_team_invitation(v_token_d, v_user_f, 'Pastor F Invasor');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: usuario divergente no aceite deveria ser rejeitado com P0001';
  end if;

  RAISE NOTICE 'CHECK_13_USUARIO_DIVERGENTE_REJEITADO_OK';
END $$;

-- ============================================================================
-- 14. Teste: Vínculo Suspenso ou Revogado Não Reativa
-- ============================================================================
DO $$
DECLARE
  v_mem_d uuid := '00000000-0000-4000-8000-000000000410';
  v_user_d uuid := '00000000-0000-4000-8000-000000000040';
  v_token_d bytea := decode(repeat('44', 32), 'hex');
  v_caught boolean := false;
  v_status_check text;
BEGIN
  -- Suspender membership do Membro D
  update public.church_memberships
  set status = 'suspended', suspended_at = now()
  where id = v_mem_d;

  -- Tentativa de aceite repetido em vinculo suspenso DEVE falhar
  BEGIN
    PERFORM public.accept_team_invitation(v_token_d, v_user_d, 'Pastor David');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: aceite repetido em membership suspensa deveria ser rejeitado com P0001';
  end if;

  -- Garantir que a membership continua suspensa
  select status into v_status_check
  from public.church_memberships
  where id = v_mem_d;

  if v_status_check <> 'suspended' then
    raise exception using errcode = 'P0099', message = 'Falha: membership suspensa foi indevidamente reativada';
  end if;

  RAISE NOTICE 'CHECK_14_VINCULO_SUSPENSO_NAO_REATIVA_OK';
END $$;

-- ============================================================================
-- 15. Teste: Tentativa de Senha em Andamento Bloqueia Reenvio (Preservação Total)
-- ============================================================================
DO $$
DECLARE
  v_op_id uuid := '00000000-0000-4000-8000-000000000001';
  v_church_e uuid := '00000000-0000-4000-8000-000000000500';
  v_mem_e uuid := '00000000-0000-4000-8000-000000000510';
  v_token_e bytea := decode(repeat('55', 32), 'hex');
  v_new_token_e2 bytea := decode(repeat('5f', 32), 'hex');
  v_caught boolean := false;
  v_open_count integer;
  v_new_inv_count integer;
BEGIN
  -- Garantir que Membro E possui tentativa in_progress ativa (adquirida no CHECK 7C com lease valido)
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      v_op_id, v_church_e, v_mem_e, v_new_token_e2, now() + interval '3 days', 30, 15
    );
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: reenvio durante in_progress ativo deveria ser rejeitado com P0001';
  end if;

  -- Comprovar que o convite original permanece ABERTO e nao consumido/revogado
  select count(*) into v_open_count
  from public.church_team_invitations
  where token_digest = v_token_e and revoked_at is null and consumed_at is null;

  if v_open_count <> 1 then
    raise exception using errcode = 'P0099', message = 'Falha: convite anterior foi alterado ou revogado durante tentativa bloqueada';
  end if;

  -- Comprovar que nenhum novo convite foi inserido com o novo token
  select count(*) into v_new_inv_count
  from public.church_team_invitations
  where token_digest = v_new_token_e2;

  if v_new_inv_count <> 0 then
    raise exception using errcode = 'P0099', message = 'Falha: novo convite foi inserido apos bloqueio de reenvio';
  end if;

  RAISE NOTICE 'CHECK_15_TENTATIVA_SENHA_BLOQUEIA_REENVIO_COM_PRESERVACAO_TOTAL_OK';
END $$;

-- ============================================================================
-- 16. Teste: Vínculo Já Aceito Bloqueia Reenvio Definitivamente
-- ============================================================================
DO $$
DECLARE
  v_op_id uuid := '00000000-0000-4000-8000-000000000001';
  v_church_b uuid := '00000000-0000-4000-8000-000000000200';
  v_mem_b uuid := '00000000-0000-4000-8000-000000000210';
  v_new_token_b2 bytea := decode(repeat('2f', 32), 'hex');
  v_caught boolean := false;
  v_mem_status text;
  v_new_inv_count integer;
BEGIN
  -- Membro B teve seu aceite legitimamente concluído no CHECK 8C (status='active', accepted_at is not null)
  -- Tentativa de reenvio DEVE ser rejeitada com P0001
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      v_op_id, v_church_b, v_mem_b, v_new_token_b2, now() + interval '3 days', 30, 15
    );
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_caught := true;
  END;

  if not v_caught then
    raise exception using errcode = 'P0099', message = 'Falha: reenvio para vinculo ja aceito deveria ser rejeitado com P0001';
  end if;

  -- Comprovar que o vinculo permanece aceito e ativo
  select status into v_mem_status
  from public.church_memberships
  where id = v_mem_b and accepted_at is not null;

  if v_mem_status <> 'active' then
    raise exception using errcode = 'P0099', message = 'Falha: status do vinculo aceito foi corrompido';
  end if;

  -- Comprovar que nenhum convite novo foi criado
  select count(*) into v_new_inv_count
  from public.church_team_invitations
  where token_digest = v_new_token_b2;

  if v_new_inv_count <> 0 then
    raise exception using errcode = 'P0099', message = 'Falha: convite foi criado para vinculo ja aceito';
  end if;

  RAISE NOTICE 'CHECK_16_ACEITE_CONCLUIDO_BLOQUEIA_REENVIO_DEFINITIVAMENTE_OK';
END $$;

-- ============================================================================
-- 17. Limpeza Transacional (Rollback 100% limpo)
-- ============================================================================
ROLLBACK;
