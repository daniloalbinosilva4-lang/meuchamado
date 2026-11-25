import { NextResponse, type NextRequest } from "next/server";
import {
  resolveMercadoPagoPaymentTransition,
  type SubscriptionStatus,
} from "@/lib/billing";
import {
  fetchMercadoPagoPayment,
  verifyMercadoPagoWebhookSignature,
  type FetchedMercadoPagoPayment,
  type MercadoPagoClientDeps,
} from "@/lib/billing/mercadopago";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export interface MercadoPagoWebhookDeps extends MercadoPagoClientDeps {
  adminSupabaseClient?: unknown;
  webhookSecret?: string;
  fetchPayment?: (paymentId: string) => Promise<FetchedMercadoPagoPayment>;
  now?: Date;
}

interface WebhookAdminClientLike {
  from: (table: string) => {
    insert: (payload: Record<string, unknown>) => PromiseLike<{
      data?: unknown;
      error: { code?: string; message?: string } | null;
    }>;
    upsert?: (
      payload: Record<string, unknown>,
      options?: { onConflict?: string; ignoreDuplicates?: boolean },
    ) => {
      select?: (cols?: string) => PromiseLike<{
        data: Array<Record<string, unknown>> | null;
        error: { code?: string; message?: string } | null;
      }>;
    } & PromiseLike<{
      data?: unknown;
      error: { code?: string; message?: string } | null;
    }>;
    select: (cols?: string) => {
      eq: (col: string, val: unknown) => {
        maybeSingle: () => PromiseLike<{
          data: Record<string, unknown> | null;
          error: { code?: string; message?: string } | null;
        }>;
      };
    };
    update: (payload: Record<string, unknown>) => {
      eq: (col: string, val: unknown) => {
        eq?: (col2: string, val2: unknown) => PromiseLike<{
          error: { code?: string; message?: string } | null;
        }>;
      } & PromiseLike<{
        error: { code?: string; message?: string } | null;
      }>;
    };
  };
}

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function extractWebhookDetails(
  request: NextRequest,
  body: Record<string, unknown> | null,
) {
  const url = new URL(request.url);
  const queryDataId = url.searchParams.get("data.id") ?? url.searchParams.get("id");
  const queryTopic = url.searchParams.get("type") ?? url.searchParams.get("topic");

  const bodyData =
    body && typeof body.data === "object" && body.data !== null
      ? (body.data as Record<string, unknown>)
      : null;

  const bodyDataId =
    bodyData && (typeof bodyData.id === "string" || typeof bodyData.id === "number")
      ? String(bodyData.id)
      : null;

  const resourceId = (queryDataId ?? bodyDataId ?? "").trim() || null;
  const eventType = String(
    body?.type ?? body?.topic ?? queryTopic ?? "unknown",
  ).toLowerCase();
  const action = typeof body?.action === "string" ? body.action : "";

  return { resourceId, eventType, action };
}

export async function handleMercadoPagoWebhook(
  request: NextRequest,
  deps: MercadoPagoWebhookDeps = {},
) {
  const rawBody = await request.json().catch(() => null);
  const body =
    rawBody && typeof rawBody === "object"
      ? (rawBody as Record<string, unknown>)
      : null;

  const { resourceId, eventType, action } = extractWebhookDetails(request, body);
  const xSignature = request.headers.get("x-signature");
  const xRequestId = request.headers.get("x-request-id");

  // 1. Validação obrigatória HMAC-SHA256 (fail-closed)
  const signatureCheck = verifyMercadoPagoWebhookSignature({
    xSignature,
    xRequestId,
    dataId: resourceId,
    secret: deps.webhookSecret,
  });

  if (!signatureCheck.valid) {
    return noStoreJson(
      {
        error: "Assinatura do webhook inválida ou ausente.",
        reason: signatureCheck.reason,
      },
      401,
    );
  }

  const providerEventId =
    (xRequestId && xRequestId.trim()) ||
    `${eventType}:${resourceId ?? "none"}:${action || signatureCheck.ts || "0"}`;

  const admin = (deps.adminSupabaseClient ?? createAdminSupabaseClient()) as WebhookAdminClientLike;
  const now = deps.now ?? new Date();

  const sanitizedPayload = {
    type: eventType,
    action: action || null,
    resource_id: resourceId,
    live_mode: typeof body?.live_mode === "boolean" ? body.live_mode : null,
  };

  // 2. Registro idempotente em public.billing_webhook_events
  //    (equivalente a ON CONFLICT (provider, provider_event_id) DO NOTHING)
  let isDuplicate = false;
  const eventsTable = admin.from("billing_webhook_events");
  if (typeof eventsTable.upsert === "function") {
    const upsertBuilder = eventsTable.upsert(
      {
        provider: "mercadopago",
        provider_event_id: providerEventId,
        event_type: eventType,
        resource_id: resourceId,
        signature_valid: true,
        processing_status: "received",
        payload_sanitized: sanitizedPayload,
      },
      {
        onConflict: "provider,provider_event_id",
        ignoreDuplicates: true,
      },
    );

    if (typeof upsertBuilder.select === "function") {
      const { data: insertedRows, error: upsertError } = await upsertBuilder.select("id");
      if (upsertError) {
        if (upsertError.code === "23505") {
          isDuplicate = true;
        } else {
          console.error("[webhooks/mercadopago] erro ao registrar evento:", upsertError.message);
          return noStoreJson({ error: "Erro ao persistir evento de webhook." }, 500);
        }
      } else if (!insertedRows || insertedRows.length === 0) {
        isDuplicate = true;
      }
    } else {
      const { error: upsertError } = await upsertBuilder;
      if (upsertError?.code === "23505") {
        isDuplicate = true;
      } else if (upsertError) {
        return noStoreJson({ error: "Erro ao persistir evento de webhook." }, 500);
      }
    }
  } else {
    const { error: insertError } = await eventsTable.insert({
      provider: "mercadopago",
      provider_event_id: providerEventId,
      event_type: eventType,
      resource_id: resourceId,
      signature_valid: true,
      processing_status: "received",
      payload_sanitized: sanitizedPayload,
    });

    if (insertError) {
      if (insertError.code === "23505") {
        isDuplicate = true;
      } else {
        console.error("[webhooks/mercadopago] erro ao gravar evento:", insertError.message);
        return noStoreJson({ error: "Erro ao persistir evento de webhook." }, 500);
      }
    }
  }

  if (isDuplicate) {
    return noStoreJson({
      ok: true,
      idempotentReplay: true,
      providerEventId,
    });
  }

  const updateWebhookEvent = async (fields: Record<string, unknown>) => {
    const updateBuilder = admin.from("billing_webhook_events").update(fields).eq("provider_event_id", providerEventId);
    if (typeof updateBuilder.eq === "function") {
      await updateBuilder.eq("provider", "mercadopago");
    } else {
      await updateBuilder;
    }
  };

  // 3. Ignora tópicos não relacionados a pagamentos
  if (eventType !== "payment" || !resourceId) {
    await updateWebhookEvent({
      processing_status: "ignored",
      processed_at: now.toISOString(),
    });
    return noStoreJson({ ok: true, ignored: true, eventType });
  }

  // 4. Consulta oficial GET /v1/payments/{id} no Mercado Pago (nunca confia apenas no webhook)
  let payment: FetchedMercadoPagoPayment;
  try {
    payment = deps.fetchPayment
      ? await deps.fetchPayment(resourceId)
      : await fetchMercadoPagoPayment(resourceId, {
          accessToken: deps.accessToken,
          fetchImpl: deps.fetchImpl,
        });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao consultar pagamento.";
    await updateWebhookEvent({
      processing_status: "failed",
      error_message: message.slice(0, 500),
      processed_at: now.toISOString(),
    });
    return noStoreJson({ error: "Falha ao validar pagamento no Mercado Pago." }, 502);
  }

  if (!payment.externalReference) {
    await updateWebhookEvent({
      processing_status: "ignored",
      error_message: "Pagamento sem external_reference.",
      processed_at: now.toISOString(),
    });
    return noStoreJson({ ok: true, ignored: true, reason: "missing_external_reference" });
  }

  // 5. Localiza fatura e valida external_reference + transaction_amount
  const { data: invoice, error: invoiceErr } = await admin
    .from("billing_invoices")
    .select("id, church_id, subscription_id, amount_cents, status, external_reference")
    .eq("external_reference", payment.externalReference)
    .maybeSingle();

  if (invoiceErr || !invoice) {
    await updateWebhookEvent({
      processing_status: "ignored",
      error_message: "Fatura não encontrada para external_reference.",
      processed_at: now.toISOString(),
    });
    return noStoreJson({ ok: true, ignored: true, reason: "invoice_not_found" });
  }

  const expectedCents = Number(invoice.amount_cents ?? 0);
  const receivedCents = Math.round(payment.transactionAmount * 100);
  if (expectedCents <= 0 || receivedCents !== expectedCents) {
    await updateWebhookEvent({
      church_id: invoice.church_id,
      invoice_id: invoice.id,
      processing_status: "failed",
      error_message: `Divergência de valor: esperado ${expectedCents} centavos, recebido ${receivedCents} centavos.`,
      processed_at: now.toISOString(),
    });
    return noStoreJson(
      { error: "Divergência entre valor pago e valor da fatura." },
      409,
    );
  }

  const { data: subscription, error: subErr } = await admin
    .from("church_subscriptions")
    .select("id, church_id, status")
    .eq("id", invoice.subscription_id)
    .maybeSingle();

  if (subErr || !subscription) {
    await updateWebhookEvent({
      church_id: invoice.church_id,
      invoice_id: invoice.id,
      processing_status: "failed",
      error_message: "Assinatura vinculada à fatura não encontrada.",
      processed_at: now.toISOString(),
    });
    return noStoreJson({ error: "Assinatura não encontrada." }, 404);
  }

  const currentSubStatus = String(subscription.status ?? "trial") as SubscriptionStatus;
  const paidAt = payment.dateApproved ? new Date(payment.dateApproved) : now;
  const transition = resolveMercadoPagoPaymentTransition(
    currentSubStatus,
    payment.status,
    Number.isNaN(paidAt.getTime()) ? now : paidAt,
  );

  // 6. Atualiza fatura
  const invoiceUpdate: Record<string, unknown> = {
    status: transition.nextInvoiceStatus,
    provider_payment_id: payment.id,
  };
  if (transition.nextInvoiceStatus === "paid") {
    invoiceUpdate.paid_at = (Number.isNaN(paidAt.getTime()) ? now : paidAt).toISOString();
  }
  if (payment.paymentMethodId === "pix") {
    invoiceUpdate.payment_method = "pix";
  } else if (payment.paymentMethodId) {
    invoiceUpdate.payment_method = "card";
  }

  await admin
    .from("billing_invoices")
    .update(invoiceUpdate)
    .eq("id", invoice.id);

  // 7. Atualiza assinatura (approved -> active +30d, limpando past_due_since/restricted_at/suspended_at)
  const subscriptionUpdate: Record<string, unknown> = {
    status: transition.nextSubscriptionStatus,
  };
  if (transition.nextPeriodStart && transition.nextPeriodEnd) {
    subscriptionUpdate.current_period_start = transition.nextPeriodStart.toISOString();
    subscriptionUpdate.current_period_end = transition.nextPeriodEnd.toISOString();
  }
  if (transition.clearDunningTimestamps) {
    subscriptionUpdate.past_due_since = null;
    subscriptionUpdate.restricted_at = null;
    subscriptionUpdate.suspended_at = null;
  } else if (
    transition.nextSubscriptionStatus === "past_due" &&
    currentSubStatus !== "past_due"
  ) {
    subscriptionUpdate.past_due_since = now.toISOString();
  }

  await admin
    .from("church_subscriptions")
    .update(subscriptionUpdate)
    .eq("id", subscription.id);

  await updateWebhookEvent({
    church_id: invoice.church_id,
    invoice_id: invoice.id,
    processing_status: "processed",
    processed_at: now.toISOString(),
  });

  return noStoreJson({
    ok: true,
    processed: true,
    churchId: invoice.church_id,
    invoiceId: invoice.id,
    invoiceStatus: transition.nextInvoiceStatus,
    subscriptionStatus: transition.nextSubscriptionStatus,
  });
}

export async function POST(request: NextRequest) {
  return handleMercadoPagoWebhook(request);
}
