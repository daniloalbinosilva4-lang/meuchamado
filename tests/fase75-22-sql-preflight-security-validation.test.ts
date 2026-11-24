import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = "C:\\Projetos\\Meu-Chamado-Codex";
const PROPOSED_DIR = path.join(ROOT, "supabase", "proposed_rpc");
const ROLLBACK_DIR = path.join(ROOT, "supabase", "rollback");

test("PACOTE 75.22 — Validação Estrita dos 5 Scripts SQL e Rollbacks", async (t) => {
  const s1 = fs.readFileSync(path.join(PROPOSED_DIR, "202610270001_review_milestone_completion.sql"), "utf-8");
  const r1 = fs.readFileSync(path.join(ROLLBACK_DIR, "202610270001_review_milestone_completion_rollback.sql"), "utf-8");

  const s2 = fs.readFileSync(path.join(PROPOSED_DIR, "202610270002_create_manual_next_step_with_milestone.sql"), "utf-8");
  const r2 = fs.readFileSync(path.join(ROLLBACK_DIR, "202610270002_create_manual_next_step_with_milestone_rollback.sql"), "utf-8");

  const s3 = fs.readFileSync(path.join(PROPOSED_DIR, "202610270003_protect_spiritual_gifts_milestone_lifecycle.sql"), "utf-8");
  const r3 = fs.readFileSync(path.join(ROLLBACK_DIR, "202610270003_protect_spiritual_gifts_milestone_lifecycle_rollback.sql"), "utf-8");

  const s4 = fs.readFileSync(path.join(PROPOSED_DIR, "202610270004_auto_complete_gifts_milestone_on_finish.sql"), "utf-8");
  const r4 = fs.readFileSync(path.join(ROLLBACK_DIR, "202610270004_auto_complete_gifts_milestone_on_finish_rollback.sql"), "utf-8");

  const s5 = fs.readFileSync(path.join(PROPOSED_DIR, "202610270005_regularize_leonardo_gifts_milestone.sql"), "utf-8");
  const r5 = fs.readFileSync(path.join(ROLLBACK_DIR, "202610270005_regularize_leonardo_gifts_milestone_rollback.sql"), "utf-8");

  await t.test("Script 0001: review_journey_milestone_completion", () => {
    assert.ok(s1.includes("BEGIN;"), "Script 0001 deve iniciar com BEGIN;");
    assert.ok(s1.includes("COMMIT;"), "Script 0001 deve finalizar com COMMIT;");
    assert.ok(s1.includes("SECURITY DEFINER"), "Script 0001 deve ser SECURITY DEFINER");
    assert.ok(s1.includes('SET "search_path" TO public, pg_temp'), "Script 0001 deve definir search_path seguro");
    assert.ok(s1.includes("array['owner', 'administrator', 'pastor']"), "Apenas liderança sênior pode revisar");
    assert.ok(s1.includes("length(clean_reason) < 5"), "Justificativa obrigatória mínima de 5 caracteres");
    assert.ok(s1.includes("for update"), "Trava atômica na jornada");
    assert.ok(s1.includes("for update of pjm"), "Trava atômica no marco");
    assert.ok(s1.includes("event_type_id"), "Deve fornecer event_type_id para FK de journey_events");
    assert.ok(s1.includes("insert into public.journey_events"), "Registro de auditoria na timeline");
    assert.ok(s1.includes("REVOKE EXECUTE ON FUNCTION"), "Revoga execução de anon/public");
    assert.ok(r1.includes("DROP FUNCTION IF EXISTS"), "Rollback 0001 deve ser acionável");
  });

  await t.test("Script 0002: create_manual_next_step com versão v2 e preservação de clientes legados", () => {
    assert.ok(s2.includes("BEGIN;"), "Script 0002 deve iniciar com BEGIN;");
    assert.ok(s2.includes("COMMIT;"), "Script 0002 deve finalizar com COMMIT;");
    assert.ok(s2.includes("create_manual_next_step_v2"), "Deve criar a versão v2 para novos clientes com 10 parâmetros");
    assert.ok(s2.includes("CREATE OR REPLACE FUNCTION \"public\".\"create_manual_next_step\"("), "Deve preservar a versão canônica de 8 parâmetros");
    assert.ok(!s2.includes("DROP FUNCTION IF EXISTS \"public\".\"create_manual_next_step\"("), "NÃO deve dropar a assinatura de 8 parâmetros utilizada pelo Android v8");
    assert.ok(s2.includes("SECURITY DEFINER"), "Script 0002 deve ser SECURITY DEFINER");
    assert.ok(s2.includes('SET "search_path" TO public, pg_temp'), "Script 0002 deve definir search_path seguro");
    assert.ok(s2.includes("ns.client_request_id = create_manual_next_step_v2.client_request_id"), "Garante idempotência contra duplicidade");
    assert.ok(s2.includes("resolved_milestone_id := null;"), "Ação geral preserva marco estritamente nulo");
    assert.ok(s2.includes("REVOKE EXECUTE ON FUNCTION"), "Revoga execução de anon/public");
    assert.ok(r2.includes("create_manual_next_step_v2"), "Rollback 0002 deve dropar versão v2");
    assert.ok(r2.includes("create_manual_next_step"), "Rollback 0002 deve restaurar versão canônica de 8 parâmetros");
  });

  await t.test("Script 0003: Bloqueio estrito P0 em start e complete", () => {
    assert.ok(s3.includes("BEGIN;"), "Script 0003 deve iniciar com BEGIN;");
    assert.ok(s3.includes("COMMIT;"), "Script 0003 deve finalizar com COMMIT;");
    assert.ok(s3.includes("current_milestone_key in ('spiritual_gifts_test', 'spiritual_gifts')"), "Guarda P0 deve verificar chaves de dons");
    assert.ok(s3.includes("progress_percent numeric"), "start_journey_milestone deve preservar retorno de 7 colunas compatível com Web");
    assert.ok(s3.includes("resolved_pastor_person_id"), "complete_journey_milestone deve resolver pastor para FK person_journey_milestones_completed_by_fkey");
    assert.ok(s3.includes("current_milestone_id = null"), "Ao concluir etapa não final, current_milestone_id deve ser null");
    assert.ok(s3.includes("REVOKE EXECUTE ON FUNCTION"), "Revoga execução de anon/public");
    assert.ok(r3.includes("CREATE OR REPLACE FUNCTION"), "Rollback 0003 deve restaurar código funcional do Pacote 75.18");
  });

  await t.test("Script 0004: sync_spiritual_gifts_journey_milestone com questionário oficial integral e integridade de constraints", () => {
    assert.ok(s4.includes("BEGIN;"), "Script 0004 deve iniciar com BEGIN;");
    assert.ok(s4.includes("COMMIT;"), "Script 0004 deve finalizar com COMMIT;");
    assert.ok(s4.includes("current_auth_user_id := auth.uid()"), "Identidade autenticada obrigatória");
    assert.ok(s4.includes("r.person_id = target_person_id"), "Identidade estrita da pessoa");
    assert.ok(s4.includes("r.church_id = target_church_id"), "Identidade estrita da igreja");
    assert.ok(s4.includes("part.completed_at is not null"), "Prova de questionário concluído no participante");
    assert.ok(s4.includes("jsonb_object_keys(r.answers)) = 90"), "Validação de 90 questões respondidas");
    assert.ok(s4.includes("jsonb_array_length(r.top_gifts) = 18"), "Validação de 18 dons ordenados");
    assert.ok(s4.includes("count(*) from jsonb_object_keys(r.scores)) = 18"), "Validação de 18 pontuações psicométricas");
    assert.ok(s4.includes("completion_source"), "completion_source definido para inserção");
    assert.ok(s4.includes("'module'"), "Origem de conclusão como module respeitando check constraint");
    assert.ok(!s4.includes("'assessment_completion'"), "NÃO deve violar constraint com valor inexistente assessment_completion");
    assert.ok(s4.includes("event_type_id"), "Deve fornecer event_type_id para FK de journey_events");
    assert.ok(s4.includes("REVOKE EXECUTE ON FUNCTION"), "Revoga execução de anon/public");
    assert.ok(r4.includes("DROP FUNCTION IF EXISTS"), "Rollback 0004 deve ser acionável");
  });

  await t.test("Script 0005: Regularização de Leonardo com cálculo dinâmico de progresso e event_type_id", () => {
    assert.ok(s5.includes("BEGIN;"), "Script 0005 deve iniciar com BEGIN;");
    assert.ok(s5.includes("COMMIT;"), "Script 0005 deve finalizar com COMMIT;");
    assert.ok(!s5.includes("SET progress_percent = 60.00"), "Script 0005 NÃO deve ter percentual estático hardcoded");
    assert.ok(!s5.includes("SET progress_percent = 50.00"), "Script 0005 NÃO deve ter percentual estático hardcoded");
    assert.ok(!s5.includes("SET progress_percent = 40.00"), "Script 0005 NÃO deve ter percentual estático hardcoded");
    assert.ok(s5.includes("v_dynamic_progress := round((v_completed_milestones::numeric / v_total_milestones::numeric) * 100, 2)"), "Cálculo 100% dinâmico");
    assert.ok(s5.includes("recalculated_progress', v_dynamic_progress"), "Auditoria com progresso real calculado");
    assert.ok(s5.includes("v_event_type_id"), "Deve resolver e passar event_type_id para FK de journey_events");
    assert.ok(r5.includes("v_dynamic_progress"), "Rollback 0005 também recalcula dinamicamente");
  });
});
