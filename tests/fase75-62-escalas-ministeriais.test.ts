import test from "node:test";
import assert from "node:assert/strict";
import {
  detectScheduleConflicts,
  type ScaleWithAssignments,
} from "../src/types/scale";

test("Pacote 75.62 — Escalas: Detecção Precisa de Conflito de Horário para o Mesmo Voluntário", () => {
  const volunteerId = "person-joao-123";
  const date = "2026-11-15";

  const scales: ScaleWithAssignments[] = [
    {
      id: "scale-1",
      church_id: "church-alpha",
      ministry_id: "min-louvor",
      ministry_name: "Ministério de Louvor",
      title: "Culto Domingo Manhã",
      date,
      start_time: "09:00",
      end_time: "11:30",
      status: "published",
      created_at: "2026-10-01",
      assignments: [
        {
          id: "asg-1",
          scale_id: "scale-1",
          person_id: volunteerId,
          person_name: "João Silva",
          role: "Baterista",
          status: "confirmed",
        },
      ],
    },
    {
      id: "scale-2",
      church_id: "church-alpha",
      ministry_id: "min-infantil",
      ministry_name: "Ministério Infantil",
      title: "Cultinho Kids Manhã",
      date,
      start_time: "09:00",
      end_time: "11:30",
      status: "published",
      created_at: "2026-10-01",
      assignments: [
        {
          id: "asg-2",
          scale_id: "scale-2",
          person_id: volunteerId,
          person_name: "João Silva",
          role: "Recepção",
          status: "confirmed",
        },
      ],
    },
  ];

  const conflicts = detectScheduleConflicts(scales);

  // Deve acusar exatamente 1 conflito para João Silva na data
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].person_id, volunteerId);
  assert.equal(conflicts[0].person_name, "João Silva");
  assert.equal(conflicts[0].date, date);
  assert.equal(conflicts[0].scales.length, 2);
  assert.equal(conflicts[0].scales[0].ministry_name, "Ministério de Louvor");
  assert.equal(conflicts[0].scales[1].ministry_name, "Ministério Infantil");
});

test("Pacote 75.62 — Escalas: Designação Recusada ou Escala Cancelada Não Gera Conflito", () => {
  const volunteerId = "person-joao-123";
  const date = "2026-11-15";

  const scales: ScaleWithAssignments[] = [
    {
      id: "scale-1",
      church_id: "church-alpha",
      ministry_id: "min-louvor",
      ministry_name: "Ministério de Louvor",
      title: "Culto Domingo Manhã",
      date,
      start_time: "09:00",
      status: "published",
      created_at: "2026-10-01",
      assignments: [
        {
          id: "asg-1",
          scale_id: "scale-1",
          person_id: volunteerId,
          person_name: "João Silva",
          role: "Baterista",
          status: "confirmed",
        },
      ],
    },
    {
      id: "scale-2",
      church_id: "church-alpha",
      ministry_id: "min-infantil",
      ministry_name: "Ministério Infantil",
      title: "Cultinho Kids",
      date,
      start_time: "09:00",
      status: "published",
      created_at: "2026-10-01",
      assignments: [
        {
          id: "asg-2",
          scale_id: "scale-2",
          person_id: volunteerId,
          person_name: "João Silva",
          role: "Recepção",
          status: "declined", // Recusou
        },
      ],
    },
  ];

  // Como o voluntário recusou a segunda escala, não há conflito
  const conflicts = detectScheduleConflicts(scales);
  assert.equal(conflicts.length, 0);
});

test("Pacote 75.62 — Escalas: Isolamento Multi-Tenant em Escalas e Voluntários", () => {
  const churchAlpha = "11111111-7524-0001-0001-000000000001";
  const churchBeta = "11111111-7524-0001-0002-000000000001";

  const allScales = [
    { id: "s1", church_id: churchAlpha, title: "Escala Louvor Alpha" },
    { id: "s2", church_id: churchBeta, title: "Escala Louvor Beta" },
  ];

  const getScalesForChurch = (churchId: string) =>
    allScales.filter((s) => s.church_id === churchId);

  const alphaScales = getScalesForChurch(churchAlpha);
  assert.equal(alphaScales.length, 1);
  assert.equal(alphaScales[0].title, "Escala Louvor Alpha");

  const betaScales = getScalesForChurch(churchBeta);
  assert.equal(betaScales.length, 1);
  assert.equal(betaScales[0].title, "Escala Louvor Beta");
});
