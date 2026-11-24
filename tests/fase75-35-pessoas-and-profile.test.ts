import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { handleCreatePerson } from "../src/app/api/pessoas/route";
import { createPerson } from "../src/app/pessoas/actions";

const CHURCH_ID = "11111111-1111-4111-8111-111111111111";

function createMockContext() {
  return {
    ok: true as const,
    context: {
      authUserId: "auth-123",
      churchId: CHURCH_ID,
      membershipId: "mem-123",
      personId: "person-123",
      role: "pastor",
      displayName: "Pastor Teste",
    },
  };
}

test("Pacote 75.35 — 1. API POST /api/pessoas retorna 409 amigável em caso de e-mail duplicado (23505)", async () => {
  const mockAdminClient = {
    from: () => ({
      insert: () => ({
        select: () => ({
          single: async () => ({
            data: null,
            error: { code: "23505", message: "duplicate key value violates unique constraint" },
          }),
        }),
      }),
    }),
  };

  const req = new NextRequest("http://localhost:3000/api/pessoas", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      full_name: "Irmão Teste",
      email: "duplicado@meuchamado.org",
      situation: "active",
    }),
  });

  const res = await handleCreatePerson(req, {
    adminSupabaseClient: mockAdminClient as any,
    contextResult: createMockContext() as any,
  });

  assert.equal(res.status, 409);
  const data = await res.json();
  assert.equal(data.message, "Já existe uma pessoa cadastrada com este e-mail nesta congregação.");
});

test("Pacote 75.35 — 2. Server Action createPerson retorna erro explicativo em caso de duplicidade", async () => {
  const mockAdminClient = {
    from: () => ({
      insert: () => ({
        select: () => ({
          single: async () => ({
            data: null,
            error: { code: "23505", message: "duplicate key value violates unique constraint" },
          }),
        }),
      }),
    }),
  };

  const formData = new FormData();
  formData.set("full_name", "Irmão Teste");
  formData.set("email", "duplicado@meuchamado.org");
  formData.set("situation", "active");

  const result = await createPerson(formData, {
    supabaseClient: mockAdminClient as any,
    adminClient: mockAdminClient as any,
    contextResult: createMockContext() as any,
  });

  assert.equal(result.error, "Já existe uma pessoa cadastrada com este e-mail nesta congregação.");
});
