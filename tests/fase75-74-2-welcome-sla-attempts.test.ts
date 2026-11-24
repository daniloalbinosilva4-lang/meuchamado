import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import { classifyWelcomeSla, buildWhatsAppContactUrl } from "@/lib/visitors/sla";
import {
  registerWelcomeAttemptAction,
  escalateWelcomeStepAction,
} from "@/app/visitantes/actions";

const CHURCH_ID = "11111111-1111-1111-1111-111111111111";
const PERSON_ID = "22222222-2222-2222-2222-222222222222";
const STEP_ID = "33333333-3333-3333-3333-333333333333";
const LEADER_ID = "44444444-4444-4444-4444-444444444444";
const USER_ID = "55555555-5555-5555-5555-555555555555";

function createContext(role: "pastor" | "leader" | "volunteer" | "viewer" = "leader"): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      authUserId: USER_ID,
      churchId: CHURCH_ID,
      role,
      membershipId: "mem-1",
      personId: LEADER_ID,
      displayName: "Líder Teste",
    },
  };
}

test("75.74.2 SLA: classifica corretamente vencido, atenção (<4h), no prazo e concluído", () => {
  const ref = new Date("2026-11-21T12:00:00.000Z");

  const overdue = classifyWelcomeSla("2026-11-21T10:00:00.000Z", "pending", ref);
  assert.strictEqual(overdue.level, "overdue");
  assert.ok(overdue.label.includes("Vencido"));

  const warning = classifyWelcomeSla("2026-11-21T15:30:00.000Z", "in_progress", ref);
  assert.strictEqual(warning.level, "warning_4h");
  assert.ok(warning.label.includes("Atenção"));

  const onTrack = classifyWelcomeSla("2026-11-22T10:00:00.000Z", "pending", ref);
  assert.strictEqual(onTrack.level, "on_track");

  const completed = classifyWelcomeSla("2026-11-21T10:00:00.000Z", "completed", ref);
  assert.strictEqual(completed.level, "completed");
});

test("75.74.2 WhatsApp Link: gera wa.me apenas com consentimento granted e canal compatível", () => {
  const url = buildWhatsAppContactUrl({
    phone: "(11) 98888-7777",
    visitorName: "Maria Clara",
    consentStatus: "granted",
    channelPreference: "whatsapp",
  });
  assert.ok(url && url.startsWith("https://wa.me/5511988887777?text="));

  assert.strictEqual(
    buildWhatsAppContactUrl({
      phone: "(11) 98888-7777",
      visitorName: "Maria Clara",
      consentStatus: "denied",
      channelPreference: "whatsapp",
    }),
    null,
  );

  assert.strictEqual(
    buildWhatsAppContactUrl({
      phone: "(11) 98888-7777",
      visitorName: "Maria Clara",
      consentStatus: "granted",
      channelPreference: "email",
    }),
    null,
  );
});

test("75.74.2 registerWelcomeAttemptAction: bloqueia tentativa se consentimento não for granted", async () => {
  const mockClient = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () =>
              Promise.resolve({
                data: table === "person_contact_consents" ? [{ id: "c1", status: "revoked" }] : [],
                error: null,
              }),
          }),
        }),
      }),
      insert: () => {
        throw new Error("Não deve inserir tentativa sem consentimento granted");
      },
      update: () => {
        throw new Error("Não deve atualizar sem consentimento granted");
      },
    }),
  };

  const fd = new FormData();
  fd.set("person_id", PERSON_ID);
  fd.set("next_step_id", STEP_ID);
  fd.set("channel", "whatsapp");
  fd.set("outcome", "contacted");

  const res = await registerWelcomeAttemptAction(fd, {
    supabaseClient: mockClient,
    adminClient: mockClient,
    contextResult: createContext("volunteer"),
    revalidate: () => {},
  });

  assert.ok(res.error && res.error.includes("consentimento ativo"));
});

test("75.74.2 registerWelcomeAttemptAction: marca next_step como completed quando outcome = contacted", async () => {
  let updatedStepPayload: Record<string, unknown> | null = null;
  let insertedAttempt: Record<string, unknown> | null = null;

  const mockClient = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () =>
              Promise.resolve({
                data: table === "person_contact_consents" ? [{ id: "c1", status: "granted" }] : [],
                error: null,
              }),
          }),
        }),
      }),
      insert: (payload: Record<string, unknown>) => {
        insertedAttempt = payload;
        return {
          select: () => ({
            single: async () => ({ data: { id: "att-1" }, error: null }),
          }),
        };
      },
      update: (payload: Record<string, unknown>) => {
        updatedStepPayload = payload;
        return {
          eq: () => ({
            eq: () => Promise.resolve({ data: null, error: null }),
          }),
        };
      },
    }),
  };

  const fd = new FormData();
  fd.set("person_id", PERSON_ID);
  fd.set("next_step_id", STEP_ID);
  fd.set("channel", "whatsapp");
  fd.set("outcome", "contacted");
  fd.set("notes", "Conversou por WhatsApp e confirmou presença domingo");

  const res = await registerWelcomeAttemptAction(fd, {
    supabaseClient: mockClient,
    adminClient: mockClient,
    contextResult: createContext("volunteer"),
    revalidate: () => {},
  });

  assert.strictEqual(res.success, true);
  assert.strictEqual(res.nextStepStatus, "completed");
  assert.ok(insertedAttempt);
  assert.strictEqual((updatedStepPayload as Record<string, unknown> | null)?.status, "completed");
});

test("75.74.2 registerWelcomeAttemptAction: outcome = opted_out revoga consentimento e cancela tarefa", async () => {
  const updatedTables: Array<{ table: string; payload: Record<string, unknown> }> = [];

  const mockClient = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () =>
              Promise.resolve({
                data: table === "person_contact_consents" ? [{ id: "c1", status: "granted" }] : [],
                error: null,
              }),
          }),
        }),
      }),
      insert: () => ({
        select: () => ({
          single: async () => ({ data: { id: "att-2" }, error: null }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        updatedTables.push({ table, payload });
        const filterChain = {
          eq: () => filterChain,
          in: () => Promise.resolve({ data: null, error: null }),
          then: (resolve: (val: unknown) => void) => resolve({ data: null, error: null }),
        };
        return filterChain;
      },
    }),
  };

  const fd = new FormData();
  fd.set("person_id", PERSON_ID);
  fd.set("next_step_id", STEP_ID);
  fd.set("channel", "phone_call");
  fd.set("outcome", "opted_out");

  const res = await registerWelcomeAttemptAction(fd, {
    supabaseClient: mockClient,
    adminClient: mockClient,
    contextResult: createContext("leader"),
    revalidate: () => {},
  });

  assert.strictEqual(res.success, true);
  assert.strictEqual(res.consentRevoked, true);
  assert.strictEqual(res.nextStepStatus, "cancelled");
  assert.ok(updatedTables.some((u) => u.table === "person_contact_consents" && u.payload.status === "revoked"));
  assert.ok(updatedTables.some((u) => u.table === "next_steps" && u.payload.status === "cancelled"));
});

test("75.74.2 escalateWelcomeStepAction: restringe escalonamento à liderança e grava histórico", async () => {
  const fd = new FormData();
  fd.set("next_step_id", STEP_ID);
  fd.set("responsible_person_id", LEADER_ID);
  fd.set("person_id", PERSON_ID);
  fd.set("reason", "SLA vencido");

  const denied = await escalateWelcomeStepAction(fd, {
    contextResult: createContext("volunteer"),
    revalidate: () => {},
  });
  assert.ok(denied.error && denied.error.includes("liderança"));

  let updatedStep: Record<string, unknown> | null = null;
  const mockClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: STEP_ID,
                person_id: PERSON_ID,
                responsible_person_id: null,
                due_at: "2026-11-20T10:00:00.000Z",
                metadata: {},
              },
              error: null,
            }),
          }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        updatedStep = payload;
        return {
          eq: () => ({
            eq: () => Promise.resolve({ data: null, error: null }),
          }),
        };
      },
    }),
  };

  const ok = await escalateWelcomeStepAction(fd, {
    supabaseClient: mockClient,
    adminClient: mockClient,
    contextResult: createContext("leader"),
    revalidate: () => {},
  });

  assert.strictEqual(ok.success, true);
  assert.strictEqual((updatedStep as Record<string, unknown> | null)?.responsible_person_id, LEADER_ID);
  assert.strictEqual((updatedStep as Record<string, unknown> | null)?.priority, "urgent");
});

test("75.74.2 Migration SQL: valida RLS, SECURITY DEFINER, search_path e revoke anon", () => {
  const sqlPath = path.join(
    process.cwd(),
    "supabase",
    "proposed_migrations",
    "202611210001_welcome_contact_attempts_and_sla.sql",
  );
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sql.includes("SECURITY DEFINER"));
  assert.ok(sql.includes("SET search_path = public, pg_temp"));
  assert.ok(sql.includes("FROM anon"));
  assert.ok(sql.includes("welcome_contact_attempts"));
});
