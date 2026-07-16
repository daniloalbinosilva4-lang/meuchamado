import {
  NextResponse,
  type NextRequest,
} from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const allAssignableRoles = new Set([
  "administrator",
  "pastor",
  "leader",
  "discipler",
  "cell_leader",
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
    return (
      new URL(origin).host === host
    );
  } catch {
    return false;
  }
}

async function getManagementContext() {
  const supabase =
    await createServerSupabaseClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      error: NextResponse.json(
        {
          message:
            "Sua sessão expirou. Entre novamente.",
        },
        {
          status: 401,
        },
      ),
    };
  }

  const { data: membership } =
    await supabase
      .from("church_memberships")
      .select(
        "id, church_id, person_id, role, status, is_primary",
      )
      .eq("auth_user_id", user.id)
      .eq("status", "active")
      .order("is_primary", {
        ascending: false,
      })
      .limit(1)
      .maybeSingle();

  if (
    !membership ||
    !["owner", "administrator"].includes(
      membership.role,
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
    user,
    membership,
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
    console.error(
      "Falha ao registrar auditoria da equipe:",
      error,
    );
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

  const admin =
    createAdminSupabaseClient();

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
    console.error(
      "Erro ao localizar usuário:",
      lookupError,
    );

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

  let authUserId =
    typeof existingAuthUserId === "string"
      ? existingAuthUserId
      : null;

  let authUserConfirmed = false;
  let invitationWasSent = false;
  let accessEmailWasSent = false;

  const redirectTo =
    `${request.nextUrl.origin}` +
    "/auth/invite?next=/aceitar-convite";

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
          redirectTo,
        },
      );

    if (
      invitationError ||
      !invitationData.user
    ) {
      console.error(
        "Erro ao enviar convite:",
        invitationError,
      );

      return NextResponse.json(
        {
          message:
            invitationError?.message ??
            "Não foi possível enviar o convite.",
        },
        {
          status: 400,
        },
      );
    }

    authUserId =
      invitationData.user.id;

    authUserConfirmed = Boolean(
      invitationData.user
        .email_confirmed_at,
    );

    invitationWasSent = true;
    accessEmailWasSent = true;
  } else {
    const {
      data: existingUserData,
      error: getUserError,
    } =
      await admin.auth.admin.getUserById(
        authUserId,
      );

    if (getUserError) {
      console.error(
        "Erro ao carregar usuário existente:",
        getUserError,
      );

      return NextResponse.json(
        {
          message:
            "O usuário existe, mas não foi possível carregar seus dados.",
        },
        {
          status: 500,
        },
      );
    }

    authUserConfirmed = Boolean(
      existingUserData.user
        .email_confirmed_at,
    );

    const {
      error: accessEmailError,
    } =
      await admin.auth.resetPasswordForEmail(
        email,
        {
          redirectTo,
        },
      );

    if (accessEmailError) {
      console.error(
        "Erro ao enviar novo link de acesso:",
        accessEmailError,
      );

      return NextResponse.json(
        {
          message:
            "O usuário já existe, mas não foi possível enviar um novo link de acesso.",
        },
        {
          status: 400,
        },
      );
    }

    accessEmailWasSent = true;
  }

  const {
    data: existingPersonData,
    error: existingPersonError,
  } = await admin
    .from("people")
    .select(
      "id, full_name, email, created_at",
    )
    .eq(
      "church_id",
      context.membership.church_id,
    )
    .eq(
      "email_normalized",
      email,
    )
    .neq("situation", "archived")
    .order("created_at", {
      ascending: true,
    })
    .limit(1)
    .maybeSingle();

  if (existingPersonError) {
    console.error(
      "Erro ao procurar pessoa:",
      existingPersonError,
    );

    return NextResponse.json(
      {
        message:
          "Não foi possível vincular o convite ao cadastro da pessoa.",
      },
      {
        status: 500,
      },
    );
  }

  let personId =
    existingPersonData?.id ?? null;

  if (!personId) {
    const {
      data: newPerson,
      error: newPersonError,
    } = await admin
      .from("people")
      .insert({
        church_id:
          context.membership.church_id,
        full_name: name,
        email,
        origin: "team_invite",
        situation: "active",
        metadata: {
          created_from:
            "team_management",
        },
      })
      .select("id")
      .single();

    if (
      newPersonError ||
      !newPerson
    ) {
      console.error(
        "Erro ao criar cadastro da pessoa:",
        newPersonError,
      );

      return NextResponse.json(
        {
          message:
            "Não foi possível criar o cadastro da pessoa convidada.",
        },
        {
          status: 500,
        },
      );
    }

    personId = newPerson.id;
  }

  const {
    data: existingProfile,
    error: profileLookupError,
  } = await admin
    .from("user_profiles")
    .select(
      "auth_user_id, display_name",
    )
    .eq(
      "auth_user_id",
      authUserId,
    )
    .maybeSingle();

  if (profileLookupError) {
    console.error(
      "Erro ao procurar perfil:",
      profileLookupError,
    );
  } else if (existingProfile) {
    await admin
      .from("user_profiles")
      .update({
        display_name: name,
        status: "active",
        updated_at:
          new Date().toISOString(),
      })
      .eq(
        "auth_user_id",
        authUserId,
      );
  } else {
    await admin
      .from("user_profiles")
      .insert({
        auth_user_id: authUserId,
        display_name: name,
        status: "active",
        preferences: {},
      });
  }

  const {
    data: existingMembership,
    error: membershipLookupError,
  } = await admin
    .from("church_memberships")
    .select(
      "id, role, status, invited_at, accepted_at",
    )
    .eq(
      "church_id",
      context.membership.church_id,
    )
    .eq(
      "auth_user_id",
      authUserId,
    )
    .maybeSingle();

  if (membershipLookupError) {
    console.error(
      "Erro ao procurar acesso existente:",
      membershipLookupError,
    );

    return NextResponse.json(
      {
        message:
          "Não foi possível verificar o acesso existente.",
      },
      {
        status: 500,
      },
    );
  }

  const now =
    new Date().toISOString();

  let membershipId: string;

  if (existingMembership) {
    if (
      existingMembership.role ===
      "owner"
    ) {
      return NextResponse.json(
        {
          message:
            "Este e-mail pertence ao proprietário da igreja.",
        },
        {
          status: 400,
        },
      );
    }

    const {
      data: updatedMembership,
      error: updateError,
    } = await admin
      .from("church_memberships")
      .update({
        person_id: personId,
        role,
        status: "active",
        suspended_at: null,
        invited_at:
          existingMembership
            .invited_at ?? now,
        accepted_at:
          authUserConfirmed
            ? existingMembership
                .accepted_at ?? now
            : null,
        metadata: {
          invited_name: name,
          invited_email: email,
          invited_by_auth_user_id:
            context.user.id,
          invitation_source:
            "team_management",
        },
        updated_at: now,
      })
      .eq(
        "id",
        existingMembership.id,
      )
      .select("id")
      .single();

    if (
      updateError ||
      !updatedMembership
    ) {
      console.error(
        "Erro ao atualizar acesso:",
        updateError,
      );

      return NextResponse.json(
        {
          message:
            "Não foi possível atualizar o acesso existente.",
        },
        {
          status: 500,
        },
      );
    }

    membershipId =
      updatedMembership.id;

    await writeAuditLog(admin, {
      churchId:
        context.membership.church_id,
      actorAuthUserId:
        context.user.id,
      targetMembershipId:
        membershipId,
      action:
        "member_access_updated",
      previousData: {
        role:
          existingMembership.role,
        status:
          existingMembership.status,
      },
      newData: {
        role,
        status: "active",
        email,
      },
    });
  } else {
    const {
      data: newMembership,
      error: membershipInsertError,
    } = await admin
      .from("church_memberships")
      .insert({
        church_id:
          context.membership.church_id,
        auth_user_id: authUserId,
        person_id: personId,
        role,
        status: "active",
        is_primary: false,
        invited_at: now,
        accepted_at:
          authUserConfirmed
            ? now
            : null,
        metadata: {
          invited_name: name,
          invited_email: email,
          invited_by_auth_user_id:
            context.user.id,
          invitation_source:
            "team_management",
        },
      })
      .select("id")
      .single();

    if (
      membershipInsertError ||
      !newMembership
    ) {
      console.error(
        "Erro ao criar acesso:",
        membershipInsertError,
      );

      return NextResponse.json(
        {
          message:
            "Não foi possível criar o acesso da equipe.",
        },
        {
          status: 500,
        },
      );
    }

    membershipId =
      newMembership.id;

    await writeAuditLog(admin, {
      churchId:
        context.membership.church_id,
      actorAuthUserId:
        context.user.id,
      targetMembershipId:
        membershipId,
      action: invitationWasSent
        ? "member_invited"
        : "existing_user_added",
      newData: {
        role,
        status: "active",
        email,
      },
    });
  }

  return NextResponse.json(
    {
      success: true,
      message: invitationWasSent
        ? `Convite enviado para ${email}.`
        : accessEmailWasSent
          ? `Um novo link seguro de acesso foi enviado para ${email}.`
          : `O usuário ${email} já possuía conta e foi adicionado à equipe.`,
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
    console.error(
      "Erro ao atualizar equipe:",
      updateError,
    );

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
