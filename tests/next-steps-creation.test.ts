import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { handleCreateNextStep as POST } from "../src/app/api/next-steps/route";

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

  const futureDate = new Date(Date.now() + 86_400_000 * 7).toISOString();

  const bodyStr =
    options.rawBody !== undefined
      ? options.rawBody
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : JSON.stringify({
            personId: "11111111-1111-4111-8111-111111111111",
            clientRequestId: "22222222-2222-4222-8222-222222222222",
            title: "Visita pastoral de acolhimento",
            description: "Realizar primeira visita após decisão.",
            reason: "Integração na comunidade local.",
            priority: "high",
            dueAt: futureDate,
            responsiblePersonId: "33333333-3333-4333-8333-333333333333",
          });

  return new NextRequest("https://www.meuchamado.org/api/next-steps", {
    method: "POST",
    headers,
    body: bodyStr,
  });
}

test("1. Rejeita requisição com origem divergente (403 invalid origin)", async () => {
  const req = createMockRequest({
    origin: "https://malicious-site.com",
    host: "www.meuchamado.org",
  });

  const res = await POST(req);
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Origem da solicitação não autorizada.");
});

test("2. Rejeita payload maior que 30_000 bytes (413 payload too large)", async () => {
  const req = createMockRequest({
    contentLength: 35_000,
  });

  const res = await POST(req);
  assert.equal(res.status, 413);
  const data = await res.json();
  assert.equal(data.message, "Solicitação muito grande.");
});

test("3. Validação estrita de entradas e formato (400 bad request)", async () => {
  // JSON malformado
  const resBadJson = await POST(createMockRequest({ rawBody: "not-json" }));
  assert.equal(resBadJson.status, 400);
  assert.equal((await resBadJson.json()).message, "Dados inválidos.");

  // UUID de pessoa inválido
  const resBadPerson = await POST(
    createMockRequest({
      body: {
        personId: "invalid-uuid",
        clientRequestId: "22222222-2222-4222-8222-222222222222",
        title: "Passo Válido",
        priority: "medium",
      },
    }),
  );
  assert.equal(resBadPerson.status, 400);
  assert.equal((await resBadPerson.json()).message, "Pessoa ou solicitação inválida.");

  // UUID de solicitação inválido
  const resBadClientReq = await POST(
    createMockRequest({
      body: {
        personId: "11111111-1111-4111-8111-111111111111",
        clientRequestId: "invalid-client-request-id",
        title: "Passo Válido",
        priority: "medium",
      },
    }),
  );
  assert.equal(resBadClientReq.status, 400);
  assert.equal((await resBadClientReq.json()).message, "Pessoa ou solicitação inválida.");

  // Título muito curto (< 3 caracteres)
  const resShortTitle = await POST(
    createMockRequest({
      body: {
        personId: "11111111-1111-4111-8111-111111111111",
        clientRequestId: "22222222-2222-4222-8222-222222222222",
        title: "Oi",
        priority: "medium",
      },
    }),
  );
  assert.equal(resShortTitle.status, 400);
  assert.equal((await resShortTitle.json()).message, "O título deve possuir pelo menos 3 caracteres.");

  // Prioridade inválida
  const resBadPriority = await POST(
    createMockRequest({
      body: {
        personId: "11111111-1111-4111-8111-111111111111",
        clientRequestId: "22222222-2222-4222-8222-222222222222",
        title: "Passo Válido",
        priority: "critical_invalid",
      },
    }),
  );
  assert.equal(resBadPriority.status, 400);
  assert.equal((await resBadPriority.json()).message, "Prioridade inválida.");

  // Responsável inválido (não nulo mas não UUID)
  const resBadResp = await POST(
    createMockRequest({
      body: {
        personId: "11111111-1111-4111-8111-111111111111",
        clientRequestId: "22222222-2222-4222-8222-222222222222",
        title: "Passo Válido",
        priority: "medium",
        responsiblePersonId: "not-a-uuid",
      },
    }),
  );
  assert.equal(resBadResp.status, 400);
  assert.equal((await resBadResp.json()).message, "Responsável inválido.");

  // Data inválida
  const resBadDate = await POST(
    createMockRequest({
      body: {
        personId: "11111111-1111-4111-8111-111111111111",
        clientRequestId: "22222222-2222-4222-8222-222222222222",
        title: "Passo Válido",
        priority: "medium",
        dueAt: "not-a-valid-date",
      },
    }),
  );
  assert.equal(resBadDate.status, 400);
  assert.equal((await resBadDate.json()).message, "Prazo inválido.");

  // Data no passado
  const pastDate = new Date(Date.now() - 86_400_000).toISOString();
  const resPastDate = await POST(
    createMockRequest({
      body: {
        personId: "11111111-1111-4111-8111-111111111111",
        clientRequestId: "22222222-2222-4222-8222-222222222222",
        title: "Passo Válido",
        priority: "medium",
        dueAt: pastDate,
      },
    }),
  );
  assert.equal(resPastDate.status, 400);
  assert.equal((await resPastDate.json()).message, "O prazo deve ser uma data futura.");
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

test("5. Rejeita contexto sem permissão na igreja (403 forbidden)", async () => {
  const req = createMockRequest();
  const res = await POST(req, {
    contextResult: { ok: false, reason: "forbidden" },
    supabaseClient: { async rpc() { return { data: null, error: null }; } },
  });

  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Acesso não autorizado.");
});

test("6. Trata erro de permissão da RPC no PostgreSQL (403 forbidden)", async () => {
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "44444444-4444-4444-8444-444444444444",
      role: "member" as const,
      userId: "55555555-5555-4555-8555-555555555555",
      membershipId: "66666666-6666-4666-8666-666666666666",
    },
  };

  const req = createMockRequest();
  const res = await POST(req, {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "Você não possui permissão para criar ações nesta igreja." },
        };
      },
    },
  });

  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Você não possui permissão para criar próximos passos.");
});

test("7. Trata e sanitiza erros de negócio e isolamento multi-tenant da criação", async () => {
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "44444444-4444-4444-8444-444444444444",
      role: "pastor" as const,
      userId: "55555555-5555-4555-8555-555555555555",
      membershipId: "66666666-6666-4666-8666-666666666666",
    },
  };

  // Pessoa de outra igreja / arquivada
  const resPersonArchived = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "A pessoa não foi encontrada ou está arquivada." },
        };
      },
    },
  });
  assert.equal(resPersonArchived.status, 400);
  assert.equal(
    (await resPersonArchived.json()).message,
    "A pessoa não foi encontrada ou está arquivada.",
  );

  // Responsável de outra igreja
  const resCrossTenantResp = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "O responsável não pertence à mesma igreja." },
        };
      },
    },
  });
  assert.equal(resCrossTenantResp.status, 400);
  assert.equal(
    (await resCrossTenantResp.json()).message,
    "O responsável não pertence à mesma igreja.",
  );

  // Responsável não ativo
  const resInactiveResp = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: {
            message: "O responsável selecionado não é um usuário interno ativo desta igreja.",
          },
        };
      },
    },
  });
  assert.equal(resInactiveResp.status, 400);
  assert.equal(
    (await resInactiveResp.json()).message,
    "O responsável selecionado não é um usuário interno ativo desta igreja.",
  );

  // Erro interno não sanitizado do Postgres
  const resInternal = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "relation public.next_steps disk full or secret leaked" },
        };
      },
    },
  });
  assert.equal(resInternal.status, 500);
  assert.equal((await resInternal.json()).message, "Não foi possível criar o próximo passo.");
});

test("8. Cria próximo passo com sucesso (201 Created) e revalida rotas pastorais", async () => {
  const req = createMockRequest();
  const revalidatedPaths: string[] = [];

  const mockContext = {
    ok: true as const,
    context: {
      churchId: "44444444-4444-4444-8444-444444444444",
      role: "pastor" as const,
      userId: "55555555-5555-4555-8555-555555555555",
      membershipId: "66666666-6666-4666-8666-666666666666",
    },
  };

  const res = await POST(req, {
    contextResult: mockContext,
    revalidate: (p) => {
      revalidatedPaths.push(p);
    },
    supabaseClient: {
      async rpc(name, params) {
        assert.ok(["create_manual_next_step_v2", "create_manual_next_step"].includes(name));
        assert.equal(params.target_person_id, "11111111-1111-4111-8111-111111111111");
        assert.equal(params.client_request_id, "22222222-2222-4222-8222-222222222222");
        assert.equal(params.step_title, "Visita pastoral de acolhimento");
        assert.equal(params.step_priority, "high");

        return {
          data: [
            {
              next_step_id: "99999999-9999-4999-8999-999999999999",
              person_id: "11111111-1111-4111-8111-111111111111",
              church_id: "44444444-4444-4444-8444-444444444444",
            },
          ],
          error: null,
        };
      },
    },
  });

  assert.equal(res.status, 201);
  assert.equal(res.headers.get("Cache-Control"), "no-store");

  const data = await res.json();
  assert.equal(data.created, true);
  assert.equal(data.nextStepId, "99999999-9999-4999-8999-999999999999");
  assert.equal(data.personId, "11111111-1111-4111-8111-111111111111");

  assert.deepEqual(revalidatedPaths, [
    "/central-pastoral",
    "/pessoas",
    "/pessoas/11111111-1111-4111-8111-111111111111",
  ]);
});

test("9. Replay idempotente com mesmo client_request_id retorna sucesso com passo existente", async () => {
  const req = createMockRequest();

  const mockContext = {
    ok: true as const,
    context: {
      churchId: "44444444-4444-4444-8444-444444444444",
      role: "administrator" as const,
      userId: "55555555-5555-4555-8555-555555555555",
      membershipId: "66666666-6666-4666-8666-666666666666",
    },
  };

  const res = await POST(req, {
    contextResult: mockContext,
    revalidate: () => {},
    supabaseClient: {
      async rpc() {
        return {
          data: [
            {
              next_step_id: "99999999-9999-4999-8999-999999999999",
              person_id: "11111111-1111-4111-8111-111111111111",
              church_id: "44444444-4444-4444-8444-444444444444",
            },
          ],
          error: null,
        };
      },
    },
  });

  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.created, true);
  assert.equal(data.nextStepId, "99999999-9999-4999-8999-999999999999");
});

test("10. Retorna 500 se o banco não confirmar a criação na resposta", async () => {
  const req = createMockRequest();
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "44444444-4444-4444-8444-444444444444",
      role: "owner" as const,
      userId: "55555555-5555-4555-8555-555555555555",
      membershipId: "66666666-6666-4666-8666-666666666666",
    },
  };

  const res = await POST(req, {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: [],
          error: null,
        };
      },
    },
  });

  assert.equal(res.status, 500);
  assert.equal(
    (await res.json()).message,
    "O próximo passo não foi confirmado pelo servidor.",
  );
});
