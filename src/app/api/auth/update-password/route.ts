import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type UpdatePasswordBody = {
  password?: unknown;
};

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

function response(message: string, status: number) {
  return NextResponse.json(
    { message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return response("Não foi possível redefinir a senha.", 403);
  }

  let body: UpdatePasswordBody;

  try {
    body = (await request.json()) as UpdatePasswordBody;
  } catch {
    return response("Não foi possível redefinir a senha.", 400);
  }

  const password = typeof body.password === "string" ? body.password : "";

  if (password.length < 8) {
    return response("A senha deve ter pelo menos 8 caracteres.", 400);
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return response("Não foi possível redefinir a senha.", 401);
  }

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    return response("Não foi possível redefinir a senha.", 400);
  }

  return response("Senha atualizada com sucesso.", 200);
}
