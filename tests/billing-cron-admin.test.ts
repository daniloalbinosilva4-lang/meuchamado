import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { createMercadoPagoCheckoutPreference } from "../src/lib/billing/mercadopago";
import { handleCronBilling } from "../src/app/api/cron/billing/route";
import {
  isPlatformAdminEmail,
  parsePlatformAdminEmails,
} from "../src/lib/auth/platform-admin";
import {
  handleGetAdminSubscriptions,
  handlePatchAdminSubscription,
} from "../src/app/api/admin/subscriptions/route";

test("1. Checkout Pro envia statement_descriptor = 'MEU CHAMADO'", async () => {
  let capturedBody: Record<string, unknown> | null = null;
  const mockFetch = (async (_url: string, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return new Response(
      JSON.stringify({ id: "pref-123", init_point: "https://mp.test/checkout" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;

  const res = await createMercadoPagoCheckoutPreference(
    {
      amountCents: 7990,
      title: "Plano Até 100 pessoas",
      description: "Assinatura mensal",
      externalReference: "mc-inv-1",
      payerEmail: "igreja@exemplo.org",
      payerDocument: { type: "CPF", digits: "12345678909", last4: "8909" },
      backUrlBase: "https://www.meuchamado.org",
    },
    { accessToken: "TEST-TOKEN", fetchImpl: mockFetch },
  );

  assert.equal(res.providerPreferenceId, "pref-123");
  assert.equal(capturedBody?.statement_descriptor, "MEU CHAMADO");
});

test("2. Cron /api/cron/billing exige CRON_SECRET, transiciona vencidos e deduplica e-mails", async () => {
  const unauthReq = new NextRequest("https://www.meuchamado.org/api/cron/billing");
  const unauthRes = await handleCronBilling(unauthReq, { cronSecret: "segredo-123" });
  assert.equal(unauthRes.status, 401);

  const now = new Date("2026-11-26T11:00:00.000Z");
  const updates: Array<{ id: string; payload: Record<string, unknown> }> = [];
  const insertedEvents = new Set<string>();
  const sentEmails: Array<{ to: string; subject: string; html: string }> = [];

  const subscriptions = [
    {
      id: "sub-1",
      church_id: "11111111-1111-4111-8111-111111111111",
      status: "trial",
      trial_ends_at: "2026-11-25T10:00:00.000Z", // vencido
      current_period_end: null,
      past_due_since: null,
      suspended_at: null,
      payer_email: "pastor1@igreja.org",
    },
    {
      id: "sub-2",
      church_id: "22222222-2222-4222-8222-222222222222",
      status: "active",
      trial_ends_at: "2026-10-01T00:00:00.000Z",
      current_period_end: "2026-11-24T10:00:00.000Z", // vencido há 2 dias -> past_due
      past_due_since: null,
      suspended_at: null,
      payer_email: "pastor2@igreja.org",
    },
    {
      id: "sub-3",
      church_id: "33333333-3333-4333-8333-333333333333",
      status: "active",
      trial_ends_at: "2026-10-01T00:00:00.000Z",
      current_period_end: "2026-11-19T10:00:00.000Z", // vencido há 7 dias (>5d) -> suspended
      past_due_since: null,
      suspended_at: null,
      payer_email: "pastor3@igreja.org",
    },
    {
      id: "sub-4",
      church_id: "44444444-4444-4444-8444-444444444444",
      status: "trial",
      trial_ends_at: "2026-12-03T11:00:00.000Z", // exatamente 7 dias
      current_period_end: null,
      past_due_since: null,
      suspended_at: null,
      payer_email: "pastor4@igreja.org",
    },
  ];

  const mockAdmin = {
    from: (table: string) => {
      if (table === "church_subscriptions") {
        return {
          select: () => Promise.resolve({ data: subscriptions, error: null }),
          update: (payload: Record<string, unknown>) => ({
            eq: (_col: string, id: string) => {
              updates.push({ id, payload });
              return Promise.resolve({ error: null });
            },
          }),
        };
      }
      if (table === "churches") {
        return {
          select: () => ({
            in: () =>
              Promise.resolve({
                data: [
                  { id: "11111111-1111-4111-8111-111111111111", name: "Igreja 1" },
                  { id: "22222222-2222-4222-8222-222222222222", name: "Igreja 2" },
                  { id: "33333333-3333-4333-8333-333333333333", name: "Igreja 3" },
                  { id: "44444444-4444-4444-8444-444444444444", name: "Igreja 4" },
                ],
                error: null,
              }),
          }),
        };
      }
      if (table === "church_memberships") {
        return {
          select: () => ({
            in: () => ({
              in: () => ({
                eq: () => Promise.resolve({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "billing_webhook_events") {
        return {
          insert: (payload: Record<string, unknown>) => {
            const key = String(payload.provider_event_id);
            if (insertedEvents.has(key)) {
              return Promise.resolve({ error: { code: "23505", message: "duplicate key" } });
            }
            insertedEvents.add(key);
            return Promise.resolve({ error: null });
          },
        };
      }
      return {};
    },
  };

  const mockFetch = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      to: string[];
      subject: string;
      html: string;
    };
    sentEmails.push({ to: body.to[0], subject: body.subject, html: body.html });
    return new Response(JSON.stringify({ id: "email-ok" }), { status: 200 });
  }) as typeof fetch;

  const authReq = new NextRequest("https://www.meuchamado.org/api/cron/billing", {
    headers: { Authorization: "Bearer segredo-123" },
  });

  const firstRes = await handleCronBilling(authReq, {
    adminSupabaseClient: mockAdmin as never,
    cronSecret: "segredo-123",
    resendApiKey: "re_test_key",
    resendFromEmail: "contato@meuchamado.org",
    fetchImpl: mockFetch,
    now,
  });

  assert.equal(firstRes.status, 200);
  const firstJson = await firstRes.json();
  assert.equal(firstJson.transitions.toPastDue, 1);
  assert.equal(firstJson.transitions.toExpired, 2);
  assert.equal(firstJson.emailsSent, 4);
  assert.ok(sentEmails.every((e) => e.html.includes("https://www.meuchamado.org/assinatura")));

  // Segunda execução no mesmo dia NÃO deve reenviar e-mails (deduplicação)
  const secondRes = await handleCronBilling(authReq, {
    adminSupabaseClient: mockAdmin as never,
    cronSecret: "segredo-123",
    resendApiKey: "re_test_key",
    resendFromEmail: "contato@meuchamado.org",
    fetchImpl: mockFetch,
    now,
  });
  const secondJson = await secondRes.json();
  assert.equal(secondJson.emailsSent, 0);
  assert.equal(secondJson.emailsSkippedDuplicate, 4);
});

test("3. Super Admin: PLATFORM_ADMIN_EMAILS e API /api/admin/subscriptions protegem e permitem ações", async () => {
  assert.deepEqual(
    parsePlatformAdminEmails(" DaniloAlbino@live.com, outro@meuchamado.org "),
    ["daniloalbino@live.com", "outro@meuchamado.org"],
  );
  assert.equal(
    isPlatformAdminEmail("DANILOALBINO@live.com", "daniloalbino@live.com"),
    true,
  );
  assert.equal(
    isPlatformAdminEmail("intruso@igreja.org", "daniloalbino@live.com"),
    false,
  );

  const req = new NextRequest("https://www.meuchamado.org/api/admin/subscriptions");
  const forbiddenRes = await handleGetAdminSubscriptions(req, {
    authResult: { ok: false, reason: "forbidden", email: "intruso@igreja.org" },
  });
  assert.equal(forbiddenRes.status, 403);

  let upsertedPayload: Record<string, unknown> | null = null;
  const mockAdmin = {
    from: (table: string) => {
      if (table === "churches") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: "11111111-1111-4111-8111-111111111111",
                    name: "Kadosh Mogi",
                    created_at: "2026-11-01T00:00:00.000Z",
                  },
                  error: null,
                }),
            }),
          }),
        };
      }
      if (table === "church_subscriptions") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: null, error: null }),
            }),
          }),
          upsert: (payload: Record<string, unknown>) => {
            upsertedPayload = payload;
            return Promise.resolve({ error: null });
          },
        };
      }
      return {};
    },
    rpc: () => Promise.resolve({ data: 2150, error: null }),
  };

  const patchReq = new NextRequest("https://www.meuchamado.org/api/admin/subscriptions", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      churchId: "11111111-1111-4111-8111-111111111111",
      action: "set_custom_price",
      customMonthlyPriceCents: 24990,
    }),
  });

  const patchRes = await handlePatchAdminSubscription(patchReq, {
    authResult: { ok: true, userId: "admin-1", email: "daniloalbino@live.com" },
    adminSupabaseClient: mockAdmin as never,
  });

  assert.equal(patchRes.status, 200);
  assert.equal(upsertedPayload?.custom_monthly_price_cents, 24990);
  assert.equal(upsertedPayload?.plan_tier_code, "enterprise_custom");
});

test("4. Configs vercel.json, .env.example e link discreto no AuthenticatedShell estão corretos", () => {
  const vercelJson = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8"),
  ) as { crons?: Array<{ path: string; schedule: string }> };
  assert.ok(
    vercelJson.crons?.some(
      (c) => c.path === "/api/cron/billing" && c.schedule === "0 11 * * *",
    ),
  );

  const envExample = fs.readFileSync(path.join(process.cwd(), ".env.example"), "utf8");
  assert.match(envExample, /CRON_SECRET=/);
  assert.match(envExample, /PLATFORM_ADMIN_EMAILS=/);

  const shellSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/layout/AuthenticatedShell.tsx"),
    "utf8",
  );
  assert.match(shellSource, /showPlatformAdminLink/);
  assert.match(shellSource, /\/admin\/assinaturas/);
  assert.match(shellSource, /Admin Assinaturas/);
});
