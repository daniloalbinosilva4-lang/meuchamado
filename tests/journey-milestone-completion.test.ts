import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { handleCompleteMilestone as POST } from "../src/app/api/journey/milestones/complete/route";

function createMockRequest(
  options: {
    origin?: string;
    host?: string;
    body?: unknown;
    rawBody?: string;
    contentLength?: number;
  } = {},
): NextRequest {
  const origin = options.origin ?? "https://www.meuchamado.org";
  const host = options.host ?? "www.meuchamado.org";

  const headers: Record<string, string> = {
    host,
    "x-forwarded-host": host,
    origin,
    "content-type": "application/json",
  };

  if (options.contentLength !== undefined) {
    headers["content-length"] = String(options.contentLength);
  }

  const bodyStr =
    options.rawBody !== undefined
      ? options.rawBody
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : JSON.stringify({
            personJourneyId: "11111111-1111-4111-8111-111111111111",
            milestoneId: "22222222-2222-4222-8222-222222222222",
          });

  return new NextRequest("https://www.meuchamado.org/api/journey/milestones/complete", {
    method: "POST",
    headers,
    body: bodyStr,
  });
}

test("1. Rejeita requisição com origem divergente (403 invalid origin)", async () => {
  const req = createMockRequest({
    origin: "https://malicious-attacker.com",
    host: "www.meuchamado.org",
  });

  const res = await POST(req);
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Origem da solicitação não autorizada.");
});

test("2. Rejeita payload maior que 10_000 bytes (413 payload too large)", async () => {
  const req = createMockRequest({
    contentLength: 15_000,
  });

  const res = await POST(req);
  assert.equal(res.status, 413);
  const data = await res.json();
  assert.equal(data.message, "Solicitação muito grande.");
});

test("3. Rejeita JSON malformado ou campos não-UUID (400 invalid input)", async () => {
  // JSON malformado
  const reqBadJson = createMockRequest({ rawBody: "not-json" });
  const resBadJson = await POST(reqBadJson);
  assert.equal(resBadJson.status, 400);
  assert.equal((await resBadJson.json()).message, "Dados inválidos.");

  // Campos que não são UUID
  const reqBadUuid = createMockRequest({
    body: {
      personJourneyId: "not-a-uuid",
      milestoneId: "22222222-2222-4222-8222-222222222222",
    },
  });
  const resBadUuid = await POST(reqBadUuid);
  assert.equal(resBadUuid.status, 400);
  assert.equal((await resBadUuid.json()).message, "Jornada ou etapa inválida.");
});

test("4. Rejeita sessão não autenticada (401 unauthenticated)", async () => {
  const req = createMockRequest();
  const res = await POST(req, {
    contextResult: { ok: false, reason: "unauthenticated" },
    supabaseClient: { async rpc() { return { data: null, error: null }; } },
  });

  assert.equal(res.status, 401);
  const data = await res.json();
  assert.equal(data.message, "Sua sessão expirou. Entre novamente.");
});

test("5. Rejeita contexto sem permissão na igreja (403 unauthorized)", async () => {
  const req = createMockRequest();
  const res = await POST(req, {
    contextResult: { ok: false, reason: "forbidden" },
    supabaseClient: { async rpc() { return { data: null, error: null }; } },
  });

  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Acesso não autorizado.");
});

test("6. Trata e sanitiza erros conhecidos de workflow do PostgreSQL", async () => {
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "33333333-3333-4333-8333-333333333333",
      role: "pastor" as const,
      userId: "44444444-4444-4444-8444-444444444444",
      membershipId: "55555555-5555-4555-8555-555555555555",
    },
  };

  // Erro de workflow de etapa não atual
  const reqWorkflow = createMockRequest();
  const resWorkflow = await POST(reqWorkflow, {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "A etapa informada não é a etapa atual da jornada." },
        };
      },
    },
  });

  assert.equal(resWorkflow.status, 400);
  assert.equal(
    (await resWorkflow.json()).message,
    "A etapa informada não é a etapa atual da jornada.",
  );

  // Erro desconhecido de banco
  const reqDb = createMockRequest();
  const resDb = await POST(reqDb, {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "syntax error at or near internal_table_secret" },
        };
      },
    },
  });

  assert.equal(resDb.status, 500);
  assert.equal(
    (await resDb.json()).message,
    "Não foi possível concluir a etapa da jornada.",
  );
});

test("7. Conclui etapa com sucesso (200 OK) e revalida caminhos da Central", async () => {
  const req = createMockRequest();
  const revalidatedPaths: string[] = [];

  const mockContext = {
    ok: true as const,
    context: {
      churchId: "33333333-3333-4333-8333-333333333333",
      role: "pastor" as const,
      userId: "44444444-4444-4444-8444-444444444444",
      membershipId: "55555555-5555-4555-8555-555555555555",
    },
  };

  const res = await POST(req, {
    contextResult: mockContext,
    revalidate: (p) => {
      revalidatedPaths.push(p);
    },
    supabaseClient: {
      async rpc(name, params) {
        assert.equal(name, "complete_journey_milestone");
        assert.equal(params.target_person_journey_id, "11111111-1111-4111-8111-111111111111");
        assert.equal(params.target_milestone_id, "22222222-2222-4222-8222-222222222222");

        return {
          data: [
            {
              person_journey_id: "11111111-1111-4111-8111-111111111111",
              person_id: "66666666-6666-4666-8666-666666666666",
              church_id: "33333333-3333-4333-8333-333333333333",
              completed_milestone_id: "22222222-2222-4222-8222-222222222222",
              completed_milestone_name: "Encontro com Deus",
              next_milestone_id: "77777777-7777-4777-8777-777777777777",
              next_milestone_name: "Batismo",
              progress_percent: 50,
              journey_completed: false,
            },
          ],
          error: null,
        };
      },
    },
  });

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");

  const data = await res.json();
  assert.equal(data.completed, true);
  assert.equal(data.completedMilestoneName, "Encontro com Deus");
  assert.equal(data.nextMilestoneName, "Batismo");
  assert.equal(data.progressPercent, 50);
  assert.equal(data.journeyCompleted, false);

  // Confirmação de revalidação
  assert.deepEqual(revalidatedPaths, [
    "/central-pastoral",
    "/pessoas",
    "/pessoas/66666666-6666-4666-8666-666666666666",
  ]);
});
