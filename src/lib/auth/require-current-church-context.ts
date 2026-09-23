import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  selectCurrentMembership,
} from "./current-church-context-selection";

type ServerSupabaseClient = Awaited<
  ReturnType<typeof createServerSupabaseClient>
>;

export type CurrentChurchContext = {
  authUserId: string;
  churchId: string;
  membershipId: string;
  personId: string | null;
  role: string;
  displayName: string | null;
};

export type CurrentChurchContextFailure =
  | "unauthenticated"
  | "profile_inactive"
  | "membership_missing"
  | "membership_ambiguous"
  | "database_error";

export type CurrentChurchContextResult =
  | {
      ok: true;
      context: CurrentChurchContext;
    }
  | {
      ok: false;
      reason: CurrentChurchContextFailure;
    };

export async function resolveCurrentChurchContext(
  providedSupabase?: ServerSupabaseClient,
): Promise<CurrentChurchContextResult> {
  const supabase = providedSupabase ?? (await createServerSupabaseClient());
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { ok: false, reason: "unauthenticated" };
  }

  const [profileResult, membershipsResult] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("display_name, status")
      .eq("auth_user_id", user.id)
      .maybeSingle(),
    supabase
      .from("church_memberships")
      .select(
        "id, church_id, person_id, role, status, is_primary, accepted_at",
      )
      .eq("auth_user_id", user.id)
      .eq("status", "active")
      .not("accepted_at", "is", null),
  ]);

  if (profileResult.error) {
    console.error("[resolveCurrentChurchContext] erro ao consultar user_profiles:", {
      code: profileResult.error.code,
      message: profileResult.error.message,
    });
    return { ok: false, reason: "database_error" };
  }

  if (
    !profileResult.data ||
    profileResult.data.status !== "active"
  ) {
    return { ok: false, reason: "profile_inactive" };
  }

  if (membershipsResult.error) {
    console.error("[resolveCurrentChurchContext] erro ao consultar church_memberships:", {
      code: membershipsResult.error.code,
      message: membershipsResult.error.message,
    });
    return { ok: false, reason: "database_error" };
  }

  const selection = selectCurrentMembership(
    membershipsResult.data ?? [],
  );

  if (!selection.ok) {
    return selection;
  }

  return {
    ok: true,
    context: {
      authUserId: user.id,
      churchId: selection.membership.church_id,
      membershipId: selection.membership.id,
      personId: selection.membership.person_id,
      role: selection.membership.role,
      displayName: profileResult.data.display_name,
    },
  };
}
