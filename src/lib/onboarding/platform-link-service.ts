import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  verifyPlatformOperator,
  type SupabaseAdminClientLike,
  type SupabaseAuthClientLike,
} from "@/lib/auth/platform-operator";
import {
  createOnboardingToken,
  digestOnboardingToken,
  ONBOARDING_TOKEN_EXPIRES_DAYS,
} from "./token";
import type { OnboardingAdminClientLike } from "./import-service";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PlatformOnboardingLinkDeps = {
  supabaseClient?: SupabaseAuthClientLike;
  adminClient?: OnboardingAdminClientLike & SupabaseAdminClientLike;
  baseUrl?: string;
};

function resolvePublicOrigin(request: NextRequest, overrideBaseUrl?: string): string {
  if (overrideBaseUrl) return overrideBaseUrl.replace(/\/$/, "");
  const envUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "";
  if (envUrl.trim()) {
    return envUrl.trim().replace(/\/$/, "");
  }
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host") ||
    request.nextUrl.host;
  return `${proto}://${host}`.replace(/\/$/, "");
}

async function authorizePlatformOperator(deps: PlatformOnboardingLinkDeps) {
  const supabase =
    deps.supabaseClient ??
    ((await createServerSupabaseClient()) as unknown as SupabaseAuthClientLike);
  const admin =
    deps.adminClient ??
    (createAdminSupabaseClient() as unknown as OnboardingAdminClientLike &
      SupabaseAdminClientLike);

  const operatorRes = await verifyPlatformOperator(supabase, admin);
  return { operatorRes, admin };
}

export async function handleCreatePlatformOnboardingLink(
  request: NextRequest,
  churchId: string,
  deps: PlatformOnboardingLinkDeps = {},
): Promise<NextResponse> {
  if (!UUID_REGEX.test(churchId)) {
    return NextResponse.json(
      { error: "Identificador de igreja inválido." },
      { status: 400 },
    );
  }

  let authCtx: Awaited<ReturnType<typeof authorizePlatformOperator>>;
  try {
    authCtx = await authorizePlatformOperator(deps);
  } catch {
    return NextResponse.json(
      { error: "Falha ao inicializar autenticação da plataforma." },
      { status: 500 },
    );
  }

  if (!authCtx.operatorRes.ok) {
    const status =
      authCtx.operatorRes.reason === "unauthenticated"
        ? 401
        : authCtx.operatorRes.reason === "forbidden"
          ? 403
          : 500;
    return NextResponse.json({ error: authCtx.operatorRes.reason }, { status });
  }

  const { admin } = authCtx;
  const { data: churchData } = await admin
    .from("churches")
    .select("id, name")
    .eq("id", churchId)
    .maybeSingle();

  if (!churchData) {
    return NextResponse.json(
      { error: "Igreja não encontrada." },
      { status: 404 },
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const expiresInDays =
    typeof body.expiresInDays === "number" &&
    Number.isFinite(body.expiresInDays) &&
    body.expiresInDays >= 1 &&
    body.expiresInDays <= 90
      ? Math.floor(body.expiresInDays)
      : ONBOARDING_TOKEN_EXPIRES_DAYS;

  const label =
    typeof body.label === "string" && body.label.trim()
      ? body.label.trim().slice(0, 120)
      : "Implantação Inicial";

  const rawToken = createOnboardingToken();
  const tokenHash = digestOnboardingToken(rawToken);
  const expiresAt = new Date(
    Date.now() + expiresInDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  const { data: inserted, error: insertError } = await admin
    .from("church_onboarding_links")
    .insert({
      church_id: churchId,
      token_hash: tokenHash,
      status: "active",
      label,
      expires_at: expiresAt,
      created_by_auth_user_id: authCtx.operatorRes.user.id,
    })
    .select("id, church_id, status, label, expires_at, created_at")
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Não foi possível gerar o link de onboarding." },
      { status: 500 },
    );
  }

  const linkRow = inserted as { id: string; expires_at: string };
  const onboardingPath = `/onboarding/${rawToken}`;
  const origin = resolvePublicOrigin(request, deps.baseUrl);

  return NextResponse.json(
    {
      ok: true,
      linkId: linkRow.id,
      churchId,
      expiresAt: linkRow.expires_at,
      onboardingPath,
      onboardingUrl: `${origin}${onboardingPath}`,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleRevokePlatformOnboardingLinks(
  request: NextRequest,
  churchId: string,
  deps: PlatformOnboardingLinkDeps = {},
): Promise<NextResponse> {
  if (!UUID_REGEX.test(churchId)) {
    return NextResponse.json(
      { error: "Identificador de igreja inválido." },
      { status: 400 },
    );
  }

  let authCtx: Awaited<ReturnType<typeof authorizePlatformOperator>>;
  try {
    authCtx = await authorizePlatformOperator(deps);
  } catch {
    return NextResponse.json(
      { error: "Falha ao inicializar autenticação da plataforma." },
      { status: 500 },
    );
  }

  if (!authCtx.operatorRes.ok) {
    const status =
      authCtx.operatorRes.reason === "unauthenticated"
        ? 401
        : authCtx.operatorRes.reason === "forbidden"
          ? 403
          : 500;
    return NextResponse.json({ error: authCtx.operatorRes.reason }, { status });
  }

  let linkId: string | null = null;
  try {
    const body = (await request.json()) as { linkId?: unknown };
    if (typeof body?.linkId === "string" && UUID_REGEX.test(body.linkId)) {
      linkId = body.linkId;
    }
  } catch {
    linkId = null;
  }

  const nowIso = new Date().toISOString();
  let query = authCtx.admin
    .from("church_onboarding_links")
    .update({
      status: "revoked",
      revoked_at: nowIso,
      revoked_by_auth_user_id: authCtx.operatorRes.user.id,
      updated_at: nowIso,
    })
    .eq("church_id", churchId);

  if (linkId) {
    query = query.eq("id", linkId);
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json(
      { error: "Falha ao revogar link de onboarding." },
      { status: 500 },
    );
  }

  return NextResponse.json(
    { ok: true, revokedAt: nowIso },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
