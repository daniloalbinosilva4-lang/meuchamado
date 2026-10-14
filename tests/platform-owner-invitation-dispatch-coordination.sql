-- ============================================================================
-- TESTE SQL LOCAL: Coordenacao Persistente de Despacho e Reenvio do Owner
-- Alvo: supabase/migrations/20261013200000_platform_owner_invitation_dispatch_coordination.sql
-- Execucao 100% transacional (BEGIN ... ROLLBACK) com ON_ERROR_STOP=1
--
-- Regra Estrita: Nenhum teste negativo usa captura generica sem assercao exata de
--                SQLSTATE e SQLERRM. Erros inesperados sao sempre relancados com RAISE.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Teste de ACL e Privilegios Explicitos
-- ============================================================================
-- 1A: anon bloqueado (todas as 4 RPCs)
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_rej integer := 0;
BEGIN
  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(
      '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000200',
      '00000000-0000-4000-8000-000000000300', 30, 15
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000100',
      '00000000-0000-4000-8000-000000000200', decode(repeat('aa', 32), 'hex'),
      now() + interval '2 days', 30, 15
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_mark_owner_invitation_dispatch_in_flight(
      '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000200',
      '00000000-0000-4000-8000-000000000003'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_finalize_owner_invitation_dispatch(
      '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000200',
      '00000000-0000-4000-8000-000000000003', 'accepted_by_provider', 'msg_123', null
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  IF v_rej <> 4 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: anon nao teve as 4 RPCs bloqueadas por insufficient_privilege';
  END IF;

  RAISE NOTICE 'CHECK_1A_ANON_BLOQUEADO_OK';
END $$;
RESET ROLE;

-- 1B: authenticated bloqueado (todas as 4 RPCs)
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_rej integer := 0;
BEGIN
  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(
      '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000200',
      '00000000-0000-4000-8000-000000000003', 30, 15
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000100',
      '00000000-0000-4000-8000-000000000200', decode(repeat('aa', 32), 'hex'),
      now() + interval '2 days', 30, 15
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_mark_owner_invitation_dispatch_in_flight(
      '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000200',
      '00000000-0000-4000-8000-000000000003'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  BEGIN
    PERFORM public.platform_finalize_owner_invitation_dispatch(
      '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000200',
      '00000000-0000-4000-8000-000000000003', 'accepted_by_provider', 'msg_123', null
    );
  EXCEPTION WHEN insufficient_privilege THEN v_rej := v_rej + 1;
  END;

  IF v_rej <> 4 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: authenticated nao teve as 4 RPCs bloqueadas por insufficient_privilege';
  END IF;

  RAISE NOTICE 'CHECK_1B_AUTHENTICATED_BLOQUEADO_OK';
END $$;
RESET ROLE;

-- 1C: service_role possui EXECUTE mas NÃO possui acesso direto a tabela
DO $$
BEGIN
  IF NOT has_function_privilege('service_role', 'public.platform_acquire_initial_owner_invitation_dispatch(uuid, uuid, uuid, integer, integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.platform_replace_church_owner_invitation_with_dispatch(uuid, uuid, uuid, bytea, timestamptz, integer, integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.platform_mark_owner_invitation_dispatch_in_flight(uuid, uuid, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.platform_finalize_owner_invitation_dispatch(uuid, uuid, uuid, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: service_role nao tem privilegio de EXECUTE nas RPCs';
  END IF;

  IF has_table_privilege('service_role', 'public.platform_church_owner_invitation_dispatches', 'SELECT')
     OR has_table_privilege('service_role', 'public.platform_church_owner_invitation_dispatches', 'INSERT')
     OR has_table_privilege('service_role', 'public.platform_church_owner_invitation_dispatches', 'UPDATE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: service_role tem acesso direto a tabela platform_church_owner_invitation_dispatches';
  END IF;

  RAISE NOTICE 'CHECK_1C_SERVICE_ROLE_PRIVILEGIOS_OK';
END $$;

-- ============================================================================
-- 2. Fixtures Ficticias
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_op_suspended uuid := '00000000-0000-4000-8000-000000000003';
  v_owner_user uuid := '00000000-0000-4000-8000-000000000010';
  v_user_exp uuid := '00000000-0000-4000-8000-000000000019';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_church_exp uuid := '00000000-0000-4000-8000-000000000109';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_membership_exp uuid := '00000000-0000-4000-8000-000000000209';
  v_invitation_id uuid := '00000000-0000-4000-8000-000000000300';
  v_inv_expired uuid := '00000000-0000-4000-8000-000000000301';
  v_inv_revoked uuid := '00000000-0000-4000-8000-000000000302';
  v_digest bytea := decode(repeat('11', 32), 'hex');
BEGIN
  -- Operadores e usuarios
  INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data)
  VALUES
    (v_op_active, 'op.coord@plataforma.local', '$2a$10$opcoordpass', '{"provider":"email"}'),
    (v_op_suspended, 'op.coord.susp@plataforma.local', '$2a$10$opsusppass', '{"provider":"email"}'),
    (v_owner_user, 'owner.coord@igreja.local', '$2a$10$ownercoordpass', '{"provider":"email"}'),
    (v_user_exp, 'owner.exp@igreja.local', '$2a$10$ownerexppass', '{"provider":"email"}')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.platform_operators (auth_user_id, status)
  VALUES
    (v_op_active, 'active'),
    (v_op_suspended, 'suspended')
  ON CONFLICT (auth_user_id) DO NOTHING;

  -- Igrejas e Perfis
  INSERT INTO public.churches (id, name, slug, status)
  VALUES
    (v_church_id, 'Igreja Coordenacao', 'igreja-coordenacao', 'active'),
    (v_church_exp, 'Igreja Exp', 'igreja-exp', 'active')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_profiles (auth_user_id, display_name, status)
  VALUES
    (v_owner_user, 'Pastor Coordenacao', 'active'),
    (v_user_exp, 'Pastor Exp', 'active')
  ON CONFLICT (auth_user_id) DO NOTHING;

  -- Memberships
  INSERT INTO public.church_memberships (
    id, church_id, auth_user_id, role, status, is_primary, invited_at, accepted_at
  ) VALUES
    (v_membership_id, v_church_id, v_owner_user, 'owner', 'invited', true, now(), null),
    (v_membership_exp, v_church_exp, v_user_exp, 'owner', 'invited', true, now(), null)
  ON CONFLICT (id) DO NOTHING;

  -- Convites
  INSERT INTO public.church_team_invitations (
    id, church_id, membership_id, invited_email, invited_email_normalized,
    invited_auth_user_id, token_digest, expires_at, revoked_at, invited_by_auth_user_id, requires_password
  ) VALUES
    (v_invitation_id, v_church_id, v_membership_id, 'owner.coord@igreja.local', 'owner.coord@igreja.local',
     v_owner_user, v_digest, now() + interval '3 days', null, v_op_active, true),
    (v_inv_expired, v_church_exp, v_membership_exp, 'owner.exp@igreja.local', 'owner.exp@igreja.local',
     v_user_exp, decode(repeat('22', 32), 'hex'), now() - interval '1 hour', null, v_op_active, true),
    (v_inv_revoked, v_church_id, v_membership_id, 'owner.coord@igreja.local', 'owner.coord@igreja.local',
     v_owner_user, decode(repeat('33', 32), 'hex'), now() + interval '1 day', now(), v_op_active, true)
  ON CONFLICT (id) DO NOTHING;

  -- Onboardings
  INSERT INTO public.platform_church_onboardings (
    operator_auth_user_id, idempotency_key, church_name_normalized,
    invited_email_normalized, invited_auth_user_id, display_name_normalized,
    requires_password, church_id, membership_id, initial_invitation_id, initial_expires_at
  ) VALUES
    (v_op_active, 'idem-coord-church-0001', 'igreja coordenacao',
     'owner.coord@igreja.local', v_owner_user, 'pastor coordenacao',
     true, v_church_id, v_membership_id, v_invitation_id, now() + interval '3 days'),
    (v_op_active, 'idem-coord-church-0009', 'igreja exp',
     'owner.exp@igreja.local', v_user_exp, 'pastor exp',
     true, v_church_exp, v_membership_exp, v_inv_expired, now() - interval '1 hour')
  ON CONFLICT (church_id) DO NOTHING;

  RAISE NOTICE 'CHECK_2_FIXTURES_OK';
END $$;

-- ============================================================================
-- 3. Teste: Operador Suspenso / Nao Autorizado Rejeitado
-- ============================================================================
DO $$
DECLARE
  v_op_suspended uuid := '00000000-0000-4000-8000-000000000003';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_invitation_id uuid := '00000000-0000-4000-8000-000000000300';
  v_rej boolean := false;
BEGIN
  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(
      v_op_suspended, v_membership_id, v_invitation_id, 30, 15
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid platform operator' THEN
      v_rej := true;
    ELSE
      RAISE;
    END IF;
  END;

  IF NOT v_rej THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: operador suspenso nao gerou invalid platform operator';
  END IF;

  RAISE NOTICE 'CHECK_3_OPERADOR_SUSPENSO_BLOQUEADO_OK';
END $$;

-- ============================================================================
-- 4. Teste: Convite Inelegivel (Expirado ou Revogado)
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_membership_exp uuid := '00000000-0000-4000-8000-000000000209';
  v_inv_expired uuid := '00000000-0000-4000-8000-000000000301';
  v_inv_revoked uuid := '00000000-0000-4000-8000-000000000302';
  v_rej_count integer := 0;
BEGIN
  -- Convite expirado
  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(
      v_op_active, v_membership_exp, v_inv_expired, 30, 15
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invitation not eligible' THEN
      v_rej_count := v_rej_count + 1;
    ELSE
      RAISE;
    END IF;
  END;

  -- Convite revogado
  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(
      v_op_active, v_membership_id, v_inv_revoked, 30, 15
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invitation not eligible' THEN
      v_rej_count := v_rej_count + 1;
    ELSE
      RAISE;
    END IF;
  END;

  IF v_rej_count <> 2 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: convites expirados/revogados nao geraram invitation not eligible';
  END IF;

  RAISE NOTICE 'CHECK_4_CONVITES_INELEGIVEIS_BLOQUEADOS_OK';
END $$;

-- ============================================================================
-- 5. Teste: Aquisicao Inicial, Bloqueio Imediato e Bloqueio Pos-Expiracao
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_invitation_id uuid := '00000000-0000-4000-8000-000000000300';
  v_res1 record;
  v_res2 record;
  v_res3 record;
  v_coord record;
  v_convite record;
BEGIN
  -- 1. Primeira aquisicao: deve ter sucesso (prepared)
  SELECT * INTO v_res1
  FROM public.platform_acquire_initial_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_invitation_id, 30, 15
  );

  IF NOT v_res1.acquired OR v_res1.attempt_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha na primeira aquisicao inicial';
  END IF;

  -- 2. Tentativa imediata duplicada sob lease ativo: acquired = false com dispatch_in_progress
  SELECT * INTO v_res2
  FROM public.platform_acquire_initial_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_invitation_id, 30, 15
  );

  IF v_res2.acquired OR v_res2.rejection_reason <> 'dispatch_in_progress' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: aquisicao duplicada com lease ativo nao retornou dispatch_in_progress';
  END IF;

  -- 3. Aquisicao inicial apos lease expirado: DEVE SER BLOQUEADA!
  -- Nao permite nova aquisicao inicial; exige reenvio com novo token/convite.
  UPDATE public.platform_church_owner_invitation_dispatches
  SET last_attempt_at = clock_timestamp() - interval '35 seconds',
      lease_expires_at = clock_timestamp() - interval '5 seconds'
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_res3
  FROM public.platform_acquire_initial_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_invitation_id, 30, 15
  );

  IF v_res3.acquired OR v_res3.rejection_reason <> 'initial_dispatch_already_acquired' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: aquisicao inicial apos lease expirado nao retornou initial_dispatch_already_acquired';
  END IF;

  -- Verifica que tentativa expirada foi conservadoramente classificada como unknown_outcome
  SELECT * INTO v_coord
  FROM public.platform_church_owner_invitation_dispatches
  WHERE membership_id = v_membership_id;

  IF v_coord.dispatch_status <> 'unknown_outcome' OR v_coord.failure_reason <> 'network_timeout' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: tentativa expirada nao foi classificada como unknown_outcome';
  END IF;

  -- Convite anterior continua intacto (nao revogado)
  SELECT * INTO v_convite FROM public.church_team_invitations WHERE id = v_invitation_id;
  IF v_convite.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: convite foi indevidamente revogado na rejeicao';
  END IF;

  RAISE NOTICE 'CHECK_5_AQUISICAO_INICIAL_E_BLOQUEIOS_DE_REPETICAO_OK';
END $$;

-- ============================================================================
-- 6. Teste: Transicoes a Partir de 'prepared'
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_new_digest bytea := decode(repeat('41', 32), 'hex');
  v_rep record;
  v_rej_accepted boolean := false;
  v_rej_failure boolean := false;
  v_fin_interrupted record;
BEGIN
  -- Libera cooldown para emitir novo convite via substituicao
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_rep
  FROM public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_active, v_church_id, v_membership_id, v_new_digest, now() + interval '2 days', 30, 15
  );

  -- 1. Transicao invalida: prepared -> accepted_by_provider DEVE FALHAR
  BEGIN
    PERFORM public.platform_finalize_owner_invitation_dispatch(
      v_op_active, v_membership_id, v_rep.attempt_id, 'accepted_by_provider', 'msg_pre_1', null
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid transition from prepared' THEN
      v_rej_accepted := true;
    ELSE
      RAISE;
    END IF;
  END;

  IF NOT v_rej_accepted THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: prepared -> accepted_by_provider nao foi rejeitado';
  END IF;

  -- 2. Transicao invalida: prepared -> confirmed_failure DEVE FALHAR
  BEGIN
    PERFORM public.platform_finalize_owner_invitation_dispatch(
      v_op_active, v_membership_id, v_rep.attempt_id, 'confirmed_failure', null, 'bad_request'
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid transition from prepared' THEN
      v_rej_failure := true;
    ELSE
      RAISE;
    END IF;
  END;

  IF NOT v_rej_failure THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: prepared -> confirmed_failure nao foi rejeitado';
  END IF;

  -- 3. Transicao valida: prepared -> interrupted_pre_send DEVE TER SUCESSO
  SELECT * INTO v_fin_interrupted
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'interrupted_pre_send', null, 'client_aborted'
  );

  IF NOT v_fin_interrupted.finalized OR v_fin_interrupted.current_status <> 'interrupted_pre_send' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: transicao valida prepared -> interrupted_pre_send falhou';
  END IF;

  RAISE NOTICE 'CHECK_6_TRANSICOES_A_PARTIR_DE_PREPARED_OK';
END $$;

-- ============================================================================
-- 7. Teste: Marcacao in_flight e Transicoes a Partir de in_flight
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_new_digest bytea := decode(repeat('42', 32), 'hex');
  v_rep record;
  v_marked boolean;
  v_marked_dupl boolean;
  v_rej_interrupted boolean := false;
BEGIN
  -- Libera cooldown para novo reenvio
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_rep
  FROM public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_active, v_church_id, v_membership_id, v_new_digest, now() + interval '2 days', 30, 15
  );

  -- 1. Marca in_flight com sucesso
  v_marked := public.platform_mark_owner_invitation_dispatch_in_flight(
    v_op_active, v_membership_id, v_rep.attempt_id
  );

  IF NOT v_marked THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha ao marcar in_flight';
  END IF;

  -- 2. Repeticao de marcacao retorna false
  v_marked_dupl := public.platform_mark_owner_invitation_dispatch_in_flight(
    v_op_active, v_membership_id, v_rep.attempt_id
  );

  IF v_marked_dupl THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: repeticao in_flight autorizou envio';
  END IF;

  -- 3. Transicao invalida: dispatch_in_flight -> interrupted_pre_send DEVE FALHAR
  BEGIN
    PERFORM public.platform_finalize_owner_invitation_dispatch(
      v_op_active, v_membership_id, v_rep.attempt_id, 'interrupted_pre_send', null, 'client_aborted'
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid transition from dispatch_in_flight' THEN
      v_rej_interrupted := true;
    ELSE
      RAISE;
    END IF;
  END;

  IF NOT v_rej_interrupted THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: dispatch_in_flight -> interrupted_pre_send nao foi rejeitado';
  END IF;

  RAISE NOTICE 'CHECK_7_MARCACAO_IN_FLIGHT_E_TRANSICOES_VALIDAS_OK';
END $$;

-- ============================================================================
-- 8. Teste: Cooldown a Partir da Finalizacao e Relogio
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_attempt_id uuid;
  v_invitation_id uuid;
  v_new_digest bytea := decode(repeat('44', 32), 'hex');
  v_rej boolean := false;
  v_convite record;
  v_coord record;
  v_now_clock timestamptz;
BEGIN
  SELECT current_attempt_id, active_invitation_id INTO v_attempt_id, v_invitation_id
  FROM public.platform_church_owner_invitation_dispatches
  WHERE membership_id = v_membership_id;

  v_now_clock := clock_timestamp();

  -- Finaliza tentativa como confirmed_failure
  PERFORM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_attempt_id, 'confirmed_failure', null, 'bad_request'
  );

  -- Cooldown deve ter sido aplicado a partir da FINALIZACAO (>= v_now_clock + 15s)
  SELECT * INTO v_coord
  FROM public.platform_church_owner_invitation_dispatches
  WHERE membership_id = v_membership_id;

  IF v_coord.cooldown_until < v_now_clock + interval '14 seconds' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: cooldown_until nao foi calculado a partir da finalizacao';
  END IF;

  -- Reenvio imediato durante o cooldown ativo: DEVE SER REJEITADO com cooldown_active
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      v_op_active, v_church_id, v_membership_id, v_new_digest, now() + interval '2 days', 30, 15
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'cooldown_active' THEN
      v_rej := true;
    ELSE
      RAISE;
    END IF;
  END;

  IF NOT v_rej THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: reenvio durante cooldown ativo nao gerou cooldown_active';
  END IF;

  -- O convite anterior NAO PODE ter sido revogado!
  SELECT * INTO v_convite
  FROM public.church_team_invitations
  WHERE id = v_invitation_id;

  IF v_convite.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha grave: convite anterior foi revogado apesar do aborto no cooldown';
  END IF;

  RAISE NOTICE 'CHECK_8_COOLDOWN_POS_FINALIZACAO_E_PRESERVACAO_DE_CONVITE_OK';
END $$;

-- ============================================================================
-- 9. Teste: Rollback Provocado Apos Revogacao/Insercao (Atomicidade Estrita)
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_inv_before record;
  v_coord_before record;
  v_new_digest bytea := decode(repeat('49', 32), 'hex');
  v_inv_after record;
  v_coord_after record;
  v_count_inv integer;
BEGIN
  -- Libera cooldown para permitir o teste
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_coord_before
  FROM public.platform_church_owner_invitation_dispatches
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_inv_before
  FROM public.church_team_invitations
  WHERE id = v_coord_before.active_invitation_id;

  SELECT count(*) INTO v_count_inv
  FROM public.church_team_invitations
  WHERE membership_id = v_membership_id;

  -- Executa substituicao mas forca excecao imediatamente apos a chamada no sub-bloco
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      v_op_active, v_church_id, v_membership_id, v_new_digest, now() + interval '2 days', 30, 15
    );
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'simulated_failure_after_replace';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> 'P0001' OR SQLERRM <> 'simulated_failure_after_replace' THEN
      RAISE;
    END IF;
  END;

  -- Assercoes de atomicidade apos o rollback do sub-bloco:
  -- 1. Convite original nao teve revoked_at alterado (comparacao estrita IS DISTINCT FROM)
  SELECT * INTO v_inv_after FROM public.church_team_invitations WHERE id = v_coord_before.active_invitation_id;
  IF v_inv_after.revoked_at IS DISTINCT FROM v_inv_before.revoked_at THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: revoked_at do convite original foi alterado apos rollback';
  END IF;

  -- 2. Nenhum novo convite vazou apos rollback no sub-bloco
  IF (SELECT count(*) FROM public.church_team_invitations WHERE membership_id = v_membership_id) <> v_count_inv THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: novo convite vazou apos rollback no sub-bloco';
  END IF;

  -- 3. Coordenacao permaneceu intacta: IDs, status, lease e cooldown preservados
  SELECT * INTO v_coord_after FROM public.platform_church_owner_invitation_dispatches WHERE membership_id = v_membership_id;
  IF v_coord_after.current_attempt_id <> v_coord_before.current_attempt_id
    OR v_coord_after.active_invitation_id <> v_coord_before.active_invitation_id
    OR v_coord_after.dispatch_status <> v_coord_before.dispatch_status
    OR v_coord_after.lease_expires_at IS DISTINCT FROM v_coord_before.lease_expires_at
    OR v_coord_after.cooldown_until IS DISTINCT FROM v_coord_before.cooldown_until
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: estado da coordenacao (IDs, status, lease ou cooldown) nao foi preservado apos rollback';
  END IF;

  RAISE NOTICE 'CHECK_9_ROLLBACK_PROVOCADO_COM_INTEGRIDADE_RESTAURADA_OK';
END $$;

-- ============================================================================
-- 10. Teste: Reenvio Efetivo e Tentativa Obsoleta Descartada
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_new_digest bytea := decode(repeat('55', 32), 'hex');
  v_rep record;
  v_old_invitation_id uuid;
  v_old_conv record;
  v_coord record;
  v_stale_attempt uuid := '00000000-0000-4000-8000-000000000999';
  v_fin_stale record;
BEGIN
  SELECT active_invitation_id INTO v_old_invitation_id
  FROM public.platform_church_owner_invitation_dispatches
  WHERE membership_id = v_membership_id;

  -- Reenvio atomico efetivo
  SELECT * INTO v_rep
  FROM public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_active, v_church_id, v_membership_id, v_new_digest, now() + interval '3 days', 45, 20
  );

  IF v_rep.invitation_id IS NULL OR v_rep.invitation_id = v_old_invitation_id OR v_rep.attempt_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha na substituicao atomica do convite';
  END IF;

  -- 1. Convite antigo foi revogado
  SELECT * INTO v_old_conv FROM public.church_team_invitations WHERE id = v_old_invitation_id;
  IF v_old_conv.revoked_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: convite anterior nao foi revogado';
  END IF;

  -- 2. Tentativa obsoleta tenta finalizar: DEVE SER DESCARTADA (was_stale = true)
  SELECT * INTO v_fin_stale
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_stale_attempt, 'accepted_by_provider', 'msg_antiga_123', null
  );

  IF v_fin_stale.finalized OR NOT v_fin_stale.was_stale OR v_fin_stale.current_status <> 'prepared' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: tentativa obsoleta foi aceita ou nao retornou was_stale';
  END IF;

  SELECT * INTO v_coord FROM public.platform_church_owner_invitation_dispatches WHERE membership_id = v_membership_id;
  IF v_coord.dispatch_status <> 'prepared' OR v_coord.current_attempt_id <> v_rep.attempt_id THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: tentativa obsoleta corrompeu estado da tentativa nova';
  END IF;

  RAISE NOTICE 'CHECK_10_SUBSTITUICAO_ATOMICA_E_TENTATIVA_OBSOLETA_DESCARTADA_OK';
END $$;

-- ============================================================================
-- 11. Teste: Conflito de Payload, Idempotencia Exata e Todos os Estados Terminais Protegidos
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_attempt_id uuid;
  v_rep record;
  v_fin record;
  v_fin_idem record;
  v_fin_conflict_payload record;
  v_fin_conflict_status record;
  v_coord record;
BEGIN
  -- ==========================================================================
  -- 11.1. Estado Terminal: accepted_by_provider
  -- ==========================================================================
  SELECT current_attempt_id INTO v_attempt_id
  FROM public.platform_church_owner_invitation_dispatches
  WHERE membership_id = v_membership_id;

  PERFORM public.platform_mark_owner_invitation_dispatch_in_flight(
    v_op_active, v_membership_id, v_attempt_id
  );

  SELECT * INTO v_fin
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_attempt_id, 'accepted_by_provider', 'resend_msg_001', null
  );

  IF NOT v_fin.finalized OR v_fin.was_stale OR v_fin.current_status <> 'accepted_by_provider' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha na primeira finalizacao accepted_by_provider';
  END IF;

  -- Repeticao exata (idempotente)
  SELECT * INTO v_fin_idem
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_attempt_id, 'accepted_by_provider', 'resend_msg_001', null
  );

  IF NOT v_fin_idem.finalized OR v_fin_idem.was_stale OR v_fin_idem.current_status <> 'accepted_by_provider' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: repeticao identica accepted_by_provider nao foi idempotente';
  END IF;

  -- Conflito de payload (message_id divergente)
  SELECT * INTO v_fin_conflict_payload
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_attempt_id, 'accepted_by_provider', 'resend_msg_CONFLITO', null
  );

  IF v_fin_conflict_payload.finalized OR v_fin_conflict_payload.current_status <> 'accepted_by_provider' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de payload em accepted_by_provider nao foi rejeitado';
  END IF;

  -- Conflito de status terminal (tentativa de transitar para unknown_outcome)
  SELECT * INTO v_fin_conflict_status
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_attempt_id, 'unknown_outcome', null, 'network_timeout'
  );

  IF v_fin_conflict_status.finalized OR v_fin_conflict_status.current_status <> 'accepted_by_provider' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de status terminal em accepted_by_provider nao foi rejeitado';
  END IF;

  SELECT * INTO v_coord FROM public.platform_church_owner_invitation_dispatches WHERE membership_id = v_membership_id;
  IF v_coord.dispatch_status <> 'accepted_by_provider' OR v_coord.provider_message_id <> 'resend_msg_001' OR v_coord.failure_reason IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: dados de accepted_by_provider foram corrompidos no banco';
  END IF;

  -- ==========================================================================
  -- 11.2. Estado Terminal: confirmed_failure
  -- ==========================================================================
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_rep
  FROM public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_active, v_church_id, v_membership_id, decode(repeat('56', 32), 'hex'), now() + interval '2 days', 30, 15
  );

  PERFORM public.platform_mark_owner_invitation_dispatch_in_flight(
    v_op_active, v_membership_id, v_rep.attempt_id
  );

  SELECT * INTO v_fin
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'confirmed_failure', null, 'bad_request'
  );

  IF NOT v_fin.finalized OR v_fin.was_stale OR v_fin.current_status <> 'confirmed_failure' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha na primeira finalizacao confirmed_failure';
  END IF;

  -- Repeticao exata (idempotente)
  SELECT * INTO v_fin_idem
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'confirmed_failure', null, 'bad_request'
  );

  IF NOT v_fin_idem.finalized OR v_fin_idem.was_stale OR v_fin_idem.current_status <> 'confirmed_failure' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: repeticao identica confirmed_failure nao foi idempotente';
  END IF;

  -- Conflito de payload (failure_reason divergente)
  SELECT * INTO v_fin_conflict_payload
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'confirmed_failure', null, 'gateway_timeout'
  );

  IF v_fin_conflict_payload.finalized OR v_fin_conflict_payload.current_status <> 'confirmed_failure' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de payload em confirmed_failure nao foi rejeitado';
  END IF;

  -- Conflito de status terminal (tentativa de transitar para rate_limited)
  SELECT * INTO v_fin_conflict_status
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'rate_limited', null, 'rate_limited'
  );

  IF v_fin_conflict_status.finalized OR v_fin_conflict_status.current_status <> 'confirmed_failure' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de status terminal em confirmed_failure nao foi rejeitado';
  END IF;

  SELECT * INTO v_coord FROM public.platform_church_owner_invitation_dispatches WHERE membership_id = v_membership_id;
  IF v_coord.dispatch_status <> 'confirmed_failure' OR v_coord.failure_reason <> 'bad_request' OR v_coord.provider_message_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: dados de confirmed_failure foram corrompidos no banco';
  END IF;

  -- ==========================================================================
  -- 11.3. Estado Terminal: rate_limited
  -- ==========================================================================
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_rep
  FROM public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_active, v_church_id, v_membership_id, decode(repeat('57', 32), 'hex'), now() + interval '2 days', 30, 15
  );

  PERFORM public.platform_mark_owner_invitation_dispatch_in_flight(
    v_op_active, v_membership_id, v_rep.attempt_id
  );

  SELECT * INTO v_fin
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'rate_limited', null, 'rate_limited'
  );

  IF NOT v_fin.finalized OR v_fin.was_stale OR v_fin.current_status <> 'rate_limited' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha na primeira finalizacao rate_limited';
  END IF;

  -- Repeticao exata (idempotente)
  SELECT * INTO v_fin_idem
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'rate_limited', null, 'rate_limited'
  );

  IF NOT v_fin_idem.finalized OR v_fin_idem.was_stale OR v_fin_idem.current_status <> 'rate_limited' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: repeticao identica rate_limited nao foi idempotente';
  END IF;

  -- Conflito de payload (failure_reason divergente)
  SELECT * INTO v_fin_conflict_payload
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'rate_limited', null, 'forbidden'
  );

  IF v_fin_conflict_payload.finalized OR v_fin_conflict_payload.current_status <> 'rate_limited' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de payload em rate_limited nao foi rejeitado';
  END IF;

  -- Conflito de status terminal (tentativa de transitar para confirmed_failure)
  SELECT * INTO v_fin_conflict_status
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'confirmed_failure', null, 'bad_request'
  );

  IF v_fin_conflict_status.finalized OR v_fin_conflict_status.current_status <> 'rate_limited' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de status terminal em rate_limited nao foi rejeitado';
  END IF;

  SELECT * INTO v_coord FROM public.platform_church_owner_invitation_dispatches WHERE membership_id = v_membership_id;
  IF v_coord.dispatch_status <> 'rate_limited' OR v_coord.failure_reason <> 'rate_limited' OR v_coord.provider_message_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: dados de rate_limited foram corrompidos no banco';
  END IF;

  -- ==========================================================================
  -- 11.4. Estado Terminal: unknown_outcome
  -- ==========================================================================
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_rep
  FROM public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_active, v_church_id, v_membership_id, decode(repeat('58', 32), 'hex'), now() + interval '2 days', 30, 15
  );

  PERFORM public.platform_mark_owner_invitation_dispatch_in_flight(
    v_op_active, v_membership_id, v_rep.attempt_id
  );

  SELECT * INTO v_fin
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'unknown_outcome', null, 'network_timeout'
  );

  IF NOT v_fin.finalized OR v_fin.was_stale OR v_fin.current_status <> 'unknown_outcome' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha na primeira finalizacao unknown_outcome';
  END IF;

  -- Repeticao exata (idempotente)
  SELECT * INTO v_fin_idem
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'unknown_outcome', null, 'network_timeout'
  );

  IF NOT v_fin_idem.finalized OR v_fin_idem.was_stale OR v_fin_idem.current_status <> 'unknown_outcome' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: repeticao identica unknown_outcome nao foi idempotente';
  END IF;

  -- Conflito de payload (failure_reason divergente)
  SELECT * INTO v_fin_conflict_payload
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'unknown_outcome', null, 'connection_error'
  );

  IF v_fin_conflict_payload.finalized OR v_fin_conflict_payload.current_status <> 'unknown_outcome' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de payload em unknown_outcome nao foi rejeitado';
  END IF;

  -- Conflito de status terminal (tentativa de transitar para accepted_by_provider)
  SELECT * INTO v_fin_conflict_status
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'accepted_by_provider', 'msg_conflito_1', null
  );

  IF v_fin_conflict_status.finalized OR v_fin_conflict_status.current_status <> 'unknown_outcome' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de status terminal em unknown_outcome nao foi rejeitado';
  END IF;

  SELECT * INTO v_coord FROM public.platform_church_owner_invitation_dispatches WHERE membership_id = v_membership_id;
  IF v_coord.dispatch_status <> 'unknown_outcome' OR v_coord.failure_reason <> 'network_timeout' OR v_coord.provider_message_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: dados de unknown_outcome foram corrompidos no banco';
  END IF;

  -- ==========================================================================
  -- 11.5. Estado Terminal: interrupted_pre_send
  -- ==========================================================================
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_rep
  FROM public.platform_replace_church_owner_invitation_with_dispatch(
    v_op_active, v_church_id, v_membership_id, decode(repeat('59', 32), 'hex'), now() + interval '2 days', 30, 15
  );

  -- Nao transita para in_flight (interrupted_pre_send transita diretamente de prepared)
  SELECT * INTO v_fin
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'interrupted_pre_send', null, 'client_aborted'
  );

  IF NOT v_fin.finalized OR v_fin.was_stale OR v_fin.current_status <> 'interrupted_pre_send' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha na primeira finalizacao interrupted_pre_send';
  END IF;

  -- Repeticao exata (idempotente)
  SELECT * INTO v_fin_idem
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'interrupted_pre_send', null, 'client_aborted'
  );

  IF NOT v_fin_idem.finalized OR v_fin_idem.was_stale OR v_fin_idem.current_status <> 'interrupted_pre_send' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: repeticao identica interrupted_pre_send nao foi idempotente';
  END IF;

  -- Conflito de payload (failure_reason divergente)
  SELECT * INTO v_fin_conflict_payload
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'interrupted_pre_send', null, 'bad_request'
  );

  IF v_fin_conflict_payload.finalized OR v_fin_conflict_payload.current_status <> 'interrupted_pre_send' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de payload em interrupted_pre_send nao foi rejeitado';
  END IF;

  -- Conflito de status terminal (tentativa de transitar para unknown_outcome)
  SELECT * INTO v_fin_conflict_status
  FROM public.platform_finalize_owner_invitation_dispatch(
    v_op_active, v_membership_id, v_rep.attempt_id, 'unknown_outcome', null, 'network_timeout'
  );

  IF v_fin_conflict_status.finalized OR v_fin_conflict_status.current_status <> 'interrupted_pre_send' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: conflito de status terminal em interrupted_pre_send nao foi rejeitado';
  END IF;

  SELECT * INTO v_coord FROM public.platform_church_owner_invitation_dispatches WHERE membership_id = v_membership_id;
  IF v_coord.dispatch_status <> 'interrupted_pre_send' OR v_coord.failure_reason <> 'client_aborted' OR v_coord.provider_message_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: dados de interrupted_pre_send foram corrompidos no banco';
  END IF;

  RAISE NOTICE 'CHECK_11_CONFLITO_DE_PAYLOAD_E_PROTECAO_TERMINAL_OK';
END $$;

-- ============================================================================
-- 12. Teste: Membership Ja Aceita Rejeita Reenvio
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_new_digest bytea := decode(repeat('66', 32), 'hex');
  v_rej boolean := false;
BEGIN
  -- Simula aceite da membership por usuario
  UPDATE public.church_memberships
  SET accepted_at = now(), status = 'active'
  WHERE id = v_membership_id;

  -- Libera cooldown para demonstrar que a rejeicao decorre do aceite da membership
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      v_op_active, v_church_id, v_membership_id, v_new_digest, now() + interval '3 days', 30, 15
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid platform church invitation' THEN
      v_rej := true;
    ELSE
      RAISE;
    END IF;
  END;

  IF NOT v_rej THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: reenvio para membership ja aceita nao gerou invalid platform church invitation';
  END IF;

  RAISE NOTICE 'CHECK_12_MEMBERSHIP_ACEITA_BLOQUEIA_REENVIO_OK';
END $$;

-- ============================================================================
-- 13. Teste: Limites, NULLs de Lease/Cooldown e Validacao Estrita de Payloads
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_invitation_id uuid := '00000000-0000-4000-8000-000000000300';
  v_new_digest bytea := decode(repeat('77', 32), 'hex');
  v_attempt_id uuid := '00000000-0000-4000-8000-000000000999';
  v_rej_count integer := 0;
BEGIN
  -- 1. NULLs de lease e cooldown na aquisicao inicial
  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(v_op_active, v_membership_id, v_invitation_id, null, 15);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid dispatch parameters' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(v_op_active, v_membership_id, v_invitation_id, 30, null);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid dispatch parameters' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  -- 2. NULLs de lease e cooldown no reenvio
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(v_op_active, v_church_id, v_membership_id, v_new_digest, now() + interval '2 days', null, 15);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid platform church invitation' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(v_op_active, v_church_id, v_membership_id, v_new_digest, now() + interval '2 days', 30, null);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid platform church invitation' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  -- 3. Limites de lease (< 15 e > 120)
  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(v_op_active, v_membership_id, v_invitation_id, 14, 15);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid dispatch parameters' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(v_op_active, v_membership_id, v_invitation_id, 121, 15);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid dispatch parameters' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  -- 4. Limites de cooldown (< 10 e > 300)
  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(v_op_active, v_membership_id, v_invitation_id, 30, 9);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid dispatch parameters' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  BEGIN
    PERFORM public.platform_acquire_initial_owner_invitation_dispatch(v_op_active, v_membership_id, v_invitation_id, 30, 301);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid dispatch parameters' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  -- 5. Proibir provider_message_id em resultado de falha
  BEGIN
    PERFORM public.platform_finalize_owner_invitation_dispatch(
      v_op_active, v_membership_id, v_attempt_id, 'confirmed_failure', 'msg_hack_123', 'bad_request'
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'provider_message_id not allowed for non-accepted status' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  -- 6. Rejeitar failure_reason fora da allowlist
  BEGIN
    PERFORM public.platform_finalize_owner_invitation_dispatch(
      v_op_active, v_membership_id, v_attempt_id, 'confirmed_failure', null, 'motivo_invalido_hacker'
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid failure reason' THEN v_rej_count := v_rej_count + 1; ELSE RAISE; END IF;
  END;

  IF v_rej_count <> 10 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: parametros invalidos/nulos nao foram todos rejeitados com erro especifico';
  END IF;

  RAISE NOTICE 'CHECK_13_PARAMETROS_INVALIDOS_E_NULLS_REJEITADOS_OK';
END $$;

-- ============================================================================
-- 14. Teste: Revalidacao de Expiracao do Novo Convite e Preservacao de Integridade
-- ============================================================================
DO $$
DECLARE
  v_op_active uuid := '00000000-0000-4000-8000-000000000001';
  v_membership_id uuid := '00000000-0000-4000-8000-000000000200';
  v_church_id uuid := '00000000-0000-4000-8000-000000000100';
  v_inv_before record;
  v_coord_before record;
  v_new_digest bytea := decode(repeat('88', 32), 'hex');
  v_rej boolean := false;
  v_inv_after record;
  v_coord_after record;
  v_count_inv_before integer;
BEGIN
  -- Libera cooldown para permitir a chamada
  UPDATE public.platform_church_owner_invitation_dispatches
  SET cooldown_until = clock_timestamp() - interval '1 second'
  WHERE membership_id = v_membership_id;

  -- Captura estado do convite vigente e da coordenacao antes da chamada
  SELECT * INTO v_coord_before
  FROM public.platform_church_owner_invitation_dispatches
  WHERE membership_id = v_membership_id;

  SELECT * INTO v_inv_before
  FROM public.church_team_invitations
  WHERE id = v_coord_before.active_invitation_id;

  SELECT count(*) INTO v_count_inv_before
  FROM public.church_team_invitations
  WHERE membership_id = v_membership_id;

  -- Chamada de reenvio com input_expires_at expirado (simulando expiracao
  -- decorrida durante a aquisicao de locks e avaliada antes de qualquer escrita):
  -- Deve ser rejeitada com 'invalid platform church invitation'
  BEGIN
    PERFORM public.platform_replace_church_owner_invitation_with_dispatch(
      v_op_active, v_church_id, v_membership_id, v_new_digest,
      clock_timestamp() - interval '1 second',
      30, 15
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'P0001' AND SQLERRM = 'invalid platform church invitation' THEN
      v_rej := true;
    ELSE
      RAISE;
    END IF;
  END;

  IF NOT v_rej THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: reenvio com convite expirado nao gerou invalid platform church invitation';
  END IF;

  -- 1. O convite anterior DEVE permanecer intacto (revoked_at inalterado, comparacao IS DISTINCT FROM)
  SELECT * INTO v_inv_after FROM public.church_team_invitations WHERE id = v_inv_before.id;
  IF v_inv_after.revoked_at IS DISTINCT FROM v_inv_before.revoked_at THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: convite anterior foi revogado indevidamente na expiracao do novo';
  END IF;

  -- 2. Nenhum novo convite foi inserido
  IF (SELECT count(*) FROM public.church_team_invitations WHERE membership_id = v_membership_id) <> v_count_inv_before THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: novo convite foi inserido apos rejeicao por expiracao';
  END IF;

  -- 3. Coordenacao DEVE permanecer intacta
  SELECT * INTO v_coord_after FROM public.platform_church_owner_invitation_dispatches WHERE membership_id = v_membership_id;
  IF v_coord_after.active_invitation_id <> v_coord_before.active_invitation_id
    OR v_coord_after.current_attempt_id <> v_coord_before.current_attempt_id
    OR v_coord_after.dispatch_status <> v_coord_before.dispatch_status
    OR v_coord_after.lease_expires_at IS DISTINCT FROM v_coord_before.lease_expires_at
    OR v_coord_after.cooldown_until IS DISTINCT FROM v_coord_before.cooldown_until
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'Falha: coordenacao foi alterada indevidamente na expiracao do novo convite';
  END IF;

  RAISE NOTICE 'CHECK_14_EXPIRACAO_PRE_ESCRITA_PRESERVA_CONVITE_E_COORDENACAO_OK';
END $$;

ROLLBACK;
