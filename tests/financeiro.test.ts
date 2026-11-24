import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import {
  hasFinancialAccess,
  calculateFinancialSummary,
  transactionsToCsv,
} from "../src/lib/finance/financial-helpers";
import { createFinancialTransactionAction } from "../src/app/financeiro/actions";

test("Financeiro: 1. Restringe acesso exclusivamente a owner, administrator e metadata.financial_access=true", () => {
  assert.strictEqual(hasFinancialAccess("owner"), true);
  assert.strictEqual(hasFinancialAccess("administrator"), true);
  assert.strictEqual(hasFinancialAccess("leader", { financial_access: true }), true);
  assert.strictEqual(hasFinancialAccess("leader", { financial_access: "true" }), true);

  assert.strictEqual(hasFinancialAccess("leader"), false);
  assert.strictEqual(hasFinancialAccess("discipler"), false);
  assert.strictEqual(hasFinancialAccess("volunteer"), false);
  assert.strictEqual(hasFinancialAccess("member"), false);
  assert.strictEqual(hasFinancialAccess("pastor"), false);
});

test("Financeiro: 2. Calcula resumo de receitas, despesas e saldo ignorando cancelados", () => {
  const summary = calculateFinancialSummary([
    { type: "income", amount_cents: 150000, status: "paid" },
    { type: "income", amount_cents: 50000, status: "pending" },
    { type: "expense", amount_cents: 45000, status: "paid" },
    { type: "expense", amount_cents: 999999, status: "cancelled" },
  ]);

  assert.strictEqual(summary.totalIncomeCents, 200000);
  assert.strictEqual(summary.totalExpenseCents, 45000);
  assert.strictEqual(summary.balanceCents, 155000);
  assert.strictEqual(summary.pendingCount, 1);
});

test("Financeiro: 3. Exporta CSV estruturado e sanitizado", () => {
  const csv = transactionsToCsv([
    {
      id: "t-1",
      church_id: "c-1",
      type: "income",
      category_name: "Dízimos e Ofertas",
      cost_center_name: "Sede Mogi",
      amount_cents: 25050,
      transaction_date: "2026-11-21",
      description: 'Oferta "Culto Noite"',
      payment_method: "pix",
      status: "paid",
      created_at: "2026-11-21T12:00:00Z",
    },
  ]);

  assert.ok(csv.includes("Data;Tipo;Descrição"));
  assert.ok(csv.includes('"Receita"'));
  assert.ok(csv.includes('"250,50"'));
  assert.ok(csv.includes('"Oferta ""Culto Noite"""'));
});

test("Financeiro: 4. Action bloqueia líder sem permissão e grava lançamento para owner com RLS 202611210009", async () => {
  const sql = fs.readFileSync(
    path.join(
      process.cwd(),
      "supabase",
      "proposed_migrations",
      "202611210009_church_financial_core.sql",
    ),
    "utf8",
  );
  assert.ok(sql.includes("public.financial_categories"));
  assert.ok(sql.includes("public.financial_cost_centers"));
  assert.ok(sql.includes("public.financial_transactions"));
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sql.includes("has_church_financial_access"));

  let inserted: any = null;
  const mockSupabase: any = {
    from: (table: string) => ({
      select: () => mockSupabase.from(table),
      eq: () => mockSupabase.from(table),
      maybeSingle: async () => ({ data: { metadata: {} }, error: null }),
      insert: async (payload: any) => {
        inserted = payload;
        return { error: null };
      },
    }),
  };

  const deniedRes = await createFinancialTransactionAction(
    {
      type: "income",
      amountCents: 10000,
      transactionDate: "2026-11-21",
      description: "Teste Bloqueio",
    },
    {
      supabaseClient: mockSupabase,
      contextResult: {
        ok: true,
        context: {
          churchId: "church-1",
          authUserId: "u-leader",
          personId: "p-leader",
          role: "leader",
          displayName: "Líder Comum",
          email: "l@example.com",
          membershipId: "m-1",
        },
      },
      financialMetadataOverride: {},
      revalidate: () => {},
    },
  );
  assert.ok(deniedRes.error?.includes("Acesso financeiro restrito"));

  const okRes = await createFinancialTransactionAction(
    {
      type: "income",
      amountCents: 10000,
      transactionDate: "2026-11-21",
      description: "Oferta Especial",
      paymentMethod: "pix",
    },
    {
      supabaseClient: mockSupabase,
      contextResult: {
        ok: true,
        context: {
          churchId: "church-1",
          authUserId: "u-owner",
          personId: "p-owner",
          role: "owner",
          displayName: "Owner",
          email: "o@example.com",
          membershipId: "m-0",
        },
      },
      revalidate: () => {},
    },
  );

  assert.strictEqual(okRes.success, true);
  assert.strictEqual(inserted?.church_id, "church-1");
  assert.strictEqual(inserted?.amount_cents, 10000);
});
