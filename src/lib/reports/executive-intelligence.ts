/**
 * Fases 12 & 13 — BI Executivo e Motor Determinístico de Inteligência Ministerial
 * (Zero IA opaca; 100% baseado em registros reais de people, lifes, person_journeys,
 * ministry_memberships e resultados concluídos do Teste de Dons Espirituais).
 */

export interface ExecutiveBiMetrics {
  totalVisitorsRecorded: number;
  visitorsConvertedToMembers: number;
  visitorRetentionRatePercent: number;
  visitorsInLifeCount: number;
  visitorsInDiscipleshipCount: number;
  lifeToDiscipleshipConversionPercent: number;
  activeVolunteersCount: number;
  ministryEngagementPercent: number;
}

export interface DeterministicGiftRecommendation {
  personId: string;
  personName: string;
  topGifts: string[];
  currentStageName: string;
  suggestedMinistryId: string | null;
  suggestedMinistryName: string;
  rationale: string;
}

const GIFT_MINISTRY_KEYWORDS: Array<{
  giftKeywords: string[];
  ministryKeywords: string[];
  label: string;
}> = [
  {
    giftKeywords: ["hospitalidade", "acolhimento", "ajuda", "socorro", "serviço", "diaconia"],
    ministryKeywords: ["atmosfera", "balcão", "recepção", "integração", "consolidação"],
    label: "Afinidade com acolhimento e recepção",
  },
  {
    giftKeywords: ["misericórdia", "compaixão", "generosidade", "assistência"],
    ministryKeywords: ["amor em ação", "social", "cuidado", "kids"],
    label: "Afinidade com cuidado e ação social",
  },
  {
    giftKeywords: ["intercessão", "oração", "profecia", "discernimento"],
    ministryKeywords: ["prayer", "oração", "intercessão"],
    label: "Afinidade com intercessão e oração",
  },
  {
    giftKeywords: ["ensino", "sabedoria", "conhecimento", "pastoreio", "exortação"],
    ministryKeywords: ["kids", "consolidação", "diflen", "woman", "ensino"],
    label: "Afinidade com ensino e consolidação",
  },
  {
    giftKeywords: ["liderança", "administração", "governo", "fé"],
    ministryKeywords: ["c2b", "consolidação", "diflen", "produção", "balcão"],
    label: "Afinidade com liderança e organização",
  },
  {
    giftKeywords: ["louvor", "música", "adoração", "arte", "criatividade"],
    ministryKeywords: ["louvor", "music", "mídia", "técnica", "produção"],
    label: "Afinidade com louvor, mídia ou produção",
  },
];

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function calculateExecutiveBiMetrics(input: {
  people: Array<{ id: string; situation: string; origin?: string | null }>;
  lifeMemberPersonIds: Set<string>;
  journeys: Array<{ person_id: string; responsible_person_id?: string | null; status: string }>;
  activeMinistryPersonIds: Set<string>;
}): ExecutiveBiMetrics {
  const nonArchived = input.people.filter((p) => p.situation !== "archived");
  const eligibleTotal = nonArchived.length;

  // Pessoas que entraram como visitante ou permanecem como visitante
  const visitorOriginOrSituation = nonArchived.filter(
    (p) =>
      p.situation === "visitor" ||
      (p.origin ?? "").includes("visitor") ||
      (p.origin ?? "").includes("public_spiritual_gifts_test"),
  );

  const convertedFromVisitor = visitorOriginOrSituation.filter(
    (p) => p.situation === "member" || p.situation === "active",
  );

  const journeyByPerson = new Map(input.journeys.map((j) => [j.person_id, j]));

  let visitorsInLifeCount = 0;
  let visitorsInDiscipleshipCount = 0;

  for (const person of visitorOriginOrSituation) {
    if (input.lifeMemberPersonIds.has(person.id)) {
      visitorsInLifeCount++;
    }
    const j = journeyByPerson.get(person.id);
    if (j && j.responsible_person_id) {
      visitorsInDiscipleshipCount++;
    }
  }

  const totalVisitorsRecorded = visitorOriginOrSituation.length;
  const visitorRetentionRatePercent =
    totalVisitorsRecorded > 0
      ? Math.round(
          ((convertedFromVisitor.length + visitorsInLifeCount) /
            Math.max(1, totalVisitorsRecorded)) *
            100,
        )
      : 0;

  const peopleInLifeTotal = Array.from(input.lifeMemberPersonIds).filter((id) =>
    nonArchived.some((p) => p.id === id),
  ).length;
  const peopleInLifeWithDiscipleship = Array.from(input.lifeMemberPersonIds).filter((id) => {
    const j = journeyByPerson.get(id);
    return Boolean(j && j.responsible_person_id);
  }).length;

  const lifeToDiscipleshipConversionPercent =
    peopleInLifeTotal > 0
      ? Math.round((peopleInLifeWithDiscipleship / peopleInLifeTotal) * 100)
      : 0;

  const activeVolunteersCount = Array.from(input.activeMinistryPersonIds).filter((id) =>
    nonArchived.some((p) => p.id === id),
  ).length;

  const ministryEngagementPercent =
    eligibleTotal > 0 ? Math.round((activeVolunteersCount / eligibleTotal) * 100) : 0;

  return {
    totalVisitorsRecorded,
    visitorsConvertedToMembers: convertedFromVisitor.length,
    visitorRetentionRatePercent: Math.min(100, visitorRetentionRatePercent),
    visitorsInLifeCount,
    visitorsInDiscipleshipCount,
    lifeToDiscipleshipConversionPercent,
    activeVolunteersCount,
    ministryEngagementPercent,
  };
}

export function buildMinistryGiftRecommendations(input: {
  people: Array<{ id: string; full_name: string; situation: string }>;
  topGiftsByPersonId: Map<string, string[]>;
  activeMinistryPersonIds: Set<string>;
  ministries: Array<{ id: string; name: string }>;
  currentStageByPersonId: Map<string, string>;
}): DeterministicGiftRecommendation[] {
  if (input.ministries.length === 0) return [];

  const recommendations: DeterministicGiftRecommendation[] = [];

  for (const person of input.people) {
    if (person.situation === "archived") continue;
    if (input.activeMinistryPersonIds.has(person.id)) continue; // já serve em ministério

    const topGifts = input.topGiftsByPersonId.get(person.id) ?? [];
    if (topGifts.length === 0) continue;

    let bestMinistry: { id: string; name: string } | null = null;
    let rationale = "Conexão sugerida pelos dons identificados no Teste de Dons.";

    for (const gift of topGifts) {
      const normalizedGift = normalizeText(gift);
      const rule = GIFT_MINISTRY_KEYWORDS.find((r) =>
        r.giftKeywords.some((kw) => normalizedGift.includes(normalizeText(kw))),
      );
      if (rule) {
        const matchedMinistry = input.ministries.find((m) =>
          rule.ministryKeywords.some((mk) =>
            normalizeText(m.name).includes(normalizeText(mk)),
          ),
        );
        if (matchedMinistry) {
          bestMinistry = matchedMinistry;
          rationale = `${rule.label} (${gift}).`;
          break;
        }
      }
    }

    if (!bestMinistry) {
      bestMinistry = input.ministries[0] ?? null;
      rationale = `Teste de Dons concluído (${topGifts.slice(0, 2).join(", ")}), sem ministério vinculado.`;
    }

    if (bestMinistry) {
      recommendations.push({
        personId: person.id,
        personName: person.full_name,
        topGifts: topGifts.slice(0, 3),
        currentStageName: input.currentStageByPersonId.get(person.id) ?? "Em jornada",
        suggestedMinistryId: bestMinistry.id,
        suggestedMinistryName: bestMinistry.name,
        rationale,
      });
    }
  }

  return recommendations.slice(0, 15);
}
