import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type RecoverPasswordBody = {
  email?: unknown;
};

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");

  if (!origin) return false;
  if (!host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function genericResponse() {
  return NextResponse.json(
    {
      success: true,
      message:
        "Se existir uma conta para este e-mail, enviaremos as instruções de recuperação.",
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return genericResponse();
  }

  let body: RecoverPasswordBody;

  try {
    body = (await request.json()) as RecoverPasswordBody;
  } catch {
    return genericResponse();
  }

  const email = typeof body.email === "string"
    ? body.email.trim().toLowerCase().slice(0, 320)
    : "";

  if (!email || !email.includes("@")) {
    return genericResponse();
  }

  const redirectUrl = new URL("/auth/recovery", request.nextUrl.origin);
  const supabase = await createServerSupabaseClient();

  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: redirectUrl.toString(),
  });

  return genericResponse();
}
