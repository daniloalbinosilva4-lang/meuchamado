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

  // 6. Consulta do vínculo do primeiro owner da igreja
  type ChurchOwnerMembership = {
    id: string;
    role: string;
    status: string;
    accepted_at: string | null;
    auth_user_id: string;
    person_id: string | null;
  };

  let membership: ChurchOwnerMembership | null = null;

  try {
    const { data: memData, error: memError } = await adminClient
      .from("church_memberships")
      .select("id, role, status, accepted_at, auth_user_id, person_id")
      .eq("church_id", churchId)
      .eq("role", "owner")
      .maybeSingle();

    if (memError) {
      return NextResponse.json(
        { error: "database_error", message: "Falha ao consultar estado do vínculo." },
        { status: 500 }
      );
    }
    membership = (memData as ChurchOwnerMembership) || null;
  } catch {
    return NextResponse.json(
      { error: "database_error", message: "Exceção ao consultar estado do vínculo." },
      { status: 500 }
    );
  }

  if (!membership) {
    return NextResponse.json(
      {
        error: "onboarding_not_found",
        message: "Registro de onboarding inicial não encontrado para esta igreja.",
      },
      { status: 404 }
    );
  }

  // 7. Verificar se o vínculo já foi aceito
  if (membership.status === "active" && membership.accepted_at !== null) {
    return NextResponse.json(
      {
        error: "already_accepted",
        message: "O convite já foi aceito e o primeiro gestor está ativo nesta igreja.",
      },
      { status: 409 }
    );
  }

  // 8. Consulta dos dados do convite inicial
  let invitedEmail = "";
  let requiresPassword = true;
  let displayName = "";

  try {
    const { data: invData, error: invError } = await adminClient
      .from("church_team_invitations")
      .select("invited_email_normalized, requires_password")
      .eq("church_id", churchId)
      .eq("membership_id", membership.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (invError || !invData) {
      return NextResponse.json(
        { error: "database_error", message: "Falha ao consultar convite da igreja." },
        { status: 500 }
      );
    }
    const inv = invData as { invited_email_normalized: string; requires_password: boolean };
    invitedEmail = inv.invited_email_normalized;
    requiresPassword = inv.requires_password;

    if (membership.person_id) {
      const { data: personData } = await adminClient
        .from("people")
        .select("full_name")
        .eq("id", membership.person_id)
        .maybeSingle();
      if (personData && (personData as { full_name?: string }).full_name) {
        displayName = (personData as { full_name: string }).full_name;
      }
    }
    if (!displayName) {
      displayName = invitedEmail.split("@")[0];
    }
  } catch {
    return NextResponse.json(
      { error: "database_error", message: "Exceção ao consultar dados do convite." },
      { status: 500 }
    );
  }

  // 9. Configurar provedor de e-mail e gerador de link se não fornecidos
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

  // 10. Executar reenvio com coordenação persistente
  const resendResult = await resendOwnerInvitation(
    {
      operator,
      churchId,
      membershipId: membership.id,
      invitedEmail,
      churchName: church.name,
      displayName,
      requiresPassword,
      invitedAuthUserId: membership.auth_user_id,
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
