import test from "node:test";
import assert from "node:assert/strict";

test("Pacote 75.61 — Ministérios: Filtragem de Integrantes Ativos e Pessoas Elegíveis", () => {
  const churchId = "11111111-7524-0001-0001-000000000001";
  const ministryId = "min-louvor";

  // Membros atualmente ativos no ministério
  const memberships = [
    {
      id: "mem-1",
      ministry_id: ministryId,
      church_id: churchId,
      person_id: "person-1",
      role: "leader",
      status: "active",
      joined_at: "2026-01-10T10:00:00Z",
    },
    {
      id: "mem-2",
      ministry_id: ministryId,
      church_id: churchId,
      person_id: "person-2",
      role: "member",
      status: "active",
      joined_at: "2026-02-15T10:00:00Z",
    },
  ];

  // Pessoas da congregação (ativas, visitantes, arquivadas)
  const allPeopleInChurch = [
    { id: "person-1", full_name: "Ana Líder", situation: "active" },
    { id: "person-2", full_name: "Bruno Voluntário", situation: "active" },
    { id: "person-3", full_name: "Carlos Elegível", situation: "member" },
    { id: "person-4", full_name: "Daniela Elegível", situation: "active" },
    { id: "person-5", full_name: "Eduardo Arquivado", situation: "archived" },
  ];

  // Regra 1: Pessoas arquivadas são eliminadas da seleção
  const nonArchivedPeople = allPeopleInChurch.filter((p) => p.situation !== "archived");
  assert.equal(nonArchivedPeople.length, 4);
  assert.ok(!nonArchivedPeople.some((p) => p.id === "person-5"));

  // Regra 2: Pessoas já ativas no ministério são excluídas da lista de novos candidatos
  const activePersonIds = new Set(memberships.map((m) => m.person_id));
  const availableCandidates = nonArchivedPeople.filter((p) => !activePersonIds.has(p.id));

  assert.equal(availableCandidates.length, 2);
  assert.equal(availableCandidates[0].id, "person-3");
  assert.equal(availableCandidates[1].id, "person-4");
});

test("Pacote 75.61 — Ministérios: Isolamento Multi-Tenant em Consulta de Ministério", () => {
  const churchAlpha = "11111111-7524-0001-0001-000000000001";
  const churchBeta = "11111111-7524-0001-0002-000000000001";

  const allMinistries = [
    { id: "min-1", church_id: churchAlpha, name: "Louvor Alpha", is_active: true },
    { id: "min-2", church_id: churchBeta, name: "Louvor Beta", is_active: true },
  ];

  const getMinistry = (churchId: string, ministryId: string) =>
    allMinistries.find((m) => m.id === ministryId && m.church_id === churchId) ?? null;

  // Pastor de Alpha busca seu ministério
  assert.ok(getMinistry(churchAlpha, "min-1"));

  // Pastor de Alpha tenta acessar ministério de Beta -> null (404)
  assert.equal(getMinistry(churchAlpha, "min-2"), null);
});
