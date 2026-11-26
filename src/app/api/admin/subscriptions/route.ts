import { NextRequest, NextResponse } from "next/server";
import {
  requirePlatformAdmin,
  type PlatformAdminAuthResult,
} from "@/lib/auth/platform-admin";
import { loadAdminSubscriptionsOverview } from "@/lib/billing/admin-subscriptions";
import { resolveBillingPlanTier } from "@/lib/billing";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface AdminSubscriptionsRouteDeps {
  authResult?: PlatformAdminAuthResult;
  adminSupabaseClient?: ReturnType<typeof createAdminSupabaseClient>;
  now?: Date;
}

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function ensurePlatformAdmin(deps: AdminSubscriptionsRouteDeps) {
  if (deps.authResult) return deps.authResult;
  const supabase = await createServerSupabaseClient();
  return requirePlatformAdmin(supabase);
}

export async function handleGetAdminSubscriptions(
  _req: NextRequest,
  deps: AdminSubscriptionsRouteDeps = {},
) {
  const auth = await ensurePlatformAdmin(deps);
  if (!auth.ok) {
    return noStoreJson(
      { error: auth.reason === "unauthenticated" ? "Não autenticado." : "Acesso restrito ao administrador da plataforma." },
      auth.reason === "unauthenticated" ? 401 : 403,
    );
  }

  try {
    const overview = await loadAdminSubscriptionsOverview(
      deps.adminSupabaseClient,
      deps.now ?? new Date(),
    );
    return noStoreJson(overview, 200);
  } catch (err) {
    return noStoreJson(
      { error: err instanceof Error ? err.message : "Erro ao carregar assinaturas." },
      500,
    );
  }
}

export async function handlePatchAdminSubscription(
  req: NextRequest,
  deps: AdminSubscriptionsRouteDeps = {},
) {
  const auth = await ensurePlatformAdmin(deps);
  if (!auth.ok) {
    return noStoreJson(
      { error: auth.reason === "unauthenticated" ? "Não autenticado." : "Acesso restrito ao administrador da plataforma." },
      auth.reason === "unauthenticated" ? 401 : 403,
    );
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return noStoreJson({ error: "Corpo JSON inválido." }, 400);
  }

  const churchId = typeof body.churchId === "string" ? body.churchId.trim() : "";
  if (!UUID_REGEX.test(churchId)) {
    return noStoreJson({ error: "churchId inválido." }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";
  const admin = deps.adminSupabaseClient ?? createAdminSupabaseClient();
  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();

  const { data: churchRow, error: churchErr } = await admin
    .from("churches")
    .select("id, name, created_at")
    .eq("id", churchId)
    .maybeSingle();

  if (churchErr || !churchRow) {
    return noStoreJson({ error: "Igreja não encontrada." }, 404);
  }

  const { data: existingSub } = await admin
    .from("church_subscriptions")
    .select(
      "id, status, plan_tier_code, custom_monthly_price_cents, trial_starts_at, trial_ends_at, current_period_end, engaged_people_snapshot, metadata",
    )
    .eq("church_id", churchId)
    .maybeSingle();

  let engagedCount = Number(existingSub?.engaged_people_snapshot ?? 0);
  try {
    const { data: rpcCount, error: rpcErr } = await admin.rpc(
      "get_church_engaged_people_count",
      { target_church_id: churchId },
    );
    if (!rpcErr && typeof rpcCount === "number") {
      engagedCount = rpcCount;
    }
  } catch {
    // Fallback para snapshot
  }

  const resolvedPlan = resolveBillingPlanTier(engagedCount, {
    customMonthlyPriceCents:
      typeof existingSub?.custom_monthly_price_cents === "number"
        ? existingSub.custom_monthly_price_cents
        : null,
  });

  if (action === "extend_or_renew") {
    const mode = body.mode === "trial" ? "trial" : body.mode === "active" ? "active" : null;
    const days = Number(body.days);

    if (!mode || !Number.isInteger(days) || days < 1 || days > 3650) {
      return noStoreJson(
        { error: "Informe mode ('active' ou 'trial') e days entre 1 e 3650." },
        400,
      );
    }

    const existingMeta =
      existingSub?.metadata && typeof existingSub.metadata === "object"
        ? (existingSub.metadata as Record<string, unknown>)
        : {};

    const auditEntry = {
      action: mode === "active" ? "manual_activate_renew" : "manual_extend_trial",
      days,
      by: auth.email,
      at: nowIso,
    };

    if (mode === "active") {
      const currentEndMs = existingSub?.current_period_end
        ? new Date(String(existingSub.current_period_end)).getTime()
        : 0;
      const baseMs = Math.max(now.getTime(), Number.isNaN(currentEndMs) ? 0 : currentEndMs);
      const nextPeriodEndIso = new Date(baseMs + days * MS_PER_DAY).toISOString();

      const upsertPayload = {
        church_id: churchId,
        status: "active",
        plan_tier_code: existingSub?.plan_tier_code ?? resolvedPlan.tier.code,
        trial_starts_at: existingSub?.trial_starts_at ?? churchRow.created_at ?? nowIso,
        trial_ends_at:
          existingSub?.trial_ends_at ??
          new Date(now.getTime() + 30 * MS_PER_DAY).toISOString(),
        current_period_start: nowIso,
        current_period_end: nextPeriodEndIso,
        past_due_since: null,
        restricted_at: null,
        suspended_at: null,
        engaged_people_snapshot: engagedCount,
        engaged_people_calculated_at: nowIso,
        payment_provider: "manual",
        metadata: {
          ...existingMeta,
          last_admin_action: auditEntry,
        },
      };

      const { error: upsertErr } = await admin
        .from("church_subscriptions")
        .upsert(upsertPayload, { onConflict: "church_id" });

      if (upsertErr) {
        return noStoreJson({ error: upsertErr.message }, 500);
      }

      return noStoreJson({
        ok: true,
        churchId,
        status: "active",
        currentPeriodEnd: nextPeriodEndIso,
      });
    } else {
      const currentTrialEndMs = existingSub?.trial_ends_at
        ? new Date(String(existingSub.trial_ends_at)).getTime()
        : 0;
      const baseMs = Math.max(now.getTime(), Number.isNaN(currentTrialEndMs) ? 0 : currentTrialEndMs);
      const nextTrialEndIso = new Date(baseMs + days * MS_PER_DAY).toISOString();

      const upsertPayload = {
        church_id: churchId,
        status: "trial",
        plan_tier_code: existingSub?.plan_tier_code ?? resolvedPlan.tier.code,
        trial_starts_at: existingSub?.trial_starts_at ?? churchRow.created_at ?? nowIso,
        trial_ends_at: nextTrialEndIso,
        past_due_since: null,
        restricted_at: null,
        suspended_at: null,
        engaged_people_snapshot: engagedCount,
        engaged_people_calculated_at: nowIso,
        metadata: {
          ...existingMeta,
          last_admin_action: auditEntry,
        },
      };

      const { error: upsertErr } = await admin
        .from("church_subscriptions")
        .upsert(upsertPayload, { onConflict: "church_id" });

      if (upsertErr) {
        return noStoreJson({ error: upsertErr.message }, 500);
      }

      return noStoreJson({
        ok: true,
        churchId,
        status: "trial",
        trialEndsAt: nextTrialEndIso,
      });
    }
  }

  if (action === "set_custom_price") {
    const rawPrice = body.customMonthlyPriceCents;
    let customPriceCents: number | null = null;
    if (rawPrice !== null && rawPrice !== undefined && rawPrice !== "") {
      const parsed = Number(rawPrice);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return noStoreJson(
          { error: "customMonthlyPriceCents deve ser um inteiro positivo em centavos ou null." },
          400,
        );
      }
      customPriceCents = parsed;
    }

    const existingMeta =
      existingSub?.metadata && typeof existingSub.metadata === "object"
        ? (existingSub.metadata as Record<string, unknown>)
        : {};

    const targetTierCode =
      customPriceCents !== null && engagedCount > 2000
        ? "enterprise_custom"
        : existingSub?.plan_tier_code ?? resolvedPlan.tier.code;

    const upsertPayload = {
      church_id: churchId,
      status: existingSub?.status ?? "trial",
      plan_tier_code: targetTierCode,
      custom_monthly_price_cents: customPriceCents,
      trial_starts_at: existingSub?.trial_starts_at ?? churchRow.created_at ?? nowIso,
      trial_ends_at:
        existingSub?.trial_ends_at ??
        new Date(now.getTime() + 30 * MS_PER_DAY).toISOString(),
      engaged_people_snapshot: engagedCount,
      engaged_people_calculated_at: nowIso,
      metadata: {
        ...existingMeta,
        last_admin_action: {
          action: "set_custom_price",
          customMonthlyPriceCents: customPriceCents,
          by: auth.email,
          at: nowIso,
        },
      },
    };

    const { error: upsertErr } = await admin
      .from("church_subscriptions")
      .upsert(upsertPayload, { onConflict: "church_id" });

    if (upsertErr) {
      return noStoreJson({ error: upsertErr.message }, 500);
    }

    return noStoreJson({
      ok: true,
      churchId,
      customMonthlyPriceCents: customPriceCents,
      planTierCode: targetTierCode,
    });
  }

  return noStoreJson({ error: "Ação administrativa inválida." }, 400);
}

export async function GET(req: NextRequest) {
  return handleGetAdminSubscriptions(req);
}

export async function PATCH(req: NextRequest) {
  return handlePatchAdminSubscription(req);
}
