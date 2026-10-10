import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { selectCurrentMembership } from "@/lib/auth/current-church-context-selection";

const protectedRoutePrefixes = [
  "/admin",
  "/central-pastoral",
  "/pessoas",
];

const passwordRecoveryRoutes = new Set([
  "/recuperar-senha",
  "/redefinir-senha",
]);

const LEGACY_PRODUCTION_HOST = "meuchamado.org";
const CANONICAL_PRODUCTION_HOST =
  "www.meuchamado.org";

function getRequestHost(request: NextRequest): string {
  return (
    request.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase()
      .split(":")[0] ??
    request.nextUrl.hostname.toLowerCase()
  );
}

function isProtectedRoute(pathname: string): boolean {
  return protectedRoutePrefixes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

function copyResponseCookies(
  source: NextResponse,
  destination: NextResponse,
): void {
  source.cookies.getAll().forEach((cookie) => {
    destination.cookies.set(cookie);
  });
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  if (
    passwordRecoveryRoutes.has(pathname) &&
    getRequestHost(request) === LEGACY_PRODUCTION_HOST
  ) {
    const canonicalUrl = request.nextUrl.clone();

    canonicalUrl.protocol = "https:";
    canonicalUrl.hostname = CANONICAL_PRODUCTION_HOST;

    return NextResponse.redirect(canonicalUrl, 308);
  }

  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "As variáveis NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY não estão configuradas.",
    );
  }

  const supabase = createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },

        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });

          supabaseResponse = NextResponse.next({
            request,
          });

          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options);
          });
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (passwordRecoveryRoutes.has(pathname)) {
    supabaseResponse.headers.set(
      "Cache-Control",
      "no-store, max-age=0",
    );
    supabaseResponse.headers.set(
      "Referrer-Policy",
      "no-referrer",
    );
    supabaseResponse.headers.set(
      "X-Robots-Tag",
      "noindex, nofollow",
    );
  }

  if (!user) {
    if (isProtectedRoute(pathname) || pathname === "/acesso-negado") {
      const signInUrl = request.nextUrl.clone();

      signInUrl.pathname = "/entrar";
      signInUrl.search = "";

      if (isProtectedRoute(pathname)) {
        signInUrl.searchParams.set(
          "redirectTo",
          `${pathname}${request.nextUrl.search}`,
        );
      }

      const redirectResponse = NextResponse.redirect(signInUrl);

      copyResponseCookies(supabaseResponse, redirectResponse);

      return redirectResponse;
    }

    return supabaseResponse;
  }

  const [
    { data: profile, error: profileError },
    { data: memberships, error: membershipError },
  ] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("status")
      .eq("auth_user_id", user.id)
      .maybeSingle(),

    supabase
      .from("church_memberships")
      .select(
        "id, church_id, person_id, role, status, is_primary, accepted_at",
      )
      .eq("auth_user_id", user.id)
      .eq("status", "active")
      .not("accepted_at", "is", null),
  ]);

  const membershipSelection = selectCurrentMembership(memberships ?? []);

  const hasPlatformAccess =
    !profileError &&
    !membershipError &&
    profile?.status === "active" &&
    membershipSelection.ok;

  if (pathname === "/entrar") {
    const destinationUrl = request.nextUrl.clone();

    destinationUrl.pathname = hasPlatformAccess
      ? "/central-pastoral"
      : "/acesso-negado";

    destinationUrl.search = "";

    const redirectResponse = NextResponse.redirect(destinationUrl);

    copyResponseCookies(supabaseResponse, redirectResponse);

    return redirectResponse;
  }

  if (pathname === "/acesso-negado") {
    if (hasPlatformAccess) {
      const centralUrl = request.nextUrl.clone();

      centralUrl.pathname = "/central-pastoral";
      centralUrl.search = "";

      const redirectResponse = NextResponse.redirect(centralUrl);

      copyResponseCookies(supabaseResponse, redirectResponse);

      return redirectResponse;
    }

    return supabaseResponse;
  }

  if (isProtectedRoute(pathname) && !hasPlatformAccess) {
    const deniedUrl = request.nextUrl.clone();

    deniedUrl.pathname = "/acesso-negado";
    deniedUrl.search = "";

    const redirectResponse = NextResponse.redirect(deniedUrl);

    copyResponseCookies(supabaseResponse, redirectResponse);

    return redirectResponse;
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/entrar",
    "/acesso-negado",
    "/recuperar-senha",
    "/redefinir-senha",
    "/admin/:path*",
    "/central-pastoral/:path*",
    "/pessoas/:path*",
  ],
};
