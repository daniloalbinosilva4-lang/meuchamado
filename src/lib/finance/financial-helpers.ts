export type FinancialTransactionType = "income" | "expense";
export type FinancialTransactionStatus = "pending" | "paid" | "cancelled";
export type FinancialPaymentMethod = "pix" | "cash" | "card" | "transfer" | "boleto" | "other";

export interface FinancialCategory {
  id: string;
  church_id: string;
  name: string;
  type: FinancialTransactionType;
  is_active: boolean;
}

export interface FinancialCostCenter {
  id: string;
  church_id: string;
  name: string;
  description?: string | null;
  is_active: boolean;
}

export interface FinancialTransactionRecord {
  id: string;
  church_id: string;
  type: FinancialTransactionType;
  category_id?: string | null;
  category_name?: string | null;
  cost_center_id?: string | null;
  cost_center_name?: string | null;
  amount_cents: number;
  transaction_date: string;
  description: string;
  payment_method: string;
  status: FinancialTransactionStatus;
  created_at: string;
}

export function hasFinancialAccess(
  role: string,
  metadata?: Record<string, unknown> | null,
): boolean {
  if (role === "owner" || role === "administrator") {
    return true;
  }
  const flag = metadata?.financial_access;
  return flag === true || flag === "true";
}

export function calculateFinancialSummary(
  transactions: Array<{
    type: FinancialTransactionType;
    amount_cents: number;
    status: FinancialTransactionStatus;
  }>,
): {
  totalIncomeCents: number;
  totalExpenseCents: number;
  balanceCents: number;
  pendingCount: number;
} {
  let totalIncomeCents = 0;
  let totalExpenseCents = 0;
  let pendingCount = 0;

  for (const t of transactions) {
    if (t.status === "cancelled") continue;
    if (t.status === "pending") pendingCount++;
    const cents = Math.max(0, Number(t.amount_cents) || 0);
    if (t.type === "income") totalIncomeCents += cents;
    else totalExpenseCents += cents;
  }

  return {
    totalIncomeCents,
    totalExpenseCents,
    balanceCents: totalIncomeCents - totalExpenseCents,
    pendingCount,
  };
}

export function formatCurrencyBrl(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format((Number(cents) || 0) / 100);
}

function escapeCsvCell(value: string): string {
  const cleaned = String(value ?? "").replace(/"/g, '""');
  return `"${cleaned}"`;
}

export function transactionsToCsv(transactions: FinancialTransactionRecord[]): string {
  const header = [
    "Data",
    "Tipo",
    "Descrição",
    "Categoria",
    "Centro de Custo",
    "Forma de Pagamento",
    "Status",
    "Valor (R$)",
  ].join(";");

  const rows = transactions.map((t) => {
    const typeLabel = t.type === "income" ? "Receita" : "Despesa";
    const amountReais = ((Number(t.amount_cents) || 0) / 100).toFixed(2).replace(".", ",");
    return [
      escapeCsvCell(t.transaction_date),
      escapeCsvCell(typeLabel),
      escapeCsvCell(t.description),
      escapeCsvCell(t.category_name ?? "-"),
      escapeCsvCell(t.cost_center_name ?? "-"),
      escapeCsvCell(t.payment_method),
      escapeCsvCell(t.status),
      escapeCsvCell(amountReais),
    ].join(";");
  });

  return [header, ...rows].join("\n");
}
