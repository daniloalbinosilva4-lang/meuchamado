import { NextResponse, type NextRequest } from "next/server";
import {
  getExpectedBarrierToken,
  getPreviewBarrierCookieOptions,
  PREVIEW_BARRIER_COOKIE,
  timingSafeEqualStr,
} from "@/lib/auth/preview-barrier";

export const dynamic = "force-dynamic";

export interface PreviewBarrierDependencies {
  configuredPassword?: string;
  secret?: string;
  ipOverride?: string;
  nowOverride?: number;
}

// Armazenamento em memória de rate limiting por IP (Edge/Serverless Runtime)
interface RateLimitEntry {
  failures: number;
  blockedUntil: number;
  lastAttempt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();
const MAX_FAILURES = 5;
const BLOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutos de bloqueio
const FAILURE_DELAY_MS = 800; // Atraso artificial contra ataques de força bruta

/**
 * Função utilitária para limpar o rate limiter (usada em testes)
 */
export function resetRateLimitStore(): void {
  rateLimitStore.clear();
}

function getClientIp(request: NextRequest, ipOverride?: string): string {
  if (ipOverride) return ipOverride;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") || "unknown-client";
}

export async function handlePostPreviewBarrier(
  request: NextRequest,
  deps?: PreviewBarrierDependencies
) {
  const configuredPassword = (
    deps?.configuredPassword ?? process.env.PREVIEW_ACCESS_PASSWORD ?? ""
  ).trim();
  const secret = (deps?.secret ?? process.env.PREVIEW_BARRIER_SECRET ?? "").trim();

  // Fail-closed se a senha do ambiente não estiver configurada
  if (!configuredPassword || configuredPassword.length === 0) {
    return NextResponse.json(
      {
        error: "A proteção de preview não está configurada no servidor.",
        code: "PREVIEW_NOT_CONFIGURED",
      },
      { status: 500 }
    );
  }

  const clientIp = getClientIp(request, deps?.ipOverride);
  const now = deps?.nowOverride ?? Date.now();

  // 1. Verificação de Rate Limiting
  const entry = rateLimitStore.get(clientIp);
  if (entry && entry.blockedUntil > now) {
    const remainingSeconds = Math.ceil((entry.blockedUntil - now) / 1000);
    return NextResponse.json(
      {
        error: `Muitas tentativas incorretas. Tente novamente em ${Math.ceil(remainingSeconds / 60)} minuto(s).`,
        code: "RATE_LIMITED",
        retryAfter: remainingSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": remainingSeconds.toString(),
          "X-Robots-Tag": "noindex, nofollow",
        },
      }
    );
  }

  let body: { password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição inválido." },
      { status: 400 }
    );
  }

  if (typeof body.password !== "string" || !body.password.trim()) {
    return NextResponse.json(
      { error: "Senha de acesso não informada." },
      { status: 400 }
    );
  }

  const providedPassword = body.password.trim();

  // 2. Validação segura contra timing attack
  const isMatch = timingSafeEqualStr(providedPassword, configuredPassword);

  if (!isMatch) {
    // Registra falha e aplica rate limiting progressivo
    const currentFailures = (entry?.failures ?? 0) + 1;
    const isNowBlocked = currentFailures >= MAX_FAILURES;
    rateLimitStore.set(clientIp, {
      failures: currentFailures,
      blockedUntil: isNowBlocked ? now + BLOCK_DURATION_MS : 0,
      lastAttempt: now,
    });

    // Atraso artificial para mitigar ataques automatizados
    if (!deps?.nowOverride) {
      await new Promise((resolve) => setTimeout(resolve, FAILURE_DELAY_MS));
    }

    if (isNowBlocked) {
      return NextResponse.json(
        {
          error: "Limite de tentativas excedido. Acesso bloqueado por 15 minutos.",
          code: "RATE_LIMITED",
          retryAfter: 900,
        },
        {
          status: 429,
          headers: {
            "Retry-After": "900",
            "X-Robots-Tag": "noindex, nofollow",
          },
        }
      );
    }

    return NextResponse.json(
      {
        error: "Senha de acesso incorreta.",
        remainingAttempts: MAX_FAILURES - currentFailures,
      },
      { status: 401 }
    );
  }

  // 3. Sucesso: limpa histórico de falhas para o IP
  rateLimitStore.delete(clientIp);

  const token = await getExpectedBarrierToken(configuredPassword, secret);
  const cookieOptions = getPreviewBarrierCookieOptions();

  const response = NextResponse.json(
    { ok: true, message: "Acesso de homologação liberado com sucesso." },
    { status: 200 }
  );

  response.cookies.set({
    name: cookieOptions.name,
    value: token,
    httpOnly: cookieOptions.httpOnly,
    secure: cookieOptions.secure,
    sameSite: cookieOptions.sameSite,
    path: cookieOptions.path,
    maxAge: cookieOptions.maxAge,
  });

  return response;
}

export async function handleDeletePreviewBarrier() {
  const response = NextResponse.json(
    { ok: true, message: "Sessão de preview encerrada." },
    { status: 200 }
  );

  response.cookies.set({
    name: PREVIEW_BARRIER_COOKIE,
    value: "",
    path: "/",
    maxAge: 0,
  });

  return response;
}

export async function POST(request: NextRequest) {
  return handlePostPreviewBarrier(request);
}

export async function DELETE() {
  return handleDeletePreviewBarrier();
}
