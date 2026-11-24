import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = "C:/Projetos/Meu-Chamado-Codex";
const CLI_PATH = path.join(ROOT, "node_modules", "supabase", "dist", "supabase.js");
const NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe";

function runDbQuery(sql) {
  const tmpFile = path.join(ROOT, ".temp_rehearsal_query.sql");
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
  console.log("   MEU CHAMADO — PACOTE 75.19: ENSAIO DE MIGRAÇÃO E ROLLBACK EM DISPOSABLE     ");
  console.log("================================================================================\n");

  const rehearsalSql = `
DO $$
DECLARE
  v_synth_church_id uuid := 'f0000000-0000-4000-9000-000000000010';
  v_synth_model_id uuid := 'f0000000-0000-4000-9000-000000000020';
  v_synth_person_id uuid := 'f0000000-0000-4000-9000-000000000030';
  v_synth_journey_id uuid := 'f0000000-0000-4000-9000-000000000040';

  v_m1 uuid := 'f0000000-0000-4000-9000-000000000101';
  v_m2 uuid := 'f0000000-0000-4000-9000-000000000102';
  v_m3 uuid := 'f0000000-0000-4000-9000-000000000103';
  v_m4 uuid := 'f0000000-0000-4000-9000-000000000104';
  v_m5 uuid := 'f0000000-0000-4000-9000-000000000105';
  v_m6 uuid := 'f0000000-0000-4000-9000-000000000106';
  v_m7 uuid := 'f0000000-0000-4000-9000-000000000107';
  v_m8 uuid := 'f0000000-0000-4000-9000-000000000108';
  v_m9 uuid := 'f0000000-0000-4000-9000-000000000109';

  -- Variáveis da migração
  target_church_id UUID := v_synth_church_id;
  target_model_id UUID := v_synth_model_id;
  sgt_id UUID;
  pj_record RECORD;
  completed_cnt INT;
  total_cnt INT;
  has_completed_gifts BOOLEAN;

  -- Variáveis de verificação
  v_check_progress numeric;
  v_check_milestones_cnt int;
  v_check_m6_key text;
  v_check_m7_key text;
  v_check_m8_key text;
  v_check_sgt_status text;
  v_check_sgt_pos int;
  v_check_calling_pos int;
  v_check_service_pos int;
BEGIN
  -- ---------------------------------------------------------------------------
  -- SETUP: Cria igreja sintética, modelo de 9 marcos e jornada clone de Leonardo
  -- ---------------------------------------------------------------------------
  INSERT INTO public.churches (id, name, status)
  VALUES (v_synth_church_id, 'Igreja Ensaio 75.19', 'active');

  INSERT INTO public.journey_models (id, church_id, name, is_default, status, version)
  VALUES (v_synth_model_id, v_synth_church_id, 'Modelo 9 Marcos Ensaio', true, 'active', 1);

  INSERT INTO public.journey_milestones (id, journey_model_id, internal_key, display_name, position, is_active) VALUES
    (v_m1, v_synth_model_id, 'first_contact', 'Primeiro Contato', 1, true),
    (v_m2, v_synth_model_id, 'integration', 'Integração', 2, true),
    (v_m3, v_synth_model_id, 'community_life', 'Life', 3, true),
    (v_m4, v_synth_model_id, 'baptism', 'Batismo', 4, true),
    (v_m5, v_synth_model_id, 'growth', 'Crescimento', 5, true),
    (v_m6, v_synth_model_id, 'calling_discovery', 'Descoberta do Chamado', 6, true),
    (v_m7, v_synth_model_id, 'service', 'Serviço', 7, true),
    (v_m8, v_synth_model_id, 'leadership', 'Liderança', 8, true),
    (v_m9, v_synth_model_id, 'multiplication', 'Multiplicação', 9, true);

  INSERT INTO public.people (id, church_id, full_name, email, situation, origin)
  VALUES (v_synth_person_id, v_synth_church_id, 'Pessoa Ensaio 75.19', 'ensaio-75-19@test.org', 'active', 'manual');

  INSERT INTO public.person_journeys (id, person_id, church_id, journey_model_id, current_milestone_id, status, progress_percent)
  VALUES (v_synth_journey_id, v_synth_person_id, v_synth_church_id, v_synth_model_id, v_m7, 'active', 44.44);

  INSERT INTO public.person_journey_milestones (person_journey_id, milestone_id, status, completed_at, completion_source) VALUES
    (v_synth_journey_id, v_m1, 'pending', null, null),
    (v_synth_journey_id, v_m2, 'completed', now() - interval '4 days', 'manual'),
    (v_synth_journey_id, v_m3, 'completed', now() - interval '3 days', 'manual'),
    (v_synth_journey_id, v_m4, 'completed', now() - interval '2 days', 'manual'),
    (v_synth_journey_id, v_m5, 'completed', now() - interval '1 day', 'manual'),
    (v_synth_journey_id, v_m6, 'pending', null, null),
    (v_synth_journey_id, v_m7, 'in_progress', null, null),
    (v_synth_journey_id, v_m8, 'pending', null, null),
    (v_synth_journey_id, v_m9, 'pending', null, null);

  -- ---------------------------------------------------------------------------
  -- FASE 1: EXECUÇÃO DA MIGRAÇÃO PARA 10 MARCOS
  -- ---------------------------------------------------------------------------
  UPDATE public.journey_milestones
  SET position = position + 100
  WHERE journey_model_id = target_model_id;

  UPDATE public.journey_milestones SET position = 1 WHERE journey_model_id = target_model_id AND internal_key = 'first_contact';
  UPDATE public.journey_milestones SET position = 2 WHERE journey_model_id = target_model_id AND internal_key = 'integration';
  UPDATE public.journey_milestones SET position = 3 WHERE journey_model_id = target_model_id AND internal_key = 'community_life';
  UPDATE public.journey_milestones SET position = 4 WHERE journey_model_id = target_model_id AND internal_key = 'baptism';
  UPDATE public.journey_milestones SET position = 5 WHERE journey_model_id = target_model_id AND internal_key = 'growth';
  UPDATE public.journey_milestones SET position = 7 WHERE journey_model_id = target_model_id AND internal_key = 'calling_discovery';
  UPDATE public.journey_milestones SET position = 8 WHERE journey_model_id = target_model_id AND internal_key = 'service';
  UPDATE public.journey_milestones SET position = 9 WHERE journey_model_id = target_model_id AND internal_key = 'leadership';
  UPDATE public.journey_milestones SET position = 10 WHERE journey_model_id = target_model_id AND internal_key = 'multiplication';

  SELECT id INTO sgt_id FROM public.journey_milestones WHERE journey_model_id = target_model_id AND internal_key = 'spiritual_gifts_test';
  IF sgt_id IS NULL THEN
      sgt_id := gen_random_uuid();
      INSERT INTO public.journey_milestones (
          id, journey_model_id, internal_key, display_name, description, position, icon_name, is_required, is_active, created_at, updated_at
      ) VALUES (
          sgt_id, target_model_id, 'spiritual_gifts_test', 'Teste de Dons', 'Realização e conclusão do teste de dons espirituais da plataforma.', 6, 'sparkles', true, true, now(), now()
      );
  ELSE
      UPDATE public.journey_milestones
      SET position = 6, display_name = 'Teste de Dons', is_active = true, updated_at = now()
      WHERE id = sgt_id;
  END IF;

  FOR pj_record IN 
      SELECT pj.id, pj.person_id
      FROM public.person_journeys pj
      WHERE pj.church_id = target_church_id 
        AND pj.journey_model_id = target_model_id
  LOOP
      INSERT INTO public.person_journey_milestones (
          person_journey_id, milestone_id, status, started_at, completed_at, completion_source, created_at, updated_at
      ) VALUES (
          pj_record.id, sgt_id, 'pending', null, null, null, now(), now()
      )
      ON CONFLICT (person_journey_id, milestone_id) DO NOTHING;

      SELECT EXISTS (
          SELECT 1 FROM public.results r
          WHERE r.church_id = target_church_id
            AND r.person_id = pj_record.person_id
      ) INTO has_completed_gifts;

      IF has_completed_gifts THEN
          UPDATE public.person_journey_milestones
          SET status = 'completed',
              completed_at = coalesce(completed_at, now()),
              completion_source = coalesce(completion_source, 'gifts_test'),
              updated_at = now()
          WHERE person_journey_id = pj_record.id
            AND milestone_id = sgt_id
            AND status = 'pending';
      END IF;

      SELECT count(*) INTO total_cnt
      FROM public.journey_milestones
      WHERE journey_model_id = target_model_id
        AND is_active = true;

      SELECT count(*) INTO completed_cnt
      FROM public.person_journey_milestones
      WHERE person_journey_id = pj_record.id
        AND status = 'completed';

      IF total_cnt > 0 THEN
          UPDATE public.person_journeys
          SET progress_percent = round((completed_cnt::numeric / total_cnt::numeric) * 100, 2),
              updated_at = now()
          WHERE id = pj_record.id;
      END IF;
  END LOOP;

  -- ---------------------------------------------------------------------------
  -- VALIDAÇÃO DA MIGRAÇÃO (ASSERTIONS)
  -- ---------------------------------------------------------------------------
  SELECT count(*) INTO v_check_milestones_cnt FROM public.journey_milestones WHERE journey_model_id = v_synth_model_id AND is_active = true;
  IF v_check_milestones_cnt <> 10 THEN
    RAISE EXCEPTION 'FALHA NA MIGRAÇÃO: Total de marcos ativos deveria ser 10, mas foi %', v_check_milestones_cnt;
  END IF;

  SELECT position INTO v_check_sgt_pos FROM public.journey_milestones WHERE journey_model_id = v_synth_model_id AND internal_key = 'spiritual_gifts_test';
  SELECT position INTO v_check_calling_pos FROM public.journey_milestones WHERE journey_model_id = v_synth_model_id AND internal_key = 'calling_discovery';
  SELECT position INTO v_check_service_pos FROM public.journey_milestones WHERE journey_model_id = v_synth_model_id AND internal_key = 'service';

  IF v_check_sgt_pos <> 6 THEN
    RAISE EXCEPTION 'FALHA NA MIGRAÇÃO: spiritual_gifts_test deveria estar na posição 6, mas está em %', v_check_sgt_pos;
  END IF;

  IF v_check_calling_pos <> 7 THEN
    RAISE EXCEPTION 'FALHA NA MIGRAÇÃO: calling_discovery deveria estar na posição 7, mas está em %', v_check_calling_pos;
  END IF;

  IF v_check_service_pos <> 8 THEN
    RAISE EXCEPTION 'FALHA NA MIGRAÇÃO: service deveria estar na posição 8, mas está em %', v_check_service_pos;
  END IF;

  SELECT status INTO v_check_sgt_status FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id AND milestone_id = sgt_id;
  IF v_check_sgt_status <> 'pending' THEN
    RAISE EXCEPTION 'FALHA NA MIGRAÇÃO: Teste de Dons deveria ter ficado pending, mas ficou %', v_check_sgt_status;
  END IF;

  SELECT progress_percent INTO v_check_progress FROM public.person_journeys WHERE id = v_synth_journey_id;
  IF v_check_progress <> 40.00 THEN
    RAISE EXCEPTION 'FALHA NA MIGRAÇÃO: Progresso deveria ser 40.00%% (4/10), mas foi %', v_check_progress;
  END IF;

  RAISE NOTICE 'SUCESSO: Ensaio da Migração para 10 Marcos validado com 100%% de aprovação!';

  -- ---------------------------------------------------------------------------
  -- FASE 2: EXECUÇÃO DO ROLLBACK
  -- ---------------------------------------------------------------------------
  UPDATE public.journey_milestones
  SET is_active = false, updated_at = now()
  WHERE id = sgt_id;

  UPDATE public.journey_milestones
  SET position = position + 100
  WHERE journey_model_id = target_model_id;

  UPDATE public.journey_milestones SET position = 1 WHERE journey_model_id = target_model_id AND internal_key = 'first_contact';
  UPDATE public.journey_milestones SET position = 2 WHERE journey_model_id = target_model_id AND internal_key = 'integration';
  UPDATE public.journey_milestones SET position = 3 WHERE journey_model_id = target_model_id AND internal_key = 'community_life';
  UPDATE public.journey_milestones SET position = 4 WHERE journey_model_id = target_model_id AND internal_key = 'baptism';
  UPDATE public.journey_milestones SET position = 5 WHERE journey_model_id = target_model_id AND internal_key = 'growth';
  UPDATE public.journey_milestones SET position = 6 WHERE journey_model_id = target_model_id AND internal_key = 'calling_discovery';
  UPDATE public.journey_milestones SET position = 7 WHERE journey_model_id = target_model_id AND internal_key = 'service';
  UPDATE public.journey_milestones SET position = 8 WHERE journey_model_id = target_model_id AND internal_key = 'leadership';
  UPDATE public.journey_milestones SET position = 9 WHERE journey_model_id = target_model_id AND internal_key = 'multiplication';

  FOR pj_record IN 
      SELECT id FROM public.person_journeys 
      WHERE church_id = target_church_id 
        AND journey_model_id = target_model_id
  LOOP
      SELECT count(*) INTO total_cnt
      FROM public.journey_milestones
      WHERE journey_model_id = target_model_id
        AND is_active = true;

      SELECT count(*) INTO completed_cnt
      FROM public.person_journey_milestones pjm
      JOIN public.journey_milestones jm ON jm.id = pjm.milestone_id
      WHERE pjm.person_journey_id = pj_record.id
        AND pjm.status = 'completed'
        AND jm.is_active = true;

      IF total_cnt > 0 THEN
          UPDATE public.person_journeys
          SET progress_percent = round((completed_cnt::numeric / total_cnt::numeric) * 100, 2),
              updated_at = now()
          WHERE id = pj_record.id;
      END IF;
  END LOOP;

  -- ---------------------------------------------------------------------------
  -- VALIDAÇÃO DO ROLLBACK (ASSERTIONS)
  -- ---------------------------------------------------------------------------
  SELECT count(*) INTO v_check_milestones_cnt FROM public.journey_milestones WHERE journey_model_id = v_synth_model_id AND is_active = true;
  IF v_check_milestones_cnt <> 9 THEN
    RAISE EXCEPTION 'FALHA NO ROLLBACK: Total de marcos ativos deveria ter voltado para 9, mas foi %', v_check_milestones_cnt;
  END IF;

  SELECT position INTO v_check_calling_pos FROM public.journey_milestones WHERE journey_model_id = v_synth_model_id AND internal_key = 'calling_discovery';
  SELECT position INTO v_check_service_pos FROM public.journey_milestones WHERE journey_model_id = v_synth_model_id AND internal_key = 'service';

  IF v_check_calling_pos <> 6 THEN
    RAISE EXCEPTION 'FALHA NO ROLLBACK: calling_discovery deveria ter voltado para 6, mas está em %', v_check_calling_pos;
  END IF;

  IF v_check_service_pos <> 7 THEN
    RAISE EXCEPTION 'FALHA NO ROLLBACK: service deveria ter voltado para 7, mas está em %', v_check_service_pos;
  END IF;

  SELECT progress_percent INTO v_check_progress FROM public.person_journeys WHERE id = v_synth_journey_id;
  IF v_check_progress <> 44.44 THEN
    RAISE EXCEPTION 'FALHA NO ROLLBACK: Progresso deveria ter voltado para 44.44%% (4/9), mas foi %', v_check_progress;
  END IF;

  RAISE NOTICE 'SUCESSO: Ensaio do Rollback para 9 Marcos validado com 100%% de aprovação!';

  -- ---------------------------------------------------------------------------
  -- LIMPEZA DO AMBIENTE DISPOSABLE
  -- ---------------------------------------------------------------------------
  DELETE FROM public.person_journey_milestones WHERE person_journey_id = v_synth_journey_id;
  DELETE FROM public.person_journeys WHERE id = v_synth_journey_id;
  DELETE FROM public.people WHERE id = v_synth_person_id;
  DELETE FROM public.journey_milestones WHERE journey_model_id = v_synth_model_id;
  DELETE FROM public.journey_models WHERE id = v_synth_model_id;
  DELETE FROM public.churches WHERE id = v_synth_church_id;

  RAISE NOTICE 'LIMPEZA COMPLETA: Todos os registros sintéticos de ensaio foram removidos.';
END $$;
`;

  try {
    const out = runDbQuery(rehearsalSql);
    console.log("✓ SUCESSO ABSOLUTO NO ENSAIO!");
    console.log("  - Migração para 10 etapas testada e aprovada.");
    console.log("  - Posições 6 (Teste de Dons), 7 (Descoberta), 8 (Serviço) validadas.");
    console.log("  - Teste de Dons pendente sem resultados comprovado.");
    console.log("  - Recálculo de progresso (4/10 = 40.00%) comprovado.");
    console.log("  - Rollback para 9 etapas testado e aprovado.");
    console.log("  - Recálculo de retorno do rollback (4/9 = 44.44%) comprovado.");
    console.log("  - Ambiente descartável limpo 100%.");
  } catch (err) {
    if (err.stdout) console.log("STDOUT:", err.stdout.toString());
    if (err.stderr) console.log("STDERR:", err.stderr.toString());
    console.error("✗ FALHA NO ENSAIO:", err.message);
    process.exit(1);
  }
}

main().catch(err => {
  console.error("ERRO GERAL:", err);
  process.exit(1);
});
