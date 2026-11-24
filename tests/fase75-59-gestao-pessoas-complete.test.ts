import test from "node:test";
import assert from "node:assert/strict";
import { createPerson, updatePerson } from "../src/app/pessoas/actions";

function createPessoasActionsMockEnvironment() {
  const churchIdAlpha = "11111111-1111-4111-8111-111111111111";
  const churchIdBeta = "22222222-2222-4222-8222-222222222222";

  const people = [
    {
      id: "aaaa1111-1111-4111-8111-111111111111",
      church_id: churchIdAlpha,
      full_name: "Daniela Rocha",
      preferred_name: null,
      email: "daniela@alpha.org",
      phone: "11999990001",
      situation: "active",
    },
    {
      id: "bbbb2222-2222-4222-8222-222222222222",
      church_id: churchIdBeta,
      full_name: "Eduardo Beta",
      preferred_name: null,
      email: "eduardo@beta.org",
      phone: "21999990002",
      situation: "active",
    },
  ];

  const mockClient = {
    from: (table: string) => {
      let filtered = [...people];
      let currentChurchFilter: string | null = null;
      let currentIdFilter: string | null = null;

      const chain: any = {
        select: () => chain,
        eq: (col: string, val: any) => {
          if (col === "church_id") {
            currentChurchFilter = val;
            filtered = filtered.filter((p) => p.church_id === val);
          }
          if (col === "id") {
            currentIdFilter = val;
            filtered = filtered.filter((p) => p.id === val);
          }
          return chain;
        },
        maybeSingle: async () => {
          return { data: filtered[0] ?? null, error: null };
        },
        single: async () => {
          if (filtered.length === 0) return { data: null, error: { message: "Não encontrado" } };
          return { data: filtered[0], error: null };
        },
        insert: (payload: any) => {
          if (people.some((p) => p.church_id === payload.church_id && p.email && p.email === payload.email)) {
            return {
              select: () => ({
                single: async () => ({
                  data: null,
                  error: { code: "23505", message: "duplicate key value violates unique constraint" },
                }),
              }),
            };
          }
          const newPerson = {
            id: "cccc3333-3333-4333-8333-333333333333",
            ...payload,
          };
          people.push(newPerson);
          return {
            select: () => ({
              single: async () => ({ data: newPerson, error: null }),
            }),
          };
        },
        update: (payload: any) => {
          return {
            eq: (c1: string, v1: any) => ({
              eq: async (c2: string, v2: any) => {
                const match = people.find(
                  (p) => (c1 === "id" ? p.id === v1 : p.church_id === v1) &&
                         (c2 === "id" ? p.id === v2 : p.church_id === v2)
                );
                if (match) {
                  Object.assign(match, payload);
                  return { data: match, error: null };
                }
                return { data: null, error: { message: "Não encontrado" } };
              },
            }),
          };
        },
      };
      return chain;
    },
  };

  return { churchIdAlpha, churchIdBeta, people, mockClient };
}

test("Pacote 75.59 — Gestão de Pessoas: Cadastro com Sucesso e Tratamento de Duplicidade (23505)", async () => {
  const env = createPessoasActionsMockEnvironment();
  const pastorContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: env.churchIdAlpha,
      role: "pastor",
      churchName: "Igreja Alpha",
      isPendingApproval: false,
    },
  };

  // 1. Cadastro com sucesso
  const form1 = new FormData();
  form1.append("full_name", "Felipe Nascimento");
  form1.append("email", "felipe@alpha.org");
  form1.append("situation", "visitor");

  const res1 = await createPerson(form1, {
    supabaseClient: env.mockClient as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(res1.success, true);
  assert.equal(res1.person?.full_name, "Felipe Nascimento");
  assert.equal(res1.person?.situation, "visitor");

  // 2. Tentativa de cadastrar com mesmo e-mail (duplicidade 23505)
  const formDupe = new FormData();
  formDupe.append("full_name", "Outro Felipe");
  formDupe.append("email", "felipe@alpha.org");

  const resDupe = await createPerson(formDupe, {
    supabaseClient: env.mockClient as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resDupe.error, "Já existe uma pessoa cadastrada com este e-mail nesta congregação.");
});

test("Pacote 75.59 — Gestão de Pessoas: Validação de Campos Obrigatórios", async () => {
  const env = createPessoasActionsMockEnvironment();
  const pastorContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: env.churchIdAlpha,
      role: "pastor",
      churchName: "Igreja Alpha",
      isPendingApproval: false,
    },
  };

  // Nome vazio
  const formEmpty = new FormData();
  formEmpty.append("full_name", "   ");

  const resEmpty = await createPerson(formEmpty, {
    supabaseClient: env.mockClient as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resEmpty.error, "Informe o nome da pessoa.");

  // E-mail em formato inválido
  const formBadEmail = new FormData();
  formBadEmail.append("full_name", "Nome Válido");
  formBadEmail.append("email", "email-invalido-sem-arroba");

  const resBadEmail = await createPerson(formBadEmail, {
    supabaseClient: env.mockClient as any,
    contextResult: pastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resBadEmail.error, "Formato de e-mail inválido.");
});

test("Pacote 75.59 — Gestão de Pessoas: Atualização e Bloqueio Cross-Tenant", async () => {
  const env = createPessoasActionsMockEnvironment();
  const alphaPastorContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: env.churchIdAlpha,
      role: "pastor",
      churchName: "Igreja Alpha",
      isPendingApproval: false,
    },
  };

  // 1. Atualizar pessoa de Alpha com sucesso
  const formUpdate = new FormData();
  formUpdate.append("preferred_name", "Dani");
  formUpdate.append("situation", "archived");

  const resUpdate = await updatePerson("aaaa1111-1111-4111-8111-111111111111", formUpdate, {
    supabaseClient: env.mockClient as any,
    contextResult: alphaPastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resUpdate.success, true);
  const updatedPerson = env.people.find((p) => p.id === "aaaa1111-1111-4111-8111-111111111111");
  assert.equal(updatedPerson?.preferred_name, "Dani");
  assert.equal(updatedPerson?.situation, "archived");

  // 2. Tentativa de alterar pessoa pertencente à Igreja Beta (bbbb2222-2222-4222-8222-222222222222)
  const resCross = await updatePerson("bbbb2222-2222-4222-8222-222222222222", formUpdate, {
    supabaseClient: env.mockClient as any,
    contextResult: alphaPastorContext as any,
    revalidate: () => {},
  });
  assert.equal(resCross.error, "Pessoa não encontrada nesta igreja.");
});
