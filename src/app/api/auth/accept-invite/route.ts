import {
  NextResponse,
  type NextRequest,
} from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type AcceptInviteBody = {
  displayName?: unknown;
  password?: unknown;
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

  let body: AcceptInviteBody;

  try {
    body =
      (await request.json()) as
        AcceptInviteBody;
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

  const displayName = getText(
    body.displayName,
    140,
  );

  const password =
    typeof body.password === "string"
      ? body.password
      : "";

  if (displayName.length < 3) {
    return NextResponse.json(
      {
        message:
          "Informe seu nome completo.",
      },
      {
        status: 400,
      },
    );
  }

  if (password.length < 8) {
    return NextResponse.json(
      {
        message:
          "A senha deve ter pelo menos 8 caracteres.",
      },
      {
        status: 400,
      },
    );
  }

  const supabase =
    await createServerSupabaseClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json(
      {
        message:
          "O convite expirou. Solicite um novo convite ao administrador.",
      },
      {
        status: 401,
      },
    );
  }

  const {
    error: passwordError,
  } = await supabase.auth.updateUser({
    password,
    data: {
      display_name: displayName,
    },
  });

  if (passwordError) {
    return NextResponse.json(
      {
        message:
          passwordError.message,
      },
      {
        status: 400,
      },
    );
  }

  const admin =
    createAdminSupabaseClient();

  const now =
    new Date().toISOString();

  const { data: memberships } =
    await admin
      .from("church_memberships")
      .select(
        "id, church_id, person_id, status",
      )
      .eq(
        "auth_user_id",
        user.id,
      )
      .eq("status", "active")
      .is("accepted_at", null);

  const { data: existingProfile } =
    await admin
      .from("user_profiles")
      .select("auth_user_id")
      .eq(
        "auth_user_id",
        user.id,
      )
      .maybeSingle();

  if (existingProfile) {
    await admin
      .from("user_profiles")
      .update({
        display_name: displayName,
        status: "active",
        updated_at: now,
      })
      .eq(
        "auth_user_id",
        user.id,
      );
  } else {
    await admin
      .from("user_profiles")
      .insert({
        auth_user_id: user.id,
        display_name: displayName,
        status: "active",
        preferences: {},
      });
  }

  await admin
    .from("church_memberships")
    .update({
      accepted_at: now,
      updated_at: now,
    })
    .eq(
      "auth_user_id",
      user.id,
    )
    .eq("status", "active")
    .is("accepted_at", null);

  const personIds = (
    memberships ?? []
  )
    .map(
      (membership) =>
        membership.person_id,
    )
    .filter(
      (personId): personId is string =>
        Boolean(personId),
    );

  if (personIds.length > 0) {
    await admin
      .from("people")
      .update({
        full_name: displayName,
        updated_at: now,
      })
      .in("id", personIds);
  }

  for (const membership of
    memberships ?? []) {
    await admin
      .from("church_team_audit_logs")
      .insert({
        church_id:
          membership.church_id,
        actor_auth_user_id:
          user.id,
        target_membership_id:
          membership.id,
        action:
          "invitation_accepted",
        previous_data: {
          status:
            membership.status,
        },
        new_data: {
          status: "active",
          accepted_at: now,
        },
      });
  }

  return NextResponse.json(
    {
      success: true,
      message:
        "Acesso finalizado com sucesso.",
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
