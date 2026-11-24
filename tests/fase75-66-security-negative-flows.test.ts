import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handleCreateNextStep } from "../src/app/api/next-steps/route";
import { handleCompleteMilestone } from "../src/app/api/journey/milestones/complete/route";
import { handleChangeStatus } from "../src/app/api/next-steps/status/route";
import { NextRequest } from "next/server";

describe("Pacote 75.66 — Segurança, Proteção de Origem e Fluxos Negativos", () => {
  const validPersonId = "11111111-1111-4111-8111-111111111111";
  const validStepId = "22222222-2222-4222-8222-222222222222";
  const validMilestoneId = "33333333-3333-4333-8333-333333333333";
  const validJourneyId = "44444444-4444-4444-8444-444444444444";
  const validRequestId = "55555555-5555-4555-8555-555555555555";

  it("bloqueia requisição com origem espúria (Cross-Origin Request Forgery)", async () => {
    const request = new NextRequest("http://localhost:3000/api/next-steps", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil-attacker.com",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        personId: validPersonId,
        title: "Tentativa de injeção externa",
        priority: "urgent",
        clientRequestId: validRequestId,
      }),
    });

    const response = await handleCreateNextStep(request);
    assert.equal(response.status, 403);
    const json = await response.json();
    assert.match(json.message, /Origem da solicitação não autorizada/);
  });

  it("rejeita payload com tamanho anormalmente grande (Prevenção DoS / Buffer)", async () => {
    const request = new NextRequest("http://localhost:3000/api/next-steps", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "content-length": "999999",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        personId: validPersonId,
        title: "Payload gigante",
        priority: "low",
        clientRequestId: validRequestId,
      }),
    });

    const response = await handleCreateNextStep(request);
    assert.equal(response.status, 413);
    const json = await response.json();
    assert.match(json.message, /Solicitação muito grande/);
  });

  it("rejeita operações quando usuário não está autenticado (401)", async () => {
    const request = new NextRequest("http://localhost:3000/api/next-steps", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        personId: validPersonId,
        title: "Ação não autorizada",
        priority: "medium",
        clientRequestId: validRequestId,
      }),
    });

    const response = await handleCreateNextStep(request, {
      supabaseClient: {} as any,
      contextResult: {
        ok: false,
        reason: "unauthenticated",
        error: "Não autenticado",
      },
    });

    assert.equal(response.status, 401);
    const json = await response.json();
    assert.match(json.message, /Sua sessão expirou/);
  });

  it("sanitiza mensagens de erro do PostgreSQL sem expor infraestrutura interna", async () => {
    const fakeClient = {
      rpc: async () => ({
        data: null,
        error: {
          message: "Internal PG Error: FATAL 42P01 relation 'sensitive_schema.passwords' does not exist at line 144 stacktrace [internal]",
        },
      }),
    };

    const mockContext = {
      ok: true as const,
      context: {
        userId: "user-1",
        churchId: "11111111-1111-4111-8111-111111111111",
        membershipId: "mem-1",
        role: "pastor" as const,
        permissions: ["manage_next_steps"],
        isSuperAdmin: false,
      },
    };

    const request = new NextRequest("http://localhost:3000/api/next-steps", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        personId: validPersonId,
        title: "Teste de sanitização de erro",
        priority: "medium",
        clientRequestId: validRequestId,
      }),
    });

    const response = await handleCreateNextStep(request, {
      supabaseClient: fakeClient as any,
      contextResult: mockContext as any,
    });

    assert.equal(response.status, 500);
    const json = await response.json();
    assert.equal(
      json.message,
      "Não foi possível criar o próximo passo.",
      "A mensagem de erro deve ser genérica e segura, sem vazar texto SQL"
    );
    assert.ok(!JSON.stringify(json).includes("sensitive_schema"));
  });

  it("rejeita transição de status para status desconhecido em próximos passos", async () => {
    const request = new NextRequest("http://localhost:3000/api/next-steps/status", {
      method: "PATCH",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        nextStepId: validStepId,
        targetStatus: "invalid_state_bypass",
      }),
    });

    const response = await handleChangeStatus(request, {
      supabaseClient: {} as any,
      contextResult: {
        ok: true,
        context: {
          userId: "user-1",
          churchId: "11111111-1111-4111-8111-111111111111",
          membershipId: "mem-1",
          role: "pastor",
          permissions: ["manage_next_steps"],
          isSuperAdmin: false,
        },
      } as any,
    });

    assert.equal(response.status, 400);
    const json = await response.json();
    assert.match(json.message, /Situação inválida|Status inválido/);
  });
});
