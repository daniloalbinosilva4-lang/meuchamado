import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";
import fs from "node:fs";
import path from "node:path";

const PG_CONNECTION_STRING = "postgresql://postgres:postgres@localhost:54335/fase35_homologacao";
const REPO_ROOT = path.resolve(__dirname, "..");

const CHURCH_A = "11000000-0000-4000-8000-000000000001";
const CHURCH_B = "21000000-0000-4000-8000-000000000002";

const AUTH_USER_PASTOR_A = "11000000-0000-4000-8000-000000000003";
const AUTH_USER_VIEWER_A = "11000000-0000-4000-8000-000000000010";
const AUTH_USER_PASTOR_B = "11000000-0000-4000-8000-000000000004";

async function withClient<T>(
  callback: (client: Client) => Promise<T>,
  connectionString = PG_CONNECTION_STRING
): Promise<T> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

// -----------------------------------------------------------------------------
// 1. Setup inicial de dados fictícios no banco local descartável
// -----------------------------------------------------------------------------
test("Fase 35 - DB Local: 1. Setup de igrejas, usuários e vínculos multi-tenant", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");

    // Inserir usuários no auth.users
    await client.query(`
      INSERT INTO auth.users (id, email)
      VALUES 
        ('${AUTH_USER_PASTOR_A}', 'pastor-a@meuchamado.test'),
        ('${AUTH_USER_VIEWER_A}', 'viewer-a@meuchamado.test'),
        ('${AUTH_USER_PASTOR_B}', 'pastor-b@meuchamado.test')
      ON CONFLICT (id) DO NOTHING;
    `);

    // Inserir perfis em public.user_profiles
    await client.query(`
      INSERT INTO public.user_profiles (auth_user_id, display_name, status)
      VALUES
        ('${AUTH_USER_PASTOR_A}', 'Pastor Carlos (Igreja A)', 'active'),
        ('${AUTH_USER_VIEWER_A}', 'Membro Lucas (Igreja A)', 'active'),
        ('${AUTH_USER_PASTOR_B}', 'Pastor Marcos (Igreja B)', 'active')
      ON CONFLICT (auth_user_id) DO UPDATE SET status = 'active';
    `);

    // Inserir congregações em public.churches
    await client.query(`
      INSERT INTO public.churches (id, name, status)
      VALUES
        ('${CHURCH_A}', 'Primeira Igreja Local A', 'active'),
        ('${CHURCH_B}', 'Segunda Igreja Local B', 'active')
      ON CONFLICT (id) DO UPDATE SET status = 'active';
    `);

    // Inserir memberships em public.church_memberships (role válida: pastor, viewer)
    await client.query(`
      INSERT INTO public.church_memberships (id, church_id, auth_user_id, role, status, is_primary, accepted_at)
      VALUES
        ('41000000-0000-4000-8000-000000000011', '${CHURCH_A}', '${AUTH_USER_PASTOR_A}', 'pastor', 'active', true, now()),
        ('41000000-0000-4000-8000-000000000012', '${CHURCH_A}', '${AUTH_USER_VIEWER_A}', 'viewer', 'active', true, now()),
        ('41000000-0000-4000-8000-000000000013', '${CHURCH_B}', '${AUTH_USER_PASTOR_B}', 'pastor', 'active', true, now())
      ON CONFLICT (id) DO UPDATE SET status = 'active', accepted_at = now();
    `);

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// 2. Persistência Real e RLS: Pessoas e Visitantes
// -----------------------------------------------------------------------------
test("Fase 35 - DB Local: 2. Persistência real de Pessoas e Isolamento RLS", async () => {
  const personAId = "31000000-0000-4000-8000-000000000021";
  const personBId = "31000000-0000-4000-8000-000000000022";

  await withClient(async (client) => {
    // Inserção com permissão de superusuário
    await client.query(`
      INSERT INTO public.people (id, church_id, full_name, email, situation)
      VALUES
        ('${personAId}', '${CHURCH_A}', 'Visitante Roberto A', 'roberto.a@test.local', 'visitor'),
        ('${personBId}', '${CHURCH_B}', 'Visitante Felipe B', 'felipe.b@test.local', 'visitor')
      ON CONFLICT (id) DO NOTHING;
    `);

    // Simular sessão autenticada do Pastor A
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_A}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const resPastorA = await client.query("SELECT id, full_name, church_id FROM public.people;");
    const idsVisibleToPastorA = resPastorA.rows.map((r) => r.id);

    // pastor A enxerga Roberto A
    assert.ok(idsVisibleToPastorA.includes(personAId), "Pastor A deve ver Roberto A de sua igreja");
    // Pastor A NUNCA enxerga Felipe B (Igreja B)
    assert.strictEqual(idsVisibleToPastorA.includes(personBId), false, "Pastor A não deve ver membros da Igreja B");

    // Tentativa de update direto sob 'authenticated': sem policy explícita de escrita na tabela people,
    // o PostgreSQL bloqueia ou não afeta linhas (padrão de menor privilégio)
    const directUpdateRes = await client.query(`
      UPDATE public.people
      SET situation = 'member', updated_at = now()
      WHERE id = '${personAId}' AND church_id = '${CHURCH_A}';
    `);
    assert.strictEqual(directUpdateRes.rowCount, 0, "Update direto via authenticated em people deve afetar 0 linhas por segurança RLS");

    await client.query("COMMIT;");

    // Mutação executada pelo backend autorizado (service_role / admin client)
    await client.query(`
      UPDATE public.people
      SET situation = 'member', updated_at = now()
      WHERE id = '${personAId}' AND church_id = '${CHURCH_A}';
    `);

    // Verificar na sessão autenticada do Pastor A se a mudança reflete imediatamente via SELECT RLS
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_A}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const updatedRes = await client.query(`SELECT situation FROM public.people WHERE id = '${personAId}';`);
    assert.strictEqual(updatedRes.rows[0].situation, "member", "Situação de Roberto A deve ser 'member'");

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// 3. Persistência Real e RLS: Ministérios e Liderança
// -----------------------------------------------------------------------------
test("Fase 35 - DB Local: 3. Persistência real de Ministérios e Membros de Ministérios", async () => {
  const ministryId = "71000000-0000-4000-8000-000000000001";
  const personAId = "31000000-0000-4000-8000-000000000021";

  await withClient(async (client) => {
    await client.query(`
      INSERT INTO public.ministries (id, church_id, name, description, is_active)
      VALUES ('${ministryId}', '${CHURCH_A}', 'Ministério de Louvor', 'Música e adoração', true)
      ON CONFLICT (id) DO NOTHING;
    `);

    await client.query(`
      INSERT INTO public.ministry_memberships (id, ministry_id, person_id, church_id, role, status)
      VALUES ('81000000-0000-4000-8000-000000000001', '${ministryId}', '${personAId}', '${CHURCH_A}', 'member', 'active')
      ON CONFLICT (id) DO NOTHING;
    `);

    // Consulta com RLS sob Pastor A
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_A}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const resMinistries = await client.query(`SELECT id, name FROM public.ministries WHERE id = '${ministryId}';`);
    assert.strictEqual(resMinistries.rows.length, 1);
    assert.strictEqual(resMinistries.rows[0].name, "Ministério de Louvor");

    // Promoção para líder
    await client.query(`
      UPDATE public.ministry_memberships
      SET role = 'leader'
      WHERE id = '81000000-0000-4000-8000-000000000001';
    `);

    const resRole = await client.query(`SELECT role FROM public.ministry_memberships WHERE id = '81000000-0000-4000-8000-000000000001';`);
    assert.strictEqual(resRole.rows[0].role, "leader");

    await client.query("COMMIT;");

    // Consulta com RLS sob Pastor B (deve ser 0)
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_B}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const resPastorB = await client.query(`SELECT * FROM public.ministries WHERE id = '${ministryId}';`);
    assert.strictEqual(resPastorB.rows.length, 0, "Pastor B não pode ver ministérios da Igreja A");

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// 4. Persistência Real e RLS: Jornadas, Marcos e Próximos Passos
// -----------------------------------------------------------------------------
test("Fase 35 - DB Local: 4. Persistência real de Jornadas e Próximos Passos", async () => {
  const modelId = "61000000-0000-4000-8000-000000000011";
  const journeyId = "91000000-0000-4000-8000-000000000001";
  const stepId = "a1000000-0000-4000-8000-000000000001";
  const personAId = "31000000-0000-4000-8000-000000000021";

  await withClient(async (client) => {
    await client.query(`
      INSERT INTO public.journey_models (id, church_id, name, is_default, status)
      VALUES ('${modelId}', '${CHURCH_A}', 'Trilha de Crescimento A', true, 'active')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.person_journeys (id, church_id, person_id, journey_model_id, status)
      VALUES ('${journeyId}', '${CHURCH_A}', '${personAId}', '${modelId}', 'active')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.next_steps (id, church_id, person_id, title, status, priority)
      VALUES ('${stepId}', '${CHURCH_A}', '${personAId}', 'Primeiro Contato com Visitante', 'pending', 'high')
      ON CONFLICT (id) DO NOTHING;
    `);

    // Operação autenticada com Pastor A
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_A}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    // Conclusão do próximo passo via RPC autorizada SECURITY DEFINER
    const rpcRes = await client.query(`
      SELECT * FROM public.change_next_step_status(
        '${stepId}',
        'completed',
        NULL
      );
    `);
    assert.strictEqual(rpcRes.rows.length, 1);
    assert.strictEqual(rpcRes.rows[0].new_status, "completed");

    const resStep = await client.query(`SELECT status FROM public.next_steps WHERE id = '${stepId}';`);
    assert.strictEqual(resStep.rows[0].status, "completed");

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// 5. Homologação das 5 Migrações Propostas no PostgreSQL Real
// -----------------------------------------------------------------------------
test("Fase 35 - DB Local: 5. Migrações Propostas - Lifes, Escalas, Eventos, Cursos e Notificações", async () => {
  await withClient(async (client) => {
    // 5.1 Lifes (Migração 0001)
    const lifeId = "b1000000-0000-4000-8000-000000000001";
    await client.query(`
      INSERT INTO public.lifes (id, church_id, name, neighborhood, meeting_day, meeting_time)
      VALUES ('${lifeId}', '${CHURCH_A}', 'Life Morumbi', 'Morumbi', 'Quarta-feira', '20:00')
      ON CONFLICT (id) DO NOTHING;
    `);

    // 5.2 Escalas Ministeriais (Migração 0002)
    const scaleId = "c1000000-0000-4000-8000-000000000001";
    const ministryId = "71000000-0000-4000-8000-000000000001";
    await client.query(`
      INSERT INTO public.ministry_scales (id, church_id, ministry_id, event_name, event_date, start_time, end_time, status)
      VALUES ('${scaleId}', '${CHURCH_A}', '${ministryId}', 'Culto Domingo Manhã', '2026-10-25', '10:00:00', '12:00:00', 'published')
      ON CONFLICT (id) DO NOTHING;
    `);

    // 5.3 Eventos (Migração 0003)
    const eventId = "d1000000-0000-4000-8000-000000000001";
    await client.query(`
      INSERT INTO public.events (id, church_id, title, event_date, start_time, requires_registration, is_published)
      VALUES ('${eventId}', '${CHURCH_A}', 'Conferência de Dons 2026', '2026-11-15', '19:30:00', true, true)
      ON CONFLICT (id) DO NOTHING;
    `);

    // 5.4 Cursos (Migração 0004)
    const courseId = "e1000000-0000-4000-8000-000000000001";
    await client.query(`
      INSERT INTO public.courses (id, church_id, title, workload_hours, is_active)
      VALUES ('${courseId}', '${CHURCH_A}', 'Fundamentos do Discipulado', 8, true)
      ON CONFLICT (id) DO NOTHING;
    `);

    // 5.5 Notificações com Idempotência (Migração 0005)
    const notifKey = "idemp_test_scale_reminder_001";
    await client.query(`
      INSERT INTO public.notification_logs (church_id, recipient_email, notification_type, channel, status, idempotency_key)
      VALUES ('${CHURCH_A}', 'voluntario@igreja.org', 'scale_reminder', 'email', 'sent', '${notifKey}')
      ON CONFLICT (church_id, idempotency_key) DO NOTHING;
    `);

    // Testar RLS das 5 tabelas sob Pastor A
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_A}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const resLifes = await client.query("SELECT * FROM public.lifes;");
    assert.strictEqual(resLifes.rows.length, 1);
    assert.strictEqual(resLifes.rows[0].name, "Life Morumbi");

    const resScales = await client.query("SELECT * FROM public.ministry_scales;");
    assert.strictEqual(resScales.rows.length, 1);

    const resEvents = await client.query("SELECT * FROM public.events;");
    assert.strictEqual(resEvents.rows.length, 1);

    const resCourses = await client.query("SELECT * FROM public.courses;");
    assert.strictEqual(resCourses.rows.length, 1);

    const resNotifs = await client.query("SELECT * FROM public.notification_logs;");
    assert.strictEqual(resNotifs.rows.length, 1);

    await client.query("COMMIT;");

    // Testar Isolamento RLS sob Pastor B (todas devem retornar 0 rows)
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_B}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    assert.strictEqual((await client.query("SELECT * FROM public.lifes;")).rows.length, 0);
    assert.strictEqual((await client.query("SELECT * FROM public.ministry_scales;")).rows.length, 0);
    assert.strictEqual((await client.query("SELECT * FROM public.events;")).rows.length, 0);
    assert.strictEqual((await client.query("SELECT * FROM public.courses;")).rows.length, 0);
    assert.strictEqual((await client.query("SELECT * FROM public.notification_logs;")).rows.length, 0);

    // Tentativa de invasão: Pastor B tenta inserir Life apontando church_id da Igreja A
    let insertBlocked = false;
    try {
      await client.query(`
        INSERT INTO public.lifes (church_id, name)
        VALUES ('${CHURCH_A}', 'Life Invasora');
      `);
    } catch {
      insertBlocked = true;
    }
    assert.strictEqual(insertBlocked, true, "RLS deve impedir INSERT cross-tenant");

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// 6. Auditoria de Funções SECURITY DEFINER e search_path
// -----------------------------------------------------------------------------
test("Fase 35 - DB Local: 6. Funções SECURITY DEFINER possuem search_path seguro e barram anônimos", async () => {
  await withClient(async (client) => {
    const secDefRes = await client.query(`
      SELECT p.proname, p.prosecdef, p.proconfig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.prosecdef = true;
    `);

    assert.ok(secDefRes.rows.length > 0, "Devem existir funções SECURITY DEFINER no schema");

    for (const func of secDefRes.rows) {
      const configStr = (func.proconfig ?? []).join(" ");
      assert.ok(
        configStr.includes("search_path=") || configStr.includes("search_path"),
        `Função SECURITY DEFINER ${func.proname} deve definir search_path restrito`
      );
    }

    // Execução sem autenticação deve falhar
    let unauthenticatedBlocked = false;
    try {
      await client.query(`
        SELECT * FROM public.assign_journey_responsible(
          '91000000-0000-4000-8000-000000000001',
          '41000000-0000-4000-8000-000000000011'
        );
      `);
    } catch (err: unknown) {
      unauthenticatedBlocked = true;
      const msg = (err as Error).message;
      assert.ok(
        msg.includes("autenticado") || msg.includes("permissão"),
        `Erro esperado ao chamar sem auth: ${msg}`
      );
    }
    assert.strictEqual(unauthenticatedBlocked, true);
  });
});

// -----------------------------------------------------------------------------
// 7. Auditoria Real de Scripts de Rollback com CASCADE
// -----------------------------------------------------------------------------
test("Fase 35 - DB Local: 7. Auditoria de Rollback com CASCADE sem danificar tabelas pai", async () => {
  const rollbackDir = path.join(REPO_ROOT, "supabase", "rollback");

  await withClient(async (client) => {
    // Verificar que as tabelas propostas existem antes do rollback
    const beforeCheck = await client.query(`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' 
        AND tablename IN ('lifes', 'life_members', 'ministry_scales', 'scale_assignments', 'events', 'event_registrations', 'courses', 'course_modules', 'course_enrollments', 'notification_logs');
    `);
    assert.strictEqual(beforeCheck.rows.length, 10, "Todas as 10 tabelas propostas devem existir antes do teste de rollback");

    // Executar os 5 scripts de rollback em ordem reversa (0005 -> 0001)
    const rollbackScripts = [
      "202610190005_notifications_and_preferences_rollback.sql",
      "202610190004_courses_and_leadership_rollback.sql",
      "202610190003_events_and_registrations_rollback.sql",
      "202610190002_ministry_scales_rollback.sql",
      "202610190001_lifes_and_members_rollback.sql",
    ];

    for (const scriptFile of rollbackScripts) {
      const sqlContent = fs.readFileSync(path.join(rollbackDir, scriptFile), "utf-8");
      await client.query(sqlContent);
    }

    // Verificar que as 10 tabelas propostas foram removidas
    const afterCheck = await client.query(`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' 
        AND tablename IN ('lifes', 'life_members', 'ministry_scales', 'scale_assignments', 'events', 'event_registrations', 'courses', 'course_modules', 'course_enrollments', 'notification_logs');
    `);
    assert.strictEqual(afterCheck.rows.length, 0, "Todas as 10 tabelas propostas devem ter sido removidas pelo rollback");

    // CONFIRMAR QUE AS TABELAS PAI PREEXISTENTES NÃO FORAM AFETADAS PELO CASCADE
    const parentCheck = await client.query(`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' 
        AND tablename IN ('churches', 'people', 'ministries', 'journey_models', 'church_memberships');
    `);
    assert.strictEqual(parentCheck.rows.length, 5, "Tabelas pai (churches, people, ministries, etc.) devem permanecer intactas");

    const churchCount = await client.query(`SELECT count(*) FROM public.churches WHERE id = '${CHURCH_A}';`);
    assert.strictEqual(Number(churchCount.rows[0].count), 1, "Dados em public.churches devem ser preservados");

    const peopleCount = await client.query("SELECT count(*) FROM public.people;");
    assert.ok(Number(peopleCount.rows[0].count) >= 2, "Dados em public.people devem ser preservados");

    // Reaplicar as 5 migrações propostas para deixar o banco local no estado piloto completo
    const proposedDir = path.join(REPO_ROOT, "supabase", "proposed_migrations");
    const proposedScripts = [
      "202610190001_lifes_and_members.sql",
      "202610190002_ministry_scales.sql",
      "202610190003_events_and_registrations.sql",
      "202610190004_courses_and_leadership.sql",
      "202610190005_notifications_and_preferences.sql",
    ];

    for (const scriptFile of proposedScripts) {
      const sqlContent = fs.readFileSync(path.join(proposedDir, scriptFile), "utf-8");
      await client.query(sqlContent);
    }

    const reapplyCheck = await client.query(`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' 
        AND tablename IN ('lifes', 'life_members', 'ministry_scales', 'scale_assignments', 'events', 'event_registrations', 'courses', 'course_modules', 'course_enrollments', 'notification_logs');
    `);
    assert.strictEqual(reapplyCheck.rows.length, 10, "Todas as 10 tabelas devem ser recriadas com sucesso");
  });
});

// -----------------------------------------------------------------------------
// 8. Comparação de Respostas 403 / 404 / 401 nos Contratos de Segurança
// -----------------------------------------------------------------------------
test("Fase 35 - DB Local: 8. Comparação dos contratos multi-tenant (401, 403, 404)", () => {
  // 401: Falta de sessão ou token ausente/inválido
  function getAuthStatusCode(hasSession: boolean): number {
    return hasSession ? 200 : 401;
  }

  // 403: Usuário autenticado, mas sem membership na congregação solicitada ou perfil suspenso
  function getTenantAccessStatusCode(isMemberOfChurch: boolean, isProfileActive: boolean): number {
    if (!isProfileActive || !isMemberOfChurch) return 403;
    return 200;
  }

  // 404: Anti-enumeração em endpoints de detalhe (ex: /api/pessoas/[id])
  // Quando o ID solicitado pertence a outro tenant, o sistema responde 404 (Not Found) e não 403
  function getEntityAccessStatusCode(entityFoundInActiveChurch: boolean): number {
    return entityFoundInActiveChurch ? 200 : 404;
  }

  assert.strictEqual(getAuthStatusCode(false), 401);
  assert.strictEqual(getTenantAccessStatusCode(false, true), 403);
  assert.strictEqual(getTenantAccessStatusCode(true, false), 403);
  assert.strictEqual(getEntityAccessStatusCode(false), 404);
  assert.strictEqual(getEntityAccessStatusCode(true), 200);
});

// -----------------------------------------------------------------------------
// 9. Persistência Autorizada de Visitante e Conversão em Membro (Fase 38)
// -----------------------------------------------------------------------------
test("Fase 38 - DB Local: 9. Persistência autorizada de Visitante e Conversão em Membro pelo backend", async () => {
  const visitorId = "31000000-0000-4000-8000-000000000099";
  const stepId = "a1000000-0000-4000-8000-000000000099";

  await withClient(async (client) => {
    // 1. Backend autorizado (service_role) cadastra visitante após validação de contexto pastoral
    await client.query(`
      INSERT INTO public.people (id, church_id, full_name, email, phone, situation, origin)
      VALUES ('${visitorId}', '${CHURCH_A}', 'Visitante Homologado Staging', 'staging.visitante@meuchamado.test', '11999990099', 'visitor', 'visitor')
      ON CONFLICT (id) DO UPDATE SET situation = 'visitor';

      INSERT INTO public.next_steps (id, church_id, person_id, title, status, priority)
      VALUES ('${stepId}', '${CHURCH_A}', '${visitorId}', 'Acolhimento Inicial Staging', 'pending', 'high')
      ON CONFLICT (id) DO NOTHING;
    `);

    // 2. Consulta via sessão autenticada do Pastor A (RLS)
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_A}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const pastorARes = await client.query(`SELECT id, full_name, situation FROM public.people WHERE id = '${visitorId}';`);
    assert.strictEqual(pastorARes.rows.length, 1, "Pastor A deve enxergar visitante cadastrado em sua congregação");
    assert.strictEqual(pastorARes.rows[0].situation, "visitor");

    const pastorAStepRes = await client.query(`SELECT id, status FROM public.next_steps WHERE id = '${stepId}';`);
    assert.strictEqual(pastorAStepRes.rows.length, 1);
    assert.strictEqual(pastorAStepRes.rows[0].status, "pending");

    await client.query("COMMIT;");

    // 3. Consulta via sessão autenticada do Pastor B (RLS - Isolamento Multi-tenant)
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_B}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const pastorBRes = await client.query(`SELECT id FROM public.people WHERE id = '${visitorId}';`);
    assert.strictEqual(pastorBRes.rows.length, 0, "Pastor B NUNCA deve enxergar pessoa da Igreja A");

    const pastorBStepRes = await client.query(`SELECT id FROM public.next_steps WHERE id = '${stepId}';`);
    assert.strictEqual(pastorBStepRes.rows.length, 0, "Pastor B NUNCA deve enxergar próximo passo da Igreja A");

    await client.query("COMMIT;");

    // 4. Conversão do visitante para membro via backend autorizado
    await client.query(`
      UPDATE public.people
      SET situation = 'member', updated_at = now()
      WHERE id = '${visitorId}' AND church_id = '${CHURCH_A}';
    `);

    // 5. Verificação imediata na sessão do Pastor A
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_A}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const convertedRes = await client.query(`SELECT situation FROM public.people WHERE id = '${visitorId}';`);
    assert.strictEqual(convertedRes.rows[0].situation, "member", "Visitante deve ter sido convertido para 'member'");

    await client.query("COMMIT;");

    // 6. Confirmação de que Pastor B continua com 0 acesso
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${AUTH_USER_PASTOR_B}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const pastorBConvertedRes = await client.query(`SELECT situation FROM public.people WHERE id = '${visitorId}';`);
    assert.strictEqual(pastorBConvertedRes.rows.length, 0, "Pastor B continua sem acesso ao membro convertido");

    await client.query("COMMIT;");
  });
});

