import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const protectedRoutePrefixes = [
  "/central-pastoral",
  "/pessoas",
];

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

  const pathname = request.nextUrl.pathname;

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
    { data: membership, error: membershipError },
  ] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("status")
      .eq("auth_user_id", user.id)
      .maybeSingle(),

    supabase
      .from("church_memberships")
      .select("church_id, role, status, is_primary")
      .eq("auth_user_id", user.id)
      .eq("status", "active")
      .order("is_primary", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const hasPlatformAccess =
    !profileError &&
    !membershipError &&
    profile?.status === "active" &&
    Boolean(membership);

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
    "/central-pastoral/:path*",
    "/pessoas/:path*",
  ],
};