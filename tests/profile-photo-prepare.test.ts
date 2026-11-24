import test from "node:test";
import assert from "node:assert";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import {
  executePrepareLogic,
  executePostLogic,
  executeDeleteLogic,
  MinimalSupabaseClient,
  MinimalSupabaseDbChain,
  PhotoRequest,
} from "../src/app/api/pessoas/[id]/photo/logic";

const CHURCH_ID = "33333333-3333-3333-3333-333333333333";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PERSON_ID = "44444444-4444-4444-4444-444444444444";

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
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return chain;
}

function createMockSupabase(options?: {
  rpcResult?: { data: unknown; error: Error | null };
}): MinimalSupabaseClient {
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
    rpc: async (fn: string, params?: Record<string, unknown>) => {
      if (options?.rpcResult) {
        return options.rpcResult;
      }
      if (fn === "prepare_profile_photo_upload") {
        const ext = params?.p_ext ?? "jpg";
        return {
          data: `${params?.p_church_id}/${params?.p_person_id}/12345678-1234-1234-1234-123456789abc.${ext}`,
          error: null,
        };
      }
      return { data: null, error: null };
    },
    auth: {
      getUser: async () => ({
        data: { user: { id: USER_ID } },
        error: null,
      }),
    },
  };
}

function createMockContext(
  role: "owner" | "administrator" | "pastor" | "member" = "pastor"
): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      churchId: CHURCH_ID,
      role,
      userId: USER_ID,
    },
  };
}

test("prepare: 1. Rejeita requisição com origem divergente (403 forbidden)", async () => {
  const req = createMockRequest(
    { ext: "jpg" },
    { origin: "https://malicious-site.com", host: "app.meuchamado.com" }
  );
  const res = await executePrepareLogic(
    req,
    { id: PERSON_ID },
    createMockSupabase(),
    createMockContext()
  );

  assert.strictEqual(res.status, 403);
  const data = await res.json();
  assert.strictEqual(data.message, "Origem não permitida.");
});

test("prepare: 2. Rejeita identificador de pessoa não UUID ou malformado (400 bad request)", async () => {
  const invalidIds = ["not-a-uuid", "../traversal", "123", "", "   "];

  for (const id of invalidIds) {
    const req = createMockRequest({ ext: "jpg" });
    const res = await executePrepareLogic(
      req,
      { id },
      createMockSupabase(),
      createMockContext()
    );

    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.message, "Identificador de pessoa inválido.");
  }
});

test("prepare: 3. Rejeita corpo malformado ou não objeto (400 bad request)", async () => {
  const req = {
    json: async () => {
      throw new Error("Invalid JSON");
    },
  };
  const res = await executePrepareLogic(
    req,
    { id: PERSON_ID },
    createMockSupabase(),
    createMockContext()
  );

  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.message, "Extensão inválida.");
});

test("prepare: 4. Rejeita extensão ausente ou não permitida (400 bad request)", async () => {
  const invalidExts = ["gif", "bmp", "exe", "svg", "", undefined, null, 123];

  for (const ext of invalidExts) {
    const req = createMockRequest({ ext });
    const res = await executePrepareLogic(
      req,
      { id: PERSON_ID },
      createMockSupabase(),
      createMockContext()
    );

    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.message, "Extensão inválida.");
  }
});

test("prepare: 5. Rejeita sessão não autenticada (401 unauthorized)", async () => {
  const unauthContext: CurrentChurchContextResult = {
    ok: false,
    reason: "unauthenticated",
  };
  const req = createMockRequest({ ext: "jpg" });
  const res = await executePrepareLogic(
    req,
    { id: PERSON_ID },
    createMockSupabase(),
    unauthContext
  );

  assert.strictEqual(res.status, 401);
  const data = await res.json();
  assert.strictEqual(data.message, "Sessão expirada.");
});

test("prepare: 6. Rejeita papel não autorizado como member (403 forbidden)", async () => {
  const req = createMockRequest({ ext: "jpg" });
  const res = await executePrepareLogic(
    req,
    { id: PERSON_ID },
    createMockSupabase(),
    createMockContext("member")
  );

  assert.strictEqual(res.status, 403);
  const data = await res.json();
  assert.strictEqual(
    data.message,
    "Você não possui permissão para editar pessoas."
  );
});

test("prepare: 7. Autoriza papéis autorizados (owner, administrator, pastor)", async () => {
  const allowedRoles: Array<"owner" | "administrator" | "pastor"> = [
    "owner",
    "administrator",
    "pastor",
  ];

  for (const role of allowedRoles) {
    const req = createMockRequest({ ext: "png" });
    const res = await executePrepareLogic(
      req,
      { id: PERSON_ID },
      createMockSupabase(),
      createMockContext(role)
    );

    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.filePath.endsWith(".png"));
  }
});

test("prepare: 8. Repassa erro de negócio retornado pela RPC prepare_profile_photo_upload (400 bad request)", async () => {
  const req = createMockRequest({ ext: "webp" });
  const res = await executePrepareLogic(
    req,
    { id: PERSON_ID },
    createMockSupabase({
      rpcResult: {
        data: null,
        error: new Error("Pessoa não encontrada nesta igreja."),
      },
    }),
    createMockContext()
  );

  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.message, "Pessoa não encontrada nesta igreja.");
});

test("prepare: 9. Prepara upload com sucesso retornando filePath seguro (200 OK)", async () => {
  const req = createMockRequest(
    { ext: "webp" },
    { origin: "https://app.meuchamado.com", host: "app.meuchamado.com" }
  );
  const res = await executePrepareLogic(
    req,
    { id: PERSON_ID },
    createMockSupabase(),
    createMockContext()
  );

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(
    data.filePath,
    `${CHURCH_ID}/${PERSON_ID}/12345678-1234-1234-1234-123456789abc.webp`
  );
});

test("post: 10. Rejeita requisição com origem divergente (403 forbidden)", async () => {
  const req = createMockRequest(
    {
      filePath: `${CHURCH_ID}/${PERSON_ID}/12345678-1234-1234-1234-123456789abc.jpg`,
      expectedPhotoUrl: null,
    },
    { origin: "https://evil.org", host: "app.meuchamado.com" }
  );
  const res = await executePostLogic(
    req,
    { id: PERSON_ID },
    createMockSupabase(),
    createMockContext()
  );

  assert.strictEqual(res.status, 403);
  const data = await res.json();
  assert.strictEqual(data.message, "Origem não permitida.");
});

test("post: 11. Rejeita identificador de pessoa não UUID (400 bad request)", async () => {
  const req = createMockRequest({
    filePath: `${CHURCH_ID}/${PERSON_ID}/12345678-1234-1234-1234-123456789abc.jpg`,
    expectedPhotoUrl: null,
  });
  const res = await executePostLogic(
    req,
    { id: "invalid-uuid" },
    createMockSupabase(),
    createMockContext()
  );

  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.message, "Identificador de pessoa inválido.");
});

test("delete: 12. Rejeita requisição com origem divergente (403 forbidden)", async () => {
  const req = createMockRequest(
    {
      expectedPhotoUrl: `${CHURCH_ID}/${PERSON_ID}/12345678-1234-1234-1234-123456789abc.jpg`,
    },
    { origin: "https://evil.org", host: "app.meuchamado.com" }
  );
  const res = await executeDeleteLogic(
    req,
    { id: PERSON_ID },
    createMockSupabase(),
    createMockContext()
  );

  assert.strictEqual(res.status, 403);
  const data = await res.json();
  assert.strictEqual(data.message, "Origem não permitida.");
});

test("delete: 13. Rejeita identificador de pessoa não UUID (400 bad request)", async () => {
  const req = createMockRequest({
    expectedPhotoUrl: `${CHURCH_ID}/${PERSON_ID}/12345678-1234-1234-1234-123456789abc.jpg`,
  });
  const res = await executeDeleteLogic(
    req,
    { id: "non-uuid" },
    createMockSupabase(),
    createMockContext()
  );

  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.message, "Identificador de pessoa inválido.");
});

test("delete: 14. Rejeita expectedPhotoUrl pertencente a outro tenant/pessoa ou com path traversal (400 bad request)", async () => {
  const invalidPaths = [
    "other-church/44444444-4444-4444-4444-444444444444/12345678-1234-1234-1234-123456789abc.jpg",
    `${CHURCH_ID}/other-person/12345678-1234-1234-1234-123456789abc.jpg`,
    `${CHURCH_ID}/${PERSON_ID}/../../../etc/passwd.jpg`,
    `${CHURCH_ID}/${PERSON_ID}/invalid-filename.jpg`,
    "not-a-path",
  ];

  for (const path of invalidPaths) {
    const req = createMockRequest({ expectedPhotoUrl: path });
    const res = await executeDeleteLogic(
      req,
      { id: PERSON_ID },
      createMockSupabase(),
      createMockContext()
    );

    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(
      data.message,
      "Caminho da foto esperada inválido ou não pertence a esta pessoa."
    );
  }
});
