import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ACTIVE_CHURCH_COOKIE } from "@/lib/auth/active-church-cookie";
import { handleGetMyChurches } from "@/lib/auth/my-churches";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function tryCreateAdminClient() {
  try {
    return createAdminSupabaseClient();
  } catch {
    return null;
  }
}

export async function GET() {
  const [supabase, cookieStore] = await Promise.all([
    createServerSupabaseClient(),
    cookies(),
  ]);

  const preferredChurchId = cookieStore.get(ACTIVE_CHURCH_COOKIE)?.value ?? null;
  const adminClient = tryCreateAdminClient();

  const result = await handleGetMyChurches({
    supabaseClient: supabase as never,
    adminClient: adminClient as never,
    preferredChurchId,
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
