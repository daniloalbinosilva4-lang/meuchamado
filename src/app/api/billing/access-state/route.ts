import { NextRequest } from "next/server";
import { isPlatformAdminEmail } from "@/lib/auth/platform-admin";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  resolveChurchBillingAccess,
  type BillingGuardDependencies,
} from "@/lib/billing/guard";
import { PrivateApiResponse } from "@/lib/private-api-response";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export interface BillingAccessStateRouteDeps extends BillingGuardDependencies {
  contextResult?: CurrentChurchContextResult;
}

export async function handleGetBillingAccessState(
  _request: NextRequest,
  deps: BillingAccessStateRouteDeps = {},
) {
  let supabase = deps.supabaseClient as
    | Awaited<ReturnType<typeof createServerSupabaseClient>>
    | undefined;

  const contextResult =
    deps.contextResult ??
    (await resolveCurrentChurchContext(
      (supabase = supabase ?? (await createServerSupabaseClient())),
    ));

  if (!contextResult.ok) {
    return PrivateApiResponse.json(
      {
        error:
          contextResult.reason === "unauthenticated"
            ? "Sessão expirada."
            : "Sem permissão.",
      },
      { status: contextResult.reason === "unauthenticated" ? 401 : 403 },
    );
  }

  const { context } = contextResult;
  const [access, userRes] = await Promise.all([
    resolveChurchBillingAccess(context.churchId, context.role, {
      supabaseClient: supabase,
      adminSupabaseClient: deps.adminSupabaseClient,
      accessStateOverride: deps.accessStateOverride,
      now: deps.now,
    }),
    supabase?.auth?.getUser
      ? supabase.auth.getUser().catch(() => ({ data: { user: null } }))
      : Promise.resolve({ data: { user: null } }),
  ]);

  const isPlatformAdmin = isPlatformAdminEmail(userRes?.data?.user?.email ?? null);

  return PrivateApiResponse.json({
    provisioned: access.provisioned,
    churchId: access.churchId,
    status: access.status,
    planTierCode: access.planTierCode,
    daysRemainingInTrial: access.daysRemainingInTrial,
    daysOverdue: access.daysOverdue,
    trialEndsAt: access.trialEndsAt,
    currentPeriodEnd: access.currentPeriodEnd,
    engagedPeopleSnapshot: access.engagedPeopleSnapshot,
    policy: access.policy,
    isPlatformAdmin,
  });
}

export async function GET(request: NextRequest) {
  return handleGetBillingAccessState(request);
}
