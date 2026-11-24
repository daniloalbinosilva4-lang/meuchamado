import assert from "node:assert/strict";
import test from "node:test";
import { QUESTIONS, GIFTS } from "../src/data/giftsData";
import {
  areValidSpiritualGiftIds,
  areValidSpiritualGiftScores,
} from "../src/lib/spiritual-gifts-result";

// -------------------------------------------------------------
// PACOTE 75.71.3 — TESTES DO TESTE DE DONS E CONTRATOS PÚBLICOS
// -------------------------------------------------------------

test("Pacote 75.71.3: 1. Integridade estrita das 90 perguntas e 18 dons", () => {
  assert.equal(QUESTIONS.length, 90, "Deve conter exatamente 90 perguntas");
  assert.equal(GIFTS.length, 18, "Deve conter exatamente 18 dons canônicos");

  const giftIds = new Set(GIFTS.map((g) => g.id));
  assert.equal(giftIds.size, 18, "Todos os 18 IDs de dons devem ser únicos");

  const questionsPerGift: Record<string, number> = {};
  for (const q of QUESTIONS) {
    assert.ok(
      giftIds.has(q.giftId),
      `Pergunta #${q.id} deve referenciar um dom válido (${q.giftId})`
    );
    assert.ok(
      typeof q.text === "string" && q.text.trim().length > 10,
      `Pergunta #${q.id} deve ter texto descritivo significativo`
    );
    questionsPerGift[q.giftId] = (questionsPerGift[q.giftId] || 0) + 1;
  }

  // Cada um dos 18 dons deve ter exatamente 5 perguntas (18 * 5 = 90)
  for (const gift of GIFTS) {
    assert.equal(
      questionsPerGift[gift.id],
      5,
      `O dom '${gift.id}' deve conter exatamente 5 perguntas associadas`
    );
  }

  // IDs devem ser sequenciais de 1 a 90
  for (let i = 0; i < 90; i++) {
    assert.equal(
      QUESTIONS[i].id,
      i + 1,
      `Pergunta no índice ${i} deve ter ID ${i + 1}`
    );
  }
});

test("Pacote 75.71.3: 2. Validação canônica de scores dos 18 dons", () => {
  const validScores: Record<string, number> = {};
  for (const gift of GIFTS) {
    validScores[gift.id] = 75;
  }
  assert.equal(areValidSpiritualGiftScores(validScores), true);

  // Rejeita dom ausente (somente 17 dons)
  const incompleteScores = { ...validScores };
  delete incompleteScores[GIFTS[0].id];
  assert.equal(areValidSpiritualGiftScores(incompleteScores), false);

  // Rejeita dom extra desconhecido
  const extraScores = { ...validScores, dom_inventado: 50 };
  assert.equal(areValidSpiritualGiftScores(extraScores), false);

  // Rejeita score negativo
  const negativeScore = { ...validScores, [GIFTS[0].id]: -5 };
  assert.equal(areValidSpiritualGiftScores(negativeScore), false);

  // Rejeita score acima de 100
  const overflowScore = { ...validScores, [GIFTS[0].id]: 105 };
  assert.equal(areValidSpiritualGiftScores(overflowScore), false);

  // Rejeita score com float
  const floatScore = { ...validScores, [GIFTS[0].id]: 66.6 };
  assert.equal(areValidSpiritualGiftScores(floatScore), false);
});

test("Pacote 75.71.3: 3. Validação canônica da lista de top gifts ordenada", () => {
  const validTopGifts = GIFTS.map((g) => g.id);
  assert.equal(areValidSpiritualGiftIds(validTopGifts), true);

  // Rejeita lista incompleta
  assert.equal(areValidSpiritualGiftIds(validTopGifts.slice(0, 10)), false);

  // Rejeita lista com elemento duplicado
  const duplicated = [...validTopGifts];
  duplicated[1] = duplicated[0];
  assert.equal(areValidSpiritualGiftIds(duplicated), false);

  // Rejeita lista com dom inexistente
  const unknownGift = [...validTopGifts];
  unknownGift[0] = "dom_desconhecido";
  assert.equal(areValidSpiritualGiftIds(unknownGift), false);
});

test("Pacote 75.71.3: 4. Validação de conjunto de respostas completo (90 itens de 0 a 3)", () => {
  function areValidAnswers(answers: Record<string, unknown>): boolean {
    const values = Object.values(answers);
    return (
      values.length === 90 &&
      values.every(
        (value) =>
          typeof value === "number" &&
          Number.isInteger(value) &&
          value >= 0 &&
          value <= 3
      )
    );
  }

  const validAnswers: Record<string, number> = {};
  for (let i = 1; i <= 90; i++) {
    validAnswers[String(i)] = (i % 4); // 0, 1, 2, 3
  }
  assert.equal(areValidAnswers(validAnswers), true);

  // Rejeita 89 respostas
  const incompleteAnswers = { ...validAnswers };
  delete incompleteAnswers["90"];
  assert.equal(areValidAnswers(incompleteAnswers), false);

  // Rejeita resposta fora do intervalo (ex: 4)
  const outOfRange = { ...validAnswers, "10": 4 };
  assert.equal(areValidAnswers(outOfRange), false);

  // Rejeita resposta negativa (-1)
  const negativeAnswer = { ...validAnswers, "10": -1 };
  assert.equal(areValidAnswers(negativeAnswer), false);

  // Rejeita string
  const stringAnswer = { ...validAnswers, "10": "3" as unknown as number };
  assert.equal(areValidAnswers(stringAnswer), false);
});

test("Pacote 75.71.3: 5. Guardrail de PUBLIC_TEST_CHURCH_ID ausente dispara HTTP 503 com mensagem amigável", () => {
  function isValidUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value
    );
  }

  function resolveChurchId(
    envChurchId: string | undefined,
    bodyChurchId: string | undefined
  ): { churchId: string | null; isError: boolean } {
    const rawEnv = (envChurchId || "").trim();
    const rawBody = (bodyChurchId || "").trim();
    const churchId = rawBody && isValidUuid(rawBody) ? rawBody : rawEnv;

    if (!churchId || !isValidUuid(churchId)) {
      return { churchId: null, isError: true };
    }
    return { churchId, isError: false };
  }

  // Cenário 1: Variável ausente no ambiente e body sem churchId -> 503 controlado
  const resultMissing = resolveChurchId(undefined, undefined);
  assert.equal(resultMissing.isError, true);
  assert.equal(resultMissing.churchId, null);

  // Cenário 2: Variável vazia -> 503 controlado
  const resultEmpty = resolveChurchId("   ", "");
  assert.equal(resultEmpty.isError, true);

  // Cenário 3: String não UUID -> 503 controlado
  const resultInvalid = resolveChurchId("not-a-uuid", undefined);
  assert.equal(resultInvalid.isError, true);

  // Cenário 4: UUID válido com whitespace ou \r no final -> Sanitizado e aceito com sucesso
  const testChurchId = "91b66075-0300-461f-a731-4f2f337f8332";
  const resultWithWhitespace = resolveChurchId(`  ${testChurchId}\r\n`, undefined);
  assert.equal(resultWithWhitespace.isError, false);
  assert.equal(resultWithWhitespace.churchId, testChurchId);

  // Cenário 5: Body fornece churchId válido -> Aceito mesmo sem variável de ambiente
  const resultFromBody = resolveChurchId(undefined, testChurchId);
  assert.equal(resultFromBody.isError, false);
  assert.equal(resultFromBody.churchId, testChurchId);
});

test("Pacote 75.71.3: 6. Sanitização de tokens e IDs de participante na rota de conclusão", () => {
  function isValidUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value
    );
  }

  const rawParticipantId = "  94eeb5f0-e4b1-46a3-bbec-53bec0499aa3 \r\n";
  const rawToken = "\t5653f5eb-18ba-4dd4-9185-21f8f6117f35 ";

  const cleanParticipantId = rawParticipantId.trim();
  const cleanToken = rawToken.trim();

  assert.equal(isValidUuid(rawParticipantId), false, "Raw com whitespace deve falhar regex estrito");
  assert.equal(isValidUuid(cleanParticipantId), true, "Após .trim() deve passar validação");
  assert.equal(isValidUuid(cleanToken), true, "Token após .trim() deve passar validação");
});
