import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { handleSelectChurch, handleDeleteActiveChurch } from "../src/app/api/auth/select-church/route";
import { selectCurrentMembership } from "../src/lib/auth/current-church-context-selection";
import { ACTIVE_CHURCH_COOKIE } from "../src/lib/auth/active-church-cookie";

test("Pacote 75.34 — 1. Múltiplos vínculos legítimos: prioriza cookie ativo válido", () => {
  const memberships = [
    {
      id: "mem-1",
      church_id: "11111111-1111-4111-8111-111111111111",
      role: "admin",
      status: "active",
      is_primary: true,
      accepted_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "mem-2",
      church_id: "22222222-2222-4222-8222-222222222222",
      role: "leader",
      status: "active",
      is_primary: false,
      accepted_at: "2026-02-01T00:00:00Z",
    },
  ];

  // Se o cookie aponta para a segunda igreja, o contexto deve resolver para a segunda igreja
  const result = selectCurrentMembership(memberships, "22222222-2222-4222-8222-222222222222");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.membership.church_id, "22222222-2222-4222-8222-222222222222");
    assert.equal(result.membership.role, "leader");
  }
});

test("Pacote 75.34 — 2. Múltiplos vínculos legítimos: fallback para primária quando cookie ausente", () => {
  const memberships = [
    {
      id: "mem-1",
      church_id: "11111111-1111-4111-8111-111111111111",
      role: "admin",
      status: "active",
      is_primary: true,
      accepted_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "mem-2",
      church_id: "22222222-2222-4222-8222-222222222222",
      role: "leader",
      status: "active",
      is_primary: false,
      accepted_at: "2026-02-01T00:00:00Z",
    },
  ];

  const result = selectCurrentMembership(memberships, null);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.membership.church_id, "11111111-1111-4111-8111-111111111111");
    assert.equal(result.membership.is_primary, true);
  }
});

test("Pacote 75.34 — 3. Bloqueio de troca de contexto para igreja sem vínculo legítimo", async () => {
  const mockClient = {
    auth: {
      getUser: async () => ({
        data: { user: { id: "user-123" } },
        error: null,
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { status: "active" },
            error: null,
          }),
          eq: () => ({
            eq: () => ({
              not: () => ({
                maybeSingle: async () => ({
                  data: null, // Sem vínculo para esta igreja
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const req = new NextRequest("http://localhost:3000/api/auth/select-church", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      churchId: "99999999-9999-4999-8999-999999999999",
    }),
  });

  const res = await handleSelectChurch(req, { supabaseClient: mockClient as any });
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.error, "Acesso não autorizado para esta igreja.");
});

test("Pacote 75.34 — 4. Sessão expirada retorna 401 unauthenticated com no-store", async () => {
  const mockClient = {
    auth: {
      getUser: async () => ({
        data: { user: null },
        error: { message: "JWT expired" },
      }),
    },
    from: () => ({ select: () => ({}) }),
  };

  const req = new NextRequest("http://localhost:3000/api/auth/select-church", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      churchId: "11111111-1111-4111-8111-111111111111",
    }),
  });

  const res = await handleSelectChurch(req, { supabaseClient: mockClient as any });
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});

test("Pacote 75.34 — 5. Limpeza de contexto no logout remove cookie com maxAge: 0", async () => {
  const req = new NextRequest("http://localhost:3000/api/auth/select-church", {
    method: "DELETE",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
    },
  });

  const res = await handleDeleteActiveChurch(req);
  assert.equal(res.status, 200);

  const setCookie = res.headers.get("set-cookie");
  assert.ok(setCookie);
  assert.match(setCookie, new RegExp(`${ACTIVE_CHURCH_COOKIE}=;`));
  assert.match(setCookie, /Max-Age=0/i);
});
