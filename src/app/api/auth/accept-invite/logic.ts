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
      error: { code?: string; message?: string; status?: number } | null;
    }>;
    getUser: () => PromiseLike<{
      data: { user: { id: string } | null };
      error: { code?: string; message?: string } | null;
    }>;
    updateUser: (attributes: {
      password?: string;
      data?: Record<string, unknown>;
    }) => PromiseLike<{
      error: { code?: string; message?: string; status?: number } | null;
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
  message = "Convite inválido ou indisponível.",
  code?: string,
) {
  const payload: Record<string, unknown> = { message };
  if (code) {
    payload.code = code;
  }
  const response = NextResponse.json(
    payload,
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

function isAmbiguousError(
  error: { code?: string; message?: string; status?: number } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.status === 504 || error.status === 503 || error.status === 502) return true;
  if (error.code === "57014" || error.code === "ETIMEDOUT" || error.code === "ECONNRESET") return true;
  const msg = (error.message || "").toLowerCase();
  return (
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("network") ||
    msg.includes("connection") ||
    msg.includes("fetch failed")
  );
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

  // Se já houver um usuário autenticado na sessão, preserva a identidade atual
  // e não consome OTP para outra conta
  let {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (!user) {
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

      const postOtpUser = await supabase.auth.getUser();
      user = postOtpUser.data.user;
      userError = postOtpUser.error;
    }
  }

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

  // 1. Validar estado básico do convite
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

  // 2. Consulta server-side da identidade do destinatário antes de qualquer alteração de senha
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

  // 3. Consultar estado de retomada persistido
  const { data: resumptionRows, error: resumptionError } = await admin.rpc(
    "platform_get_team_invitation_resumption_state",
    {
      input_token_digest: tokenDigest,
      input_auth_user_id: user.id,
    },
  );

  if (resumptionError) {
    console.error(
      "[accept-invite] diagnostic_stage: rpc_failure (falha na consulta de retomada)",
      {
        code: resumptionError.code,
      },
    );
    return genericFailure(503);
  }

  const resumption = Array.isArray(resumptionRows)
    ? resumptionRows[0]
    : (resumptionRows as Record<string, unknown> | null);

  if (!resumption) {
    console.error(
      "[accept-invite] diagnostic_stage: rpc_failure (retomada retornou vazio)",
    );
    return genericFailure(400, true);
  }

  // 3A. Aceite anterior já comprovado: retornar sucesso sem alterar senha
  if (resumption.is_already_accepted) {
    const response = NextResponse.json(
      { success: true, message: "Acesso finalizado com sucesso." },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
    return clearInvitationCookie(response);
  }

  // 3B. Se não puder retomar por motivo definitivo (revogado, expirado, etc.)
  if (!resumption.can_resume) {
    const reason = typeof resumption.rejection_reason === "string"
      ? resumption.rejection_reason
      : "";

    if (reason === "password_state_uncertain" || reason === "password_attempt_in_progress") {
      console.error(
        "[accept-invite] diagnostic_stage: password_blocked (estado de senha bloqueia retomada)",
        { reason },
      );
      return genericFailure(
        409,
        false, // preserva cookie para permitir recuperação/retry
        reason === "password_attempt_in_progress"
          ? "Existe uma tentativa de definição de senha em andamento. Aguarde alguns instantes."
          : "O resultado da definição de senha é incerto. Novas tentativas automáticas estão bloqueadas.",
        reason,
      );
    }

    console.error(
      "[accept-invite] diagnostic_stage: rpc_failure (retomada rejeitada)",
      { reason },
    );
    return genericFailure(400, true);
  }

  // 3C. Bloqueio explícito em in_progress ou unknown_outcome
  const passwordState = typeof resumption.password_state === "string"
    ? resumption.password_state
    : "";

  if (passwordState === "unknown_outcome" || passwordState === "in_progress") {
    console.error(
      "[accept-invite] diagnostic_stage: password_blocked (estado incerto ou em andamento)",
      { state: passwordState },
    );
    return genericFailure(
      409,
      false, // preserva cookie
      passwordState === "in_progress"
        ? "Existe uma tentativa de definição de senha em andamento. Aguarde alguns instantes."
        : "O resultado da definição de senha é incerto. Novas tentativas automáticas estão bloqueadas.",
      passwordState,
    );
  }

  const membershipId = typeof resumption.membership_id === "string"
    ? resumption.membership_id
    : null;

  if (!membershipId) {
    console.error(
      "[accept-invite] diagnostic_stage: rpc_failure (membership_id ausente na retomada)",
    );
    return genericFailure(400, true);
  }

  // 4. Controle de Senha Inicial
  if (state.requires_password) {
    const requiresPasswordUpdate =
      Boolean(resumption.requires_password) && passwordState === "not_started";

    if (requiresPasswordUpdate) {
      if (password.length < 8) return genericFailure();

      // 4A. Aquisição exclusiva antes de updateUser
      const { data: acquireRows, error: acquireError } = await admin.rpc(
        "platform_acquire_initial_password_attempt",
        {
          input_membership_id: membershipId,
          input_token_digest: tokenDigest,
          input_auth_user_id: user.id,
          input_lease_seconds: 60,
        },
      );

      if (acquireError) {
        console.error(
          "[accept-invite] diagnostic_stage: rpc_failure (falha na aquisição de tentativa)",
          { code: acquireError.code },
        );
        return genericFailure(503);
      }

      const acquireResult = Array.isArray(acquireRows)
        ? acquireRows[0]
        : (acquireRows as Record<string, unknown> | null);

      if (!acquireResult?.allowed || !acquireResult.attempt_id) {
        const rejReason = typeof acquireResult?.rejection_reason === "string"
          ? acquireResult.rejection_reason
          : "";
        console.error(
          "[accept-invite] diagnostic_stage: acquire_rejected (aquisição não permitida)",
          { reason: rejReason },
        );

        if (rejReason === "password_already_confirmed") {
          // Concorrentemente já confirmada; prossegue ao aceite sem updateUser
        } else if (rejReason === "attempt_in_progress") {
          return genericFailure(
            409,
            false,
            "Existe uma tentativa de definição de senha em andamento. Aguarde alguns instantes.",
            "attempt_in_progress",
          );
        } else if (
          rejReason === "password_state_uncertain" ||
          rejReason === "lease_expired_uncertain"
        ) {
          return genericFailure(
            409,
            false,
            "O resultado da definição de senha é incerto. Novas tentativas automáticas estão bloqueadas.",
            "password_state_uncertain",
          );
        } else {
          return genericFailure(400);
        }
      } else {
        const attemptId = acquireResult.attempt_id as string;
        let updateSuccess = false;
        let updateAmbiguous = false;

        // 4B. Executar updateUser com controle estrito
        try {
          const { error: passwordError } = await supabase.auth.updateUser({
            password,
            data: { display_name: displayName },
          });

          if (passwordError) {
            if (isAmbiguousError(passwordError)) {
              updateAmbiguous = true;
            } else {
              // Falha definitiva no updateUser: registrar unknown_outcome para segurança
              try {
                await admin.rpc(
                  "platform_record_initial_password_attempt_unknown",
                  {
                    input_membership_id: membershipId,
                    input_auth_user_id: user.id,
                    input_attempt_id: attemptId,
                    input_reason: "auth_update_user_definitive_error",
                  },
                );
              } catch {
                // Ignore secondary reporting errors
              }
              if (passwordError) return genericFailure();
            }
          } else {
            updateSuccess = true;
          }
        } catch {
          updateAmbiguous = true;
        }

        if (updateAmbiguous) {
          console.error(
            "[accept-invite] diagnostic_stage: auth_timeout_or_exception (updateUser ambíguo)",
          );
          try {
            await admin.rpc(
              "platform_record_initial_password_attempt_unknown",
              {
                input_membership_id: membershipId,
                input_auth_user_id: user.id,
                input_attempt_id: attemptId,
                input_reason: "auth_update_user_timeout_or_exception",
              },
            );
          } catch {
            // Ignore secondary reporting errors
          }

          return genericFailure(
            503,
            false, // não limpa cookie
            "Não foi possível confirmar a alteração da senha. Por segurança, tente novamente mais tarde.",
            "password_state_uncertain",
          );
        }

        if (!updateSuccess) {
          return genericFailure();
        }

        // 4C. Confirmação no PostgreSQL
        let confirmationProven = false;
        const { data: confirmRows, error: confirmError } = await admin.rpc(
          "platform_confirm_initial_password_attempt",
          {
            input_membership_id: membershipId,
            input_auth_user_id: user.id,
            input_attempt_id: attemptId,
          },
        );

        const confirmResult = Array.isArray(confirmRows)
          ? confirmRows[0]
          : (confirmRows as Record<string, unknown> | null);

        if (confirmError || !confirmResult?.confirmed) {
          // Resposta de confirmação perdida: consultar estado persistido
          const { data: verifyRows } = await admin.rpc(
            "platform_get_team_invitation_resumption_state",
            {
              input_token_digest: tokenDigest,
              input_auth_user_id: user.id,
            },
          );
          const verifyRes = Array.isArray(verifyRows)
            ? verifyRows[0]
            : (verifyRows as Record<string, unknown> | null);

          if (verifyRes?.password_state === "confirmed") {
            confirmationProven = true;
          }
        } else {
          confirmationProven = true;
        }

        if (!confirmationProven) {
          console.error(
            "[accept-invite] diagnostic_stage: confirmation_unproven (confirmação não comprovada no banco)",
          );
          return genericFailure(
            503,
            false,
            "Não foi possível confirmar o registro da senha. Tente novamente em instantes.",
            "confirmation_unproven",
          );
        }
      }
    }
  }

  // 5. Aceite do Vínculo
  let acceptSucceeded = false;
  let acceptAmbiguous = false;
  let accepted: Record<string, unknown> | null = null;

  try {
    const { data: acceptedRows, error: acceptError } = await admin.rpc(
      "accept_team_invitation",
      {
        input_token_digest: tokenDigest,
        input_auth_user_id: user.id,
        input_display_name: displayName,
      },
    );

    accepted = Array.isArray(acceptedRows)
      ? (acceptedRows[0] as Record<string, unknown> | null)
      : (acceptedRows as Record<string, unknown> | null);

    if (acceptError) {
      if (isDefinitiveInvitationError(acceptError)) {
        console.error(
          "[accept-invite] diagnostic_stage: rpc_failure (falha definitiva do aceite)",
          {
            code: acceptError.code,
          },
        );
        return genericFailure(
          isDefinitiveInvitationError(acceptError) ? 400 : 503,
          isDefinitiveInvitationError(acceptError),
        );
      } else {
        acceptAmbiguous = true;
      }
    } else if (accepted?.accepted_membership_id) {
      acceptSucceeded = true;
    } else {
      acceptAmbiguous = true;
    }
  } catch {
    acceptAmbiguous = true;
  }

  if (acceptAmbiguous) {
    // Timeout ou erro no aceite: consultar retomada para reconhecer se o commit foi concluído
    const { data: checkRows } = await admin.rpc(
      "platform_get_team_invitation_resumption_state",
      {
        input_token_digest: tokenDigest,
        input_auth_user_id: user.id,
      },
    );
    const checkRes = Array.isArray(checkRows)
      ? checkRows[0]
      : (checkRows as Record<string, unknown> | null);

    if (checkRes?.is_already_accepted) {
      acceptSucceeded = true;
    } else {
      console.error(
        "[accept-invite] diagnostic_stage: accept_ambiguous (aceite incerto, cookie preservado)",
      );
      return genericFailure(
        503,
        false, // preserva cookie para permitir retomada
        "Serviço temporariamente indisponível. Seu progresso foi preservado; tente novamente em instantes.",
        "transient_accept_error",
      );
    }
  }

  if (!acceptSucceeded) {
    if (!accepted?.accepted_membership_id) {
      console.error(
        "[accept-invite] diagnostic_stage: rpc_failure (falha da RPC - sem membership aceita)",
      );
      return genericFailure(400, true);
    }
    return genericFailure(400, true);
  }

  const response = NextResponse.json(
    { success: true, message: "Acesso finalizado com sucesso." },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );

  return clearInvitationCookie(response);
}
