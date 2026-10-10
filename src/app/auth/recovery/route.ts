import {
  NextResponse,
  type NextRequest,
} from "next/server";
import {
  createPasswordRecoveryMarker,
  getPasswordRecoveryCookieOptions,
  PASSWORD_RECOVERY_COOKIE,
} from "@/lib/auth/password-recovery";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function applyPrivateHeaders(
  response: NextResponse,
): NextResponse {
  response.headers.set(
    "Cache-Control",
    "no-store, max-age=0",
  );
  response.headers.set("Pragma", "no-cache");
  response.headers.set(
    "Referrer-Policy",
    "no-referrer",
  );
  response.headers.set(
    "X-Robots-Tag",
    "noindex, nofollow",
  );

  return response;
}

function cleanRedirect(
  request: NextRequest,
  pathname: string,
  invalidLink = false,
): NextResponse {
  const destination = new URL(
    pathname,
    request.nextUrl.origin,
  );

  if (invalidLink) {
    destination.searchParams.set(
      "erro",
      "link-invalido",
    );
  }

  return applyPrivateHeaders(
    NextResponse.redirect(
      destination,
      303,
    ),
  );
}

function clearRecoveryCookie(
  response: NextResponse,
): NextResponse {
  response.cookies.set(
    PASSWORD_RECOVERY_COOKIE,
    "",
    {
      ...getPasswordRecoveryCookieOptions(),
      maxAge: 0,
    },
  );

  return response;
}

export async function GET(request: NextRequest) {
  const supabase =
    await createServerSupabaseClient();
  let establishedSession = false;

  async function rejectRecovery() {
    if (establishedSession) {
      await supabase.auth.signOut({
        scope: "local",
      });
    }

    return clearRecoveryCookie(
      cleanRedirect(
        request,
        "/recuperar-senha",
        true,
      ),
    );
  }

  const query = request.nextUrl.searchParams;
  const code = query.get("code");
  const tokenHash = query.get("token_hash");
  const verificationType = query.get("type");

  if (
    query.has("error") ||
    query.has("error_description") ||
    (verificationType &&
      verificationType !== "recovery")
  ) {
    return rejectRecovery();
  }

  if (code) {
    const { error } =
      await supabase.auth.exchangeCodeForSession(
        code,
      );

    if (error) return rejectRecovery();
    establishedSession = true;
  } else if (
    tokenHash &&
    verificationType === "recovery"
  ) {
    const { error } =
      await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: "recovery",
      });

    if (error) return rejectRecovery();
    establishedSession = true;
  } else {
    return rejectRecovery();
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  const recoveryMarker = user
    ? createPasswordRecoveryMarker(user)
    : null;

  if (
    userError ||
    !user ||
    !recoveryMarker
  ) {
    return rejectRecovery();
  }

  const response = cleanRedirect(
    request,
    "/redefinir-senha",
  );

  response.cookies.set(
    PASSWORD_RECOVERY_COOKIE,
    recoveryMarker,
    getPasswordRecoveryCookieOptions(),
  );

  return response;
}
