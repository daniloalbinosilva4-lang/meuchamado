import "server-only";

import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { cookies } from "next/headers";

export const PUBLIC_RESULT_SESSION_COOKIE =
  "mc_result_session";

const TOKEN_BYTES = 32;
const DIGEST_BYTES = 32;
const MINIMUM_PEPPER_BYTES = 32;
const IDLE_DURATION_MILLISECONDS =
  30 * 24 * 60 * 60 * 1_000;
const ABSOLUTE_DURATION_SECONDS =
  90 * 24 * 60 * 60;
const ABSOLUTE_DURATION_MILLISECONDS =
  ABSOLUTE_DURATION_SECONDS * 1_000;
const BASE64URL_TOKEN_PATTERN =
  /^[A-Za-z0-9_-]{43}$/;

export type PublicResultSessionCredential = {
  token: string;
  digest: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
};

export type PublicResultSessionExpiration = {
  idleExpiresAt: string;
  absoluteExpiresAt: string;
};

function getPublicResultSessionPepper(): string {
  const pepper =
    process.env.PUBLIC_RESULT_SESSION_PEPPER;

  if (
    !pepper ||
    Buffer.byteLength(pepper, "utf8") <
      MINIMUM_PEPPER_BYTES
  ) {
    throw new Error(
      "A credencial de proteção da sessão pública não está configurada corretamente.",
    );
  }

  return pepper;
}

function isValidRawToken(token: string): boolean {
  if (!BASE64URL_TOKEN_PATTERN.test(token)) {
    return false;
  }

  const decodedToken = Buffer.from(
    token,
    "base64url",
  );

  if (decodedToken.length !== TOKEN_BYTES) {
    return false;
  }

  const canonicalToken = Buffer.from(
    decodedToken,
  ).toString("base64url");

  return timingSafeEqual(
    Buffer.from(token, "ascii"),
    Buffer.from(canonicalToken, "ascii"),
  );
}

export function isPublicResultSessionEnabled(): boolean {
  return (
    process.env.PUBLIC_RESULT_SESSION_ENABLED ===
    "true"
  );
}

export function digestPublicResultSessionToken(
  token: string,
): string {
  if (!isValidRawToken(token)) {
    throw new Error(
      "A sessão pública fornecida é inválida.",
    );
  }

  const digest = createHmac(
    "sha256",
    getPublicResultSessionPepper(),
  )
    .update(token, "ascii")
    .digest();

  if (digest.length !== DIGEST_BYTES) {
    throw new Error(
      "Não foi possível proteger a sessão pública.",
    );
  }

  return `\\x${digest.toString("hex")}`;
}

export function createPublicResultSessionCredential(
  referenceTime = new Date(),
): PublicResultSessionCredential {
  const token = randomBytes(TOKEN_BYTES).toString(
    "base64url",
  );
  const expiration =
    createPublicResultSessionExpiration(
      referenceTime,
    );

  return {
    token,
    digest: digestPublicResultSessionToken(token),
    ...expiration,
  };
}

export function createPublicResultSessionExpiration(
  referenceTime = new Date(),
): PublicResultSessionExpiration {
  const absoluteExpiresAt = new Date(
    referenceTime.getTime() +
      ABSOLUTE_DURATION_MILLISECONDS,
  );
  const idleExpiresAt = new Date(
    Math.min(
      referenceTime.getTime() +
        IDLE_DURATION_MILLISECONDS,
      absoluteExpiresAt.getTime(),
    ),
  );

  return {
    idleExpiresAt: idleExpiresAt.toISOString(),
    absoluteExpiresAt:
      absoluteExpiresAt.toISOString(),
  };
}

export async function readPublicResultSessionToken(): Promise<
  string | null
> {
  const cookieStore = await cookies();
  const token = cookieStore.get(
    PUBLIC_RESULT_SESSION_COOKIE,
  )?.value;

  return token && isValidRawToken(token)
    ? token
    : null;
}

export async function writePublicResultSessionCookie(
  token: string,
): Promise<void> {
  if (!isValidRawToken(token)) {
    throw new Error(
      "A sessão pública fornecida é inválida.",
    );
  }

  const cookieStore = await cookies();

  cookieStore.set(
    PUBLIC_RESULT_SESSION_COOKIE,
    token,
    {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure:
        process.env.NODE_ENV === "production",
      maxAge: ABSOLUTE_DURATION_SECONDS,
      priority: "high",
    },
  );
}

export async function deletePublicResultSessionCookie(): Promise<void> {
  const cookieStore = await cookies();

  cookieStore.set(
    PUBLIC_RESULT_SESSION_COOKIE,
    "",
    {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure:
        process.env.NODE_ENV === "production",
      maxAge: 0,
      priority: "high",
    },
  );
}
