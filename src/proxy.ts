import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  ACTIVE_CHURCH_COOKIE,
  getActiveChurchCookieOptions,
} from "@/lib/auth/active-church-cookie";
import { selectCurrentMembership } from "@/lib/auth/current-church-context-selection";
import {
  isPreviewBarrierEnabled,
  isRequestAuthorized,
  sanitizeNextRedirect,
} from "@/lib/auth/preview-barrier";
import { isStagingEnvironment } from "@/lib/env";

const protectedRoutePrefixes = [
  "/admin",
  "/central-pastoral",
  "/pessoas",
];

const passwordRecoveryRoutes = new Set([
  "/recuperar-senha",
  "/redefinir-senha",
]);

const inviteEntryRoutes = new Set([
  "/auth/invite",
  "/aceitar-convite",
]);

const LEGACY_PRODUCTION_HOST = "meuchamado.org";
const CANONICAL_PRODUCTION_HOST =
  "www.meuchamado.org";

function getSafeInternalInviteRedirect(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();

  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("://")
  ) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return null;
    }

    if (parsed.pathname !== "/aceitar-convite") {
      return null;
    }

    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

function getSafeInternalPlatformRedirect(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();

  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    trimmed.includes("://")
  ) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return null;
    }

    if (
      parsed.pathname !== "/platform" &&
      !parsed.pathname.startsWith("/platform/")
    ) {
      return null;
    }

    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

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

function applyEnvironmentRobotsHeader(response: NextResponse): NextResponse {
  const isDedicatedStaging =
    process.env.NEXT_PUBLIC_ENVIRONMENT === "staging" ||
    process.env.IS_STAGING_PROJECT === "true" ||
    isStagingEnvironment();

  // Salvaguarda absoluta de Produção: em produção oficial (não-staging), NUNCA injeta noindex/nofollow
  if (process.env.VERCEL_ENV === "production" && !isDedicatedStaging) {
    return response;
  }

  // Em qualquer ambiente de homologação/staging/preview:
  if (
    isDedicatedStaging ||
    process.env.VERCEL_ENV === "preview" ||
    isPreviewBarrierEnabled()
  ) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  return response;
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  const isInviteEntryRoute =
    request.method === "GET" &&
    inviteEntryRoutes.has(pathname);

  if (
    (passwordRecoveryRoutes.has(pathname) || isInviteEntryRoute) &&
    getRequestHost(request) === LEGACY_PRODUCTION_HOST
  ) {
    const canonicalUrl = request.nextUrl.clone();

    canonicalUrl.protocol = "https:";
    canonicalUrl.hostname = CANONICAL_PRODUCTION_HOST;

    return NextResponse.redirect(canonicalUrl, 308);
  }

  // 1. Barreira de Proteção de Homologação (Preview Barrier)
  if (isPreviewBarrierEnabled()) {
    const isExempt =
      pathname === "/preview-access" ||
      pathname === "/api/preview-barrier" ||
      pathname === "/api/webhooks/mercadopago" ||
      pathname.startsWith("/icon") ||
      pathname.startsWith("/apple-icon") ||
      pathname.startsWith("/_next/") ||
      pathname.startsWith("/brand/") ||
      pathname.startsWith("/favicon") ||
      pathname.endsWith(".png") ||
      pathname.endsWith(".svg") ||
      pathname.endsWith(".ico") ||
      pathname.endsWith(".woff2") ||
      pathname.endsWith(".css") ||
      pathname.endsWith(".js") ||
      pathname.endsWith(".webmanifest") ||
      pathname === "/manifest.json" ||
      pathname === "/robots.txt";

    if (!isExempt) {
      const configuredPassword = (process.env.PREVIEW_ACCESS_PASSWORD || "").trim();
      const configuredSecret = (process.env.PREVIEW_BARRIER_SECRET || "").trim();
      const isAuth = await isRequestAuthorized(request, configuredPassword, configuredSecret);

      if (!isAuth) {
        if (pathname.startsWith("/api/")) {
          return NextResponse.json(
            {
              error: "preview_barrier_required",
              message:
                "Acesso restrito ao ambiente de homologação. Autentique-se em /preview-access.",
            },
            {
              status: 401,
              headers: { "X-Robots-Tag": "noindex, nofollow" },
            },
          );
        }

        const safeTarget = sanitizeNextRedirect(`${pathname}${request.nextUrl.search}`);
        const accessUrl = request.nextUrl.clone();
        accessUrl.pathname = "/preview-access";
        accessUrl.search = `?next=${encodeURIComponent(safeTarget)}`;

        const redirectResponse = NextResponse.redirect(accessUrl);
        redirectResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
        return redirectResponse;
      }
    }
  }

  // Se a rota não for gerenciada pelo controle de sessão do Supabase, libera diretamente
  const isAuthManagedRoute =
    passwordRecoveryRoutes.has(pathname) ||
    isInviteEntryRoute ||
    isProtectedRoute(pathname) ||
    pathname === "/entrar" ||
    pathname === "/acesso-negado";

  if (!isAuthManagedRoute) {
    const response = NextResponse.next();
    return applyEnvironmentRobotsHeader(response);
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
    if (request.cookies.has(ACTIVE_CHURCH_COOKIE)) {
      supabaseResponse.cookies.set(ACTIVE_CHURCH_COOKIE, "", {
        ...getActiveChurchCookieOptions(),
        maxAge: 0,
      });
    }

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

      return applyEnvironmentRobotsHeader(redirectResponse);
    }

    return applyEnvironmentRobotsHeader(supabaseResponse);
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

  const preferredChurchId =
    request.cookies.get(ACTIVE_CHURCH_COOKIE)?.value || null;

  const membershipSelection = selectCurrentMembership(
    memberships ?? [],
    preferredChurchId,
  );

  const hasPlatformAccess =
    !profileError &&
    !membershipError &&
    profile?.status === "active" &&
    membershipSelection.ok;

  if (hasPlatformAccess && !preferredChurchId && membershipSelection.ok) {
    supabaseResponse.cookies.set(
      ACTIVE_CHURCH_COOKIE,
      membershipSelection.membership.church_id,
      getActiveChurchCookieOptions(),
    );
  }

  if (pathname === "/entrar") {
    const rawRedirectTo = request.nextUrl.searchParams.get("redirectTo");
    const safeInviteRedirect = getSafeInternalInviteRedirect(rawRedirectTo);

    const destinationUrl = request.nextUrl.clone();

    if (safeInviteRedirect) {
      const parsedRedirect = new URL(safeInviteRedirect, "http://localhost");
      destinationUrl.pathname = parsedRedirect.pathname;
      destinationUrl.search = parsedRedirect.search;
    } else {
      const safePlatformRedirect = getSafeInternalPlatformRedirect(rawRedirectTo);
      if (safePlatformRedirect) {
        const parsedRedirect = new URL(safePlatformRedirect, "http://localhost");
        destinationUrl.pathname = parsedRedirect.pathname;
        destinationUrl.search = parsedRedirect.search;
      } else {
        destinationUrl.pathname = hasPlatformAccess
          ? "/central-pastoral"
          : "/acesso-negado";
        destinationUrl.search = "";
      }
    }

    const redirectResponse = NextResponse.redirect(destinationUrl);

    copyResponseCookies(supabaseResponse, redirectResponse);

    return applyEnvironmentRobotsHeader(redirectResponse);
  }

  if (pathname === "/acesso-negado") {
    if (hasPlatformAccess) {
      const centralUrl = request.nextUrl.clone();

      centralUrl.pathname = "/central-pastoral";
      centralUrl.search = "";

      const redirectResponse = NextResponse.redirect(centralUrl);

      copyResponseCookies(supabaseResponse, redirectResponse);

      return applyEnvironmentRobotsHeader(redirectResponse);
    }

    return applyEnvironmentRobotsHeader(supabaseResponse);
  }

  if (isProtectedRoute(pathname) && !hasPlatformAccess) {
    const deniedUrl = request.nextUrl.clone();

    deniedUrl.pathname = "/acesso-negado";
    deniedUrl.search = "";

    const redirectResponse = NextResponse.redirect(deniedUrl);

    copyResponseCookies(supabaseResponse, redirectResponse);

    return applyEnvironmentRobotsHeader(redirectResponse);
  }

  return applyEnvironmentRobotsHeader(supabaseResponse);
}

export const config = {
  matcher: [
    /*
     * Intercepta todas as requisições de páginas e rotas /api/* na Vercel Preview,
     * excluindo apenas recursos estáticos e metadados.
     */
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
    "/entrar",
    "/acesso-negado",
    "/recuperar-senha",
    "/redefinir-senha",
    "/auth/invite",
    "/aceitar-convite",
    "/admin/:path*",
    "/central-pastoral/:path*",
    "/pessoas/:path*",
  ],
};
