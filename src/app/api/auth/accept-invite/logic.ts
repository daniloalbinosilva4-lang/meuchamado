import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import {
  digestTeamInvitationToken,
  getTeamInvitationCookieOptions,
  isValidTeamInvitationToken,
  TEAM_INVITATION_COOKIE,
} from "@/lib/auth/team-invitation-token";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type AcceptInviteBody = {
  displayName?: unknown;
  password?: unknown;
};

export type AcceptInviteAdminClientLike = {
  rpc: (
    functionName: string,
    params?: Record<string, unknown>,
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
    select: (columns: string) => {
      eq: (column: string, value: unknown) => {
        maybeSingle: () => PromiseLike<{
          data?: Record<string, unknown> | null;
          error?: {
            message?: string;
            code?: string;
            status?: number;
            details?: string;
          } | null;
        }>;
      };
    };
  };
};

export type AcceptInviteSupabaseClientLike = {
  auth: {
    verifyOtp: (params: {
      token_hash: string;
      type: "invite" | "email" | "magiclink";
    }) => PromiseLike<{
      error: { code?: string; message?: string } | null;
    }>;
    getUser: () => PromiseLike<{
      data: { user: { id: string } | null };
      error: { code?: string; message?: string } | null;
    }>;
    updateUser: (attributes: {
      password?: string;
      data?: Record<string, unknown>;
    }) => PromiseLike<{
      error: { code?: string; message?: string } | null;
    }>;
  };
};

export type AcceptInviteCookieStoreLike = {
  get: (name: string) => { value: string } | undefined;
};

export type AcceptInviteDependencies = {
  adminClient?: AcceptInviteAdminClientLike;
  supabaseClient?: AcceptInviteSupabaseClientLike;
  cookieStore?: AcceptInviteCookieStoreLike;
};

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

function clearInvitationCookie(response: NextResponse): NextResponse {
  response.cookies.set(TEAM_INVITATION_COOKIE, "", {
    ...getTeamInvitationCookieOptions(),
    maxAge: 0,
  });

  return response;
}

function genericFailure(
  status = 400,
  clearCookie = false,
) {
  const response = NextResponse.json(
    { message: "Convite inválido ou indisponível." },
    { status, headers: { "Cache-Control": "no-store" } },
  );

  response.cookies.set("_mc_otp_hash", "", { maxAge: 0 });
  response.cookies.set("_mc_otp_type", "", { maxAge: 0 });

  return clearCookie
    ? clearInvitationCookie(response)
    : response;
}

function isDefinitiveInvitationError(
  error: { code?: string } | null,
): boolean {
  return error?.code === "P0001";
}

export async function handleAcceptInvite(
  request: NextRequest,
  deps?: AcceptInviteDependencies,
) {
  if (!isSameOrigin(request)) {
    console.error(
      "[accept-invite] diagnostic_stage: invalid_origin (origem inválida)",
    );
    return genericFailure(403);
  }

  let body: AcceptInviteBody;

  try {
    body = (await request.json()) as AcceptInviteBody;
  } catch {
    return genericFailure();
  }

  const displayName = typeof body.displayName === "string"
    ? body.displayName.trim().slice(0, 140)
    : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (displayName.length < 3) return genericFailure();

  const cookieStore: AcceptInviteCookieStoreLike =
    deps?.cookieStore ?? (await cookies());
  const invitationToken = cookieStore.get(TEAM_INVITATION_COOKIE)?.value ?? "";

  if (!isValidTeamInvitationToken(invitationToken)) {
    console.error(
      "[accept-invite] diagnostic_stage: missing_or_invalid_cookie (cookie ausente/inválido)",
    );
    return genericFailure(400, true);
  }

  const supabase: AcceptInviteSupabaseClientLike =
    deps?.supabaseClient ??
    ((await createServerSupabaseClient()) as unknown as AcceptInviteSupabaseClientLike);

  const tokenHash = cookieStore.get("_mc_otp_hash")?.value;
  const verificationType = cookieStore.get("_mc_otp_type")?.value;

  if (tokenHash && verificationType) {
    const { error: otpError } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: verificationType as "invite" | "email" | "magiclink",
    });

    if (otpError) {
      console.error(
        "[accept-invite] diagnostic_stage: missing_session (sessão ausente)",
        {
          code: otpError.code,
        },
      );
      return genericFailure(401, true);
    }
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    console.error(
      "[accept-invite] diagnostic_stage: missing_session (sessão ausente)",
      {
        code: userError?.code,
      },
    );
    return genericFailure(401, true);
  }

  const admin: AcceptInviteAdminClientLike =
    deps?.adminClient ??
    (createAdminSupabaseClient() as unknown as AcceptInviteAdminClientLike);
  const tokenDigest = digestTeamInvitationToken(invitationToken);
  const { data: invitationState, error: stateError } = await admin.rpc(
    "get_team_invitation_state",
    {
      input_token_digest: tokenDigest,
    },
  );
  const state = Array.isArray(invitationState)
    ? invitationState[0]
    : invitationState;

  if (stateError) {
    console.error(
      "[accept-invite] diagnostic_stage: rpc_failure (falha da RPC)",
      {
        code: stateError.code,
      },
    );
    return genericFailure(503);
  }
  if (!state) {
    console.error(
      "[accept-invite] diagnostic_stage: rpc_failure (falha da RPC - convite inexistente ou revogado)",
    );
    return genericFailure(400, true);
  }

  // Consulta server-side da identidade do destinatário antes de qualquer alteração de senha
  const { data: recipientRecord, error: recipientError } = await admin
    .from("church_team_invitations")
    .select("invited_auth_user_id")
    .eq("token_digest", tokenDigest)
    .maybeSingle();

  if (recipientError) {
    console.error(
      "[accept-invite] diagnostic_stage: recipient_lookup_failure (falha na consulta do destinatário)",
      {
        code: recipientError.code,
      },
    );
    return genericFailure(503);
  }

  if (!recipientRecord) {
    console.error(
      "[accept-invite] diagnostic_stage: recipient_not_found (convite inexistente para destinatário)",
    );
    return genericFailure(400, true);
  }

  const invitedAuthUserId =
    typeof recipientRecord.invited_auth_user_id === "string"
      ? recipientRecord.invited_auth_user_id.trim()
      : null;

  if (!invitedAuthUserId) {
    console.error(
      "[accept-invite] diagnostic_stage: missing_invited_auth_user_id (destinatário ausente no convite)",
    );
    return genericFailure(400, true);
  }

  if (invitedAuthUserId !== user.id) {
    console.error(
      "[accept-invite] diagnostic_stage: identity_mismatch (sessão não pertence ao destinatário)",
    );
    return genericFailure(403, true);
  }

  if (state.requires_password) {
    if (password.length < 8) return genericFailure();

    const { error: passwordError } = await supabase.auth.updateUser({
      password,
      data: { display_name: displayName },
    });

    if (passwordError) return genericFailure();
  }

  const { data: acceptedRows, error: acceptError } = await admin.rpc(
    "accept_team_invitation",
    {
      input_token_digest: tokenDigest,
      input_auth_user_id: user.id,
      input_display_name: displayName,
    },
  );

  const accepted = Array.isArray(acceptedRows) ? acceptedRows[0] : acceptedRows;

  if (acceptError) {
    console.error(
      "[accept-invite] diagnostic_stage: rpc_failure (falha da RPC)",
      {
        code: acceptError.code,
      },
    );
    return genericFailure(
      isDefinitiveInvitationError(acceptError) ? 400 : 503,
      isDefinitiveInvitationError(acceptError),
    );
  }

  if (!accepted?.accepted_membership_id) {
    console.error(
      "[accept-invite] diagnostic_stage: rpc_failure (falha da RPC - sem membership aceita)",
    );
    return genericFailure(400, true);
  }

  const response = NextResponse.json(
    { success: true, message: "Acesso finalizado com sucesso." },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );

  return clearInvitationCookie(response);
}
