import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { SubscriptionStatus } from "@/lib/billing";

export const dynamic = "force-dynamic";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PAST_DUE_GRACE_DAYS = 5;
const BILLING_PORTAL_URL = "https://www.meuchamado.org/assinatura";

export type BillingAlertType =
  | "trial_7d"
  | "trial_2d"
  | "renewal_7d"
  | "renewal_2d"
  | "entered_past_due"
  | "entered_expired";

export interface BillingCronDeps {
  adminSupabaseClient?: ReturnType<typeof createAdminSupabaseClient>;
  cronSecret?: string;
  resendApiKey?: string;
  resendFromEmail?: string;
  fetchImpl?: typeof fetch;
  now?: Date;
}

function isCronAuthorized(req: NextRequest, overrideSecret?: string): boolean {
  const configuredSecret = (overrideSecret ?? process.env.CRON_SECRET ?? "").trim();
  if (!configuredSecret) return false;

  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!bearer) return false;

  const expectedBuf = Buffer.from(configuredSecret);
  const receivedBuf = Buffer.from(bearer);
  if (expectedBuf.length !== receivedBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

function computeDaysRemaining(targetIso: string | null, now: Date): number | null {
  if (!targetIso) return null;
  const targetMs = new Date(targetIso).getTime();
  if (Number.isNaN(targetMs)) return null;
  return Math.ceil((targetMs - now.getTime()) / MS_PER_DAY);
}

function computeDaysOverdue(originIso: string | null, now: Date): number {
  if (!originIso) return 0;
  const originMs = new Date(originIso).getTime();
  if (Number.isNaN(originMs)) return 0;
  const diff = now.getTime() - originMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / MS_PER_DAY);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildBillingAlertEmail(params: {
  churchName: string;
  alertType: BillingAlertType;
  dueDateIso: string | null;
}) {
  const safeChurch = escapeHtml(params.churchName);
  const formattedDate = params.dueDateIso
    ? new Date(params.dueDateIso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
    : "em breve";

  let subject = "";
  let headline = "";
  let bodyText = "";

  switch (params.alertType) {
    case "trial_7d":
      subject = `Meu Chamado · Faltam 7 dias para o fim do período de teste (${params.churchName})`;
      headline = "Seu período de teste termina em 7 dias";
      bodyText = `O período gratuito da igreja <strong>${safeChurch}</strong> se encerra em <strong>${formattedDate}</strong>. Regularize sua assinatura para manter o acesso completo sem interrupções.`;
      break;
    case "trial_2d":
      subject = `Meu Chamado · Últimos 2 dias do período de teste (${params.churchName})`;
      headline = "Faltam apenas 2 dias para o fim do teste gratuito";
      bodyText = `O período gratuito da igreja <strong>${safeChurch}</strong> termina em <strong>${formattedDate}</strong>. Acesse o painel de assinatura para ativar seu plano agora.`;
      break;
    case "renewal_7d":
      subject = `Meu Chamado · Sua assinatura vence em 7 dias (${params.churchName})`;
      headline = "Lembrete amigável: vencimento em 7 dias";
      bodyText = `A assinatura atual da igreja <strong>${safeChurch}</strong> vence em <strong>${formattedDate}</strong>. Você pode gerar a próxima cobrança via Pix ou Cartão diretamente no portal.`;
      break;
    case "renewal_2d":
      subject = `Meu Chamado · Sua assinatura vence em 2 dias (${params.churchName})`;
      headline = "Sua assinatura vence em 2 dias";
      bodyText = `Faltam 2 dias para o vencimento da assinatura de <strong>${safeChurch}</strong> (${formattedDate}). Regularize antecipadamente para evitar bloqueios.`;
      break;
    case "entered_past_due":
      subject = `Meu Chamado · Pagamento pendente (${params.churchName})`;
      headline = "Identificamos uma pendência na sua assinatura";
      bodyText = `O ciclo da igreja <strong>${safeChurch}</strong> venceu em <strong>${formattedDate}</strong>. Você está no período de carência de ${PAST_DUE_GRACE_DAYS} dias com acesso preservado. Regularize o pagamento para continuar ativo.`;
      break;
    case "entered_expired":
      subject = `Meu Chamado · Assinatura expirada (${params.churchName})`;
      headline = "Assinatura expirada — regularização necessária";
      bodyText = `O prazo da assinatura da igreja <strong>${safeChurch}</strong> expirou em <strong>${formattedDate}</strong> e o acesso operacional foi suspenso. O histórico da igreja está 100% preservado; basta regularizar o pagamento para reativar imediatamente.`;
      break;
  }

  const html = `
    <div style="font-family: Inter, Arial, sans-serif; color: #0B1D36; max-width: 560px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px;">
      <p style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #8B7139; margin: 0 0 8px;">Meu Chamado · Assinatura</p>
      <h1 style="font-size: 20px; font-weight: 800; color: #0B1D36; margin: 0 0 12px;">${headline}</h1>
      <p style="font-size: 14px; line-height: 1.6; color: #334155; margin: 0 0 20px;">${bodyText}</p>
      <a href="${BILLING_PORTAL_URL}" style="display: inline-block; background: #0B1D36; color: #FFFFFF; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 20px; border-radius: 10px;">
        Acessar Minha Assinatura
      </a>
      <p style="font-size: 12px; color: #64748b; margin: 20px 0 0;">Ou acesse diretamente: <a href="${BILLING_PORTAL_URL}" style="color: #8B7139;">${BILLING_PORTAL_URL}</a></p>
    </div>
  `.trim();

  const text = `${headline}\n\n${bodyText.replace(/<[^>]+>/g, "")}\n\nAcesse: ${BILLING_PORTAL_URL}`;

  return { subject, html, text };
}

async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  apiKey: string;
  fromEmail: string;
  fetchImpl: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await params.fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `Meu Chamado <${params.fromEmail}>`,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });

    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro desconhecido no envio Resend",
    };
  }
}

export async function handleCronBilling(
  req: NextRequest,
  deps: BillingCronDeps = {},
) {
  if (!isCronAuthorized(req, deps.cronSecret)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const admin = deps.adminSupabaseClient ?? createAdminSupabaseClient();
  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();
  const todayKey = nowIso.slice(0, 10);
  const fetchImpl = deps.fetchImpl ?? fetch;

  const resendApiKey = (deps.resendApiKey ?? process.env.RESEND_API_KEY ?? "").trim();
  const resendFromEmail = (deps.resendFromEmail ?? process.env.RESEND_FROM_EMAIL ?? "").trim();
  const emailLive = Boolean(resendApiKey && resendFromEmail);

  const { data: subscriptions, error: subError } = await admin
    .from("church_subscriptions")
    .select(
      "id, church_id, status, trial_ends_at, current_period_end, past_due_since, suspended_at, payer_email",
    );

  if (subError) {
    return NextResponse.json({ error: subError.message }, { status: 500 });
  }

  const rows = (subscriptions ?? []) as Array<{
    id: string;
    church_id: string;
    status: SubscriptionStatus;
    trial_ends_at: string;
    current_period_end: string | null;
    past_due_since: string | null;
    suspended_at: string | null;
    payer_email: string | null;
  }>;

  if (rows.length === 0) {
    return NextResponse.json({
      ok: true,
      scanned: 0,
      transitions: { toPastDue: 0, toExpired: 0 },
      emailsSent: 0,
      emailsSkippedDuplicate: 0,
      dryRun: !emailLive,
    });
  }

  const churchIds = Array.from(new Set(rows.map((r) => r.church_id)));
  const [churchesRes, ownersRes] = await Promise.all([
    admin.from("churches").select("id, name").in("id", churchIds),
    admin
      .from("church_memberships")
      .select("church_id, auth_user_id, person_id, role")
      .in("church_id", churchIds)
      .in("role", ["owner", "administrator"])
      .eq("status", "active"),
  ]);

  const churchNameMap = new Map<string, string>(
    (churchesRes.data ?? []).map((c: { id: string; name: string }) => [c.id, c.name]),
  );

  const ownerMemberships = (ownersRes.data ?? []) as Array<{
    church_id: string;
    auth_user_id: string;
    person_id: string | null;
    role: string;
  }>;

  const personIds = Array.from(
    new Set(
      ownerMemberships
        .map((m) => m.person_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const peopleRes =
    personIds.length > 0
      ? await admin.from("people").select("id, email").in("id", personIds)
      : { data: [] };

  const personEmailMap = new Map<string, string>(
    (peopleRes.data ?? [])
      .filter((p: { id: string; email?: string | null }) => Boolean(p.email))
      .map((p: { id: string; email: string }) => [p.id, p.email]),
  );

  const authEmailCache = new Map<string, string | null>();
  async function resolveOwnerEmail(
    churchId: string,
    payerEmail: string | null,
  ): Promise<string | null> {
    if (payerEmail && payerEmail.includes("@")) return payerEmail.trim();

    const churchOwners = ownerMemberships
      .filter((m) => m.church_id === churchId)
      .sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : 0));

    for (const owner of churchOwners) {
      if (owner.person_id) {
        const pEmail = personEmailMap.get(owner.person_id);
        if (pEmail && pEmail.includes("@")) return pEmail.trim();
      }

      if (owner.auth_user_id) {
        if (!authEmailCache.has(owner.auth_user_id)) {
          try {
            const { data } = await admin.auth.admin.getUserById(owner.auth_user_id);
            authEmailCache.set(owner.auth_user_id, data?.user?.email ?? null);
          } catch {
            authEmailCache.set(owner.auth_user_id, null);
          }
        }
        const authEmail = authEmailCache.get(owner.auth_user_id);
        if (authEmail && authEmail.includes("@")) return authEmail.trim();
      }
    }

    return null;
  }

  let toPastDue = 0;
  let toExpired = 0;
  let emailsSent = 0;
  let emailsSkippedDuplicate = 0;

  for (const sub of rows) {
    let effectiveStatus: SubscriptionStatus = sub.status;
    const alertsToSend: Array<{ type: BillingAlertType; dueDateIso: string | null }> = [];

    // 1. Transições automáticas de status vencidos
    if (sub.status === "trial") {
      const trialEndsMs = new Date(sub.trial_ends_at).getTime();
      if (!Number.isNaN(trialEndsMs) && trialEndsMs < now.getTime()) {
        // Trial expirado passa para 'suspended' (equivalente canônico de 'expired' no schema)
        const { error: updateErr } = await admin
          .from("church_subscriptions")
          .update({
            status: "suspended",
            suspended_at: sub.suspended_at ?? nowIso,
          })
          .eq("id", sub.id);

        if (!updateErr) {
          effectiveStatus = "suspended";
          toExpired++;
          alertsToSend.push({ type: "entered_expired", dueDateIso: sub.trial_ends_at });
        }
      } else {
        const remainingDays = computeDaysRemaining(sub.trial_ends_at, now);
        if (remainingDays === 7) {
          alertsToSend.push({ type: "trial_7d", dueDateIso: sub.trial_ends_at });
        } else if (remainingDays === 2) {
          alertsToSend.push({ type: "trial_2d", dueDateIso: sub.trial_ends_at });
        }
      }
    } else if (sub.status === "active") {
      if (sub.current_period_end) {
        const periodEndMs = new Date(sub.current_period_end).getTime();
        if (!Number.isNaN(periodEndMs) && periodEndMs < now.getTime()) {
          const overdueDays = computeDaysOverdue(sub.current_period_end, now);
          if (overdueDays > PAST_DUE_GRACE_DAYS) {
            const { error: updateErr } = await admin
              .from("church_subscriptions")
              .update({
                status: "suspended",
                past_due_since: sub.past_due_since ?? sub.current_period_end,
                suspended_at: sub.suspended_at ?? nowIso,
              })
              .eq("id", sub.id);

            if (!updateErr) {
              effectiveStatus = "suspended";
              toExpired++;
              alertsToSend.push({
                type: "entered_expired",
                dueDateIso: sub.current_period_end,
              });
            }
          } else {
            const { error: updateErr } = await admin
              .from("church_subscriptions")
              .update({
                status: "past_due",
                past_due_since: sub.past_due_since ?? nowIso,
              })
              .eq("id", sub.id);

            if (!updateErr) {
              effectiveStatus = "past_due";
              toPastDue++;
              alertsToSend.push({
                type: "entered_past_due",
                dueDateIso: sub.current_period_end,
              });
            }
          }
        } else {
          const remainingDays = computeDaysRemaining(sub.current_period_end, now);
          if (remainingDays === 7) {
            alertsToSend.push({ type: "renewal_7d", dueDateIso: sub.current_period_end });
          } else if (remainingDays === 2) {
            alertsToSend.push({ type: "renewal_2d", dueDateIso: sub.current_period_end });
          }
        }
      }
    } else if (sub.status === "past_due") {
      const originIso = sub.current_period_end ?? sub.past_due_since;
      const overdueDays = computeDaysOverdue(originIso, now);
      if (overdueDays > PAST_DUE_GRACE_DAYS) {
        const { error: updateErr } = await admin
          .from("church_subscriptions")
          .update({
            status: "suspended",
            suspended_at: sub.suspended_at ?? nowIso,
          })
          .eq("id", sub.id);

        if (!updateErr) {
          effectiveStatus = "suspended";
          toExpired++;
          alertsToSend.push({ type: "entered_expired", dueDateIso: originIso });
        }
      }
    }

    // 2. Envio idempotente de alertas por e-mail
    if (alertsToSend.length === 0) continue;

    const recipientEmail = await resolveOwnerEmail(sub.church_id, sub.payer_email);
    if (!recipientEmail) continue;

    const churchName = churchNameMap.get(sub.church_id) ?? "Sua Igreja";

    for (const alert of alertsToSend) {
      const dedupKey = `${todayKey}:${sub.church_id}:${alert.type}`;
      const { error: dedupErr } = await admin.from("billing_webhook_events").insert({
        provider: "billing_cron",
        provider_event_id: dedupKey,
        event_type: alert.type,
        resource_id: sub.id,
        church_id: sub.church_id,
        signature_valid: true,
        processing_status: emailLive ? "processed" : "ignored",
        payload_sanitized: {
          status: effectiveStatus,
          due_date: alert.dueDateIso,
          dry_run: !emailLive,
        },
        processed_at: nowIso,
      });

      if (dedupErr) {
        if (dedupErr.code === "23505" || dedupErr.message?.toLowerCase().includes("duplicate")) {
          emailsSkippedDuplicate++;
        }
        continue;
      }

      if (!emailLive) {
        continue;
      }

      const emailPayload = buildBillingAlertEmail({
        churchName,
        alertType: alert.type,
        dueDateIso: alert.dueDateIso,
      });

      const sendRes = await sendResendEmail({
        to: recipientEmail,
        subject: emailPayload.subject,
        html: emailPayload.html,
        text: emailPayload.text,
        apiKey: resendApiKey,
        fromEmail: resendFromEmail,
        fetchImpl,
      });

      if (sendRes.ok) {
        emailsSent++;
      } else {
        await admin
          .from("billing_webhook_events")
          .update({
            processing_status: "failed",
            error_message: sendRes.error ?? "Resend error",
          })
          .eq("provider", "billing_cron")
          .eq("provider_event_id", dedupKey);
      }
    }
  }

  return NextResponse.json({
    ok: true,
    scanned: rows.length,
    transitions: { toPastDue, toExpired },
    emailsSent,
    emailsSkippedDuplicate,
    dryRun: !emailLive,
  });
}

export async function GET(req: NextRequest) {
  return handleCronBilling(req);
}

export async function POST(req: NextRequest) {
  return handleCronBilling(req);
}
