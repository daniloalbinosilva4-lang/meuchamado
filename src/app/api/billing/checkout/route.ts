import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  isBillingAdminRole,
  resolveBillingPlanTier,
} from "@/lib/billing";
import {
  createMercadoPagoCheckoutPreference,
  createMercadoPagoPixPayment,
  normalizeTaxDocument,
  type CreatedCheckoutPreferenceResult,
  type CreatedPixPaymentResult,
  type MercadoPagoClientDeps,
} from "@/lib/billing/mercadopago";
import { PrivateApiResponse } from "@/lib/private-api-response";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host");
  if (!host) return false;

  try {
    const originHost = new URL(origin).host;
    const targetHost = host.split(":")[0];
    return originHost === host || originHost === targetHost;
  } catch {
    return false;
  }
}

function getAppOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const forwardedProto = request.headers.get("x-forwarded-proto") ?? "https";
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return request.nextUrl?.origin ?? new URL(request.url).origin;
}

export interface BillingCheckoutDependencies extends MercadoPagoClientDeps {
  supabaseClient?: unknown;
  adminSupabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  createPixPayment?: typeof createMercadoPagoPixPayment;
  createCheckoutPreference?: typeof createMercadoPagoCheckoutPreference;
  now?: Date;
}

interface CheckoutAdminClientLike {
  rpc: (
    fn: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
  from: (table: string) => {
    select: (cols?: string) => {
      eq: (col: string, val: unknown) => {
        maybeSingle: () => PromiseLike<{
          data: Record<string, unknown> | null;
          error: { code?: string; message?: string } | null;
        }>;
      };
    };
    insert: (payload: Record<string, unknown>) => {
      select: (cols?: string) => {
        single: () => PromiseLike<{
          data: Record<string, unknown> | null;
          error: { code?: string; message?: string } | null;
        }>;
      };
    };
    update: (payload: Record<string, unknown>) => {
      eq: (col: string, val: unknown) => PromiseLike<{
        error: { code?: string; message?: string } | null;
      }>;
    };
  };
}

export async function handleCreateBillingCheckout(
  request: NextRequest,
  deps: BillingCheckoutDependencies = {},
) {
  if (!isSameOrigin(request)) {
    return PrivateApiResponse.json(
      { error: "Origem da solicitação não permitida." },
      { status: 403 },
    );
  }

  const contextResult =
    deps.contextResult ??
    (await resolveCurrentChurchContext(
      (deps.supabaseClient as Awaited<ReturnType<typeof createServerSupabaseClient>> | undefined) ??
        (await createServerSupabaseClient()),
    ));

  if (!contextResult.ok) {
    return PrivateApiResponse.json(
      {
        error:
          contextResult.reason === "unauthenticated"
            ? "Sua sessão expirou. Entre novamente."
            : "Sem permissão para acessar cobranças.",
      },
      { status: contextResult.reason === "unauthenticated" ? 401 : 403 },
    );
  }

  const { context } = contextResult;
  if (!isBillingAdminRole(context.role)) {
    return PrivateApiResponse.json(
      {
        error:
          "Somente o proprietário ou administrador da igreja pode gerenciar pagamentos e assinatura.",
      },
      { status: 403 },
    );
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return PrivateApiResponse.json(
      { error: "Corpo da requisição inválido." },
      { status: 400 },
    );
  }

  const body = rawBody as Record<string, unknown>;
  const method = body.method === "pix" || body.method === "checkout_pro" ? body.method : null;
  if (!method) {
    return PrivateApiResponse.json(
      { error: "Método de pagamento inválido. Escolha 'pix' ou 'checkout_pro'." },
      { status: 400 },
    );
  }

  const normalizedDoc = normalizeTaxDocument(body.payerDocument);
  if (!normalizedDoc) {
    return PrivateApiResponse.json(
      { error: "Informe um CPF ou CNPJ válido para emissão da cobrança." },
      { status: 400 },
    );
  }

  const rawEmail = typeof body.payerEmail === "string" ? body.payerEmail.trim().toLowerCase() : "";
  if (!rawEmail || !EMAIL_REGEX.test(rawEmail) || rawEmail.length > 254) {
    return PrivateApiResponse.json(
      { error: "Informe um e-mail válido para o pagador." },
      { status: 400 },
    );
  }

  const admin = (deps.adminSupabaseClient ?? createAdminSupabaseClient()) as CheckoutAdminClientLike;

  // 1. Recalcula no servidor a contagem real de pessoas engajadas (nunca confia em valor/faixa do cliente)
  const [engagedRes, subRes, churchRes] = await Promise.all([
    admin.rpc("get_church_engaged_people_count", {
      target_church_id: context.churchId,
    }),
    admin
      .from("church_subscriptions")
      .select("id, status, plan_tier_code, custom_monthly_price_cents")
      .eq("church_id", context.churchId)
      .maybeSingle(),
    admin
      .from("churches")
      .select("id, name")
      .eq("id", context.churchId)
      .maybeSingle(),
  ]);

  if (engagedRes.error) {
    console.error("[billing/checkout] erro ao calcular pessoas engajadas:", engagedRes.error.message);
    return PrivateApiResponse.json(
      { error: "Não foi possível apurar o número de pessoas engajadas da igreja." },
      { status: 500 },
    );
  }

  if (subRes.error || !subRes.data?.id) {
    return PrivateApiResponse.json(
      { error: "Assinatura da igreja não localizada. Contate o suporte." },
      { status: 404 },
    );
  }

  const engagedPeopleCount = Math.max(0, Math.floor(Number(engagedRes.data ?? 0)));
  const customMonthlyPriceCents =
    typeof subRes.data.custom_monthly_price_cents === "number"
      ? subRes.data.custom_monthly_price_cents
      : null;

  const resolvedPlan = resolveBillingPlanTier(engagedPeopleCount, {
    customMonthlyPriceCents,
  });

  // 2. Caso >2.000 pessoas engajadas sem valor customizado configurado -> cotação comercial
  if (resolvedPlan.requiresCustomQuote || resolvedPlan.effectiveMonthlyPriceCents === null) {
    return PrivateApiResponse.json(
      {
        code: "custom_quote_required",
        customQuoteRequired: true,
        engagedPeopleCount,
        tier: resolvedPlan.tier,
        message:
          "Sua igreja possui mais de 2.000 pessoas engajadas. Entre em contato com nossa equipe comercial para configurar sua faixa personalizada.",
        contactEmail: "comercial@meuchamado.org",
      },
      { status: 422 },
    );
  }

  const amountCents = resolvedPlan.effectiveMonthlyPriceCents;
  const churchName =
    typeof churchRes.data?.name === "string" && churchRes.data.name.trim()
      ? churchRes.data.name.trim()
      : "Igreja";
  const now = deps.now ?? new Date();
  const cycleEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const dueAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  const invoiceId = crypto.randomUUID();
  const externalReference = `mc_inv_${invoiceId}`;
  const origin = getAppOrigin(request);
  const notificationUrl = `${origin}/api/webhooks/mercadopago`;
  const description = `Meu Chamado — ${resolvedPlan.tier.name} (${churchName})`;

  let pixResult: CreatedPixPaymentResult | null = null;
  let preferenceResult: CreatedCheckoutPreferenceResult | null = null;

  try {
    if (method === "pix") {
      const createPix = deps.createPixPayment ?? createMercadoPagoPixPayment;
      pixResult = await createPix(
        {
          amountCents,
          description,
          externalReference,
          payerEmail: rawEmail,
          payerDocument: normalizedDoc,
          payerFirstName: context.displayName ?? undefined,
          notificationUrl,
        },
        {
          accessToken: deps.accessToken,
          fetchImpl: deps.fetchImpl,
        },
      );
    } else {
      const createPref =
        deps.createCheckoutPreference ?? createMercadoPagoCheckoutPreference;
      preferenceResult = await createPref(
        {
          amountCents,
          title: `Assinatura Meu Chamado — ${resolvedPlan.tier.name}`,
          description,
          externalReference,
          payerEmail: rawEmail,
          payerDocument: normalizedDoc,
          backUrlBase: origin,
          notificationUrl,
        },
        {
          accessToken: deps.accessToken,
          fetchImpl: deps.fetchImpl,
        },
      );
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Erro ao comunicar com o Mercado Pago.";
    console.error("[billing/checkout] erro provedor Mercado Pago:", errMsg);
    return PrivateApiResponse.json(
      { error: "Não foi possível iniciar o pagamento no Mercado Pago. Tente novamente." },
      { status: 502 },
    );
  }

  // 3. Persiste fatura com external_reference único (sem documento completo!)
  const { data: invoice, error: insertError } = await admin
    .from("billing_invoices")
    .insert({
      id: invoiceId,
      church_id: context.churchId,
      subscription_id: String(subRes.data.id),
      billing_cycle_start: now.toISOString(),
      billing_cycle_end: cycleEnd.toISOString(),
      due_at: dueAt.toISOString(),
      engaged_people_count: engagedPeopleCount,
      plan_tier_code: resolvedPlan.tier.code,
      amount_cents: amountCents,
      currency: "BRL",
      status: "pending",
      payment_method: method,
      payment_provider: "mercadopago",
      provider_preference_id: preferenceResult?.providerPreferenceId ?? null,
      provider_payment_id: pixResult?.providerPaymentId ?? null,
      external_reference: externalReference,
      checkout_url: preferenceResult?.checkoutUrl ?? null,
      pix_qr_code: pixResult?.pixQrCode ?? null,
      pix_qr_code_base64: pixResult?.pixQrCodeBase64 ?? null,
      pix_expires_at: pixResult?.pixExpiresAt ?? null,
      metadata: {
        initiated_by_auth_user_id: context.authUserId,
        payer_document_type: normalizedDoc.type,
        payer_document_last4: normalizedDoc.last4,
      },
    })
    .select("id, external_reference, amount_cents, status, payment_method, checkout_url, pix_qr_code, pix_qr_code_base64, pix_expires_at, due_at")
    .single();

  if (insertError || !invoice) {
    console.error("[billing/checkout] erro ao gravar billing_invoices:", insertError?.message);
    return PrivateApiResponse.json(
      { error: "Cobrança gerada, mas não foi possível registrá-la no sistema." },
      { status: 500 },
    );
  }

  // 4. Atualiza snapshot de engajamento e metadados sanitizados do pagador (APENAS tipo e últimos 4 dígitos)
  await admin
    .from("church_subscriptions")
    .update({
      plan_tier_code: resolvedPlan.tier.code,
      engaged_people_snapshot: engagedPeopleCount,
      engaged_people_calculated_at: now.toISOString(),
      payer_document_type: normalizedDoc.type,
      payer_document_last4: normalizedDoc.last4,
      payer_email: rawEmail,
    })
    .eq("id", String(subRes.data.id));

  return PrivateApiResponse.json(
    {
      invoice: {
        id: String(invoice.id),
        externalReference: String(invoice.external_reference ?? externalReference),
        amountCents,
        formattedAmount: resolvedPlan.formattedMonthlyPrice,
        planTierCode: resolvedPlan.tier.code,
        planTierName: resolvedPlan.tier.name,
        engagedPeopleCount,
        method,
        status: String(invoice.status ?? "pending"),
        checkoutUrl: preferenceResult?.checkoutUrl ?? null,
        pixQrCode: pixResult?.pixQrCode ?? null,
        pixQrCodeBase64: pixResult?.pixQrCodeBase64 ?? null,
        pixExpiresAt: pixResult?.pixExpiresAt ?? null,
        dueAt: dueAt.toISOString(),
      },
    },
    { status: 201 },
  );
}

export async function POST(request: NextRequest) {
  return handleCreateBillingCheckout(request);
}
