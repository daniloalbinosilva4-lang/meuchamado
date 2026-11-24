import type { DisciplerOption } from "@/types/discipleship";

export interface DisciplerMembershipRow {
  id: string;
  person_id: string | null;
  role: string;
}

export interface DisciplerLifeRow {
  leader_person_id: string | null;
  co_leader_person_id: string | null;
}

export interface DisciplerCaregiverRow {
  person_id: string;
  status: string;
}

export interface DisciplerPersonRow {
  id: string;
  full_name: string;
  preferred_name?: string | null;
  situation?: string | null;
}

const DISCIPLER_ROLE_WEIGHT: Record<string, number> = {
  owner: 1,
  administrator: 2,
  pastor: 3,
  leader: 4,
  discipler: 5,
  cell_leader: 6,
  life_leader: 7,
  caregiver: 8,
};

const DISCIPLER_ROLE_LABELS: Record<string, string> = {
  owner: "Proprietário",
  administrator: "Administrador",
  pastor: "Pastor",
  leader: "Líder",
  discipler: "Discipulador",
  cell_leader: "Líder de Life",
  life_leader: "Líder de Life",
  caregiver: "Cuidador Aprovado",
};

export function getDisciplerRoleLabel(role: string): string {
  return DISCIPLER_ROLE_LABELS[role] ?? role;
}

/**
 * Combina membros internos elegíveis, líderes/auxiliares de Life ativos e
 * cuidadores aprovados da mesma igreja sem duplicidade por personId.
 * Nota: quando um candidato não possui membershipId de liderança, usa personId
 * como identificador aceito pela RPC assign_journey_responsible (202611210005).
 */
export function buildEligibleDisciplerOptions(input: {
  memberships: DisciplerMembershipRow[];
  lifes: DisciplerLifeRow[];
  approvedCaregivers: DisciplerCaregiverRow[];
  people: DisciplerPersonRow[];
}): {
  options: DisciplerOption[];
  optionByPersonId: Map<string, DisciplerOption>;
} {
  const peopleById = new Map<string, DisciplerPersonRow>();
  for (const person of input.people) {
    if (person.situation === "archived") continue;
    peopleById.set(person.id, person);
  }

  const optionByPersonId = new Map<string, DisciplerOption>();

  const sortedMemberships = [...input.memberships].sort(
    (a, b) => (DISCIPLER_ROLE_WEIGHT[a.role] ?? 99) - (DISCIPLER_ROLE_WEIGHT[b.role] ?? 99),
  );

  for (const membership of sortedMemberships) {
    if (!membership.person_id) continue;
    const person = peopleById.get(membership.person_id);
    if (!person) continue;

    if (!optionByPersonId.has(membership.person_id)) {
      optionByPersonId.set(membership.person_id, {
        membershipId: membership.id,
        personId: membership.person_id,
        fullName: person.preferred_name?.trim() || person.full_name,
        role: membership.role,
      });
    }
  }

  for (const life of input.lifes) {
    for (const candidatePersonId of [life.leader_person_id, life.co_leader_person_id]) {
      if (!candidatePersonId) continue;
      const person = peopleById.get(candidatePersonId);
      if (!person) continue;

      if (!optionByPersonId.has(candidatePersonId)) {
        optionByPersonId.set(candidatePersonId, {
          membershipId: candidatePersonId,
          personId: candidatePersonId,
          fullName: person.preferred_name?.trim() || person.full_name,
          role: "life_leader",
          isSuggestedLifeLeader: true,
        });
      }
    }
  }

  for (const caregiver of input.approvedCaregivers) {
    if (caregiver.status !== "approved" || !caregiver.person_id) continue;
    const person = peopleById.get(caregiver.person_id);
    if (!person) continue;

    if (!optionByPersonId.has(caregiver.person_id)) {
      optionByPersonId.set(caregiver.person_id, {
        membershipId: caregiver.person_id,
        personId: caregiver.person_id,
        fullName: person.preferred_name?.trim() || person.full_name,
        role: "caregiver",
      });
    }
  }

  const options = Array.from(optionByPersonId.values()).sort((a, b) => {
    const roleDiff = (DISCIPLER_ROLE_WEIGHT[a.role] ?? 99) - (DISCIPLER_ROLE_WEIGHT[b.role] ?? 99);
    if (roleDiff !== 0) return roleDiff;
    return a.fullName.localeCompare(b.fullName, "pt-BR");
  });

  return { options, optionByPersonId };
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

export async function loadEligibleDisciplerOptions(
  client: unknown,
  churchId: string,
  memberships: DisciplerMembershipRow[],
): Promise<{
  options: DisciplerOption[];
  optionByPersonId: Map<string, DisciplerOption>;
}> {
  const typedClient = client as QueryLikeClient;

  let lifes: DisciplerLifeRow[] = [];
  let approvedCaregivers: DisciplerCaregiverRow[] = [];

  try {
    const [lifesRes, caregiversRes] = await Promise.all([
      typedClient
        .from("lifes")
        .select("leader_person_id, co_leader_person_id")
        .eq("church_id", churchId)
        .eq("is_active", true),
      typedClient
        .from("caregiver_profiles")
        .select("person_id, status")
        .eq("church_id", churchId)
        .eq("status", "approved"),
    ]);

    if (!lifesRes.error && Array.isArray(lifesRes.data)) {
      lifes = lifesRes.data as DisciplerLifeRow[];
    }
    if (!caregiversRes.error && Array.isArray(caregiversRes.data)) {
      approvedCaregivers = caregiversRes.data as DisciplerCaregiverRow[];
    }
  } catch {
    lifes = [];
    approvedCaregivers = [];
  }

  const candidateIds = Array.from(
    new Set(
      [
        ...memberships.map((m) => m.person_id),
        ...lifes.flatMap((l) => [l.leader_person_id, l.co_leader_person_id]),
        ...approvedCaregivers.map((c) => c.person_id),
      ].filter(Boolean) as string[],
    ),
  );

  let people: DisciplerPersonRow[] = [];
  if (candidateIds.length > 0) {
    try {
      const peopleRes = await typedClient
        .from("people")
        .select("id, full_name, preferred_name, situation")
        .eq("church_id", churchId)
        .in("id", candidateIds)
        .neq("situation", "archived");

      if (!peopleRes.error && Array.isArray(peopleRes.data)) {
        people = peopleRes.data as DisciplerPersonRow[];
      }
    } catch {
      people = [];
    }
  }

  return buildEligibleDisciplerOptions({
    memberships,
    lifes,
    approvedCaregivers,
    people,
  });
}
