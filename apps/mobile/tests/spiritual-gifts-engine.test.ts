import assert from 'node:assert/strict';
import test from 'node:test';
import { GIFTS, QUESTIONS } from '../src/constants/giftsData.js';
import { GiftAnswer, LikertScore } from '../src/types/gifts.js';
import { calculateSpiritualGifts } from '../src/utils/giftsCalculator.js';

test('Mobile Teste de Dons: 1. Valida estrutura canônica de 90 perguntas e 18 dons', () => {
  assert.equal(GIFTS.length, 18, 'Devem existir exatamente 18 dons espirituais');
  assert.equal(QUESTIONS.length, 90, 'Devem existir exatamente 90 perguntas');

  // Cada dom deve possuir exatamente 5 perguntas mapeadas
  const countByGift: Record<string, number> = {};
  for (const q of QUESTIONS) {
    countByGift[q.giftId] = (countByGift[q.giftId] || 0) + 1;
  }

  for (const gift of GIFTS) {
    assert.equal(
      countByGift[gift.id],
      5,
      `O dom ${gift.id} deve ter exatamente 5 perguntas associadas`
    );
  }
});

test('Mobile Teste de Dons: 2. Calcula pontuações, percentual e ordena maiores dons na escala canônica 0 a 3', () => {
  // Simulando respostas onde 'pastoreio' recebe nota máxima 3 e 'ensino' recebe nota 2 em todas as perguntas
  const answers: GiftAnswer[] = QUESTIONS.map((q) => {
    let score: LikertScore = 0;
    if (q.giftId === 'pastoreio') score = 3;
    if (q.giftId === 'ensino') score = 2;
    return { questionId: q.id, score };
  });

  const result = calculateSpiritualGifts(answers, 'person-123', 'church-abc');

  assert.equal(result.scores.length, 18);
  assert.equal(result.topGifts.length, 3);

  // Primeiro dom deve ser pastoreio com 15 pontos (5 * 3) e 100%
  const first = result.topGifts[0];
  assert.equal(first.id, 'pastoreio');
  assert.equal(first.score, 15);
  assert.equal(first.percentage, 100);

  // Segundo dom deve ser ensino com 10 pontos (5 * 2) e 67%
  const second = result.topGifts[1];
  assert.equal(second.id, 'ensino');
  assert.equal(second.score, 10);
  assert.equal(second.percentage, 67);

  // Ministérios recomendados devem conter sugestões desses dons
  assert.ok(result.recommendedMinistries.length > 0);
});

test('Mobile Teste de Dons: 3. Clampa valores de pontuação fora do intervalo canônico [0, 3]', () => {
  const answers: GiftAnswer[] = [
    { questionId: 1, score: 99 as any }, // Excede máximo -> deve virar 3
    { questionId: 19, score: -10 as any }, // Menor que 0 -> deve virar 0
  ];

  const result = calculateSpiritualGifts(answers, 'person-123', 'church-abc');
  const pastoreioScore = result.scores.find((s) => s.id === 'pastoreio');
  assert.equal(pastoreioScore?.score, 3);
});
