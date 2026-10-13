import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { PlatformOperator } from "@/lib/auth/platform-operator";
import {
  createTeamInvitationToken,
  digestTeamInvitationToken,
  TEAM_INVITATION_EXPIRES_HOURS,
} from "@/lib/auth/team-invitation-token";

export type { PlatformOperator };

export type OnboardChurchWithOwnerInput = {
  operator: PlatformOperator;
  idempotencyKey: string;
  churchName: string;
  invitedEmail: string;
  displayName: string;
};

export type OnboardChurchWithOwnerSuccessResult = {
  churchId: string;
  membershipId: string;
  invitationId: string;
  invitedAuthUserId: string;
  requiresPassword: boolean;
  expiresAt: string;
  idempotentReplay: boolean;
  /**
   * O token bruto de convite é disponibilizado EXCLUSIVAMENTE quando uma nova
   * igreja e convite foram confirmados atomicamente (idempotentReplay === false).
   * Em replays idempotentes ou após timeouts recuperados, este campo é estritamente null.
   */
  invitationToken: string | null;
};

export type OnboardChurchWithOwnerSuccess = {
  ok: true;
  result: OnboardChurchWithOwnerSuccessResult;
};

export type OnboardChurchWithOwnerConflictReason =
  | "concurrent_unmarked_account"
  | "mismatched_intent_marker"
  | "active_intent_for_email";

export type OnboardChurchWithOwnerFailureReason =
  | "unauthenticated"
  | "forbidden"
  | "invalid_input"
  | "idempotency_conflict"
  | "conflict_concurrent_intent"
  | "conflict_unverified_auth_user"
  | "auth_outcome_uncertain"
  | "auth_service_error"
  | "rpc_timeout"
  | "database_error";

export type OnboardChurchWithOwnerFailure = {
  ok: false;
  reason: OnboardChurchWithOwnerFailureReason;
  conflictReason?: OnboardChurchWithOwnerConflictReason;
  message: string;
};

export type OnboardChurchWithOwnerResult =
  | OnboardChurchWithOwnerSuccess
  | OnboardChurchWithOwnerFailure;

export type PlatformOnboardingAdminClientLike = {
  rpc: (
    functionName: string,
    params?: Record<string, unknown>
  ) => PromiseLike<{
    data: unknown;
    error: {
      message?: string;
      code?: string;
      status?: number;
      details?: string;
    } | null;
  }>;
  auth: {
    admin: {
      createUser: (attributes: {
        email: string;
        email_confirm?: boolean;
        app_metadata?: Record<string, unknown>;
        user_metadata?: Record<string, unknown>;
      }) => PromiseLike<{
        data: {
          user: {
            id: string;
            email?: string;
            app_metadata?: Record<string, unknown>;
          } | null;
        };
        error: {
          message?: string;
          code?: string;
          status?: number;
        } | null;
      }>;
      deleteUser?: (id: string) => PromiseLike<unknown>;
    };
  };
};

export type OnboardChurchWithOwnerOptions = {
  adminClient?:
    | PlatformOnboardingAdminClientLike
    | (() =>
        | PlatformOnboardingAdminClientLike
        | Promise<PlatformOnboardingAdminClientLike>);
};

const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Códigos permitidos e seguros para registro de falhas no banco
const ALLOWED_FAILURE_CODES = new Set([
  "user_already_registered",
  "email_exists",
  "timeout",
  "etimedout",
  "econnreset",
  "econnrefused",
  "auth_timeout",
  "service_unavailable",
  "rate_limit_exceeded",
  "invalid_credentials",
  "status_400",
  "status_422",
  "status_429",
  "status_500",
  "status_502",
  "status_503",
  "status_504",
  "57014",
  "p0001",
]);

// Códigos permitidos e seguros para emissão em logs de diagnóstico
const ALLOWED_LOG_CODES = new Set([
  "p0001",
  "23505",
  "57014",
  "53300",
  "user_already_registered",
  "email_exists",
  "timeout",
  "etimedout",
  "econnreset",
  "econnrefused",
  "status_400",
  "status_401",
  "status_403",
  "status_404",
  "status_409",
  "status_422",
  "status_429",
  "status_500",
  "status_502",
  "status_503",
  "status_504",
  "network_error",
  "unknown_error",
  "auth_failure",
]);

function sanitizeLogCode(val: unknown): string {
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (ALLOWED_LOG_CODES.has(normalized)) {
      return normalized;
    }
  } else if (typeof val === "number") {
    const code = `status_${val}`;
    if (ALLOWED_LOG_CODES.has(code)) {
      return code;
    }
  }
  return "unknown_error";
}

function sanitizeFailureCode(val: unknown): string {
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (ALLOWED_FAILURE_CODES.has(normalized)) {
      return normalized;
    }
  } else if (typeof val === "number") {
    const code = `status_${val}`;
    if (ALLOWED_FAILURE_CODES.has(code)) {
      return code;
    }
  }
  return "auth_failure";
}

function logSanitizedError(stage: string, err: unknown) {
  let rawCode: unknown = null;
  if (err && typeof err === "object") {
    if ("code" in err) {
      rawCode = (err as { code: unknown }).code;
    } else if ("status" in err) {
      rawCode = (err as { status: unknown }).status;
    }
  }
  const code = sanitizeLogCode(rawCode);
  console.error(`[ownerOnboarding] diagnostic_stage: ${stage}`, { code });
}

function isTransportOrTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }

  // Rejeições conhecidas de domínio (especialmente P0001) têm precedência estrita
  // e NUNCA devem ser classificadas como erro de transporte ou timeout
  if ("code" in err && typeof (err as { code: unknown }).code === "string") {
    const code = (err as { code: string }).code.toUpperCase();
    if (
      code === "P0001" ||
      code === "23505" ||
      code === "23503" ||
      code === "23514" ||
      code === "23502" ||
      code === "42501" ||
      code === "42P01" ||
      code === "22P02"
    ) {
      return false;
    }
  }

  // HTTP status >= 500 (Gateway Timeout, Bad Gateway, etc.)
  if ("status" in err && typeof (err as { status: unknown }).status === "number") {
    const status = (err as { status: number }).status;
    if (status >= 500) {
      return true;
    }
  }

  // Códigos Postgres ou PostgREST relacionados a timeout e falha de rede/conexão
  if ("code" in err && typeof (err as { code: unknown }).code === "string") {
    const code = (err as { code: string }).code.toUpperCase();
    if (
      code === "57014" || // statement_timeout / query_canceled
      code === "53300" || // too_many_connections
      code.startsWith("08") || // connection exceptions
      code === "PGRST000" ||
      code === "PGRST001" ||
      code === "PGRST504" ||
      code === "ETIMEDOUT" ||
      code === "ECONNRESET" ||
      code === "ECONNREFUSED"
    ) {
      return true;
    }
  }

  // Nome do erro ou mensagem textual indicando transporte ou timeout
  const name =
    "name" in err && typeof (err as { name: unknown }).name === "string"
      ? (err as { name: string }).name.toLowerCase()
      : "";
  const message =
    "message" in err && typeof (err as { message: unknown }).message === "string"
      ? (err as { message: string }).message.toLowerCase()
      : "";
  const details =
    "details" in err && typeof (err as { details: unknown }).details === "string"
      ? (err as { details: string }).details.toLowerCase()
      : "";

  if (
    name.includes("abort") ||
    name.includes("timeout") ||
    name.includes("fetch")
  ) {
    return true;
  }

  if (
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("timeout") ||
    message.includes("timed out") ||
    message.includes("gateway") ||
    message.includes("abort") ||
    message.includes("connection") ||
    message.includes("econnreset") ||
    message.includes("etimedout") ||
    message.includes("econnrefused")
  ) {
    return true;
  }

  if (
    details.includes("fetcherror") ||
    details.includes("network") ||
    details.includes("timeout") ||
    details.includes("connection")
  ) {
    return true;
  }

  return false;
}

type BeginRpcRow = {
  intent_id: string;
  intent_status: string;
  account_origin: string | null;
  invited_auth_user_id: string | null;
  requires_password: boolean | null;
  conflict_reason: string | null;
  idempotent_replay: boolean;
};

type CreateChurchRpcRow = {
  invitation_id: string;
  church_id: string;
  membership_id: string;
  expires_at: string;
  requires_password: boolean;
  idempotent_replay: boolean;
};

function isValidCreateChurchRow(row: unknown): row is CreateChurchRpcRow {
  if (!row || typeof row !== "object") {
    return false;
  }
  const r = row as Record<string, unknown>;
  if (
    typeof r.church_id !== "string" ||
    r.church_id.trim().length === 0 ||
    typeof r.membership_id !== "string" ||
    r.membership_id.trim().length === 0 ||
    typeof r.invitation_id !== "string" ||
    r.invitation_id.trim().length === 0 ||
    typeof r.requires_password !== "boolean" ||
    typeof r.idempotent_replay !== "boolean" ||
    typeof r.expires_at !== "string" ||
    r.expires_at.trim().length === 0 ||
    Number.isNaN(Date.parse(r.expires_at))
  ) {
    return false;
  }
  return true;
}

async function reconcileIntent(
  client: PlatformOnboardingAdminClientLike,
  operatorAuthUserId: string,
  intentId: string,
  authOutcomeUncertain: boolean,
  failureCode?: string | null
): Promise<{
  data: BeginRpcRow | null;
  error: unknown;
}> {
  try {
    const { data, error } = await client.rpc(
      "platform_reconcile_owner_onboarding_auth_intent",
      {
        input_operator_auth_user_id: operatorAuthUserId,
        input_intent_id: intentId,
        input_auth_outcome_uncertain: authOutcomeUncertain,
        input_failure_code: failureCode ?? null,
      }
    );

    if (error) {
      logSanitizedError("reconcile_intent_rpc_error", error);
      return { data: null, error };
    }

    const row = Array.isArray(data) ? data[0] : (data as BeginRpcRow);
    if (!row || typeof row !== "object" || !("intent_status" in row)) {
      logSanitizedError("reconcile_intent_malformed", null);
      return { data: null, error: new Error("Malformed reconcile response") };
    }
    return { data: row as BeginRpcRow, error: null };
  } catch (err) {
    logSanitizedError("reconcile_intent_rpc_exception", err);
    return { data: null, error: err };
  }
}

async function recoverCompletedReplay(
  client: PlatformOnboardingAdminClientLike,
  operatorAuthUserId: string,
  idempotencyKey: string,
  churchName: string,
  invitedEmail: string,
  displayName: string,
  invitedAuthUserId: string | null,
  requiresPassword: boolean | null
): Promise<OnboardChurchWithOwnerResult> {
  if (
    !invitedAuthUserId ||
    typeof invitedAuthUserId !== "string" ||
    invitedAuthUserId.trim().length === 0 ||
    typeof requiresPassword !== "boolean"
  ) {
    return {
      ok: false,
      reason: "database_error",
      message: "Dados de usuário incompletos para recuperação de onboarding.",
    };
  }

  try {
    const { data: replayData, error: replayError } = await client.rpc(
      "platform_create_church_with_owner_invitation",
      {
        input_operator_auth_user_id: operatorAuthUserId,
        input_idempotency_key: idempotencyKey,
        input_church_name: churchName,
        input_invited_email: invitedEmail,
        input_invited_auth_user_id: invitedAuthUserId,
        input_display_name: displayName,
        input_token_digest: null,
        input_expires_at: null,
        input_requires_password: requiresPassword,
      }
    );

    if (replayError) {
      if (replayError.message?.includes("idempotency key payload mismatch")) {
        return {
          ok: false,
          reason: "idempotency_conflict",
          message: "Chave de idempotência já utilizada com dados divergentes.",
        };
      }
      logSanitizedError("replay_completed_error", replayError);
      return {
        ok: false,
        reason: "database_error",
        message: "Falha ao recuperar onboarding concluído.",
      };
    }

    const replayRow = Array.isArray(replayData) ? replayData[0] : replayData;

    if (!isValidCreateChurchRow(replayRow)) {
      logSanitizedError("replay_completed_malformed", null);
      return {
        ok: false,
        reason: "database_error",
        message: "Resposta incompleta ou malformada ao recuperar onboarding.",
      };
    }

    if (replayRow.idempotent_replay !== true) {
      logSanitizedError("replay_completed_inconsistent", null);
      return {
        ok: false,
        reason: "database_error",
        message: "Resposta inconsistente ao recuperar onboarding concluído.",
      };
    }

    return {
      ok: true,
      result: {
        churchId: replayRow.church_id,
        membershipId: replayRow.membership_id,
        invitationId: replayRow.invitation_id,
        invitedAuthUserId,
        requiresPassword: replayRow.requires_password,
        expiresAt: replayRow.expires_at,
        idempotentReplay: true,
        invitationToken: null,
      },
    };
  } catch (err) {
    logSanitizedError("replay_completed_exception", err);
    return {
      ok: false,
      reason: "database_error",
      message: "Erro ao consultar replay do onboarding.",
    };
  }
}

export async function onboardChurchWithOwner(
  input: OnboardChurchWithOwnerInput,
  options?: OnboardChurchWithOwnerOptions
): Promise<OnboardChurchWithOwnerResult> {
  // 1. Autorização estrita do operador (nunca aceitar identidade do navegador)
  if (!input.operator || typeof input.operator !== "object") {
    return {
      ok: false,
      reason: "unauthenticated",
      message: "Operador não autenticado.",
    };
  }

  if (
    input.operator.status !== "active" ||
    !input.operator.authUserId ||
    typeof input.operator.authUserId !== "string"
  ) {
    return {
      ok: false,
      reason: "forbidden",
      message: "Operador não autorizado ou inativo.",
    };
  }

  // 2. Validação estrita de tipos em runtime antes de qualquer manipulação de string
  if (
    typeof input.idempotencyKey !== "string" ||
    typeof input.churchName !== "string" ||
    typeof input.invitedEmail !== "string" ||
    typeof input.displayName !== "string"
  ) {
    return {
      ok: false,
      reason: "invalid_input",
      message: "Parâmetros inválidos para onboarding da igreja.",
    };
  }

  const idempotencyKey = input.idempotencyKey.trim();
  const churchName = input.churchName.trim();
  const invitedEmail = input.invitedEmail.trim().toLowerCase();
  const displayName = input.displayName.trim();

  if (
    idempotencyKey.length < 16 ||
    idempotencyKey.length > 128 ||
    churchName.length < 3 ||
    churchName.length > 140 ||
    displayName.length < 3 ||
    displayName.length > 140 ||
    invitedEmail.length < 3 ||
    invitedEmail.length > 320 ||
    !EMAIL_REGEX.test(invitedEmail)
  ) {
    return {
      ok: false,
      reason: "invalid_input",
      message: "Parâmetros inválidos para onboarding da igreja.",
    };
  }

  // 3. Obter cliente administrativo
  let adminClient: PlatformOnboardingAdminClientLike;
  try {
    if (typeof options?.adminClient === "function") {
      adminClient = await options.adminClient();
    } else if (options?.adminClient) {
      adminClient = options.adminClient;
    } else {
      adminClient =
        createAdminSupabaseClient() as unknown as PlatformOnboardingAdminClientLike;
    }
  } catch (err) {
    logSanitizedError("admin_client_init_error", err);
    return {
      ok: false,
      reason: "database_error",
      message: "Erro interno na inicialização do serviço.",
    };
  }

  // 4. Iniciar intenção pre-Auth via RPC
  let beginRow: BeginRpcRow;
  try {
    const { data, error } = await adminClient.rpc(
      "platform_begin_owner_onboarding_auth_intent",
      {
        input_operator_auth_user_id: input.operator.authUserId,
        input_idempotency_key: idempotencyKey,
        input_church_name: churchName,
        input_invited_email: invitedEmail,
        input_display_name: displayName,
      }
    );

    if (error) {
      if (error.message?.includes("idempotency key payload mismatch")) {
        return {
          ok: false,
          reason: "idempotency_conflict",
          message: "Chave de idempotência já utilizada com dados divergentes.",
        };
      }
      logSanitizedError("begin_intent_error", error);
      return {
        ok: false,
        reason: "database_error",
        message: "Falha ao registrar intenção de onboarding.",
      };
    }

    const row = Array.isArray(data) ? (data[0] as BeginRpcRow) : (data as BeginRpcRow);
    if (!row?.intent_id || !row?.intent_status) {
      logSanitizedError("begin_intent_empty", null);
      return {
        ok: false,
        reason: "database_error",
        message: "Resposta vazia da intenção de onboarding.",
      };
    }
    beginRow = row;
  } catch (err) {
    logSanitizedError("begin_intent_exception", err);
    return {
      ok: false,
      reason: "database_error",
      message: "Erro inesperado ao registrar intenção de onboarding.",
    };
  }

  // 5. Se status da intenção já for 'completed': recuperar via replay sem criar conta ou convite novo
  if (beginRow.intent_status === "completed") {
    return recoverCompletedReplay(
      adminClient,
      input.operator.authUserId,
      idempotencyKey,
      churchName,
      invitedEmail,
      displayName,
      beginRow.invited_auth_user_id,
      beginRow.requires_password
    );
  }

  // 6. Conflitos detectados na inicialização da intenção
  if (beginRow.intent_status === "conflict_concurrent_intent") {
    return {
      ok: false,
      reason: "conflict_concurrent_intent",
      conflictReason: "active_intent_for_email",
      message: "Outra operação de provisionamento está ativa para este e-mail.",
    };
  }

  if (beginRow.intent_status === "conflict_unverified_auth_user") {
    return {
      ok: false,
      reason: "conflict_unverified_auth_user",
      conflictReason:
        (beginRow.conflict_reason as OnboardChurchWithOwnerConflictReason) ??
        "concurrent_unmarked_account",
      message: "Conflito com conta existente não associada a esta intenção.",
    };
  }

  // 7. Determinar identificador Auth e requires_password a partir de estados explícitos
  let effectiveAuthUserId: string | null = null;
  let effectiveRequiresPassword: boolean | null = null;

  if (beginRow.intent_status === "resolved_preexisting") {
    // Conta preexistente preservada integralmente (sem senha forçada nem alteração)
    effectiveAuthUserId = beginRow.invited_auth_user_id;
    effectiveRequiresPassword = false;
  } else if (beginRow.intent_status === "reconciled_onboarding_account") {
    // Conta já reconciliada em execução anterior desta mesma intenção
    effectiveAuthUserId = beginRow.invited_auth_user_id;
    effectiveRequiresPassword = true;
  } else if (
    beginRow.intent_status === "pending_auth_creation" ||
    beginRow.intent_status === "auth_outcome_uncertain"
  ) {
    // Ramo estrito de provisionamento Auth
    const activeIntentId = beginRow.intent_id;

    // Se estiver em estado incerto, reconciliar antes de qualquer tentativa de criação
    if (beginRow.intent_status === "auth_outcome_uncertain") {
      const { data: recBefore, error: recBeforeErr } = await reconcileIntent(
        adminClient,
        input.operator.authUserId,
        activeIntentId,
        false
      );

      if (recBeforeErr || !recBefore) {
        return {
          ok: false,
          reason: "database_error",
          message: "Falha na reconciliação prévia da conta.",
        };
      }

      if (recBefore.intent_status === "completed") {
        return recoverCompletedReplay(
          adminClient,
          input.operator.authUserId,
          idempotencyKey,
          churchName,
          invitedEmail,
          displayName,
          recBefore.invited_auth_user_id,
          recBefore.requires_password
        );
      } else if (recBefore.intent_status === "reconciled_onboarding_account") {
        if (!recBefore.invited_auth_user_id || typeof recBefore.invited_auth_user_id !== "string") {
          return {
            ok: false,
            reason: "database_error",
            message: "Reconciliação retornou usuário ausente.",
          };
        }
        effectiveAuthUserId = recBefore.invited_auth_user_id;
        effectiveRequiresPassword = true;
      } else if (recBefore.intent_status === "conflict_unverified_auth_user") {
        return {
          ok: false,
          reason: "conflict_unverified_auth_user",
          conflictReason:
            (recBefore.conflict_reason as OnboardChurchWithOwnerConflictReason) ??
            "concurrent_unmarked_account",
          message: "Conflito com conta existente não associada a esta intenção.",
        };
      } else if (
        recBefore.intent_status === "auth_outcome_uncertain" ||
        recBefore.intent_status === "pending_auth_creation"
      ) {
        // Usuário não existe no Auth; pode prosseguir para createUser com segurança
      } else {
        logSanitizedError("preventative_reconcile_unknown_status", null);
        return {
          ok: false,
          reason: "database_error",
          message: "Estado inesperado na reconciliação prévia da conta.",
        };
      }
    }

    // Se ainda não temos a conta reconciliada, criar via Auth Admin
    if (!effectiveAuthUserId) {
      let isUncertainTimeout = false;
      let failureCode: string | null = null;
      let authUserError: unknown = null;

      try {
        const { error: createErr } = await adminClient.auth.admin.createUser({
          email: invitedEmail,
          email_confirm: false,
          app_metadata: {
            platform_onboarding_intent_id: activeIntentId,
          },
          user_metadata: {
            full_name: displayName,
          },
        });

        if (createErr) {
          authUserError = createErr;
          failureCode = sanitizeFailureCode(createErr.code ?? createErr.status);
          if (isTransportOrTimeoutError(createErr)) {
            isUncertainTimeout = true;
          }
        }
      } catch (err: unknown) {
        authUserError = err;
        isUncertainTimeout = true;
        const errCode =
          err && typeof err === "object" && "code" in err
            ? (err as { code: unknown }).code
            : "timeout";
        failureCode = sanitizeFailureCode(errCode);
      }

      // Reconciliar SEMPRE para comprovar proveniência real em auth.users
      const { data: reconciledRow, error: reconcileErr } = await reconcileIntent(
        adminClient,
        input.operator.authUserId,
        activeIntentId,
        isUncertainTimeout,
        failureCode
      );

      if (reconcileErr || !reconciledRow) {
        return {
          ok: false,
          reason: "database_error",
          message: "Falha na reconciliação da conta após provisionamento.",
        };
      }

      if (reconciledRow.intent_status === "reconciled_onboarding_account") {
        if (!reconciledRow.invited_auth_user_id || typeof reconciledRow.invited_auth_user_id !== "string") {
          return {
            ok: false,
            reason: "database_error",
            message: "Reconciliação confirmou conta mas retornou usuário ausente.",
          };
        }
        effectiveAuthUserId = reconciledRow.invited_auth_user_id;
        effectiveRequiresPassword = true;
      } else if (reconciledRow.intent_status === "completed") {
        return recoverCompletedReplay(
          adminClient,
          input.operator.authUserId,
          idempotencyKey,
          churchName,
          invitedEmail,
          displayName,
          reconciledRow.invited_auth_user_id,
          reconciledRow.requires_password
        );
      } else if (reconciledRow.intent_status === "conflict_unverified_auth_user") {
        return {
          ok: false,
          reason: "conflict_unverified_auth_user",
          conflictReason:
            (reconciledRow.conflict_reason as OnboardChurchWithOwnerConflictReason) ??
            "concurrent_unmarked_account",
          message: "Conflito de proveniência com conta existente.",
        };
      } else if (reconciledRow.intent_status === "auth_outcome_uncertain") {
        return {
          ok: false,
          reason: "auth_outcome_uncertain",
          message: "Resultado incerto no provisionamento da conta Auth.",
        };
      } else {
        logSanitizedError("auth_provision_failed", authUserError);
        return {
          ok: false,
          reason: "auth_service_error",
          message: "Falha ao provisionar conta de autenticação.",
        };
      }
    }
  } else {
    // Estado retornado por begin não reconhecido pelo domínio
    logSanitizedError("begin_intent_unknown_status", null);
    return {
      ok: false,
      reason: "database_error",
      message: "Estado de intenção inesperado retornado pelo banco.",
    };
  }

  // Validação estrita dos dados derivados da intenção antes de prosseguir
  if (
    !effectiveAuthUserId ||
    typeof effectiveAuthUserId !== "string" ||
    effectiveAuthUserId.trim().length === 0 ||
    typeof effectiveRequiresPassword !== "boolean"
  ) {
    return {
      ok: false,
      reason: "database_error",
      message: "Identificador de usuário ausente ou inválido na intenção elegível.",
    };
  }

  // 8. Gerar token seguro de convite e digest correspondente
  const invitationToken = createTeamInvitationToken();
  const tokenDigest = digestTeamInvitationToken(invitationToken);
  const expiresAt = new Date(
    Date.now() + TEAM_INVITATION_EXPIRES_HOURS * 60 * 60 * 1000
  ).toISOString();

  // 9. Executar a criação atômica da igreja via RPC
  let rpcRow: CreateChurchRpcRow | null = null;
  let rpcFailedWithTimeout = false;

  try {
    const { data: createdData, error: createChurchError } = await adminClient.rpc(
      "platform_create_church_with_owner_invitation",
      {
        input_operator_auth_user_id: input.operator.authUserId,
        input_idempotency_key: idempotencyKey,
        input_church_name: churchName,
        input_invited_email: invitedEmail,
        input_invited_auth_user_id: effectiveAuthUserId,
        input_display_name: displayName,
        input_token_digest: tokenDigest,
        input_expires_at: expiresAt,
        input_requires_password: effectiveRequiresPassword,
      }
    );

    if (createChurchError) {
      if (createChurchError.message?.includes("idempotency key payload mismatch")) {
        return {
          ok: false,
          reason: "idempotency_conflict",
          message: "Chave de idempotência já utilizada com dados divergentes.",
        };
      }

      if (isTransportOrTimeoutError(createChurchError)) {
        rpcFailedWithTimeout = true;
      } else {
        logSanitizedError("create_church_error", createChurchError);
        return {
          ok: false,
          reason: "database_error",
          message: "Criação da igreja rejeitada pelas regras da plataforma.",
        };
      }
    } else {
      rpcRow = Array.isArray(createdData)
        ? (createdData[0] as CreateChurchRpcRow)
        : (createdData as CreateChurchRpcRow);
    }
  } catch (err: unknown) {
    if (isTransportOrTimeoutError(err)) {
      rpcFailedWithTimeout = true;
    } else {
      logSanitizedError("create_church_exception", err);
      return {
        ok: false,
        reason: "database_error",
        message: "Erro inesperado na criação da igreja.",
      };
    }
  }

  // 10. Em caso de transporte/timeout na chamada da RPC, tentar recuperar o commit via replay
  if (rpcFailedWithTimeout && !rpcRow) {
    try {
      const { data: recoveryData, error: recoveryError } = await adminClient.rpc(
        "platform_create_church_with_owner_invitation",
        {
          input_operator_auth_user_id: input.operator.authUserId,
          input_idempotency_key: idempotencyKey,
          input_church_name: churchName,
          input_invited_email: invitedEmail,
          input_invited_auth_user_id: effectiveAuthUserId,
          input_display_name: displayName,
          input_token_digest: null,
          input_expires_at: null,
          input_requires_password: effectiveRequiresPassword,
        }
      );

      if (!recoveryError && recoveryData) {
        const recovered = Array.isArray(recoveryData)
          ? (recoveryData[0] as CreateChurchRpcRow)
          : (recoveryData as CreateChurchRpcRow);
        if (isValidCreateChurchRow(recovered) && recovered.idempotent_replay === true) {
          rpcRow = recovered;
        }
      }
    } catch {
      // Falha na recuperação imediata
    }

    if (!rpcRow) {
      // Falha sem exclusão de conta; permite retomada segura com a mesma chave
      return {
        ok: false,
        reason: "rpc_timeout",
        message:
          "Tempo limite na criação da igreja. A operação pode ser retomada com a mesma chave.",
      };
    }
  }

  // Validação estrita dos dados retornados pela RPC de criação antes de emitir sucesso
  if (!isValidCreateChurchRow(rpcRow)) {
    logSanitizedError("create_church_malformed_response", null);
    return {
      ok: false,
      reason: "database_error",
      message: "Resposta incompleta ou malformada da criação de igreja.",
    };
  }

  const isReplay = rpcRow.idempotent_replay === true;

  return {
    ok: true,
    result: {
      churchId: rpcRow.church_id,
      membershipId: rpcRow.membership_id,
      invitationId: rpcRow.invitation_id,
      invitedAuthUserId: effectiveAuthUserId,
      requiresPassword: rpcRow.requires_password,
      expiresAt: rpcRow.expires_at,
      idempotentReplay: isReplay,
      invitationToken: isReplay ? null : invitationToken,
    },
  };
}
