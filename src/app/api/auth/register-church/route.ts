import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { normalizeSmallGroupTerm } from "@/lib/small-group-term";

export const dynamic = "force-dynamic";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROD_SUPABASE_PROJECT_REF = "tzhtvtgzxlfdmeupcgpg";
const PROD_APP_DOMAIN = "meuchamado.org";

export function isAutoConfirmAllowed(): boolean {
  // Triple-layer production guardrail:
  // 1. Explicit production deployment environment
  if (process.env.VERCEL_ENV === "production") {
    return false;
  }

  // 2. Production Supabase project reference in URL
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").toLowerCase();
  if (supabaseUrl.includes(PROD_SUPABASE_PROJECT_REF)) {
    return false;
  }

  // 3. Production app domain
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").toLowerCase();
  if (appUrl.includes(PROD_APP_DOMAIN)) {
    return false;
  }

  // Only permit auto-confirm if explicitly running in Vercel preview or non-production local/test with flag
  if (process.env.VERCEL_ENV === "preview") {
    return true;
  }

  if (process.env.NODE_ENV !== "production" && process.env.AUTO_CONFIRM_TEST_USERS === "true") {
    return true;
  }

  return false;
}

export type RegisterChurchDependencies = {
  serverSupabaseClient?: {
    auth: {
      signUp: (params: {
        email: string;
        password: string;
        options: { data: { full_name: string } };
      }) => Promise<{
        data: {
          user: {
            id: string;
            identities?: unknown[];
          } | null;
        };
        error: { message: string; status?: number } | null;
      }>;
    };
  };
  adminSupabaseClient?: {
    from: (table: string) => {
      insert: (payload: Record<string, unknown>) => {
        select: (fields: string) => {
          single: () => Promise<{
            data: { id: string } | null;
            error: { message: string } | null;
          }>;
        };
      } & Promise<{ error: { message: string } | null }>;
      upsert?: (
        payload: Record<string, unknown>,
        options?: { onConflict?: string },
      ) => Promise<{ error: { message: string } | null }>;
      delete: () => {
        eq: (col: string, val: string) => Promise<{ error: unknown }>;
      };
    };
    auth: {
      admin: {
        deleteUser: (userId: string) => Promise<{ data: unknown; error: unknown }>;
        createUser?: (params: {
          email: string;
          password?: string;
          email_confirm?: boolean;
          user_metadata?: { full_name?: string };
        }) => Promise<{
          data: { user: { id: string; identities?: unknown[] } | null };
          error: { message: string; status?: number; code?: string } | null;
        }>;
        updateUserById?: (
          userId: string,
          attributes: { email_confirm?: boolean },
        ) => Promise<{ data: unknown; error: unknown }>;
      };
    };
  };
};

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host");

  if (!origin) return true;
  if (!host) return false;

  try {
    const originHost = new URL(origin).host;
    const targetHost = host.split(":")[0];
    return originHost === targetHost || originHost === host;
  } catch {
    return false;
  }
}

export async function handleRegisterChurch(
  request: Request,
  deps: RegisterChurchDependencies = {},
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Origem não permitida." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 20_000) {
    return NextResponse.json(
      { error: "Solicitação muito grande." },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const cleanChurchName =
    typeof body?.churchName === "string" ? body.churchName.trim() : "";
  const cleanUserName =
    typeof body?.userName === "string" ? body.userName.trim() : "";
  const cleanEmail =
    typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const hasSmallGroupTermField =
    body?.smallGroupTerm !== undefined && body?.smallGroupTerm !== null && String(body.smallGroupTerm).trim() !== "";
  const rawSmallGroupTerm =
    typeof body?.smallGroupTerm === "string" ? body.smallGroupTerm.trim() : "";

  if (!cleanChurchName || !cleanUserName || !cleanEmail || !password) {
    return NextResponse.json(
      { error: "Dados incompletos fornecidos." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (hasSmallGroupTermField && (rawSmallGroupTerm.length < 2 || rawSmallGroupTerm.length > 40)) {
    return NextResponse.json(
      { error: "O nome dos pequenos grupos deve ter entre 2 e 40 caracteres." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const normalizedSmallGroupTerm = hasSmallGroupTermField
    ? normalizeSmallGroupTerm(rawSmallGroupTerm)
    : undefined;

  if (cleanChurchName.length < 2 || cleanChurchName.length > 180) {
    return NextResponse.json(
      { error: "O nome da igreja deve ter entre 2 e 180 caracteres." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (cleanUserName.length < 2 || cleanUserName.length > 150) {
    return NextResponse.json(
      { error: "O nome do responsável deve ter entre 2 e 150 caracteres." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 254) {
    return NextResponse.json(
      { error: "E-mail inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (password.length < 6) {
    return NextResponse.json(
      { error: "A senha deve ter pelo menos 6 caracteres." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (password.length > 128) {
    return NextResponse.json(
      { error: "A senha deve ter no máximo 128 caracteres." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const adminClient =
      deps.adminSupabaseClient ?? createAdminSupabaseClient();
    let compensationNeeded = false;
    let createdChurchId: string | null = null;
    let autoConfirmed = false;

    let user: { id: string; identities?: unknown[] } | null = null;

    const autoConfirmAllowed = isAutoConfirmAllowed();

    // Em ambiente Preview/Dev autorizado (nunca em produção), usamos o admin.createUser
    // para evitar o limite de 3 emails/hora do Supabase Free Tier e garantir confirmação imediata.
    if (!deps.serverSupabaseClient && autoConfirmAllowed && typeof adminClient.auth.admin.createUser === "function") {
      const { data: createData, error: createError } =
        await adminClient.auth.admin.createUser({
          email: cleanEmail,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: cleanUserName,
          },
        });

      if (createError) {
        const errorMsgLower = (createError.message || "").toLowerCase();
        if (
          errorMsgLower.includes("already registered") ||
          errorMsgLower.includes("already been registered")
        ) {
          return NextResponse.json(
            {
              error:
                "Este e-mail já está cadastrado. Entre ou utilize a recuperação de senha.",
            },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }

        return NextResponse.json(
          { error: "Não foi possível criar a conta. Tente novamente." },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      }

      user = createData.user;
      autoConfirmed = true;
    } else {
      const serverClient =
        deps.serverSupabaseClient ?? (await createServerSupabaseClient());

      const { data: authData, error: authError } =
        await serverClient.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              full_name: cleanUserName,
            },
          },
        });

      if (authError) {
        const errorMsgLower = (authError.message || "").toLowerCase();
        if (errorMsgLower.includes("already registered")) {
          return NextResponse.json(
            {
              error:
                "Este e-mail já está cadastrado. Entre ou utilize a recuperação de senha.",
            },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }

        if (authError.status === 422) {
          return NextResponse.json(
            {
              error:
                "Os dados informados não atendem aos requisitos de cadastro. Verifique o e-mail e a senha e tente novamente.",
            },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }

        return NextResponse.json(
          { error: "Não foi possível criar a conta. Tente novamente." },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      }

      user = authData.user;
    }

    if (!user) {
      return NextResponse.json(
        { error: "Erro interno ao gerar o usuário." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (user.identities && user.identities.length === 0) {
      return NextResponse.json(
        {
          error:
            "Este e-mail já está cadastrado. Entre ou utilize a recuperação de senha.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    try {
      const churchInsertPayload: Record<string, unknown> = {
        name: cleanChurchName,
        status: "active",
      };
      if (normalizedSmallGroupTerm) {
        churchInsertPayload.small_group_term = normalizedSmallGroupTerm;
      }

      let { data: church, error: churchError } = await adminClient
        .from("churches")
        .insert(churchInsertPayload)
        .select("id")
        .single();

      if (
        churchError &&
        normalizedSmallGroupTerm &&
        (churchError.message || "").toLowerCase().includes("small_group_term")
      ) {
        const retryRes = await adminClient
          .from("churches")
          .insert({
            name: cleanChurchName,
            status: "active",
          })
          .select("id")
          .single();
        church = retryRes.data;
        churchError = retryRes.error;
      }

      if (churchError || !church) {
        throw new Error("Falha ao criar o registro da igreja.");
      }

      createdChurchId = church.id;

      const { error: membershipError } = await adminClient
        .from("church_memberships")
        .insert({
          church_id: church.id,
          auth_user_id: user.id,
          role: "owner",
          status: "active",
          is_primary: true,
          accepted_at: new Date().toISOString(),
        });

      if (membershipError) {
        throw new Error("Falha ao vincular o usuário à igreja.");
      }

      // Garante que o perfil em public.user_profiles exista e esteja ativo
      const profilePayload = {
        auth_user_id: user.id,
        display_name: cleanUserName,
        status: "active",
      };

      if (typeof adminClient.from("user_profiles").upsert === "function") {
        const { error: profileError } = await adminClient
          .from("user_profiles")
          .upsert!(profilePayload, { onConflict: "auth_user_id" });

        if (profileError) {
          throw new Error("Falha ao criar o perfil do usuário.");
        }
      } else {
        const { error: profileError } = await adminClient
          .from("user_profiles")
          .insert(profilePayload);

        if (profileError) {
          throw new Error("Falha ao criar o perfil do usuário.");
        }
      }

      // Em ambiente de Preview/Homologação autorizado (nunca em produção), auto-confirma o e-mail
      // para viabilizar login imediato sem dependência de entregabilidade SMTP externa
      if (autoConfirmAllowed && typeof adminClient.auth.admin.updateUserById === "function") {
        try {
          await adminClient.auth.admin.updateUserById(user.id, {
            email_confirm: true,
          });
          autoConfirmed = true;
        } catch (confirmError) {
          console.warn(
            "[register-church] Aviso: Não foi possível auto-confirmar e-mail no ambiente preview:",
            confirmError,
          );
        }
      }
    } catch {
      compensationNeeded = true;
      console.error(
        "[register-church] Erro técnico na criação do tenant de nova igreja.",
      );
    }

    if (compensationNeeded) {
      try {
        if (createdChurchId) {
          await adminClient.from("churches").delete().eq("id", createdChurchId);
        }
        await adminClient.from("user_profiles").delete().eq("auth_user_id", user.id);
        await adminClient.auth.admin.deleteUser(user.id);
        console.log(
          "[register-church] Rollback: Usuário e registros órfãos excluídos com sucesso.",
        );
      } catch {
        console.error(
          "[register-church] Falha na exclusão compensatória do usuário recém-criado.",
        );
      }

      return NextResponse.json(
        { error: "Não foi possível concluir o cadastro. Tente novamente." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { success: true, autoConfirmed },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("[register-church] Erro inesperado no fluxo de cadastro.");
    return NextResponse.json(
      { error: "Erro interno no servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(request: Request) {
  return handleRegisterChurch(request);
}
