import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { handleAssignResponsible as POST } from "../src/app/api/journey/responsible/route";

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
            membershipId: "22222222-2222-4222-8222-222222222222",
          });

  return new NextRequest("https://www.meuchamado.org/api/journey/responsible", {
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

test("3. Rejeita JSON malformado e UUIDs inválidos (400 bad request)", async () => {
  // JSON malformado
  const reqBadJson = createMockRequest({ rawBody: "not-json" });
  const resBadJson = await POST(reqBadJson);
  assert.equal(resBadJson.status, 400);
  assert.equal((await resBadJson.json()).message, "Dados inválidos.");

  // personJourneyId inválido
  const reqBadJourney = createMockRequest({
    body: {
      personJourneyId: "invalid-uuid",
      membershipId: "22222222-2222-4222-8222-222222222222",
    },
  });
  const resBadJourney = await POST(reqBadJourney);
  assert.equal(resBadJourney.status, 400);
  assert.equal((await resBadJourney.json()).message, "Jornada inválida.");

  // membershipId inválido (não nulo mas não UUID)
  const reqBadMembership = createMockRequest({
    body: {
      personJourneyId: "11111111-1111-4111-8111-111111111111",
      membershipId: "invalid-membership-uuid",
    },
  });
  const resBadMembership = await POST(reqBadMembership);
  assert.equal(resBadMembership.status, 400);
  assert.equal((await resBadMembership.json()).message, "Líder selecionado inválido.");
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

test("6. Trata erro de permissão retornado pelo banco (403 forbidden)", async () => {
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "33333333-3333-4333-8333-333333333333",
      role: "member" as const,
      userId: "44444444-4444-4444-8444-444444444444",
      membershipId: "55555555-5555-4555-8555-555555555555",
    },
  };

  const req = createMockRequest();
  const res = await POST(req, {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "Você não possui permissão para definir o responsável." },
        };
      },
    },
  });

  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Você não possui permissão para definir o responsável.");
});

test("7. Trata e sanitiza erros conhecidos de isolamento e regras de negócio", async () => {
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "33333333-3333-4333-8333-333333333333",
      role: "pastor" as const,
      userId: "44444444-4444-4444-8444-444444444444",
      membershipId: "55555555-5555-4555-8555-555555555555",
    },
  };

  // Jornada de outra igreja / não encontrada
  const resNotFound = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "A jornada informada não foi encontrada." },
        };
      },
    },
  });
  assert.equal(resNotFound.status, 400);
  assert.equal((await resNotFound.json()).message, "A jornada informada não foi encontrada.");

  // Jornada encerrada
  const resClosed = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "Não é possível alterar o responsável de uma jornada encerrada." },
        };
      },
    },
  });
  assert.equal(resClosed.status, 400);
  assert.equal(
    (await resClosed.json()).message,
    "Não é possível alterar o responsável de uma jornada encerrada.",
  );

  // Líder de outra igreja / indisponível (isolamento entre igrejas)
  const resUnavailable = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "O líder selecionado não está disponível para esta igreja." },
        };
      },
    },
  });
  assert.equal(resUnavailable.status, 400);
  assert.equal(
    (await resUnavailable.json()).message,
    "O líder selecionado não está disponível para esta igreja.",
  );

  // Erro interno não exposto
  const resInternal = await POST(createMockRequest(), {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "fatal: table journey_events corruption or secret leaked" },
        };
      },
    },
  });
  assert.equal(resInternal.status, 500);
  assert.equal(
    (await resInternal.json()).message,
    "Não foi possível definir o responsável pela jornada.",
  );
});

test("8. Atribui novo responsável com sucesso (200 OK) e aciona revalidação", async () => {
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
        assert.equal(name, "assign_journey_responsible");
        assert.equal(params.target_person_journey_id, "11111111-1111-4111-8111-111111111111");
        assert.equal(params.target_membership_id, "22222222-2222-4222-8222-222222222222");

        return {
          data: [
            {
              person_journey_id: "11111111-1111-4111-8111-111111111111",
              person_id: "66666666-6666-4666-8666-666666666666",
              church_id: "33333333-3333-4333-8333-333333333333",
              previous_responsible_person_id: "77777777-7777-4777-8777-777777777777",
              responsible_person_id: "88888888-8888-4888-8888-888888888888",
              responsible_name: "Pr. Marcos Silva",
              assignment_cleared: false,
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
  assert.equal(data.assigned, true);
  assert.equal(data.personJourneyId, "11111111-1111-4111-8111-111111111111");
  assert.equal(data.personId, "66666666-6666-4666-8666-666666666666");
  assert.equal(data.previousResponsiblePersonId, "77777777-7777-4777-8777-777777777777");
  assert.equal(data.responsiblePersonId, "88888888-8888-4888-8888-888888888888");
  assert.equal(data.responsibleName, "Pr. Marcos Silva");
  assert.equal(data.assignmentCleared, false);

  assert.deepEqual(revalidatedPaths, [
    "/central-pastoral",
    "/pessoas",
    "/pessoas/66666666-6666-4666-8666-666666666666",
  ]);
});

test("9. Remove/desvincula responsável quando membershipId for null (200 OK)", async () => {
  const req = createMockRequest({
    body: {
      personJourneyId: "11111111-1111-4111-8111-111111111111",
      membershipId: null,
    },
  });
  const revalidatedPaths: string[] = [];

  const mockContext = {
    ok: true as const,
    context: {
      churchId: "33333333-3333-4333-8333-333333333333",
      role: "administrator" as const,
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
        assert.equal(name, "assign_journey_responsible");
        assert.equal(params.target_person_journey_id, "11111111-1111-4111-8111-111111111111");
        assert.equal(params.target_membership_id, null);

        return {
          data: [
            {
              person_journey_id: "11111111-1111-4111-8111-111111111111",
              person_id: "66666666-6666-4666-8666-666666666666",
              church_id: "33333333-3333-4333-8333-333333333333",
              previous_responsible_person_id: "88888888-8888-4888-8888-888888888888",
              responsible_person_id: null,
              responsible_name: null,
              assignment_cleared: true,
            },
          ],
          error: null,
        };
      },
    },
  });

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.assigned, true);
  assert.equal(data.responsiblePersonId, null);
  assert.equal(data.responsibleName, null);
  assert.equal(data.assignmentCleared, true);

  assert.deepEqual(revalidatedPaths, [
    "/central-pastoral",
    "/pessoas",
    "/pessoas/66666666-6666-4666-8666-666666666666",
  ]);
});

test("10. Retorna 500 se o banco não confirmar a atribuição na resposta", async () => {
  const req = createMockRequest();
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "33333333-3333-4333-8333-333333333333",
      role: "owner" as const,
      userId: "44444444-4444-4444-8444-444444444444",
      membershipId: "55555555-5555-4555-8555-555555555555",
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
    "A atribuição não foi confirmada pelo servidor.",
  );
});
