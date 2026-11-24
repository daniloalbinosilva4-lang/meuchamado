import test from "node:test";
import assert from "node:assert/strict";
import { createMinistry } from "../src/app/ministerios/actions";
import {
  addPersonToMinistry,
  changeMinistryMembershipRole,
  endMinistryMembership,
} from "../src/app/ministerios/[id]/actions";

function createMinistriesMockEnvironment() {
  const churchIdAlpha = "11111111-7524-0001-0001-000000000001";
  const churchIdBeta = "11111111-7524-0001-0002-000000000001";

  const ministries = [
    {
      id: "a1111111-1111-4111-8111-111111111111",
      church_id: churchIdAlpha,
      name: "Ministério de Louvor",
      description: "Equipe de música",
      is_active: true,
    },
    {
      id: "a2222222-2222-4222-8222-222222222222",
      church_id: churchIdAlpha,
      name: "Ministério Infantil",
      description: "Crianças",
      is_active: false, // Inativo
    },
    {
      id: "b3333333-3333-4333-8333-333333333333",
      church_id: churchIdBeta,
      name: "Ministério de Acolhimento",
      description: "Recepção",
      is_active: true,
    },
  ];

  const people = [
    {
      id: "c1111111-1111-4111-8111-111111111111",
      church_id: churchIdAlpha,
      full_name: "Lucas Voluntário",
      situation: "active",
    },
    {
      id: "c2222222-2222-4222-8222-222222222222",
      church_id: churchIdAlpha,
      full_name: "Roberto Arquivado",
      situation: "archived",
    },
    {
      id: "c3333333-3333-4333-8333-333333333333",
      church_id: churchIdBeta,
      full_name: "Mateus de Beta",
      situation: "active",
    },
  ];

  const memberships: Array<{
    id: string;
    church_id: string;
    ministry_id: string;
    person_id: string;
    role: string;
    status: string;
  }> = [];

  const mockSupabase = {
    from: (table: string) => {
      let filteredMinistries = [...ministries];
      let filteredPeople = [...people];
      let filteredMemberships = [...memberships];
      let currentTable = table;

      const chain: any = {
        select: (cols?: string) => chain,
        eq: (col: string, val: any) => {
          if (currentTable === "ministries") {
            filteredMinistries = filteredMinistries.filter((m: any) => m[col] === val);
          } else if (currentTable === "people") {
            filteredPeople = filteredPeople.filter((p: any) => p[col] === val);
          } else if (currentTable === "ministry_memberships") {
            filteredMemberships = filteredMemberships.filter((mm: any) => mm[col] === val);
          }
          return chain;
        },
        maybeSingle: async () => {
          if (currentTable === "ministries") {
            return { data: filteredMinistries[0] ?? null, error: null };
          }
          if (currentTable === "people") {
            return { data: filteredPeople[0] ?? null, error: null };
          }
          if (currentTable === "ministry_memberships") {
            return { data: filteredMemberships[0] ?? null, error: null };
          }
          return { data: null, error: null };
        },
        insert: async (payload: any) => {
          if (currentTable === "ministries") {
            // Verificar nome duplicado no tenant
            const dupe = ministries.find((m) => m.church_id === payload.church_id && m.name === payload.name);
            if (dupe) {
              return { error: { code: "23505", message: "Duplicate ministry name" } };
            }
            const newMin = {
              id: `min-${Date.now()}`,
              ...payload,
            };
            ministries.push(newMin);
            return { error: null };
          }
          if (currentTable === "ministry_memberships") {
            const newMm = {
              id: "mem11111-1111-4111-8111-111111111111",
              ...payload,
            };
            memberships.push(newMm);
            return { error: null };
          }
          return { error: null };
        },
        update: (payload: any) => {
          return {
            eq: (c1: string, v1: any) => ({
              eq: (c2: string, v2: any) => ({
                eq: (c3: string, v3: any) => ({
                  select: () => ({
                    maybeSingle: async () => {
                      const match = memberships.find(
                        (mm: any) => mm[c1] === v1 && mm[c2] === v2 && mm[c3] === v3
                      );
                      if (match) {
                        Object.assign(match, payload);
                        return { data: match, error: null };
                      }
                      return { data: null, error: null };
                    },
                  }),
                }),
              }),
            }),
          };
        },
      };
      return chain;
    },
  };

  return {
    churchIdAlpha,
    churchIdBeta,
    ministries,
    people,
    memberships,
    mockSupabase,
  };
}

test("Pacote 75.49 — Ministérios: Criação com Sucesso e Tratamento de Nome Duplicado", async () => {
  const env = createMinistriesMockEnvironment();
  const pastorContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: env.churchIdAlpha,
      role: "pastor",
      churchName: "Igreja Esperança Viva",
      isPendingApproval: false,
    },
  };

  // 1. Criação com sucesso
  const formData = new FormData();
  formData.append("name", "Ministério de Mídia e Comunicação");
  formData.append("description", "Transmissões e redes");

  const res1 = await createMinistry(formData, {
    supabaseClient: env.mockSupabase as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(res1.success, true);
  assert.ok(env.ministries.some((m) => m.name === "Ministério de Mídia e Comunicação"));

  // 2. Tentativa de criar duplicado na mesma igreja
  const resDupe = await createMinistry(formData, {
    supabaseClient: env.mockSupabase as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resDupe.error, "Já existe um ministério com esse nome nesta igreja.");
});

test("Pacote 75.49 — Ministérios: Adição de Pessoa e Bloqueio para Pessoa Arquivada ou Ministério Inativo", async () => {
  const env = createMinistriesMockEnvironment();
  const pastorContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: env.churchIdAlpha,
      role: "pastor",
      churchName: "Igreja Esperança Viva",
      isPendingApproval: false,
    },
  };

  const activeMinId = "a1111111-1111-4111-8111-111111111111";
  const inactiveMinId = "a2222222-2222-4222-8222-222222222222";
  const activePersonId = "c1111111-1111-4111-8111-111111111111";
  const archivedPersonId = "c2222222-2222-4222-8222-222222222222";

  // 1. Bloqueio ao vincular a ministério inativo
  const resInactive = await addPersonToMinistry(inactiveMinId, activePersonId, "member", {
    supabaseClient: env.mockSupabase as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resInactive.error, "Não é possível adicionar participantes a um ministério inativo.");

  // 2. Bloqueio ao vincular pessoa arquivada
  const resArchived = await addPersonToMinistry(activeMinId, archivedPersonId, "member", {
    supabaseClient: env.mockSupabase as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resArchived.error, "Pessoas arquivadas não podem ser vinculadas a ministérios.");

  // 3. Sucesso ao vincular pessoa ativa a ministério ativo
  const resSuccess = await addPersonToMinistry(activeMinId, activePersonId, "member", {
    supabaseClient: env.mockSupabase as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resSuccess.success, true);
  assert.equal(env.memberships.length, 1);
  assert.equal(env.memberships[0].person_id, activePersonId);
});

test("Pacote 75.49 — Ministérios: Bloqueio Rigoroso Cross-Tenant", async () => {
  const env = createMinistriesMockEnvironment();
  const pastorAlphaContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: env.churchIdAlpha, // Igreja Alpha
      role: "pastor",
      churchName: "Igreja Esperança Viva",
      isPendingApproval: false,
    },
  };

  const activeMinAlpha = "a1111111-1111-4111-8111-111111111111";
  const personBeta = "c3333333-3333-4333-8333-333333333333";
  const minBeta = "b3333333-3333-4333-8333-333333333333";
  const personAlpha = "c1111111-1111-4111-8111-111111111111";

  // Tentativa de vincular pessoa de Beta ao ministério de Alpha
  const res1 = await addPersonToMinistry(activeMinAlpha, personBeta, "member", {
    supabaseClient: env.mockSupabase as any,
    contextResult: pastorAlphaContext as any,
    revalidate: () => {},
  });
  assert.equal(res1.error, "Pessoa não encontrada ou não pertence a esta igreja.");

  // Tentativa de vincular pessoa de Alpha ao ministério de Beta
  const res2 = await addPersonToMinistry(minBeta, personAlpha, "member", {
    supabaseClient: env.mockSupabase as any,
    contextResult: pastorAlphaContext as any,
    revalidate: () => {},
  });
  assert.equal(res2.error, "Ministério não encontrado ou não pertence a esta igreja.");
});
