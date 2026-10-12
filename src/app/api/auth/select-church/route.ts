import { NextResponse, type NextRequest } from "next/server";
import {
  ACTIVE_CHURCH_COOKIE,
  getActiveChurchCookieOptions,
} from "@/lib/auth/active-church-cookie";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUUID(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host");

  if (!origin) return true;
  if (!host) return false;

  try {
    const originHost = new URL(origin).host;
    const targetHost = host.split(":")[0];
    return originHost === targetHost || originHost === host;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Origem não permitida." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json(
      { error: "Sessão não autenticada." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawChurchId =
    body && typeof body === "object" && "churchId" in body
      ? (body as { churchId: unknown }).churchId
      : null;

  if (!isValidUUID(rawChurchId)) {
    return NextResponse.json(
      { error: "Identificador de igreja inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const churchId = rawChurchId.trim();

  const [profileResult, membershipResult] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("status")
      .eq("auth_user_id", user.id)
      .maybeSingle(),
    supabase
      .from("church_memberships")
      .select("id, role")
      .eq("auth_user_id", user.id)
      .eq("church_id", churchId)
      .eq("status", "active")
      .not("accepted_at", "is", null)
      .maybeSingle(),
  ]);

  if (
    profileResult.error ||
    !profileResult.data ||
    profileResult.data.status !== "active"
  ) {
    return NextResponse.json(
      { error: "Perfil inativo ou não autorizado." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (membershipResult.error || !membershipResult.data) {
    return NextResponse.json(
      { error: "Acesso não autorizado para esta igreja." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const membership = membershipResult.data;

  const response = NextResponse.json(
    { ok: true, churchId, role: membership.role },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );

  response.cookies.set(
    ACTIVE_CHURCH_COOKIE,
    churchId,
    getActiveChurchCookieOptions(),
  );

  return response;
}

export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Origem não permitida." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );

  response.cookies.set(ACTIVE_CHURCH_COOKIE, "", {
    ...getActiveChurchCookieOptions(),
    maxAge: 0,
  });

  return response;
}
