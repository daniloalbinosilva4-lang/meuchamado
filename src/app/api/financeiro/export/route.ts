import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import {
  hasFinancialAccess,
  transactionsToCsv,
  type FinancialTransactionRecord,
} from "@/lib/finance/financial-helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createServerSupabaseClient();
  const ctxRes = await resolveCurrentChurchContext(supabase);
  if (!ctxRes.ok) {
    return NextResponse.json(
      { error: "Não autenticado." },
      { status: ctxRes.reason === "unauthenticated" ? 401 : 403 },
    );
  }

  const { context } = ctxRes;
  let metadata: Record<string, unknown> | null = null;
  if (!["owner", "administrator"].includes(context.role)) {
    const { data: mem } = await supabase
      .from("church_memberships")
      .select("metadata")
      .eq("id", context.membershipId)
      .eq("church_id", context.churchId)
      .maybeSingle();
    metadata = (mem?.metadata ?? null) as Record<string, unknown> | null;
  }

  if (!hasFinancialAccess(context.role, metadata)) {
    return NextResponse.json({ error: "Acesso financeiro negado." }, { status: 403 });
  }

  const [txRes, catRes, ccRes] = await Promise.all([
    supabase
      .from("financial_transactions")
      .select("id, church_id, type, category_id, cost_center_id, amount_cents, transaction_date, description, payment_method, status, created_at")
      .eq("church_id", context.churchId)
      .order("transaction_date", { ascending: false }),
    supabase
      .from("financial_categories")
      .select("id, name")
      .eq("church_id", context.churchId),
    supabase
      .from("financial_cost_centers")
      .select("id, name")
      .eq("church_id", context.churchId),
  ]);

  const catMap = new Map((catRes.data ?? []).map((c: any) => [c.id, c.name]));
  const ccMap = new Map((ccRes.data ?? []).map((c: any) => [c.id, c.name]));

  const rows: FinancialTransactionRecord[] = (txRes.data ?? []).map((t: any) => ({
    ...t,
    category_name: t.category_id ? catMap.get(t.category_id) ?? "-" : "-",
    cost_center_name: t.cost_center_id ? ccMap.get(t.cost_center_id) ?? "-" : "-",
  }));

  const csv = "\uFEFF" + transactionsToCsv(rows);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="financeiro-igreja.csv"',
    },
  });
}
