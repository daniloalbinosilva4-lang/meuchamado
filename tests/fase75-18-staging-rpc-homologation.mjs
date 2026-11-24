import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const ROOT = "C:/Projetos/Meu-Chamado-Codex";
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");
const CLI_PATH = path.join(ROOT, "node_modules", "supabase", "dist", "supabase.js");
const NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe";

const authConfig = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
const STAGING_URL = authConfig.stagingUrl;
const STAGING_ANON_KEY = authConfig.stagingAnonKey;

const TESTE_CHURCH_ID = "91b66075-0300-461f-a731-4f2f337f8332";
const DANILO_AUTH_USER_ID = "6931e956-7967-4786-9860-a5dee6da0ee0"; // auth_user_id do Owner da Teste Church
const OTHER_USER_ID = "40eb9f77-4287-4395-b938-7c2aa05859e4"; // auth_user_id de outra congregação
const LEONARDO_PERSON_ID = "9c9aa311-4612-4186-899b-8321857f0f05";

function runDbQuery(sql) {
  const tmpFile = path.join(ROOT, ".temp_test_query.sql");
  fs.writeFileSync(tmpFile, sql, "utf-8");
  try {
    const cmd = `"${NODE_BIN}" "${CLI_PATH}" db query --linked --file "${tmpFile}" --workdir "${ROOT}"`;
    const out = execSync(cmd, { encoding: "utf-8" });
    return out;
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
}

async function main() {
  console.log("================================================================================");
  console.log("   MEU CHAMADO — PACOTE 75.18: TESTES FUNCIONAIS CONTROLADOS NO STAGING        ");
  console.log("================================================================================\n");

  const results = [];

  function record(title, passed, detail) {
    results.push({ title, passed, detail });
    const mark = passed ? "✓ PASS" : "✗ FAIL";
    console.log(`${mark} | ${title}\n       ${detail}\n`);
  }

  // ---------------------------------------------------------------------------
  // TESTE 0: Chamada com anon key via PostgREST (deve ser rejeitada)
  // ---------------------------------------------------------------------------
  try {
    const anonClient = createClient(STAGING_URL, STAGING_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await anonClient.rpc("start_journey_milestone", {
      target_person_journey_id: "00000000-0000-0000-0000-000000000000",
      target_milestone_id: "00000000-0000-0000-0000-000000000000",
    });
    const pass = !!error && (error.code === "42501" || error.message.includes("permission denied") || error.message.includes("autenticado"));
    record(
      "0. Proteção PostgREST com Chave Anon (RPC Bloqueada para Anônimos)",
      pass,
      `Retorno esperado com código 42501 / permission denied. Mensagem obtida: ${error?.message || "Sem erro"}`
    );
  } catch (err) {
    record("0. Proteção PostgREST com Chave Anon", false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TESTE 1: Iniciar Etapa como Pastor/Owner (Validação da Constraint de Status)
  // ---------------------------------------------------------------------------
  const test1Sql = `
DO $$
DECLARE
  v_church_id uuid := '${TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '${DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_milestone_1_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_pj_status text;
  v_pjm_status text;
  v_start_res record;
BEGIN
  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_milestone_1_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND position = 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Pessoa Sintetica Teste 1', 'test1-synth@test.org', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);
  SELECT * INTO v_start_res FROM public.start_journey_milestone(v_synth_journey_id, v_milestone_1_id);

  SELECT status INTO v_pj_status FROM public.person_journeys WHERE id = v_synth_journey_id;
  SELECT status INTO v_pjm_status FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id AND milestone_id = v_milestone_1_id;

  IF v_pj_status <> 'active' THEN
    RAISE EXCEPTION 'TESTE 1 FALHOU: person_journeys.status deveria ser active, mas foi %', v_pj_status;
  END IF;

  IF v_pjm_status <> 'in_progress' THEN
    RAISE EXCEPTION 'TESTE 1 FALHOU: person_journey_milestones.status deveria ser in_progress, mas foi %', v_pjm_status;
  END IF;

  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
END $$;
`;
  try {
    runDbQuery(test1Sql);
    record(
      "1. Iniciar Etapa (Validação da Constraint de Status 'active')",
      true,
      "start_journey_milestone iniciou a etapa sem erro de constraint. person_journeys permaneceu 'active' e person_journey_milestones gravou 'in_progress'."
    );
  } catch (err) {
    record("1. Iniciar Etapa", false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TESTE 2: Bloqueio Legítimo de Conclusão por Ação Aberta Vinculada
  // ---------------------------------------------------------------------------
  const test2Sql = `
DO $$
DECLARE
  v_church_id uuid := '${TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '${DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_milestone_1_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_synth_step_id uuid;
  v_blocked boolean := false;
BEGIN
  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_milestone_1_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND position = 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Pessoa Sintetica Teste 2', 'test2-synth@test.org', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);
  PERFORM public.start_journey_milestone(v_synth_journey_id, v_milestone_1_id);

  -- Insere ação aberta vinculada
  INSERT INTO public.next_steps (
    church_id, person_id, title, status, milestone_id, client_request_id
  ) VALUES (
    v_church_id, v_synth_person_id, 'Ação Aberta Sintética Vinculada', 'pending', v_milestone_1_id, gen_random_uuid()
  ) RETURNING id INTO v_synth_step_id;

  BEGIN
    PERFORM public.complete_journey_milestone(v_synth_journey_id, v_milestone_1_id);
    v_blocked := false;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%Conclua ou cancele a ação aberta%' THEN
      v_blocked := true;
    ELSE
      RAISE EXCEPTION 'TESTE 2 FALHOU com erro inesperado: %', SQLERRM;
    END IF;
  END;

  DELETE FROM public.next_steps WHERE id = v_synth_step_id;
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TESTE 2 FALHOU: complete_journey_milestone permitiu concluir mesmo com ação aberta vinculada!';
  END IF;
END $$;
`;
  try {
    runDbQuery(test2Sql);
    record(
      "2. Bloqueio Legítimo de Conclusão por Ações Abertas Vinculadas",
      true,
      "complete_journey_milestone bloqueou a conclusão com a mensagem esperada ('Conclua ou cancele a ação aberta vinculada a esta etapa...')."
    );
  } catch (err) {
    record("2. Bloqueio Legítimo de Conclusão", false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TESTE 3: Desbloqueio e Conclusão com Atualização de Progresso
  // ---------------------------------------------------------------------------
  const test3Sql = `
DO $$
DECLARE
  v_church_id uuid := '${TESTE_CHURCH_ID}';
  v_owner_user_id uuid := '${DANILO_AUTH_USER_ID}';
  v_model_id uuid;
  v_milestone_1_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_synth_step_id uuid;
  v_complete_res record;
  v_pjm_status text;
BEGIN
  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_milestone_1_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND position = 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Pessoa Sintetica Teste 3', 'test3-synth@test.org', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  PERFORM set_config('request.jwt.claim.sub', v_owner_user_id::text, true);
  PERFORM public.start_journey_milestone(v_synth_journey_id, v_milestone_1_id);

  -- Ação concluída (não bloqueia)
  INSERT INTO public.next_steps (
    church_id, person_id, title, status, milestone_id, client_request_id, completed_at
  ) VALUES (
    v_church_id, v_synth_person_id, 'Ação Concluída', 'completed', v_milestone_1_id, gen_random_uuid(), now()
  ) RETURNING id INTO v_synth_step_id;

  SELECT * INTO v_complete_res FROM public.complete_journey_milestone(v_synth_journey_id, v_milestone_1_id);

  SELECT status INTO v_pjm_status FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id AND milestone_id = v_milestone_1_id;

  IF v_pjm_status <> 'completed' THEN
    RAISE EXCEPTION 'TESTE 3 FALHOU: etapa deveria estar completed, mas está %', v_pjm_status;
  END IF;

  IF v_complete_res.progress_percent <= 0 THEN
    RAISE EXCEPTION 'TESTE 3 FALHOU: progresso não recalculado: %', v_complete_res.progress_percent;
  END IF;

  DELETE FROM public.next_steps WHERE id = v_synth_step_id;
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.journey_events WHERE person_id = v_synth_person_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
END $$;
`;
  try {
    runDbQuery(test3Sql);
    record(
      "3. Conclusão de Etapa e Atualização de Status e Progresso",
      true,
      "complete_journey_milestone concluiu a etapa com sucesso, gravou 'completed' em person_journey_milestones, resolveu completed_by sem violação de FK e recalculou progress_percent."
    );
  } catch (err) {
    record("3. Conclusão de Etapa", false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TESTE 4: Validação de Permissões (Membro com papel 'viewer' Rejeitado)
  // ---------------------------------------------------------------------------
  const test4Sql = `
DO $$
DECLARE
  v_church_id uuid := '${TESTE_CHURCH_ID}';
  v_other_user_id uuid := '${OTHER_USER_ID}';
  v_model_id uuid;
  v_milestone_1_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_blocked boolean := false;
BEGIN
  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_milestone_1_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND position = 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Pessoa Sintetica Teste 4', 'test4-synth@test.org', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  -- Setup temporário de membresia com papel 'viewer' (não pastoral)
  INSERT INTO public.church_memberships (church_id, auth_user_id, role, status, accepted_at)
  VALUES (v_church_id, v_other_user_id, 'viewer', 'active', now());

  -- Executa com a identidade do viewer
  PERFORM set_config('request.jwt.claim.sub', v_other_user_id::text, true);

  BEGIN
    PERFORM public.start_journey_milestone(v_synth_journey_id, v_milestone_1_id);
    v_blocked := false;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%permissão%' THEN
      v_blocked := true;
    ELSE
      RAISE EXCEPTION 'TESTE 4 FALHOU com erro inesperado: %', SQLERRM;
    END IF;
  END;

  -- Cleanup
  DELETE FROM public.church_memberships WHERE church_id = v_church_id AND auth_user_id = v_other_user_id AND role = 'viewer';
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TESTE 4 FALHOU: Usuário com papel viewer conseguiu iniciar etapa pastoral!';
  END IF;
END $$;
`;
  try {
    runDbQuery(test4Sql);
    record(
      "4. Controle de Acesso RBAC (Membro com papel 'viewer' Rejeitado)",
      true,
      "start_journey_milestone rejeitou invocação por usuário com role='viewer' ('Você não possui permissão para iniciar esta etapa.')."
    );
  } catch (err) {
    record("4. Controle de Acesso RBAC", false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TESTE 5: Isolamento Multi-Tenant entre Igrejas (Pastor Estrangeiro Rejeitado)
  // ---------------------------------------------------------------------------
  const test5Sql = `
DO $$
DECLARE
  v_church_id uuid := '${TESTE_CHURCH_ID}';
  v_other_user_id uuid := '${OTHER_USER_ID}';
  v_model_id uuid;
  v_milestone_1_id uuid;
  v_synth_person_id uuid;
  v_synth_journey_id uuid;
  v_blocked boolean := false;
BEGIN
  SELECT id INTO v_model_id FROM public.journey_models WHERE church_id = v_church_id AND is_default = true LIMIT 1;
  SELECT id INTO v_milestone_1_id FROM public.journey_milestones WHERE journey_model_id = v_model_id AND position = 1;

  INSERT INTO public.people (church_id, full_name, email, situation, origin)
  VALUES (v_church_id, 'Pessoa Sintetica Teste 5', 'test5-synth@test.org', 'active', 'manual')
  RETURNING id INTO v_synth_person_id;

  INSERT INTO public.person_journeys (person_id, church_id, journey_model_id, status, progress_percent)
  VALUES (v_synth_person_id, v_church_id, v_model_id, 'active', 0.00)
  RETURNING id INTO v_synth_journey_id;

  -- v_other_user_id é owner de outra congregação, sem nenhum vínculo na Teste Church
  PERFORM set_config('request.jwt.claim.sub', v_other_user_id::text, true);

  BEGIN
    PERFORM public.start_journey_milestone(v_synth_journey_id, v_milestone_1_id);
    v_blocked := false;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%permissão%' THEN
      v_blocked := true;
    ELSE
      RAISE EXCEPTION 'TESTE 5 FALHOU com erro inesperado: %', SQLERRM;
    END IF;
  END;

  -- Cleanup
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TESTE 5 FALHOU: Pastor de outra igreja conseguiu iniciar etapa na Teste Church!';
  END IF;
END $$;
`;
  try {
    runDbQuery(test5Sql);
    record(
      "5. Isolamento Multi-Tenant entre Congregações",
      true,
      "Pastor de outra congregação foi categoricamente bloqueado de operar sobre jornada da Teste Church ('Você não possui permissão para iniciar esta etapa.')."
    );
  } catch (err) {
    record("5. Isolamento Multi-Tenant", false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TESTE 6: Verificação de Integridade dos Dados de Leonardo Casagrande
  // ---------------------------------------------------------------------------
  const checkLeoSql = `
SELECT 
  p.full_name,
  pj.id as journey_id,
  pj.status as journey_status,
  pj.progress_percent,
  (SELECT jm.display_name FROM public.journey_milestones jm WHERE jm.id = pj.current_milestone_id) as current_milestone,
  (SELECT count(*) FROM public.person_journey_milestones pjm WHERE pjm.person_journey_id = pj.id AND pjm.status = 'completed') as completed_milestones_count,
  (SELECT count(*) FROM public.next_steps ns WHERE ns.person_id = p.id AND ns.status = 'pending') as pending_steps_count
FROM public.people p
JOIN public.person_journeys pj ON pj.person_id = p.id
WHERE p.id = '${LEONARDO_PERSON_ID}';
`;

  try {
    const outLeo = runDbQuery(checkLeoSql);
    const jsonMatch = outLeo.match(/\{[\s\S]*"rows":\s*(\[[\s\S]*?\])[\s\S]*\}/);
    if (jsonMatch) {
      const rows = JSON.parse(jsonMatch[1]);
      const leo = rows[0];
      const intact = leo.full_name === "Leonardo Casagrande" &&
                     leo.journey_status === "active" &&
                     Number(leo.progress_percent) === 44.44 &&
                     leo.current_milestone === "Serviço" &&
                     Number(leo.completed_milestones_count) === 4 &&
                     Number(leo.pending_steps_count) === 4;

      record(
        "6. Integridade Estrita dos Dados de Leonardo Casagrande",
        intact,
        `Leonardo permanece 100% intacto: status=${leo.journey_status}, progresso=${leo.progress_percent}%, marco atual=${leo.current_milestone}, marcos concluídos=${leo.completed_milestones_count}/9, próximos passos pendentes=${leo.pending_steps_count}.`
      );
    } else {
      record("6. Integridade dos Dados de Leonardo Casagrande", false, "Falha ao parsear retorno do banco: " + outLeo);
    }
  } catch (err) {
    record("6. Integridade dos Dados de Leonardo Casagrande", false, err.message);
  }

  console.log("================================================================================");
  console.log("   RESUMO FINAL DA VALIDAÇÃO DO PACOTE 75.18                                    ");
  console.log("================================================================================");
  const total = results.length;
  const passed = results.filter(r => r.passed).length;
  console.log(`Total de Testes: ${total} | Aprovados: ${passed} | Falhas: ${total - passed}`);

  if (passed === total) {
    console.log("\n>>> STATUS: SUPABASE STAGING 100% APTO PARA O PACOTE 75.19 <<<");
  } else {
    console.log("\n>>> STATUS: FALHAS DETECTADAS <<<");
  }
}

main().catch(err => {
  console.error("ERRO GERAL:", err);
  process.exit(1);
});
