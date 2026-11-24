import test from "node:test";
import assert from "node:assert/strict";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import {
  executePrepareLogic,
  executeDeleteLogic,
  generateValidationProof,
  PhotoRequest,
  MinimalSupabaseClient,
  MinimalSupabaseDbChain,
} from "../src/app/api/pessoas/[id]/photo/logic";

const CHURCH_ID = "33333333-3333-3333-3333-333333333333";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const MY_PERSON_ID = "44444444-4444-4444-4444-444444444444";
const OTHER_PERSON_ID = "55555555-5555-5555-5555-555555555555";
const VALID_KID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const VALID_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createMockRequest(
  body: unknown = {},
  headers?: Record<string, string>
): PhotoRequest {
  return {
    json: async () => body,
    headers: headers
      ? {
          get: (name: string) => headers[name.toLowerCase()] ?? null,
        }
      : undefined,
  };
}

function createMockChain(): MinimalSupabaseDbChain {
  const chain: MinimalSupabaseDbChain = {
    eq: () => chain,
    is: () => chain,
    select: () => chain,
    maybeSingle: async () => ({ data: { status: "obsolete" }, error: null }),
  };
  return chain;
}

function createMockSupabase(): MinimalSupabaseClient {
  return {
    from: () => ({
      select: () => createMockChain(),
      update: () => createMockChain(),
    }),
    storage: {
      from: () => ({
        download: async () => ({ data: null, error: null }),
        remove: async () => ({ data: [], error: null }),
        list: async () => ({ data: [], error: null }),
      }),
    },
    rpc: async (fn: string) => {
      if (fn === "prepare_profile_photo_upload") {
        return { data: `${CHURCH_ID}/${MY_PERSON_ID}/11111111-1111-1111-1111-111111111111.jpg`, error: null };
      }
      if (fn === "remove_profile_photo") {
        return { data: null, error: null };
      }
      return { data: null, error: null };
    },
    auth: {
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
    },
  };
}

function createMockContext(role: "owner" | "administrator" | "pastor" | "member", personId: string | null = MY_PERSON_ID): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      authUserId: USER_ID,
      churchId: CHURCH_ID,
      membershipId: "99999999-9999-9999-9999-999999999999",
      personId,
      role,
      displayName: "Usuário Teste",
    },
  };
}

test("Autoatendimento de Foto: 1. Membro comum pode preparar upload de sua PRÓPRIA foto", async () => {
  const req = createMockRequest({ ext: "jpg" });
  const res = await executePrepareLogic(
    req,
    { id: MY_PERSON_ID },
    createMockSupabase(),
    createMockContext("member", MY_PERSON_ID)
  );

  assert.equal(res.status, 200, "Membro comum deve poder preparar upload de sua própria foto");
  const data = await res.json();
  assert.ok(data.filePath.includes(MY_PERSON_ID));
});

test("Autoatendimento de Foto: 2. Membro comum é BLOQUEADO (403) ao tentar alterar foto de TERCEIROS", async () => {
  const req = createMockRequest({ ext: "jpg" });
  const res = await executePrepareLogic(
    req,
    { id: OTHER_PERSON_ID },
    createMockSupabase(),
    createMockContext("member", MY_PERSON_ID)
  );

  assert.equal(res.status, 403, "Membro comum NÃO deve poder alterar foto de terceiros");
  const data = await res.json();
  assert.equal(data.message, "Você não possui permissão para editar pessoas.");
});

test("Autoatendimento de Foto: 3. Liderança (Pastor) pode preparar upload para qualquer pessoa da igreja", async () => {
  const req = createMockRequest({ ext: "jpg" });
  const res = await executePrepareLogic(
    req,
    { id: OTHER_PERSON_ID },
    createMockSupabase(),
    createMockContext("pastor", MY_PERSON_ID)
  );

  assert.equal(res.status, 200, "Pastor deve poder preparar upload para membro sob cuidado");
});

test("Autoatendimento de Foto: 4. Membro comum pode remover sua PRÓPRIA foto", async () => {
  const expectedPhotoUrl = `${CHURCH_ID}/${MY_PERSON_ID}/11111111-1111-1111-1111-111111111111.jpg`;
  const req = createMockRequest({ expectedPhotoUrl });
  const res = await executeDeleteLogic(
    req,
    { id: MY_PERSON_ID },
    createMockSupabase(),
    createMockContext("member", MY_PERSON_ID)
  );

  assert.equal(res.status, 200, "Membro comum deve poder remover sua própria foto");
  const data = await res.json();
  assert.equal(data.message, "Foto removida com sucesso.");
});

test("Autoatendimento de Foto: 5. Membro comum é BLOQUEADO (403) ao tentar remover foto de TERCEIROS", async () => {
  const expectedPhotoUrl = `${CHURCH_ID}/${OTHER_PERSON_ID}/11111111-1111-1111-1111-111111111111.jpg`;
  const req = createMockRequest({ expectedPhotoUrl });
  const res = await executeDeleteLogic(
    req,
    { id: OTHER_PERSON_ID },
    createMockSupabase(),
    createMockContext("member", MY_PERSON_ID)
  );

  assert.equal(res.status, 403, "Membro comum NÃO deve poder remover foto de terceiros");
});

test("HMAC Security: 6. Validação HMAC rejeita quando variáveis de ambiente estão ausentes", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;
  try {
    delete process.env.PHOTO_VALIDATION_KEY_ID;
    delete process.env.PHOTO_VALIDATION_SECRET;

    assert.throws(
      () => {
        generateValidationProof(
          USER_ID,
          CHURCH_ID,
          MY_PERSON_ID,
          `${CHURCH_ID}/${MY_PERSON_ID}/11111111-1111-1111-1111-111111111111.jpg`,
          null
        );
      },
      /Configuração HMAC ausente no servidor/,
      "Deve lançar erro explícito quando PHOTO_VALIDATION_KEY_ID ou PHOTO_VALIDATION_SECRET estiverem ausentes"
    );
  } finally {
    process.env.PHOTO_VALIDATION_KEY_ID = oldKid;
    process.env.PHOTO_VALIDATION_SECRET = oldSecret;
  }
});

test("HMAC Security: 7. Prova criptográfica é gerada corretamente com 64 hexadecimais quando variáveis configuradas", () => {
  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;
  try {
    process.env.PHOTO_VALIDATION_KEY_ID = VALID_KID;
    process.env.PHOTO_VALIDATION_SECRET = VALID_SECRET;

    const proof = generateValidationProof(
      USER_ID,
      CHURCH_ID,
      MY_PERSON_ID,
      `${CHURCH_ID}/${MY_PERSON_ID}/11111111-1111-1111-1111-111111111111.jpg`,
      null
    );

    assert.equal(proof.kid, VALID_KID);
    assert.equal(typeof proof.exp, "number");
    assert.equal(proof.signature.length, 64);
    assert.match(proof.signature, /^[0-9a-f]{64}$/);
  } finally {
    process.env.PHOTO_VALIDATION_KEY_ID = oldKid;
    process.env.PHOTO_VALIDATION_SECRET = oldSecret;
  }
});
