import subprocess
import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')

ROOT = "C:/Projetos/Meu-Chamado-Codex"
NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe"
CLI_PATH = os.path.join(ROOT, "node_modules", "supabase", "dist", "supabase.js")

def run_db_query(sql):
    tmp_file = os.path.join(ROOT, ".temp_homolog_query.sql")
    with open(tmp_file, "w", encoding="utf-8") as f:
        f.write(sql)
    try:
        proc = subprocess.run([
            NODE_BIN, CLI_PATH, 'db', 'query', '--linked', '--file', tmp_file, '--workdir', ROOT
        ], capture_output=True, text=True, encoding='utf-8')
        out = proc.stdout
        first_brace = out.find('{')
        if first_brace != -1:
            data = json.loads(out[first_brace:])
            if '_tag' in data and data['_tag'] == 'Error':
                raise Exception(f"SQL error: {data['error']['message']}")
            return data.get('rows', [])
        if proc.returncode != 0:
            raise Exception(f"CLI error: {proc.stderr} | {proc.stdout}")
        return []
    finally:
        if os.path.exists(tmp_file):
            os.unlink(tmp_file)

print("================================================================================")
print("   MEU CHAMADO — PACOTE 75.22: HOMOLOGAÇÃO FUNCIONAL REAL NO SUPABASE STAGING  ")
print("================================================================================\n")

TESTE_CHURCH_ID = "91b66075-0300-461f-a731-4f2f337f8332"
DANILO_AUTH_USER_ID = "6931e956-7967-4786-9860-a5dee6da0ee0"

test_results = []

def run_test(name, sql_block):
    print(f"Executando: {name} ...", end=" ", flush=True)
    try:
        run_db_query(sql_block)
        print("✓ PASS")
        test_results.append((name, True, "Executado com sucesso"))
    except Exception as err:
        print("✗ FAIL")
        print(f"   Detalhe do erro: {err}")
        test_results.append((name, False, str(err)))

# ------------------------------------------------------------------------------
# TESTE 1: RPC legada create_manual_next_step (8 parâmetros) continua operacional
# ------------------------------------------------------------------------------
test1_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_synth_person_id uuid;
  v_step_id uuid;
  v_step_record record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 1 Legado', 'synth1@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  SELECT next_step_id INTO v_step_id
  FROM public.create_manual_next_step(
    v_synth_person_id,
    'Ação via RPC Legada 8 Params',
    gen_random_uuid(),
    'Descrição teste legado',
    'Motivo pastoral teste',
    'high',
    now() + interval '2 days',
    NULL
  );

  SELECT * INTO v_step_record FROM public.next_steps WHERE id = v_step_id;

  IF v_step_record.title <> 'Ação via RPC Legada 8 Params' THEN
    RAISE EXCEPTION 'Título não corresponde';
  END IF;
  IF v_step_record.status <> 'pending' THEN
    RAISE EXCEPTION 'Status deveria ser pending';
  END IF;
  IF v_step_record.milestone_id IS NOT NULL THEN
    RAISE EXCEPTION 'milestone_id deveria ser null para ação geral';
  END IF;

  DELETE FROM public.next_steps WHERE id = v_step_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
END $$;
"""
run_test("1. RPC antiga create_manual_next_step (8 params) operacional para Android v8", test1_sql)

# ------------------------------------------------------------------------------
# TESTE 2: RPC v2 create_manual_next_step_v2 cria ação com vínculo correto
# ------------------------------------------------------------------------------
test2_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_synth_person_id uuid;
  v_step_id uuid;
  v_milestone_id uuid;
  v_step_record record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  SELECT jm.id INTO v_milestone_id
  FROM public.journey_milestones jm
  JOIN public.journey_models jmod ON jmod.id = jm.journey_model_id
  WHERE jmod.church_id = v_church_id AND jm.position = 1
  LIMIT 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 2 V2', 'synth2@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  SELECT next_step_id INTO v_step_id
  FROM public.create_manual_next_step_v2(
    v_synth_person_id,
    'Ação via RPC v2 com Marco',
    gen_random_uuid(),
    'Descrição teste v2',
    'Motivo pastoral v2',
    'medium',
    now() + interval '3 days',
    NULL,
    v_milestone_id,
    'first_contact'
  );

  SELECT * INTO v_step_record FROM public.next_steps WHERE id = v_step_id;

  IF v_step_record.milestone_id <> v_milestone_id THEN
    RAISE EXCEPTION 'milestone_id não corresponde ao informado';
  END IF;

  DELETE FROM public.next_steps WHERE id = v_step_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
END $$;
"""
run_test("2. RPC v2 create_manual_next_step_v2 vincula marco atomicamente", test2_sql)

# ------------------------------------------------------------------------------
# TESTE 3: Ações gerais NÃO herdam indevidamente o marco Serviço (ou atual)
# ------------------------------------------------------------------------------
test3_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_service_milestone_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_step_id uuid;
  v_step_record record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_service_milestone_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND internal_key = 'service' LIMIT 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 3 Heranca', 'synth3@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, current_milestone_id, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', v_service_milestone_id, 50.00)
  RETURNING id INTO v_synth_journey_id;

  SELECT next_step_id INTO v_step_id
  FROM public.create_manual_next_step_v2(
    v_synth_person_id,
    'Ação Geral Sem Herança',
    gen_random_uuid(),
    NULL, NULL, 'medium', NULL, NULL,
    NULL, NULL
  );

  SELECT * INTO v_step_record FROM public.next_steps WHERE id = v_step_id;

  IF v_step_record.milestone_id IS NOT NULL THEN
    RAISE EXCEPTION 'TESTE 3 FALHOU: Ação geral herdou indevidamente o milestone_id: %', v_step_record.milestone_id;
  END IF;

  DELETE FROM public.next_steps WHERE id = v_step_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
END $$;
"""
run_test("3. Ações gerais não herdam indevidamente o marco Serviço (ou atual)", test3_sql)

# ------------------------------------------------------------------------------
# TESTE 4: Bloqueio de Usuários sem Permissão (RBAC)
# ------------------------------------------------------------------------------
test4_sql = f"""
DO $$
DECLARE
  v_unauth_user_id uuid := gen_random_uuid();
  v_caught boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_unauth_user_id::text, true);

  BEGIN
    PERFORM public.create_manual_next_step(
      '9c9aa311-4612-4186-899b-8321857f0f05'::uuid,
      'Tentativa Não Autorizada',
      gen_random_uuid(),
      NULL, NULL, 'medium', NULL, NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;

  IF NOT v_caught THEN
    RAISE EXCEPTION 'TESTE 4 FALHOU: Usuário não autorizado conseguiu criar próximo passo!';
  END IF;
END $$;
"""
run_test("4. Usuários sem permissão pastoral são bloqueados (RBAC)", test4_sql)

# ------------------------------------------------------------------------------
# TESTE 5: Isolamento Multi-tenant entre Congregações
# ------------------------------------------------------------------------------
test5_sql = f"""
DO $$
DECLARE
  v_other_church_id uuid := gen_random_uuid();
  v_synth_other_person_id uuid;
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_caught boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  INSERT INTO public.churches (id, name, small_group_term, status, settings)
  VALUES (v_other_church_id, 'Outra Igreja Isolada', 'Life', 'active', '{{}}'::jsonb)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.people (id, church_id, full_name, email, situation)
  VALUES (gen_random_uuid(), v_other_church_id, 'Pessoa Outra Igreja', 'outra@igreja.app', 'active')
  RETURNING id INTO v_synth_other_person_id;

  BEGIN
    PERFORM public.create_manual_next_step(
      v_synth_other_person_id,
      'Ataque Cross-Tenant',
      gen_random_uuid(),
      NULL, NULL, 'medium', NULL, NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;

  DELETE FROM public.people WHERE id = v_synth_other_person_id;
  DELETE FROM public.churches WHERE id = v_other_church_id;

  IF NOT v_caught THEN
    RAISE EXCEPTION 'TESTE 5 FALHOU: Pastor da Igreja A acessou dados da Igreja B!';
  END IF;
END $$;
"""
run_test("5. Isolamento estrito multi-tenant entre igrejas", test5_sql)

# ------------------------------------------------------------------------------
# TESTE 6: Regra P0 - Teste de Dons NÃO pode ser iniciado ou concluído manualmente
# ------------------------------------------------------------------------------
test6_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_gifts_milestone_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_start_caught boolean := false;
  v_complete_caught boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_gifts_milestone_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND internal_key = 'spiritual_gifts_test' LIMIT 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 6 P0', 'synth6@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  BEGIN
    PERFORM public.start_journey_milestone(v_synth_journey_id, v_gifts_milestone_id);
  EXCEPTION WHEN OTHERS THEN
    v_start_caught := true;
  END;

  BEGIN
    PERFORM public.complete_journey_milestone(v_synth_journey_id, v_gifts_milestone_id);
  EXCEPTION WHEN OTHERS THEN
    v_complete_caught := true;
  END;

  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;

  IF NOT v_start_caught THEN
    RAISE EXCEPTION 'TESTE 6 FALHOU: start_journey_milestone permitiu iniciar Teste de Dons manualmente!';
  END IF;
  IF NOT v_complete_caught THEN
    RAISE EXCEPTION 'TESTE 6 FALHOU: complete_journey_milestone permitiu concluir Teste de Dons manualmente!';
  END IF;
END $$;
"""
run_test("6. Bloqueio no backend contra início e conclusão manual do Teste de Dons (Regra P0)", test6_sql)

# ------------------------------------------------------------------------------
# TESTE 7: Teste Parcial (<90 respostas) NÃO conclui o marco
# ------------------------------------------------------------------------------
test7_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_gifts_milestone_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_synth_part_id uuid;
  v_synth_res_id uuid;
  v_sync_res record;
  v_milestone_status text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_gifts_milestone_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND internal_key = 'spiritual_gifts_test' LIMIT 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 7 Parcial', 'synth7@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  INSERT INTO public.participants (church_id, person_id, name, whatsapp, email, public_access_token, completed_at)
  VALUES (v_church_id, v_synth_person_id, 'Sintetico Teste 7', '11999999999', 'synth7@teste.app', gen_random_uuid(), now())
  RETURNING id INTO v_synth_part_id;

  -- Apenas 3 respostas (incompleto)
  INSERT INTO public.results (church_id, person_id, participant_id, answers, scores, top_gifts)
  VALUES (
    v_church_id, v_synth_person_id, v_synth_part_id,
    '{{"1": 2, "2": 3, "3": 1}}'::jsonb,
    '{{"profecia": 80}}'::jsonb,
    '["profecia"]'::jsonb
  )
  RETURNING id INTO v_synth_res_id;

  -- sync deve retornar not_found e NÃO concluir o marco
  SELECT * INTO v_sync_res
  FROM public.sync_spiritual_gifts_journey_milestone(v_synth_person_id, v_church_id, v_synth_res_id);

  SELECT status INTO v_milestone_status
  FROM public.person_journey_milestones
  WHERE person_journey_id = v_synth_journey_id AND milestone_id = v_gifts_milestone_id;

  DELETE FROM public.results WHERE id = v_synth_res_id;
  DELETE FROM public.participants WHERE id = v_synth_part_id;
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;

  IF v_sync_res.success IS TRUE OR v_sync_res.status <> 'not_found' THEN
    RAISE EXCEPTION 'TESTE 7 FALHOU: sync aceitou resultado parcial com 3 respostas! status=%', v_sync_res.status;
  END IF;
  IF v_milestone_status = 'completed' THEN
    RAISE EXCEPTION 'TESTE 7 FALHOU: marco foi indevidamente concluído para resultado parcial!';
  END IF;
END $$;
"""
run_test("7. Teste parcial com menos de 90 respostas não conclui o marco", test7_sql)

# ------------------------------------------------------------------------------
# TESTE 8: Resultado Inexistente NÃO conclui o marco
# ------------------------------------------------------------------------------
test8_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_synth_person_id uuid;
  v_sync_res record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 8 Vazio', 'synth8@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  SELECT * INTO v_sync_res
  FROM public.sync_spiritual_gifts_journey_milestone(v_synth_person_id, v_church_id, gen_random_uuid());

  DELETE FROM public.people WHERE id = v_synth_person_id;

  IF v_sync_res.success IS TRUE OR v_sync_res.status <> 'not_found' THEN
    RAISE EXCEPTION 'TESTE 8 FALHOU: sync aceitou result_id inexistente! status=%', v_sync_res.status;
  END IF;
END $$;
"""
run_test("8. Resultado inexistente é rejeitado sem alterar jornada", test8_sql)

# ------------------------------------------------------------------------------
# TESTE 9: Fluxo Oficial Integral (90 respostas válidas) conclui o marco e recalcula progresso
# ------------------------------------------------------------------------------
test9_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_gifts_milestone_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_synth_part_id uuid;
  v_synth_res_id uuid;
  v_answers jsonb;
  v_scores jsonb;
  v_top_gifts jsonb;
  v_sync_res record;
  v_pjm_status text;
  v_pjm_source text;
  v_progress numeric;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_gifts_milestone_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND internal_key = 'spiritual_gifts_test' LIMIT 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 9 Oficial', 'synth9@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  INSERT INTO public.participants (church_id, person_id, name, whatsapp, email, public_access_token, completed_at)
  VALUES (v_church_id, v_synth_person_id, 'Sintetico Teste 9', '11999999999', 'synth9@teste.app', gen_random_uuid(), now())
  RETURNING id INTO v_synth_part_id;

  SELECT jsonb_object_agg(i::text, 3) INTO v_answers FROM generate_series(1, 90) i;
  SELECT jsonb_object_agg('cat_' || i::text, 85) INTO v_scores FROM generate_series(1, 18) i;
  SELECT jsonb_agg(jsonb_build_object('name', 'Dom ' || i::text, 'score', 85)) INTO v_top_gifts FROM generate_series(1, 18) i;

  INSERT INTO public.results (church_id, person_id, participant_id, answers, scores, top_gifts)
  VALUES (v_church_id, v_synth_person_id, v_synth_part_id, v_answers, v_scores, v_top_gifts)
  RETURNING id INTO v_synth_res_id;

  SELECT * INTO v_sync_res
  FROM public.sync_spiritual_gifts_journey_milestone(v_synth_person_id, v_church_id, v_synth_res_id);

  SELECT status, completion_source INTO v_pjm_status, v_pjm_source
  FROM public.person_journey_milestones
  WHERE person_journey_id = v_synth_journey_id AND milestone_id = v_gifts_milestone_id;

  SELECT progress_percent INTO v_progress
  FROM public.person_journeys WHERE id = v_synth_journey_id;

  IF v_sync_res.success IS NOT TRUE OR v_sync_res.status <> 'completed' THEN
    RAISE EXCEPTION 'TESTE 9 FALHOU: sync não completou com sucesso! status=%', v_sync_res.status;
  END IF;
  IF v_pjm_status <> 'completed' THEN
    RAISE EXCEPTION 'TESTE 9 FALHOU: status do marco deveria ser completed, foi %', v_pjm_status;
  END IF;
  IF v_pjm_source <> 'module' THEN
    RAISE EXCEPTION 'TESTE 9 FALHOU: completion_source deveria ser module, foi %', v_pjm_source;
  END IF;
  IF v_progress <= 0 THEN
    RAISE EXCEPTION 'TESTE 9 FALHOU: progresso deveria ser recalculado acima de 0, foi %', v_progress;
  END IF;

  DELETE FROM public.journey_events WHERE person_id = v_synth_person_id;
  DELETE FROM public.results WHERE id = v_synth_res_id;
  DELETE FROM public.participants WHERE id = v_synth_part_id;
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
END $$;
"""
run_test("9. Questionário integral (90 respostas) conclui automaticamente o marco e recalcula progresso", test9_sql)

# ------------------------------------------------------------------------------
# TESTE 10: Idempotência - Repetição não gera eventos duplicados
# ------------------------------------------------------------------------------
test10_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_gifts_milestone_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_synth_part_id uuid;
  v_synth_res_id uuid;
  v_answers jsonb;
  v_scores jsonb;
  v_top_gifts jsonb;
  v_event_count integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_gifts_milestone_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND internal_key = 'spiritual_gifts_test' LIMIT 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 10 Idemp', 'synth10@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  INSERT INTO public.participants (church_id, person_id, name, whatsapp, email, public_access_token, completed_at)
  VALUES (v_church_id, v_synth_person_id, 'Sintetico Teste 10', '11999999999', 'synth10@teste.app', gen_random_uuid(), now())
  RETURNING id INTO v_synth_part_id;

  SELECT jsonb_object_agg(i::text, 2) INTO v_answers FROM generate_series(1, 90) i;
  SELECT jsonb_object_agg('cat_' || i::text, 70) INTO v_scores FROM generate_series(1, 18) i;
  SELECT jsonb_agg(jsonb_build_object('name', 'Dom ' || i::text, 'score', 70)) INTO v_top_gifts FROM generate_series(1, 18) i;

  INSERT INTO public.results (church_id, person_id, participant_id, answers, scores, top_gifts)
  VALUES (v_church_id, v_synth_person_id, v_synth_part_id, v_answers, v_scores, v_top_gifts)
  RETURNING id INTO v_synth_res_id;

  -- 1ª execução
  PERFORM public.sync_spiritual_gifts_journey_milestone(v_synth_person_id, v_church_id, v_synth_res_id);
  -- 2ª execução (repetição com mesmo resultado)
  PERFORM public.sync_spiritual_gifts_journey_milestone(v_synth_person_id, v_church_id, v_synth_res_id);

  SELECT count(*) INTO v_event_count
  FROM public.journey_events WHERE person_id = v_synth_person_id;

  IF v_event_count > 1 THEN
    RAISE EXCEPTION 'TESTE 10 FALHOU: Repetição gerou % eventos, esperado no máximo 1!', v_event_count;
  END IF;

  DELETE FROM public.journey_events WHERE person_id = v_synth_person_id;
  DELETE FROM public.results WHERE id = v_synth_res_id;
  DELETE FROM public.participants WHERE id = v_synth_part_id;
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
END $$;
"""
run_test("10. Idempotência estrita: repetição não duplica eventos na timeline", test10_sql)

# ------------------------------------------------------------------------------
# TESTE 11: Revisão Pastoral Supervisionada (RPC review_journey_milestone_completion)
# ------------------------------------------------------------------------------
test11_sql = f"""
DO $$
DECLARE
  v_church_id uuid := '{TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '{DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_milestone_1_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_rev_res record;
  v_short_caught boolean := false;
  v_status_after text;
  v_progress_after numeric;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);

  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_milestone_1_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND position = 1 LIMIT 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Sintetico Teste 11 Revisao', 'synth11@teste.app', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 10.00)
  RETURNING id INTO v_synth_journey_id;

  -- Marco completado
  INSERT INTO public.person_journey_milestones (person_journey_id, milestone_id, status, completed_at, completion_source)
  VALUES (v_synth_journey_id, v_milestone_1_id, 'completed', now(), 'manual');

  -- Tentativa com justificativa curta (< 5 chars)
  BEGIN
    PERFORM public.review_journey_milestone_completion(v_synth_journey_id, v_milestone_1_id, 'abc');
  EXCEPTION WHEN OTHERS THEN
    v_short_caught := true;
  END;

  IF NOT v_short_caught THEN
    RAISE EXCEPTION 'TESTE 11 FALHOU: Justificativa curta (< 5 chars) foi aceita!';
  END IF;

  -- Revisão pastoral com justificativa válida
  SELECT * INTO v_rev_res
  FROM public.review_journey_milestone_completion(
    v_synth_journey_id,
    v_milestone_1_id,
    'Revisão autorizada pelo pastor: membro solicitou repassar módulo de integração.'
  );

  SELECT status INTO v_status_after
  FROM public.person_journey_milestones
  WHERE person_journey_id = v_synth_journey_id AND milestone_id = v_milestone_1_id;

  SELECT progress_percent INTO v_progress_after
  FROM public.person_journeys WHERE id = v_synth_journey_id;

  IF v_status_after <> 'in_progress' THEN
    RAISE EXCEPTION 'TESTE 11 FALHOU: status do marco deveria ter voltado para in_progress, foi %', v_status_after;
  END IF;
  IF v_progress_after <> 0.00 THEN
    RAISE EXCEPTION 'TESTE 11 FALHOU: progresso recalculado deveria ser 0.00, foi %', v_progress_after;
  END IF;

  DELETE FROM public.journey_events WHERE person_id = v_synth_person_id;
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
END $$;
"""
run_test("11. Revisão pastoral supervisionada exige justificativa e reabre marco com recálculo", test11_sql)

print("\n================================================================================")
print("                           RESUMO DOS TESTES EM STAGING                         ")
print("================================================================================\n")
all_passed = all(t[1] for t in test_results)
passed_count = sum(1 for t in test_results if t[1])
total_count = len(test_results)

for name, passed, detail in test_results:
    mark = "✓ PASS" if passed else "✗ FAIL"
    print(f"[{mark}] {name}")

print(f"\nTotal: {passed_count}/{total_count} aprovados.")
if all_passed:
    print("\n✓ HOMOLOGAÇÃO FUNCIONAL 100% APROVADA NO SUPABASE STAGING!")
else:
    print("\n✗ ALGUNS TESTES FALHARAM. VERIFIQUE OS LOGS ACIMA.")
    sys.exit(1)
