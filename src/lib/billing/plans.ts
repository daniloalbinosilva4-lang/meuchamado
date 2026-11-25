/**
 * MEU CHAMADO — REGRAS COMERCIAIS DE MONETIZAÇÃO (FAIXAS POR PESSOAS ENGAJADAS)
 *
 * Contagem canônica: COUNT(DISTINCT person_id) ativo em Pequeno Grupo (lifes),
 * Ministério (ministry_memberships) ou Departamento dentro da mesma igreja (church_id).
 */

export type BillingPlanTierCode =
  | "tier_100"
  | "tier_500"
  | "tier_2000"
  | "enterprise_custom";

export interface BillingPlanTier {
  code: BillingPlanTierCode;
  name: string;
  minEngagedPeople: number;
  maxEngagedPeople: number | null;
  monthlyPriceCents: number | null;
  currency: "BRL";
  isCustomQuote: boolean;
  sortOrder: number;
}

export const DEFAULT_BILLING_PLAN_TIERS: readonly BillingPlanTier[] = [
  {
    code: "tier_100",
    name: "Até 100 pessoas engajadas",
    minEngagedPeople: 0,
    maxEngagedPeople: 100,
    monthlyPriceCents: 7990,
    currency: "BRL",
    isCustomQuote: false,
    sortOrder: 1,
  },
  {
    code: "tier_500",
    name: "101 a 500 pessoas engajadas",
    minEngagedPeople: 101,
    maxEngagedPeople: 500,
    monthlyPriceCents: 9990,
    currency: "BRL",
    isCustomQuote: false,
    sortOrder: 2,
  },
  {
    code: "tier_2000",
    name: "501 a 2.000 pessoas engajadas",
    minEngagedPeople: 501,
    maxEngagedPeople: 2000,
    monthlyPriceCents: 13990,
    currency: "BRL",
    isCustomQuote: false,
    sortOrder: 3,
  },
  {
    code: "enterprise_custom",
    name: "Acima de 2.000 pessoas engajadas",
    minEngagedPeople: 2001,
    maxEngagedPeople: null,
    monthlyPriceCents: null,
    currency: "BRL",
    isCustomQuote: true,
    sortOrder: 4,
  },
] as const;

export interface ResolvedBillingPlan {
  engagedPeopleCount: number;
  tier: BillingPlanTier;
  effectiveMonthlyPriceCents: number | null;
  requiresCustomQuote: boolean;
  formattedMonthlyPrice: string;
}

export interface ResolveBillingPlanOptions {
  tiers?: readonly BillingPlanTier[];
  customMonthlyPriceCents?: number | null;
}

export function formatBrlCents(cents: number): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const reais = (safeCents / 100).toFixed(2).replace(".", ",");
  const [intPart, decPart] = reais.split(",");
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${formattedInt},${decPart}`;
}

export function resolveBillingPlanTier(
  engagedPeopleCount: number,
  options: ResolveBillingPlanOptions = {},
): ResolvedBillingPlan {
  if (!Number.isInteger(engagedPeopleCount) || engagedPeopleCount < 0) {
    throw new RangeError(
      "A contagem de pessoas engajadas deve ser um inteiro maior ou igual a zero.",
    );
  }

  const tiers = [...(options.tiers ?? DEFAULT_BILLING_PLAN_TIERS)].sort(
    (a, b) => a.minEngagedPeople - b.minEngagedPeople,
  );

  if (tiers.length === 0) {
    throw new Error("Catálogo de faixas de assinatura não pode ser vazio.");
  }

  const matchedTier =
    tiers.find(
      (tier) =>
        engagedPeopleCount >= tier.minEngagedPeople &&
        (tier.maxEngagedPeople === null ||
          engagedPeopleCount <= tier.maxEngagedPeople),
    ) ?? tiers[tiers.length - 1];

  const hasValidCustomPrice =
    typeof options.customMonthlyPriceCents === "number" &&
    Number.isInteger(options.customMonthlyPriceCents) &&
    options.customMonthlyPriceCents > 0;

  const effectiveMonthlyPriceCents = matchedTier.isCustomQuote
    ? hasValidCustomPrice
      ? options.customMonthlyPriceCents!
      : matchedTier.monthlyPriceCents
    : matchedTier.monthlyPriceCents;

  const requiresCustomQuote =
    matchedTier.isCustomQuote && effectiveMonthlyPriceCents === null;

  return {
    engagedPeopleCount,
    tier: matchedTier,
    effectiveMonthlyPriceCents,
    requiresCustomQuote,
    formattedMonthlyPrice:
      effectiveMonthlyPriceCents !== null
        ? `${formatBrlCents(effectiveMonthlyPriceCents)}/mês`
        : "Sob consulta",
  };
}

export interface EngagedPersonDirectoryEntry {
  id: string;
  churchId: string;
  situation: string;
}

export interface EngagedLifeRecord {
  id: string;
  churchId: string;
  isActive: boolean;
  leaderPersonId?: string | null;
  secondaryLeaderPersonId?: string | null;
  coLeaderPersonId?: string | null;
}

export interface EngagedLifeMemberRecord {
  lifeId: string;
  personId: string;
}

export interface EngagedMinistryRecord {
  id: string;
  churchId: string;
  isActive: boolean;
}

export interface EngagedMinistryMembershipRecord {
  churchId: string;
  ministryId: string;
  personId: string;
  status: string;
}

export interface EngagedDepartmentMembershipRecord {
  churchId: string;
  personId: string;
  isActive: boolean;
}

export interface EngagedPeopleCalculationInput {
  churchId: string;
  people: readonly EngagedPersonDirectoryEntry[];
  lifes?: readonly EngagedLifeRecord[];
  lifeMembers?: readonly EngagedLifeMemberRecord[];
  ministries?: readonly EngagedMinistryRecord[];
  ministryMemberships?: readonly EngagedMinistryMembershipRecord[];
  departmentMemberships?: readonly EngagedDepartmentMembershipRecord[];
}

export interface EngagedPeopleBreakdown {
  totalDistinct: number;
  distinctPersonIds: string[];
  fromLifesCount: number;
  fromMinistriesCount: number;
  fromDepartmentsCount: number;
}

const EXCLUDED_SITUATIONS = new Set(["inactive", "archived"]);

/**
 * Calcula COUNT(DISTINCT person_id) ativo em Pequenos Grupos, Ministérios e Departamentos
 * estritamente isolado por churchId.
 */
export function calculateEngagedPeopleCount(
  input: EngagedPeopleCalculationInput,
): EngagedPeopleBreakdown {
  const activePeopleIds = new Set<string>();
  for (const person of input.people) {
    if (
      person.churchId === input.churchId &&
      person.id &&
      !EXCLUDED_SITUATIONS.has(person.situation)
    ) {
      activePeopleIds.add(person.id);
    }
  }

  const activeLifeIds = new Set<string>();
  const lifePeople = new Set<string>();

  for (const life of input.lifes ?? []) {
    if (life.churchId !== input.churchId || !life.isActive) continue;
    activeLifeIds.add(life.id);

    for (const leaderId of [
      life.leaderPersonId,
      life.secondaryLeaderPersonId,
      life.coLeaderPersonId,
    ]) {
      if (leaderId && activePeopleIds.has(leaderId)) {
        lifePeople.add(leaderId);
      }
    }
  }

  for (const member of input.lifeMembers ?? []) {
    if (
      activeLifeIds.has(member.lifeId) &&
      activePeopleIds.has(member.personId)
    ) {
      lifePeople.add(member.personId);
    }
  }

  const activeMinistryIds = new Set<string>();
  for (const ministry of input.ministries ?? []) {
    if (ministry.churchId === input.churchId && ministry.isActive) {
      activeMinistryIds.add(ministry.id);
    }
  }

  const ministryPeople = new Set<string>();
  for (const membership of input.ministryMemberships ?? []) {
    if (
      membership.churchId === input.churchId &&
      membership.status === "active" &&
      activeMinistryIds.has(membership.ministryId) &&
      activePeopleIds.has(membership.personId)
    ) {
      ministryPeople.add(membership.personId);
    }
  }

  const departmentPeople = new Set<string>();
  for (const deptMember of input.departmentMemberships ?? []) {
    if (
      deptMember.churchId === input.churchId &&
      deptMember.isActive &&
      activePeopleIds.has(deptMember.personId)
    ) {
      departmentPeople.add(deptMember.personId);
    }
  }

  const allDistinct = new Set<string>([
    ...lifePeople,
    ...ministryPeople,
    ...departmentPeople,
  ]);

  return {
    totalDistinct: allDistinct.size,
    distinctPersonIds: Array.from(allDistinct),
    fromLifesCount: lifePeople.size,
    fromMinistriesCount: ministryPeople.size,
    fromDepartmentsCount: departmentPeople.size,
  };
}
