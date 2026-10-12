export type ChurchMembershipCandidate = {
  id: string;
  church_id: string;
  person_id: string | null;
  role: string;
  status: string;
  is_primary: boolean;
  accepted_at: string | null;
};

export type CurrentMembershipSelection =
  | {
      ok: true;
      membership: ChurchMembershipCandidate;
    }
  | {
      ok: false;
      reason: "membership_missing" | "membership_ambiguous";
    };

export function selectCurrentMembership(
  memberships: ChurchMembershipCandidate[],
  preferredChurchId?: string | null,
): CurrentMembershipSelection {
  const eligibleMemberships = memberships.filter(
    (membership) =>
      membership.status === "active" && membership.accepted_at !== null,
  );

  if (eligibleMemberships.length === 0) {
    return { ok: false, reason: "membership_missing" };
  }

  if (preferredChurchId) {
    const preferredMembership = eligibleMemberships.find(
      (membership) => membership.church_id === preferredChurchId,
    );

    if (preferredMembership) {
      return { ok: true, membership: preferredMembership };
    }
  }

  const primaryMemberships = eligibleMemberships.filter(
    (membership) => membership.is_primary,
  );

  if (primaryMemberships.length === 1) {
    return { ok: true, membership: primaryMemberships[0] };
  }

  if (primaryMemberships.length > 1 || eligibleMemberships.length > 1) {
    return { ok: false, reason: "membership_ambiguous" };
  }

  return { ok: true, membership: eligibleMemberships[0] };
}
