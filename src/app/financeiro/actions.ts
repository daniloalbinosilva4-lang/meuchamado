"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  enforceActionWriteBillingGuard,
  type BillingAccessStateRow,
} from "@/lib/billing/guard";
import {
  hasFinancialAccess,
  type FinancialPaymentMethod,
  type FinancialTransactionStatus,
  type FinancialTransactionType,
} from "@/lib/finance/financial-helpers";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type FinanceActionDeps = {
  supabaseClient?: any;
  contextResult?: CurrentChurchContextResult;
  financialMetadataOverride?: Record<string, unknown> | null;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

async function verifyFinancialAuthorization(
  supabase: any,
  deps?: FinanceActionDeps,
) {
  const ctxRes = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase));
  if (!ctxRes.ok) {
    return { error: "Sessão inválida ou acesso negado." as string, context: null };
  }
  const { context } = ctxRes;

  let metadata = deps?.financialMetadataOverride ?? null;
  if (!metadata && !["owner", "administrator"].includes(context.role)) {
    const { data: membership } = await supabase
      .from("church_memberships")
      .select("metadata")
      .eq("id", context.membershipId)
      .eq("church_id", context.churchId)
      .maybeSingle();
    metadata = (membership?.metadata ?? null) as Record<string, unknown> | null;
  }

  if (!hasFinancialAccess(context.role, metadata)) {
    return {
      error: "Acesso financeiro restrito a proprietários, administradores e perfil financeiro autorizado.",
      context: null,
    };
  }

  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, context: null };
  }

  return { error: null, context };
}

function revalidateFinance(deps?: FinanceActionDeps) {
  if (deps?.revalidate) deps.revalidate("/financeiro");
  else {
    try {
      revalidatePath("/financeiro");
    } catch {
      // outside Next runtime
    }
  }
}

export async function createFinancialCategoryAction(
  input: { name: string; type: FinancialTransactionType },
  deps?: FinanceActionDeps,
) {
  const name = (input.name ?? "").trim();
  if (name.length < 2) {
    return { error: "Informe o nome da categoria financeira." };
  }
  if (!["income", "expense"].includes(input.type)) {
    return { error: "Tipo de categoria inválido." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const auth = await verifyFinancialAuthorization(supabase, deps);
  if (auth.error || !auth.context) return { error: auth.error ?? "Acesso negado." };

  const { error } = await supabase.from("financial_categories").insert({
    church_id: auth.context.churchId,
    name: name.slice(0, 80),
    type: input.type,
    is_active: true,
  });

  if (error) {
    if (error.code === "23505") {
      return { error: "Já existe uma categoria com esse nome e tipo nesta igreja." };
    }
    return { error: error.message || "Erro ao criar categoria." };
  }

  revalidateFinance(deps);
  return { success: true };
}

export async function createFinancialCostCenterAction(
  input: { name: string; description?: string },
  deps?: FinanceActionDeps,
) {
  const name = (input.name ?? "").trim();
  if (name.length < 2) {
    return { error: "Informe o nome do centro de custo." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const auth = await verifyFinancialAuthorization(supabase, deps);
  if (auth.error || !auth.context) return { error: auth.error ?? "Acesso negado." };

  const { error } = await supabase.from("financial_cost_centers").insert({
    church_id: auth.context.churchId,
    name: name.slice(0, 80),
    description: (input.description ?? "").trim().slice(0, 300) || null,
    is_active: true,
  });

  if (error) {
    if (error.code === "23505") {
      return { error: "Já existe um centro de custo com esse nome nesta igreja." };
    }
    return { error: error.message || "Erro ao criar centro de custo." };
  }

  revalidateFinance(deps);
  return { success: true };
}

export async function createFinancialTransactionAction(
  input: {
    type: FinancialTransactionType;
    amountCents: number;
    transactionDate: string;
    description: string;
    categoryId?: string | null;
    costCenterId?: string | null;
    paymentMethod?: FinancialPaymentMethod;
    status?: FinancialTransactionStatus;
  },
  deps?: FinanceActionDeps,
) {
  if (!["income", "expense"].includes(input.type)) {
    return { error: "Tipo de lançamento inválido." };
  }
  const amountCents = Math.floor(Number(input.amountCents) || 0);
  if (amountCents <= 0) {
    return { error: "Informe um valor maior que zero." };
  }
  const description = (input.description ?? "").trim();
  if (description.length < 2) {
    return { error: "Informe a descrição do lançamento." };
  }
  const transactionDate = (input.transactionDate ?? "").trim() || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(transactionDate)) {
    return { error: "Data do lançamento inválida." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const auth = await verifyFinancialAuthorization(supabase, deps);
  if (auth.error || !auth.context) return { error: auth.error ?? "Acesso negado." };

  const categoryId =
    input.categoryId && UUID_REGEX.test(input.categoryId.trim())
      ? input.categoryId.trim()
      : null;
  const costCenterId =
    input.costCenterId && UUID_REGEX.test(input.costCenterId.trim())
      ? input.costCenterId.trim()
      : null;

  const { error } = await supabase.from("financial_transactions").insert({
    church_id: auth.context.churchId,
    type: input.type,
    category_id: categoryId,
    cost_center_id: costCenterId,
    amount_cents: amountCents,
    transaction_date: transactionDate,
    description: description.slice(0, 200),
    payment_method: input.paymentMethod ?? "pix",
    status: input.status ?? "paid",
    created_by_user_id: auth.context.authUserId,
  });

  if (error) {
    return { error: error.message || "Erro ao registrar lançamento financeiro." };
  }

  revalidateFinance(deps);
  return { success: true };
}

export async function updateFinancialTransactionStatusAction(
  input: { transactionId: string; status: FinancialTransactionStatus },
  deps?: FinanceActionDeps,
) {
  if (!UUID_REGEX.test((input.transactionId ?? "").trim())) {
    return { error: "Lançamento inválido." };
  }
  if (!["pending", "paid", "cancelled"].includes(input.status)) {
    return { error: "Status inválido." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const auth = await verifyFinancialAuthorization(supabase, deps);
  if (auth.error || !auth.context) return { error: auth.error ?? "Acesso negado." };

  const { error } = await supabase
    .from("financial_transactions")
    .update({ status: input.status, updated_at: new Date().toISOString() })
    .eq("id", input.transactionId.trim())
    .eq("church_id", auth.context.churchId);

  if (error) {
    return { error: error.message || "Erro ao atualizar status do lançamento." };
  }

  revalidateFinance(deps);
  return { success: true };
}
