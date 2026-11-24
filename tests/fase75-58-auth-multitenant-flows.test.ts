import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { ACTIVE_CHURCH_COOKIE } from "../src/lib/auth/active-church-cookie";
import { selectCurrentMembership, type ChurchMembershipLike } from "../src/lib/auth/current-church-context-selection";
import { handleSelectChurch, handleDeleteActiveChurch } from "../src/app/api/auth/select-church/route";

test("Pacote 75.58 — Autenticação e Multi-Igrejas: Usuário sem Vínculos Ativos", () => {
  const result = selectCurrentMembership([], null);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "membership_missing");
  }
});

test("Pacote 75.58 — Autenticação e Multi-Igrejas: Usuário com Vínculo Único Seleciona Automaticamente", () => {
  const memberships: ChurchMembershipLike[] = [
    {
      id: "mem-1",
      church_id: "church-alpha",
      person_id: "person-1",
      role: "pastor",
      status: "active",
      is_primary: true,
      accepted_at: "2026-01-01T10:00:00Z",
    },
  ];

  const result = selectCurrentMembership(memberships, null);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.membership.church_id, "church-alpha");
    assert.equal(result.membership.role, "pastor");
  }
});

test("Pacote 75.58 — Autenticação e Multi-Igrejas: Múltiplos Vínculos com Seleção por Cookie", () => {
  const memberships: ChurchMembershipLike[] = [
    {
      id: "mem-alpha",
      church_id: "church-alpha",
      person_id: "person-1",
      role: "pastor",
      status: "active",
      is_primary: true,
      accepted_at: "2026-01-01T10:00:00Z",
    },
    {
      id: "mem-beta",
      church_id: "church-beta",
      person_id: "person-2",
      role: "leader",
      status: "active",
      is_primary: false,
      accepted_at: "2026-02-01T10:00:00Z",
    },
  ];

  // Cookie selecionando explicitamente a igreja Beta
  const result = selectCurrentMembership(memberships, "church-beta");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.membership.church_id, "church-beta");
    assert.equal(result.membership.role, "leader");
  }
});

test("Pacote 75.58 — Autenticação e Multi-Igrejas: Cookie Espúrio Reverte com Segurança para a Primária", () => {
  const memberships: ChurchMembershipLike[] = [
    {
      id: "mem-alpha",
      church_id: "church-alpha",
      person_id: "person-1",
      role: "pastor",
      status: "active",
      is_primary: true,
      accepted_at: "2026-01-01T10:00:00Z",
    },
    {
      id: "mem-beta",
      church_id: "church-beta",
      person_id: "person-2",
      role: "leader",
      status: "active",
      is_primary: false,
      accepted_at: "2026-02-01T10:00:00Z",
    },
  ];

  // Tentativa de injetar uma igreja Gamma onde o usuário NÃO tem membership
  const result = selectCurrentMembership(memberships, "church-gamma-hacker");
  assert.equal(result.ok, true);
  if (result.ok) {
    // Reverte com segurança para a primária (church-alpha), ignorando o cookie forjado
    assert.equal(result.membership.church_id, "church-alpha");
  }
});

test("Pacote 75.58 — Autenticação e Multi-Igrejas: API POST /api/auth/select-church e DELETE Logout", async () => {
  const churchId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";

  const mockSupabase = {
    auth: {
      getUser: async () => ({
        data: { user: { id: userId, email: "pastor@alpha.org" } },
        error: null,
      }),
    },
    from: (table: string) => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        not: () => chain,
        maybeSingle: async () => {
          if (table === "user_profiles") {
            return {
              data: { status: "active" },
              error: null,
            };
          }
          if (table === "church_memberships") {
            return {
              data: {
                id: "mem-1",
                role: "pastor",
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
      return chain;
    },
  };

  // 1. POST para selecionar a igreja ativa
  const selectReq = new NextRequest("http://localhost:3000/api/auth/select-church", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({ churchId }),
  });

  const selectRes = await handleSelectChurch(selectReq, {
    supabaseClient: mockSupabase as any,
  });
  assert.equal(selectRes.status, 200);
  const setCookie = selectRes.headers.get("set-cookie");
  assert.ok(setCookie);
  assert.ok(setCookie.includes(ACTIVE_CHURCH_COOKIE));
  assert.ok(setCookie.includes(churchId));

  // 2. DELETE para deslogar da igreja ativa
  const logoutReq = new NextRequest("http://localhost:3000/api/auth/select-church", {
    method: "DELETE",
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });

  const logoutRes = await handleDeleteActiveChurch(logoutReq);
  assert.equal(logoutRes.status, 200);
  const clearCookie = logoutRes.headers.get("set-cookie");
  assert.ok(clearCookie);
  assert.ok(clearCookie.includes(ACTIVE_CHURCH_COOKIE));
  assert.ok(clearCookie.includes("Max-Age=0"));
});
