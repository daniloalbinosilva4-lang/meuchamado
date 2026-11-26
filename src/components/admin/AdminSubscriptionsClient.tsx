"use client";

import { useMemo, useState } from "react";
import {
  Building2,
  CalendarPlus,
  CheckCircle2,
  Clock3,
  Coins,
  CreditCard,
  LoaderCircle,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { formatBrlCents, type SubscriptionStatus } from "@/lib/billing";
import type {
  AdminChurchSubscriptionItem,
  AdminSubscriptionsOverview,
} from "@/lib/billing/admin-subscriptions";

const STATUS_META: Record<
  SubscriptionStatus,
  { label: string; badgeClass: string }
> = {
  trial: {
    label: "Em Trial",
    badgeClass: "bg-sky-50 border-sky-200 text-sky-800",
  },
  active: {
    label: "Ativa",
    badgeClass: "bg-emerald-50 border-emerald-200 text-emerald-800",
  },
  past_due: {
    label: "Em Carência",
    badgeClass: "bg-amber-50 border-amber-200 text-amber-900",
  },
  restricted: {
    label: "Somente Leitura",
    badgeClass: "bg-orange-50 border-orange-200 text-orange-900",
  },
  suspended: {
    label: "Expirada / Suspensa",
    badgeClass: "bg-rose-50 border-rose-200 text-rose-900",
  },
};

const INVOICE_BADGES: Record<string, string> = {
  paid: "bg-emerald-50 text-emerald-800 border-emerald-200",
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  overdue: "bg-rose-50 text-rose-800 border-rose-200",
  cancelled: "bg-slate-100 text-slate-600 border-slate-200",
  refunded: "bg-purple-50 text-purple-800 border-purple-200",
  failed: "bg-rose-50 text-rose-800 border-rose-200",
};

function formatDateBr(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

interface AdminSubscriptionsClientProps {
  initialOverview: AdminSubscriptionsOverview;
  adminEmail: string;
}

export function AdminSubscriptionsClient({
  initialOverview,
  adminEmail,
}: AdminSubscriptionsClientProps) {
  const [overview, setOverview] = useState<AdminSubscriptionsOverview>(initialOverview);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Modal de ação por igreja
  const [activeChurch, setActiveChurch] = useState<AdminChurchSubscriptionItem | null>(null);
  const [modalTab, setModalTab] = useState<"renew" | "custom_price">("renew");
  const [renewMode, setRenewMode] = useState<"active" | "trial">("active");
  const [daysInput, setDaysInput] = useState<string>("30");
  const [customPriceReais, setCustomPriceReais] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredChurches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.churches.filter((item) => {
      if (statusFilter === "overdue_group") {
        if (
          item.effectiveStatus !== "past_due" &&
          item.effectiveStatus !== "restricted" &&
          item.effectiveStatus !== "suspended"
        ) {
          return false;
        }
      } else if (statusFilter !== "all" && item.effectiveStatus !== statusFilter) {
        return false;
      }

      if (!q) return true;
      return (
        item.churchName.toLowerCase().includes(q) ||
        (item.ownerEmail ?? "").toLowerCase().includes(q) ||
        (item.churchSlug ?? "").toLowerCase().includes(q)
      );
    });
  }, [overview.churches, search, statusFilter]);

  async function refreshOverview() {
    setIsRefreshing(true);
    try {
      const res = await fetch("/api/admin/subscriptions", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (res.ok) {
        const data = (await res.json()) as AdminSubscriptionsOverview;
        setOverview(data);
      }
    } finally {
      setIsRefreshing(false);
    }
  }

  function openChurchModal(
    church: AdminChurchSubscriptionItem,
    tab: "renew" | "custom_price",
  ) {
    setActiveChurch(church);
    setModalTab(tab);
    setRenewMode(church.effectiveStatus === "trial" ? "trial" : "active");
    setDaysInput("30");
    setCustomPriceReais(
      church.customMonthlyPriceCents !== null
        ? (church.customMonthlyPriceCents / 100).toFixed(2).replace(".", ",")
        : "",
    );
    setFeedback(null);
  }

  async function handleConfirmRenew() {
    if (!activeChurch) return;
    const days = Number.parseInt(daysInput, 10);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      setFeedback({ type: "error", message: "Informe uma quantidade de dias entre 1 e 3650." });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/subscriptions", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          churchId: activeChurch.churchId,
          action: "extend_or_renew",
          mode: renewMode,
          days,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data?.error ?? "Não foi possível atualizar a assinatura.",
        });
        return;
      }

      await refreshOverview();
      setFeedback({
        type: "success",
        message: `${activeChurch.churchName}: ${
          renewMode === "active"
            ? `assinatura ativada/renovada por ${days} dias.`
            : `trial estendido por ${days} dias.`
        }`,
      });
      setActiveChurch(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmCustomPrice(clear = false) {
    if (!activeChurch) return;
    let cents: number | null = null;

    if (!clear) {
      const normalized = customPriceReais.replace(/\./g, "").replace(",", ".").trim();
      const reaisFloat = Number.parseFloat(normalized);
      if (Number.isNaN(reaisFloat) || reaisFloat <= 0) {
        setFeedback({
          type: "error",
          message: "Informe um valor mensal válido em reais (ex.: 249,90).",
        });
        return;
      }
      cents = Math.round(reaisFloat * 100);
    }

    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/subscriptions", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          churchId: activeChurch.churchId,
          action: "set_custom_price",
          customMonthlyPriceCents: cents,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data?.error ?? "Não foi possível salvar o valor customizado.",
        });
        return;
      }

      await refreshOverview();
      setFeedback({
        type: "success",
        message: clear
          ? `${activeChurch.churchName}: valor customizado removido (voltou para a faixa padrão).`
          : `${activeChurch.churchName}: valor customizado definido para ${formatBrlCents(cents!)}.`,
      });
      setActiveChurch(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#8B7139]">
            Super Admin · Plataforma Meu Chamado
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-[#0B1D36]">
            Gestão Global de Assinaturas
          </h1>
          <p className="mt-1 text-sm text-[#122B4A]/70">
            Operando como <span className="font-bold text-[#0B1D36]">{adminEmail}</span> · Acompanhe trials, inadimplência, MRR e planos sob consulta.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void refreshOverview()}
          disabled={isRefreshing}
          className="self-start sm:self-auto"
        >
          {isRefreshing ? (
            <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <SlidersHorizontal className="mr-2 h-4 w-4" />
          )}
          Atualizar dados
        </Button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Resumo Executivo */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#122B4A]/60">
            <span>Total de Igrejas</span>
            <Building2 className="h-4 w-4 text-[#0B1D36]" />
          </div>
          <p className="mt-2 text-2xl font-black text-[#0B1D36]">
            {overview.summary.totalChurches}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-sky-700">
            <span>Em Trial</span>
            <Clock3 className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-black text-sky-800">
            {overview.summary.trialCount}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-emerald-700">
            <span>Ativas</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-black text-emerald-800">
            {overview.summary.activeCount}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-rose-700">
            <span>Inadimplentes / Expiradas</span>
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-black text-rose-800">
            {overview.summary.overdueOrExpiredCount}
          </p>
        </Card>

        <Card className="p-4 border-[#D4AF37]/40 bg-[#FFFDF7]">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#8B7139]">
            <span>MRR Estimado (Ativas)</span>
            <Coins className="h-4 w-4 text-[#D4AF37]" />
          </div>
          <p className="mt-2 text-2xl font-black text-[#0B1D36]">
            {formatBrlCents(overview.summary.estimatedMrrCents)}
          </p>
        </Card>
      </div>

      {/* Filtros */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#122B4A]/40" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome da igreja, slug ou e-mail do responsável..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-4 py-2 text-sm text-[#0B1D36] focus:border-[#8B7139] focus:outline-none focus:ring-1 focus:ring-[#8B7139]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { key: "all", label: "Todas" },
              { key: "trial", label: "Trial" },
              { key: "active", label: "Ativas" },
              { key: "overdue_group", label: "Inadimplentes / Expiradas" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  statusFilter === tab.key
                    ? "bg-[#0B1D36] text-white"
                    : "border border-slate-200 bg-white text-[#122B4A]/75 hover:bg-slate-50"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Tabela de Igrejas */}
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wider text-[#122B4A]/65">
              <tr>
                <th className="px-4 py-3">Igreja / Responsável</th>
                <th className="px-4 py-3">Engajadas</th>
                <th className="px-4 py-3">Faixa & Valor</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Vencimento</th>
                <th className="px-4 py-3">Últimas Faturas</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredChurches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#122B4A]/60">
                    Nenhuma igreja encontrada para os filtros aplicados.
                  </td>
                </tr>
              ) : (
                filteredChurches.map((church) => {
                  const statusMeta = STATUS_META[church.effectiveStatus];
                  return (
                    <tr key={church.churchId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-extrabold text-[#0B1D36]">{church.churchName}</p>
                        <p className="text-xs text-[#122B4A]/65">
                          {church.ownerEmail ?? "E-mail do responsável não localizado"}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top font-bold text-[#0B1D36]">
                        {church.engagedPeopleCount}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <p className="font-bold text-[#0B1D36]">{church.formattedMonthlyPrice}</p>
                        <p className="text-xs text-[#122B4A]/65">{church.planTierName}</p>
                        {church.customMonthlyPriceCents !== null && (
                          <span className="mt-1 inline-block rounded-full border border-[#D4AF37]/40 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                            Plano customizado
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                        {church.effectiveStatus === "trial" && (
                          <p className="mt-1 text-[11px] text-[#122B4A]/60">
                            {church.daysRemainingInTrial}d restantes
                          </p>
                        )}
                        {church.daysOverdue > 0 && (
                          <p className="mt-1 text-[11px] font-semibold text-rose-700">
                            {church.daysOverdue}d em atraso
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs font-semibold text-[#122B4A]">
                        {formatDateBr(church.dueAt)}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        {church.recentInvoices.length === 0 ? (
                          <span className="text-xs text-[#122B4A]/45">Sem faturas</span>
                        ) : (
                          <div className="space-y-1">
                            {church.recentInvoices.slice(0, 2).map((inv) => (
                              <div key={inv.id} className="flex items-center gap-1.5 text-[11px]">
                                <span
                                  className={`rounded border px-1.5 py-0.5 font-bold ${
                                    INVOICE_BADGES[inv.status] ?? "bg-slate-50 text-slate-700 border-slate-200"
                                  }`}
                                >
                                  {inv.status}
                                </span>
                                <span className="font-semibold text-[#0B1D36]">
                                  {formatBrlCents(inv.amountCents)}
                                </span>
                                <span className="text-[#122B4A]/50">
                                  ({formatDateBr(inv.paidAt ?? inv.dueAt)})
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openChurchModal(church, "renew")}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#0B1D36] hover:bg-slate-50"
                          >
                            <CalendarPlus className="h-3.5 w-3.5 text-[#8B7139]" />
                            Renovar / Trial
                          </button>
                          <button
                            type="button"
                            onClick={() => openChurchModal(church, "custom_price")}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            Valor
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal de Ação Administrativa */}
      {activeChurch && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmitting) {
              setActiveChurch(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8B7139]">
                  Ação Administrativa
                </p>
                <h2 className="mt-1 text-lg font-black text-[#0B1D36]">
                  {activeChurch.churchName}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setActiveChurch(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setModalTab("renew")}
                className={`rounded-xl border py-2 text-xs font-bold ${
                  modalTab === "renew"
                    ? "border-[#0B1D36] bg-[#0B1D36] text-white"
                    : "border-slate-200 text-[#122B4A]"
                }`}
              >
                Ativar / Estender Prazo
              </button>
              <button
                type="button"
                onClick={() => setModalTab("custom_price")}
                className={`rounded-xl border py-2 text-xs font-bold ${
                  modalTab === "custom_price"
                    ? "border-[#0B1D36] bg-[#0B1D36] text-white"
                    : "border-slate-200 text-[#122B4A]"
                }`}
              >
                Valor Customizado
              </button>
            </div>

            {modalTab === "renew" ? (
              <div className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#0B1D36] mb-1.5">
                    Tipo de liberação
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRenewMode("active")}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                        renewMode === "active"
                          ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                          : "border-slate-200 text-[#122B4A]"
                      }`}
                    >
                      Ativar / Renovar (Pago)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenewMode("trial")}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                        renewMode === "trial"
                          ? "border-sky-600 bg-sky-50 text-sky-900"
                          : "border-slate-200 text-[#122B4A]"
                      }`}
                    >
                      Estender Trial
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-renew-days"
                    className="block text-xs font-bold text-[#0B1D36] mb-1"
                  >
                    Quantidade de dias
                  </label>
                  <input
                    id="admin-renew-days"
                    type="number"
                    min={1}
                    max={3650}
                    value={daysInput}
                    onChange={(e) => setDaysInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-[#0B1D36] focus:border-[#8B7139] focus:outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveChurch(null)}
                    disabled={isSubmitting}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void handleConfirmRenew()}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? "Salvando..." : "Confirmar Liberação"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-[#122B4A]/70">
                  Ideal para igrejas acima de 2.000 pessoas engajadas (<strong>Sob consulta</strong>).
                  Deixe em branco ou clique em remover para voltar à faixa automática.
                </p>

                <div>
                  <label
                    htmlFor="admin-custom-price"
                    className="block text-xs font-bold text-[#0B1D36] mb-1"
                  >
                    Valor mensal customizado (R$)
                  </label>
                  <input
                    id="admin-custom-price"
                    type="text"
                    value={customPriceReais}
                    onChange={(e) => setCustomPriceReais(e.target.value)}
                    placeholder="Ex.: 249,90"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-[#0B1D36] focus:border-[#8B7139] focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {activeChurch.customMonthlyPriceCents !== null ? (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleConfirmCustomPrice(true)}
                      className="text-xs font-bold text-rose-700 hover:underline disabled:opacity-50"
                    >
                      Remover valor customizado
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setActiveChurch(null)}
                      disabled={isSubmitting}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      onClick={() => void handleConfirmCustomPrice(false)}
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? "Salvando..." : "Salvar Valor"}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
