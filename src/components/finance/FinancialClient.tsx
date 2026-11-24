"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  Plus,
  Download,
  Loader2,
  AlertTriangle,
  Tag,
  Building2,
} from "lucide-react";
import {
  createFinancialCategoryAction,
  createFinancialCostCenterAction,
  createFinancialTransactionAction,
  updateFinancialTransactionStatusAction,
} from "@/app/financeiro/actions";
import {
  calculateFinancialSummary,
  formatCurrencyBrl,
  type FinancialCategory,
  type FinancialCostCenter,
  type FinancialPaymentMethod,
  type FinancialTransactionRecord,
  type FinancialTransactionStatus,
  type FinancialTransactionType,
} from "@/lib/finance/financial-helpers";

interface FinancialClientProps {
  transactions: FinancialTransactionRecord[];
  categories: FinancialCategory[];
  costCenters: FinancialCostCenter[];
  isPersisted: boolean;
}

export function FinancialClient({
  transactions,
  categories,
  costCenters,
  isPersisted,
}: FinancialClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; text: string } | null>(null);

  const [periodMonth, setPeriodMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [showAllPeriods, setShowAllPeriods] = useState(true);

  // Novo Lançamento
  const [showTxForm, setShowTxForm] = useState(false);
  const [txType, setTxType] = useState<FinancialTransactionType>("income");
  const [amountReais, setAmountReais] = useState("");
  const [transactionDate, setTransactionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<FinancialPaymentMethod>("pix");
  const [status, setStatus] = useState<FinancialTransactionStatus>("paid");

  // Nova Categoria & Centro de Custo
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryType, setNewCategoryType] = useState<FinancialTransactionType>("income");
  const [newCostCenterName, setNewCostCenterName] = useState("");

  const filteredTransactions = useMemo(() => {
    if (showAllPeriods || !periodMonth) return transactions;
    return transactions.filter((t) => t.transaction_date.startsWith(periodMonth));
  }, [transactions, periodMonth, showAllPeriods]);

  const summary = useMemo(
    () => calculateFinancialSummary(filteredTransactions),
    [filteredTransactions],
  );

  function handleCreateTransaction(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const parsedReais = Number(amountReais.replace(",", "."));
    const amountCents = Math.round(parsedReais * 100);

    startTransition(async () => {
      const res = await createFinancialTransactionAction({
        type: txType,
        amountCents,
        transactionDate,
        description,
        categoryId: categoryId || null,
        costCenterId: costCenterId || null,
        paymentMethod,
        status,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Lançamento financeiro registrado." });
      setAmountReais("");
      setDescription("");
      setShowTxForm(false);
      router.refresh();
    });
  }

  function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createFinancialCategoryAction({
        name: newCategoryName,
        type: newCategoryType,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Categoria adicionada." });
      setNewCategoryName("");
      router.refresh();
    });
  }

  function handleCreateCostCenter(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createFinancialCostCenterAction({
        name: newCostCenterName,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Centro de custo adicionado." });
      setNewCostCenterName("");
      router.refresh();
    });
  }

  function handleStatusChange(txId: string, nextStatus: FinancialTransactionStatus) {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateFinancialTransactionStatusAction({
        transactionId: txId,
        status: nextStatus,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {!isPersisted && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-black">Tabelas financeiras aguardando migração no Staging</p>
            <p className="text-xs mt-1">
              Aplique <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">202611210009_church_financial_core.sql</code> no SQL Editor do Supabase Staging para habilitar lançamentos reais com RLS restrita.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border p-3.5 text-xs font-semibold ${
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* RESUMO FINANCEIRO */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold uppercase text-slate-500">
            <span>Receitas do Período</span>
            <TrendingUp className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="mt-3 text-3xl font-black text-emerald-700">
            {formatCurrencyBrl(summary.totalIncomeCents)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold uppercase text-slate-500">
            <span>Despesas do Período</span>
            <TrendingDown className="h-5 w-5 text-red-600" />
          </div>
          <p className="mt-3 text-3xl font-black text-red-700">
            {formatCurrencyBrl(summary.totalExpenseCents)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold uppercase text-slate-500">
            <span>Saldo do Período</span>
            <Wallet className="h-5 w-5 text-[#122B4A]" />
          </div>
          <p
            className={`mt-3 text-3xl font-black ${
              summary.balanceCents >= 0 ? "text-[#0B1D36]" : "text-red-700"
            }`}
          >
            {formatCurrencyBrl(summary.balanceCents)}
          </p>
        </div>
      </div>

      {/* BARRA DE AÇÕES & FILTRO */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2 font-bold text-[#0B1D36] cursor-pointer">
            <input
              type="checkbox"
              checked={showAllPeriods}
              onChange={(e) => setShowAllPeriods(e.target.checked)}
            />
            Todo o período
          </label>
          {!showAllPeriods && (
            <input
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-[#0B1D36]"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href="/api/financeiro/export"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-extrabold text-[#122B4A] hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </a>

          <button
            type="button"
            onClick={() => setShowTxForm((v) => !v)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#0B1D36]"
          >
            <Plus className="h-4 w-4" />
            Novo Lançamento
          </button>
        </div>
      </div>

      {/* FORMULÁRIO DE LANÇAMENTO */}
      {showTxForm && (
        <form
          onSubmit={handleCreateTransaction}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
        >
          <h3 className="text-sm font-black text-[#0B1D36]">Registrar Lançamento Financeiro</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Tipo *</label>
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as FinancialTransactionType)}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-[#0B1D36]"
              >
                <option value="income">Receita (Entrada)</option>
                <option value="expense">Despesa (Saída)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Valor (R$) *</label>
              <input
                type="text"
                required
                placeholder="Ex.: 250,00"
                value={amountReais}
                onChange={(e) => setAmountReais(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Data *</label>
              <input
                type="date"
                required
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Pagamento</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as FinancialPaymentMethod)}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
              >
                <option value="pix">PIX</option>
                <option value="transfer">Transferência</option>
                <option value="cash">Dinheiro</option>
                <option value="card">Cartão</option>
                <option value="boleto">Boleto</option>
                <option value="other">Outro</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Descrição *</label>
              <input
                type="text"
                required
                placeholder="Ex.: Oferta Culto Domingo / Conta de Energia"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Categoria</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
              >
                <option value="">Sem categoria</option>
                {categories
                  .filter((c) => c.type === txType)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Centro de Custo</label>
              <select
                value={costCenterId}
                onChange={(e) => setCostCenterId(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
              >
                <option value="">Geral</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as FinancialTransactionStatus)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#0B1D36]"
            >
              <option value="paid">Pago / Liquidado</option>
              <option value="pending">Pendente</option>
            </select>

            <div className="flex gap-2">
              <button type="button" onClick={() => setShowTxForm(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
                Cancelar
              </button>
              <button type="submit" disabled={isPending} className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white">
                {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Salvar Lançamento
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TABELA DE LANÇAMENTOS + CONFIGURAÇÃO RÁPIDA DE CATEGORIAS / CENTROS DE CUSTO */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <h3 className="text-sm font-black text-[#0B1D36]">
            Lançamentos ({filteredTransactions.length})
          </h3>
          {filteredTransactions.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Nenhum lançamento registrado para o filtro atual.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredTransactions.map((t) => (
                <div
                  key={t.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#0B1D36]">{t.description}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        {t.category_name ?? "Sem categoria"}
                      </span>
                      {t.cost_center_name && t.cost_center_name !== "-" && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          {t.cost_center_name}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {new Date(`${t.transaction_date}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC" })} • {t.payment_method.toUpperCase()}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-sm font-black ${
                        t.status === "cancelled"
                          ? "text-slate-400 line-through"
                          : t.type === "income"
                            ? "text-emerald-700"
                            : "text-red-700"
                      }`}
                    >
                      {t.type === "income" ? "+" : "-"} {formatCurrencyBrl(t.amount_cents)}
                    </span>

                    <select
                      value={t.status}
                      onChange={(e) =>
                        handleStatusChange(t.id, e.target.value as FinancialTransactionStatus)
                      }
                      className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-bold text-[#0B1D36]"
                    >
                      <option value="paid">Pago</option>
                      <option value="pending">Pendente</option>
                      <option value="cancelled">Cancelado</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <form
            onSubmit={handleCreateCategory}
            className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs"
          >
            <h3 className="text-xs font-black uppercase tracking-wider text-[#0B1D36] flex items-center gap-2">
              <Tag className="h-4 w-4 text-[#9B7C39]" />
              Categorias ({categories.length})
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                required
                placeholder="Nome (ex.: Dízimos, Energia)"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                className="flex-1 h-9 rounded-xl border border-slate-200 px-3 text-xs"
              />
              <select
                value={newCategoryType}
                onChange={(e) => setNewCategoryType(e.target.value as FinancialTransactionType)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-xs font-bold"
              >
                <option value="income">Receita</option>
                <option value="expense">Despesa</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={isPending}
              className="w-full rounded-xl bg-slate-100 py-2 text-xs font-extrabold text-[#0B1D36] hover:bg-slate-200"
            >
              Adicionar Categoria
            </button>
          </form>

          <form
            onSubmit={handleCreateCostCenter}
            className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs"
          >
            <h3 className="text-xs font-black uppercase tracking-wider text-[#0B1D36] flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#9B7C39]" />
              Centros de Custo ({costCenters.length})
            </h3>
            <input
              type="text"
              required
              placeholder="Nome (ex.: Sede Mogi, Missões, Kids)"
              value={newCostCenterName}
              onChange={(e) => setNewCostCenterName(e.target.value)}
              className="w-full h-9 rounded-xl border border-slate-200 px-3 text-xs"
            />
            <button
              type="submit"
              disabled={isPending}
              className="w-full rounded-xl bg-slate-100 py-2 text-xs font-extrabold text-[#0B1D36] hover:bg-slate-200"
            >
              Adicionar Centro de Custo
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
