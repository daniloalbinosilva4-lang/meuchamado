import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { PlatformOperator } from "@/lib/auth/platform-operator";
import {
  createTeamInvitationToken,
  digestTeamInvitationToken,
  isValidTeamInvitationToken,
  TEAM_INVITATION_EXPIRES_HOURS,
} from "@/lib/auth/team-invitation-token";
import {
  onboardChurchWithOwner,
  type OnboardChurchWithOwnerInput,
  type OnboardChurchWithOwnerOptions,
  type OnboardChurchWithOwnerResult,
  type PlatformOnboardingAdminClientLike,
} from "./owner-onboarding";

export type {
  PlatformOperator,
  OnboardChurchWithOwnerInput,
  OnboardChurchWithOwnerOptions,
  OnboardChurchWithOwnerResult,
  PlatformOnboardingAdminClientLike,
};

export {
  createOwnerAuthLinkGenerator,
  type OwnerAuthAdminClientLike,
  type CreateOwnerAuthLinkGeneratorOptions,
} from "./owner-auth-adapter";

export type OwnerInvitationDispatchEmailProvider = {
  sendEmail: (params: {
    attemptId: string;
    toEmail: string;
    inviteeName: string;
    churchName: string;
    inviteUrl: string;
  }) => Promise<{
    ok: boolean;
    providerMessageId?: string | null;
    errorType?:
      | "rate_limited"
      | "bad_request"
      | "service_unavailable"
      | "network_timeout"
      | "unknown_error";
    failureReason?: string | null;
    rawError?: unknown;
  }>;
};

export type AuthLinkGenerator = (params: {
  email: string;
  requiresPassword: boolean;
  invitationToken: string;
  origin: string;
  expectedAuthUserId?: string | null;
}) => Promise<{
  inviteUrl: string;
} | null>;

export type PlatformDispatchQueryFilterLike = {
  select: (cols: string) => PlatformDispatchQueryFilterLike;
  eq: (col: string, val: unknown) => PlatformDispatchQueryFilterLike;
  is: (col: string, val: unknown) => PlatformDispatchQueryFilterLike;
  order: (col: string, opts?: Record<string, unknown>) => PlatformDispatchQueryFilterLike;
  limit: (count: number) => PlatformDispatchQueryFilterLike;
  maybeSingle: () => PromiseLike<{ data: unknown; error: unknown }>;
  single: () => PromiseLike<{ data: unknown; error: unknown }>;
};

export type PlatformDispatchAdminClientLike = {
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
  from?: (table: string) => PlatformDispatchQueryFilterLike;
};

export type OwnerInvitationDispatchOptions = {
  adminClient?:
    | PlatformDispatchAdminClientLike
    | (() =>
        | PlatformDispatchAdminClientLike
        | Promise<PlatformDispatchAdminClientLike>);
  emailProvider?: OwnerInvitationDispatchEmailProvider;
  authLinkGenerator?: AuthLinkGenerator;
  canonicalOrigin?: string;
  leaseSeconds?: number;
  cooldownSeconds?: number;
};

export type DispatchInitialOwnerInvitationInput = {
  operator: PlatformOperator;
  churchId: string;
  membershipId: string;
  invitationId: string;
  invitedEmail: string;
  churchName: string;
  displayName: string;
  requiresPassword: boolean;
  idempotentReplay: boolean;
  invitationToken: string | null;
  invitedAuthUserId?: string | null;
};

export type ResendOwnerInvitationInput = {
  operator: PlatformOperator;
  churchId: string;
  membershipId: string;
  invitedEmail: string;
  churchName: string;
  displayName: string;
  requiresPassword?: boolean;
  invitedAuthUserId?: string | null;
};

export type OwnerInvitationDispatchSuccess = {
  ok: true;
  status: "accepted_by_provider" | "replay_skipped";
  attemptId?: string;
  providerMessageId?: string;
  invitationId?: string;
  message?: string;
};

export type OwnerInvitationDispatchFailureReason =
  | "unauthenticated"
  | "forbidden"
  | "invalid_input"
  | "missing_configuration"
  | "coordination_blocked"
  | "coordination_in_progress"
  | "coordination_cooldown"
  | "invalid_invitation"
  | "pre_send_interrupted"
  | "rate_limited"
  | "confirmed_failure"
  | "unknown_outcome"
  | "stale_attempt"
  | "finalization_conflict"
  | "database_error"
  | "persistence_unconfirmed";

export type OwnerInvitationDispatchFailure = {
  ok: false;
  reason: OwnerInvitationDispatchFailureReason;
  rejectionReason?: string;
  attemptId?: string;
  providerMessageId?: string;
  externalDispatchAccepted?: boolean;
  persistenceUnconfirmed?: boolean;
  message: string;
};

export type OwnerInvitationDispatchResult =
  | OwnerInvitationDispatchSuccess
  | OwnerInvitationDispatchFailure;

const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const ALLOWED_DISPATCH_LOG_CODES = new Set([
  "unauthenticated",
  "forbidden",
  "invalid_input",
  "missing_configuration",
  "missing_provider_message_id",
  "coordination_blocked",
  "coordination_in_progress",
  "coordination_cooldown",
  "invalid_invitation",
  "pre_send_interrupted",
  "rate_limited",
  "confirmed_failure",
  "unknown_outcome",
  "stale_attempt",
  "finalization_conflict",
  "database_error",
  "persistence_unconfirmed",
  "resend_error",
  "p0001",
  "57014",
  "53300",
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
  "timeout",
  "network_error",
  "unknown_error",
]);

function sanitizeDispatchLogCode(val: unknown): string {
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (ALLOWED_DISPATCH_LOG_CODES.has(normalized)) {
      return normalized;
    }
  } else if (typeof val === "number") {
    const code = `status_${val}`;
    if (ALLOWED_DISPATCH_LOG_CODES.has(code)) {
      return code;
    }
  }
  return "unknown_error";
}

function logSanitizedDispatchError(stage: string, err: unknown) {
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
  const code = sanitizeDispatchLogCode(rawCode);
  console.error(`[ownerInvitationDispatch] diagnostic_stage: ${stage}`, { code });
}

export const ALLOWED_SQL_FAILURE_REASONS = new Set([
  "bad_request",
  "unauthorized",
  "forbidden",
  "unprocessable_entity",
  "rate_limited",
  "gateway_timeout",
  "network_timeout",
  "connection_error",
  "service_unavailable",
  "internal_provider_error",
  "unknown_provider_error",
  "client_aborted",
] as const);

export const ALLOWED_SQL_PRE_SEND_REASONS = new Set([
  "client_aborted",
  "bad_request",
] as const);

export function normalizeSqlFailureReason(
  status: string,
  rawReason: string | null | undefined
): string | null {
  if (status === "accepted_by_provider") {
    return null;
  }
  if (status === "interrupted_pre_send") {
    if (!rawReason) {
      return null;
    }
    const trimmed = rawReason.trim().toLowerCase();
    return ALLOWED_SQL_PRE_SEND_REASONS.has(trimmed as "client_aborted" | "bad_request")
      ? trimmed
      : "client_aborted";
  }

  // Para confirmed_failure, rate_limited, unknown_outcome
  if (!rawReason) {
    if (status === "rate_limited") return "rate_limited";
    if (status === "confirmed_failure") return "bad_request";
    return "unknown_provider_error";
  }

  const normalized = rawReason.trim().toLowerCase();
  if ((ALLOWED_SQL_FAILURE_REASONS as Set<string>).has(normalized)) {
    return normalized;
  }

  if (normalized === "missing_provider_message_id") {
    return "unknown_provider_error";
  }
  if (status === "rate_limited") {
    return "rate_limited";
  }
  if (status === "confirmed_failure") {
    return "bad_request";
  }
  return "unknown_provider_error";
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function resolveCanonicalOrigin(customOrigin?: string): string {
  const isPreviewMode = process.env.VERCEL_ENV === "preview";
  const isDevMode =
    process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";

  let candidate = customOrigin;
  if (!candidate || typeof candidate !== "string") {
    if (isDevMode) {
      candidate = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    } else if (isPreviewMode && process.env.VERCEL_URL) {
      candidate = `https://${process.env.VERCEL_URL}`;
    } else if (isPreviewMode && process.env.NEXT_PUBLIC_SITE_URL) {
      candidate = process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      // Produção canônica: fallback padrão estritamente meuchamado.org (nunca usa VERCEL_URL em produção)
      candidate = "https://www.meuchamado.org";
    }
  }

  try {
    const parsed = new URL(candidate);

    // 1. Validar protocolo estritamente
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "https://www.meuchamado.org";
    }

    // 2. Rejeitar credenciais embutidas
    if (parsed.username || parsed.password) {
      return "https://www.meuchamado.org";
    }

    const hostname = parsed.hostname.toLowerCase();

    // 3. Domínios de produção oficiais (canônico e legado)
    if (hostname === "www.meuchamado.org" || hostname === "meuchamado.org") {
      return "https://www.meuchamado.org";
    }

    // 4. Proibição estrita de app.meuchamado.com.br
    if (hostname === "app.meuchamado.com.br") {
      return "https://www.meuchamado.org";
    }

    // 5. Desenvolvimento local autorizado
    if (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]"
    ) {
      return parsed.origin;
    }

    // 6. Previews autorizados: SOMENTE fora de produção com correspondência exata
    const isPreviewAllowed =
      process.env.VERCEL_ENV === "preview" ||
      process.env.NODE_ENV !== "production";

    if (isPreviewAllowed && parsed.protocol === "https:") {
      const vercelHost = process.env.VERCEL_URL?.toLowerCase()?.trim();
      if (vercelHost && hostname === vercelHost) {
        return `https://${vercelHost}`;
      }

      const publicSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.toLowerCase()?.trim();
      if (publicSiteUrl) {
        try {
          const publicParsed = new URL(publicSiteUrl);
          if (
            publicParsed.protocol === "https:" &&
            !publicParsed.username &&
            !publicParsed.password &&
            hostname === publicParsed.hostname.toLowerCase()
          ) {
            return publicParsed.origin;
          }
        } catch {
          // ignora URL malformada na env
        }
      }
    }

    // Qualquer outro domínio não explicitamente autorizado cai na origem canônica
    return "https://www.meuchamado.org";
  } catch {
    return "https://www.meuchamado.org";
  }
}

/**
 * Adaptador padrão para geração de URLs de convite.
 *
 * FRONTEIRA DO AUTH:
 * - Para contas existentes (requiresPassword === false): constrói URL canônica:
 *   `${origin}/auth/invite?invitation_token=${encodeURIComponent(invitationToken)}`
 * - Para contas novas criadas durante o onboarding (requiresPassword === true):
 *   O adaptador padrão não pode gerar o mesmo link de conta existente.
 *   A integração real com GoTrue/Supabase Auth (ex.: generateLink) permanece pendente.
 *   Sem um adaptador Auth explícito injetado, falha de forma segura retornando null.
 */
export async function defaultAuthLinkGenerator(params: {
  email: string;
  requiresPassword: boolean;
  invitationToken: string;
  origin: string;
}): Promise<{ inviteUrl: string } | null> {
  if (params.requiresPassword) {
    return null;
  }
  const url = new URL("/auth/invite", params.origin);
  url.searchParams.set("invitation_token", params.invitationToken);
  return { inviteUrl: url.toString() };
}

/**
 * Cria o provedor padrão de e-mail via Resend API.
 *
 * Avisos de segurança e concorrência:
 * - Usa AbortController com timeout de 10s (estritamente menor que o lease padrão de 30s)
 *   cobrindo a chamada HTTP e a leitura do corpo.
 * - O timer é limpo obrigatoriamente no bloco finally.
 * - O timeout local cancela a espera do cliente HTTP local, mas NÃO garante o cancelamento
 *   da entrega da mensagem pelo provedor remoto.
 * - Valores interpolados no corpo e atributos HTML são devidamente escapados contra injeção.
 * - Respostas 2xx sem identificador de mensagem válido (string 1..255) retornam erro controlado
 *   sem utilizar attemptId como substituto.
 */
function getResendEndpoint(): string {
  const customEndpoint = process.env.RESEND_API_BASE_URL?.trim();
  if (!customEndpoint) {
    return "https://api.resend.com/emails";
  }

  if (process.env.VERCEL_ENV === "production" || process.env.NEXT_PUBLIC_VERCEL_ENV === "production") {
    throw new Error(
      "RESEND_API_BASE_URL customizado não é permitido em ambiente de produção."
    );
  }

  try {
    const parsed = new URL(customEndpoint);
    const isLoopback =
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1";

    if (!isLoopback || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      throw new Error(
        "RESEND_API_BASE_URL para testes locais deve utilizar estritamente loopback (localhost ou 127.0.0.1)."
      );
    }

    return customEndpoint;
  } catch (err) {
    if (err instanceof Error && err.message.includes("RESEND_API_BASE_URL")) {
      throw err;
    }
    throw new Error("Configuração de RESEND_API_BASE_URL inválida para testes.");
  }
}

export async function createDefaultEmailProvider(options?: {
  timeoutMs?: number;
}): Promise<OwnerInvitationDispatchEmailProvider> {
  const RESEND_API_KEY = process.env.RESEND_API_KEY;
  const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL;

  return {
    async sendEmail({ attemptId, toEmail, inviteeName, churchName, inviteUrl }) {
      if (!RESEND_API_KEY || !RESEND_FROM_EMAIL) {
        return {
          ok: false,
          errorType: "unknown_error",
          failureReason: "missing_configuration",
        };
      }

      const safeInviteeName = escapeHtml(inviteeName.trim());
      const safeChurchName = escapeHtml(churchName.trim());
      const safeInviteUrl = escapeHtml(inviteUrl.trim());
      const cleanSubjectChurch = churchName.replace(/[\r\n]/g, " ").trim();

      const subject = `Convite para participar da equipe - ${cleanSubjectChurch}`;
      const html = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #122B4A;">
          <h1 style="color: #0B1D36; font-size: 24px; margin-bottom: 20px;">Convite para a equipe</h1>
          <p style="font-size: 16px; line-height: 1.5; margin-bottom: 24px;">
            Olá${safeInviteeName ? ` <strong>${safeInviteeName}</strong>` : ""},
          </p>
          <p style="font-size: 16px; line-height: 1.5; margin-bottom: 24px;">
            Você foi convidado(a) para atuar como proprietário(a) de <strong>${safeChurchName}</strong> no Meu Chamado.
          </p>
          <div style="margin: 32px 0;">
            <a href="${safeInviteUrl}" style="background-color: #C4A35A; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
              Aceitar convite
            </a>
          </div>
          <p style="font-size: 14px; line-height: 1.5; color: #666; margin-bottom: 24px;">
            Se o botão acima não funcionar, copie e cole este link no seu navegador:
            <br />
            <a href="${safeInviteUrl}" style="color: #C4A35A; word-break: break-all;">${safeInviteUrl}</a>
          </p>
          <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #eee; font-size: 12px; color: #888;">
            <p>Este convite é válido por 72 horas.</p>
            <p><strong>Segurança:</strong> O Meu Chamado nunca solicita sua senha por e-mail.</p>
          </div>
        </div>
      `;

      const controller = new AbortController();
      const timeoutMs = options?.timeoutMs ?? 10000;
      const timeoutId = setTimeout(() => {
        controller.abort();
      }, timeoutMs);

      try {
        const resendEndpoint = getResendEndpoint();
        const response = await fetch(resendEndpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${RESEND_API_KEY}`,
            "Content-Type": "application/json",
            "Idempotency-Key": attemptId,
          },
          body: JSON.stringify({
            from: `Meu Chamado <${RESEND_FROM_EMAIL}>`,
            to: [toEmail],
            subject,
            html,
          }),
          signal: controller.signal,
        });

        if (response.ok) {
          let data: { id?: unknown } | null = null;
          try {
            data = (await response.json()) as { id?: unknown };
          } catch (jsonErr) {
            if (
              (jsonErr instanceof Error && jsonErr.name === "AbortError") ||
              controller.signal.aborted
            ) {
              throw jsonErr;
            }
            logSanitizedDispatchError("provider_malformed_json", jsonErr);
            return {
              ok: false,
              errorType: "unknown_error",
              failureReason: "unknown_provider_error",
            };
          }

          const providerMessageId =
            typeof data?.id === "string" &&
            data.id.trim().length > 0 &&
            data.id.trim().length <= 255
              ? data.id.trim()
              : null;

          if (!providerMessageId) {
            logSanitizedDispatchError("missing_provider_message_id", {
              code: "missing_provider_message_id",
            });
            return {
              ok: false,
              errorType: "unknown_error",
              failureReason: "unknown_provider_error",
            };
          }

          return {
            ok: true,
            providerMessageId,
          };
        }

        if (response.status === 429) {
          return {
            ok: false,
            errorType: "rate_limited",
            failureReason: "rate_limited",
          };
        }

        if (response.status === 400 || response.status === 422) {
          return {
            ok: false,
            errorType: "bad_request",
            failureReason: response.status === 422 ? "unprocessable_entity" : "bad_request",
          };
        }

        if (response.status === 401) {
          return { ok: false, errorType: "bad_request", failureReason: "unauthorized" };
        }
        if (response.status === 403) {
          return { ok: false, errorType: "bad_request", failureReason: "forbidden" };
        }

        if (response.status >= 500) {
          return {
            ok: false,
            errorType: "service_unavailable",
            failureReason: response.status === 504 ? "gateway_timeout" : "service_unavailable",
          };
        }

        return {
          ok: false,
          errorType: "unknown_error",
          failureReason: "unknown_provider_error",
        };
      } catch (err: unknown) {
        const isAbort =
          (err instanceof Error && err.name === "AbortError") ||
          controller.signal.aborted;

        return {
          ok: false,
          errorType: "network_timeout",
          failureReason: isAbort ? "network_timeout" : "network_timeout",
          rawError: err,
        };
      } finally {
        clearTimeout(timeoutId);
      }
    },
  };
}

async function safeFinalize(
  client: PlatformDispatchAdminClientLike,
  operatorAuthUserId: string,
  membershipId: string,
  attemptId: string,
  finalStatus: string,
  providerMessageId: string | null,
  failureReason: string | null
): Promise<
  | { ok: true }
  | { ok: false; reason: OwnerInvitationDispatchFailureReason; message: string; attemptId: string }
> {
  const normalizedFailureReason = normalizeSqlFailureReason(
    finalStatus,
    failureReason
  );

  try {
    const { data, error } = await client.rpc(
      "platform_finalize_owner_invitation_dispatch",
      {
        input_operator_auth_user_id: operatorAuthUserId,
        input_membership_id: membershipId,
        input_attempt_id: attemptId,
        input_status: finalStatus,
        input_provider_message_id: providerMessageId,
        input_failure_reason: normalizedFailureReason,
      }
    );

    if (error) {
      logSanitizedDispatchError("finalize_rpc_error", error);
      return {
        ok: false,
        reason: "database_error",
        attemptId,
        message: "Erro ao registrar finalização da tentativa no banco de dados.",
      };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") {
      logSanitizedDispatchError("finalize_malformed", { code: "database_error" });
      return {
        ok: false,
        reason: "database_error",
        attemptId,
        message: "Resposta malformada ao finalizar tentativa.",
      };
    }

    const r = row as { finalized?: boolean; was_stale?: boolean; current_status?: string };
    if (r.was_stale === true) {
      logSanitizedDispatchError("finalize_was_stale", { code: "stale_attempt" });
      return {
        ok: false,
        reason: "stale_attempt",
        attemptId,
        message: "A tentativa de envio expirou ou foi substituída por uma tentativa mais recente.",
      };
    }

    if (r.finalized !== true) {
      logSanitizedDispatchError("finalize_conflict", { code: "finalization_conflict" });
      return {
        ok: false,
        reason: "finalization_conflict",
        attemptId,
        message: "Conflito de estado ou payload ao finalizar tentativa.",
      };
    }

    return { ok: true };
  } catch (err) {
    logSanitizedDispatchError("finalize_exception", err);
    return {
      ok: false,
      reason: "database_error",
      attemptId,
      message: "Falha de comunicação ao finalizar despacho.",
    };
  }
}

export async function dispatchInitialOwnerInvitation(
  input: DispatchInitialOwnerInvitationInput,
  options?: OwnerInvitationDispatchOptions
): Promise<OwnerInvitationDispatchResult> {
  // 1. Guard: operador autorizado e ativo (nunca aceitar identidade de payload público)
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

  // 2. Validação estrita de tipos
  if (
    typeof input.churchId !== "string" || !input.churchId.trim() ||
    typeof input.membershipId !== "string" || !input.membershipId.trim() ||
    typeof input.invitationId !== "string" || !input.invitationId.trim() ||
    typeof input.invitedEmail !== "string" || !input.invitedEmail.trim() ||
    typeof input.churchName !== "string" || !input.churchName.trim() ||
    typeof input.displayName !== "string" || !input.displayName.trim() ||
    typeof input.idempotentReplay !== "boolean" ||
    typeof input.requiresPassword !== "boolean"
  ) {
    return {
      ok: false,
      reason: "invalid_input",
      message: "Parâmetros inválidos para envio do convite.",
    };
  }

  const invitedEmail = input.invitedEmail.trim().toLowerCase();
  if (!EMAIL_REGEX.test(invitedEmail)) {
    return {
      ok: false,
      reason: "invalid_input",
      message: "E-mail de destino inválido.",
    };
  }

  // 3. Regra de Replay: Replays idempotentes nunca recuperam o token bruto e não enviam novo e-mail
  if (input.idempotentReplay === true || input.invitationToken === null) {
    return {
      ok: true,
      status: "replay_skipped",
      message: "Replay de onboarding não repete envio de convite.",
    };
  }

  // 4. Token bruto deve ser válido
  if (
    typeof input.invitationToken !== "string" ||
    !isValidTeamInvitationToken(input.invitationToken)
  ) {
    return {
      ok: false,
      reason: "invalid_input",
      message: "Token de convite inválido ou ausente.",
    };
  }

  // 5. Verificar se conta nova possui adaptador Auth customizado antes de adquirir coordenação
  const isDefaultGenerator =
    !options?.authLinkGenerator ||
    options.authLinkGenerator === defaultAuthLinkGenerator;
  if (input.requiresPassword && isDefaultGenerator) {
    logSanitizedDispatchError("missing_auth_adapter", {
      code: "missing_configuration",
    });
    return {
      ok: false,
      reason: "missing_configuration",
      message:
        "Adaptador Auth para conta nova não configurado (integração GoTrue pendente).",
    };
  }

  // 6. Verificar configuração do provedor de e-mail antes de adquirir coordenação
  let emailProvider = options?.emailProvider;
  if (!emailProvider) {
    if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
      logSanitizedDispatchError("missing_configuration", { code: "missing_configuration" });
      return {
        ok: false,
        reason: "missing_configuration",
        message: "Configuração do provedor de e-mail ausente.",
      };
    }
    emailProvider = await createDefaultEmailProvider();
  }

  // 7. Obter cliente administrativo
  let adminClient: PlatformDispatchAdminClientLike;
  try {
    if (typeof options?.adminClient === "function") {
      adminClient = await options.adminClient();
    } else if (options?.adminClient) {
      adminClient = options.adminClient;
    } else {
      adminClient =
        createAdminSupabaseClient() as unknown as PlatformDispatchAdminClientLike;
    }
  } catch (err) {
    logSanitizedDispatchError("admin_client_init", err);
    return {
      ok: false,
      reason: "database_error",
      message: "Erro interno na inicialização do serviço.",
    };
  }

  const leaseSeconds = options?.leaseSeconds ?? 30;
  const cooldownSeconds = options?.cooldownSeconds ?? 15;

  // 7. Aquisição atômica da coordenação do envio inicial
  let attemptId: string;
  try {
    const { data, error } = await adminClient.rpc(
      "platform_acquire_initial_owner_invitation_dispatch",
      {
        input_operator_auth_user_id: input.operator.authUserId,
        input_membership_id: input.membershipId,
        input_invitation_id: input.invitationId,
        input_lease_seconds: leaseSeconds,
        input_cooldown_seconds: cooldownSeconds,
      }
    );

    if (error) {
      logSanitizedDispatchError("acquire_initial_rpc_error", error);
      return {
        ok: false,
        reason: "coordination_blocked",
        message: "Bloqueio ou conflito na coordenação de envio.",
      };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (
      !row ||
      typeof row !== "object" ||
      !(row as Record<string, unknown>).acquired ||
      !(row as Record<string, unknown>).attempt_id
    ) {
      logSanitizedDispatchError("acquire_initial_rejected", { code: "coordination_blocked" });
      return {
        ok: false,
        reason: "coordination_blocked",
        rejectionReason:
          typeof (row as Record<string, unknown>)?.rejection_reason === "string"
            ? (row as { rejection_reason: string }).rejection_reason
            : "acquisition_rejected",
        message: "Aquisição de envio inicial recusada pela coordenação.",
      };
    }

    attemptId = (row as { attempt_id: string }).attempt_id;
  } catch (err) {
    logSanitizedDispatchError("acquire_initial_exception", err);
    return {
      ok: false,
      reason: "database_error",
      message: "Erro de comunicação ao adquirir coordenação de envio.",
    };
  }

  // 8. Construção segura da URL de convite (mantendo o token bruto exclusivamente em memória)
  const origin = resolveCanonicalOrigin(options?.canonicalOrigin);
  const linkGenerator = options?.authLinkGenerator ?? defaultAuthLinkGenerator;
  let inviteUrl: string;
  try {
    const linkResult = await linkGenerator({
      email: invitedEmail,
      requiresPassword: input.requiresPassword,
      invitationToken: input.invitationToken,
      origin,
      expectedAuthUserId: input.invitedAuthUserId,
    });
    if (!linkResult?.inviteUrl) {
      throw new Error("Geração de URL de convite retornou vazio");
    }
    inviteUrl = linkResult.inviteUrl;
  } catch (err) {
    logSanitizedDispatchError("link_generation_failure", err);
    await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "interrupted_pre_send",
      null,
      "client_aborted"
    );
    return {
      ok: false,
      reason: "pre_send_interrupted",
      attemptId,
      message: "Falha na geração do link de convite antes do envio.",
    };
  }

  // 9. Transição atômica para dispatch_in_flight antes de chamar o provedor externo
  try {
    const { data, error } = await adminClient.rpc(
      "platform_mark_owner_invitation_dispatch_in_flight",
      {
        input_operator_auth_user_id: input.operator.authUserId,
        input_membership_id: input.membershipId,
        input_attempt_id: attemptId,
      }
    );

    if (error) {
      logSanitizedDispatchError("mark_in_flight_rpc_error", error);
      await safeFinalize(
        adminClient,
        input.operator.authUserId,
        input.membershipId,
        attemptId,
        "interrupted_pre_send",
        null,
        "client_aborted"
      );
      return {
        ok: false,
        reason: "pre_send_interrupted",
        attemptId,
        message: "Falha ao marcar despacho em trânsito antes do envio.",
      };
    }

    if (data !== true) {
      logSanitizedDispatchError("mark_in_flight_rejected", { code: "pre_send_interrupted" });
      await safeFinalize(
        adminClient,
        input.operator.authUserId,
        input.membershipId,
        attemptId,
        "interrupted_pre_send",
        null,
        "client_aborted"
      );
      return {
        ok: false,
        reason: "pre_send_interrupted",
        rejectionReason: "in_flight_rejected",
        attemptId,
        message: "Transição para in_flight recusada (retorno não booleano verdadeiro).",
      };
    }
  } catch (err) {
    logSanitizedDispatchError("mark_in_flight_exception", err);
    await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "interrupted_pre_send",
      null,
      "client_aborted"
    );
    return {
      ok: false,
      reason: "pre_send_interrupted",
      attemptId,
      message: "Erro de comunicação ao marcar despacho em trânsito.",
    };
  }

  // 10. Chamada ao provedor com attempt_id como chave de idempotência
  let sendResult;
  try {
    sendResult = await emailProvider.sendEmail({
      attemptId,
      toEmail: invitedEmail,
      inviteeName: input.displayName.trim(),
      churchName: input.churchName.trim(),
      inviteUrl,
    });
  } catch (err) {
    logSanitizedDispatchError("provider_send_exception", err);
    sendResult = {
      ok: false,
      errorType: "network_timeout" as const,
      failureReason: "network_timeout",
    };
  }

  // 11. Finalização conforme resposta do provedor
  if (sendResult.ok) {
    const validProviderMessageId =
      typeof sendResult.providerMessageId === "string" &&
      sendResult.providerMessageId.trim().length > 0 &&
      sendResult.providerMessageId.trim().length <= 255
        ? sendResult.providerMessageId.trim()
        : null;

    if (!validProviderMessageId) {
      // Resposta 2xx sem ID válido (string 1..255) não pode ser finalizada como accepted_by_provider com ID inventado
      logSanitizedDispatchError("missing_provider_message_id", {
        code: "missing_provider_message_id",
      });
      const fin = await safeFinalize(
        adminClient,
        input.operator.authUserId,
        input.membershipId,
        attemptId,
        "unknown_outcome",
        null,
        "unknown_provider_error"
      );
      if (!fin.ok) {
        return fin;
      }
      return {
        ok: false,
        reason: "unknown_outcome",
        attemptId,
        message:
          "Resposta 2xx do provedor sem identificador de mensagem válido. Resultado incerto registrado como unknown_outcome. Reenvio automático proibido.",
      };
    }

    const fin = await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "accepted_by_provider",
      validProviderMessageId,
      null
    );
    if (!fin.ok) {
      logSanitizedDispatchError("finalize_rpc_error", {
        code: fin.reason,
      });
      return {
        ok: false,
        reason: fin.reason === "database_error" ? "persistence_unconfirmed" : fin.reason,
        attemptId,
        providerMessageId: validProviderMessageId,
        externalDispatchAccepted: true,
        persistenceUnconfirmed: true,
        rejectionReason: fin.reason,
        message:
          "Envio aceito pelo provedor externo, mas confirmação de persistência na coordenação falhou ou expirou. Reenvio automático proibido.",
      };
    }
    return {
      ok: true,
      status: "accepted_by_provider",
      attemptId,
      providerMessageId: validProviderMessageId,
      invitationId: input.invitationId,
    };
  }

  if (sendResult.errorType === "rate_limited") {
    const fin = await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "rate_limited",
      null,
      "rate_limited"
    );
    if (!fin.ok) {
      return fin;
    }
    return {
      ok: false,
      reason: "rate_limited",
      attemptId,
      message: "Limite de envio do provedor de e-mail atingido.",
    };
  }

  if (sendResult.errorType === "bad_request") {
    const reason = sendResult.failureReason ?? "bad_request";
    const fin = await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "confirmed_failure",
      null,
      reason
    );
    if (!fin.ok) {
      return fin;
    }
    return {
      ok: false,
      reason: "confirmed_failure",
      attemptId,
      message: "Falha definitiva na aceitação pelo provedor de e-mail.",
    };
  }

  // Demais erros: timeout, 5xx, erro de rede -> unknown_outcome (nunca reenviar automaticamente)
  const unknownReason = sendResult.failureReason ?? "network_timeout";
  const fin = await safeFinalize(
    adminClient,
    input.operator.authUserId,
    input.membershipId,
    attemptId,
    "unknown_outcome",
    null,
    unknownReason
  );
  if (!fin.ok) {
    return fin;
  }
  return {
    ok: false,
    reason: "unknown_outcome",
    attemptId,
    message:
      "Resultado do envio incerto (timeout ou falha ambígua). O timeout local não garante o cancelamento no provedor remoto. Reenvio automático proibido.",
  };
}

export async function resendOwnerInvitation(
  input: ResendOwnerInvitationInput,
  options?: OwnerInvitationDispatchOptions
): Promise<OwnerInvitationDispatchResult> {
  // 1. Guard: operador autorizado e ativo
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

  // 2. Validação estrita de tipos
  if (
    typeof input.churchId !== "string" || !input.churchId.trim() ||
    typeof input.membershipId !== "string" || !input.membershipId.trim() ||
    typeof input.invitedEmail !== "string" || !input.invitedEmail.trim() ||
    typeof input.churchName !== "string" || !input.churchName.trim() ||
    typeof input.displayName !== "string" || !input.displayName.trim()
  ) {
    return {
      ok: false,
      reason: "invalid_input",
      message: "Parâmetros inválidos para reenvio do convite.",
    };
  }

  const invitedEmail = input.invitedEmail.trim().toLowerCase();
  if (!EMAIL_REGEX.test(invitedEmail)) {
    return {
      ok: false,
      reason: "invalid_input",
      message: "E-mail de destino inválido.",
    };
  }

  // 3. Obter cliente administrativo
  let adminClient: PlatformDispatchAdminClientLike;
  try {
    if (typeof options?.adminClient === "function") {
      adminClient = await options.adminClient();
    } else if (options?.adminClient) {
      adminClient = options.adminClient;
    } else {
      adminClient =
        createAdminSupabaseClient() as unknown as PlatformDispatchAdminClientLike;
    }
  } catch (err) {
    logSanitizedDispatchError("admin_client_init", err);
    return {
      ok: false,
      reason: "database_error",
      message: "Erro interno na inicialização do serviço.",
    };
  }

  // 4. Verificar se conta nova possui adaptador Auth customizado antes de substituir convite.
  // requiresPassword opcional e entrada do navegador não são fontes confiáveis.
  // Sem adaptador Auth explícito, o serviço deve obter o estado necessário a partir de fonte
  // segura do servidor (tabela church_team_invitations) antes de revogar ou substituir o convite.
  let serverVerifiedInvitedAuthUserId: string | null = input.invitedAuthUserId ?? null;
  const isDefaultGenerator =
    !options?.authLinkGenerator ||
    options.authLinkGenerator === defaultAuthLinkGenerator;

  if (isDefaultGenerator || !serverVerifiedInvitedAuthUserId) {
    let serverVerifiedRequiresPassword: boolean | null = null;
    if (typeof adminClient.from === "function") {
      try {
        const { data, error } = await adminClient
          .from("church_team_invitations")
          .select("requires_password, invited_auth_user_id")
          .eq("membership_id", input.membershipId)
          .eq("church_id", input.churchId)
          .is("revoked_at", null)
          .is("consumed_at", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (
          !error &&
          data &&
          typeof data === "object"
        ) {
          if (
            "requires_password" in data &&
            typeof (data as { requires_password: unknown }).requires_password === "boolean"
          ) {
            serverVerifiedRequiresPassword = (data as { requires_password: boolean }).requires_password;
          }
          if (
            "invited_auth_user_id" in data &&
            typeof (data as { invited_auth_user_id: unknown }).invited_auth_user_id === "string"
          ) {
            serverVerifiedInvitedAuthUserId = (data as { invited_auth_user_id: string }).invited_auth_user_id;
          }
        }
      } catch (err) {
        logSanitizedDispatchError("server_verification_exception", err);
        serverVerifiedRequiresPassword = null;
      }
    }

    if (isDefaultGenerator && serverVerifiedRequiresPassword !== false) {
      logSanitizedDispatchError("missing_auth_adapter_resend", {
        code: "missing_configuration",
      });
      return {
        ok: false,
        reason: "missing_configuration",
        message:
          "Adaptador Auth para conta nova não configurado (integração GoTrue pendente). Reenvio abortado sem revogar convite anterior.",
      };
    }
  }

  // 5. Verificar configuração do provedor de e-mail antes de substituir o convite
  let emailProvider = options?.emailProvider;
  if (!emailProvider) {
    if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
      logSanitizedDispatchError("missing_configuration", { code: "missing_configuration" });
      return {
        ok: false,
        reason: "missing_configuration",
        message: "Configuração do provedor de e-mail ausente.",
      };
    }
    emailProvider = await createDefaultEmailProvider();
  }

  // 5. Gerar novo token em memória e seu digest SHA-256 (o token nunca é persistido bruto)
  const newToken = createTeamInvitationToken();
  const tokenDigest = digestTeamInvitationToken(newToken);
  const expiresAt = new Date(
    Date.now() + TEAM_INVITATION_EXPIRES_HOURS * 3600 * 1000
  ).toISOString();

  const leaseSeconds = options?.leaseSeconds ?? 30;
  const cooldownSeconds = options?.cooldownSeconds ?? 15;

  // 6. Chamada à RPC de reenvio com coordenação (revoga anterior, insere novo e adquire lease)
  let newInvitationId: string;
  let attemptId: string;
  let requiresPassword: boolean;

  try {
    const { data, error } = await adminClient.rpc(
      "platform_replace_church_owner_invitation_with_dispatch",
      {
        input_operator_auth_user_id: input.operator.authUserId,
        input_church_id: input.churchId,
        input_membership_id: input.membershipId,
        input_token_digest: tokenDigest,
        input_expires_at: expiresAt,
        input_lease_seconds: leaseSeconds,
        input_cooldown_seconds: cooldownSeconds,
      }
    );

    if (error) {
      const msg = error.message ?? "";
      if (msg.includes("dispatch_in_progress")) {
        return {
          ok: false,
          reason: "coordination_in_progress",
          message: "Envio de convite já em andamento. Aguarde o lease expirar.",
        };
      }
      if (msg.includes("cooldown_active")) {
        return {
          ok: false,
          reason: "coordination_cooldown",
          message: "Aguarde o período de cooldown antes de reenviar.",
        };
      }
      if (msg.includes("invalid platform church invitation")) {
        return {
          ok: false,
          reason: "invalid_invitation",
          message: "Convite ou membership inelegível para reenvio.",
        };
      }
      logSanitizedDispatchError("replace_rpc_error", error);
      return {
        ok: false,
        reason: "database_error",
        message: "Falha na substituição e coordenação do convite.",
      };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (
      !row ||
      typeof row !== "object" ||
      typeof (row as Record<string, unknown>).invitation_id !== "string" ||
      typeof (row as Record<string, unknown>).attempt_id !== "string" ||
      typeof (row as Record<string, unknown>).requires_password !== "boolean"
    ) {
      logSanitizedDispatchError("replace_malformed_response", { code: "database_error" });
      return {
        ok: false,
        reason: "database_error",
        message: "Resposta malformada ao substituir convite.",
      };
    }

    newInvitationId = (row as { invitation_id: string }).invitation_id;
    attemptId = (row as { attempt_id: string }).attempt_id;
    requiresPassword = (row as { requires_password: boolean }).requires_password;
  } catch (err) {
    logSanitizedDispatchError("replace_rpc_exception", err);
    return {
      ok: false,
      reason: "database_error",
      message: "Erro ao executar reenvio do convite.",
    };
  }

  // 7. Construção da nova URL de convite com o novo token
  const origin = resolveCanonicalOrigin(options?.canonicalOrigin);
  const linkGenerator = options?.authLinkGenerator ?? defaultAuthLinkGenerator;
  let inviteUrl: string;
  try {
    const linkResult = await linkGenerator({
      email: invitedEmail,
      requiresPassword,
      invitationToken: newToken,
      origin,
      expectedAuthUserId: serverVerifiedInvitedAuthUserId ?? input.invitedAuthUserId,
    });
    if (!linkResult?.inviteUrl) {
      throw new Error("Geração de URL de convite retornou vazio");
    }
    inviteUrl = linkResult.inviteUrl;
  } catch (err) {
    logSanitizedDispatchError("link_generation_failure", err);
    await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "interrupted_pre_send",
      null,
      "client_aborted"
    );
    return {
      ok: false,
      reason: "pre_send_interrupted",
      attemptId,
      message: "Falha na geração do link de convite antes do envio.",
    };
  }

  // 8. Transição para in_flight antes do envio externo
  try {
    const { data, error } = await adminClient.rpc(
      "platform_mark_owner_invitation_dispatch_in_flight",
      {
        input_operator_auth_user_id: input.operator.authUserId,
        input_membership_id: input.membershipId,
        input_attempt_id: attemptId,
      }
    );

    if (error) {
      logSanitizedDispatchError("mark_in_flight_rpc_error", error);
      await safeFinalize(
        adminClient,
        input.operator.authUserId,
        input.membershipId,
        attemptId,
        "interrupted_pre_send",
        null,
        "client_aborted"
      );
      return {
        ok: false,
        reason: "pre_send_interrupted",
        attemptId,
        message: "Falha ao marcar reenvio em trânsito antes do envio.",
      };
    }

    if (data !== true) {
      logSanitizedDispatchError("mark_in_flight_rejected", { code: "pre_send_interrupted" });
      await safeFinalize(
        adminClient,
        input.operator.authUserId,
        input.membershipId,
        attemptId,
        "interrupted_pre_send",
        null,
        "client_aborted"
      );
      return {
        ok: false,
        reason: "pre_send_interrupted",
        rejectionReason: "in_flight_rejected",
        attemptId,
        message: "Transição para in_flight recusada (retorno não booleano verdadeiro).",
      };
    }
  } catch (err) {
    logSanitizedDispatchError("mark_in_flight_exception", err);
    await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "interrupted_pre_send",
      null,
      "client_aborted"
    );
    return {
      ok: false,
      reason: "pre_send_interrupted",
      attemptId,
      message: "Erro de comunicação ao marcar reenvio em trânsito.",
    };
  }

  // 9. Envio com attempt_id como chave de idempotência
  let sendResult;
  try {
    sendResult = await emailProvider.sendEmail({
      attemptId,
      toEmail: invitedEmail,
      inviteeName: input.displayName.trim(),
      churchName: input.churchName.trim(),
      inviteUrl,
    });
  } catch (err) {
    logSanitizedDispatchError("provider_send_exception", err);
    sendResult = {
      ok: false,
      errorType: "network_timeout" as const,
      failureReason: "network_timeout",
    };
  }

  // 10. Finalização conforme resposta
  if (sendResult.ok) {
    const validProviderMessageId =
      typeof sendResult.providerMessageId === "string" &&
      sendResult.providerMessageId.trim().length > 0 &&
      sendResult.providerMessageId.trim().length <= 255
        ? sendResult.providerMessageId.trim()
        : null;

    if (!validProviderMessageId) {
      // Resposta 2xx sem ID válido (string 1..255) não pode ser finalizada como accepted_by_provider com ID inventado
      logSanitizedDispatchError("missing_provider_message_id", {
        code: "missing_provider_message_id",
      });
      const fin = await safeFinalize(
        adminClient,
        input.operator.authUserId,
        input.membershipId,
        attemptId,
        "unknown_outcome",
        null,
        "unknown_provider_error"
      );
      if (!fin.ok) {
        return fin;
      }
      return {
        ok: false,
        reason: "unknown_outcome",
        attemptId,
        message:
          "Resposta 2xx do provedor sem identificador de mensagem válido. Resultado incerto registrado como unknown_outcome. Reenvio automático proibido.",
      };
    }

    const fin = await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "accepted_by_provider",
      validProviderMessageId,
      null
    );
    if (!fin.ok) {
      logSanitizedDispatchError("finalize_rpc_error", {
        code: fin.reason,
      });
      return {
        ok: false,
        reason: fin.reason === "database_error" ? "persistence_unconfirmed" : fin.reason,
        attemptId,
        providerMessageId: validProviderMessageId,
        externalDispatchAccepted: true,
        persistenceUnconfirmed: true,
        rejectionReason: fin.reason,
        message:
          "Reenvio aceito pelo provedor externo, mas confirmação de persistência na coordenação falhou ou expirou. Reenvio automático proibido.",
      };
    }
    return {
      ok: true,
      status: "accepted_by_provider",
      attemptId,
      providerMessageId: validProviderMessageId,
      invitationId: newInvitationId,
    };
  }

  if (sendResult.errorType === "rate_limited") {
    const fin = await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "rate_limited",
      null,
      "rate_limited"
    );
    if (!fin.ok) {
      return fin;
    }
    return {
      ok: false,
      reason: "rate_limited",
      attemptId,
      message: "Limite de envio do provedor de e-mail atingido.",
    };
  }

  if (sendResult.errorType === "bad_request") {
    const reason = sendResult.failureReason ?? "bad_request";
    const fin = await safeFinalize(
      adminClient,
      input.operator.authUserId,
      input.membershipId,
      attemptId,
      "confirmed_failure",
      null,
      reason
    );
    if (!fin.ok) {
      return fin;
    }
    return {
      ok: false,
      reason: "confirmed_failure",
      attemptId,
      message: "Falha definitiva na aceitação pelo provedor de e-mail.",
    };
  }

  const unknownReason = sendResult.failureReason ?? "network_timeout";
  const fin = await safeFinalize(
    adminClient,
    input.operator.authUserId,
    input.membershipId,
    attemptId,
    "unknown_outcome",
    null,
    unknownReason
  );
  if (!fin.ok) {
    return fin;
  }
  return {
    ok: false,
    reason: "unknown_outcome",
    attemptId,
    message:
      "Resultado do envio incerto (timeout ou falha ambígua). O timeout local não garante o cancelamento no provedor remoto. Reenvio automático proibido.",
  };
}

export type PlatformOnboardingAndDispatchAdminClientLike =
  PlatformOnboardingAdminClientLike & PlatformDispatchAdminClientLike;

export type OnboardChurchWithOwnerAndDispatchOptions = Omit<
  OnboardChurchWithOwnerOptions,
  "adminClient"
> &
  Omit<OwnerInvitationDispatchOptions, "adminClient"> & {
    adminClient?:
      | PlatformOnboardingAndDispatchAdminClientLike
      | (() =>
          | PlatformOnboardingAndDispatchAdminClientLike
          | Promise<PlatformOnboardingAndDispatchAdminClientLike>);
  };

export type OnboardChurchWithOwnerAndDispatchSuccess = {
  ok: true;
  onboarding: OnboardChurchWithOwnerResult & { ok: true };
  dispatch: OwnerInvitationDispatchResult;
};

export type OnboardChurchWithOwnerAndDispatchFailure = {
  ok: false;
  stage: "onboarding" | "dispatch";
  onboarding?: OnboardChurchWithOwnerResult;
  dispatch?: OwnerInvitationDispatchFailure;
  message: string;
};

export type OnboardChurchWithOwnerAndDispatchResult =
  | OnboardChurchWithOwnerAndDispatchSuccess
  | OnboardChurchWithOwnerAndDispatchFailure;

export async function onboardChurchWithOwnerAndDispatch(
  input: OnboardChurchWithOwnerInput,
  options?: OnboardChurchWithOwnerAndDispatchOptions
): Promise<OnboardChurchWithOwnerAndDispatchResult> {
  const onboardRes = await onboardChurchWithOwner(
    input,
    options as OnboardChurchWithOwnerOptions | undefined
  );

  if (!onboardRes.ok) {
    return {
      ok: false,
      stage: "onboarding",
      onboarding: onboardRes,
      message: onboardRes.message,
    };
  }

  const dispatchRes = await dispatchInitialOwnerInvitation(
    {
      operator: input.operator,
      churchId: onboardRes.result.churchId,
      membershipId: onboardRes.result.membershipId,
      invitationId: onboardRes.result.invitationId,
      invitedEmail: input.invitedEmail,
      churchName: input.churchName,
      displayName: input.displayName,
      requiresPassword: onboardRes.result.requiresPassword,
      idempotentReplay: onboardRes.result.idempotentReplay,
      invitationToken: onboardRes.result.invitationToken,
      invitedAuthUserId: onboardRes.result.invitedAuthUserId,
    },
    options
  );

  if (!dispatchRes.ok) {
    return {
      ok: false,
      stage: "dispatch",
      onboarding: onboardRes,
      dispatch: dispatchRes,
      message: dispatchRes.message,
    };
  }

  return {
    ok: true,
    onboarding: onboardRes,
    dispatch: dispatchRes,
  };
}
