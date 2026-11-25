import test from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import {
  DEFAULT_BILLING_PLAN_TIERS,
  TRIAL_DURATION_DAYS,
  calculateEngagedPeopleCount,
  createInitialTrialWindow,
  evaluateBillingAccessPolicy,
  evaluateSubscriptionLifecycle,
  formatBrlCents,
  resolveBillingPlanTier,
  resolveMercadoPagoPaymentTransition,
  type SubscriptionLifecycleSnapshot,
} from "../src/lib/billing";
import {
  normalizeTaxDocument,
  verifyMercadoPagoWebhookSignature,
} from "../src/lib/billing/mercadopago";
import {
  requireChurchWriteAccess,
  type BillingAccessStateRow,
} from "../src/lib/billing/guard";
import { handleCreateBillingCheckout } from "../src/app/api/billing/checkout/route";
import { handleMercadoPagoWebhook } from "../src/app/api/webhooks/mercadopago/route";
import { handleCreatePerson } from "../src/app/api/pessoas/route";
import { createMinistry } from "../src/app/ministerios/actions";
import { proxy } from "../src/proxy";

const REPO_ROOT = path.resolve(__dirname, "..");

// ==============================================================================
// 1. CÁLCULO DE FAIXAS POR PESSOAS ENGAJADAS
// ==============================================================================

test("Monetização — Faixas: 1. Enquadra corretamente todas as fronteiras comerciais (0 até >2.000)", () => {
  const cases = [
    { count: 0, code: "tier_100", cents: 7990, label: "R$ 79,90/mês", custom: false },
    { count: 1, code: "tier_100", cents: 7990, label: "R$ 79,90/mês", custom: false },
    { count: 100, code: "tier_100", cents: 7990, label: "R$ 79,90/mês", custom: false },
    { count: 101, code: "tier_500", cents: 9990, label: "R$ 99,90/mês", custom: false },
    { count: 500, code: "tier_500", cents: 9990, label: "R$ 99,90/mês", custom: false },
    { count: 501, code: "tier_2000", cents: 13990, label: "R$ 139,90/mês", custom: false },
    { count: 2000, code: "tier_2000", cents: 13990, label: "R$ 139,90/mês", custom: false },
    { count: 2001, code: "enterprise_custom", cents: null, label: "Sob consulta", custom: true },
    { count: 10000, code: "enterprise_custom", cents: null, label: "Sob consulta", custom: true },
  ] as const;

  for (const item of cases) {
    const resolved = resolveBillingPlanTier(item.count);
    assert.strictEqual(resolved.tier.code, item.code, `Faixa incorreta para ${item.count} pessoas`);
    assert.strictEqual(resolved.effectiveMonthlyPriceCents, item.cents);
    assert.strictEqual(resolved.formattedMonthlyPrice, item.label);
    assert.strictEqual(resolved.requiresCustomQuote, item.custom);
  }
});

test("Monetização — Faixas: 2. Suporta valor negociado/configurável para igrejas acima de 2.000 pessoas", () => {
  const resolved = resolveBillingPlanTier(2450, {
    customMonthlyPriceCents: 29990,
  });

  assert.strictEqual(resolved.tier.code, "enterprise_custom");
  assert.strictEqual(resolved.effectiveMonthlyPriceCents, 29990);
  assert.strictEqual(resolved.requiresCustomQuote, false);
  assert.strictEqual(resolved.formattedMonthlyPrice, "R$ 299,90/mês");

  // Formatação com milhar
  assert.strictEqual(formatBrlCents(125000), "R$ 1.250,00");
});

test("Monetização — Faixas: 3. Rejeita contagens negativas ou não inteiras", () => {
  assert.throws(() => resolveBillingPlanTier(-1), RangeError);
  assert.throws(() => resolveBillingPlanTier(10.5), RangeError);
  assert.throws(() => resolveBillingPlanTier(Number.NaN), RangeError);
  assert.strictEqual(DEFAULT_BILLING_PLAN_TIERS.length, 4);
});

// ==============================================================================
// 2. CÁLCULO DEDUPLICADO DE PESSOAS ENGAJADAS (COUNT DISTINCT + MULTI-TENANT)
// ==============================================================================

test("Monetização — Engajamento: 4. Deduplica person_id entre Pequeno Grupo, Ministério e Departamento com isolamento por church_id", () => {
  const churchA = "church-a";
  const churchB = "church-b";

  const result = calculateEngagedPeopleCount({
    churchId: churchA,
    people: [
      { id: "p-1", churchId: churchA, situation: "member" }, // em Life + Ministério + Depto -> conta 1x
      { id: "p-2", churchId: churchA, situation: "active" }, // apenas líder de Life ativo -> conta 1x
      { id: "p-3", churchId: churchA, situation: "member" }, // apenas em Ministério ativo -> conta 1x
      { id: "p-4", churchId: churchA, situation: "member" }, // apenas em Departamento ativo -> conta 1x
      { id: "p-5", churchId: churchA, situation: "archived" }, // arquivada -> NÃO conta
      { id: "p-6", churchId: churchA, situation: "inactive" }, // inativa -> NÃO conta
      { id: "p-7", churchId: churchA, situation: "member" }, // em Life inativo e Ministério inativo -> NÃO conta
      { id: "p-8", churchId: churchB, situation: "member" }, // outra igreja -> NÃO conta
    ],
    lifes: [
      { id: "life-1", churchId: churchA, isActive: true, leaderPersonId: "p-2" },
      { id: "life-inactive", churchId: churchA, isActive: false, leaderPersonId: "p-7" },
      { id: "life-other-church", churchId: churchB, isActive: true, leaderPersonId: "p-8" },
    ],
    lifeMembers: [
      { lifeId: "life-1", personId: "p-1" },
      { lifeId: "life-1", personId: "p-5" }, // arquivada ignorada
      { lifeId: "life-inactive", personId: "p-7" },
      { lifeId: "life-other-church", personId: "p-8" },
    ],
    ministries: [
      { id: "min-1", churchId: churchA, isActive: true },
      { id: "min-inactive", churchId: churchA, isActive: false },
      { id: "min-other", churchId: churchB, isActive: true },
    ],
    ministryMemberships: [
      { churchId: churchA, ministryId: "min-1", personId: "p-1", status: "active" },
      { churchId: churchA, ministryId: "min-1", personId: "p-3", status: "active" },
      { churchId: churchA, ministryId: "min-1", personId: "p-6", status: "active" }, // inativa ignorada
      { churchId: churchA, ministryId: "min-1", personId: "p-7", status: "inactive" },
      { churchId: churchA, ministryId: "min-inactive", personId: "p-7", status: "active" },
      { churchId: churchB, ministryId: "min-other", personId: "p-8", status: "active" },
    ],
    departmentMemberships: [
      { churchId: churchA, personId: "p-1", isActive: true },
      { churchId: churchA, personId: "p-4", isActive: true },
      { churchId: churchA, personId: "p-7", isActive: false },
      { churchId: churchB, personId: "p-8", isActive: true },
    ],
  });

  assert.strictEqual(result.totalDistinct, 4);
  assert.deepStrictEqual(result.distinctPersonIds.sort(), ["p-1", "p-2", "p-3", "p-4"]);
  assert.strictEqual(result.fromLifesCount, 2); // p-1, p-2
  assert.strictEqual(result.fromMinistriesCount, 2); // p-1, p-3
  assert.strictEqual(result.fromDepartmentsCount, 2); // p-1, p-4
});

// ==============================================================================
// 3. TRIAL DE 30 DIAS E RÉGUA DE STATUS (trial -> past_due -> restricted -> suspended)
// ==============================================================================

test("Monetização — Régua: 5. Trial dura exatamente 30 dias com acesso completo e entra na régua após expirar", () => {
  const createdAt = new Date("2026-11-01T12:00:00.000Z");
  const { trialStartsAt, trialEndsAt } = createInitialTrialWindow(createdAt);

  assert.strictEqual(TRIAL_DURATION_DAYS, 30);
  assert.strictEqual(trialStartsAt.toISOString(), "2026-11-01T12:00:00.000Z");
  assert.strictEqual(trialEndsAt.toISOString(), "2026-12-01T12:00:00.000Z");

  const baseSnapshot: SubscriptionLifecycleSnapshot = {
    status: "trial",
    trialStartsAt,
    trialEndsAt,
  };

  // Dia 15 do trial -> trial ativo com 15 dias restantes
  const midTrial = evaluateSubscriptionLifecycle(baseSnapshot, "2026-11-16T12:00:00.000Z");
  assert.strictEqual(midTrial.effectiveStatus, "trial");
  assert.strictEqual(midTrial.statusChanged, false);
  assert.strictEqual(midTrial.daysRemainingInTrial, 15);
  assert.strictEqual(midTrial.daysOverdue, 0);

  // Último instante do dia 30 -> ainda trial
  const lastMoment = evaluateSubscriptionLifecycle(baseSnapshot, "2026-12-01T12:00:00.000Z");
  assert.strictEqual(lastMoment.effectiveStatus, "trial");
  assert.strictEqual(lastMoment.daysRemainingInTrial, 0);

  // D+1 após fim do trial -> past_due
  const day1Overdue = evaluateSubscriptionLifecycle(baseSnapshot, "2026-12-02T12:00:00.000Z");
  assert.strictEqual(day1Overdue.effectiveStatus, "past_due");
  assert.strictEqual(day1Overdue.statusChanged, true);
  assert.strictEqual(day1Overdue.daysOverdue, 1);

  // D+7 após fim do trial -> ainda past_due (último dia de carência)
  const day7Overdue = evaluateSubscriptionLifecycle(baseSnapshot, "2026-12-08T12:00:00.000Z");
  assert.strictEqual(day7Overdue.effectiveStatus, "past_due");
  assert.strictEqual(day7Overdue.daysOverdue, 7);

  // D+8 após fim do trial -> restricted (somente leitura)
  const day8Overdue = evaluateSubscriptionLifecycle(baseSnapshot, "2026-12-09T12:00:00.000Z");
  assert.strictEqual(day8Overdue.effectiveStatus, "restricted");
  assert.strictEqual(day8Overdue.daysOverdue, 8);

  // D+14 após fim do trial -> ainda restricted
  const day14Overdue = evaluateSubscriptionLifecycle(baseSnapshot, "2026-12-15T12:00:00.000Z");
  assert.strictEqual(day14Overdue.effectiveStatus, "restricted");
  assert.strictEqual(day14Overdue.daysOverdue, 14);

  // D+15 após fim do trial -> suspended (foco em regularização financeira)
  const day15Overdue = evaluateSubscriptionLifecycle(baseSnapshot, "2026-12-16T12:00:00.000Z");
  assert.strictEqual(day15Overdue.effectiveStatus, "suspended");
  assert.strictEqual(day15Overdue.daysOverdue, 15);
});

test("Monetização — Régua: 6. Assinatura active respeita currentPeriodEnd e não regride restricted/suspended sem pagamento", () => {
  const activeSnapshot: SubscriptionLifecycleSnapshot = {
    status: "active",
    trialStartsAt: "2026-10-01T00:00:00.000Z",
    trialEndsAt: "2026-10-31T00:00:00.000Z",
    currentPeriodEnd: "2026-11-30T00:00:00.000Z",
  };

  const stillActive = evaluateSubscriptionLifecycle(activeSnapshot, "2026-11-29T23:59:59.000Z");
  assert.strictEqual(stillActive.effectiveStatus, "active");
  assert.strictEqual(stillActive.daysOverdue, 0);

  const pastDueAfterPeriod = evaluateSubscriptionLifecycle(activeSnapshot, "2026-12-02T00:00:00.000Z");
  assert.strictEqual(pastDueAfterPeriod.effectiveStatus, "past_due");
  assert.strictEqual(pastDueAfterPeriod.daysOverdue, 2);

  // Restricted persistido não volta para past_due antes de pagar
  const manualRestricted = evaluateSubscriptionLifecycle(
    {
      ...activeSnapshot,
      status: "restricted",
      pastDueSince: "2026-11-29T00:00:00.000Z",
    },
    "2026-12-01T00:00:00.000Z",
  );
  assert.strictEqual(manualRestricted.effectiveStatus, "restricted");

  // Suspended persistido permanece suspended até pagamento
  const manualSuspended = evaluateSubscriptionLifecycle(
    {
      ...activeSnapshot,
      status: "suspended",
      suspendedAt: "2026-11-25T00:00:00.000Z",
    },
    "2026-11-26T00:00:00.000Z",
  );
  assert.strictEqual(manualSuspended.effectiveStatus, "suspended");
});

// ==============================================================================
// 4. GUARDS DE UI/API POR STATUS E PAPEL (RBAC)
// ==============================================================================

test("Monetização — Guards: 7. past_due exibe aviso APENAS para owner e administrator; restricted bloqueia mutações; suspended foca regularização", () => {
  const adminRoles = ["owner", "administrator"];
  const nonAdminRoles = [
    "pastor",
    "leader",
    "discipler",
    "ministry_leader",
    "volunteer",
    "member",
    "viewer",
  ];

  // trial e active -> acesso pleno
  for (const status of ["trial", "active"] as const) {
    for (const role of [...adminRoles, ...nonAdminRoles]) {
      const policy = evaluateBillingAccessPolicy(status, role, {
        daysRemainingInTrial: 5,
      });
      assert.strictEqual(policy.canReadApp, true);
      assert.strictEqual(policy.canMutateApp, true);
      assert.strictEqual(policy.showPastDueBanner, false);
      assert.strictEqual(policy.requiresRegularizationFocus, false);
      assert.strictEqual(policy.httpBlockStatus, null);
      assert.strictEqual(
        policy.showTrialBanner,
        status === "trial" && adminRoles.includes(role),
      );
    }
  }

  // past_due -> leitura/mutação ok, aviso EXCLUSIVO para owner e administrator
  for (const role of adminRoles) {
    const policy = evaluateBillingAccessPolicy("past_due", role);
    assert.strictEqual(policy.canReadApp, true);
    assert.strictEqual(policy.canMutateApp, true);
    assert.strictEqual(policy.showPastDueBanner, true, `${role} deve ver aviso em past_due`);
    assert.strictEqual(policy.canAccessBilling, true);
    assert.strictEqual(policy.httpBlockStatus, null);
  }

  for (const role of nonAdminRoles) {
    const policy = evaluateBillingAccessPolicy("past_due", role);
    assert.strictEqual(policy.canReadApp, true);
    assert.strictEqual(policy.canMutateApp, true);
    assert.strictEqual(policy.showPastDueBanner, false, `${role} NÃO deve ver aviso em past_due`);
    assert.strictEqual(policy.canAccessBilling, false);
    assert.strictEqual(policy.httpBlockStatus, null);
  }

  // restricted -> somente leitura (mutações bloqueadas com HTTP 402)
  for (const role of [...adminRoles, ...nonAdminRoles]) {
    const policy = evaluateBillingAccessPolicy("restricted", role);
    assert.strictEqual(policy.canReadApp, true);
    assert.strictEqual(policy.canMutateApp, false);
    assert.strictEqual(policy.showRestrictedBanner, true);
    assert.strictEqual(policy.requiresRegularizationFocus, false);
    assert.strictEqual(policy.httpBlockStatus, 402);
    assert.strictEqual(policy.blockReasonCode, "subscription_restricted");
  }

  // suspended -> foco em regularização financeira (bloqueia app e mutações com HTTP 402)
  for (const role of [...adminRoles, ...nonAdminRoles]) {
    const policy = evaluateBillingAccessPolicy("suspended", role);
    assert.strictEqual(policy.canReadApp, false);
    assert.strictEqual(policy.canMutateApp, false);
    assert.strictEqual(policy.requiresRegularizationFocus, true);
    assert.strictEqual(policy.httpBlockStatus, 402);
    assert.strictEqual(policy.blockReasonCode, "subscription_suspended");
    assert.strictEqual(policy.canAccessBilling, adminRoles.includes(role));
  }
});

// ==============================================================================
// 5. TRANSIÇÕES DE WEBHOOK MERCADO PAGO
// ==============================================================================

test("Monetização — Webhook MP: 8. Pagamento aprovado reativa imediatamente qualquer status para active (+30 dias)", () => {
  const paidAt = new Date("2026-12-20T15:00:00.000Z");

  for (const current of ["trial", "past_due", "restricted", "suspended"] as const) {
    const transition = resolveMercadoPagoPaymentTransition(current, "approved", paidAt);
    assert.strictEqual(transition.nextSubscriptionStatus, "active");
    assert.strictEqual(transition.nextInvoiceStatus, "paid");
    assert.strictEqual(transition.clearDunningTimestamps, true);
    assert.strictEqual(transition.nextPeriodStart?.toISOString(), "2026-12-20T15:00:00.000Z");
    assert.strictEqual(transition.nextPeriodEnd?.toISOString(), "2027-01-19T15:00:00.000Z");
  }

  const refunded = resolveMercadoPagoPaymentTransition("active", "refunded", paidAt);
  assert.strictEqual(refunded.nextSubscriptionStatus, "past_due");
  assert.strictEqual(refunded.nextInvoiceStatus, "refunded");

  const rejected = resolveMercadoPagoPaymentTransition("past_due", "rejected", paidAt);
  assert.strictEqual(rejected.nextSubscriptionStatus, "past_due");
  assert.strictEqual(rejected.nextInvoiceStatus, "failed");

  const pending = resolveMercadoPagoPaymentTransition("trial", "pending", paidAt);
  assert.strictEqual(pending.nextSubscriptionStatus, "trial");
  assert.strictEqual(pending.nextInvoiceStatus, "pending");
});

// ==============================================================================
// 6. CONTRATO DA MIGRATION SQL INICIAL E ROLLBACK (ISOLAMENTO & RLS)
// ==============================================================================

test("Monetização — SQL: 9. Migration 202611260001 e rollback seguem contratos transacionais, RLS e isolamento por church_id", () => {
  const migrationPath = path.join(
    REPO_ROOT,
    "supabase",
    "proposed_migrations",
    "202611260001_church_billing_monetization_core.sql",
  );
  const rollbackPath = path.join(
    REPO_ROOT,
    "supabase",
    "rollback",
    "202611260001_church_billing_monetization_core_rollback.sql",
  );

  assert.ok(fs.existsSync(migrationPath), "Migration inicial de monetização deve existir");
  assert.ok(fs.existsSync(rollbackPath), "Rollback correspondente de monetização deve existir");

  const sql = fs.readFileSync(migrationPath, "utf-8");
  const rollbackSql = fs.readFileSync(rollbackPath, "utf-8");

  // Transacionalidade e reload de schema
  assert.ok(sql.includes("BEGIN;") && sql.includes("COMMIT;"));
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"));
  assert.ok(rollbackSql.includes("BEGIN;") && rollbackSql.includes("COMMIT;"));
  assert.ok(rollbackSql.includes("DROP TABLE IF EXISTS public.billing_webhook_events;"));
  assert.ok(rollbackSql.includes("DROP TABLE IF EXISTS public.billing_invoices;"));
  assert.ok(rollbackSql.includes("DROP TABLE IF EXISTS public.church_subscriptions;"));
  assert.ok(rollbackSql.includes("DROP TABLE IF EXISTS public.billing_plan_tiers;"));

  // Tabelas, RLS + FORCE RLS e isolamento por church_id
  for (const table of [
    "public.billing_plan_tiers",
    "public.church_subscriptions",
    "public.billing_invoices",
    "public.billing_webhook_events",
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `Tabela ${table} ausente`);
    assert.ok(
      sql.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`),
      `RLS não habilitada em ${table}`,
    );
    assert.ok(
      sql.includes(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;`),
      `FORCE RLS não habilitada em ${table}`,
    );
  }

  // Regras comerciais, backfill com now() + 30d e funções de segurança
  assert.ok(sql.includes("7990") && sql.includes("9990") && sql.includes("13990"));
  assert.ok(sql.includes("'enterprise_custom'"));
  assert.ok(sql.includes("interval '30 days'"));
  assert.ok(
    sql.includes("now(),\n    now() + interval '30 days'"),
    "Backfill deve conceder 30 dias a partir de now() para igrejas existentes",
  );
  assert.ok(sql.includes("public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])"));
  assert.ok(sql.includes("public.get_church_engaged_people_count"));
  assert.ok(sql.includes("public.get_church_billing_access_state"));
  assert.ok(sql.includes("trg_churches_init_subscription"));
});

// ==============================================================================
// 7. CHECKOUT MERCADO PAGO (PIX, CHECKOUT PRO, CPF/CNPJ E >2.000 SOB CONSULTA)
// ==============================================================================

const VALID_TEST_CPF = "52998224725"; // CPF matematicamente válido para teste (algoritmo módulo 11)
const VALID_TEST_CNPJ = "11222333000181"; // CNPJ matematicamente válido para teste

test("Monetização — Documento Fiscal: 10. Valida CPF e CNPJ e rejeita sequências inválidas", () => {
  const cpf = normalizeTaxDocument("529.982.247-25");
  assert.deepStrictEqual(cpf, { type: "CPF", digits: VALID_TEST_CPF, last4: "4725" });

  const cnpj = normalizeTaxDocument("11.222.333/0001-81");
  assert.deepStrictEqual(cnpj, { type: "CNPJ", digits: VALID_TEST_CNPJ, last4: "0181" });

  assert.strictEqual(normalizeTaxDocument("111.111.111-11"), null);
  assert.strictEqual(normalizeTaxDocument("12345678900"), null);
  assert.strictEqual(normalizeTaxDocument("abc"), null);
});

function createCheckoutAdminMock(options: {
  engagedCount: number;
  customMonthlyPriceCents?: number | null;
}) {
  let insertedInvoice: Record<string, unknown> | null = null;
  let updatedSubscription: Record<string, unknown> | null = null;

  const adminClient = {
    rpc: async (fn: string) => {
      if (fn === "get_church_engaged_people_count") {
        return { data: options.engagedCount, error: null };
      }
      return { data: null, error: { message: "unexpected rpc" } };
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === "church_subscriptions") {
              return {
                data: {
                  id: "sub-1",
                  status: "trial",
                  plan_tier_code: "tier_100",
                  custom_monthly_price_cents: options.customMonthlyPriceCents ?? null,
                },
                error: null,
              };
            }
            if (table === "churches") {
              return { data: { id: "church-1", name: "Igreja Teste" }, error: null };
            }
            return { data: null, error: null };
          },
        }),
      }),
      insert: (payload: Record<string, unknown>) => {
        insertedInvoice = payload;
        return {
          select: () => ({
            single: async () => ({ data: payload, error: null }),
          }),
        };
      },
      update: (payload: Record<string, unknown>) => {
        updatedSubscription = payload;
        return {
          eq: async () => ({ error: null }),
        };
      },
    }),
  };

  return {
    adminClient,
    getInsertedInvoice: () => insertedInvoice,
    getUpdatedSubscription: () => updatedSubscription,
  };
}

test("Monetização — Checkout Pix: 11. Recalcula faixa no servidor, gera Pix e nunca persiste CPF completo", async () => {
  const mock = createCheckoutAdminMock({ engagedCount: 150 }); // 101..500 => R$ 99,90 (9990)
  let mpAmountCents = 0;

  const req = new NextRequest("https://www.meuchamado.org/api/billing/checkout", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
    },
    body: JSON.stringify({
      method: "pix",
      payerDocument: "529.982.247-25",
      payerEmail: "tesouraria@igreja.org",
      // Tentativa maliciosa de cliente forçar valor menor (deve ser ignorada!)
      amountCents: 100,
      planTierCode: "tier_100",
    }),
  });

  const res = await handleCreateBillingCheckout(req, {
    contextResult: {
      ok: true,
      context: {
        authUserId: "user-1",
        churchId: "church-1",
        membershipId: "mem-1",
        personId: "p-1",
        role: "owner",
        displayName: "Pastor Titular",
      },
    },
    adminSupabaseClient: mock.adminClient,
    createPixPayment: async (params) => {
      mpAmountCents = params.amountCents;
      assert.strictEqual(params.payerDocument.digits, VALID_TEST_CPF);
      return {
        providerPaymentId: "mp_pix_999",
        status: "pending",
        pixQrCode: "00020126580014BR.GOV.BCB.PIX...",
        pixQrCodeBase64: "iVBORw0KGgoAAAANSUhEUg==",
        pixExpiresAt: "2026-12-01T15:00:00.000Z",
      };
    },
  });

  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.headers.get("cache-control"), "no-store");

  const data = await res.json();
  assert.strictEqual(mpAmountCents, 9990);
  assert.strictEqual(data.invoice.amountCents, 9990);
  assert.strictEqual(data.invoice.planTierCode, "tier_500");
  assert.strictEqual(data.invoice.engagedPeopleCount, 150);
  assert.ok(String(data.invoice.externalReference).startsWith("mc_inv_"));
  assert.strictEqual(data.invoice.pixQrCode, "00020126580014BR.GOV.BCB.PIX...");
  assert.strictEqual(data.invoice.pixQrCodeBase64, "iVBORw0KGgoAAAANSUhEUg==");

  // Garante que o CPF completo NUNCA foi gravado no banco
  const persistedSub = JSON.stringify(mock.getUpdatedSubscription());
  const persistedInv = JSON.stringify(mock.getInsertedInvoice());
  assert.strictEqual(persistedSub.includes(VALID_TEST_CPF), false);
  assert.strictEqual(persistedInv.includes(VALID_TEST_CPF), false);
  assert.strictEqual(mock.getUpdatedSubscription()?.payer_document_type, "CPF");
  assert.strictEqual(mock.getUpdatedSubscription()?.payer_document_last4, "4725");
});

test("Monetização — Checkout Pro & RBAC & Cotação >2.000: 12. Valida Checkout Pro, bloqueia pastor (403) e trata >2.000 (422)", async () => {
  // A) Pastor não pode iniciar checkout (somente owner/administrator)
  const pastorReq = new NextRequest("https://www.meuchamado.org/api/billing/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      method: "checkout_pro",
      payerDocument: VALID_TEST_CPF,
      payerEmail: "pastor@igreja.org",
    }),
  });
  const pastorRes = await handleCreateBillingCheckout(pastorReq, {
    contextResult: {
      ok: true,
      context: {
        authUserId: "u-pastor",
        churchId: "church-1",
        membershipId: "m-2",
        personId: "p-2",
        role: "pastor",
        displayName: "Pastor",
      },
    },
  });
  assert.strictEqual(pastorRes.status, 403);

  // B) Checkout Pro (Cartão / Pagamento Digital) para 650 engajadas -> R$ 139,90
  const mockPro = createCheckoutAdminMock({ engagedCount: 650 });
  const proReq = new NextRequest("https://www.meuchamado.org/api/billing/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      method: "checkout_pro",
      payerDocument: VALID_TEST_CPF,
      payerEmail: "admin@igreja.org",
    }),
  });
  const proRes = await handleCreateBillingCheckout(proReq, {
    contextResult: {
      ok: true,
      context: {
        authUserId: "u-admin",
        churchId: "church-1",
        membershipId: "m-admin",
        personId: "p-admin",
        role: "administrator",
        displayName: "Admin",
      },
    },
    adminSupabaseClient: mockPro.adminClient,
    createCheckoutPreference: async (params) => {
      assert.strictEqual(params.amountCents, 13990);
      return {
        providerPreferenceId: "pref_123",
        checkoutUrl: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref_123",
      };
    },
  });
  assert.strictEqual(proRes.status, 201);
  const proData = await proRes.json();
  assert.strictEqual(proData.invoice.amountCents, 13990);
  assert.strictEqual(proData.invoice.planTierCode, "tier_2000");
  assert.ok(proData.invoice.checkoutUrl.includes("mercadopago.com.br"));

  // C) >2.000 pessoas engajadas sem valor customizado -> 422 cotação comercial
  const mockEnterprise = createCheckoutAdminMock({ engagedCount: 2400 });
  const entReq = new NextRequest("https://www.meuchamado.org/api/billing/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      method: "pix",
      payerDocument: VALID_TEST_CPF,
      payerEmail: "admin@igreja.org",
    }),
  });
  const entRes = await handleCreateBillingCheckout(entReq, {
    contextResult: {
      ok: true,
      context: {
        authUserId: "u-admin",
        churchId: "church-1",
        membershipId: "m-admin",
        personId: "p-admin",
        role: "owner",
        displayName: "Owner",
      },
    },
    adminSupabaseClient: mockEnterprise.adminClient,
  });
  assert.strictEqual(entRes.status, 422);
  const entData = await entRes.json();
  assert.strictEqual(entData.code, "custom_quote_required");
  assert.strictEqual(entData.customQuoteRequired, true);
});

// ==============================================================================
// 8. WEBHOOK MERCADO PAGO (HMAC FAIL-CLOSED, IDEMPOTÊNCIA E PREVIEW BARRIER)
// ==============================================================================

function buildSignedMpHeaders(secret: string, dataId: string, requestId: string, ts = "1732550000") {
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const v1 = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  return {
    "x-signature": `ts=${ts},v1=${v1}`,
    "x-request-id": requestId,
    "content-type": "application/json",
  };
}

test("Monetização — Webhook HMAC: 13. Fail-closed rejeita ausência de segredo/assinatura e valida HMAC-SHA256", () => {
  const secret = "mp_webhook_test_secret_2026";
  const headers = buildSignedMpHeaders(secret, "987654321", "req-abc-123");

  const okCheck = verifyMercadoPagoWebhookSignature({
    xSignature: headers["x-signature"],
    xRequestId: headers["x-request-id"],
    dataId: "987654321",
    secret,
  });
  assert.strictEqual(okCheck.valid, true);

  const wrongSecret = verifyMercadoPagoWebhookSignature({
    xSignature: headers["x-signature"],
    xRequestId: headers["x-request-id"],
    dataId: "987654321",
    secret: "outro_segredo",
  });
  assert.strictEqual(wrongSecret.valid, false);

  const missingSecret = verifyMercadoPagoWebhookSignature({
    xSignature: headers["x-signature"],
    xRequestId: headers["x-request-id"],
    dataId: "987654321",
    secret: "",
  });
  assert.strictEqual(missingSecret.valid, false);
});

test("Monetização — Webhook Processamento & Idempotência: 14. Reativa assinatura suspended->active e ignora replay duplicado", async () => {
  const secret = "mp_webhook_test_secret_2026";
  const processedEvents = new Set<string>();
  let subscriptionState: Record<string, unknown> = {
    id: "sub-1",
    church_id: "church-1",
    status: "suspended",
    past_due_since: "2026-11-01T00:00:00.000Z",
    restricted_at: "2026-11-08T00:00:00.000Z",
    suspended_at: "2026-11-16T00:00:00.000Z",
  };
  let invoiceState: Record<string, unknown> = {
    id: "inv-1",
    church_id: "church-1",
    subscription_id: "sub-1",
    amount_cents: 9990,
    status: "pending",
    external_reference: "mc_inv_inv-1",
  };
  let fetchCount = 0;

  const adminClient = {
    from: (table: string) => ({
      insert: async (payload: Record<string, unknown>) => {
        if (table === "billing_webhook_events") {
          const key = `${payload.provider}:${payload.provider_event_id}`;
          if (processedEvents.has(key)) {
            return { error: { code: "23505", message: "duplicate key" } };
          }
          processedEvents.add(key);
        }
        return { error: null };
      },
      select: () => ({
        eq: (_col: string, val: unknown) => ({
          maybeSingle: async () => {
            if (table === "billing_invoices" && val === "mc_inv_inv-1") {
              return { data: invoiceState, error: null };
            }
            if (table === "church_subscriptions" && val === "sub-1") {
              return { data: subscriptionState, error: null };
            }
            return { data: null, error: null };
          },
        }),
      }),
      update: (payload: Record<string, unknown>) => ({
        eq: () => {
          if (table === "billing_invoices") {
            invoiceState = { ...invoiceState, ...payload };
          } else if (table === "church_subscriptions") {
            subscriptionState = { ...subscriptionState, ...payload };
          }
          return {
            eq: async () => ({ error: null }),
            then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
          };
        },
      }),
    }),
  };

  const headers = buildSignedMpHeaders(secret, "555111222", "req-idemp-001");
  const makeRequest = () =>
    new NextRequest(
      "https://www.meuchamado.org/api/webhooks/mercadopago?data.id=555111222&type=payment",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          type: "payment",
          action: "payment.updated",
          data: { id: "555111222" },
        }),
      },
    );

  // 1ª entrega -> processa, valida valor, marca fatura paid e reativa assinatura para active
  const res1 = await handleMercadoPagoWebhook(makeRequest(), {
    webhookSecret: secret,
    adminSupabaseClient: adminClient,
    now: new Date("2026-11-25T18:00:00.000Z"),
    fetchPayment: async (paymentId) => {
      fetchCount += 1;
      return {
        id: paymentId,
        status: "approved",
        transactionAmount: 99.9,
        externalReference: "mc_inv_inv-1",
        paymentMethodId: "pix",
        dateApproved: "2026-11-25T18:00:00.000Z",
      };
    },
  });

  assert.strictEqual(res1.status, 200);
  const body1 = await res1.json();
  assert.strictEqual(body1.processed, true);
  assert.strictEqual(body1.subscriptionStatus, "active");
  assert.strictEqual(subscriptionState.status, "active");
  assert.strictEqual(subscriptionState.past_due_since, null);
  assert.strictEqual(subscriptionState.restricted_at, null);
  assert.strictEqual(subscriptionState.suspended_at, null);
  assert.strictEqual(invoiceState.status, "paid");
  assert.strictEqual(fetchCount, 1);

  // 2ª entrega com mesmo x-request-id -> idempotentReplay sem consultar MP de novo
  const res2 = await handleMercadoPagoWebhook(makeRequest(), {
    webhookSecret: secret,
    adminSupabaseClient: adminClient,
    fetchPayment: async () => {
      fetchCount += 1;
      throw new Error("Não deveria chamar Mercado Pago em replay idempotente");
    },
  });
  assert.strictEqual(res2.status, 200);
  const body2 = await res2.json();
  assert.strictEqual(body2.idempotentReplay, true);
  assert.strictEqual(fetchCount, 1);

  // 3ª entrega sem assinatura -> 401 fail-closed
  const unsignedReq = new NextRequest("https://www.meuchamado.org/api/webhooks/mercadopago", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "payment", data: { id: "555111222" } }),
  });
  const res3 = await handleMercadoPagoWebhook(unsignedReq, {
    webhookSecret: secret,
    adminSupabaseClient: adminClient,
  });
  assert.strictEqual(res3.status, 401);
});

test("Monetização — Preview Barrier: 15. /api/webhooks/mercadopago é isento do Preview Barrier em preview", async () => {
  const originalEnv = { ...process.env };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.PREVIEW_ACCESS_PASSWORD = "senha-preview-teste";

    const req = new NextRequest("https://preview.meuchamado.org/api/webhooks/mercadopago", {
      method: "POST",
    });
    const res = await proxy(req);
    assert.notStrictEqual(res.status, 401);
    assert.strictEqual(res.headers.get("location"), null);
  } finally {
    process.env = originalEnv;
  }
});

// ==============================================================================
// 9. GUARD SERVER-SIDE requireChurchWriteAccess (HTTP 402 E ISENÇÕES)
// ==============================================================================

function makeAccessRow(
  status: BillingAccessStateRow["status"],
  overrides: Partial<BillingAccessStateRow> = {},
): BillingAccessStateRow {
  return {
    church_id: "church-1",
    status,
    plan_tier_code: "tier_100",
    trial_starts_at: "2026-11-01T00:00:00.000Z",
    trial_ends_at: "2026-12-01T00:00:00.000Z",
    current_period_end: status === "active" ? "2026-12-20T00:00:00.000Z" : null,
    past_due_since:
      status === "past_due"
        ? "2026-11-23T00:00:00.000Z"
        : status === "restricted"
          ? "2026-11-15T00:00:00.000Z"
          : status === "suspended"
            ? "2026-11-01T00:00:00.000Z"
            : null,
    restricted_at: status === "restricted" ? "2026-11-23T00:00:00.000Z" : null,
    suspended_at: status === "suspended" ? "2026-11-20T00:00:00.000Z" : null,
    engaged_people_snapshot: 42,
    ...overrides,
  };
}

test("Monetização — Guard: 16. requireChurchWriteAccess libera trial/active/past_due, isenta /api/billing/* e bloqueia restricted/suspended com HTTP 402", async () => {
  const fixedNow = new Date("2026-11-25T12:00:00.000Z");

  // Liberação em trial, active e past_due
  for (const status of ["trial", "active", "past_due"] as const) {
    const res = await requireChurchWriteAccess(
      { churchId: "church-1", role: "pastor", pathname: "/api/pessoas" },
      { accessStateOverride: makeAccessRow(status), now: fixedNow },
    );
    assert.strictEqual(res.allowed, true, `Status ${status} deve liberar mutações`);
  }

  // Bloqueio HTTP 402 em restricted
  const restrictedRes = await requireChurchWriteAccess(
    { churchId: "church-1", role: "owner", pathname: "/api/pessoas" },
    { accessStateOverride: makeAccessRow("restricted"), now: fixedNow },
  );
  assert.strictEqual(restrictedRes.allowed, false);
  if (!restrictedRes.allowed) {
    assert.strictEqual(restrictedRes.status, 402);
    assert.strictEqual(restrictedRes.code, "subscription_restricted");
    assert.strictEqual(restrictedRes.response.status, 402);
    const json = await restrictedRes.response.json();
    assert.strictEqual(json.code, "subscription_restricted");
  }

  // Bloqueio HTTP 402 em suspended
  const suspendedRes = await requireChurchWriteAccess(
    { churchId: "church-1", role: "administrator", pathname: "/api/ministerios" },
    { accessStateOverride: makeAccessRow("suspended"), now: fixedNow },
  );
  assert.strictEqual(suspendedRes.allowed, false);
  if (!suspendedRes.allowed) {
    assert.strictEqual(suspendedRes.status, 402);
    assert.strictEqual(suspendedRes.code, "subscription_suspended");
    assert.strictEqual(suspendedRes.response.status, 402);
  }

  // Rotas isentas (/api/billing/*, /api/auth/*, /api/onboarding/*) nunca são bloqueadas mesmo em suspended
  for (const exemptPath of [
    "/api/billing/checkout",
    "/api/billing/access-state",
    "/api/auth/select-church",
    "/api/onboarding/token123",
  ]) {
    const exemptRes = await requireChurchWriteAccess(
      { churchId: "church-1", role: "owner", pathname: exemptPath },
      { accessStateOverride: makeAccessRow("suspended"), now: fixedNow },
    );
    assert.strictEqual(exemptRes.allowed, true, `${exemptPath} deve ser isenta`);
    assert.strictEqual(exemptRes.exempt, true);
  }
});

test("Monetização — Integração Guard API + Server Action: 17. Bloqueia POST /api/pessoas (402) e createMinistry em restricted", async () => {
  const restrictedState = makeAccessRow("restricted");

  // API Route POST /api/pessoas -> HTTP 402
  const req = new NextRequest("https://www.meuchamado.org/api/pessoas", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
    },
    body: JSON.stringify({ full_name: "Maria da Silva" }),
  });

  const apiRes = await handleCreatePerson(req, {
    contextResult: {
      ok: true,
      context: {
        authUserId: "u-1",
        churchId: "church-1",
        membershipId: "m-1",
        personId: "p-1",
        role: "owner",
        displayName: "Owner",
      },
    },
    billingAccessState: restrictedState,
  });

  assert.strictEqual(apiRes.status, 402);
  const apiBody = await apiRes.json();
  assert.strictEqual(apiBody.code, "subscription_restricted");

  // Server Action createMinistry -> bloqueio com code subscription_restricted
  const formData = new FormData();
  formData.set("name", "Louvor");
  const actionRes = await createMinistry(formData, {
    contextResult: {
      ok: true,
      context: {
        authUserId: "u-1",
        churchId: "church-1",
        membershipId: "m-1",
        personId: "p-1",
        role: "owner",
        displayName: "Owner",
      },
    },
    billingAccessState: restrictedState,
    supabaseClient: {
      from: () => {
        throw new Error("Não deve tocar no banco quando bloqueado pelo guard de billing");
      },
    },
  });

  assert.strictEqual((actionRes as { code?: string }).code, "subscription_restricted");
  assert.ok((actionRes as { error?: string }).error?.includes("somente leitura"));
});

