import "server-only";

import {
  createHash,
  timingSafeEqual,
} from "node:crypto";

export const PASSWORD_RECOVERY_COOKIE =
  "meuchamado_password_recovery";

const RECOVERY_COOKIE_MAX_AGE_SECONDS = 15 * 60;
const RECOVERY_REQUEST_MAX_AGE_MS = 65 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 60 * 1000;

type RecoveryUser = {
  id: string;
  recovery_sent_at?: string | null;
};

export function getPasswordRecoveryCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: RECOVERY_COOKIE_MAX_AGE_SECONDS,
  };
}

function isRecentRecoveryRequest(
  user: RecoveryUser,
  now: number,
): boolean {
  if (!user.recovery_sent_at) return false;

  const recoverySentAt = Date.parse(user.recovery_sent_at);

  if (!Number.isFinite(recoverySentAt)) return false;

  const age = now - recoverySentAt;

  return (
    age >= -CLOCK_SKEW_TOLERANCE_MS &&
    age <= RECOVERY_REQUEST_MAX_AGE_MS
  );
}

function digestRecoveryState(user: RecoveryUser): string {
  return createHash("sha256")
    .update(
      [
        "meuchamado-password-recovery",
        user.id,
        user.recovery_sent_at ?? "",
      ].join(":"),
      "utf8",
    )
    .digest("hex");
}

export function createPasswordRecoveryMarker(
  user: RecoveryUser,
  now = Date.now(),
): string | null {
  return isRecentRecoveryRequest(user, now)
    ? digestRecoveryState(user)
    : null;
}

export function isPasswordRecoveryAuthorized(
  user: RecoveryUser,
  marker: string,
  now = Date.now(),
): boolean {
  if (
    !/^[a-f0-9]{64}$/.test(marker) ||
    !isRecentRecoveryRequest(user, now)
  ) {
    return false;
  }

  const expected = Buffer.from(
    digestRecoveryState(user),
    "hex",
  );
  const received = Buffer.from(marker, "hex");

  return (
    expected.length === received.length &&
    timingSafeEqual(expected, received)
  );
}
