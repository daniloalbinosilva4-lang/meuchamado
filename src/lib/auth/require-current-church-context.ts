import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ACTIVE_CHURCH_COOKIE } from "./active-church-cookie";
import {
  selectCurrentMembership,
  type ChurchMembershipCandidate,
} from "./current-church-context-selection";

type ServerSupabaseClient = Awaited<
  ReturnType<typeof createServerSupabaseClient>
>;

function tryCreateAdminClient(): ServerSupabaseClient | null {
  try {
    return createAdminSupabaseClient() as unknown as ServerSupabaseClient;
  } catch {
    return null;
  }
}

function dedupeMembershipsByChurch<
  T extends { church_id: string; is_primary: boolean },
>(rows: T[]): T[] {
  const byChurch = new Map<string, T>();
  for (const row of rows) {
    if (!row.church_id) continue;
    const existing = byChurch.get(row.church_id);
    if (!existing || (row.is_primary && !existing.is_primary)) {
      byChurch.set(row.church_id, row);
    }
  }
  return Array.from(byChurch.values());
}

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

const getCachedContext = cache(
  async (
    providedSupabase?: ServerSupabaseClient,
    overridePreferredChurchId?: string | null,
  ): Promise<CurrentChurchContextResult> => {
    const supabase = providedSupabase ?? (await createServerSupabaseClient());
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { ok: false, reason: "unauthenticated" };
    }

    const adminClient = providedSupabase ? null : tryCreateAdminClient();

    let [profileResult, membershipsResult] = await Promise.all([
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

    if ((profileResult.error || !profileResult.data) && adminClient) {
      const adminProfile = await adminClient
        .from("user_profiles")
        .select("display_name, status")
        .eq("auth_user_id", user.id)
        .maybeSingle();
      if (!adminProfile.error && adminProfile.data) {
        profileResult = adminProfile;
      }
    }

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

    if (
      (membershipsResult.error || !membershipsResult.data || membershipsResult.data.length === 0) &&
      adminClient
    ) {
      const adminMemberships = await adminClient
        .from("church_memberships")
        .select(
          "id, church_id, person_id, role, status, is_primary, accepted_at",
        )
        .eq("auth_user_id", user.id)
        .eq("status", "active")
        .not("accepted_at", "is", null);
      if (!adminMemberships.error && adminMemberships.data && adminMemberships.data.length > 0) {
        membershipsResult = adminMemberships;
      }
    }

    if (membershipsResult.error) {
      console.error("[resolveCurrentChurchContext] erro ao consultar church_memberships:", {
        code: membershipsResult.error.code,
        message: membershipsResult.error.message,
      });
      return { ok: false, reason: "database_error" };
    }

    let preferredChurchId = overridePreferredChurchId;
    if (preferredChurchId === undefined) {
      try {
        const cookieStore = await cookies();
        preferredChurchId = cookieStore.get(ACTIVE_CHURCH_COOKIE)?.value || null;
      } catch {
        preferredChurchId = null;
      }
    }

    membershipsResult = {
      ...membershipsResult,
      data: dedupeMembershipsByChurch(
        (membershipsResult.data ?? []) as ChurchMembershipCandidate[],
      ),
    };

    const selection = selectCurrentMembership(
      membershipsResult.data ?? [],
      preferredChurchId,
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
  },
);

export async function resolveCurrentChurchContext(
  providedSupabase?: ServerSupabaseClient,
  overridePreferredChurchId?: string | null,
): Promise<CurrentChurchContextResult> {
  return getCachedContext(providedSupabase, overridePreferredChurchId);
}

export type EligibleChurch = {
  id: string;
  name: string;
  role: string;
  isPrimary: boolean;
};

const getCachedEligibleChurches = cache(
  async (
    providedSupabase?: ServerSupabaseClient,
    authUserId?: string,
  ): Promise<EligibleChurch[]> => {
    const supabase = providedSupabase ?? (await createServerSupabaseClient());
    let targetAuthUserId = authUserId;

    if (!targetAuthUserId) {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        return [];
      }

      targetAuthUserId = user.id;
    }

    const adminClient = providedSupabase ? null : tryCreateAdminClient();

    let { data: memberships, error: membershipError } = await supabase
      .from("church_memberships")
      .select("church_id, role, is_primary")
      .eq("auth_user_id", targetAuthUserId)
      .eq("status", "active")
      .not("accepted_at", "is", null);

    if ((membershipError || !memberships || memberships.length === 0) && adminClient) {
      const adminRes = await adminClient
        .from("church_memberships")
        .select("church_id, role, is_primary")
        .eq("auth_user_id", targetAuthUserId)
        .eq("status", "active")
        .not("accepted_at", "is", null);
      if (!adminRes.error && adminRes.data && adminRes.data.length > 0) {
        memberships = adminRes.data;
        membershipError = null;
      }
    }

    if (membershipError || !memberships || memberships.length === 0) {
      return [];
    }

    const uniqueMemberships = dedupeMembershipsByChurch(memberships);
    const churchIds = uniqueMemberships.map((membership) => membership.church_id);
    const churchQueryClient = adminClient ?? supabase;
    let { data: churches, error: churchError } = await churchQueryClient
      .from("churches")
      .select("id, name")
      .in("id", churchIds);

    if ((churchError || !churches || churches.length === 0) && adminClient) {
      const fallbackChurches = await supabase
        .from("churches")
        .select("id, name")
        .in("id", churchIds);
      if (!fallbackChurches.error && fallbackChurches.data) {
        churches = fallbackChurches.data;
        churchError = null;
      }
    }

    if (churchError || !churches) {
      return [];
    }

    const churchNameMap = new Map(
      churches.map((church) => [church.id, church.name]),
    );

    return uniqueMemberships
      .map((membership) => ({
        id: membership.church_id,
        name: churchNameMap.get(membership.church_id) ?? "Igreja",
        role: membership.role,
        isPrimary: membership.is_primary,
      }))
      .sort((a, b) => {
        if (a.isPrimary && !b.isPrimary) return -1;
        if (!a.isPrimary && b.isPrimary) return 1;
        return a.name.localeCompare(b.name, "pt-BR");
      });
  },
);

export async function getEligibleChurches(
  providedSupabase?: ServerSupabaseClient,
  authUserId?: string,
): Promise<EligibleChurch[]> {
  return getCachedEligibleChurches(providedSupabase, authUserId);
}
