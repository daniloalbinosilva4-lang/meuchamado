import "server-only";

import type { AuthLinkGenerator } from "./owner-invitation-dispatch";

export type OwnerAuthAdminClientLike = {
  auth: {
    admin: {
      generateLink: (params: {
        type: "invite" | "magiclink" | "signup" | "recovery";
        email: string;
        options?: {
          redirectTo?: string;
          data?: Record<string, unknown>;
        };
      }) => PromiseLike<{
        data: {
          properties?: {
            action_link?: string;
            email_otp?: string;
            hashed_token?: string;
            verification_type?: string;
            redirect_to?: string;
          };
          user?: {
            id: string;
            email?: string;
            [key: string]: unknown;
          };
        } | null;
        error: {
          message?: string;
          code?: string;
          status?: number;
        } | null;
      }>;
    };
  };
};

export type OwnerAuthAdapterMode =
  | "blocked"
  | "verified_invite"
  | "verified_magiclink";

export type CreateOwnerAuthLinkGeneratorOptions = {
  adminClient?:
    | OwnerAuthAdminClientLike
    | (() =>
        | OwnerAuthAdminClientLike
        | Promise<OwnerAuthAdminClientLike>);
  /**
   * Modo de operação do adaptador:
   * - "blocked" (padrão fail-closed): bloqueado enquanto não houver instância GoTrue local comprovada.
   * - "verified_invite": gera link com type='invite' contra GoTrue verificado.
   * - "verified_magiclink": gera link com type='magiclink' contra GoTrue verificado.
   */
  mode?: OwnerAuthAdapterMode;
  /**
   * Identificador Auth esperado do destinatário do onboarding.
   * Se informado, o adaptador garante que o usuário retornado pelo Auth corresponde exatamente a este ID.
   */
  expectedAuthUserId?: string | null;
  /**
   * Timeout em milissegundos para a chamada administrativa (padrão: 10000ms).
   */
  timeoutMs?: number;
};

const ALLOWED_ADAPTER_LOG_CODES = new Set([
  "blocked_unverified",
  "missing_configuration",
  "missing_admin_client",
  "auth_error",
  "auth_timeout",
  "auth_user_mismatch",
  "malformed_auth_response",
  "invalid_verification_type",
  "user_already_registered",
  "email_exists",
  "status_400",
  "status_401",
  "status_403",
  "status_404",
  "status_422",
  "status_429",
  "status_500",
  "status_502",
  "status_503",
  "status_504",
  "unknown_error",
]);

function sanitizeAdapterLogCode(val: unknown): string {
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (ALLOWED_ADAPTER_LOG_CODES.has(normalized)) {
      return normalized;
    }
  } else if (typeof val === "number") {
    const code = `status_${val}`;
    if (ALLOWED_ADAPTER_LOG_CODES.has(code)) {
      return code;
    }
  }
  return "unknown_error";
}

function logSanitizedAdapterError(stage: string, err: unknown) {
  let rawCode: unknown = null;
  if (err && typeof err === "object") {
    if ("code" in err) {
      rawCode = (err as { code: unknown }).code;
    } else if ("status" in err) {
      rawCode = (err as { status: unknown }).status;
    } else if ("reason" in err) {
      rawCode = (err as { reason: unknown }).reason;
    }
  }
  const code = sanitizeAdapterLogCode(rawCode);
  console.error(`[ownerAuthAdapter] diagnostic_stage: ${stage}`, { code });
}

/**
 * Cria um gerador de link de convite e autenticação integrado ao GoTrue/Supabase Auth.
 *
 * Princípios de segurança e conformidade:
 * 1. Fail-closed: por padrão (`mode: "blocked"`), rejeita requisições com `requiresPassword: true`
 *    até que a compatibilidade com a versão real do GoTrue seja validada em ambiente descartável.
 * 2. Tokens brutos exclusivamente em memória e no link canônico de destino (nunca em logs ou payloads de erro).
 * 3. Contas preexistentes (`requiresPassword: false`) geram link direto do convite sem invocar Auth.
 * 4. Validação estrita de identidade: compara o ID do usuário retornado pelo Auth com o destinatário esperado do onboarding.
 * 5. Não altera senhas nem confirma e-mails durante a geração do link.
 */
export function createOwnerAuthLinkGenerator(
  options?: CreateOwnerAuthLinkGeneratorOptions
): AuthLinkGenerator {
  const mode: OwnerAuthAdapterMode = options?.mode ?? "blocked";

  return async function ownerAuthLinkGenerator(params: {
    email: string;
    requiresPassword: boolean;
    invitationToken: string;
    origin: string;
    expectedAuthUserId?: string | null;
  }): Promise<{ inviteUrl: string } | null> {
    const { email, requiresPassword, invitationToken, origin } = params;

    if (!email || !invitationToken || !origin) {
      return null;
    }

    // 1. Contas preexistentes não utilizam o gerador Auth; mantém URL direta do convite
    if (!requiresPassword) {
      const url = new URL("/auth/invite", origin);
      url.searchParams.set("invitation_token", invitationToken);
      return { inviteUrl: url.toString() };
    }

    // 2. Proteção fail-closed: se o modo for bloqueado, aborta sem chamar o GoTrue
    if (mode === "blocked") {
      logSanitizedAdapterError("auth_adapter_blocked", {
        code: "blocked_unverified",
      });
      return null;
    }

    // 3. Obter cliente administrativo
    let adminClient: OwnerAuthAdminClientLike | null = null;
    try {
      if (typeof options?.adminClient === "function") {
        adminClient = await options.adminClient();
      } else if (options?.adminClient) {
        adminClient = options.adminClient;
      }
    } catch (err) {
      logSanitizedAdapterError("admin_client_init_error", err);
      return null;
    }

    if (!adminClient?.auth?.admin?.generateLink) {
      logSanitizedAdapterError("missing_admin_client", {
        code: "missing_configuration",
      });
      return null;
    }

    // 4. Determinar o tipo de link solicitado
    const linkType = mode === "verified_magiclink" ? "magiclink" : "invite";

    // 5. Invocação estrita do GoTrue Admin generateLink
    try {
      const redirectTo = new URL("/auth/invite", origin).toString();
      const res = await adminClient.auth.admin.generateLink({
        type: linkType,
        email: email.trim().toLowerCase(),
        options: {
          redirectTo,
        },
      });

      if (res.error || !res.data) {
        logSanitizedAdapterError("generate_link_error", res.error);
        return null;
      }

      const properties = res.data.properties;
      const authUser = res.data.user;

      if (!properties || !authUser) {
        logSanitizedAdapterError("malformed_auth_response", {
          code: "malformed_auth_response",
        });
        return null;
      }

      const hashedToken =
        typeof properties.hashed_token === "string"
          ? properties.hashed_token.trim()
          : "";
      const verificationType =
        typeof properties.verification_type === "string"
          ? properties.verification_type.trim().toLowerCase()
          : "";

      if (!hashedToken || !verificationType) {
        logSanitizedAdapterError("malformed_auth_response", {
          code: "malformed_auth_response",
        });
        return null;
      }

      // Validação estrita do tipo retornado
      if (
        verificationType !== "invite" &&
        verificationType !== "magiclink" &&
        verificationType !== "email"
      ) {
        logSanitizedAdapterError("invalid_verification_type", {
          code: "invalid_verification_type",
        });
        return null;
      }

      // 6. Conferência de identidade: usuário retornado DEVE ser o esperado
      const expectedId =
        params.expectedAuthUserId ?? options?.expectedAuthUserId;
      if (expectedId && authUser.id !== expectedId) {
        logSanitizedAdapterError("auth_user_id_mismatch", {
          code: "auth_user_mismatch",
        });
        return null;
      }

      // 7. Construção do link canônico com tokens exclusivamente em memória
      const url = new URL("/auth/invite", origin);
      url.searchParams.set("invitation_token", invitationToken);
      url.searchParams.set("token_hash", hashedToken);
      url.searchParams.set("type", verificationType);

      return { inviteUrl: url.toString() };
    } catch (err) {
      logSanitizedAdapterError("generate_link_exception", err);
      return null;
    }
  };
}
