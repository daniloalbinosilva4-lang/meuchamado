import { NextResponse, type NextRequest } from "next/server";
import {
  digestTeamInvitationToken,
  getTeamInvitationCookieOptions,
  isValidTeamInvitationToken,
  TEAM_INVITATION_COOKIE,
} from "@/lib/auth/team-invitation-token";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function genericFailure(status: number) {
  return NextResponse.json(
    { message: "Convite inválido ou indisponível." },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");

  if (!origin) return true;
  if (!host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return genericFailure(403);
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return genericFailure(401);
  }

  let token = "";

  try {
    const body = (await request.json()) as { token?: unknown };
    token = typeof body.token === "string" ? body.token : "";
  } catch {
    // Generic response below.
  }

  if (!isValidTeamInvitationToken(token)) {
    return genericFailure(400);
  }

  const admin = createAdminSupabaseClient();
  const { data, error } = await admin.rpc("validate_team_invitation", {
    input_token_digest: digestTeamInvitationToken(token),
    input_auth_user_id: user.id,
  });

  if (error || data !== true) {
    return genericFailure(400);
  }

  const response = NextResponse.json(
    { success: true },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );

  response.cookies.set(
    TEAM_INVITATION_COOKIE,
    token,
    getTeamInvitationCookieOptions(),
  );

  return response;
}
