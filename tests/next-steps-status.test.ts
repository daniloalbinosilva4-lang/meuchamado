import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { handleChangeStatus as POST } from "../src/app/api/next-steps/status/route";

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
            nextStepId: "11111111-1111-4111-8111-111111111111",
            targetStatus: "in_progress",
          });

  return new NextRequest("https://www.meuchamado.org/api/next-steps/status", {
    method: "POST",
    headers,
    body: bodyStr,
  });
}

test("1. Rejeita requisição com origem divergente (403 invalid origin)", async () => {
  const req = createMockRequest({
    origin: "https://evil-cross-origin.com",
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

test("3. Validação de entradas e consistência de parâmetros (400 bad request)", async () => {
  // JSON malformado
  const resBadJson = await POST(createMockRequest({ rawBody: "invalid-json-string" }));
  assert.equal(resBadJson.status, 400);
  assert.equal((await resBadJson.json()).message, "Dados inválidos.");

  // nextStepId inválido
  const resBadId = await POST(
    createMockRequest({
      body: {
        nextStepId: "not-a-uuid",
        targetStatus: "in_progress",
      },
    }),
  );
  assert.equal(resBadId.status, 400);
  assert.equal((await resBadId.json()).message, "O próximo passo informado é inválido.");

  // targetStatus inválido
  const resBadStatus = await POST(
    createMockRequest({
      body: {
        nextStepId: "11111111-1111-4111-8111-111111111111",
        targetStatus: "invalid_status",
      },
    }),
  );
  assert.equal(resBadStatus.status, 400);
  assert.equal((await resBadStatus.json()).message, "Situação inválida.");

  // Cancelamento sem motivo ou com menos de 5 caracteres
  const resNoReason = await POST(
    createMockRequest({
      body: {
        nextStepId: "11111111-1111-4111-8111-111111111111",
        targetStatus: "cancelled",
        cancellationReason: "abc",
      },
    }),
  );
  assert.equal(resNoReason.status, 400);
  assert.equal(
    (await resNoReason.json()).message,
    "Informe uma justificativa para o cancelamento.",
  );

  // Inconsistência nos parâmetros de jornada (journey sem milestone)
  const resJourneyWithoutMilestone = await POST(
    createMockRequest({
      body: {
        nextStepId: "11111111-1111-4111-8111-111111111111",
        targetStatus: "completed",
        personJourneyId: "22222222-2222-4222-8222-222222222222",
      },
    }),
  );
  assert.equal(resJourneyWithoutMilestone.status, 400);
  assert.equal(
    (await resJourneyWithoutMilestone.json()).message,
    "Dados inconsistentes para o avanço da jornada.",
  );

  // UUID de jornada inválido
  const resInvalidJourneyUuid = await POST(
    createMockRequest({
      body: {
        nextStepId: "11111111-1111-4111-8111-111111111111",
        targetStatus: "completed",
        personJourneyId: "not-a-uuid",
        milestoneId: "33333333-3333-4333-8333-333333333333",
      },
    }),
  );
  assert.equal(resInvalidJourneyUuid.status, 400);
  assert.equal((await resInvalidJourneyUuid.json()).message, "A jornada informada é inválida.");

  // UUID de etapa inválido
  const resInvalidMilestoneUuid = await POST(
    createMockRequest({
      body: {
        nextStepId: "11111111-1111-4111-8111-111111111111",
        targetStatus: "completed",
        personJourneyId: "22222222-2222-4222-8222-222222222222",
        milestoneId: "not-a-uuid",
      },
    }),
  );
  assert.equal(resInvalidMilestoneUuid.status, 400);
  assert.equal((await resInvalidMilestoneUuid.json()).message, "A etapa informada é inválida.");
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
          error: { message: "Você não possui permissão para alterar esta ação." },
        };
      },
    },
  });

  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Você não possui permissão para alterar esta ação.");
});

test("7. Trata e sanitiza erros relacionais, transições inválidas e isolamento multi-tenant", async () => {
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "44444444-4444-4444-8444-444444444444",
      role: "pastor" as const,
      userId: "55555555-5555-4555-8555-555555555555",
      membershipId: "66666666-6666-4666-8666-666666666666",
    },
  };

  // Próximo passo de outra igreja / não encontrado
  const resNotFound = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "O próximo passo não foi encontrado." },
        };
      },
    },
  });
  assert.equal(resNotFound.status, 400);
  assert.equal((await resNotFound.json()).message, "O próximo passo não foi encontrado.");

  // Transição de situação não permitida
  const resInvalidTransition = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "Transição de situação não permitida." },
        };
      },
    },
  });
  assert.equal(resInvalidTransition.status, 400);
  assert.equal((await resInvalidTransition.json()).message, "Transição de situação não permitida.");

  // Ação já concluída ou cancelada
  const resAlreadyDone = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "Uma ação concluída ou cancelada não pode ser alterada." },
        };
      },
    },
  });
  assert.equal(resAlreadyDone.status, 400);
  assert.equal(
    (await resAlreadyDone.json()).message,
    "Uma ação concluída ou cancelada não pode ser alterada.",
  );

  // Erro relacional de jornada cruzada / outro tenant
  const resCrossTenant = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "O próximo passo pertence a uma igreja diferente da jornada." },
        };
      },
    },
  });
  assert.equal(resCrossTenant.status, 400);
  assert.equal(
    (await resCrossTenant.json()).message,
    "Os dados da ação não correspondem à etapa atual da Jornada.",
  );

  // Erro desconhecido de banco
  const resUnknown = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "fatal: table lock timeout on pg_catalog" },
        };
      },
    },
  });
  assert.equal(resUnknown.status, 500);
  assert.equal((await resUnknown.json()).message, "Não foi possível atualizar o próximo passo.");
});

test("8. Altera status com sucesso para in_progress e cancelado com revalidação", async () => {
  const reqInProgress = createMockRequest({
    body: {
      nextStepId: "11111111-1111-4111-8111-111111111111",
      targetStatus: "in_progress",
    },
  });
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

  const resInProgress = await POST(reqInProgress, {
    contextResult: mockContext,
    revalidate: (p) => {
      revalidatedPaths.push(p);
    },
    supabaseClient: {
      async rpc(name, params) {
        assert.equal(name, "change_next_step_status");
        assert.equal(params.target_next_step_id, "11111111-1111-4111-8111-111111111111");
        assert.equal(params.target_status, "in_progress");
        assert.equal(params.cancel_reason, null);

        return {
          data: [
            {
              next_step_id: "11111111-1111-4111-8111-111111111111",
              person_id: "77777777-7777-4777-8777-777777777777",
              church_id: "44444444-4444-4444-8444-444444444444",
              previous_status: "pending",
              new_status: "in_progress",
            },
          ],
          error: null,
        };
      },
    },
  });

  assert.equal(resInProgress.status, 200);
  assert.equal(resInProgress.headers.get("Cache-Control"), "no-store");
  const dataInProgress = await resInProgress.json();
  assert.equal(dataInProgress.updated, true);
  assert.equal(dataInProgress.previousStatus, "pending");
  assert.equal(dataInProgress.newStatus, "in_progress");

  assert.deepEqual(revalidatedPaths, [
    "/central-pastoral",
    "/pessoas",
    "/pessoas/77777777-7777-4777-8777-777777777777",
  ]);

  // Cancelamento com justificativa
  const reqCancelled = createMockRequest({
    body: {
      nextStepId: "11111111-1111-4111-8111-111111111111",
      targetStatus: "cancelled",
      cancellationReason: "Membro mudou de cidade.",
    },
  });

  const resCancelled = await POST(reqCancelled, {
    contextResult: mockContext,
    revalidate: () => {},
    supabaseClient: {
      async rpc(name, params) {
        assert.equal(name, "change_next_step_status");
        assert.equal(params.target_status, "cancelled");
        assert.equal(params.cancel_reason, "Membro mudou de cidade.");

        return {
          data: [
            {
              next_step_id: "11111111-1111-4111-8111-111111111111",
              person_id: "77777777-7777-4777-8777-777777777777",
              church_id: "44444444-4444-4444-8444-444444444444",
              previous_status: "in_progress",
              new_status: "cancelled",
            },
          ],
          error: null,
        };
      },
    },
  });

  assert.equal(resCancelled.status, 200);
  const dataCancelled = await resCancelled.json();
  assert.equal(dataCancelled.updated, true);
  assert.equal(dataCancelled.newStatus, "cancelled");
});

test("9. Conclui próximo passo e avança etapa da jornada atomicamente", async () => {
  const req = createMockRequest({
    body: {
      nextStepId: "11111111-1111-4111-8111-111111111111",
      targetStatus: "completed",
      personJourneyId: "22222222-2222-4222-8222-222222222222",
      milestoneId: "33333333-3333-4333-8333-333333333333",
    },
  });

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
      async rpc(name, params) {
        assert.equal(name, "complete_next_step_with_optional_milestone");
        assert.equal(params.target_next_step_id, "11111111-1111-4111-8111-111111111111");
        assert.equal(params.target_person_journey_id, "22222222-2222-4222-8222-222222222222");
        assert.equal(params.target_milestone_id, "33333333-3333-4333-8333-333333333333");

        return {
          data: {
            next_step_id: "11111111-1111-4111-8111-111111111111",
            person_id: "77777777-7777-4777-8777-777777777777",
            previous_status: "in_progress",
            new_status: "completed",
            journey_completed: false,
          },
          error: null,
        };
      },
    },
  });

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.updated, true);
  assert.equal(data.previousStatus, "in_progress");
  assert.equal(data.newStatus, "completed");
  assert.equal(data.journeyCompleted, false);
});

test("10. Comportamento idempotente com situação idêntica", async () => {
  const req = createMockRequest({
    body: {
      nextStepId: "11111111-1111-4111-8111-111111111111",
      targetStatus: "in_progress",
    },
  });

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
    revalidate: () => {},
    supabaseClient: {
      async rpc() {
        return {
          data: [
            {
              next_step_id: "11111111-1111-4111-8111-111111111111",
              person_id: "77777777-7777-4777-8777-777777777777",
              church_id: "44444444-4444-4444-8444-444444444444",
              previous_status: "in_progress",
              new_status: "in_progress",
            },
          ],
          error: null,
        };
      },
    },
  });

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.updated, true);
  assert.equal(data.previousStatus, "in_progress");
  assert.equal(data.newStatus, "in_progress");
});

test("11. Retorna 500 se o banco não confirmar a atualização na resposta", async () => {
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
    "A atualização não foi confirmada pelo servidor.",
  );
});
