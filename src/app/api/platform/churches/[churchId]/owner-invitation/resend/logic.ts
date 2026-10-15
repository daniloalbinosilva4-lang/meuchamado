import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  verifyPlatformOperator,
  type SupabaseAuthClientLike,
  type SupabaseAdminClientLike,
} from "@/lib/auth/platform-operator";
import {
  resendOwnerInvitation,
  type AuthLinkGenerator,
  type OwnerInvitationDispatchEmailProvider,
  type PlatformDispatchAdminClientLike,
  createDefaultEmailProvider,
} from "@/lib/platform/owner-invitation-dispatch";
import {
  createOwnerAuthLinkGenerator,
  type OwnerAuthAdminClientLike,
} from "@/lib/platform/owner-auth-adapter";
import type { PlatformAdminClientLike } from "@/app/api/platform/churches/logic";
function isSameOrigin(request: NextRequest): boolean {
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

export type ResendOwnerInvitationDependencies = {
  supabaseClient?: SupabaseAuthClientLike;
  adminClient?: PlatformAdminClientLike;
  emailProvider?: OwnerInvitationDispatchEmailProvider;
  authLinkGenerator?: AuthLinkGenerator;
  canonicalOrigin?: string;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Handler POST para reenvio do convite do primeiro owner de uma igreja.
 * Restrito a operadores ativos da plataforma, respeitando coordenação persistente, leases e cooldowns.
 */
export async function handleResendOwnerInvitation(
  request: NextRequest,
  params: Promise<{ churchId: string }> | { churchId: string },
  deps: ResendOwnerInvitationDependencies = {}
): Promise<NextResponse> {
  // 1. Verificação de Origem (CSRF)
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "invalid_origin", message: "Origem da requisição não permitida." },
      { status: 403 }
    );
  }

  // 2. Extração e Validação do parâmetro churchId
  const resolvedParams = await params;
  const rawChurchId = resolvedParams?.churchId;
  if (typeof rawChurchId !== "string" || !UUID_REGEX.test(rawChurchId.trim())) {
    return NextResponse.json(
      { error: "invalid_input", message: "Identificador da igreja inválido." },
      { status: 400 }
    );
  }
  const churchId = rawChurchId.trim();

  // 3. Obter clientes Supabase
  let supabaseClient = deps.supabaseClient;
  if (!supabaseClient) {
    try {
      supabaseClient = await createServerSupabaseClient();
    } catch {
      return NextResponse.json(
        { error: "database_error", message: "Erro de inicialização do cliente de sessão." },
        { status: 500 }
      );
    }
  }

  let adminClient: PlatformAdminClientLike | undefined = deps.adminClient;
  if (!adminClient) {
    try {
      adminClient = createAdminSupabaseClient() as unknown as PlatformAdminClientLike;
    } catch {
      return NextResponse.json(
        { error: "database_error", message: "Erro de inicialização do cliente administrativo." },
        { status: 500 }
      );
    }
  }

  // 4. Autorização do Operador da Plataforma
  const operatorResult = await verifyPlatformOperator(
    supabaseClient,
    adminClient as unknown as SupabaseAdminClientLike
  );
  if (!operatorResult.ok) {
    if (operatorResult.reason === "unauthenticated") {
      return NextResponse.json(
        { error: "unauthenticated", message: "Sessão não autenticada." },
        { status: 401 }
      );
    }
    if (operatorResult.reason === "forbidden") {
      return NextResponse.json(
        { error: "forbidden", message: "Acesso restrito a operadores ativos da plataforma." },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: "database_error", message: "Falha na verificação de permissão do operador." },
      { status: 500 }
    );
  }

  const operator = operatorResult.operator;

  // 5. Consulta da igreja no banco
  let church: { id: string; name: string; status: string } | null = null;
  try {
    const { data, error } = await adminClient
      .from("churches")
      .select("id, name, status")
      .eq("id", churchId)
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: "database_error", message: "Falha ao consultar igreja." },
        { status: 500 }
      );
    }
    church = data as { id: string; name: string; status: string } | null;
  } catch {
    return NextResponse.json(
      { error: "database_error", message: "Exceção ao consultar igreja." },
      { status: 500 }
    );
  }

  if (!church) {
    return NextResponse.json(
      { error: "church_not_found", message: "Igreja não encontrada." },
      { status: 404 }
    );
  }

  // 6. Consulta do onboarding original da igreja
  let onboarding: {
    membership_id: string;
    church_name_normalized: string;
    invited_email_normalized: string;
    display_name_normalized: string;
    requires_password: boolean;
    invited_auth_user_id: string;
  } | null = null;

  try {
    const { data, error } = await adminClient
      .from("platform_church_onboardings")
      .select(`
        membership_id,
        church_name_normalized,
        invited_email_normalized,
        display_name_normalized,
        requires_password,
        invited_auth_user_id
      `)
      .eq("church_id", churchId)
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: "database_error", message: "Falha ao consultar onboarding da igreja." },
        { status: 500 }
      );
    }
    onboarding = data as {
      membership_id: string;
      church_name_normalized: string;
      invited_email_normalized: string;
      display_name_normalized: string;
      requires_password: boolean;
      invited_auth_user_id: string;
    } | null;
  } catch {
    return NextResponse.json(
      { error: "database_error", message: "Exceção ao consultar onboarding da igreja." },
      { status: 500 }
    );
  }

  if (!onboarding) {
    return NextResponse.json(
      {
        error: "onboarding_not_found",
        message: "Registro de onboarding inicial não encontrado para esta igreja.",
      },
      { status: 404 }
    );
  }

  // 7. Verificar se o vínculo já foi aceito
  try {
    const { data: memData, error: memError } = await adminClient
      .from("church_memberships")
      .select("id, status, accepted_at")
      .eq("id", onboarding.membership_id)
      .maybeSingle();

    if (memError) {
      return NextResponse.json(
        { error: "database_error", message: "Falha ao consultar estado do vínculo." },
        { status: 500 }
      );
    }

    const membership = memData as {
      id: string;
      status: string;
      accepted_at: string | null;
    } | null;

    if (membership && membership.status === "active") {
      return NextResponse.json(
        {
          error: "already_accepted",
          message: "O convite já foi aceito e o primeiro gestor está ativo nesta igreja.",
        },
        { status: 409 }
      );
    }
  } catch {
    return NextResponse.json(
      { error: "database_error", message: "Exceção ao consultar estado do vínculo." },
      { status: 500 }
    );
  }

  // 8. Configurar provedor de e-mail e gerador de link se não fornecidos
  let emailProvider = deps.emailProvider;
  if (!emailProvider && process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) {
    try {
      emailProvider = await createDefaultEmailProvider();
    } catch {
      // Ignora erro aqui; o serviço acusará missing_configuration de forma segura se necessário
    }
  }

  const authLinkGenerator =
    deps.authLinkGenerator ??
    createOwnerAuthLinkGenerator({
      adminClient: adminClient as unknown as OwnerAuthAdminClientLike,
    });

  // 9. Executar reenvio com coordenação persistente
  const resendResult = await resendOwnerInvitation(
    {
      operator,
      churchId,
      membershipId: onboarding.membership_id,
      invitedEmail: onboarding.invited_email_normalized,
      churchName: church.name || onboarding.church_name_normalized,
      displayName: onboarding.display_name_normalized,
      requiresPassword: onboarding.requires_password,
      invitedAuthUserId: onboarding.invited_auth_user_id,
    },
    {
      adminClient: adminClient as unknown as PlatformDispatchAdminClientLike,
      emailProvider,
      authLinkGenerator,
      canonicalOrigin: deps.canonicalOrigin,
    }
  );

  // 10. Mapear resposta sanitizada
  if (resendResult.ok) {
    return NextResponse.json(
      {
        ok: true,
        status: "accepted_by_provider",
        dispatch: {
          status: "accepted_by_provider",
          message:
            "Reenvio do convite aceito pelo provedor de e-mail (a aceitação pelo provedor não comprova entrega final ao destinatário).",
        },
      },
      { status: 200 }
    );
  }

  const reason = resendResult.reason;
  let status = 500;
  if (reason === "invalid_input") status = 400;
  else if (reason === "unauthenticated") status = 401;
  else if (reason === "forbidden") status = 403;
  else if (reason === "coordination_in_progress" || reason === "invalid_invitation") {
    status = 409;
  } else if (reason === "coordination_cooldown" || reason === "rate_limited") {
    status = 429;
  } else if (reason === "unknown_outcome") {
    status = 504;
  } else if (
    reason === "confirmed_failure" ||
    reason === "persistence_unconfirmed"
  ) {
    status = 502;
  } else if (reason === "missing_configuration") {
    status = 503;
  }

  return NextResponse.json(
    {
      ok: false,
      error: reason,
      message: resendResult.message,
    },
    { status }
  );
}
