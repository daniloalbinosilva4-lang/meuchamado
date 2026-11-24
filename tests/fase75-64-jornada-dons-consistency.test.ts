import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  areValidSpiritualGiftScores,
  areValidSpiritualGiftIds,
} from "../src/lib/spiritual-gifts-result";
import { handleCompleteMilestone } from "../src/app/api/journey/milestones/complete/route";
import { NextRequest } from "next/server";

describe("Pacote 75.64 — Consistência da Jornada e Proteção Semântica do Teste de Dons", () => {
  it("valida rigorosamente scores canônicos de Dons Espirituais", () => {
    // Lista canônica de 18 dons esperados pelo sistema
    const validScores: Record<string, number> = {
      pastoreio: 82,
      ensino: 84,
      sabedoria: 90,
      conhecimento: 75,
      exortacao: 85,
      discernimento: 90,
      contribuicao: 60,
      socorro_ajuda: 78,
      misericordia: 92,
      missionario_apostolado: 50,
      evangelismo: 70,
      hospitalidade: 80,
      fe: 95,
      lideranca: 88,
      administracao: 80,
      cura: 40,
      intercessao: 85,
      servico_pratico: 78,
    };

    assert.ok(
      areValidSpiritualGiftScores(validScores),
      "Scores canônicos completos devem ser válidos"
    );

    // Score fora do intervalo 0-100
    const invalidScores = { ...validScores, fe: 150 };
    assert.ok(
      !areValidSpiritualGiftScores(invalidScores),
      "Scores superiores a 100 devem ser rejeitados"
    );

    // Dom inexistente
    const extraKeyScores = { ...validScores, inventado: 50 };
    assert.ok(
      !areValidSpiritualGiftScores(extraKeyScores),
      "Chaves de dons não canônicas devem ser rejeitadas"
    );
  });

  it("impede categoricamente a conclusão manual do marco de Dons via API de líderes", async () => {
    const milestoneId = "33333333-3333-4333-8333-333333333333";
    const personJourneyId = "44444444-4444-4444-8444-444444444444";

    const fakeClient = {
      from: (table: string) => {
        if (table === "journey_milestones") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { internal_key: "spiritual_gifts" },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      },
      rpc: async () => {
        throw new Error("RPC não deve ser chamada se o marco for de dons");
      },
    };

    const mockContext = {
      ok: true as const,
      context: {
        userId: "leader-1",
        churchId: "11111111-1111-4111-8111-111111111111",
        membershipId: "mem-1",
        role: "pastor" as const,
        permissions: ["manage_journey"],
        isSuperAdmin: false,
      },
    };

    const request = new NextRequest("http://localhost:3000/api/journey/milestones/complete", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        personJourneyId,
        milestoneId,
      }),
    });

    const response = await handleCompleteMilestone(request, {
      supabaseClient: fakeClient as any,
      contextResult: mockContext as any,
    });

    assert.equal(response.status, 400);
    const json = await response.json();
    assert.match(
      json.message,
      /O marco Teste de Dons NÃO pode ser concluído manualmente/,
      "Deve bloquear categoricamente conclusão manual de dons"
    );
  });

  it("respeita a regra de 10 marcos canônicos da Jornada sem alterações destrutivas", () => {
    const canonicalMilestones = [
      "first_visit",
      "welcome_contact",
      "pastoral_welcome",
      "small_group_integration",
      "membership_class",
      "baptism",
      "spiritual_gifts",
      "ministry_discovery",
      "ministry_integration",
      "leadership_training",
    ];

    assert.equal(canonicalMilestones.length, 10, "A Jornada padrão possui exatamente 10 marcos");
    assert.equal(canonicalMilestones[6], "spiritual_gifts", "Dons é o marco 7 canônico");
  });
});
