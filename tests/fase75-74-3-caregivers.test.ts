import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import {
  upsertCaregiverProfileAction,
  assignCaregiverAction,
  registerCaregiverFollowUpAction,
} from "@/app/cuidados/actions";

const CHURCH_ID = "11111111-1111-1111-1111-111111111111";
const CAREGIVER_PERSON_ID = "22222222-2222-2222-2222-222222222222";
const VISITOR_PERSON_ID = "33333333-3333-3333-3333-333333333333";
const PROFILE_ID = "44444444-4444-4444-4444-444444444444";
const USER_ID = "55555555-5555-5555-5555-555555555555";

function createContext(
  role: "pastor" | "leader" | "volunteer" | "viewer" = "leader",
  personId: string | null = CAREGIVER_PERSON_ID,
): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      authUserId: USER_ID,
      churchId: CHURCH_ID,
      role,
      membershipId: "mem-1",
      personId,
      displayName: "Teste",
    },
  };
}

test("75.74.3 upsertCaregiverProfileAction: apenas liderança aprova cuidador", async () => {
  const fd = new FormData();
  fd.set("person_id", CAREGIVER_PERSON_ID);
  fd.set("status", "approved");
  fd.set("max_care_load", "5");

  const denied = await upsertCaregiverProfileAction(fd, {
    contextResult: createContext("volunteer"),
    revalidate: () => {},
  });
  assert.ok(denied.error && denied.error.includes("liderança"));

  let savedPayload: Record<string, unknown> | null = null;
  const mockClient = {
    from: () => ({
      select: () => Promise.resolve({ data: null, error: null }),
      insert: (payload: Record<string, unknown>) => {
        savedPayload = payload;
        return {
          select: () => ({
            single: async () => ({ data: { id: PROFILE_ID }, error: null }),
          }),
        };
      },
      update: () => Promise.resolve({ data: null, error: null }),
    }),
  };

  const ok = await upsertCaregiverProfileAction(fd, {
    supabaseClient: mockClient,
    adminClient: mockClient,
    contextResult: createContext("pastor"),
    revalidate: () => {},
  });
  assert.strictEqual(ok.success, true);
  assert.strictEqual((savedPayload as Record<string, unknown> | null)?.status, "approved");
});

test("75.74.3 assignCaregiverAction: rejeita cuidador não aprovado e nunca altera people.primary_leader_id", async () => {
  const touchedTables: string[] = [];

  const mockUnapprovedClient = {
    from: (table: string) => {
      touchedTables.push(table);
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: PROFILE_ID,
                  person_id: CAREGIVER_PERSON_ID,
                  status: "pending",
                  supervisor_person_id: null,
                  max_care_load: 5,
                },
                error: null,
              }),
            }),
          }),
        }),
        insert: () => Promise.resolve({ data: null, error: null }),
        update: () => Promise.resolve({ data: null, error: null }),
      };
    },
  };

  const fd = new FormData();
  fd.set("person_id", VISITOR_PERSON_ID);
  fd.set("caregiver_profile_id", PROFILE_ID);

  const rejected = await assignCaregiverAction(fd, {
    supabaseClient: mockUnapprovedClient,
    adminClient: mockUnapprovedClient,
    contextResult: createContext("leader"),
    revalidate: () => {},
  });

  assert.ok(rejected.error && rejected.error.includes("aprovados"));
  assert.strictEqual(touchedTables.includes("people"), false);

  const approvedTouched: string[] = [];
  const mockApprovedClient = {
    from: (table: string) => {
      approvedTouched.push(table);
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: PROFILE_ID,
                  person_id: CAREGIVER_PERSON_ID,
                  status: "approved",
                  supervisor_person_id: null,
                  max_care_load: 5,
                },
                error: null,
              }),
            }),
          }),
        }),
        update: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ data: null, error: null }),
            }),
          }),
        }),
        insert: () => ({
          select: () => ({
            single: async () => ({ data: { id: "assign-1" }, error: null }),
          }),
        }),
      };
    },
  };

  const ok = await assignCaregiverAction(fd, {
    supabaseClient: mockApprovedClient,
    adminClient: mockApprovedClient,
    contextResult: createContext("leader"),
    revalidate: () => {},
  });

  assert.strictEqual(ok.success, true);
  assert.strictEqual(approvedTouched.includes("people"), false);
});

test("75.74.3 registerCaregiverFollowUpAction: bloqueia cuidador para pessoa não vinculada e cria encaminhamento pastoral restrito", async () => {
  const mockNoAssignment = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      }),
      insert: () => Promise.resolve({ data: null, error: null }),
      update: () => Promise.resolve({ data: null, error: null }),
    }),
  };

  const fd = new FormData();
  fd.set("person_id", VISITOR_PERSON_ID);
  fd.set("mode", "pastoral_referral");
  fd.set("notes", "Necessita conversa com o pastor.");

  const denied = await registerCaregiverFollowUpAction(fd, {
    supabaseClient: mockNoAssignment,
    adminClient: mockNoAssignment,
    contextResult: createContext("volunteer", CAREGIVER_PERSON_ID),
    revalidate: () => {},
  });
  assert.ok(denied.error && denied.error.includes("ativamente vinculadas"));

  let createdStep: Record<string, unknown> | null = null;
  const mockAssigned = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () =>
              Promise.resolve({
                data:
                  table === "person_caregiver_assignments"
                    ? [{ id: "assign-1", caregiver_profile_id: PROFILE_ID, supervisor_person_id: "sup-1" }]
                    : [],
                error: null,
              }),
            maybeSingle: async () => ({
              data: { id: PROFILE_ID, status: "approved" },
              error: null,
            }),
          }),
        }),
      }),
      insert: (payload: Record<string, unknown>) => {
        createdStep = payload;
        return {
          select: () => ({
            single: async () => ({ data: { id: "step-cg-1" }, error: null }),
          }),
        };
      },
      update: () => Promise.resolve({ data: null, error: null }),
    }),
  };

  const ok = await registerCaregiverFollowUpAction(fd, {
    supabaseClient: mockAssigned,
    adminClient: mockAssigned,
    contextResult: createContext("volunteer", CAREGIVER_PERSON_ID),
    revalidate: () => {},
  });

  assert.strictEqual(ok.success, true);
  assert.strictEqual((createdStep as Record<string, unknown> | null)?.visibility, "pastoral");
  assert.strictEqual((createdStep as Record<string, unknown> | null)?.origin, "module");
});

test("75.74.3 Migration SQL: valida RLS, índice único active e ausência de alteração em primary_leader_id", () => {
  const sqlPath = path.join(
    process.cwd(),
    "supabase",
    "proposed_migrations",
    "202611210002_caregiver_profiles_and_assignments.sql",
  );
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sql.includes("uq_person_caregiver_active_assignment"));
  assert.ok(sql.includes("SECURITY DEFINER"));
  assert.ok(sql.includes("SET search_path = public, pg_temp"));
  assert.ok(!sql.includes("UPDATE public.people"));
});
