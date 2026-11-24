import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import {
  canViewPastoralConfidential,
  filterEventsByVisibilityRole,
  filterDiscipleshipItemsByRoleAndScope,
} from "@/types/discipleship";
import {
  assignDisciplerAction,
  recordDiscipleshipMeetingAction,
} from "@/app/discipulado/actions";

const CHURCH_ID = "11111111-1111-1111-1111-111111111111";
const DISCIPLE_1 = "22222222-2222-2222-2222-222222222222";
const DISCIPLE_2 = "33333333-3333-3333-3333-333333333333";
const DISCIPLER_A = "44444444-4444-4444-4444-444444444444";
const DISCIPLER_B = "55555555-5555-5555-5555-555555555555";
const JOURNEY_1 = "66666666-6666-6666-6666-666666666666";
const MEMBERSHIP_A = "77777777-7777-7777-7777-777777777777";
const USER_ID = "88888888-8888-8888-8888-888888888888";

function createContext(
  role: "owner" | "administrator" | "pastor" | "leader" | "discipler" | "viewer",
  personId: string | null = DISCIPLER_A,
): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      authUserId: USER_ID,
      churchId: CHURCH_ID,
      role,
      membershipId: "mem-ctx",
      personId,
      displayName: "Usuário Teste",
    },
  };
}

test("Discipulado: 1. Discipulador visualiza estritamente pessoas sob seu cuidado direto", () => {
  const items = [
    { id: "j1", personId: DISCIPLE_1, responsiblePersonId: DISCIPLER_A },
    { id: "j2", personId: DISCIPLE_2, responsiblePersonId: DISCIPLER_B },
    { id: "j3", personId: "unassigned", responsiblePersonId: null },
  ];

  const forDisciplerA = filterDiscipleshipItemsByRoleAndScope(items, "discipler", DISCIPLER_A, "all");
  assert.strictEqual(forDisciplerA.length, 1);
  assert.strictEqual(forDisciplerA[0]?.personId, DISCIPLE_1);

  const forPastorAll = filterDiscipleshipItemsByRoleAndScope(items, "pastor", "pastor-1", "all");
  assert.strictEqual(forPastorAll.length, 3);

  const forLeaderUnassigned = filterDiscipleshipItemsByRoleAndScope(items, "leader", "leader-1", "unassigned");
  assert.strictEqual(forLeaderUnassigned.length, 1);
  assert.strictEqual(forLeaderUnassigned[0]?.personId, "unassigned");
});

test("Discipulado: 2. Eventos com visibility = 'pastoral' ficam ocultos para quem não é pastor/owner", () => {
  const events = [
    { id: "e1", title: "Encontro Semanal", visibility: "leaders" },
    { id: "e2", title: "Nota Confidencial de Discipulado", visibility: "pastoral" },
  ];

  assert.strictEqual(canViewPastoralConfidential("pastor"), true);
  assert.strictEqual(canViewPastoralConfidential("owner"), true);
  assert.strictEqual(canViewPastoralConfidential("leader"), false);
  assert.strictEqual(canViewPastoralConfidential("discipler"), false);
  assert.strictEqual(canViewPastoralConfidential("administrator"), false);

  const visibleToDiscipler = filterEventsByVisibilityRole(events, "discipler");
  assert.strictEqual(visibleToDiscipler.length, 1);
  assert.strictEqual(visibleToDiscipler[0]?.id, "e1");

  const visibleToLeader = filterEventsByVisibilityRole(events, "leader");
  assert.strictEqual(visibleToLeader.length, 1);

  const visibleToPastor = filterEventsByVisibilityRole(events, "pastor");
  assert.strictEqual(visibleToPastor.length, 2);
});

test("Discipulado: 3. assignDisciplerAction permite líder/pastor atribuir discipulador no motor canônico", async () => {
  const fd = new FormData();
  fd.set("person_journey_id", JOURNEY_1);
  fd.set("person_id", DISCIPLE_1);
  fd.set("membership_id", MEMBERSHIP_A);

  const denied = await assignDisciplerAction(fd, {
    contextResult: createContext("discipler"),
    revalidate: () => {},
  });
  assert.ok(denied.error && denied.error.includes("permissão"));

  const mockSupabase = {
    rpc: async (fn: string, params: Record<string, unknown>) => {
      assert.strictEqual(fn, "assign_journey_responsible");
      assert.strictEqual(params.target_person_journey_id, JOURNEY_1);
      assert.strictEqual(params.target_membership_id, MEMBERSHIP_A);
      return {
        data: [
          {
            person_journey_id: JOURNEY_1,
            person_id: DISCIPLE_1,
            responsible_person_id: DISCIPLER_A,
            responsible_name: "Discipulador A",
          },
        ],
        error: null,
      };
    },
    from: () => ({
      select: () => Promise.resolve({ data: null, error: null }),
      insert: () => Promise.resolve({ data: null, error: null }),
      update: () => Promise.resolve({ data: null, error: null }),
    }),
  };

  const ok = await assignDisciplerAction(fd, {
    supabaseClient: mockSupabase,
    adminClient: mockSupabase,
    contextResult: createContext("leader"),
    revalidate: () => {},
  });
  assert.strictEqual(ok.success, true);
  assert.strictEqual(ok.responsiblePersonId, DISCIPLER_A);
});

test("Discipulado: 4. recordDiscipleshipMeetingAction grava encontro com visibilidade segregada e bloqueia discipulador alheio", async () => {
  const insertedEvents: Array<Record<string, unknown>> = [];
  let insertedNextStep: Record<string, unknown> | null = null;

  const mockClientForDisciplerB = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: JOURNEY_1, responsible_person_id: DISCIPLER_A },
              error: null,
            }),
          }),
        }),
      }),
      insert: () => Promise.resolve({ data: null, error: null }),
      update: () => Promise.resolve({ data: null, error: null }),
    }),
  };

  const fd = new FormData();
  fd.set("person_id", DISCIPLE_1);
  fd.set("person_journey_id", JOURNEY_1);
  fd.set("title", "Encontro 1 - Fundamentos");
  fd.set("summary", "Estudamos o capítulo 1.");
  fd.set("pastoral_note", "Situação familiar confidencial.");
  fd.set("create_next_step", "true");
  fd.set("next_step_title", "Ler João 3");

  const blocked = await recordDiscipleshipMeetingAction(fd, {
    supabaseClient: mockClientForDisciplerB,
    adminClient: mockClientForDisciplerB,
    contextResult: createContext("discipler", DISCIPLER_B),
    revalidate: () => {},
  });
  assert.ok(blocked.error && blocked.error.includes("próprios discípulos"));

  const mockClientSuccess = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: JOURNEY_1, responsible_person_id: DISCIPLER_A },
              error: null,
            }),
          }),
        }),
        in: () => Promise.resolve({ data: [{ id: "et-1", internal_key: "discipleship_meeting" }], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "journey_events") insertedEvents.push(payload);
        if (table === "next_steps") insertedNextStep = payload;
        return {
          select: () => ({
            single: async () => ({ data: { id: `id-${insertedEvents.length}` }, error: null }),
          }),
        };
      },
      update: () => ({
        eq: () => ({
          eq: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
    }),
  };

  const ok = await recordDiscipleshipMeetingAction(fd, {
    supabaseClient: mockClientSuccess,
    adminClient: mockClientSuccess,
    contextResult: createContext("discipler", DISCIPLER_A),
    revalidate: () => {},
  });

  assert.strictEqual(ok.success, true);
  assert.strictEqual(insertedEvents.length, 2);
  assert.strictEqual(insertedEvents[0]?.origin, "discipleship");
  assert.strictEqual(insertedEvents[0]?.visibility, "leaders");
  assert.strictEqual(insertedEvents[1]?.origin, "discipleship");
  assert.strictEqual(insertedEvents[1]?.visibility, "pastoral");
  assert.ok(insertedNextStep);
  assert.strictEqual((insertedNextStep as Record<string, unknown> | null)?.action_key, "start_discipleship");
});

test("Discipulado: 5. Migration SQL não cria tabelas paralelas e protege search_path", () => {
  const sqlPath = path.join(
    process.cwd(),
    "supabase",
    "proposed_migrations",
    "202611210003_discipleship_meetings_and_visibility.sql",
  );
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.strictEqual(/CREATE TABLE.*discipleship/i.test(sql), false);
  assert.ok(sql.includes("SECURITY DEFINER"));
  assert.ok(sql.includes("SET search_path = public, pg_temp"));
  assert.ok(sql.includes("discipleship_meeting"));
  assert.ok(sql.includes("record_discipleship_meeting"));
});
