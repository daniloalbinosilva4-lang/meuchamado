-- ============================================================================
-- TESTE SQL LOCAL: Onboarding de Igreja com Convite do Primeiro Owner (Contrato Revisado)
-- Alvo: supabase/migrations/20261012193000_platform_create_church_with_owner_invitation.sql
-- Execucao 100% transacional (BEGIN ... ROLLBACK) com ON_ERROR_STOP=1
-- Nota: Nenhum teste negativo captura a propria excecao de falha; todas as
--       assercoes de rejeicao ocorrem fora do bloco EXCEPTION com ERRCODE 'P0099'.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Teste de ACL e Autorizacao (anon, authenticated, service_role e operadores)
-- ============================================================================
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_rejected boolean;
BEGIN
  v_rejected := false;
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
      true
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon executou platform_create_church_with_owner_invitation';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000100',
      '00000000-0000-4000-8000-000000000201',
      decode(repeat('ab', 32), 'hex'),
      now() + interval '2 days'
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon executou platform_replace_church_owner_invitation';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM count(*) FROM public.platform_church_onboardings;
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon leu platform_church_onboardings';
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
    PERFORM public.platform_create_church_with_owner_invitation(
      '00000000-0000-4000-8000-000000000001',
      'idem-auth-blocked-0001',
      'Igreja Bloqueada Authenticated',
      'owner@exemplo.com',
      '00000000-0000-4000-8000-000000000010',
      'Owner Teste',
      decode(repeat('aa', 32), 'hex'),
      now() + interval '2 days',
      true
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated executou platform_create_church_with_owner_invitation';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000100',
      '00000000-0000-4000-8000-000000000201',
      decode(repeat('ab', 32), 'hex'),
      now() + interval '2 days'
    );
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated executou platform_replace_church_owner_invitation';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM count(*) FROM public.platform_church_onboardings;
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated leu platform_church_onboardings';
  END IF;

  RAISE NOTICE 'CHECK_1B_AUTHENTICATED_BLOQUEADO_OK';
END $$;
RESET ROLE;

-- ============================================================================
-- 2. Preparacao de Fixtures Ficticias (como postgres)
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_op_active_2 uuid := '00000000-0000-4000-8000-000000000004';
  v_op_suspended uuid := '00000000-0000-4000-8000-000000000002';
  v_local_owner uuid := '00000000-0000-4000-8000-000000000003';
  v_owner_1 uuid := '00000000-0000-4000-8000-000000000010';
  v_owner_2 uuid := '00000000-0000-4000-8000-000000000011';
  v_existing_owner uuid := '00000000-0000-4000-8000-000000000012';
  v_blocked_profile_user uuid := '00000000-0000-4000-8000-000000000013';
  v_valid_pending_user uuid := '00000000-0000-4000-8000-000000000014';
  v_expired_pending_user uuid := '00000000-0000-4000-8000-000000000015';
  v_revoked_pending_user uuid := '00000000-0000-4000-8000-000000000016';
  v_legacy_church uuid := '00000000-0000-4000-8000-000000000100';
BEGIN
  INSERT INTO auth.users (id, email, encrypted_password)
  VALUES
    (v_op_active, 'op.ativo1@plataforma.org', '$2a$10$op_active_1'),
    (v_op_active_2, 'op.ativo2@plataforma.org', '$2a$10$op_active_2'),
    (v_op_suspended, 'op.suspenso@plataforma.org', '$2a$10$op_susp'),
    (v_local_owner, 'owner.local@igreja1.org', '$2a$10$local_owner'),
    (v_owner_1, 'owner1@homonima.org', ''),
    (v_owner_2, 'owner2@homonima.org', ''),
    (v_existing_owner, 'conta.existente@igreja4.org', '$2a$10$existing_password_hash_preserved'),
    (v_blocked_profile_user, 'bloqueado@igreja5.org', '$2a$10$blocked_hash'),
    (v_valid_pending_user, 'convite.valido@igreja1.org', ''),
    (v_expired_pending_user, 'convite.expirado@igreja1.org', ''),
    (v_revoked_pending_user, 'convite.revogado@igreja1.org', '');

  INSERT INTO public.platform_operators (auth_user_id, status)
  VALUES
    (v_op_active, 'active'),
    (v_op_active_2, 'active'),
    (v_op_suspended, 'suspended');

  INSERT INTO public.churches (id, name, status)
  VALUES (v_legacy_church, 'Igreja Existente Base', 'active');

  INSERT INTO public.user_profiles (auth_user_id, display_name, status)
  VALUES
    (v_local_owner, 'Owner Local Ativo', 'active'),
    (v_existing_owner, 'Gestor Conta Existente', 'active'),
    (v_blocked_profile_user, 'Usuario Bloqueado', 'blocked');

  INSERT INTO public.church_memberships (
    id, church_id, auth_user_id, role, status, is_primary, invited_at, accepted_at
  ) VALUES
    -- Owner local ativo e aceito
    (
      '00000000-0000-4000-8000-000000000201',
      v_legacy_church,
      v_local_owner,
      'owner',
      'active',
      true,
      now() - interval '10 days',
      now() - interval '9 days'
    ),
    -- Membro pendente com convite ABERTO e VALIDO
    (
      '00000000-0000-4000-8000-000000000202',
      v_legacy_church,
      v_valid_pending_user,
      'leader',
      'active',
      false,
      now() - interval '1 day',
      null
    ),
    -- Vinculo historico suspenso
    (
      '00000000-0000-4000-8000-000000000203',
      v_legacy_church,
      v_existing_owner,
      'administrator',
      'suspended',
      false,
      now() - interval '30 days',
      now() - interval '29 days'
    ),
    -- Membro pendente cujo convite EXPIROU
    (
      '00000000-0000-4000-8000-000000000204',
      v_legacy_church,
      v_expired_pending_user,
      'leader',
      'active',
      false,
      now() - interval '5 days',
      null
    ),
    -- Membro pendente cujo convite foi REVOGADO
    (
      '00000000-0000-4000-8000-000000000205',
      v_legacy_church,
      v_revoked_pending_user,
      'leader',
      'active',
      false,
      now() - interval '2 days',
      null
    );

  INSERT INTO public.church_team_invitations (
    id, church_id, membership_id, invited_email, invited_email_normalized,
    invited_auth_user_id, token_digest, expires_at, revoked_at,
    invited_by_auth_user_id, requires_password
  ) VALUES
    -- Convite aberto e valido (expires_at no futuro)
    (
      '00000000-0000-4000-8000-000000000302',
      v_legacy_church,
      '00000000-0000-4000-8000-000000000202',
      'convite.valido@igreja1.org',
      'convite.valido@igreja1.org',
      v_valid_pending_user,
      decode(repeat('02', 32), 'hex'),
      now() + interval '2 days',
      null,
      v_local_owner,
      true
    ),
    -- Convite expirado (expires_at no passado, revoked_at null, consumed_at null)
    (
      '00000000-0000-4000-8000-000000000304',
      v_legacy_church,
      '00000000-0000-4000-8000-000000000204',
      'convite.expirado@igreja1.org',
      'convite.expirado@igreja1.org',
      v_expired_pending_user,
      decode(repeat('04', 32), 'hex'),
      now() - interval '1 hour',
      null,
      v_local_owner,
      true
    ),
    -- Convite revogado (revoked_at preenchido)
    (
      '00000000-0000-4000-8000-000000000305',
      v_legacy_church,
      '00000000-0000-4000-8000-000000000205',
      'convite.revogado@igreja1.org',
      'convite.revogado@igreja1.org',
      v_revoked_pending_user,
      decode(repeat('05', 32), 'hex'),
      now() + interval '2 days',
      now() - interval '1 hour',
      v_local_owner,
      true
    );

  RAISE NOTICE 'SETUP_FIXTURES_OK';
END $$;

-- ============================================================================
-- 3. Bateria Funcional sob service_role
-- ============================================================================
SET LOCAL ROLE service_role;

DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_op_suspended uuid := '00000000-0000-4000-8000-000000000002';
  v_local_owner uuid := '00000000-0000-4000-8000-000000000003';
  v_owner_1 uuid := '00000000-0000-4000-8000-000000000010';
  v_blocked_profile_user uuid := '00000000-0000-4000-8000-000000000013';
  v_digest_1 bytea := decode(repeat('11', 32), 'hex');
  v_rejected boolean;
  v_church_count integer;
  v_membership_count integer;
  v_onboarding_count integer;
BEGIN
  -- 3.1 service_role nao possui SELECT direto em platform_church_onboardings
  v_rejected := false;
  BEGIN
    PERFORM count(*) FROM public.platform_church_onboardings;
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: service_role leu diretamente platform_church_onboardings';
  END IF;

  -- 3.2 Owner local nao tem autoridade global
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_local_owner,
      'idem-local-owner-0001',
      'Igreja Sem Permissao Global',
      'owner1@homonima.org',
      v_owner_1,
      'Novo Owner',
      v_digest_1,
      now() + interval '2 days',
      true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: owner local conseguiu criar igreja como operador';
  END IF;

  -- 3.3 Operador suspenso nao pode criar igreja
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_suspended,
      'idem-op-suspended-0001',
      'Igreja Operador Suspenso',
      'owner1@homonima.org',
      v_owner_1,
      'Novo Owner',
      v_digest_1,
      now() + interval '2 days',
      true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN
      v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: operador suspenso conseguiu criar igreja';
  END IF;

  RAISE NOTICE 'CHECK_1C_OPERADOR_ATIVO_OBRIGATORIO_OK';

  -- 3.4 Entradas invalidas (chave curta, nome curto, email divergente, digest invalido, expiracao invalida, perfil bloqueado)
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'curta', 'Igreja Valida', 'owner1@homonima.org', v_owner_1, 'Novo Owner', v_digest_1, now() + interval '2 days', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: idempotency_key curta aceita';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-invalid-input-0001', 'Ig', 'owner1@homonima.org', v_owner_1, 'Novo Owner', v_digest_1, now() + interval '2 days', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: nome de igreja curto aceito';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-invalid-input-0002', 'Igreja Valida', 'owner1@homonima.org', v_owner_1, 'Ab', v_digest_1, now() + interval '2 days', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: nome de owner curto aceito';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-invalid-input-0003', 'Igreja Valida', 'outro@homonima.org', v_owner_1, 'Novo Owner', v_digest_1, now() + interval '2 days', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: email divergente do Auth aceito';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-invalid-input-0004', 'Igreja Valida', 'owner1@homonima.org', v_owner_1, 'Novo Owner', decode('deadbeef', 'hex'), now() + interval '2 days', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: digest invalido aceito';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-invalid-input-0005', 'Igreja Valida', 'owner1@homonima.org', v_owner_1, 'Novo Owner', v_digest_1, now() - interval '1 minute', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: expiracao passada aceita';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-invalid-input-0006', 'Igreja Valida', 'owner1@homonima.org', v_owner_1, 'Novo Owner', v_digest_1, now() + interval '8 days', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: expiracao > 7 dias aceita';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-invalid-input-0007', 'Igreja Valida', 'bloqueado@igreja5.org', v_blocked_profile_user, 'Usuario Bloqueado', v_digest_1, now() + interval '2 days', false
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: perfil bloqueado aceito';
  END IF;

  SELECT count(*) INTO v_church_count FROM public.churches WHERE name <> 'Igreja Existente Base';
  SELECT count(*) INTO v_membership_count FROM public.church_memberships WHERE auth_user_id = v_owner_1;

  ASSERT v_church_count = 0, 'Atomicidade violada: igreja criada em chamada rejeitada';
  ASSERT v_membership_count = 0, 'Atomicidade violada: membership criada em chamada rejeitada';

  RAISE NOTICE 'CHECK_2_ENTRADAS_INVALIDAS_E_ATOMICIDADE_OK';
END $$;

-- ============================================================================
-- 4. Igrejas Homonimas, Idempotencia (Replay vs Conflito), Reenvio Explicito,
--    Convites Expirados/Revogados e Aceite do Owner
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_op_suspended uuid := '00000000-0000-4000-8000-000000000002';
  v_local_owner uuid := '00000000-0000-4000-8000-000000000003';
  v_owner_1 uuid := '00000000-0000-4000-8000-000000000010';
  v_owner_2 uuid := '00000000-0000-4000-8000-000000000011';
  v_existing_owner uuid := '00000000-0000-4000-8000-000000000012';
  v_valid_pending_user uuid := '00000000-0000-4000-8000-000000000014';
  v_expired_pending_user uuid := '00000000-0000-4000-8000-000000000015';
  v_revoked_pending_user uuid := '00000000-0000-4000-8000-000000000016';
  v_digest_1 bytea := decode(repeat('11', 32), 'hex');
  v_digest_2 bytea := decode(repeat('22', 32), 'hex');
  v_digest_3 bytea := decode(repeat('33', 32), 'hex');
  v_digest_4 bytea := decode(repeat('44', 32), 'hex');
  v_digest_5 bytea := decode(repeat('55', 32), 'hex');
  v_digest_6 bytea := decode(repeat('66', 32), 'hex');
  v_digest_replay_ignored bytea := decode(repeat('99', 32), 'hex');
  v_create_1 record;
  v_create_2 record;
  v_replay_1 record;
  v_replaced_1 record;
  v_expired_new record;
  v_revoked_new record;
  v_existing_acc record;
  v_state record;
  v_accepted record;
  v_inv_row public.church_team_invitations%rowtype;
  v_membership public.church_memberships%rowtype;
  v_profile public.user_profiles%rowtype;
  v_person public.people%rowtype;
  v_rejected boolean;
  v_homonima_count integer;
  v_legacy_role text;
  v_legacy_status text;
  v_legacy_primary boolean;
  v_old_expired_status text;
  v_old_revoked_status text;
BEGIN
  -- 4.1 Duas igrejas homonimas com gestores diferentes sao permitidas
  SELECT * INTO v_create_1
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-homonima-gestor-1',
    '  Igreja Batista Esperança  ',
    '  OWNER1@HOMONIMA.ORG ',
    v_owner_1,
    '  Pastor João Silva  ',
    v_digest_1,
    now() + interval '2 days',
    true
  );

  SELECT * INTO v_create_2
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-homonima-gestor-2',
    'Igreja Batista Esperança',
    'owner2@homonima.org',
    v_owner_2,
    'Pastora Maria Souza',
    v_digest_2,
    now() + interval '2 days',
    true
  );

  ASSERT v_create_1.idempotent_replay IS FALSE, 'Primeira criacao nao deve ser replay';
  ASSERT v_create_2.idempotent_replay IS FALSE, 'Segunda criacao homonima nao deve ser replay';
  ASSERT v_create_1.church_id <> v_create_2.church_id, 'Igrejas homonimas devem ter church_id distintos';
  ASSERT v_create_1.membership_id <> v_create_2.membership_id, 'Igrejas homonimas devem ter membership_id distintos';
  ASSERT v_create_1.invitation_id <> v_create_2.invitation_id, 'Igrejas homonimas devem ter invitation_id distintos';

  SELECT count(*) INTO v_homonima_count
  FROM public.churches
  WHERE name = 'Igreja Batista Esperança';
  ASSERT v_homonima_count = 2, 'Deveriam existir 2 igrejas homonimas criadas';

  RAISE NOTICE 'CHECK_3_IGREJAS_HOMONIMAS_PERMITIDAS_OK';

  -- 4.2 Replay com mesma chave e mesmos dados:
  --     Retorna os mesmos IDs e expiracao original, sem substituir digest/expiracao e sem revogar convite.
  SELECT * INTO v_replay_1
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-homonima-gestor-1',
    'Igreja Batista Esperança',
    'owner1@homonima.org',
    v_owner_1,
    'Pastor João Silva',
    v_digest_replay_ignored,
    now() + interval '6 days',
    true
  );

  ASSERT v_replay_1.idempotent_replay IS TRUE, 'Replay deveria retornar idempotent_replay = true';
  ASSERT v_replay_1.invitation_id = v_create_1.invitation_id, 'Replay alterou invitation_id';
  ASSERT v_replay_1.church_id = v_create_1.church_id, 'Replay alterou church_id';
  ASSERT v_replay_1.membership_id = v_create_1.membership_id, 'Replay alterou membership_id';
  ASSERT v_replay_1.expires_at = v_create_1.expires_at, 'Replay alterou expires_at original';
  ASSERT v_replay_1.requires_password IS TRUE, 'Replay alterou requires_password original';

  SELECT * INTO v_inv_row
  FROM public.church_team_invitations
  WHERE id = v_create_1.invitation_id;
  ASSERT v_inv_row.token_digest = v_digest_1, 'Replay substituiu o token_digest original no banco';
  ASSERT v_inv_row.revoked_at IS NULL, 'Replay revogou indevidamente o convite original';
  ASSERT v_inv_row.expires_at = v_create_1.expires_at, 'Replay substituiu expires_at no banco';

  -- 4.3 Conflitos de payload com a mesma idempotency_key:
  -- a) Nome da igreja diferente
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-homonima-gestor-1', 'Outro Nome de Igreja', 'owner1@homonima.org', v_owner_1, 'Pastor João Silva', v_digest_replay_ignored, now() + interval '2 days', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay com church_name divergente nao gerou conflito';
  END IF;

  -- b) Display name diferente
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-homonima-gestor-1', 'Igreja Batista Esperança', 'owner1@homonima.org', v_owner_1, 'Outro Nome Gestor', v_digest_replay_ignored, now() + interval '2 days', true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay com display_name divergente nao gerou conflito';
  END IF;

  -- c) requires_password diferente (recalculado indevidamente)
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active, 'idem-homonima-gestor-1', 'Igreja Batista Esperança', 'owner1@homonima.org', v_owner_1, 'Pastor João Silva', v_digest_replay_ignored, now() + interval '2 days', false
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: replay com requires_password divergente nao gerou conflito';
  END IF;

  RAISE NOTICE 'CHECK_4_REPLAY_SEM_MUTACAO_E_CONFLITO_PAYLOAD_OK';

  -- 4.4 Reenvio explicito (platform_replace_church_owner_invitation):
  --     Autorizacao obrigatoria, revoga link anterior, emite novo digest e preserva requires_password original.
  v_rejected := false;
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation(
      v_op_suspended,
      v_create_1.church_id,
      v_create_1.membership_id,
      v_digest_3,
      now() + interval '3 days'
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: operador suspenso executou reenvio explicito';
  END IF;

  SELECT * INTO v_replaced_1
  FROM public.platform_replace_church_owner_invitation(
    v_op_active,
    v_create_1.church_id,
    v_create_1.membership_id,
    v_digest_3,
    now() + interval '3 days'
  );

  ASSERT v_replaced_1.church_id = v_create_1.church_id, 'Reenvio alterou church_id';
  ASSERT v_replaced_1.membership_id = v_create_1.membership_id, 'Reenvio alterou membership_id';
  ASSERT v_replaced_1.invitation_id <> v_create_1.invitation_id, 'Reenvio nao gerou novo invitation_id';
  ASSERT v_replaced_1.requires_password IS TRUE, 'Reenvio nao preservou requires_password do onboarding original';

  -- Link anterior (v_digest_1) deve estar revogado e invalido
  SELECT * INTO v_inv_row FROM public.church_team_invitations WHERE id = v_create_1.invitation_id;
  ASSERT v_inv_row.revoked_at IS NOT NULL, 'Convite anterior nao foi revogado no reenvio explicito';
  ASSERT public.validate_team_invitation(v_digest_1, v_owner_1) IS FALSE,
    'validate_team_invitation aceitou convite revogado pelo reenvio';

  v_rejected := false;
  BEGIN
    PERFORM public.accept_team_invitation(v_digest_1, v_owner_1, 'Pastor João Silva');
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: accept_team_invitation aceitou token anterior revogado';
  END IF;

  -- Replay da criacao apos o convite inicial ter sido revogado pelo reenvio:
  -- Deve continuar retornando os IDs originais sem revogar o novo convite (v_replaced_1.invitation_id)!
  SELECT * INTO v_replay_1
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-homonima-gestor-1',
    'Igreja Batista Esperança',
    'owner1@homonima.org',
    v_owner_1,
    'Pastor João Silva',
    v_digest_replay_ignored,
    now() + interval '5 days',
    true
  );
  ASSERT v_replay_1.idempotent_replay IS TRUE
    AND v_replay_1.invitation_id = v_create_1.invitation_id,
    'Replay apos revogacao nao retornou os IDs originais';

  SELECT * INTO v_inv_row FROM public.church_team_invitations WHERE id = v_replaced_1.invitation_id;
  ASSERT v_inv_row.revoked_at IS NULL, 'Replay da criacao revogou o convite reenviado';

  RAISE NOTICE 'CHECK_5_REENVIO_EXPLICITO_E_INVALIDADE_LINK_ANTERIOR_OK';

  -- 4.5 Diferenciacao entre convite pendente VALIDO, EXPIRADO e REVOGADO ( e vinculo ativo aceito):
  -- a) Gestor que ja possui igreja ativa e aceita -> bloqueado
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active,
      'idem-bloqueio-ativo-0001',
      'Igreja Para Owner Ja Ativo',
      'owner.local@igreja1.org',
      v_local_owner,
      'Owner Local Ativo',
      v_digest_4,
      now() + interval '2 days',
      false
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: permitiu criar igreja para gestor com vinculo ativo e aceito';
  END IF;

  SELECT role, status, is_primary
    INTO v_legacy_role, v_legacy_status, v_legacy_primary
    FROM public.church_memberships
   WHERE id = '00000000-0000-4000-8000-000000000201';
  ASSERT v_legacy_role = 'owner' AND v_legacy_status = 'active' AND v_legacy_primary IS TRUE,
    'Vinculo existente de outra igreja foi modificado';

  -- b) Usuario com convite de equipe pendente VALIDO (nao expirado e nao revogado) -> bloqueado
  v_rejected := false;
  BEGIN
    PERFORM public.platform_create_church_with_owner_invitation(
      v_op_active,
      'idem-bloqueio-pendente-valido-0001',
      'Igreja Para Pendente Valido',
      'convite.valido@igreja1.org',
      v_valid_pending_user,
      'Usuario Convite Valido',
      v_digest_4,
      now() + interval '2 days',
      true
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: permitiu criar igreja para usuario com convite pendente valido em outra igreja';
  END IF;

  -- c) Usuario com membership pendente em outra igreja cujo convite EXPIROU -> permitido criar nova igreja!
  SELECT * INTO v_expired_new
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-permitido-expirado-0001',
    'Igreja Apos Convite Expirado',
    'convite.expirado@igreja1.org',
    v_expired_pending_user,
    'Gestor Expirado Recuperado',
    v_digest_4,
    now() + interval '2 days',
    true
  );
  ASSERT v_expired_new.church_id IS NOT NULL, 'Usuario com convite expirado em outra igreja foi bloqueado indevidamente';

  -- Confirmar que o registro antigo na outra igreja nao foi modificado automaticamente
  SELECT status INTO v_old_expired_status
  FROM public.church_memberships
  WHERE id = '00000000-0000-4000-8000-000000000204';
  ASSERT v_old_expired_status = 'active', 'Membership pendente antiga (convite expirado) foi alterada automaticamente';

  -- d) Usuario com membership pendente em outra igreja cujo convite foi REVOGADO -> permitido criar nova igreja!
  SELECT * INTO v_revoked_new
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-permitido-revogado-0001',
    'Igreja Apos Convite Revogado',
    'convite.revogado@igreja1.org',
    v_revoked_pending_user,
    'Gestor Revogado Recuperado',
    v_digest_5,
    now() + interval '2 days',
    true
  );
  ASSERT v_revoked_new.church_id IS NOT NULL, 'Usuario com convite revogado em outra igreja foi bloqueado indevidamente';

  SELECT status INTO v_old_revoked_status
  FROM public.church_memberships
  WHERE id = '00000000-0000-4000-8000-000000000205';
  ASSERT v_old_revoked_status = 'active', 'Membership pendente antiga (convite revogado) foi alterada automaticamente';

  -- Replay apos o proprio convite do onboarding expirar:
  UPDATE public.church_team_invitations
  SET expires_at = now() - interval '10 minutes'
  WHERE id = v_revoked_new.invitation_id;

  SELECT * INTO v_replay_1
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-permitido-revogado-0001',
    'Igreja Apos Convite Revogado',
    'convite.revogado@igreja1.org',
    v_revoked_pending_user,
    'Gestor Revogado Recuperado',
    v_digest_replay_ignored,
    now() + interval '4 days',
    true
  );
  ASSERT v_replay_1.idempotent_replay IS TRUE
    AND v_replay_1.invitation_id = v_revoked_new.invitation_id,
    'Replay apos expiracao do convite nao retornou os mesmos IDs';

  RAISE NOTICE 'CHECK_6_CONVITES_EXPIRADOS_E_REVOGADOS_NAO_BLOQUEIAM_OK';

  -- 4.6 Aceite do Owner (Conta Nova e Conta Existente), Replay Pos-Aceite e Exclusividade no Aceite
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_1::text)::text, true);
  ASSERT public.has_active_church_membership(v_create_1.church_id) IS FALSE,
    'Usuario nao deve ter acesso ativo antes do aceite';
  ASSERT public.has_church_role(v_create_1.church_id, ARRAY['owner']) IS FALSE,
    'Usuario nao deve ter role owner ativa antes do aceite';

  SELECT * INTO v_accepted
  FROM public.accept_team_invitation(v_digest_3, v_owner_1, 'Pastor João Silva');
  ASSERT v_accepted.accepted_church_id = v_create_1.church_id, 'accepted_church_id divergente';
  ASSERT v_accepted.accepted_membership_id = v_create_1.membership_id, 'accepted_membership_id divergente';

  SELECT * INTO v_membership FROM public.church_memberships WHERE id = v_create_1.membership_id;
  ASSERT v_membership.role = 'owner'
    AND v_membership.status = 'active'
    AND v_membership.is_primary IS TRUE
    AND v_membership.accepted_at IS NOT NULL
    AND v_membership.person_id IS NOT NULL,
    'Membership owner nao foi ativada corretamente no aceite';

  SELECT * INTO v_profile FROM public.user_profiles WHERE auth_user_id = v_owner_1;
  ASSERT v_profile.status = 'active' AND v_profile.display_name = 'Pastor João Silva',
    'user_profiles nao foi atualizado no aceite';

  SELECT * INTO v_person FROM public.people WHERE id = v_membership.person_id;
  ASSERT v_person.church_id = v_create_1.church_id
    AND v_person.email_normalized = 'owner1@homonima.org'
    AND v_person.situation = 'active',
    'people nao foi criado no aceite';

  ASSERT public.has_active_church_membership(v_create_1.church_id) IS TRUE,
    'has_active_church_membership deve ser true apos aceite';
  ASSERT public.has_church_role(v_create_1.church_id, ARRAY['owner']) IS TRUE,
    'has_church_role(owner) deve ser true apos aceite';

  -- Replay da criacao APOS o aceite: deve continuar retornando os mesmos IDs sem alterar nada
  SELECT * INTO v_replay_1
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-homonima-gestor-1',
    'Igreja Batista Esperança',
    'owner1@homonima.org',
    v_owner_1,
    'Pastor João Silva',
    v_digest_replay_ignored,
    now() + interval '5 days',
    true
  );
  ASSERT v_replay_1.idempotent_replay IS TRUE
    AND v_replay_1.church_id = v_create_1.church_id
    AND v_replay_1.membership_id = v_create_1.membership_id,
    'Replay apos aceite nao retornou os mesmos IDs originais';

  -- Reenvio explicito APOS o aceite deve ser rejeitado
  v_rejected := false;
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation(
      v_op_active,
      v_create_1.church_id,
      v_create_1.membership_id,
      v_digest_replay_ignored,
      now() + interval '2 days'
    );
  EXCEPTION
    WHEN sqlstate 'P0001' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: permitiu reenviar convite para owner ja aceito';
  END IF;

  -- Caso Conta Existente (requires_password = false, senha preservada, vinculo suspenso intacto)
  SELECT * INTO v_existing_acc
  FROM public.platform_create_church_with_owner_invitation(
    v_op_active,
    'idem-conta-existente-0001',
    'Igreja Paz Central',
    'conta.existente@igreja4.org',
    v_existing_owner,
    'Gestor Conta Existente Atualizado',
    v_digest_6,
    now() + interval '2 days',
    false
  );

  SELECT * INTO v_state FROM public.get_team_invitation_state(v_digest_6);
  ASSERT v_state.requires_password IS FALSE AND v_state.invited_role = 'owner',
    'Estado do convite para conta existente incorreto';

  SELECT * INTO v_accepted
  FROM public.accept_team_invitation(v_digest_6, v_existing_owner, 'Gestor Conta Existente Atualizado');
  ASSERT v_accepted.accepted_church_id = v_existing_acc.church_id,
    'Aceite de conta existente falhou';

  SELECT role, status, is_primary
    INTO v_legacy_role, v_legacy_status, v_legacy_primary
    FROM public.church_memberships
   WHERE id = '00000000-0000-4000-8000-000000000203';
  ASSERT v_legacy_role = 'administrator'
    AND v_legacy_status = 'suspended'
    AND v_legacy_primary IS FALSE,
    'Vinculo historico suspenso em outra igreja foi modificado';
END $$;

RESET ROLE;

DO $$
DECLARE
  v_existing_owner uuid := '00000000-0000-4000-8000-000000000012';
  v_password_after text;
BEGIN
  SELECT encrypted_password INTO v_password_after
  FROM auth.users
  WHERE id = v_existing_owner;
  ASSERT v_password_after = '$2a$10$existing_password_hash_preserved',
    'Senha de conta existente foi alterada';

  RAISE NOTICE 'CHECK_7_ACEITE_OWNER_E_PRESERVACAO_DE_CONTA_OK';
  RAISE NOTICE 'VALIDACAO_TRANSACIONAL_SINGLE_SESSION_OK';
END $$;

ROLLBACK;
