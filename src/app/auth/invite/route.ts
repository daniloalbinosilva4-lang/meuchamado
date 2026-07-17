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

const acceptedVerificationTypes = new Set([
  "invite",
  "email",
  "magiclink",
]);

function applyPrivateRedirectHeaders(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

function redirectToCleanPath(
  request: NextRequest,
  pathname: string,
): NextResponse {
  const destination = new URL(pathname, request.nextUrl.origin);
  const response = NextResponse.redirect(destination, 303);
  return applyPrivateRedirectHeaders(response);
}

function rejectInvitation(request: NextRequest): NextResponse {
  const response = redirectToCleanPath(
    request,
    "/auth/invite/indisponivel",
  );

  response.cookies.set(TEAM_INVITATION_COOKIE, "", {
    ...getTeamInvitationCookieOptions(),
    maxAge: 0,
  });

  return response;
}

export async function GET(request: NextRequest) {
  const invitationToken =
    request.nextUrl.searchParams.get("invitation_token") ?? "";

  if (!isValidTeamInvitationToken(invitationToken)) {
    return rejectInvitation(request);
  }

  if (
    request.nextUrl.searchParams.has("error") ||
    request.nextUrl.searchParams.has("error_description")
  ) {
    return rejectInvitation(request);
  }

  const supabase = await createServerSupabaseClient();
  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const verificationType = request.nextUrl.searchParams.get("type");

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return rejectInvitation(request);
    }
  } else if (
    tokenHash &&
    verificationType &&
    acceptedVerificationTypes.has(verificationType)
  ) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: verificationType as "invite" | "email" | "magiclink",
    });

    if (error) {
      return rejectInvitation(request);
    }
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return rejectInvitation(request);
  }

  const admin = createAdminSupabaseClient();
  const { data, error } = await admin.rpc("validate_team_invitation", {
    input_token_digest: digestTeamInvitationToken(invitationToken),
    input_auth_user_id: user.id,
  });

  if (error || data !== true) {
    return rejectInvitation(request);
  }

  const response = redirectToCleanPath(request, "/aceitar-convite");

  response.cookies.set(
    TEAM_INVITATION_COOKIE,
    invitationToken,
    getTeamInvitationCookieOptions(),
  );

  return response;
}
