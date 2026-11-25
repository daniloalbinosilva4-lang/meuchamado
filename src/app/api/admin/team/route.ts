import {
  NextResponse,
  type NextRequest,
} from "next/server";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { enforceApiWriteBillingGuard } from "@/lib/billing/guard";
import {
  createTeamInvitationToken,
  digestTeamInvitationToken,
  TEAM_INVITATION_EXPIRES_HOURS,
} from "@/lib/auth/team-invitation-token";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { sendTeamInvitationEmail } from "@/lib/email/teamInvitation";

export const dynamic = "force-dynamic";

const allAssignableRoles = new Set([
  "administrator",
  "pastor",
  "leader",
  "discipler",
  "ministry_leader",
]);

type TeamRequestBody = {
  name?: unknown;
  email?: unknown;
  role?: unknown;
  membershipId?: unknown;
  action?: unknown;
};

function getText(
  value: unknown,
  maximumLength: number,
): string {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().slice(
    0,
    maximumLength,
  );
}

function normalizeEmail(
  value: string,
): string {
  return value.trim().toLowerCase();
}

function isValidEmail(
  value: string,
): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    value,
  );
}

function isValidUuid(
  value: string,
): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function isSameOrigin(
  request: NextRequest,
): boolean {
  const origin =
    request.headers.get("origin");

  if (!origin) {
    return true;
  }

  const host =
    request.headers.get(
      "x-forwarded-host",
    ) ??
    request.headers.get("host");

  if (!host) {
    return false;
  }

  try {
    const originHost = new URL(origin).host;
    const targetHost = host.split(":")[0];
    return originHost === targetHost || originHost === host;
  } catch {
    return false;
  }
}

const CANONICAL_PRODUCTION_ORIGIN = "https://www.meuchamado.org";
const PRODUCTION_HOSTNAMES = new Set(["meuchamado.org", "www.meuchamado.org"]);

function getInvitationRedirectOrigin(request: NextRequest): string {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim()
    ?.toLowerCase()
    ?.split(":")[0];
  const host = forwardedHost || request.nextUrl.hostname.toLowerCase();

  if (PRODUCTION_HOSTNAMES.has(host)) {
    return CANONICAL_PRODUCTION_ORIGIN;
  }

  return request.nextUrl.origin;
}

async function getManagementContext() {
  const supabase =
    await createServerSupabaseClient();

  const contextResult =
    await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    if (contextResult.reason === "database_error") {
      return {
        error: NextResponse.json(
          {
            message: "Erro interno de conexão. Tente novamente em instantes.",
          },
          {
            status: 500,
          },
        ),
      };
    }

    return {
      error: NextResponse.json(
        {
          message: contextResult.reason === "unauthenticated"
            ? "Sua sessão expirou. Entre novamente."
            : "Você não possui permissão para gerenciar a equipe.",
        },
        {
          status: contextResult.reason === "unauthenticated" ? 401 : 403,
        },
      ),
    };
  }

  const { context } = contextResult;

  if (
    !["owner", "administrator"].includes(
      context.role,
    )
  ) {
    return {
      error: NextResponse.json(
        {
          message:
            "Você não possui permissão para gerenciar a equipe.",
        },
        {
          status: 403,
        },
      ),
    };
  }

  return {
    user: { id: context.authUserId },
    membership: {
      id: context.membershipId,
      church_id: context.churchId,
      person_id: context.personId,
      role: context.role,
    },
    supabase,
  };
}

async function writeAuditLog(
  admin: ReturnType<
    typeof createAdminSupabaseClient
  >,
  values: {
    churchId: string;
    actorAuthUserId: string;
    targetMembershipId?: string | null;
    action: string;
    previousData?: Record<
      string,
      unknown
    > | null;
    newData?: Record<
      string,
      unknown
    > | null;
  },
) {
  const { error } = await admin
    .from("church_team_audit_logs")
    .insert({
      church_id: values.churchId,
      actor_auth_user_id:
        values.actorAuthUserId,
      target_membership_id:
        values.targetMembershipId ??
        null,
      action: values.action,
      previous_data:
        values.previousData ?? {},
      new_data:
        values.newData ?? {},
    });

  if (error) {
    console.error("Falha ao registrar auditoria da equipe.");
  }
}

export async function POST(
  request: NextRequest,
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      {
        message:
          "Origem da solicitação não autorizada.",
      },
      {
        status: 403,
      },
    );
  }

  const context =
    await getManagementContext();

  if ("error" in context) {
    return context.error;
  }

  const billingBlock = await enforceApiWriteBillingGuard(
    { churchId: context.membership.church_id, role: context.membership.role },
    request,
  );
  if (billingBlock) {
    return billingBlock;
  }

  let body: TeamRequestBody;

  try {
    body =
      (await request.json()) as
        TeamRequestBody;
  } catch {
    return NextResponse.json(
      {
        message: "Dados inválidos.",
      },
      {
        status: 400,
      },
    );
  }

  const name = getText(
    body.name,
    140,
  );

  const email = normalizeEmail(
    getText(body.email, 240),
  );

  const role = getText(
    body.role,
    40,
  );

  if (name.length < 3) {
    return NextResponse.json(
      {
        message:
          "Informe o nome completo do líder.",
      },
      {
        status: 400,
      },
    );
  }

  if (!isValidEmail(email)) {
    return NextResponse.json(
      {
        message:
          "Informe um e-mail válido.",
      },
      {
        status: 400,
      },
    );
  }

  if (!allAssignableRoles.has(role)) {
    return NextResponse.json(
      {
        message: "Função inválida.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    context.membership.role !== "owner" &&
    role === "administrator"
  ) {
    return NextResponse.json(
      {
        message:
          "Somente o proprietário pode conceder acesso de administrador.",
      },
      {
        status: 403,
      },
    );
  }

  const admin = createAdminSupabaseClient();
  const invitationToken = createTeamInvitationToken();
  const expiresAt = new Date(
    Date.now() + TEAM_INVITATION_EXPIRES_HOURS * 60 * 60 * 1000,
  ).toISOString();
  const redirectTo = new URL(
    "/auth/invite",
    getInvitationRedirectOrigin(request),
  );

  redirectTo.searchParams.set("invitation_token", invitationToken);

  const {
    data: existingAuthUserId,
    error: lookupError,
  } = await admin.rpc(
    "lookup_auth_user_id_by_email",
    {
      target_email: email,
    },
  );

  if (lookupError) {
    console.error("Erro ao localizar usuário.");

    return NextResponse.json(
      {
        message:
          "Não foi possível verificar o e-mail informado.",
      },
      {
        status: 500,
      },
    );
  }

  let authUserId = typeof existingAuthUserId === "string"
    ? existingAuthUserId
    : null;
  let isNewAuthUser = false;
  let requiresPassword = false;

  if (!authUserId) {

    const {
      data: invitationData,
      error: invitationError,
    } =
      await admin.auth.admin.inviteUserByEmail(
        email,
        {
          data: {
            display_name: name,
          },
          redirectTo: redirectTo.toString(),
        },
      );

    if (
      invitationError ||
      !invitationData.user
    ) {
      console.error("Erro ao enviar convite.");

      return NextResponse.json(
        {
          message: "Não foi possível enviar o convite.",
        },
        {
          status: 400,
        },
      );
    }

    authUserId =
      invitationData.user.id;

    isNewAuthUser = true;
    requiresPassword = true;
  } else {
    requiresPassword = false;
  }

  if (!isNewAuthUser) {
    const {
      data: existingMembership,
      error: existingMembershipError,
    } = await admin
      .from("church_memberships")
      .select("accepted_at")
      .eq("church_id", context.membership.church_id)
      .eq("auth_user_id", authUserId)
      .maybeSingle();

    if (existingMembershipError) {
      console.error("Erro ao verificar acesso existente da equipe.");
    } else if (existingMembership?.accepted_at) {
      return NextResponse.json(
        {
          message:
            "Esta conta já possui acesso aceito nesta igreja. Gerencie o acesso cadastrado.",
        },
        {
          status: 409,
        },
      );
    }
  }

  const { data: invitationRows, error: invitationCreateError } =
    await admin.rpc("prepare_team_invitation", {
      input_actor_membership_id: context.membership.id,
      input_actor_auth_user_id: context.user.id,
      input_invited_email: email,
      input_invited_auth_user_id: authUserId,
      input_display_name: name,
      input_role: role,
      input_token_digest: digestTeamInvitationToken(invitationToken),
      input_expires_at: expiresAt,
      input_requires_password: requiresPassword,
    });

  const invitationRow = Array.isArray(invitationRows)
    ? invitationRows[0]
    : invitationRows;

  if (invitationCreateError || !invitationRow?.invitation_id) {
    console.error("Erro ao criar convite individual:", {
      code: invitationCreateError?.code,
      message: invitationCreateError?.message,
      details: invitationCreateError?.details,
      hint: invitationCreateError?.hint,
    });

    return NextResponse.json(
      { message: "Não foi possível preparar o convite." },
      { status: 500 },
    );
  }

  if (!isNewAuthUser) {
    const { data: churchData } = await admin
      .from("churches")
      .select("name")
      .eq("id", context.membership.church_id)
      .single();

    const churchName = churchData?.name ?? "sua equipe";

    try {
      await sendTeamInvitationEmail(
        email,
        name,
        churchName,
        redirectTo.toString(),
      );
    } catch {
      console.error("Erro ao enviar e-mail transacional do convite.");

      return NextResponse.json(
        {
          message:
            "O convite foi criado, mas o e-mail não pôde ser enviado. Tente reenviar o convite.",
          invitationCreated: true,
          emailSent: false,
        },
        {
          status: 503,
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    }
  }

  return NextResponse.json(
    {
      success: true,
      message: "Convite individual enviado com segurança.",
    },
    {
      status: 201,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function PATCH(
  request: NextRequest,
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      {
        message:
          "Origem da solicitação não autorizada.",
      },
      {
        status: 403,
      },
    );
  }

  const context =
    await getManagementContext();

  if ("error" in context) {
    return context.error;
  }

  const billingBlock = await enforceApiWriteBillingGuard(
    { churchId: context.membership.church_id, role: context.membership.role },
    request,
  );
  if (billingBlock) {
    return billingBlock;
  }

  let body: TeamRequestBody;

  try {
    body =
      (await request.json()) as
        TeamRequestBody;
  } catch {
    return NextResponse.json(
      {
        message: "Dados inválidos.",
      },
      {
        status: 400,
      },
    );
  }

  const membershipId = getText(
    body.membershipId,
    50,
  );

  const action = getText(
    body.action,
    30,
  );

  const newRole = getText(
    body.role,
    40,
  );

  if (!isValidUuid(membershipId)) {
    return NextResponse.json(
      {
        message: "Acesso inválido.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    ![
      "role",
      "suspend",
      "reactivate",
    ].includes(action)
  ) {
    return NextResponse.json(
      {
        message: "Ação inválida.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    action === "role" &&
    !allAssignableRoles.has(newRole)
  ) {
    return NextResponse.json(
      {
        message: "Função inválida.",
      },
      {
        status: 400,
      },
    );
  }

  const admin =
    createAdminSupabaseClient();

  const {
    data: targetMembership,
    error: targetError,
  } = await admin
    .from("church_memberships")
    .select(
      "id, auth_user_id, church_id, role, status, accepted_at, suspended_at",
    )
    .eq("id", membershipId)
    .eq(
      "church_id",
      context.membership.church_id,
    )
    .maybeSingle();

  if (
    targetError ||
    !targetMembership
  ) {
    return NextResponse.json(
      {
        message:
          "O acesso informado não foi encontrado nesta igreja.",
      },
      {
        status: 404,
      },
    );
  }

  if (
    targetMembership.auth_user_id ===
    context.user.id
  ) {
    return NextResponse.json(
      {
        message:
          "Você não pode alterar o próprio acesso.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    targetMembership.role === "owner"
  ) {
    return NextResponse.json(
      {
        message:
          "O proprietário não pode ser suspenso ou rebaixado.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    context.membership.role !== "owner" &&
    targetMembership.role ===
      "administrator"
  ) {
    return NextResponse.json(
      {
        message:
          "Somente o proprietário pode alterar outro administrador.",
      },
      {
        status: 403,
      },
    );
  }

  if (
    context.membership.role !== "owner" &&
    newRole === "administrator"
  ) {
    return NextResponse.json(
      {
        message:
          "Somente o proprietário pode conceder acesso de administrador.",
      },
      {
        status: 403,
      },
    );
  }

  const now =
    new Date().toISOString();

  const updates: Record<
    string,
    unknown
  > = {
    updated_at: now,
  };

  if (action === "role") {
    updates.role = newRole;
  }

  if (action === "suspend") {
    updates.status = "suspended";
    updates.suspended_at = now;
  }

  if (action === "reactivate") {
    updates.status = "active";
    updates.suspended_at = null;
  }

  const {
    error: updateError,
  } = await admin
    .from("church_memberships")
    .update(updates)
    .eq("id", membershipId);

  if (updateError) {
    console.error("Erro ao atualizar equipe.");

    return NextResponse.json(
      {
        message:
          "Não foi possível atualizar o acesso.",
      },
      {
        status: 500,
      },
    );
  }

  await writeAuditLog(admin, {
    churchId:
      context.membership.church_id,
    actorAuthUserId:
      context.user.id,
    targetMembershipId:
      membershipId,
    action:
      action === "role"
        ? "member_role_changed"
        : action === "suspend"
          ? "member_suspended"
          : "member_reactivated",
    previousData: {
      role: targetMembership.role,
      status:
        targetMembership.status,
    },
    newData: updates,
  });

  return NextResponse.json(
    {
      success: true,
      message:
        action === "role"
          ? "Função atualizada."
          : action === "suspend"
            ? "Acesso suspenso."
            : "Acesso reativado.",
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
