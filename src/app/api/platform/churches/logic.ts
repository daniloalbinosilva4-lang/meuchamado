import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  verifyPlatformOperator,
  type SupabaseAuthClientLike,
  type SupabaseAdminClientLike,
} from "@/lib/auth/platform-operator";
import {
  onboardChurchWithOwnerAndDispatch,
  type AuthLinkGenerator,
  type OwnerInvitationDispatchEmailProvider,
  type OwnerInvitationDispatchSuccess,
  type PlatformOnboardingAndDispatchAdminClientLike,
  createDefaultEmailProvider,
} from "@/lib/platform/owner-invitation-dispatch";
import {
  createOwnerAuthLinkGenerator,
  type OwnerAuthAdminClientLike,
} from "@/lib/platform/owner-auth-adapter";

export type CreatePlatformChurchBody = {
  churchName?: unknown;
  displayName?: unknown;
  invitedEmail?: unknown;
  idempotencyKey?: unknown;
};

export type PlatformAdminClientLike = {
  rpc: (
    functionName: string,
    params?: Record<string, unknown>
  ) => PromiseLike<{
    data?: unknown;
    error?: {
      message?: string;
      code?: string;
      status?: number;
      details?: string;
    } | null;
  }>;
  from: (table: string) => {
    select: (columns?: string) => {
      eq: (column: string, value: unknown) => {
        maybeSingle: () => PromiseLike<{
          data?: unknown;
          error?: {
            message?: string;
            code?: string;
            status?: number;
            details?: string;
          } | null;
        }>;
      };
      order: (
        column: string,
        options?: { ascending?: boolean }
      ) => {
        limit: (count: number) => PromiseLike<{
          data?: unknown;
          error?: {
            message?: string;
            code?: string;
            status?: number;
            details?: string;
          } | null;
        }>;
      };
      in: (
        column: string,
        values: unknown[]
      ) => PromiseLike<{
        data?: unknown;
        error?: {
          message?: string;
          code?: string;
          status?: number;
          details?: string;
        } | null;
      }>;
    };
  };
  auth?: {
    admin: {
      createUser: (attributes: {
        email: string;
        email_confirm?: boolean;
        app_metadata?: Record<string, unknown>;
        user_metadata?: Record<string, unknown>;
      }) => PromiseLike<{
        data: { user: { id: string; email?: string } | null };
        error: { message?: string; code?: string; status?: number } | null;
      }>;
      generateLink: (params: {
        type: "invite" | "magiclink" | "signup" | "recovery";
        email: string;
        options?: { redirectTo?: string; data?: Record<string, unknown> };
      }) => PromiseLike<{
        data: {
          properties?: {
            action_link?: string;
            email_otp?: string;
            hashed_token?: string;
            verification_type?: string;
            redirect_to?: string;
          };
          user?: { id: string; email?: string };
        } | null;
        error: { message?: string; code?: string; status?: number } | null;
      }>;
    };
  };
};

export type CreatePlatformChurchDependencies = {
  supabaseClient?: SupabaseAuthClientLike;
  adminClient?: PlatformAdminClientLike;
  emailProvider?: OwnerInvitationDispatchEmailProvider;
  authLinkGenerator?: AuthLinkGenerator;
  canonicalOrigin?: string;
};

const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function isSameOrigin(request: NextRequest): boolean {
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

/**
 * Handler POST para criação de igreja com convite do primeiro owner.
 * Restrito estritamente a operadores ativos da plataforma via sessão segura no servidor.
 */
export async function handleCreatePlatformChurch(
  request: NextRequest,
  deps: CreatePlatformChurchDependencies = {}
): Promise<NextResponse> {
  // 1. Verificação de Origem (proteção CSRF)
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "invalid_origin", message: "Origem da requisição não permitida." },
      { status: 403 }
    );
  }

  // 2. Obter clientes Supabase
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

  // 3. Autorização do Operador da Plataforma (sessão derivada no servidor, nunca aceita do payload)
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

  // 4. Validação estrita do payload JSON
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_input", message: "Corpo da requisição deve ser um JSON válido." },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "invalid_input", message: "Payload inválido." },
      { status: 400 }
    );
  }

  const { churchName, displayName, invitedEmail, idempotencyKey } =
    body as CreatePlatformChurchBody;

  if (
    typeof churchName !== "string" ||
    typeof displayName !== "string" ||
    typeof invitedEmail !== "string" ||
    typeof idempotencyKey !== "string"
  ) {
    return NextResponse.json(
      { error: "invalid_input", message: "Campos obrigatórios ausentes ou de tipo inválido." },
      { status: 400 }
    );
  }

  const cleanChurchName = churchName.trim();
  const cleanDisplayName = displayName.trim();
  const cleanEmail = invitedEmail.trim().toLowerCase();
  const cleanIdempotencyKey = idempotencyKey.trim();

  if (
    cleanIdempotencyKey.length < 16 ||
    cleanIdempotencyKey.length > 128 ||
    cleanChurchName.length < 3 ||
    cleanChurchName.length > 140 ||
    cleanDisplayName.length < 3 ||
    cleanDisplayName.length > 140 ||
    cleanEmail.length < 3 ||
    cleanEmail.length > 320 ||
    !EMAIL_REGEX.test(cleanEmail)
  ) {
    return NextResponse.json(
      { error: "invalid_input", message: "Dados fornecidos fora dos limites permitidos." },
      { status: 400 }
    );
  }

  // 5. Configurar provedor de e-mail e gerador de link se não fornecidos
  let emailProvider = deps.emailProvider;
  if (!emailProvider && process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) {
    try {
      emailProvider = await createDefaultEmailProvider();
    } catch {
      // Ignora erro aqui; o serviço tratará missing_configuration de forma segura se necessário
    }
  }

  const authLinkGenerator =
    deps.authLinkGenerator ??
    createOwnerAuthLinkGenerator({
      adminClient: adminClient as unknown as OwnerAuthAdminClientLike,
    });

  // 6. Executar Onboarding e Despacho Integrados
  const result = await onboardChurchWithOwnerAndDispatch(
    {
      operator,
      idempotencyKey: cleanIdempotencyKey,
      churchName: cleanChurchName,
      invitedEmail: cleanEmail,
      displayName: cleanDisplayName,
    },
    {
      adminClient: adminClient as unknown as PlatformOnboardingAndDispatchAdminClientLike,
      emailProvider,
      authLinkGenerator,
      canonicalOrigin: deps.canonicalOrigin,
    }
  );

  // 7. Mapeamento de Resultado Seguro e Sanitizado
  if (result.ok) {
    const isReplay = result.onboarding.result.idempotentReplay;
    const dispatchResult = result.dispatch as OwnerInvitationDispatchSuccess;
    return NextResponse.json(
      {
        ok: true,
        church: {
          id: result.onboarding.result.churchId,
          name: cleanChurchName,
          membershipId: result.onboarding.result.membershipId,
          idempotentReplay: isReplay,
        },
        dispatch: {
          status: dispatchResult.status,
          message:
            dispatchResult.status === "replay_skipped"
              ? "Operação já executada com a mesma chave de idempotência; envio repetido ignorado."
              : "Envio do convite aceito pelo provedor de e-mail (a aceitação pelo provedor não comprova entrega final ao destinatário).",
        },
      },
      { status: isReplay ? 200 : 201 }
    );
  }

  // Falha na etapa de onboarding: a igreja NÃO foi criada
  if (result.stage === "onboarding") {
    const reason =
      result.onboarding && !result.onboarding.ok
        ? result.onboarding.reason
        : "database_error";
    const message = result.message || "Erro na criação da igreja.";

    let status = 500;
    if (reason === "invalid_input") status = 400;
    else if (reason === "unauthenticated") status = 401;
    else if (reason === "forbidden") status = 403;
    else if (
      reason === "idempotency_conflict" ||
      reason === "conflict_concurrent_intent" ||
      reason === "conflict_unverified_auth_user" ||
      reason === "auth_outcome_uncertain"
    ) {
      status = 409;
    } else if (reason === "auth_service_error") {
      status = 502;
    } else if (reason === "rpc_timeout") {
      status = 504;
    }

    return NextResponse.json(
      {
        ok: false,
        stage: "onboarding",
        churchCreated: false,
        error: reason,
        message,
      },
      { status }
    );
  }

  // Falha na etapa de dispatch: a igreja FOI criada, mas o envio não concluiu
  const dispatchReason = result.dispatch?.reason ?? "unknown_outcome";
  let status = 500;
  if (dispatchReason === "missing_configuration") status = 503;
  else if (
    dispatchReason === "coordination_blocked" ||
    dispatchReason === "coordination_in_progress"
  ) {
    status = 409;
  } else if (
    dispatchReason === "coordination_cooldown" ||
    dispatchReason === "rate_limited"
  ) {
    status = 429;
  } else if (dispatchReason === "unknown_outcome") {
    status = 504;
  } else if (
    dispatchReason === "confirmed_failure" ||
    dispatchReason === "persistence_unconfirmed"
  ) {
    status = 502;
  }

  return NextResponse.json(
    {
      ok: false,
      stage: "dispatch",
      churchCreated: true,
      church: {
        id: result.onboarding?.ok ? result.onboarding.result.churchId : null,
        name: cleanChurchName,
        membershipId: result.onboarding?.ok ? result.onboarding.result.membershipId : null,
        idempotentReplay: result.onboarding?.ok ? result.onboarding.result.idempotentReplay : false,
      },
      dispatch: {
        status:
          dispatchReason === "unknown_outcome" || dispatchReason === "persistence_unconfirmed"
            ? "unconfirmed"
            : dispatchReason === "coordination_in_progress" ||
              dispatchReason === "coordination_cooldown" ||
              dispatchReason === "coordination_blocked"
            ? "in_progress_or_blocked"
            : "failed",
        reason: dispatchReason,
        message: result.dispatch?.message || "Falha no envio do convite pelo provedor.",
      },
      error: `Igreja criada com sucesso, mas o envio do convite ${
        dispatchReason === "unknown_outcome" || dispatchReason === "persistence_unconfirmed"
          ? "não foi confirmado"
          : "não pôde ser concluído"
      }. O reenvio poderá ser acionado manualmente quando permitido.`,
    },
    { status }
  );
}

/**
 * Handler GET para listar as igrejas criadas recentemente pelo onboarding da plataforma.
 * Restrito estritamente a operadores ativos da plataforma.
 */
export async function handleListPlatformChurches(
  request: NextRequest,
  deps: CreatePlatformChurchDependencies = {}
): Promise<NextResponse> {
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

  let adminClient = deps.adminClient;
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

  // 1. Autorização do Operador
  const operatorResult = await verifyPlatformOperator(
    supabaseClient,
    adminClient as unknown as SupabaseAdminClientLike
  );
  if (!operatorResult.ok) {
    if (operatorResult.reason === "unauthenticated") {
      return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
    }
    if (operatorResult.reason === "forbidden") {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "database_error" }, { status: 500 });
  }

  // 2. Consulta de onboardings
  try {
    const { data: onboardings, error } = await adminClient
      .from("platform_church_onboardings")
      .select(`
        id,
        church_id,
        membership_id,
        church_name_normalized,
        invited_email_normalized,
        display_name_normalized,
        requires_password,
        created_at
      `)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ error: "database_error" }, { status: 500 });
    }

    const items = (onboardings as Array<Record<string, unknown>>) || [];
    const churchIds = items.map((i) => i.church_id);
    const membershipIds = items.map((i) => i.membership_id);

    let memberships: Array<Record<string, unknown>> = [];
    let dispatches: Array<Record<string, unknown>> = [];
    let churches: Array<Record<string, unknown>> = [];

    if (items.length > 0) {
      const [membershipsRes, dispatchesRes, churchesRes] = await Promise.all([
        adminClient
          .from("church_memberships")
          .select("id, status, accepted_at")
          .in("id", membershipIds),
        adminClient
          .from("platform_church_owner_invitation_dispatches")
          .select(
            "membership_id, dispatch_status, last_attempt_at, cooldown_until, lease_expires_at"
          )
          .in("membership_id", membershipIds),
        adminClient.from("churches").select("id, name, status").in("id", churchIds),
      ]);

      memberships = (membershipsRes?.data as Array<Record<string, unknown>>) || [];
      dispatches = (dispatchesRes?.data as Array<Record<string, unknown>>) || [];
      churches = (churchesRes?.data as Array<Record<string, unknown>>) || [];
    }

    const memMap = new Map(memberships.map((m) => [m.id, m]));
    const dispMap = new Map(dispatches.map((d) => [d.membership_id, d]));
    const churchMap = new Map(churches.map((c) => [c.id, c]));

    const result = items.map((item) => {
      const ch = churchMap.get(item.church_id);
      const mem = memMap.get(item.membership_id);
      const disp = dispMap.get(item.membership_id);

      return {
        churchId: item.church_id,
        churchName: ch?.name || item.church_name_normalized,
        membershipId: item.membership_id,
        membershipStatus: mem?.status || "invited",
        acceptedAt: mem?.accepted_at || null,
        invitedEmail: item.invited_email_normalized,
        displayName: item.display_name_normalized,
        requiresPassword: item.requires_password,
        createdAt: item.created_at,
        dispatch: disp
          ? {
              status: disp.dispatch_status,
              lastAttemptAt: disp.last_attempt_at,
              cooldownUntil: disp.cooldown_until,
              leaseExpiresAt: disp.lease_expires_at,
            }
          : null,
      };
    });

    return NextResponse.json({ ok: true, churches: result });
  } catch {
    return NextResponse.json({ error: "database_error" }, { status: 500 });
  }
}
