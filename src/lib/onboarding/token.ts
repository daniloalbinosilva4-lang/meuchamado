import "server-only";

import { createHash, randomBytes } from "node:crypto";

export const ONBOARDING_TOKEN_EXPIRES_DAYS = 14;

export function createOnboardingToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isValidOnboardingToken(token: string): boolean {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token.trim());
}

export function digestOnboardingToken(token: string): string {
  const normalized = token.trim();
  if (!isValidOnboardingToken(normalized)) {
    throw new Error("Invalid onboarding token.");
  }

  return `\\x${createHash("sha256").update(normalized).digest("hex")}`;
}

export type OnboardingLinkRecord = {
  id: string;
  church_id: string;
  status: string;
  label?: string | null;
  expires_at: string;
  revoked_at: string | null;
  draft_payload?: unknown;
  last_draft_saved_at?: string | null;
  last_imported_at?: string | null;
  completed_at?: string | null;
  last_import_summary?: unknown;
};

export type OnboardingLinkAvailability =
  | { available: true; effectiveStatus: "active" | "completed" }
  | { available: false; reason: "not_found" | "revoked" | "expired" };

export function evaluateOnboardingLinkAvailability(
  link: OnboardingLinkRecord | null | undefined,
  now: Date = new Date(),
): OnboardingLinkAvailability {
  if (!link) {
    return { available: false, reason: "not_found" };
  }

  if (link.revoked_at || link.status === "revoked") {
    return { available: false, reason: "revoked" };
  }

  const expiresAtMs = Date.parse(link.expires_at);
  if (
    link.status === "expired" ||
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= now.getTime()
  ) {
    return { available: false, reason: "expired" };
  }

  return {
    available: true,
    effectiveStatus: link.status === "completed" ? "completed" : "active",
  };
}
