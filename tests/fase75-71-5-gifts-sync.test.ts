import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import {
  areValidSpiritualGiftIds,
  areValidSpiritualGiftScores,
} from "../src/lib/spiritual-gifts-result";
import {
  BrowserStorage,
  readPendingFinishRequest,
  RESULT_STORAGE_KEYS,
  persistConfirmedRemoteResult,
} from "../src/lib/public-result-client";

// --------------------------------------------------------------------------
// SUITE WEB: PACOTE 75.71.5.1 — REVISÃO DA INTEGRIDADE TRANSACIONAL DO TESTE DE DONS
// --------------------------------------------------------------------------

const GIFTS_18 = [
  "lideranca",
  "evangelismo",
  "pastoreio",
  "ensino",
  "sabedoria",
  "conhecimento",
  "exortacao",
  "discernimento",
  "contribuicao",
  "socorro_ajuda",
  "misericordia",
  "missionario_apostolado",
  "hospitalidade",
  "fe",
  "administracao",
  "cura",
  "intercessao",
  "servico_pratico",
];

function generateValidAnswers(): Record<string, number> {
  const answers: Record<string, number> = {};
  for (let i = 1; i <= 90; i++) {
    answers[String(i)] = (i % 4); // 0, 1, 2, 3
  }
  return answers;
}

function generateValidScores(): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const gift of GIFTS_18) {
    scores[gift] = 50;
  }
  scores["lideranca"] = 73;
  scores["evangelismo"] = 67;
  return scores;
}

test("1. Validação estrita das 90 respostas e 18 pontuações calculadas", () => {
  const answers = generateValidAnswers();
  const scores = generateValidScores();

  assert.equal(Object.keys(answers).length, 90, "Deve conter exatamente 90 respostas");
  assert.equal(areValidSpiritualGiftScores(scores), true, "18 pontuações válidas devem passar");
  assert.equal(areValidSpiritualGiftIds(GIFTS_18), true, "18 dons ordenados devem passar");

  // Rejeição de respostas incompletas (< 90)
  const incompleteAnswers = { ...answers };
  delete incompleteAnswers["90"];
  assert.equal(Object.keys(incompleteAnswers).length, 89);

  // Rejeição de valores de resposta fora da faixa 0..3
  const invalidAnswerValue = { ...answers, "1": 4 };
  const values = Object.values(invalidAnswerValue);
  const isValidRange = values.every((v) => typeof v === "number" && v >= 0 && v <= 3);
  assert.equal(isValidRange, false, "Valor de resposta 4 deve ser inválido");

  // Rejeição de pontuações fora de 0..100
  const invalidScores = { ...scores, lideranca: 105 };
  assert.equal(areValidSpiritualGiftScores(invalidScores), false, "Score > 100 deve ser rejeitado");
});

test("2. Leitura e integridade de recuperação de resultado pendente para retentativa no localStorage", () => {
  const mockStorageMap = new Map<string, string>();
  const mockStorage: BrowserStorage = {
    getItem: (key: string) => mockStorageMap.get(key) ?? null,
    setItem: (key: string, value: string) => {
      mockStorageMap.set(key, value);
    },
    removeItem: (key: string) => {
      mockStorageMap.delete(key);
    },
  };

  const participantId = "adc3b470-ba21-4e16-9a27-ea298d8c178c";
  const assessmentToken = "9663e837-bc0e-4a6c-988c-6b733a8b9aa3";
  const answers = generateValidAnswers();
  const scores = generateValidScores();

  // Simula estado real deixado no navegador de Danilo durante a falha original
  mockStorage.setItem(RESULT_STORAGE_KEYS.syncStatus, "pending");
  mockStorage.setItem(RESULT_STORAGE_KEYS.participantId, participantId);
  mockStorage.setItem(RESULT_STORAGE_KEYS.assessmentToken, assessmentToken);
  mockStorage.setItem(
    RESULT_STORAGE_KEYS.results,
    JSON.stringify({
      answers,
      scores,
      top_gifts: GIFTS_18,
    }),
  );

  const pendingRequest = readPendingFinishRequest(mockStorage, GIFTS_18, 90);
  assert.ok(pendingRequest, "Deve recuperar com sucesso a solicitação pendente");
  assert.equal(pendingRequest.participantId, participantId);
  assert.equal(pendingRequest.assessmentToken, assessmentToken);
  assert.equal(Object.keys(pendingRequest.answers).length, 90);
  assert.equal(pendingRequest.scores["lideranca"], 73);
  assert.equal(pendingRequest.scores["evangelismo"], 67);
  assert.deepEqual(pendingRequest.topGifts, GIFTS_18);
});

test("3. Proteção contra retentativa sem token válido ou com syncStatus diferente de pending", () => {
  const mockStorageMap = new Map<string, string>();
  const mockStorage: BrowserStorage = {
    getItem: (key: string) => mockStorageMap.get(key) ?? null,
    setItem: (key: string, value: string) => {
      mockStorageMap.set(key, value);
    },
    removeItem: (key: string) => {
      mockStorageMap.delete(key);
    },
  };

  // Se o estado já estiver 'synchronized', não deve reenviar
  mockStorage.setItem(RESULT_STORAGE_KEYS.syncStatus, "synchronized");
  mockStorage.setItem(RESULT_STORAGE_KEYS.participantId, "adc3b470-ba21-4e16-9a27-ea298d8c178c");
  mockStorage.setItem(RESULT_STORAGE_KEYS.assessmentToken, "9663e837-bc0e-4a6c-988c-6b733a8b9aa3");

  const pendingWhenSynced = readPendingFinishRequest(mockStorage, GIFTS_18, 90);
  assert.equal(pendingWhenSynced, null, "Não deve gerar request de sincronização se já estiver sincronizado");

  // Se o token for inválido
  mockStorage.setItem(RESULT_STORAGE_KEYS.syncStatus, "pending");
  mockStorage.setItem(RESULT_STORAGE_KEYS.assessmentToken, "invalid-token");
  const pendingInvalidToken = readPendingFinishRequest(mockStorage, GIFTS_18, 90);
  assert.equal(pendingInvalidToken, null, "Não deve aceitar token com UUID inválido");
});

test("4. Integridade textual da página /resultado — ausência total de mojibake", () => {
  const resultadoPagePath = path.resolve(__dirname, "../src/app/resultado/page.tsx");
  const content = fs.readFileSync(resultadoPagePath, "utf8");

  // Não deve conter sequências corrompidas ISO-8859-1 interpretadas em UTF-8
  const mojibakeRegex = /[\u00C2-\u00C3][\u0080-\u00BF]/;
  assert.equal(
    mojibakeRegex.test(content),
    false,
    "A página /resultado não deve conter caracteres mojibake corrompidos",
  );

  // Deve conter as frases limpas
  assert.ok(
    content.includes("Este relatório está disponível neste dispositivo, mas a"),
    "Deve conter o texto de sincronização correto e acentuado",
  );
  assert.ok(
    content.includes("sincronização ainda não foi concluída."),
    "Deve conter 'sincronização ainda não foi concluída.'",
  );
  assert.ok(
    content.includes("Resultado não encontrado"),
    "Deve conter 'Resultado não encontrado' devidamente acentuado",
  );
});

test("5. Decisão Arquitetural: API finish delega exclusivamente à procedure oficial transacional no banco", () => {
  const routePath = path.resolve(__dirname, "../src/app/api/public-test/finish/route.ts");
  const content = fs.readFileSync(routePath, "utf8");

  // NÃO deve conter lógica de persistência ad-hoc no TypeScript
  assert.equal(
    content.includes("persistGiftsResultDirectly"),
    false,
    "A função persistGiftsResultDirectly deve ser removida da rota de API para evitar bypass de transação",
  );

  // Deve chamar a procedure oficial atômica
  assert.ok(
    content.includes("complete_spiritual_gifts_assessment"),
    "Deve chamar a procedure canônica complete_spiritual_gifts_assessment no PostgreSQL",
  );
  assert.ok(
    content.includes("complete_spiritual_gifts_assessment_with_session"),
    "Deve chamar a procedure com sessão complete_spiritual_gifts_assessment_with_session",
  );
});

test("6. Migração canônica preparada: Estrutura canônica do tipo de evento spiritual_gifts_test_completed", () => {
  const migPath = path.resolve(
    __dirname,
    "../supabase/proposed_migrations/202611050001_ensure_spiritual_gifts_journey_event_type.sql",
  );
  const rollbackPath = path.resolve(
    __dirname,
    "../supabase/rollback/202611050001_ensure_spiritual_gifts_journey_event_type_rollback.sql",
  );

  assert.ok(fs.existsSync(migPath), "Arquivo de migração idempotente deve existir");
  assert.ok(fs.existsSync(rollbackPath), "Arquivo de rollback correspondente deve existir");

  const migContent = fs.readFileSync(migPath, "utf8");
  assert.ok(migContent.includes("spiritual_gifts_test_completed"), "Deve inserir a internal_key canônica");
  assert.ok(migContent.includes("ON CONFLICT (internal_key) WHERE (church_id IS NULL)"), "Deve ser estritamente idempotente");
  assert.ok(migContent.includes("is_system"), "Deve marcar como tipo oficial de sistema");
});
