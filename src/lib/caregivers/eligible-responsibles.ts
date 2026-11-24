import type { ResponsibleCandidate } from "@/types/visitor";

export interface MembershipCandidateRow {
  id?: string;
  person_id: string | null;
  role: string;
}

export interface ApprovedCaregiverCandidateRow {
  id: string;
  person_id: string;
  status: string;
}

export interface EligiblePersonRow {
  id: string;
  full_name: string;
  preferred_name?: string | null;
  situation?: string | null;
}

const ROLE_LABELS: Record<string, string> = {
  owner: "Proprietário",
  administrator: "Administrador",
  pastor: "Pastor",
  leader: "Líder",
  discipler: "Discipulador",
  cell_leader: "Líder de Life",
  life_leader: "Líder de Life",
  caregiver: "Cuidador Aprovado",
};

const ROLE_WEIGHT: Record<string, number> = {
  owner: 1,
  administrator: 2,
  pastor: 3,
  leader: 4,
  discipler: 5,
  cell_leader: 6,
  caregiver: 7,
};

export function getResponsibleRoleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

/**
 * Combina líderes ativos (church_memberships) e cuidadores aprovados (caregiver_profiles.status = 'approved')
 * da mesma igreja, sem duplicar por personId e filtrando pessoas arquivadas.
 */
export function buildEligibleResponsibleCandidates(input: {
  memberships: MembershipCandidateRow[];
  approvedCaregivers: ApprovedCaregiverCandidateRow[];
  people: EligiblePersonRow[];
}): {
  candidates: ResponsibleCandidate[];
  namesByPersonId: Map<string, string>;
} {
  const activePeopleById = new Map<string, EligiblePersonRow>();
  const namesByPersonId = new Map<string, string>();

  for (const person of input.people) {
    if (person.situation === "archived") {
      continue;
    }
    activePeopleById.set(person.id, person);
    namesByPersonId.set(person.id, person.full_name);
  }

  const candidateByPersonId = new Map<string, ResponsibleCandidate>();

  const sortedMemberships = [...input.memberships].sort(
    (a, b) => (ROLE_WEIGHT[a.role] ?? 99) - (ROLE_WEIGHT[b.role] ?? 99),
  );

  for (const membership of sortedMemberships) {
    if (!membership.person_id) continue;
    const person = activePeopleById.get(membership.person_id);
    if (!person) continue;

    if (!candidateByPersonId.has(membership.person_id)) {
      candidateByPersonId.set(membership.person_id, {
        personId: membership.person_id,
        fullName: person.full_name,
        role: membership.role,
      });
    }
  }

  for (const caregiver of input.approvedCaregivers) {
    if (caregiver.status !== "approved" || !caregiver.person_id) continue;
    const person = activePeopleById.get(caregiver.person_id);
    if (!person) continue;

    if (!candidateByPersonId.has(caregiver.person_id)) {
      candidateByPersonId.set(caregiver.person_id, {
        personId: caregiver.person_id,
        fullName: person.full_name,
        role: "caregiver",
      });
    }
  }

  const candidates = Array.from(candidateByPersonId.values()).sort((a, b) =>
    a.fullName.localeCompare(b.fullName, "pt-BR"),
  );

  return { candidates, namesByPersonId };
}

interface QueryLikeClient {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: unknown) => {
        eq: (col: string, val: unknown) => PromiseLike<{ data: unknown; error: unknown }>;
        in: (col: string, vals: unknown[]) => {
          neq: (col: string, val: unknown) => PromiseLike<{ data: unknown; error: unknown }>;
        };
      };
    };
  };
}

/**
 * Carrega opções elegíveis para responsável de acolhimento/próximo passo,
 * incluindo membros de liderança ativos e cuidadores aprovados da igreja.
 */
export async function loadEligibleResponsibleCandidates(
  client: unknown,
  churchId: string,
  memberships: MembershipCandidateRow[],
): Promise<{
  candidates: ResponsibleCandidate[];
  namesByPersonId: Map<string, string>;
}> {
  const typedClient = client as QueryLikeClient;

  let approvedCaregivers: ApprovedCaregiverCandidateRow[] = [];
  try {
    const cgRes = await typedClient
      .from("caregiver_profiles")
      .select("id, person_id, status")
      .eq("church_id", churchId)
      .eq("status", "approved");

    if (!cgRes.error && Array.isArray(cgRes.data)) {
      approvedCaregivers = cgRes.data as ApprovedCaregiverCandidateRow[];
    }
  } catch {
    approvedCaregivers = [];
  }

  const candidatePersonIds = Array.from(
    new Set(
      [
        ...memberships.map((m) => m.person_id),
        ...approvedCaregivers.map((c) => c.person_id),
      ].filter(Boolean) as string[],
    ),
  );

  let people: EligiblePersonRow[] = [];
  if (candidatePersonIds.length > 0) {
    try {
      const peopleRes = await typedClient
        .from("people")
        .select("id, full_name, preferred_name, situation")
        .eq("church_id", churchId)
        .in("id", candidatePersonIds)
        .neq("situation", "archived");

      if (!peopleRes.error && Array.isArray(peopleRes.data)) {
        people = peopleRes.data as EligiblePersonRow[];
      }
    } catch {
      people = [];
    }
  }

  return buildEligibleResponsibleCandidates({
    memberships,
    approvedCaregivers,
    people,
  });
}
