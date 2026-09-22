import { cookies } from "next/headers";
import {
  NextResponse,
  type NextRequest,
} from "next/server";
import {
  getPasswordRecoveryCookieOptions,
  isPasswordRecoveryAuthorized,
  PASSWORD_RECOVERY_COOKIE,
} from "@/lib/auth/password-recovery";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type UpdatePasswordBody = {
  password?: unknown;
};

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");

  if (!origin || !host) return false;

  try {
    const originHost = new URL(origin).host;
    const targetHost = host.split(":")[0];
    return originHost === targetHost || originHost === host;
  } catch {
    return false;
  }
}

function response(
  message: string,
  status: number,
): NextResponse {
  return NextResponse.json(
    { message },
    {
      status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}

function clearRecoveryCookie(
  targetResponse: NextResponse,
): NextResponse {
  targetResponse.cookies.set(
    PASSWORD_RECOVERY_COOKIE,
    "",
    {
      ...getPasswordRecoveryCookieOptions(),
      maxAge: 0,
    },
  );

  return targetResponse;
}

function genericFailure(status: number, message?: string) {
  return response(
    message || "Não foi possível redefinir a senha.",
    status,
  );
}

export async function POST(
  request: NextRequest,
) {
  if (!isSameOrigin(request)) {
    return genericFailure(403);
  }

  let body: UpdatePasswordBody;

  try {
    body = (await request.json()) as UpdatePasswordBody;
  } catch {
    return genericFailure(400);
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return clearRecoveryCookie(genericFailure(401));
  }

  const cookieStore = await cookies();
  const recoveryMarker =
    cookieStore.get(PASSWORD_RECOVERY_COOKIE)?.value ?? "";

  if (!isPasswordRecoveryAuthorized(user, recoveryMarker)) {
    return clearRecoveryCookie(genericFailure(401));
  }

  const password =
    typeof body.password === "string" ? body.password : "";

  if (password.length < 8) {
    return response(
      "A senha deve ter pelo menos 8 caracteres.",
      400,
    );
  }

  const { error } = await supabase.auth.updateUser({
    password,
  });

  if (error) {
    // Retornar a mensagem sanitizada do Supabase para que o usuário saiba se digitou a mesma senha antiga ou outro erro de validação
    return genericFailure(400, error.message);
  }

  await supabase.auth.signOut({
    scope: "local",
  });

  return clearRecoveryCookie(
    response(
      "Senha atualizada com sucesso.",
      200,
    ),
  );
}
