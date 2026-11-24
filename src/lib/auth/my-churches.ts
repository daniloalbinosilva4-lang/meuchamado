import {
  selectCurrentMembership,
  type ChurchMembershipCandidate,
} from "@/lib/auth/current-church-context-selection";
import type { EligibleChurch } from "@/lib/auth/require-current-church-context";

type MembershipRow = {
  id?: string;
  person_id?: string | null;
  church_id: string;
  role: string;
  is_primary: boolean;
  status?: string;
  accepted_at?: string | null;
};

type ChurchRow = {
  id: string;
  name: string;
};

export type MyChurchesClient = {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: string) => unknown;
};

export type HandleGetMyChurchesDeps = {
  supabaseClient: MyChurchesClient;
  adminClient?: MyChurchesClient | null;
  preferredChurchId?: string | null;
};

export type HandleGetMyChurchesResult = {
  status: number;
  body: {
    currentChurchId: string | null;
    churches: EligibleChurch[];
  };
};

async function queryActiveAcceptedMemberships(
  client: MyChurchesClient,
  authUserId: string,
): Promise<{ data: MembershipRow[] | null; error: { message: string } | null }> {
  const table = client.from("church_memberships") as {
    select: (cols: string) => {
      eq: (col: string, val: unknown) => {
        eq: (col2: string, val2: unknown) => {
          not: (
            col3: string,
            op: string,
            val3: unknown,
          ) => Promise<{ data: MembershipRow[] | null; error: { message: string } | null }>;
        };
      };
    };
  };

  return table
    .select("id, person_id, church_id, role, is_primary, status, accepted_at")
    .eq("auth_user_id", authUserId)
    .eq("status", "active")
    .not("accepted_at", "is", null);
}

async function queryChurchesByIds(
  client: MyChurchesClient,
  churchIds: string[],
): Promise<{ data: ChurchRow[] | null; error: { message: string } | null }> {
  const table = client.from("churches") as {
    select: (cols: string) => {
      in: (
        col: string,
        vals: string[],
      ) => Promise<{ data: ChurchRow[] | null; error: { message: string } | null }>;
    };
  };

  return table.select("id, name").in("id", churchIds);
}

export async function handleGetMyChurches(
  deps: HandleGetMyChurchesDeps,
): Promise<HandleGetMyChurchesResult> {
  const { supabaseClient, adminClient, preferredChurchId = null } = deps;

  const {
    data: { user },
    error: userError,
  } = await supabaseClient.auth.getUser();

  if (userError || !user) {
    return {
      status: 401,
      body: { currentChurchId: null, churches: [] },
    };
  }

  let membershipsResult = await queryActiveAcceptedMemberships(
    supabaseClient,
    user.id,
  );

  if (
    (membershipsResult.error || !membershipsResult.data || membershipsResult.data.length === 0) &&
    adminClient
  ) {
    membershipsResult = await queryActiveAcceptedMemberships(adminClient, user.id);
  }

  const rawMemberships = membershipsResult.data ?? [];
  if (rawMemberships.length === 0) {
    return {
      status: 200,
      body: { currentChurchId: null, churches: [] },
    };
  }

  const dedupedByChurch = new Map<string, MembershipRow>();
  for (const row of rawMemberships) {
    if (!row.church_id) continue;
    const existing = dedupedByChurch.get(row.church_id);
    if (!existing || (row.is_primary && !existing.is_primary)) {
      dedupedByChurch.set(row.church_id, row);
    }
  }

  const uniqueMemberships = Array.from(dedupedByChurch.values());
  const churchIds = uniqueMemberships.map((m) => m.church_id);

  let churchesResult = adminClient
    ? await queryChurchesByIds(adminClient, churchIds)
    : await queryChurchesByIds(supabaseClient, churchIds);

  if ((churchesResult.error || !churchesResult.data || churchesResult.data.length === 0) && adminClient) {
    churchesResult = await queryChurchesByIds(supabaseClient, churchIds);
  }

  const churchNameMap = new Map(
    (churchesResult.data ?? []).map((church) => [church.id, church.name]),
  );

  const churches: EligibleChurch[] = uniqueMemberships
    .map((m) => ({
      id: m.church_id,
      name: churchNameMap.get(m.church_id) ?? "Igreja",
      role: m.role,
      isPrimary: Boolean(m.is_primary),
    }))
    .sort((a, b) => {
      if (a.isPrimary && !b.isPrimary) return -1;
      if (!a.isPrimary && b.isPrimary) return 1;
      return a.name.localeCompare(b.name, "pt-BR");
    });

  const selectionCandidates: ChurchMembershipCandidate[] = uniqueMemberships.map((m) => ({
    id: m.id ?? m.church_id,
    person_id: m.person_id ?? null,
    church_id: m.church_id,
    role: m.role,
    status: m.status ?? "active",
    is_primary: Boolean(m.is_primary),
    accepted_at: m.accepted_at ?? "accepted",
  }));

  const selection = selectCurrentMembership(selectionCandidates, preferredChurchId);
  const currentChurchId = selection.ok
    ? selection.membership.church_id
    : churches[0]?.id ?? null;

  return {
    status: 200,
    body: {
      currentChurchId,
      churches,
    },
  };
}
