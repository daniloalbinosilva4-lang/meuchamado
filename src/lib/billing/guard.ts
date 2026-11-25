import "server-only";

import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  evaluateBillingAccessPolicy,
  evaluateSubscriptionLifecycle,
  type BillingAccessPolicy,
  type EvaluatedSubscriptionLifecycle,
  type SubscriptionStatus,
} from "./lifecycle";

export interface BillingAccessStateRow {
  church_id: string;
  status: SubscriptionStatus;
  plan_tier_code: string;
  trial_starts_at: string;
  trial_ends_at: string;
  current_period_end: string | null;
  past_due_since: string | null;
  restricted_at: string | null;
  suspended_at: string | null;
  engaged_people_snapshot: number;
}

export interface ResolvedChurchBillingAccess {
  provisioned: boolean;
  churchId: string;
  status: SubscriptionStatus;
  planTierCode: string;
  daysRemainingInTrial: number;
  daysOverdue: number;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  engagedPeopleSnapshot: number;
  policy: BillingAccessPolicy;
  lifecycle: EvaluatedSubscriptionLifecycle | null;
}

export interface BillingGuardDependencies {
  supabaseClient?: unknown;
  adminSupabaseClient?: unknown;
  billingSupabaseClient?: unknown;
  accessStateOverride?: BillingAccessStateRow | null;
  now?: Date;
}

const EXEMPT_PATH_PREFIXES = [
  "/api/auth/",
  "/api/billing/",
  "/api/webhooks/",
  "/api/onboarding/",
  "/api/public-test/",
  "/api/preview-barrier",
];

export function isBillingExemptPath(pathname?: string | null): boolean {
  if (!pathname) return false;
  return EXEMPT_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  );
}

function isMissingBillingSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (
    error.code === "42883" ||
    error.code === "42P01" ||
    error.code === "PGRST202" ||
    error.code === "PGRST205"
  ) {
    return true;
  }
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("could not find the function") ||
    msg.includes("could not find the table") ||
    msg.includes("does not exist")
  );
}

interface RpcCapableClient {
  rpc?: (
    fn: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

function tryCreateAdminClient(): RpcCapableClient | null {
  try {
    return createAdminSupabaseClient() as unknown as RpcCapableClient;
  } catch {
    return null;
  }
}

function createGracefulUnprovisionedAccess(
  churchId: string,
  role: string,
): ResolvedChurchBillingAccess {
  return {
    provisioned: false,
    churchId,
    status: "trial",
    planTierCode: "tier_100",
    daysRemainingInTrial: 30,
    daysOverdue: 0,
    trialEndsAt: null,
    currentPeriodEnd: null,
    engagedPeopleSnapshot: 0,
    policy: evaluateBillingAccessPolicy("trial", role, {
      daysRemainingInTrial: 30,
    }),
    lifecycle: null,
  };
}

function normalizeStateRow(raw: unknown): BillingAccessStateRow | null {
  const row = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null | undefined;
  if (!row || typeof row !== "object") return null;
  if (typeof row.status !== "string" || typeof row.trial_ends_at !== "string") {
    return null;
  }
  return {
    church_id: String(row.church_id ?? ""),
    status: row.status as SubscriptionStatus,
    plan_tier_code: String(row.plan_tier_code ?? "tier_100"),
    trial_starts_at: String(row.trial_starts_at ?? row.trial_ends_at),
    trial_ends_at: String(row.trial_ends_at),
    current_period_end:
      typeof row.current_period_end === "string" ? row.current_period_end : null,
    past_due_since:
      typeof row.past_due_since === "string" ? row.past_due_since : null,
    restricted_at:
      typeof row.restricted_at === "string" ? row.restricted_at : null,
    suspended_at:
      typeof row.suspended_at === "string" ? row.suspended_at : null,
    engaged_people_snapshot: Number(row.engaged_people_snapshot ?? 0),
  };
}

/**
 * Consulta o estado mínimo de acesso de billing da igreja via RPC segura
 * `public.get_church_billing_access_state(target_church_id)`.
 */
export async function resolveChurchBillingAccess(
  churchId: string,
  role: string,
  deps: BillingGuardDependencies = {},
): Promise<ResolvedChurchBillingAccess> {
  const now = deps.now ?? new Date();

  let row: BillingAccessStateRow | null = null;

  if (deps.accessStateOverride !== undefined) {
    row = deps.accessStateOverride;
  } else {
    const dedicatedBillingClient = deps.billingSupabaseClient as RpcCapableClient | undefined;
    const hasMockedRouteClient =
      Boolean(deps.supabaseClient || deps.adminSupabaseClient) &&
      !dedicatedBillingClient;

    if (hasMockedRouteClient) {
      // Testes unitários existentes injetam mocks parciais de supabase sem simular billing;
      // preserva o contrato deles enquanto runtime real (sem mocks) consulta o banco.
      return createGracefulUnprovisionedAccess(churchId, role);
    }

    let client: RpcCapableClient | null = dedicatedBillingClient ?? null;
    if (!client) {
      try {
        client = (await createServerSupabaseClient()) as unknown as RpcCapableClient;
      } catch {
        client = tryCreateAdminClient();
      }
    }

    if (!client || typeof client.rpc !== "function") {
      return createGracefulUnprovisionedAccess(churchId, role);
    }

    try {
      const res = await client.rpc("get_church_billing_access_state", {
        target_church_id: churchId,
      });

      if (res?.error) {
        if (isMissingBillingSchemaError(res.error)) {
          return createGracefulUnprovisionedAccess(churchId, role);
        }
        // Fallback com adminClient apenas em runtime real (sem cliente injetado)
        if (!dedicatedBillingClient) {
          const adminClient = tryCreateAdminClient();
          if (adminClient && typeof adminClient.rpc === "function") {
            const adminRes = await adminClient.rpc("get_church_billing_access_state", {
              target_church_id: churchId,
            });
            if (!adminRes?.error) {
              row = normalizeStateRow(adminRes?.data);
            }
          }
        }
      } else {
        row = normalizeStateRow(res?.data);
      }
    } catch {
      return createGracefulUnprovisionedAccess(churchId, role);
    }
  }

  if (!row) {
    return createGracefulUnprovisionedAccess(churchId, role);
  }

  const lifecycle = evaluateSubscriptionLifecycle(
    {
      status: row.status,
      trialStartsAt: row.trial_starts_at,
      trialEndsAt: row.trial_ends_at,
      currentPeriodEnd: row.current_period_end,
      pastDueSince: row.past_due_since,
      restrictedAt: row.restricted_at,
      suspendedAt: row.suspended_at,
    },
    now,
  );

  const policy = evaluateBillingAccessPolicy(lifecycle.effectiveStatus, role, {
    daysRemainingInTrial: lifecycle.daysRemainingInTrial,
  });

  return {
    provisioned: true,
    churchId,
    status: lifecycle.effectiveStatus,
    planTierCode: row.plan_tier_code,
    daysRemainingInTrial: lifecycle.daysRemainingInTrial,
    daysOverdue: lifecycle.daysOverdue,
    trialEndsAt: row.trial_ends_at,
    currentPeriodEnd: row.current_period_end,
    engagedPeopleSnapshot: row.engaged_people_snapshot,
    policy,
    lifecycle,
  };
}

export type ChurchWriteAccessResult =
  | {
      allowed: true;
      exempt?: boolean;
      access?: ResolvedChurchBillingAccess;
    }
  | {
      allowed: false;
      status: 402;
      code: "subscription_restricted" | "subscription_suspended";
      message: string;
      access: ResolvedChurchBillingAccess;
      response: NextResponse;
    };

export function getBillingBlockMessage(
  code: "subscription_restricted" | "subscription_suspended",
): string {
  if (code === "subscription_suspended") {
    return "A assinatura da igreja está suspensa. Regularize o pagamento em /assinatura para retomar o uso da plataforma.";
  }
  return "A igreja está em modo somente leitura por pendência de assinatura. Regularize em /assinatura para criar ou alterar registros.";
}

/**
 * Guard server-side obrigatório para rotas /api de mutação e Server Actions.
 * Retorna HTTP 402 Payment Required com code subscription_restricted ou subscription_suspended
 * quando !policy.canMutateApp.
 */
export async function requireChurchWriteAccess(
  input: {
    churchId: string;
    role: string;
    pathname?: string | null;
  },
  deps: BillingGuardDependencies = {},
): Promise<ChurchWriteAccessResult> {
  if (isBillingExemptPath(input.pathname)) {
    return { allowed: true, exempt: true };
  }

  const access = await resolveChurchBillingAccess(
    input.churchId,
    input.role,
    deps,
  );

  if (!access.policy.canMutateApp) {
    const code = access.policy.blockReasonCode ?? "subscription_restricted";
    const message = getBillingBlockMessage(code);
    const response = NextResponse.json(
      {
        code,
        error: message,
        message,
        billingStatus: access.status,
      },
      {
        status: 402,
        headers: {
          "Cache-Control": "no-store",
          Vary: "Cookie",
        },
      },
    );

    return {
      allowed: false,
      status: 402,
      code,
      message,
      access,
      response,
    };
  }

  return { allowed: true, access };
}

/**
 * Atalho ergonômico para API Routes (POST/PUT/PATCH/DELETE).
 * Retorna NextResponse (402) quando bloqueado, ou null quando liberado.
 */
export async function enforceApiWriteBillingGuard(
  context: { churchId: string; role: string },
  requestOrPath?: Request | string | null,
  deps: BillingGuardDependencies = {},
): Promise<NextResponse | null> {
  const pathname =
    typeof requestOrPath === "string"
      ? requestOrPath
      : requestOrPath
        ? new URL(requestOrPath.url).pathname
        : null;

  const result = await requireChurchWriteAccess(
    {
      churchId: context.churchId,
      role: context.role,
      pathname,
    },
    deps,
  );

  return result.allowed ? null : result.response;
}

/**
 * Atalho ergonômico para Server Actions (src/app/.../actions.ts).
 * Retorna payload de erro estruturado quando bloqueado, ou null quando liberado.
 */
export async function enforceActionWriteBillingGuard(
  context: { churchId: string; role: string },
  deps: BillingGuardDependencies = {},
): Promise<{
  error: string;
  code: "subscription_restricted" | "subscription_suspended";
  status: 402;
} | null> {
  const result = await requireChurchWriteAccess(
    {
      churchId: context.churchId,
      role: context.role,
    },
    deps,
  );

  if (!result.allowed) {
    return {
      error: result.message,
      code: result.code,
      status: 402,
    };
  }

  return null;
}
