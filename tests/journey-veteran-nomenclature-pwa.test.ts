import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import {
  normalizeSmallGroupTerm,
  isPazChurchJourneyModel,
  resolveSmallGroupMilestoneName,
} from "../src/lib/small-group-term";
import { validateRetroactiveCompletedMilestones } from "../src/lib/journey/milestone-guards";
import { buildDeterministicCareGuidance } from "../src/lib/pessoas/profile-guidance";
import { getEligibleNextStepTemplates } from "../src/lib/next-step-templates";
import { handleStartJourney } from "../src/app/api/journey/start/route";
import { handleBatchCompleteMilestones } from "../src/app/api/journey/milestones/complete-batch/route";
import { handleCompleteMilestone } from "../src/app/api/journey/milestones/complete/route";
import { handleRegisterChurch } from "../src/app/api/auth/register-church/route";
import { createPerson } from "../src/app/pessoas/actions";
import type { CurrentChurchContextResult } from "../src/lib/auth/require-current-church-context";

const ROOT = path.resolve(import.meta.dirname, "..");

const CHURCH_ID = "33333333-3333-4333-8333-333333333333";
const PERSON_ID = "11111111-1111-4111-8111-111111111111";
const JOURNEY_ID = "22222222-2222-4222-8222-222222222222";
const MODEL_ID = "44444444-4444-4444-8444-444444444444";

const M1_INTEGRATION = "55555555-5555-4555-8555-555555555501";
const M2_COMMUNITY = "55555555-5555-4555-8555-555555555502";
const M3_BAPTISM = "55555555-5555-4555-8555-555555555503";
const M4_GIFTS = "55555555-5555-4555-8555-555555555504";
const M5_SERVICE = "55555555-5555-4555-8555-555555555505";

const PASTOR_CONTEXT: CurrentChurchContextResult = {
  ok: true,
  context: {
    authUserId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    churchId: CHURCH_ID,
    membershipId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    personId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    role: "pastor",
    displayName: "Pastor Teste",
  },
};

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.subarray(0, 8).equals(pngSig), `${path.basename(filePath)} deve ser PNG válido.`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test("1. Nomenclatura de pequenos grupos: 'Life' apenas no modelo Paz Church ou escolha explícita", () => {
  assert.equal(isPazChurchJourneyModel("Jornada Paz Church"), true);
  assert.equal(isPazChurchJourneyModel("Jornada Meu Chamado"), false);
  assert.equal(normalizeSmallGroupTerm(null), "Pequeno Grupo");

  // Igreja comum (não Paz Church) nunca exibe "Life" hardcoded
  assert.equal(
    resolveSmallGroupMilestoneName(
      { internal_key: "community_life", display_name: "Life" },
      "Pequeno Grupo",
      "Trilha de Crescimento",
    ),
    "Pequeno Grupo",
  );
  assert.equal(
    resolveSmallGroupMilestoneName(
      { internal_key: "community_life", display_name: "Life" },
      "Célula",
      "Jornada Meu Chamado",
    ),
    "Célula",
  );
  assert.equal(
    resolveSmallGroupMilestoneName(
      { internal_key: "lider_life", display_name: "Liderança de Life" },
      "Célula",
      "Jornada Meu Chamado",
    ),
    "Liderança de Célula",
  );

  // Modelo Paz Church preserva "Life"
  assert.equal(
    resolveSmallGroupMilestoneName(
      { internal_key: "participante_life", display_name: "Participante de Life" },
      "Pequeno Grupo",
      "Jornada Paz Church",
    ),
    "Participante de Life",
  );

  // Orientações e templates respeitam a nomenclatura configurada
  const guidance = buildDeterministicCareGuidance({
    personId: PERSON_ID,
    situation: "member",
    hasJourney: true,
    journeyStatus: "active",
    hasResponsibleLeader: true,
    hasCaregiver: false,
    hasActiveLife: false,
    lifeName: null,
    smallGroupTerm: "Célula",
    hasGiftsResult: true,
    openNextStep: null,
  });
  const groupItem = guidance.find((item) => item.id === "no-life");
  assert.ok(groupItem);
  assert.match(groupItem.label, /Célula/);
  assert.doesNotMatch(groupItem.label, /Life/);

  const templates = getEligibleNextStepTemplates([], undefined, "Célula");
  const joinGroupTemplate = templates.find((t) => t.id === "join_life");
  assert.equal(joinGroupTemplate?.title, "Inserir em Célula");
});

test("2. Cadastro de igreja (/api/auth/register-church) aceita e grava smallGroupTerm personalizado", async () => {
  const insertedChurches: Record<string, unknown>[] = [];
  const req = new Request("https://www.meuchamado.org/api/auth/register-church", {
    method: "POST",
    headers: {
      host: "www.meuchamado.org",
      origin: "https://www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      churchName: "Igreja Batista da Cidade",
      userName: "Pr. Marcos",
      email: "marcos@igreja.org",
      password: "Password123!",
      smallGroupTerm: "Célula",
    }),
  });

  const res = await handleRegisterChurch(req, {
    serverSupabaseClient: {
      auth: {
        async signUp() {
          return {
            data: { user: { id: "user-1", identities: [{ id: "id-1" }] } },
            error: null,
          };
        },
      },
    },
    adminSupabaseClient: {
      from(table: string) {
        return {
          insert(payload: Record<string, unknown>) {
            if (table === "churches") {
              insertedChurches.push(payload);
              return {
                select() {
                  return {
                    single: async () => ({ data: { id: "church-1" }, error: null }),
                  };
                },
              };
            }
            return Promise.resolve({ error: null }) as never;
          },
          upsert: async () => ({ error: null }),
          delete: () => ({ eq: async () => ({ error: null }) }),
        } as never;
      },
      auth: {
        admin: {
          deleteUser: async () => ({ data: {}, error: null }),
        },
      },
    },
  });

  assert.equal(res.status, 201);
  assert.equal(insertedChurches[0]?.small_group_term, "Célula");
});

test("3. Regra P0 & Membros Antigos: validação bloqueia Teste de Dons e calcula progresso e próxima etapa", () => {
  const activeMilestones = [
    { id: M1_INTEGRATION, internal_key: "integration", display_name: "Integração", position: 1, is_required: true, completion_type: "manual" },
    { id: M2_COMMUNITY, internal_key: "community_life", display_name: "Pequeno Grupo", position: 2, is_required: true, completion_type: "manual" },
    { id: M3_BAPTISM, internal_key: "baptism", display_name: "Batismo", position: 3, is_required: true, completion_type: "manual" },
    { id: M4_GIFTS, internal_key: "spiritual_gifts_test", display_name: "Teste de Dons", position: 4, is_required: true, completion_type: "spiritual_gifts_test" },
    { id: M5_SERVICE, internal_key: "service", display_name: "Serviço", position: 5, is_required: true, completion_type: "manual" },
  ];

  // Bloqueio estrito do Teste de Dons
  const blockedResult = validateRetroactiveCompletedMilestones(activeMilestones, [
    M1_INTEGRATION,
    M4_GIFTS,
  ]);
  assert.equal(blockedResult.ok, false);
  if (!blockedResult.ok) {
    assert.match(blockedResult.error, /Teste de Dons/);
  }

  // Seleção válida múltipla pulando Teste de Dons para próxima etapa manual
  const validResult = validateRetroactiveCompletedMilestones(activeMilestones, [
    M1_INTEGRATION,
    M2_COMMUNITY,
    M3_BAPTISM,
  ]);
  assert.equal(validResult.ok, true);
  if (validResult.ok) {
    assert.equal(validResult.completedIds.length, 3);
    assert.equal(validResult.nextManualMilestoneId, M5_SERVICE);
    assert.equal(validResult.progressPercent, 60);
    assert.equal(validResult.journeyCompleted, false);
  }
});

test("4. /api/journey/start rejeita Teste de Dons (400) e inicializa múltiplas etapas concluídas", async () => {
  const milestonesFixture = [
    { id: M1_INTEGRATION, internal_key: "integration", display_name: "Integração", position: 1, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
    { id: M2_COMMUNITY, internal_key: "community_life", display_name: "Life", position: 2, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
    { id: M3_BAPTISM, internal_key: "baptism", display_name: "Batismo", position: 3, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
    { id: M4_GIFTS, internal_key: "spiritual_gifts_test", display_name: "Teste de Dons", position: 4, is_required: true, is_active: true, is_archived: false, completion_type: "spiritual_gifts_test" },
  ];

  let insertedJourneyPayload: Record<string, unknown> | null = null;
  let insertedMilestoneRows: Array<Record<string, unknown>> = [];

  const buildAdminMock = () => ({
    from(table: string) {
      if (table === "churches") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { small_group_term: "Célula" }, error: null }),
            }),
          }),
        };
      }
      if (table === "people") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: PERSON_ID, full_name: "Ana Veterana", church_id: CHURCH_ID, situation: "member" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "church_memberships") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { person_id: null }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "person_journeys") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                }),
              }),
            }),
          }),
          insert(payload: Record<string, unknown>) {
            insertedJourneyPayload = payload;
            return {
              select: () => ({
                single: async () => ({ data: { id: JOURNEY_ID }, error: null }),
              }),
            };
          },
        };
      }
      if (table === "journey_models") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: { id: MODEL_ID, name: "Trilha de Crescimento" }, error: null }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "journey_milestones") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: milestonesFixture, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "person_journey_milestones") {
        return {
          async insert(rows: Array<Record<string, unknown>>) {
            insertedMilestoneRows = rows;
            return { error: null };
          },
        };
      }
      if (table === "journey_event_types") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: "evt-1" }, error: null }),
            }),
          }),
        };
      }
      if (table === "journey_events") {
        return { insert: async () => ({ error: null }) };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  });

  // 4a. Bloqueia tentativa com Teste de Dons
  const reqBlocked = new NextRequest("https://www.meuchamado.org/api/journey/start", {
    method: "POST",
    headers: {
      host: "www.meuchamado.org",
      origin: "https://www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personId: PERSON_ID,
      completedMilestoneIds: [M1_INTEGRATION, M4_GIFTS],
    }),
  });

  const resBlocked = await handleStartJourney(reqBlocked, {
    adminSupabaseClient: buildAdminMock() as never,
    contextResult: PASTOR_CONTEXT,
    revalidate: () => {},
  });
  assert.equal(resBlocked.status, 400);
  assert.match((await resBlocked.json()).message, /Teste de Dons/);

  // 4b. Inicializa membro antigo com múltiplas etapas manuais
  const reqOk = new NextRequest("https://www.meuchamado.org/api/journey/start", {
    method: "POST",
    headers: {
      host: "www.meuchamado.org",
      origin: "https://www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personId: PERSON_ID,
      completedMilestoneIds: [M1_INTEGRATION, M2_COMMUNITY],
    }),
  });

  const resOk = await handleStartJourney(reqOk, {
    adminSupabaseClient: buildAdminMock() as never,
    contextResult: PASTOR_CONTEXT,
    revalidate: () => {},
  });
  assert.equal(resOk.status, 201);
  const okData = await resOk.json();
  assert.equal(okData.completedCount, 2);
  assert.equal(okData.progressPercent, 50);
  assert.equal(insertedJourneyPayload?.current_milestone_id, M3_BAPTISM);

  const giftsState = insertedMilestoneRows.find((r) => r.milestone_id === M4_GIFTS);
  assert.equal(giftsState?.status, "pending");
  const m1State = insertedMilestoneRows.find((r) => r.milestone_id === M1_INTEGRATION);
  assert.equal(m1State?.status, "completed");
});

test("5. Conflito de avanço: fallback conclui etapa in_progress mesmo quando current_milestone_id aponta para outra etapa", async () => {
  let updatedState: Record<string, unknown> | null = null;
  let updatedJourney: Record<string, unknown> | null = null;

  const mockSupabaseWithFrom = {
    from(table: string) {
      if (table === "journey_milestones") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { internal_key: "community_life", completion_type: "manual" },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    },
    async rpc() {
      return {
        data: null,
        error: { message: "A etapa informada não é a etapa atual da jornada." },
      };
    },
  };

  const mockAdmin = {
    from(table: string) {
      if (table === "person_journeys") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: JOURNEY_ID,
                  person_id: PERSON_ID,
                  church_id: CHURCH_ID,
                  journey_model_id: MODEL_ID,
                  current_milestone_id: M1_INTEGRATION,
                  status: "active",
                },
                error: null,
              }),
            }),
          }),
          update(payload: Record<string, unknown>) {
            updatedJourney = payload;
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === "churches") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { small_group_term: "Pequeno Grupo" }, error: null }),
            }),
          }),
        };
      }
      if (table === "journey_models") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { name: "Trilha de Crescimento" }, error: null }),
            }),
          }),
        };
      }
      if (table === "journey_milestones") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({
                  data: [
                    { id: M1_INTEGRATION, journey_model_id: MODEL_ID, internal_key: "integration", display_name: "Integração", position: 1, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
                    { id: M2_COMMUNITY, journey_model_id: MODEL_ID, internal_key: "community_life", display_name: "Life", position: 2, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
                    { id: M4_GIFTS, journey_model_id: MODEL_ID, internal_key: "spiritual_gifts_test", display_name: "Teste de Dons", position: 3, is_required: true, is_active: true, is_archived: false, completion_type: "spiritual_gifts_test" },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "person_journey_milestones") {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { id: "state-1", milestone_id: M1_INTEGRATION, status: "completed" },
                { id: "state-2", milestone_id: M2_COMMUNITY, status: "in_progress" },
                { id: "state-4", milestone_id: M4_GIFTS, status: "pending" },
              ],
              error: null,
            }),
          }),
          update(payload: Record<string, unknown>) {
            updatedState = payload;
            return { eq: async () => ({ error: null }) };
          },
          insert: async () => ({ error: null }),
        };
      }
      if (table === "next_steps") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "church_memberships") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { person_id: null }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "journey_event_types") {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: { id: "evt-complete" }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "journey_events") {
        return { insert: async () => ({ error: null }) };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  const req = new NextRequest("https://www.meuchamado.org/api/journey/milestones/complete", {
    method: "POST",
    headers: {
      host: "www.meuchamado.org",
      origin: "https://www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personJourneyId: JOURNEY_ID,
      milestoneId: M2_COMMUNITY,
    }),
  });

  const res = await handleCompleteMilestone(req, {
    supabaseClient: mockSupabaseWithFrom as never,
    adminSupabaseClient: mockAdmin,
    contextResult: PASTOR_CONTEXT,
    revalidate: () => {},
  });

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.completed, true);
  assert.equal(body.completedMilestoneName, "Pequeno Grupo");
  // Não deve apontar current_milestone_id para o Teste de Dons
  assert.equal(body.nextMilestoneId, null);
  assert.equal(updatedState?.status, "completed");
  assert.equal(updatedJourney?.current_milestone_id, null);
});

test("6. /api/journey/milestones/complete-batch e createPerson bloqueiam Teste de Dons (Regra P0)", async () => {
  const reqBatch = new NextRequest("https://www.meuchamado.org/api/journey/milestones/complete-batch", {
    method: "POST",
    headers: {
      host: "www.meuchamado.org",
      origin: "https://www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personJourneyId: JOURNEY_ID,
      milestoneIds: [M1_INTEGRATION, M4_GIFTS],
    }),
  });

  const resBatch = await handleBatchCompleteMilestones(reqBatch, {
    contextResult: PASTOR_CONTEXT,
    adminSupabaseClient: {
      from(table: string) {
        if (table === "person_journeys") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: JOURNEY_ID,
                    person_id: PERSON_ID,
                    church_id: CHURCH_ID,
                    journey_model_id: MODEL_ID,
                    status: "active",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "journey_models") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { name: "Trilha" }, error: null }),
              }),
            }),
          };
        }
        if (table === "churches") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { small_group_term: "Pequeno Grupo" }, error: null }),
              }),
            }),
          };
        }
        if (table === "journey_milestones") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: async () => ({
                    data: [
                      { id: M1_INTEGRATION, journey_model_id: MODEL_ID, internal_key: "integration", display_name: "Integração", position: 1, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
                      { id: M4_GIFTS, journey_model_id: MODEL_ID, internal_key: "spiritual_gifts_test", display_name: "Teste de Dons", position: 2, is_required: true, is_active: true, is_archived: false, completion_type: "spiritual_gifts_test" },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    },
  });

  assert.equal(resBatch.status, 400);
  assert.match((await resBatch.json()).message, /Teste de Dons/);

  // createPerson também rejeita antes de criar pessoa se tentarem enviar milestone de Teste de Dons
  const fd = new FormData();
  fd.set("full_name", "Membro Veterano");
  fd.set("situation", "member");
  fd.set("start_journey", "true");
  fd.append("completed_milestone_ids", M4_GIFTS);

  let personInserted = false;
  const actionRes = await createPerson(fd, {
    contextResult: PASTOR_CONTEXT,
    adminClient: {
      from(table: string) {
        if (table === "journey_models") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    order: () => ({
                      limit: () => ({
                        maybeSingle: async () => ({ data: { id: MODEL_ID, name: "Trilha" }, error: null }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "churches") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { small_group_term: "Célula" }, error: null }),
              }),
            }),
          };
        }
        if (table === "journey_milestones") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: async () => ({
                    data: [
                      { id: M4_GIFTS, journey_model_id: MODEL_ID, internal_key: "spiritual_gifts_test", display_name: "Teste de Dons", position: 1, is_required: true, is_active: true, is_archived: false, completion_type: "spiritual_gifts_test" },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "people") {
          return {
            insert: () => {
              personInserted = true;
              return { select: () => ({ single: async () => ({ data: null, error: null }) }) };
            },
          };
        }
        return {};
      },
    },
  });

  assert.ok(actionRes.error);
  assert.match(actionRes.error, /Teste de Dons/);
  assert.equal(personInserted, false);
});

test("7. Perfil 360° remove bloco duplicado AVANÇO DA JORNADA / CompleteMilestoneButton", () => {
  const pageCode = fs.readFileSync(
    path.join(ROOT, "src", "app", "pessoas", "[id]", "page.tsx"),
    "utf-8",
  );
  assert.doesNotMatch(pageCode, /CompleteMilestoneButton/);
  assert.doesNotMatch(pageCode, /AVANÇO DA JORNADA/);
  assert.match(pageCode, /BatchCompleteMilestonesButton/);
  assert.match(pageCode, /MilestoneActionButtons/);
});

test("8. Ícones oficiais do PWA possuem dimensões corretas e sem monograma 'MC'", () => {
  assert.deepEqual(
    readPngDimensions(path.join(ROOT, "public", "icons", "icon-192x192.png")),
    { width: 192, height: 192 },
  );
  assert.deepEqual(
    readPngDimensions(path.join(ROOT, "public", "icons", "icon-512x512.png")),
    { width: 512, height: 512 },
  );
  assert.deepEqual(
    readPngDimensions(path.join(ROOT, "public", "apple-touch-icon.png")),
    { width: 180, height: 180 },
  );

  const pwaPromptCode = fs.readFileSync(
    path.join(ROOT, "src", "components", "system", "PwaInstallPrompt.tsx"),
    "utf-8",
  );
  assert.doesNotMatch(pwaPromptCode, />\s*MC\s*</);
  assert.match(pwaPromptCode, /#D4AF37/);
  assert.match(pwaPromptCode, /#0B1D36/);
});
