import test from "node:test";
import assert from "node:assert";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import { executePostLogic, executeDeleteLogic, MinimalSupabaseClient } from "../src/app/api/pessoas/[id]/photo/logic";

import crypto from 'crypto';

process.env.PHOTO_VALIDATION_KEY_ID = "11111111-1111-1111-1111-111111111111";
process.env.PHOTO_VALIDATION_SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

// Fake NextRequest and NextResponse behavior
function createMockRequest(body: unknown = {}) {
  return {
    json: async () => body,
  };
}

// Mock context and supabase
function createMocks(initialPersonPhoto: string | null = null, dbFails: boolean = false, initialIntentStates: Record<string, string> = {}) {
  let dbState = initialPersonPhoto;
  const intentStates = { ...initialIntentStates };
  let fileRemoved = false;
  let storageFiles: unknown[] | null = null;
  let forceListError = false;
  let forceListDataNull = false;
  let listCalled = false;

  const mockContext = {
    ok: true,
    context: { churchId: "33333333-3333-3333-3333-333333333333", role: "pastor", userId: "22222222-2222-2222-2222-222222222222" }
  };

  const mockSupabase = {
    from: (table: string) => {
      return {
        select: () => {
          const createSelectChain = () => {
            let selectedCol = "";
            let selectedVal: unknown = undefined;
            const chain = {
              eq: (col: string, val: unknown) => {
                 selectedCol = col;
                 selectedVal = val;
                 return chain;
              },
              is: () => chain,
              select: () => chain,
              maybeSingle: async () => {
                if (table === "person_photo_intents") {
                  if (selectedCol === 'file_path' && typeof selectedVal === 'string') {
                    const status = intentStates[selectedVal];
                    if (!status) return { data: null, error: null };
                    return { data: { status }, error: null };
                  }
                  return { data: null, error: null };
                }
                return { data: { id: "44444444-4444-4444-4444-444444444444", photo_url: dbState }, error: null };
              }
            };
            return chain;
          };
          return createSelectChain();
        },
        update: (payload: Record<string, unknown>) => {
          let expectedUrlCondition: string | null | undefined = undefined;
          const createChain = () => {
            const chain = {
              eq: (col: string, val: unknown) => {
                 if (col === "photo_url") expectedUrlCondition = val as string;
                 return chain;
              },
              is: (col: string, val: unknown) => {
                 if (col === "photo_url" && val === null) expectedUrlCondition = null;
                 return chain;
              },
              select: () => {
                return {
                  maybeSingle: async () => {
                    if (dbFails) return { data: null, error: new Error("DB Error") };

                    if (expectedUrlCondition !== undefined) {
                      if (dbState !== expectedUrlCondition) {
                        return { data: null, error: null }; // Condition failed at execution time
                      }
                    }

                    dbState = payload.photo_url === undefined ? null : (payload.photo_url as string | null);
                    return { data: { photo_url: dbState }, error: null };
                  }
                };
              }
            };
            return chain;
          };
          return createChain();
        }
      };
    },
    rpc: async (fn: string, params?: Record<string, unknown>) => {
      if (fn === 'confirm_profile_photo') {
        const p_church_id = params?.p_church_id as string;
        const p_person_id = params?.p_person_id as string;
        const p_file_path = params?.p_file_path as string;
        const p_expected_photo = params?.p_expected_photo as string | null;
        const p_proof_kid = params?.p_proof_kid as string;
        const p_proof_exp = params?.p_proof_exp as number;
        const p_proof_signature = params?.p_proof_signature as string;

        if (dbFails) return { data: null, error: new Error("DB Error") };

        // Simulando a lógica do banco
        if (!p_proof_kid || !p_proof_exp || !p_proof_signature) {
          return { data: null, error: new Error("Prova de validação ausente ou malformada.") };
        }

        if (p_proof_kid !== "11111111-1111-1111-1111-111111111111") {
          return { data: null, error: new Error("Chave de validação desconhecida ou inativa.") };
        }

        const nowSec = Math.floor(Date.now() / 1000);
        if (p_proof_exp <= nowSec || p_proof_exp > nowSec + 300) {
          return { data: null, error: new Error("Prova de validação expirada ou com validade superior ao limite.") };
        }

        const v_expected_normalized = p_expected_photo || '';
        const payload = `v1|${p_proof_kid}|22222222-2222-2222-2222-222222222222|${p_church_id}|${p_person_id}|${p_file_path}|${v_expected_normalized}|${p_proof_exp}`;

        // Simular o segredo "no banco" (que o teste pode ter alterado no ambiente Node)
        const dbSecret = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
        const computed_hmac = crypto.createHmac('sha256', Buffer.from(dbSecret, 'hex')).update(payload, 'utf8').digest('hex');

        if (computed_hmac !== p_proof_signature) {
          return { data: null, error: new Error("Prova de validação adulterada ou inválida.") };
        }

        const intentStatus = intentStates[p_file_path];
        if (!intentStatus) {
           return { data: null, error: new Error(`Intenção de foto não encontrada para o arquivo ${p_file_path}`) };
        }
        if (dbState === p_file_path) {
           return { data: null, error: null };
        }

        if (intentStatus !== 'pending') {
          return { data: null, error: new Error(`A intenção da foto informada não está pendente (estado atual: ${intentStatus}). Impossível confirmar.`) };
        }

        if (dbState !== p_expected_photo) {
          return { data: null, error: new Error("Conflito: A foto vigente é diferente da esperada") };
        }

        dbState = p_file_path;
        Object.keys(intentStates).forEach(k => {
          if (intentStates[k] === 'active') intentStates[k] = 'obsolete';
        });
        intentStates[p_file_path] = 'active';

        return { data: null, error: null };
      }
      if (fn === 'remove_profile_photo') {
        const p_expected_photo = params?.p_expected_photo as string | null;
        if (dbFails) return { data: null, error: new Error("DB Error") };
        if (!dbState) return { data: null, error: new Error("A pessoa já não possui foto.") };
        if (dbState !== p_expected_photo) return { data: null, error: new Error("Conflito: A foto vigente é diferente da esperada") };
        dbState = null;
        if (p_expected_photo) intentStates[p_expected_photo] = "obsolete";
        return { data: null, error: null };
      }
      if (fn === 'prepare_profile_photo_upload') {
        return { data: `33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.${params?.p_ext}`, error: null };
      }
      return { data: null, error: null };
    },
    storage: {
      from: () => ({
        download: async (path: string) => {
          const dummyJPG = Buffer.from("ffd8ffdb00430006040506050406060506070706080a100a0a09090a140e0f0c1017141818171416161a1d251f1a1b231c1616202c20232627292a29191f2d302d283025282928ffdb0043010707070a080a130a0a13281a161a2828282828282828282828282828282828282828282828282828282828282828282828282828282828282828282828282828ffc00011080001000103012200021101031101ffc4001500010100000000000000000000000000000008ffc40014100100000000000000000000000000000000ffc40014010100000000000000000000000000000000ffc40014110100000000000000000000000000000000ffda000c03010002110311003f00950007ffd9", "hex");

          if (path.includes("invalid")) {
             return { data: null, error: new Error("Not found") };
          }
          if (path.includes("e4444444")) { // Truncated
             return { data: new Blob([dummyJPG.subarray(0, 50)]), error: null };
          }

          return { data: new Blob([dummyJPG]), error: null };
        },
        remove: async (paths: string[]) => {
          fileRemoved = true;
          if (paths[0].includes("99999999")) { // fail-remove
            return { data: null, error: new Error("Storage err") };
          }
          if (paths[0].includes("66666666") || paths[0].includes("77777777") || paths[0].includes("88888888")) {
            return { data: [], error: null }; // Simulate RLS block or absent file
          }
          return { data: [{ name: paths[0], id: "uuid" }], error: null };
        },
        list: async (folder: string, options?: Record<string, unknown>) => {
          listCalled = true;
          if (forceListError) {
             return { data: null, error: new Error("List failed") };
          }
          if (forceListDataNull) {
             return { data: null, error: null };
          }
          if (storageFiles === null) {
            // Se empty_remove e list retornar o arquivo = RLS bloqueou.
            // Se empty_remove e list NÃO retornar = arquivo ausente.
            if (options?.search === "66666666-4444-4444-4444-444444444444.jpg") {
               return { data: [{ name: "66666666-4444-4444-4444-444444444444.jpg" }], error: null };
            }
            if (options?.search === "77777777-4444-4444-4444-444444444444.jpg") {
               return { data: [], error: null };
            }
            return { data: [{ name: options?.search }], error: null };
          }
          return { data: storageFiles, error: null };
        }
      })
    },
    auth: {
      getUser: async () => {
        return { data: { user: { id: "22222222-2222-2222-2222-222222222222" } }, error: null };
      }
    },
    _getDbState: () => dbState,
    _setDbState: (val: string | null) => { dbState = val; },
    _setStorageFiles: (val: unknown[] | null) => { storageFiles = val; },
    _getFileRemoved: () => fileRemoved,
    _setForceListError: (val: boolean) => { forceListError = val; },
    _setForceListDataNull: (val: boolean) => { forceListDataNull = val; },
    _getListCalled: () => listCalled,
    _getIntentStates: () => intentStates
  };

  type ExtendedMockClient = MinimalSupabaseClient & {
    _getDbState: () => string | null;
    _setDbState: (val: string | null) => void;
    _setStorageFiles: (val: unknown[] | null) => void;
    _getFileRemoved: () => boolean;
    _setForceListError: (val: boolean) => void;
    _setForceListDataNull: (val: boolean) => void;
    _getListCalled: () => boolean;
    _getIntentStates: () => Record<string, string>;
  };

  return { mockContext, mockSupabase: mockSupabase as unknown as ExtendedMockClient };
}

test("POST: Duas confirmações do mesmo arquivo (Simultaneous confirmations)", async () => {
  const testUuid = "11111111-1111-1111-1111-111111111111.jpg";
  const filePath = `33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/${testUuid}`;

  const { mockContext, mockSupabase } = createMocks(filePath, false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/77777777-4444-4444-4444-444444444444.jpg": "obsolete", [filePath]: "active" });

  const req = createMockRequest({
    filePath,
    expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/77777777-4444-4444-4444-444444444444.jpg"
  });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);

  assert.equal(res.status, 200, "Deve retornar 200 pois a regra de idempotência prevê que o próprio arquivo vencedor sendo re-confirmado é sucesso");
  assert.equal(mockSupabase._getIntentStates()[filePath], "active");
});

test("POST: Trocas concorrentes com arquivos diferentes", async () => {
  const filePath = "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/22222222-2222-2222-2222-222222222222.jpg";
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/11111111-1111-1111-1111-111111111111.jpg", false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/77777777-4444-4444-4444-444444444444.jpg": "active", [filePath]: "pending" });

  const req = createMockRequest({
    filePath,
    expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/99999999-9999-9999-9999-999999999999.jpg"
  });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);

  assert.equal(res.status, 409, "Deve retornar 409 conflito");
  assert.equal(mockSupabase._getFileRemoved(), false, "Não deve chamar remove no perdedor (vira obsolete no banco)");
});

test("POST: Vínculo inicial NULL", async () => {
  const filePath = "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/33333333-3333-3333-3333-333333333333.jpg";
  const { mockContext, mockSupabase } = createMocks(null, false, { [filePath]: "pending" });

  const req = createMockRequest({
    filePath: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/33333333-3333-3333-3333-333333333333.jpg",
    expectedPhotoUrl: null
  });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  if (res.status !== 200) console.log(await res.json()); assert.equal(res.status, 200);
  assert.equal(mockSupabase._getDbState(), "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/33333333-3333-3333-3333-333333333333.jpg", "DB deve ser atualizado");
  assert.equal(mockSupabase._getIntentStates()[filePath], "active");
});

test("POST: Arquivo truncado (Falha de decodificação no servidor)", async () => {
  const { mockContext, mockSupabase } = createMocks(null, false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/33333333-3333-3333-3333-333333333333.jpg": "pending" });

  const req = createMockRequest({
    filePath: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/e4444444-4444-4444-4444-444444444444.jpg",
    expectedPhotoUrl: null
  });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 400);
  const json = await res.json();
  assert.match(json.message, /corrompido/i);
  assert.equal(mockSupabase._getFileRemoved(), false, "Não deve apagar o lixo (vira obsolete expirado)");
});

test("POST: Limpeza segura de arquivo órfão da própria pessoa", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg", false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-4444-4444-4444-444444444444.jpg": "obsolete" });

  const req = createMockRequest({ orphanedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-4444-4444-4444-444444444444.jpg", expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg" });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 200, "Deve permitir limpar órfão");
  assert.equal(mockSupabase._getFileRemoved(), true);
});

test("POST: Limpeza segura é bloqueada para outra pessoa", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg");

  const req = createMockRequest({ orphanedPhotoUrl: "33333333-3333-3333-3333-333333333333/p2/66666666-6666-6666-6666-666666666666.jpg", expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg" });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 403, "Deve bloquear exclusão de arquivo de P2 por 44444444-4444-4444-4444-444444444444");
});

test("POST: Prova rejeitada se chave desconhecida", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg");

  const oldKid = process.env.PHOTO_VALIDATION_KEY_ID;
  process.env.PHOTO_VALIDATION_KEY_ID = "00000000-0000-0000-0000-000000000000";

  const req = createMockRequest({
    filePath: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg",
    fileBase64: "ffd8ffdb004300",
    clientExt: "jpg",
    expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg"
  });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 409);
  const json = await res.json();
  assert.match(json.message, /desconhecida/);

  process.env.PHOTO_VALIDATION_KEY_ID = oldKid;
});

test("POST: Prova rejeitada se adulterada", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg");

  const oldSecret = process.env.PHOTO_VALIDATION_SECRET;
  process.env.PHOTO_VALIDATION_SECRET = "1111111111111111111111111111111111111111111111111111111111111111"; // different key to sign

  const req = createMockRequest({
    filePath: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg",
    fileBase64: "ffd8ffdb004300",
    clientExt: "jpg",
    expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg"
  });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 409);
  const json = await res.json();
  assert.match(json.message, /adulterada/);

  process.env.PHOTO_VALIDATION_SECRET = oldSecret;
});

test("POST: Rejeita confirmação de intenção obsolete sem apagar arquivo", async () => {
  const filePath = "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg";
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg", false, {
    [filePath]: "obsolete"
  });

  const req = createMockRequest({
    filePath,
    expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg"
  });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 409);
  const json = await res.json();
  assert.match(json.message, /estado atual: obsolete/);

  assert.equal(mockSupabase._getDbState(), "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg", "Não deve mudar DB");
  assert.equal(mockSupabase._getFileRemoved(), false, "Não deve apagar o arquivo");
});

test("DELETE: Falha parcial gerando estado 207 (orphan no backend)", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/99999999-9999-9999-9999-999999999999.jpg", false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/99999999-9999-9999-9999-999999999999.jpg": "active" });

  const req = createMockRequest({ expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/99999999-9999-9999-9999-999999999999.jpg" });

  const res = await executeDeleteLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  if (res.status !== 207) console.log(await res.json()); assert.equal(res.status, 207, "Deve retornar 207 pois atualizou BD mas falhou Storage");

  const json = await res.json();
  assert.ok(json.warning);

  assert.equal(mockSupabase._getIntentStates()["33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/99999999-9999-9999-9999-999999999999.jpg"], "obsolete");
  assert.equal(mockSupabase._getDbState(), null);
});

test("DELETE: Remoção com arquivo bloqueado pelo RLS (retorna lista vazia e existe no list)", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/66666666-4444-4444-4444-444444444444.jpg", false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/66666666-4444-4444-4444-444444444444.jpg": "active" });

  const req = createMockRequest({ expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/66666666-4444-4444-4444-444444444444.jpg" });

  const res = await executeDeleteLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 207, "Deve retornar 207 se list confirmar que arquivo ainda existe");
  const json = await res.json();
  assert.match(json.warning, /bloqueada/);

  assert.equal(mockSupabase._getIntentStates()["33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/66666666-4444-4444-4444-444444444444.jpg"], "obsolete");
  assert.equal(mockSupabase._getDbState(), null);
});

test("DELETE: Remoção idempotente (retorna lista vazia mas NÃO existe no list)", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/77777777-4444-4444-4444-444444444444.jpg", false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/77777777-4444-4444-4444-444444444444.jpg": "active" });

  const req = createMockRequest({ expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/77777777-4444-4444-4444-444444444444.jpg" });

  const res = await executeDeleteLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 200, "Deve retornar 200 se arquivo já não existe no Storage");

  assert.equal(mockSupabase._getIntentStates()["33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/77777777-4444-4444-4444-444444444444.jpg"], "obsolete");
  assert.equal(mockSupabase._getDbState(), null);
});

test("DELETE: Remoção com erro na listagem de verificação (retorna parcial)", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/88888888-4444-4444-4444-444444444444.jpg", false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/88888888-4444-4444-4444-444444444444.jpg": "active" });
  mockSupabase._setForceListError(true);

  const req = createMockRequest({ expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/88888888-4444-4444-4444-444444444444.jpg" });

  const res = await executeDeleteLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 207, "Deve retornar 207 se list falhar ao comprovar limpeza");
  assert.equal(mockSupabase._getListCalled(), true, "list() deve ter sido chamada");
  const json = await res.json();
  assert.match(json.warning, /não foi possível comprovar/i);

  assert.equal(mockSupabase._getIntentStates()["33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/88888888-4444-4444-4444-444444444444.jpg"], "obsolete");
  assert.equal(mockSupabase._getDbState(), null);
});

test("DELETE: Erro na listagem retornando null (retorna parcial)", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/88888888-4444-4444-4444-444444444444.jpg", false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/88888888-4444-4444-4444-444444444444.jpg": "active" });
  mockSupabase._setForceListDataNull(true);

  const req = createMockRequest({ expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/88888888-4444-4444-4444-444444444444.jpg" });

  const res = await executeDeleteLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 207, "Deve retornar 207 se list retornar null (falha ao comprovar)");
  assert.equal(mockSupabase._getListCalled(), true, "list() deve ter sido chamada");
});

test("POST: Limpeza bloqueada se arquivo não estiver obsolete no banco", async () => {
  const { mockContext, mockSupabase } = createMocks("33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-4444-4444-4444-444444444444.jpg", false, { "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg": "active" }); // File is active

  const req = createMockRequest({
    orphanedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-5555-5555-5555-555555555555.jpg",
    expectedPhotoUrl: "33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/55555555-4444-4444-4444-444444444444.jpg"
  });

  const res = await executePostLogic(req, { id: "44444444-4444-4444-4444-444444444444" }, mockSupabase, mockContext as unknown as CurrentChurchContextResult);
  assert.equal(res.status, 403);
  const json = await res.json();
  assert.match(json.message, /não está marcado como obsolete/);
});
