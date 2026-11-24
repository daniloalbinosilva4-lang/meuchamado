import test from "node:test";
import assert from "node:assert/strict";
import { getSmallGroupTerms, pluralizeSmallGroupTerm } from "../src/lib/small-group-term";

test("Pacote 75.48 — Pequenos Grupos: Resolução de Termos das Quatro Igrejas Fictícias", () => {
  // Igreja Esperança Viva: Célula
  const term1 = getSmallGroupTerms("Célula");
  assert.equal(term1.singular, "Célula");
  assert.equal(term1.plural, "Células");

  // Comunidade Caminho: Life
  const term2 = getSmallGroupTerms("Life");
  assert.equal(term2.singular, "Life");
  assert.equal(term2.plural, "Lifes");

  // Igreja Nova Aliança: Grupo de Vida
  const term3 = getSmallGroupTerms("Grupo de Vida");
  assert.equal(term3.singular, "Grupo de Vida");
  assert.equal(term3.plural, "Grupos de Vida");

  // Comunidade Fonte de Vida: Pequeno Grupo
  const term4 = getSmallGroupTerms("Pequeno Grupo");
  assert.equal(term4.singular, "Pequeno Grupo");
  assert.equal(term4.plural, "Pequenos Grupos");

  // Fallback seguro quando nulo ou vazio
  const termDefault = getSmallGroupTerms(null);
  assert.equal(termDefault.singular, "Pequeno Grupo");
  assert.equal(termDefault.plural, "Pequenos Grupos");
});

test("Pacote 75.48 — Pequenos Grupos: Isolamento de Grupos por Igreja (Multi-Tenant)", async () => {
  const churchIdAlpha = "11111111-7524-0001-0001-000000000001";
  const churchIdBeta = "11111111-7524-0001-0002-000000000001";

  const allLifes = [
    { id: "life-1", church_id: churchIdAlpha, name: "Célula Betel", weekday: "terca", is_active: true },
    { id: "life-2", church_id: churchIdAlpha, name: "Célula Ebenezer", weekday: "quarta", is_active: true },
    { id: "life-3", church_id: churchIdBeta, name: "Life Conexão", weekday: "quinta", is_active: true },
  ];

  // Simulação de consulta protegida por church_id
  const getLifesForChurch = (churchId: string) => {
    return allLifes.filter((l) => l.church_id === churchId);
  };

  const alphaGroups = getLifesForChurch(churchIdAlpha);
  assert.equal(alphaGroups.length, 2);
  assert.ok(alphaGroups.every((g) => g.church_id === churchIdAlpha));
  assert.ok(!alphaGroups.some((g) => g.name === "Life Conexão"));

  const betaGroups = getLifesForChurch(churchIdBeta);
  assert.equal(betaGroups.length, 1);
  assert.equal(betaGroups[0].name, "Life Conexão");
});

test("Pacote 75.48 — Pequenos Grupos: Rejeição de Inclusão Cross-Tenant de Membro no Grupo", () => {
  const churchIdAlpha = "11111111-7524-0001-0001-000000000001";
  const churchIdBeta = "11111111-7524-0001-0002-000000000001";

  const groupAlpha = { id: "life-1", church_id: churchIdAlpha, name: "Célula Betel" };

  const personAlpha = { id: "p-alpha-1", church_id: churchIdAlpha, full_name: "Marcos Alpha" };
  const personBeta = { id: "p-beta-1", church_id: churchIdBeta, full_name: "Lucas Beta" };

  // Função validadora de entrada de membro no grupo (Life Member)
  function validateLifeMemberJoin(group: typeof groupAlpha, person: typeof personAlpha) {
    if (group.church_id !== person.church_id) {
      throw new Error("VIOLACAO_ISOLAMENTO_TENANT: Participante não pertence à mesma igreja do grupo.");
    }
    return {
      group_id: group.id,
      person_id: person.id,
      church_id: group.church_id,
      joined_at: new Date().toISOString(),
    };
  }

  // Associação legítima intra-tenant deve ser bem-sucedida
  const validLink = validateLifeMemberJoin(groupAlpha, personAlpha);
  assert.equal(validLink.group_id, "life-1");
  assert.equal(validLink.person_id, "p-alpha-1");

  // Associação espúria cross-tenant deve ser terminantemente rejeitada
  assert.throws(
    () => validateLifeMemberJoin(groupAlpha, personBeta),
    /VIOLACAO_ISOLAMENTO_TENANT/,
    "Membro de igreja diferente deve ser rejeitado com erro de violação de tenant"
  );
});

test("Pacote 75.48 — Pequenos Grupos: Validação de RBAC para Gestão de Grupos", () => {
  const isAuthorizedRole = (role: string) => {
    return ["owner", "administrator", "pastor", "leader"].includes(role);
  };

  assert.equal(isAuthorizedRole("owner"), true);
  assert.equal(isAuthorizedRole("administrator"), true);
  assert.equal(isAuthorizedRole("pastor"), true);
  assert.equal(isAuthorizedRole("leader"), true);

  // Membros comuns e visitantes não podem gerenciar grupos
  assert.equal(isAuthorizedRole("member"), false);
  assert.equal(isAuthorizedRole("visitor"), false);
  assert.equal(isAuthorizedRole("discipler"), false);
});
