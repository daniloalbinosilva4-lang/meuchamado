import test from "node:test";
import assert from "node:assert";
import { generateValidationProof } from "../src/app/api/pessoas/[id]/photo/logic";

function setEnv(key: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

test("HMAC: Geração com configuração ausente deve falhar", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;

  try {
    delete process.env.PHOTO_VALIDATION_KEY_ID;
    assert.throws(() => {
      generateValidationProof("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333", "44444444-4444-4444-4444-444444444444", "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg", null);
    }, /ausente/);
  } finally {
    setEnv("PHOTO_VALIDATION_KEY_ID", oldKid);
    setEnv("PHOTO_VALIDATION_SECRET", oldSecret);
  }
});

test("HMAC: Gerador - UUID inválido", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;
  try {
    process.env.PHOTO_VALIDATION_KEY_ID = "invalid-uuid";
    process.env.PHOTO_VALIDATION_SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
    assert.throws(() => {
      generateValidationProof("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333", "44444444-4444-4444-4444-444444444444", "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg", null);
    }, /UUID\(s\) inválido\(s\)/);
  } finally {
    setEnv("PHOTO_VALIDATION_KEY_ID", oldKid);
    setEnv("PHOTO_VALIDATION_SECRET", oldSecret);
  }
});

test("HMAC: Gerador - Segredo inválido, curto ou ímpar", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;
  try {
    process.env.PHOTO_VALIDATION_KEY_ID = "11111111-1111-1111-1111-111111111111";
    process.env.PHOTO_VALIDATION_SECRET = "00112233"; // Curto
    assert.throws(() => {
      generateValidationProof("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333", "44444444-4444-4444-4444-444444444444", "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg", null);
    }, /mínimo 64 caracteres/);

    process.env.PHOTO_VALIDATION_SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeffX"; // Hex inválido
    assert.throws(() => {
      generateValidationProof("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333", "44444444-4444-4444-4444-444444444444", "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg", null);
    }, /hexadecimal par/);
  } finally {
    setEnv("PHOTO_VALIDATION_KEY_ID", oldKid);
    setEnv("PHOTO_VALIDATION_SECRET", oldSecret);
  }
});

test("HMAC: Gerador - Caminho fora da igreja/pessoa", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;
  try {
    process.env.PHOTO_VALIDATION_KEY_ID = "11111111-1111-1111-1111-111111111111";
    process.env.PHOTO_VALIDATION_SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
    assert.throws(() => {
      generateValidationProof("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333", "44444444-4444-4444-4444-444444444444", "wrong-church/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg", null);
    }, /pertence à igreja e pessoa/);
  } finally {
    setEnv("PHOTO_VALIDATION_KEY_ID", oldKid);
    setEnv("PHOTO_VALIDATION_SECRET", oldSecret);
  }
});

test("HMAC: Gerador - Expected vazio", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;
  try {
    process.env.PHOTO_VALIDATION_KEY_ID = "11111111-1111-1111-1111-111111111111";
    process.env.PHOTO_VALIDATION_SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
    assert.throws(() => {
      generateValidationProof("22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333", "44444444-4444-4444-4444-444444444444", "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg", "");
    }, /expectedPhotoUrl não pode ser string vazia/);
  } finally {
    setEnv("PHOTO_VALIDATION_KEY_ID", oldKid);
    setEnv("PHOTO_VALIDATION_SECRET", oldSecret);
  }
});

test("HMAC: Validação exata do vetor de teste cruzado (Node x PostgreSQL)", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;
  const originalNow = Date.now;

  try {
    process.env.PHOTO_VALIDATION_KEY_ID = "11111111-1111-1111-1111-111111111111";
    process.env.PHOTO_VALIDATION_SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

    // Exp = 1698765432. Since exp = (Date.now()/1000) + 300
    // Date.now() should be (1698765432 - 300) * 1000 = 1698765132000
    Date.now = () => 1698765132000;

    const proof = generateValidationProof(
      "22222222-2222-2222-2222-222222222222",
      "33333333-3333-3333-3333-333333333333",
      "44444444-4444-4444-4444-444444444444",
      "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg",
      null
    );

    assert.equal(proof.kid, "11111111-1111-1111-1111-111111111111");
    assert.equal(proof.exp, 1698765432);
    assert.equal(proof.signature, "cb869c2f8dd031bc490df305379f5e245e2eaa1e8fa5f944a6a68c190d03cde7");
  } finally {
    setEnv("PHOTO_VALIDATION_KEY_ID", oldKid);
    setEnv("PHOTO_VALIDATION_SECRET", oldSecret);
    Date.now = originalNow;
  }
});
