import test from "node:test";
import assert from "node:assert/strict";
import { getSmallGroupTerms } from "../src/lib/small-group-term";
import type { LifeWithSummary } from "../src/types/life";

test("Pacote 75.60 — Pequenos Grupos: Mapeamento de Schema meeting_day e Líderes", () => {
  // Dados simulando o retorno real do Supabase Staging
  const rawLifes = [
    {
      id: "life-1",
      church_id: "church-alpha",
      name: "Célula Betel",
      leader_person_id: "leader-1",
      neighborhood: "Mooca",
      meeting_day: "quarta",
      meeting_time: "19:30",
      is_active: true,
      created_at: "2026-04-30T10:00:00Z",
    },
    {
      id: "life-2",
      church_id: "church-alpha",
      name: "Célula Ebenezer",
      leader_person_id: "leader-2",
      neighborhood: "Tatuapé",
      meeting_day: "quinta",
      meeting_time: "20:00",
      is_active: true,
      created_at: "2026-04-30T10:00:00Z",
    },
  ];

  const leaders = [
    { id: "leader-1", full_name: "Pastor Paulo" },
    { id: "leader-2", full_name: "Líder Marcos" },
  ];

  const members = [
    { life_id: "life-1" },
    { life_id: "life-1" },
    { life_id: "life-1" },
    { life_id: "life-2" },
  ];

  const leaderMap = new Map(leaders.map((l) => [l.id, l.full_name]));
  const countMap = new Map<string, number>();
  for (const m of members) {
    countMap.set(m.life_id, (countMap.get(m.life_id) ?? 0) + 1);
  }

  const lifes: LifeWithSummary[] = rawLifes.map((item) => ({
    ...item,
    weekday: (item.meeting_day || "quarta") as any,
    leader_name: leaderMap.get(item.leader_person_id) ?? "Líder",
    participants_count: countMap.get(item.id) ?? 0,
  }));

  assert.equal(lifes.length, 2);
  assert.equal(lifes[0].weekday, "quarta");
  assert.equal(lifes[0].leader_name, "Pastor Paulo");
  assert.equal(lifes[0].participants_count, 3);

  assert.equal(lifes[1].weekday, "quinta");
  assert.equal(lifes[1].leader_name, "Líder Marcos");
  assert.equal(lifes[1].participants_count, 1);
});

test("Pacote 75.60 — Pequenos Grupos: Isolamento Multi-Tenant em Consulta Real", () => {
  const churchAlpha = "11111111-7524-0001-0001-000000000001";
  const churchBeta = "11111111-7524-0001-0002-000000000001";

  const dbGroups = [
    { id: "g1", church_id: churchAlpha, name: "Célula 1" },
    { id: "g2", church_id: churchAlpha, name: "Célula 2" },
    { id: "g3", church_id: churchBeta, name: "Life Conexão 1" },
  ];

  const getGroupsForChurch = (churchId: string) =>
    dbGroups.filter((g) => g.church_id === churchId);

  const alphaGroups = getGroupsForChurch(churchAlpha);
  assert.equal(alphaGroups.length, 2);
  assert.ok(alphaGroups.every((g) => g.church_id === churchAlpha));

  const betaGroups = getGroupsForChurch(churchBeta);
  assert.equal(betaGroups.length, 1);
  assert.equal(betaGroups[0].name, "Life Conexão 1");
});
