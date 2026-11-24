import { GIFTS, QUESTIONS } from '../constants/giftsData.js';
import {
  GiftAnswer,
  GiftScoreItem,
  SpiritualGiftCode,
  SpiritualGiftsTestResult,
} from '../types/gifts.js';

const QUESTIONS_MAP = new Map<number, (typeof QUESTIONS)[number]>(
  QUESTIONS.map((q) => [q.id, q])
);

const GIFTS_MAP = new Map<string, (typeof GIFTS)[number]>(
  GIFTS.map((g) => [g.id, g])
);

export function calculateSpiritualGifts(
  answers: GiftAnswer[],
  personId: string,
  churchId: string
): SpiritualGiftsTestResult {
  const scoresByGift: Record<SpiritualGiftCode, number> = {
    pastoreio: 0,
    ensino: 0,
    sabedoria: 0,
    conhecimento: 0,
    exortacao: 0,
    discernimento: 0,
    contribuicao: 0,
    socorro_ajuda: 0,
    misericordia: 0,
    missionario_apostolado: 0,
    evangelismo: 0,
    hospitalidade: 0,
    fe: 0,
    lideranca: 0,
    administracao: 0,
    cura: 0,
    intercessao: 0,
    servico_pratico: 0,
  };

  const maxPointsPerGift = 5 * 3; // 5 questions per gift, max score 3 each = 15

  for (const answer of answers) {
    const question = QUESTIONS_MAP.get(answer.questionId);
    if (!question) continue;

    const giftId = question.giftId as SpiritualGiftCode;
    const clampedScore = Math.max(0, Math.min(3, answer.score));
    scoresByGift[giftId] = (scoresByGift[giftId] || 0) + clampedScore;
  }

  const scoreItems: GiftScoreItem[] = (Object.keys(scoresByGift) as SpiritualGiftCode[]).map((giftId) => {
    const giftDef = GIFTS_MAP.get(giftId);
    const score = scoresByGift[giftId] || 0;
    const percentage = Math.round((score / maxPointsPerGift) * 100);

    return {
      id: giftId,
      name: giftDef?.name || giftId,
      score,
      maxScore: maxPointsPerGift,
      percentage,
      ministrySuggestions: giftDef?.churchMinistries || giftDef?.ministrySuggestions || [],
    };
  });

  // Sort descending by score, deterministic tie-breaking by name
  scoreItems.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.name.localeCompare(b.name);
  });

  const topGifts = scoreItems.slice(0, 3);

  const ministrySet = new Set<string>();
  for (const gift of topGifts) {
    for (const ministry of gift.ministrySuggestions) {
      ministrySet.add(ministry);
    }
  }

  return {
    id: `result_${Date.now()}`,
    personId,
    churchId,
    completedAt: new Date().toISOString(),
    scores: scoreItems,
    topGifts,
    recommendedMinistries: Array.from(ministrySet),
    rawAnswers: Object.fromEntries(answers.map((a) => [`q${a.questionId}`, a.score])),
  };
}
