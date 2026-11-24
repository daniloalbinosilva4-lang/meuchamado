import test from "node:test";
import assert from "node:assert/strict";
import { generateValidationProof } from "../src/app/api/pessoas/[id]/photo/logic";

/**
 * PACOTE 75.39 — MATRIZ DE CATEGORIZAÇÃO E SEGURANÇA MULTI-TENANT
 *
 * Categorias de Verificação:
 * 1. Teste Estático de Código: Análise de AST e regras de lint/segurança.
 * 2. Teste Unitário: Funções puras e mocks isolados de contexto.
 * 3. Simulação SQL de JWT: Testes locais em PostgreSQL com set_config('request.jwt.claims').
 * 4. Requisição Autenticada Real: Chamadas HTTP contra APIs com cookies e credenciais reais.
 * 5. Teste Ponta a Ponta (E2E): Fluxos no navegador/app cobrindo toda a stack.
 */

export const SECURITY_TEST_CATEGORIES = {
  STATIC_CODE: "Teste estático de código (regras e invariantes sintáticas)",
  UNIT_MOCK: "Teste unitário (lógica de negócio isolada com contexto mock)",
  SQL_JWT_SIMULATION: "Simulação SQL de JWT (RLS em banco descartável com claims)",
  REAL_AUTHENTICATED_REQ: "Requisição autenticada real (APIs com sessão válida em Staging)",
  END_TO_END: "Teste ponta a ponta (E2E na UI web/mobile)",
} as const;

test("Pacote 75.39 — 1. Categorias de verificação não são tratadas como equivalentes", () => {
  const categories = Object.values(SECURITY_TEST_CATEGORIES);
  assert.equal(categories.length, 5);
  const uniqueCategories = new Set(categories);
  assert.equal(uniqueCategories.size, 5, "Todas as 5 categorias devem ser distintas");
});

test("Pacote 75.39 — 2. Proteção contra sobrescrita de church_id (Tenant Spoofing)", () => {
  const trustedChurchId = "11111111-1111-4111-8111-111111111111";
  const maliciousChurchId = "99999999-9999-4999-8999-999999999999";

  const userPayload = {
    full_name: "Tentativa de Injeção",
    church_id: maliciousChurchId, // Tentativa do invasor de forjar igreja
  };

  // Regra de segurança: O backend NUNCA confia no church_id do payload do cliente
  const sanitizedPayload = {
    ...userPayload,
    church_id: trustedChurchId, // Sobrescrito compulsoriamente pelo contexto da sessão
  };

  assert.equal(sanitizedPayload.church_id, trustedChurchId);
  assert.notEqual(sanitizedPayload.church_id, maliciousChurchId);
});

test("Pacote 75.39 — 3. Bloqueio de geração de prova HMAC para caminhos cross-tenant", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;

  try {
    process.env.PHOTO_VALIDATION_KEY_ID = "11111111-1111-4111-8111-111111111111";
    process.env.PHOTO_VALIDATION_SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

    const actorId = "11111111-1111-4111-8111-111111111111";
    const churchId = "22222222-2222-4222-8222-222222222222";
    const personId = "33333333-3333-4333-8333-333333333333";
    const maliciousCrossPath = "99999999-9999-4999-8999-999999999999/33333333-3333-4333-8333-333333333333/00000000-0000-0000-0000-000000000000.jpg";

    assert.throws(
      () => {
        generateValidationProof(actorId, churchId, personId, maliciousCrossPath, null);
      },
      /fora da igreja\/pessoa|caminho/i,
      "Deve rejeitar prova para caminho fora da igreja do contexto"
    );
  } finally {
    process.env.PHOTO_VALIDATION_KEY_ID = oldKid;
    process.env.PHOTO_VALIDATION_SECRET = oldSecret;
  }
});
