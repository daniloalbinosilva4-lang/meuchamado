export const ACTIVE_CHURCH_COOKIE = "_mc_active_church";

export function getActiveChurchCookieOptions() {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax" as const,
    path: "/",
  };
}
