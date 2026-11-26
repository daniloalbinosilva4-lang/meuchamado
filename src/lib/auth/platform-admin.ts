import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";

export function parsePlatformAdminEmails(
  raw: string | null | undefined = process.env.PLATFORM_ADMIN_EMAILS,
): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0 && item.includes("@")),
    ),
  );
}

export function isPlatformAdminEmail(
  email: string | null | undefined,
  rawEnv: string | null | undefined = process.env.PLATFORM_ADMIN_EMAILS,
): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return parsePlatformAdminEmails(rawEnv).includes(normalized);
}

export type PlatformAdminAuthResult =
  | {
      ok: true;
      userId: string;
      email: string;
    }
  | {
      ok: false;
      reason: "unauthenticated" | "forbidden";
      email?: string | null;
    };

export async function requirePlatformAdmin(
  supabaseOverride?: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  rawEnv?: string | null,
): Promise<PlatformAdminAuthResult> {
  const supabase = supabaseOverride ?? (await createServerSupabaseClient());
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { ok: false, reason: "unauthenticated" };
  }

  const email = user.email ?? null;
  if (!isPlatformAdminEmail(email, rawEnv)) {
    return { ok: false, reason: "forbidden", email };
  }

  return {
    ok: true,
    userId: user.id,
    email: email!.trim().toLowerCase(),
  };
}
