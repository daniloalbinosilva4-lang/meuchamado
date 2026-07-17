import "server-only";

import { createHash, randomBytes } from "node:crypto";

export const TEAM_INVITATION_COOKIE = "meuchamado_team_invitation";
export const TEAM_INVITATION_COOKIE_MAX_AGE_SECONDS = 15 * 60;
export const TEAM_INVITATION_EXPIRES_HOURS = 72;

export function createTeamInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isValidTeamInvitationToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function digestTeamInvitationToken(token: string): string {
  if (!isValidTeamInvitationToken(token)) {
    throw new Error("Invalid team invitation token.");
  }

  return `\\x${createHash("sha256").update(token).digest("hex")}`;
}

export function getTeamInvitationCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: TEAM_INVITATION_COOKIE_MAX_AGE_SECONDS,
  };
}
