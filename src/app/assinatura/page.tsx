import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  CreditCard,
  ExternalLink,
  ReceiptText,
  Sparkles,
  Users,
} from "lucide-react";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { SubscriptionCheckoutClient } from "@/components/billing/SubscriptionCheckoutClient";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import {
  getEligibleChurches,
  resolveCurrentChurchContext,
} from "@/lib/auth/require-current-church-context";
import {
  DEFAULT_BILLING_PLAN_TIERS,
  evaluateSubscriptionLifecycle,
  formatBrlCents,
  isBillingAdminRole,
  resolveBillingPlanTier,
  type BillingPlanTier,
  type SubscriptionStatus,
} from "@/lib/billing";
import { resolveChurchBillingAccess } from "@/lib/billing/guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const STATUS_META: Record<
  SubscriptionStatus,
  { label: string; badgeClass: string; helper: string }
> = {
  trial: {
    label: "Período de Teste (30 dias)",
    badgeClass: "bg-sky-50 border-sky-200 text-sky-800",
    helper: "Acesso completo liberado durante o período de avaliação gratuita.",
  },
  active: {
    label: "Assinatura Ativa",
    badgeClass: "bg-emerald-50 border-emerald-200 text-emerald-800",
    helper: "Sua igreja está com a assinatura em dia e acesso pleno.",
  },
  past_due: {
    label: "Pagamento Pendente",
    badgeClass: "bg-amber-50 border-amber-200 text-amber-900",
    helper: "Regularize dentro do período de carência para evitar o modo somente leitura.",
  },
  restricted: {
    label: "Modo Somente Leitura",
    badgeClass: "bg-orange-50 border-orange-200 text-orange-900",
    helper: "Leitura preservada, mas criações e alterações estão temporariamente bloqueadas.",
  },
  suspended: {
    label: "Assinatura Suspensa",
    badgeClass: "bg-rose-50 border-rose-200 text-rose-900",
    helper: "Regularize o pagamento abaixo para reativar imediatamente o acesso da igreja.",
  },
};

const INVOICE_STATUS_LABELS: Record<string, { label: string; className: string }> = {
  pending: { label: "Aguardando", className: "bg-amber-50 text-amber-800 border-amber-200" },
  paid: { label: "Pago", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  overdue: { label: "Vencido", className: "bg-rose-50 text-rose-800 border-rose-200" },
  cancelled: { label: "Cancelado", className: "bg-slate-100 text-slate-600 border-slate-200" },
  refunded: { label: "Estornado", className: "bg-purple-50 text-purple-800 border-purple-200" },
  failed: { label: "Falhou", className: "bg-rose-50 text-rose-800 border-rose-200" },
};

interface InvoiceRow {
  id: string;
  external_reference: string;
  plan_tier_code: string;
  engaged_people_count: number;
  amount_cents: number;
  status: string;
  payment_method: string | null;
  checkout_url: string | null;
  due_at: string;
  paid_at: string | null;
  created_at: string;
}

interface SubscriptionRow {
  id: string;
  status: SubscriptionStatus;
  plan_tier_code: string;
  custom_monthly_price_cents: number | null;
  trial_starts_at: string;
  trial_ends_at: string;
  current_period_start: string | null;
  current_period_end: string | null;
  past_due_since: string | null;
  restricted_at: string | null;
  suspended_at: string | null;
  engaged_people_snapshot: number;
  payer_document_type: string | null;
  payer_document_last4: string | null;
  payer_email: string | null;
}

export default async function AssinaturaPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated"
        ? "/entrar?redirectTo=/assinatura"
        : "/acesso-negado",
    );
  }

  const { context } = contextResult;
  const [availableChurches, billingAccess, resolvedSearch] = await Promise.all([
    getEligibleChurches(supabase, context.authUserId),
    resolveChurchBillingAccess(context.churchId, context.role),
    searchParams,
  ]);

  const currentChurch = availableChurches.find((c) => c.id === context.churchId);
  const churchName = currentChurch?.name ?? "Igreja Ativa";

  if (!isBillingAdminRole(context.role)) {
    return (
      <AuthenticatedShell
        role={context.role}
        churchName={churchName}
        currentChurchId={context.churchId}
        availableChurches={availableChurches}
        userName={context.displayName}
        billingAccess={billingAccess}
      >
        <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-5 py-12">
          <Card className="max-w-xl text-center">
            <CircleAlert className="mx-auto h-10 w-10 text-amber-600" />
            <h1 className="mt-4 text-2xl font-black text-[#0B1D36]">
              Área Restrita à Administração Financeira
            </h1>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Somente o proprietário ou administrador da igreja pode consultar faturas e
              gerenciar a assinatura do Meu Chamado.
            </p>
            <Button href="/painel" className="mt-6">
              Voltar ao Painel
            </Button>
          </Card>
        </main>
      </AuthenticatedShell>
    );
  }

  const admin = createAdminSupabaseClient();
  const [{ data: userData }, subRes, engagedRes, tiersRes, invoicesRes] =
    await Promise.all([
      supabase.auth.getUser(),
      admin
        .from("church_subscriptions")
        .select(
          "id, status, plan_tier_code, custom_monthly_price_cents, trial_starts_at, trial_ends_at, current_period_start, current_period_end, past_due_since, restricted_at, suspended_at, engaged_people_snapshot, payer_document_type, payer_document_last4, payer_email",
        )
        .eq("church_id", context.churchId)
        .maybeSingle(),
      admin.rpc("get_church_engaged_people_count", {
        target_church_id: context.churchId,
      }),
      admin
        .from("billing_plan_tiers")
        .select(
          "code, name, min_engaged_people, max_engaged_people, monthly_price_cents, currency, is_custom_quote, sort_order",
        )
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      admin
        .from("billing_invoices")
        .select(
          "id, external_reference, plan_tier_code, engaged_people_count, amount_cents, status, payment_method, checkout_url, due_at, paid_at, created_at",
        )
        .eq("church_id", context.churchId)
        .order("created_at", { ascending: false })
        .limit(12),
    ]);

  const subscription = (subRes.data ?? null) as SubscriptionRow | null;
  const engagedPeopleCount = !engagedRes.error
    ? Math.max(0, Math.floor(Number(engagedRes.data ?? 0)))
    : (subscription?.engaged_people_snapshot ?? 0);

  const dbTiers: BillingPlanTier[] =
    !tiersRes.error && Array.isArray(tiersRes.data) && tiersRes.data.length > 0
      ? tiersRes.data.map((t: Record<string, unknown>) => ({
          code: String(t.code) as BillingPlanTier["code"],
          name: String(t.name),
          minEngagedPeople: Number(t.min_engaged_people ?? 0),
          maxEngagedPeople:
            t.max_engaged_people === null ? null : Number(t.max_engaged_people),
          monthlyPriceCents:
            t.monthly_price_cents === null ? null : Number(t.monthly_price_cents),
          currency: "BRL",
          isCustomQuote: Boolean(t.is_custom_quote),
          sortOrder: Number(t.sort_order ?? 0),
        }))
      : [...DEFAULT_BILLING_PLAN_TIERS];

  const resolvedPlan = resolveBillingPlanTier(engagedPeopleCount, {
    tiers: dbTiers,
    customMonthlyPriceCents: subscription?.custom_monthly_price_cents ?? null,
  });

  const lifecycle = subscription
    ? evaluateSubscriptionLifecycle({
        status: subscription.status,
        trialStartsAt: subscription.trial_starts_at,
        trialEndsAt: subscription.trial_ends_at,
        currentPeriodEnd: subscription.current_period_end,
        pastDueSince: subscription.past_due_since,
        restrictedAt: subscription.restricted_at,
        suspendedAt: subscription.suspended_at,
      })
    : null;

  const effectiveStatus: SubscriptionStatus = lifecycle?.effectiveStatus ?? "trial";
  const statusInfo = STATUS_META[effectiveStatus];
  const invoices = ((invoicesRes.data ?? []) as InvoiceRow[]);
  const defaultEmail = subscription?.payer_email || userData.user?.email || "";
  const checkoutParam = resolvedSearch?.checkout;

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={churchName}
      currentChurchId={context.churchId}
      availableChurches={availableChurches}
      userName={context.displayName}
      billingAccess={billingAccess}
    >
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 sm:flex-row sm:items-center sm:justify-between lg:px-8">
            <div>
              <Link
                href="/painel"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 transition hover:text-[#0B1D36]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Voltar ao Painel
              </Link>
              <h1 className="mt-1 text-2xl font-black tracking-tight text-[#0B1D36]">
                Assinatura e Plano — {churchName}
              </h1>
              <p className="text-xs font-medium text-slate-500">
                Cobrança justa por pessoas engajadas em Pequenos Grupos, Ministérios e Departamentos.
              </p>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 self-start rounded-full border px-3 py-1 text-xs font-extrabold ${statusInfo.badgeClass}`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {statusInfo.label}
            </span>
          </div>
        </header>

        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 lg:px-8">
          {checkoutParam === "success" && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-bold text-emerald-900">
              Pagamento enviado! Assim que o Mercado Pago confirmar a transação, a assinatura é ativada automaticamente.
            </div>
          )}
          {checkoutParam === "pending" && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm font-bold text-amber-900">
              Seu pagamento está em processamento pelo Mercado Pago. A liberação será concluída automaticamente após a confirmação.
            </div>
          )}
          {checkoutParam === "failure" && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-bold text-rose-900">
              O pagamento não foi concluído. Você pode tentar novamente via Pix ou Cartão abaixo.
            </div>
          )}

          {/* KPIs DA ASSINATURA */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Pessoas Engajadas
                </span>
                <Users className="h-4 w-4 text-[#0B1D36]" />
              </div>
              <p className="mt-2.5 text-3xl font-black text-[#0B1D36]">
                {engagedPeopleCount}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Pessoas únicas ativas em Lifes, Ministérios ou Departamentos.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Faixa Atual
                </span>
                <CreditCard className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <p className="mt-2.5 text-2xl font-black text-[#0B1D36]">
                {resolvedPlan.formattedMonthlyPrice}
              </p>
              <p className="mt-1 text-xs font-semibold text-slate-600">
                {resolvedPlan.tier.name}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {effectiveStatus === "trial" ? "Trial Restante" : "Ciclo Atual"}
                </span>
                <CalendarClock className="h-4 w-4 text-sky-700" />
              </div>
              <p className="mt-2.5 text-2xl font-black text-[#0B1D36]">
                {effectiveStatus === "trial"
                  ? `${lifecycle?.daysRemainingInTrial ?? 30} dia(s)`
                  : lifecycle && lifecycle.daysOverdue > 0
                    ? `${lifecycle.daysOverdue} dia(s) em atraso`
                    : lifecycle?.nextDueAt
                      ? lifecycle.nextDueAt.toLocaleDateString("pt-BR")
                      : "Ativo"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {effectiveStatus === "trial" && lifecycle?.trialEndsAt
                  ? `Grátis até ${lifecycle.trialEndsAt.toLocaleDateString("pt-BR")}`
                  : statusInfo.helper}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Situação de Acesso
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2.5 text-lg font-black text-[#0B1D36]">
                {effectiveStatus === "restricted"
                  ? "Somente Leitura"
                  : effectiveStatus === "suspended"
                    ? "Regularização Necessária"
                    : "Acesso Completo"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Renovação mensal via Pix ou Cartão no Mercado Pago.
              </p>
            </div>
          </section>

          {/* PAGAMENTO MERCADO PAGO */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="border-b border-slate-100 pb-4">
              <h2 className="text-lg font-black text-[#0B1D36]">
                Pagar ou Regularizar Mensalidade
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                O valor é calculado automaticamente no servidor pela contagem real de pessoas engajadas da igreja.
              </p>
            </div>

            <div className="mt-5">
              <SubscriptionCheckoutClient
                defaultEmail={defaultEmail}
                requiresCustomQuote={resolvedPlan.requiresCustomQuote}
                formattedMonthlyPrice={resolvedPlan.formattedMonthlyPrice}
                planTierName={resolvedPlan.tier.name}
                engagedPeopleCount={engagedPeopleCount}
                payerDocumentLast4={subscription?.payer_document_last4 ?? null}
                payerDocumentType={subscription?.payer_document_type ?? null}
              />
            </div>
          </section>

          {/* TABELA DE FAIXAS */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-black text-[#0B1D36]">
              Faixas por Pessoas Engajadas
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Pessoas presentes em mais de um grupo ou ministério são contadas apenas uma única vez.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {dbTiers.map((tier) => {
                const isCurrent = tier.code === resolvedPlan.tier.code;
                return (
                  <div
                    key={tier.code}
                    className={`rounded-xl border p-4 ${
                      isCurrent
                        ? "border-[#0B1D36] bg-[#0B1D36]/5 ring-1 ring-[#0B1D36]"
                        : "border-slate-200 bg-slate-50/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#0B1D36]">
                        {tier.name}
                      </span>
                      {isCurrent && (
                        <span className="rounded-full bg-[#0B1D36] px-2 py-0.5 text-[10px] font-bold text-[#D4AF37]">
                          Atual
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-lg font-black text-[#0B1D36]">
                      {tier.monthlyPriceCents !== null
                        ? `${formatBrlCents(tier.monthlyPriceCents)}/mês`
                        : "Sob consulta"}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* HISTÓRICO DE FATURAS */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
              <ReceiptText className="h-5 w-5 text-[#0B1D36]" />
              <div>
                <h2 className="text-base font-black text-[#0B1D36]">
                  Histórico de Faturas
                </h2>
                <p className="text-xs text-slate-500">
                  Últimas cobranças emitidas para {churchName}.
                </p>
              </div>
            </div>

            {invoices.length === 0 ? (
              <p className="mt-5 text-sm text-slate-500">
                Nenhuma fatura emitida até o momento.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 pr-4">Emitida em</th>
                      <th className="py-2.5 pr-4">Engajadas</th>
                      <th className="py-2.5 pr-4">Método</th>
                      <th className="py-2.5 pr-4">Valor</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoices.map((inv) => {
                      const st = INVOICE_STATUS_LABELS[inv.status] ?? {
                        label: inv.status,
                        className: "bg-slate-100 text-slate-700 border-slate-200",
                      };
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-4 font-semibold text-[#0B1D36]">
                            {new Date(inv.created_at).toLocaleDateString("pt-BR")}
                          </td>
                          <td className="py-3 pr-4 text-slate-600">
                            {inv.engaged_people_count} pessoas
                          </td>
                          <td className="py-3 pr-4 font-semibold text-slate-700 uppercase">
                            {inv.payment_method === "checkout_pro"
                              ? "Cartão / MP"
                              : inv.payment_method ?? "—"}
                          </td>
                          <td className="py-3 pr-4 font-black text-[#0B1D36]">
                            {formatBrlCents(inv.amount_cents)}
                          </td>
                          <td className="py-3 pr-4">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${st.className}`}
                            >
                              {st.label}
                            </span>
                          </td>
                          <td className="py-3 text-right">
                            {inv.status === "pending" && inv.checkout_url ? (
                              <a
                                href={inv.checkout_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-bold text-[#0B1D36] hover:text-amber-700"
                              >
                                <span>Pagar</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : inv.paid_at ? (
                              <span className="text-slate-400">
                                Pago em {new Date(inv.paid_at).toLocaleDateString("pt-BR")}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>
    </AuthenticatedShell>
  );
}
