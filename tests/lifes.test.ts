import test from "node:test";
import assert from "node:assert";
import type { LifeGroup, LifeMember, LifeWithSummary, Weekday, LifeRole } from "../src/types/life";

test("Lifes / Células: 1. Contrato de LifeGroup valida campos essenciais", () => {
  const sampleLife: LifeGroup = {
    id: "11111111-1111-1111-1111-111111111111",
    church_id: "22222222-2222-2222-2222-222222222222",
    name: "Life Esperança",
    leader_person_id: "33333333-3333-3333-3333-333333333333",
    weekday: "quarta",
    meeting_time: "20:00",
    neighborhood: "Jardins",
    is_active: true,
    created_at: new Date().toISOString(),
  };

  assert.strictEqual(sampleLife.name, "Life Esperança");
  assert.strictEqual(sampleLife.weekday, "quarta");
  assert.strictEqual(sampleLife.is_active, true);
});

test("Lifes / Células: 2. Suporta papéis definidos de liderança e membresia", () => {
  const roles: LifeRole[] = ["leader", "co_leader", "host", "member"];
  assert.strictEqual(roles.length, 4);
  assert.ok(roles.includes("leader"));
  assert.ok(roles.includes("member"));
});

test("Lifes / Células: 3. Agrupamento e cálculo de contagem de participantes", () => {
  const members: LifeMember[] = [
    {
      id: "m-1",
      life_id: "life-1",
      person_id: "p-1",
      role: "leader",
      status: "active",
      joined_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "m-2",
      life_id: "life-1",
      person_id: "p-2",
      role: "member",
      status: "active",
      joined_at: "2026-02-01T00:00:00Z",
    },
    {
      id: "m-3",
      life_id: "life-1",
      person_id: "p-3",
      role: "member",
      status: "inactive",
      joined_at: "2026-02-01T00:00:00Z",
      ended_at: "2026-03-01T00:00:00Z",
    },
  ];

  const activeMembers = members.filter((m) => m.status === "active");
  assert.strictEqual(activeMembers.length, 2);
});

test("Lifes / Células: 4. Filtro por dia da semana e texto", () => {
  const sampleList: LifeWithSummary[] = [
    {
      id: "1",
      church_id: "c-1",
      name: "Life Betel",
      leader_person_id: "p-1",
      leader_name: "Marcos Paulo",
      weekday: "terca",
      is_active: true,
      participants_count: 8,
      created_at: "2026-01-01",
    },
    {
      id: "2",
      church_id: "c-1",
      name: "Life Ebenézer",
      leader_person_id: "p-2",
      leader_name: "Ana Cláudia",
      weekday: "quarta",
      is_active: true,
      participants_count: 12,
      created_at: "2026-01-01",
    },
  ];

  const tercaLifes = sampleList.filter((l) => l.weekday === "terca");
  assert.strictEqual(tercaLifes.length, 1);
  assert.strictEqual(tercaLifes[0]?.name, "Life Betel");

  const searchMarcos = sampleList.filter((l) => l.leader_name.includes("Marcos"));
  assert.strictEqual(searchMarcos.length, 1);
});

test("Lifes / Células: 5. Isolação do contrato sem dependência de migração remota", () => {
  // Confirma que a tipagem independe de tabelas ainda não migradas no Supabase
  const days: Weekday[] = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
  assert.strictEqual(days.length, 7);
});

test("Lifes / Células: 6. createLifeAction valida campos obrigatórios e permissão RBAC", async () => {
  const { createLifeAction } = await import("../src/app/lifes/actions");

  // Rejeita nome vazio
  const emptyForm = new FormData();
  const resEmpty = await createLifeAction(emptyForm);
  assert.ok(resEmpty?.error?.includes("Informe o nome"));

  // Rejeita papel não autorizado
  const validForm = new FormData();
  validForm.append("name", "Life Renovo");
  validForm.append("neighborhood", "Centro");
  validForm.append("meeting_day", "quarta");

  const unauthDeps = {
    supabaseClient: {
      from: () => ({
        eq: () => unauthDeps.supabaseClient.from(),
        insert: async () => ({ error: null }),
      }),
    },
    contextResult: {
      ok: true as const,
      context: {
        churchId: "c-123",
        userId: "u-123",
        role: "member" as const,
        displayName: "Membro",
      },
    },
  };

  const resUnauth = await createLifeAction(validForm, unauthDeps as any);
  assert.ok(resUnauth?.error?.includes("não tem permissão"));

  // Sucesso para pastor/liderança com vínculo automático de church_id
  let insertedPayload: any = null;
  let revalidatedPath: string | null = null;

  const authDeps = {
    supabaseClient: {
      from: (table: string) => ({
        eq: () => authDeps.supabaseClient.from(table),
        insert: async (payload: any) => {
          insertedPayload = payload;
          return { error: null };
        },
      }),
    },
    contextResult: {
      ok: true as const,
      context: {
        churchId: "church-teste-uuid",
        userId: "u-123",
        role: "pastor" as const,
        displayName: "Pastor Local",
      },
    },
    revalidate: (p: string) => {
      revalidatedPath = p;
    },
  };

  const resSuccess = await createLifeAction(validForm, authDeps as any);
  assert.strictEqual(resSuccess?.success, true);
  assert.strictEqual(insertedPayload?.church_id, "church-teste-uuid");
  assert.strictEqual(insertedPayload?.name, "Life Renovo");
  assert.strictEqual(insertedPayload?.neighborhood, "Centro");
  assert.strictEqual(insertedPayload?.meeting_day, "quarta");
  assert.strictEqual(revalidatedPath, "/lifes");
});

test("Lifes / Células: 7. Encontros, presença e multiplicação (actions + migration 202611210007)", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { recordLifeMeetingAction, multiplyLifeGroupAction } = await import("../src/app/lifes/actions");

  const sqlPath = path.join(
    process.cwd(),
    "supabase",
    "proposed_migrations",
    "202611210007_life_meetings_attendance_and_multiplication.sql",
  );
  assert.ok(fs.existsSync(sqlPath));
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.ok(sql.includes("public.life_meetings"));
  assert.ok(sql.includes("public.life_meeting_attendances"));
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sql.includes("record_life_meeting_with_attendance"));
  assert.ok(sql.includes("multiply_life_group"));
  assert.ok(sql.includes("'relationship'"));
  assert.ok(!sql.includes("'discipleship'"));

  const validLifeId = "11111111-1111-4111-8111-111111111111";
  const memberId = "22222222-2222-4222-8222-222222222222";
  let calledRpc: string | null = null;
  let calledArgs: any = null;

  const mockClient = {
    from: () => ({
      select: () => mockClient.from(),
      eq: () => mockClient.from(),
      maybeSingle: async () => ({
        data: {
          id: validLifeId,
          church_id: "church-1",
          leader_person_id: "leader-1",
          co_leader_person_id: null,
        },
        error: null,
      }),
      insert: async () => ({ error: null }),
    }),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calledRpc = fn;
      calledArgs = args;
      if (fn === "record_life_meeting_with_attendance") {
        return {
          data: { meeting_id: "m-1", present_count: 1, absent_count: 0, visitors_count: 2 },
          error: null,
        };
      }
      return {
        data: { new_life_id: "life-2", new_life_name: "Life Filha", transferred_count: 1 },
        error: null,
      };
    },
  };

  const deps = {
    supabaseClient: mockClient,
    contextResult: {
      ok: true as const,
      context: {
        churchId: "church-1",
        userId: "u-1",
        personId: "leader-1",
        role: "leader" as const,
        displayName: "Líder Life",
      },
    },
    revalidate: () => {},
  };

  const meetRes = await recordLifeMeetingAction(
    {
      lifeId: validLifeId,
      meetingDate: "2026-11-21",
      topic: "Comunhão",
      visitorsCount: 2,
      attendances: [{ person_id: memberId, present: true }],
    },
    deps as any,
  );
  assert.strictEqual(meetRes.success, true);
  assert.strictEqual(calledRpc, "record_life_meeting_with_attendance");
  assert.strictEqual(calledArgs.p_visitors_count, 2);

  const multRes = await multiplyLifeGroupAction(
    {
      sourceLifeId: validLifeId,
      newName: "Life Filha",
      newLeaderPersonId: memberId,
      memberPersonIds: [memberId],
    },
    deps as any,
  );
  assert.strictEqual(multRes.success, true);
  assert.strictEqual(calledRpc, "multiply_life_group");
  assert.strictEqual(multRes.transferredCount, 1);
});
