import { redirect } from "next/navigation";
import { Wallet } from "lucide-react";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { FinancialClient } from "@/components/finance/FinancialClient";
import {
  hasFinancialAccess,
  type FinancialCategory,
  type FinancialCostCenter,
  type FinancialTransactionRecord,
} from "@/lib/finance/financial-helpers";

export const dynamic = "force-dynamic";

export default async function FinanceiroPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado",
    );
  }

  const { context } = contextResult;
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
    redirect("/acesso-negado");
  }

  let isPersisted = false;
  let categories: FinancialCategory[] = [];
  let costCenters: FinancialCostCenter[] = [];
  let transactions: FinancialTransactionRecord[] = [];

  try {
    const [txRes, catRes, ccRes] = await Promise.all([
      supabase
        .from("financial_transactions")
        .select("id, church_id, type, category_id, cost_center_id, amount_cents, transaction_date, description, payment_method, status, created_at")
        .eq("church_id", context.churchId)
        .order("transaction_date", { ascending: false })
        .limit(200),
      supabase
        .from("financial_categories")
        .select("id, church_id, name, type, is_active")
        .eq("church_id", context.churchId)
        .order("name", { ascending: true }),
      supabase
        .from("financial_cost_centers")
        .select("id, church_id, name, description, is_active")
        .eq("church_id", context.churchId)
        .order("name", { ascending: true }),
    ]);

    if (!txRes.error) {
      isPersisted = true;
      categories = (catRes.data ?? []) as FinancialCategory[];
      costCenters = (ccRes.data ?? []) as FinancialCostCenter[];
      const catMap = new Map(categories.map((c) => [c.id, c.name]));
      const ccMap = new Map(costCenters.map((cc) => [cc.id, cc.name]));

      transactions = (txRes.data ?? []).map((t: any) => ({
        ...t,
        category_name: t.category_id ? catMap.get(t.category_id) ?? "-" : "-",
        cost_center_name: t.cost_center_id ? ccMap.get(t.cost_center_id) ?? "-" : "-",
      }));
    }
  } catch {
    isPersisted = false;
  }

  const availableChurches = await getEligibleChurches(supabase, context.authUserId);
  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={currentChurchName}
      currentChurchId={context.churchId}
      availableChurches={availableChurches}
      userName={context.displayName}
    >
      <div className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
        <PageHeader
          title="Financeiro da Igreja"
          subtitle="Movimentações, categorias e centros de custo com isolamento estrito por igreja."
          icon={<Wallet className="h-5 w-5" />}
          churchName={currentChurchName}
          role={context.role}
          badge="Acesso Restrito"
        />

        <main className="w-full px-4 py-6 lg:px-6">
          <FinancialClient
            transactions={transactions}
            categories={categories}
            costCenters={costCenters}
            isPersisted={isPersisted}
          />
        </main>
      </div>
    </AuthenticatedShell>
  );
}
