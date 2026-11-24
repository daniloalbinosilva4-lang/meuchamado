import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { handleSelectChurch, handleDeleteActiveChurch } from "../src/app/api/auth/select-church/route";
import {
  selectCurrentMembership,
  type ChurchMembershipCandidate,
} from "../src/lib/auth/current-church-context-selection";
import { ACTIVE_CHURCH_COOKIE } from "../src/lib/auth/active-church-cookie";
import { handleGetMyChurches } from "../src/lib/auth/my-churches";
import {
  createTeamInvitationToken,
  digestTeamInvitationToken,
  isValidTeamInvitationToken,
} from "../src/lib/auth/team-invitation-token";

const CHURCH_A = "11111111-1111-4111-8111-111111111111";
const CHURCH_B = "22222222-2222-4222-8222-222222222222";
const USER_A = "aaaa1111-1111-4111-8111-111111111111";

function createSelectChurchRequest(churchId: string, origin = "https://www.meuchamado.org") {
  return new NextRequest("https://www.meuchamado.org/api/auth/select-church", {
    method: "POST",
    headers: {
      origin,
      host: "www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({ churchId }),
  });
}

function createMockSupabaseForSelect(options: {
  userId?: string;
  profileStatus?: string;
  membership?: { id: string; role: string } | null;
}) {
  return {
    auth: {
      getUser: async () => ({
        data: { user: options.userId ? { id: options.userId } : null },
        error: options.userId ? null : { message: "No session" },
      }),
    },
    from: (_table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { status: options.profileStatus ?? "active" },
            error: null,
          }),
          eq: () => ({
            eq: () => ({
              not: () => ({
                maybeSingle: async () => ({
                  data: options.membership ?? null,
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };
}

test("Fase 31: 1. Seleção de Igreja - Sucesso para igreja com vínculo ativo", async () => {
  const req = createSelectChurchRequest(CHURCH_A);
  const mockClient = createMockSupabaseForSelect({
    userId: USER_A,
    profileStatus: "active",
    membership: { id: "mem-1", role: "pastor" },
  });

  const res = await handleSelectChurch(req, { supabaseClient: mockClient as never });
  assert.strictEqual(res.status, 200);

  const data = await res.json();
  assert.strictEqual(data.ok, true);
  assert.strictEqual(data.churchId, CHURCH_A);
  assert.strictEqual(data.role, "pastor");

  const setCookie = res.headers.get("set-cookie");
  assert.ok(setCookie?.includes(ACTIVE_CHURCH_COOKIE));
  assert.ok(setCookie?.includes(CHURCH_A));
});

test("Fase 31: 2. Isolamento Multi-Tenant - Bloqueia seleção de igreja não autorizada (Cross-tenant)", async () => {
  const req = createSelectChurchRequest(CHURCH_B);
  // O usuário USER_A tenta selecionar CHURCH_B, mas não possui membership lá
  const mockClient = createMockSupabaseForSelect({
    userId: USER_A,
    profileStatus: "active",
    membership: null, // Sem membership em CHURCH_B
  });

  const res = await handleSelectChurch(req, { supabaseClient: mockClient as never });
  assert.strictEqual(res.status, 403);

  const data = await res.json();
  assert.strictEqual(data.error, "Acesso não autorizado para esta igreja.");
});

test("Fase 31: 3. Isolamento Multi-Tenant - Bloqueia usuário com perfil inativo/suspenso", async () => {
  const req = createSelectChurchRequest(CHURCH_A);
  const mockClient = createMockSupabaseForSelect({
    userId: USER_A,
    profileStatus: "suspended",
    membership: { id: "mem-1", role: "pastor" },
  });

  const res = await handleSelectChurch(req, { supabaseClient: mockClient as never });
  assert.strictEqual(res.status, 403);

  const data = await res.json();
  assert.strictEqual(data.error, "Perfil inativo ou não autorizado.");
});

test("Fase 31: 4. Resolução de contexto multi-tenant protege contra cookie forjado", () => {
  const memberships: ChurchMembershipCandidate[] = [
    {
      id: "mem-church-a",
      church_id: CHURCH_A,
      person_id: "person-a",
      role: "pastor",
      status: "active",
      is_primary: true,
      accepted_at: "2026-01-01T00:00:00Z",
    },
  ];

  // Tentativa do usuário de enviar cookie de CHURCH_B (onde não é membro)
  const selection = selectCurrentMembership(memberships, CHURCH_B);

  // O sistema NÃO seleciona CHURCH_B; faz fallback seguro para a congregação legítima (CHURCH_A)
  assert.strictEqual(selection.ok, true);
  if (selection.ok) {
    assert.strictEqual(selection.membership.church_id, CHURCH_A);
    assert.strictEqual(selection.membership.id, "mem-church-a");
  }
});

test("Fase 31: 5. Resolução de contexto multi-tenant rejeita membros com convite pendente", () => {
  const memberships: ChurchMembershipCandidate[] = [
    {
      id: "mem-church-pending",
      church_id: CHURCH_A,
      person_id: "person-a",
      role: "pastor",
      status: "pending", // ainda não aceito
      is_primary: true,
      accepted_at: null,
    },
  ];

  const selection = selectCurrentMembership(memberships, CHURCH_A);
  assert.strictEqual(selection.ok, false);
  if (!selection.ok) {
    assert.strictEqual(selection.reason, "membership_missing");
  }
});

test("Fase 31: 6. Validação e Hashing de Token de Convite de Equipe", () => {
  const validToken = createTeamInvitationToken();
  assert.strictEqual(isValidTeamInvitationToken(validToken), true);

  const digest1 = digestTeamInvitationToken(validToken);
  const digest2 = digestTeamInvitationToken(validToken);
  assert.strictEqual(digest1, digest2, "Digest SHA-256 de token deve ser determinístico");
  assert.ok(digest1.startsWith("\\x"), "Digest do Postgres bytea deve iniciar com \\x");
  assert.strictEqual(digest1.length, 66, "Bytea hex digest deve ter 66 caracteres (\\x + 64 hex)");

  assert.strictEqual(isValidTeamInvitationToken("invalid-short-token"), false);
  assert.strictEqual(isValidTeamInvitationToken(""), false);
});

test("Fase 31: 7. Limpeza de Cookie Ativo ao deslogar ou trocar", async () => {
  const req = new NextRequest("https://www.meuchamado.org/api/auth/select-church", {
    method: "DELETE",
    headers: {
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
    },
  });

  const res = await handleDeleteActiveChurch(req);
  assert.strictEqual(res.status, 200);

  const setCookie = res.headers.get("set-cookie");
  assert.ok(setCookie?.includes(ACTIVE_CHURCH_COOKIE));
  assert.ok(setCookie?.includes("Max-Age=0") || setCookie?.includes("max-age=0"));
});

test("Pacote Multi-Igreja: 8. Carrega 2 igrejas vinculadas ao mesmo usuário (sem 403 mesmo sem preferência prévia) e alterna igreja ativa", async () => {
  const memberships = [
    {
      church_id: CHURCH_A,
      role: "owner",
      is_primary: true,
      status: "active",
      accepted_at: "2026-10-01T00:00:00Z",
    },
    {
      church_id: CHURCH_B,
      role: "owner",
      is_primary: false,
      status: "active",
      accepted_at: "2026-11-21T00:00:00Z",
    },
  ];
  const churchRows = [
    { id: CHURCH_A, name: "Teste Church" },
    { id: CHURCH_B, name: "Paz Church Mogi das Cruzes" },
  ];

  const mockSupabaseForList = {
    auth: {
      getUser: async () => ({
        data: { user: { id: USER_A } },
        error: null,
      }),
    },
    from: (table: string) => {
      if (table === "church_memberships") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                not: async () => ({ data: memberships, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "churches") {
        return {
          select: () => ({
            in: async (_col: string, ids: string[]) => ({
              data: churchRows.filter((c) => ids.includes(c.id)),
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  // 1) Carregamento inicial sem cookie retorna ambas as igrejas e prioriza a primary
  const initialRes = await handleGetMyChurches({
    supabaseClient: mockSupabaseForList as never,
    preferredChurchId: null,
  });

  assert.strictEqual(initialRes.status, 200);
  assert.strictEqual(initialRes.body.currentChurchId, CHURCH_A);
  assert.strictEqual(initialRes.body.churches.length, 2);
  assert.deepStrictEqual(
    initialRes.body.churches.map((c) => c.name),
    ["Teste Church", "Paz Church Mogi das Cruzes"],
  );

  // 2) Usuário alterna para CHURCH_B (Paz Church Mogi das Cruzes) via /api/auth/select-church
  const switchReq = createSelectChurchRequest(CHURCH_B);
  const mockSupabaseForSwitch = createMockSupabaseForSelect({
    userId: USER_A,
    profileStatus: "active",
    membership: { id: "mem-paz-mogi", role: "owner" },
  });

  const switchRes = await handleSelectChurch(switchReq, {
    supabaseClient: mockSupabaseForSwitch as never,
  });
  assert.strictEqual(switchRes.status, 200);
  const switchPayload = await switchRes.json();
  assert.strictEqual(switchPayload.churchId, CHURCH_B);

  const switchCookieHeader = switchRes.headers.get("set-cookie");
  assert.ok(switchCookieHeader?.includes(`${ACTIVE_CHURCH_COOKIE}=${CHURCH_B}`));

  // 3) Reload seguinte passa o novo cookie active_church_id = CHURCH_B e mantém as 2 igrejas no seletor
  const reloadedRes = await handleGetMyChurches({
    supabaseClient: mockSupabaseForList as never,
    preferredChurchId: CHURCH_B,
  });
  assert.strictEqual(reloadedRes.status, 200);
  assert.strictEqual(reloadedRes.body.currentChurchId, CHURCH_B);
  assert.strictEqual(reloadedRes.body.churches.length, 2);
});

test("Pacote Multi-Igreja: 9. Carregamento resolve ambiguidade (2 igrejas sem primary marcada) usando adminClient fallback sem retornar 403", async () => {
  const ambiguousMemberships = [
    {
      church_id: CHURCH_A,
      role: "owner",
      is_primary: false,
      status: "active",
      accepted_at: "2026-10-01T00:00:00Z",
    },
    {
      church_id: CHURCH_B,
      role: "owner",
      is_primary: false,
      status: "active",
      accepted_at: "2026-11-21T00:00:00Z",
    },
  ];
  const churchRows = [
    { id: CHURCH_A, name: "Teste Church" },
    { id: CHURCH_B, name: "Paz Church Mogi das Cruzes" },
  ];

  const userClient = {
    auth: {
      getUser: async () => ({
        data: { user: { id: USER_A } },
        error: null,
      }),
    },
    from: (table: string) => {
      if (table === "church_memberships") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                not: async () => ({ data: ambiguousMemberships, error: null }),
              }),
            }),
          }),
        };
      }
      // Simula RLS vazia no client comum
      return {
        select: () => ({
          in: async () => ({ data: [], error: null }),
        }),
      };
    },
  };

  const adminClient = {
    auth: userClient.auth,
    from: () => ({
      select: () => ({
        in: async (_col: string, ids: string[]) => ({
          data: churchRows.filter((c) => ids.includes(c.id)),
          error: null,
        }),
      }),
    }),
  };

  const res = await handleGetMyChurches({
    supabaseClient: userClient as never,
    adminClient: adminClient as never,
    preferredChurchId: null,
  });

  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.churches.length, 2);
  assert.ok(res.body.currentChurchId);
});
