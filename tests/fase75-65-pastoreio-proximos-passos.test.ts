import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handleCreateNextStep } from "../src/app/api/next-steps/route";
import { NextRequest } from "next/server";

describe("Pacote 75.65 — Pastoreio, Próximos Passos e Idempotência", () => {
  const validPersonId = "11111111-1111-4111-8111-111111111111";
  const validMilestoneId = "22222222-2222-4222-8222-222222222222";
  const churchId = "33333333-3333-4333-8333-333333333333";

  const mockContext = {
    ok: true as const,
    context: {
      userId: "pastor-user",
      churchId,
      membershipId: "mem-01",
      role: "pastor" as const,
      permissions: ["manage_next_steps", "manage_journey"],
      isSuperAdmin: false,
    },
  };

  it("cria próximo passo com sucesso utilizando RPC v2 e revalida rotas", async () => {
    let rpcCalledWith: any = null;
    const revalidatedPaths: string[] = [];

    const fakeClient = {
      rpc: async (name: string, params: Record<string, unknown>) => {
        rpcCalledWith = { name, params };
        return {
          data: [
            {
              next_step_id: "55555555-5555-4555-8555-555555555555",
              person_id: validPersonId,
              church_id: churchId,
            },
          ],
          error: null,
        };
      },
    };

    const futureDate = new Date(Date.now() + 86400000 * 5).toISOString();

    const clientRequestId = "99999999-9999-4999-8999-999999999999";

    const request = new NextRequest("http://localhost:3000/api/next-steps", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        personId: validPersonId,
        title: "Agendar conversa pastoral sobre dons",
        description: "Alinhar expectativas e integrar no ministério de louvor",
        reason: "Conclusão recente do marco",
        priority: "high",
        dueAt: futureDate,
        clientRequestId,
        milestoneId: validMilestoneId,
        actionKey: "spiritual_gifts_test",
      }),
    });

    const response = await handleCreateNextStep(request, {
      supabaseClient: fakeClient as any,
      contextResult: mockContext as any,
      revalidate: (path: string) => revalidatedPaths.push(path),
    });

    assert.equal(response.status, 201);
    const json = await response.json();
    assert.equal(json.nextStepId, "55555555-5555-4555-8555-555555555555");
    assert.equal(rpcCalledWith.name, "create_manual_next_step_v2");
    assert.equal(rpcCalledWith.params.client_request_id, clientRequestId);
    assert.equal(rpcCalledWith.params.step_priority, "high");
    assert.ok(revalidatedPaths.includes("/central-pastoral"));
    assert.ok(revalidatedPaths.includes(`/pessoas/${validPersonId}`));
  });

  it("rejeita prioridades fora do domínio canônico (low, medium, high, urgent)", async () => {
    const request = new NextRequest("http://localhost:3000/api/next-steps", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        personId: validPersonId,
        title: "Passo com prioridade inválida",
        priority: "critical_urgent_now",
        clientRequestId: "88888888-8888-4888-8888-888888888888",
      }),
    });

    const response = await handleCreateNextStep(request, {
      contextResult: mockContext as any,
    });

    assert.equal(response.status, 400);
    const json = await response.json();
    assert.match(json.message, /Prioridade inválida/);
  });

  it("rejeita data de vencimento no passado", async () => {
    const pastDate = new Date(Date.now() - 3600000).toISOString();

    const request = new NextRequest("http://localhost:3000/api/next-steps", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        personId: validPersonId,
        title: "Passo no passado",
        priority: "medium",
        dueAt: pastDate,
        clientRequestId: "77777777-7777-4777-8777-777777777777",
      }),
    });

    const response = await handleCreateNextStep(request, {
      contextResult: mockContext as any,
    });

    assert.equal(response.status, 400);
    const json = await response.json();
    assert.match(json.message, /O prazo deve ser uma data futura/);
  });
});
