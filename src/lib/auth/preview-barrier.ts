/**
 * Barreira de Segurança Exclusiva para o Ambiente Vercel Preview
 * 
 * Finalidade: Proteger páginas e APIs de homologação contra crawlers, robôs e terceiros
 * não autorizados, sem depender de recursos pagos da Vercel (plano Hobby).
 * 
 * Regra Inviolável de Produção:
 * - Em produção (VERCEL_ENV === 'production' ou domínio oficial), a barreira é
 *   SUMARIAMENTE DESATIVADA, garantindo que o público oficial nunca seja bloqueado.
 * 
 * Regra de Segurança Fail-Closed:
 * - Em preview (VERCEL_ENV === 'preview'), se a senha não estiver configurada,
 *   a barreira permanece ATIVA e BLOQUEIA todo acesso não autorizado.
 */

export const PREVIEW_BARRIER_COOKIE = "_mc_preview_barrier";
export const PREVIEW_BARRIER_HEADER = "x-preview-barrier-token";

/**
 * Comparação em tempo constante para mitigar timing attacks.
 */
export function timingSafeEqualStr(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Sanitiza URLs de redirecionamento interno, prevenindo Open Redirect.
 */
export function sanitizeNextRedirect(rawNext: string | null | undefined): string {
  if (!rawNext) return "/";
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("://") ||
    trimmed.includes("\\")
  ) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") return "/";
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "/";
  }
}

export async function sha256(message: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function getExpectedBarrierToken(
  password: string,
  secret?: string
): Promise<string> {
  const cleanPassword = password.trim();
  const pepper = (secret ?? process.env.PREVIEW_BARRIER_SECRET ?? "").trim();
  return sha256(`mc_preview_barrier_salt:${pepper}:${cleanPassword}`);
}

export function isPreviewBarrierEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  // Desativação explícita
  if (env.PREVIEW_BARRIER_ENABLED === "false") {
    return false;
  }

  // Identificação de projeto exclusivo de homologação/staging
  const isExplicitStagingProject =
    env.NEXT_PUBLIC_ENVIRONMENT === "staging" ||
    env.IS_STAGING_PROJECT === "true";

  // SALVAGUARDA ABSOLUTA DE PRODUÇÃO OFICIAL:
  // Se for o ambiente de produção oficial da Vercel E NÃO for um projeto dedicado de staging,
  // a barreira é incondicionalmente desligada para garantir o tráfego de membros reais.
  if (env.VERCEL_ENV === "production" && !isExplicitStagingProject) {
    return false;
  }

  // Fail-closed: No ambiente Preview, em projeto dedicado de staging, ou quando PREVIEW_BARRIER_ENABLED=true,
  // a barreira é ativada mesmo que a senha ainda não tenha sido definida
  if (
    env.VERCEL_ENV === "preview" ||
    env.PREVIEW_BARRIER_ENABLED === "true" ||
    isExplicitStagingProject
  ) {
    return true;
  }

  return false;
}

export function parseCookiesFromHeader(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const cookies: Record<string, string> = {};
  cookieHeader.split(";").forEach((pair) => {
    const [name, ...rest] = pair.trim().split("=");
    if (name) {
      cookies[name] = decodeURIComponent(rest.join("="));
    }
  });
  return cookies;
}

export async function isRequestAuthorized(
  request: Request,
  password: string,
  secret?: string
): Promise<boolean> {
  const cleanPassword = (password || "").trim();
  const cleanSecret = (secret ?? process.env.PREVIEW_BARRIER_SECRET ?? "").trim();

  // Fail-closed: Se a senha de homologação não estiver configurada, ninguém acessa
  if (!cleanPassword || cleanPassword.length === 0) {
    return false;
  }

  const expectedToken = await getExpectedBarrierToken(cleanPassword, cleanSecret);

  // 1. Verificação por cabeçalho (ideal para automações e testes de API)
  const rawHeaderToken = request.headers.get(PREVIEW_BARRIER_HEADER);
  const headerToken = rawHeaderToken ? rawHeaderToken.trim() : null;
  if (headerToken) {
    if (
      timingSafeEqualStr(headerToken, cleanPassword) ||
      timingSafeEqualStr(headerToken, expectedToken)
    ) {
      return true;
    }
  }

  // 2. Verificação por cookie assinado
  const cookieHeader = request.headers.get("cookie");
  const cookies = parseCookiesFromHeader(cookieHeader);
  const cookieToken = cookies[PREVIEW_BARRIER_COOKIE]?.trim();

  if (cookieToken) {
    if (timingSafeEqualStr(cookieToken, expectedToken)) {
      return true;
    }
  }

  return false;
}

export function getPreviewBarrierCookieOptions() {
  return {
    name: PREVIEW_BARRIER_COOKIE,
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 dias de persistência para testadores autorizados
  };
}
