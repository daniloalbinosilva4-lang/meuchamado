import { NextResponse, type NextRequest } from "next/server";
import {
  getTeamInvitationCookieOptions,
  isValidTeamInvitationToken,
  TEAM_INVITATION_COOKIE,
} from "@/lib/auth/team-invitation-token";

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
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host");
  const proto =
    request.headers.get("x-forwarded-proto") ||
    (request.url.startsWith("https") ? "https" : "http");

  const destination = host
    ? new URL(pathname, `${proto}://${host}`)
    : new URL(pathname, request.url);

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

  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const verificationType = request.nextUrl.searchParams.get("type");

  if (
    verificationType &&
    !acceptedVerificationTypes.has(verificationType)
  ) {
    return rejectInvitation(request);
  }

  const response = redirectToCleanPath(request, "/aceitar-convite");

  response.cookies.set(
    TEAM_INVITATION_COOKIE,
    invitationToken,
    getTeamInvitationCookieOptions(),
  );

  const isProduction = process.env.NODE_ENV === "production";
  const otpCookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 900,
  };

  if (tokenHash && verificationType) {
    response.cookies.set("_mc_otp_hash", tokenHash, otpCookieOptions);
    response.cookies.set("_mc_otp_type", verificationType, otpCookieOptions);
  } else {
    response.cookies.set("_mc_otp_hash", "", { maxAge: 0 });
    response.cookies.set("_mc_otp_type", "", { maxAge: 0 });
  }

  return response;
}
