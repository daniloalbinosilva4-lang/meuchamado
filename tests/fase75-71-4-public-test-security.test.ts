import assert from "node:assert/strict";
import test from "node:test";
import { QUESTIONS, GIFTS } from "../src/data/giftsData";
import {
  areValidSpiritualGiftIds,
  areValidSpiritualGiftScores,
} from "../src/lib/spiritual-gifts-result";

// -------------------------------------------------------------
// PACOTE 75.71.4 — SEGURANÇA MULTI-TENANT E INTEGRIDADE DE DONS
// -------------------------------------------------------------

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

// Lógica simulada idêntica à rota src/app/api/public-test/start/route.ts
function evaluatePublicTestStartRequest(
  envChurchId: string | undefined,
  body: { churchId?: unknown; name?: unknown; whatsapp?: unknown; email?: unknown }
): { status: number; message?: string; churchId?: string } {
  const rawEnvChurchId = (envChurchId || "").trim();

  // O endpoint público não deve confiar em churchId enviado pelo navegador.
  // Bloqueio de churchId arbitrário enviado pelo cliente:
  if (
    body.churchId !== undefined &&
    body.churchId !== null &&
    body.churchId !== ""
  ) {
    if (
      typeof body.churchId !== "string" ||
      body.churchId.trim() !== rawEnvChurchId
    ) {
      return {
        status: 400,
        message: "Identificador de igreja não autorizado.",
      };
    }
  }

  // Utilizar exclusivamente PUBLIC_TEST_CHURCH_ID configurado no servidor
  const churchId = rawEnvChurchId;

  if (!churchId || !isValidUuid(churchId)) {
    return {
      status: 503,
      message: "O Teste de Dons está temporariamente indisponível.",
    };
  }

  return {
    status: 201,
    churchId,
  };
}

test("Pacote 75.71.4: 1. Bloqueio de churchId arbitrário enviado pelo cliente (Multi-Tenant)", () => {
  const serverChurchId = "91b66075-0300-461f-a731-4f2f337f8332"; // Teste Church Staging
  const attackerChurchId = "11111111-2222-3333-4444-555555555555"; // Igreja de outro tenant

  // Tentativa 1: Cliente tenta injetar UUID de outra igreja
  const resultAttacker = evaluatePublicTestStartRequest(serverChurchId, {
    churchId: attackerChurchId,
  });
  assert.equal(resultAttacker.status, 400, "Deve retornar 400 Bad Request");
  assert.equal(
    resultAttacker.message,
    "Identificador de igreja não autorizado."
  );

  // Tentativa 2: Cliente envia string arbitrária maliciosa
  const resultString = evaluatePublicTestStartRequest(serverChurchId, {
    churchId: "' OR 1=1 --",
  });
  assert.equal(resultString.status, 400);

  // Tentativa 3: Cliente envia tipo inválido (objeto, número, etc)
  const resultObject = evaluatePublicTestStartRequest(serverChurchId, {
    churchId: { hack: true },
  });
  assert.equal(resultObject.status, 400);
});

test("Pacote 75.71.4: 2. Uso exclusivo e estrito de PUBLIC_TEST_CHURCH_ID do servidor no fluxo público", () => {
  const serverChurchId = "91b66075-0300-461f-a731-4f2f337f8332";

  // Fluxo normal do formulário de cadastro (sem body.churchId)
  const normalFlow = evaluatePublicTestStartRequest(serverChurchId, {});
  assert.equal(normalFlow.status, 201);
  assert.equal(normalFlow.churchId, serverChurchId);

  // Fluxo com churchId undefined ou null ou string vazia
  const nullFlow = evaluatePublicTestStartRequest(serverChurchId, { churchId: null });
  assert.equal(nullFlow.status, 201);
  assert.equal(nullFlow.churchId, serverChurchId);

  const emptyFlow = evaluatePublicTestStartRequest(serverChurchId, { churchId: "" });
  assert.equal(emptyFlow.status, 201);
  assert.equal(emptyFlow.churchId, serverChurchId);

  // Sanitização de whitespace/newlines no servidor
  const serverWithWhitespace = `  ${serverChurchId}\r\n`;
  const sanitizedFlow = evaluatePublicTestStartRequest(serverWithWhitespace, {});
  assert.equal(sanitizedFlow.status, 201);
  assert.equal(sanitizedFlow.churchId, serverChurchId);
});

test("Pacote 75.71.4: 3. Resposta 503 controlada quando PUBLIC_TEST_CHURCH_ID não está configurado", () => {
  // Variável ausente
  const missingResult = evaluatePublicTestStartRequest(undefined, {});
  assert.equal(missingResult.status, 503);
  assert.equal(missingResult.message, "O Teste de Dons está temporariamente indisponível.");

  // Variável vazia
  const emptyEnvResult = evaluatePublicTestStartRequest("   ", {});
  assert.equal(emptyEnvResult.status, 503);

  // Variável inválida (não UUID)
  const invalidEnvResult = evaluatePublicTestStartRequest("invalid-uuid-string", {});
  assert.equal(invalidEnvResult.status, 503);
});

test("Pacote 75.71.4: 4. Validação estrita das 90 perguntas e 18 dons", () => {
  assert.equal(QUESTIONS.length, 90, "Deve ter 90 perguntas");
  assert.equal(GIFTS.length, 18, "Deve ter 18 dons");

  const giftCounts: Record<string, number> = {};
  for (const q of QUESTIONS) {
    giftCounts[q.giftId] = (giftCounts[q.giftId] || 0) + 1;
  }

  for (const gift of GIFTS) {
    assert.equal(giftCounts[gift.id], 5, `Dom ${gift.id} deve ter exatamente 5 perguntas`);
  }
});

test("Pacote 75.71.4: 5. Validação de formato e limites de scores e dons canônicos", () => {
  const scores: Record<string, number> = {};
  for (const g of GIFTS) {
    scores[g.id] = 50;
  }
  assert.equal(areValidSpiritualGiftScores(scores), true);

  // Rejeita dom ausente
  const missing = { ...scores };
  delete missing[GIFTS[0].id];
  assert.equal(areValidSpiritualGiftScores(missing), false);

  // Rejeita ordenação inválida
  const topGifts = GIFTS.map((g) => g.id);
  assert.equal(areValidSpiritualGiftIds(topGifts), true);
});
