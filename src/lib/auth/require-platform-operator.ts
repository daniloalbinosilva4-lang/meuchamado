import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  verifyPlatformOperator,
  type PlatformOperator,
  type PlatformOperatorFailure,
  type PlatformOperatorResult,
  type SupabaseAuthClientLike,
  type SupabaseAdminClientLike,
  type AdminClientFactory,
} from "./platform-operator";

export type {
  PlatformOperator,
  PlatformOperatorFailure,
  PlatformOperatorResult,
};

type ServerSupabaseClient = Awaited<
  ReturnType<typeof createServerSupabaseClient>
>;

type AdminSupabaseClient = ReturnType<typeof createAdminSupabaseClient>;

export async function requirePlatformOperator(
  providedSupabase?: ServerSupabaseClient | SupabaseAuthClientLike,
  providedAdmin?:
    | AdminSupabaseClient
    | SupabaseAdminClientLike
    | (() =>
        | AdminSupabaseClient
        | SupabaseAdminClientLike
        | Promise<AdminSupabaseClient | SupabaseAdminClientLike>),
): Promise<PlatformOperatorResult> {
  let supabase: SupabaseAuthClientLike;
  try {
    supabase =
      (providedSupabase as SupabaseAuthClientLike) ??
      (await createServerSupabaseClient());
  } catch {
    console.error(
      "[requirePlatformOperator] diagnostic_stage: server_client_init_error",
    );
    return { ok: false, reason: "database_error" };
  }

  const adminFactory: AdminClientFactory = () => {
    if (typeof providedAdmin === "function") {
      return providedAdmin() as
        | SupabaseAdminClientLike
        | Promise<SupabaseAdminClientLike>;
    }
    return (
      (providedAdmin as unknown as SupabaseAdminClientLike) ??
      (createAdminSupabaseClient() as unknown as SupabaseAdminClientLike)
    );
  };

  return verifyPlatformOperator(supabase, adminFactory);
}
