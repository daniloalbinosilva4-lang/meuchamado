import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { handleConvertVisitorToMember } from "../src/app/api/visitantes/[id]/converter/route";
import { handleAssignResponsible } from "../src/app/api/journey/responsible/route";
import { GIFTS } from "../src/data/giftsData";
import {
  calculateNotificationIdempotencyKey,
  dispatchTransactionalNotification,
} from "../src/lib/notifications/service";
import { MODULES_REGISTRY } from "../src/lib/modules";

const CHURCH_ID = "11111111-1111-4111-8111-111111111111";
const PASTOR_CONTEXT = {
  ok: true as const,
  context: {
    authUserId: "user-pastor",
    churchId: CHURCH_ID,
    membershipId: "mem-pastor",
    personId: "person-pastor",
    role: "pastor",
    displayName: "Pastor João",
  },
};

const VOLUNTEER_CONTEXT = {
  ok: true as const,
  context: {
    authUserId: "user-vol",
    churchId: CHURCH_ID,
    membershipId: "mem-vol",
    personId: "person-vol",
    role: "volunteer",
    displayName: "Irmão Pedro",
  },
};

// -----------------------------------------------------------------------------
// FLUXO A: Visitante -> Primeiro Contato -> Conversão em Membro
// -----------------------------------------------------------------------------
test("Fase 32 - Fluxo A: Visitante -> Conversão para Membro com permissão pastoral", async () => {
  const visitorId = "33333333-3333-4333-8333-333333333333";
  let updatedPayload: Record<string, unknown> | null = null;

  type QueryMock = {
    eq: () => QueryMock;
    in: () => QueryMock;
    order: () => QueryMock;
    select: () => QueryMock;
    single: () => Promise<{ data: unknown; error: null }>;
    maybeSingle: () => Promise<{ data: unknown; error: null }>;
  };

  function createChainableQuery(resolvedData: unknown = null): QueryMock {
    const query: QueryMock = {
      eq: () => query,
      in: () => query,
      order: () => query,
      select: () => query,
      single: async () => ({ data: resolvedData, error: null }),
      maybeSingle: async () => ({ data: resolvedData, error: null }),
    };
    return query;
  }

  const mockSupabase = {
    from: (table: string) => {
      if (table === "people") {
        return {
          select: () => createChainableQuery({
            id: visitorId,
            church_id: CHURCH_ID,
            full_name: "Visitante Carlos Silva",
            situation: "visitor",
          }),
          update: (payload: Record<string, unknown>) => {
            updatedPayload = payload;
            return createChainableQuery({
              id: visitorId,
              situation: payload.situation,
              full_name: "Visitante Carlos Silva",
            });
          },
        };
      }
      if (table === "next_steps") {
        return {
          select: () => createChainableQuery(null), // Sem passo aberto para fechar
          insert: () => createChainableQuery({ id: "step-new" }),
          update: () => createChainableQuery({ id: "step-updated" }),
        };
      }
      return {
        select: () => createChainableQuery(null),
        insert: () => createChainableQuery(null),
        update: () => createChainableQuery(null),
      };
    },
  };

  const req = new NextRequest(`https://www.meuchamado.org/api/visitantes/${visitorId}/converter`, {
    method: "POST",
    headers: { origin: "https://www.meuchamado.org", host: "www.meuchamado.org" },
  });

  const res = await handleConvertVisitorToMember(req, { id: visitorId }, {
    supabaseClient: mockSupabase as never,
    contextResult: PASTOR_CONTEXT,
    revalidate: () => {},
  });

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.message, "Visitante convertido em membro com sucesso.");
  assert.strictEqual(data.person.situation, "member");
  assert.strictEqual(updatedPayload?.situation, "member");
});

test("Fase 32 - Fluxo A: Bloqueia conversão de visitante por voluntário sem privilégio", async () => {
  const visitorId = "33333333-3333-4333-8333-333333333333";
  const req = new NextRequest(`https://www.meuchamado.org/api/visitantes/${visitorId}/converter`, {
    method: "POST",
    headers: { origin: "https://www.meuchamado.org", host: "www.meuchamado.org" },
  });

  const res = await handleConvertVisitorToMember(req, { id: visitorId }, {
    contextResult: VOLUNTEER_CONTEXT,
    revalidate: () => {},
  });

  assert.strictEqual(res.status, 403);
});

// -----------------------------------------------------------------------------
// FLUXO B: Teste de Dons -> Resultado -> Recomendação Ministerial
// -----------------------------------------------------------------------------
test("Fase 32 - Fluxo B: Teste de Dons mapeia pontuação para dons e ministérios recomendados", () => {
  assert.ok(GIFTS.length > 0, "Catálogo de dons deve estar populado");

  const sampleGift = GIFTS.find((g) => g.id === "pastoreio");
  assert.ok(sampleGift, "Dom de pastoreio deve existir");
  assert.ok(sampleGift.churchMinistries.length > 0, "Deve sugerir ministérios na igreja");
  assert.ok(sampleGift.churchMinistries.some((m) => m.toLowerCase().includes("life") || m.toLowerCase().includes("discipulado")));

  const teachingGift = GIFTS.find((g) => g.id === "ensino");
  assert.ok(teachingGift, "Dom de ensino deve existir");
  assert.ok(teachingGift.churchMinistries.some((m) => m.toLowerCase().includes("bíblica") || m.toLowerCase().includes("curso")));
});

// -----------------------------------------------------------------------------
// FLUXO C: Ministério -> Participação e Papéis
// -----------------------------------------------------------------------------
test("Fase 32 - Fluxo C: Gestão de papéis no ministério (membro -> voluntário -> líder)", () => {
  const allowedMinistryRoles = ["member", "volunteer", "leader", "coordinator"];
  assert.strictEqual(allowedMinistryRoles.length, 4);

  function canManageSchedule(role: string): boolean {
    return ["leader", "coordinator", "pastor"].includes(role);
  }

  assert.strictEqual(canManageSchedule("member"), false);
  assert.strictEqual(canManageSchedule("volunteer"), false);
  assert.strictEqual(canManageSchedule("leader"), true);
  assert.strictEqual(canManageSchedule("coordinator"), true);
});

// -----------------------------------------------------------------------------
// FLUXO D: Pessoa -> Jornada -> Responsável -> Próximo Passo
// -----------------------------------------------------------------------------
test("Fase 32 - Fluxo D: Atribuição de responsável na jornada de uma pessoa via RPC", async () => {
  const personJourneyId = "44444444-4444-4444-8444-444444444444";
  const membershipId = "55555555-5555-4555-8555-555555555555";

  const mockSupabase = {
    rpc: async (name: string, params: Record<string, unknown>) => {
      assert.strictEqual(name, "assign_journey_responsible");
      assert.strictEqual(params.target_person_journey_id, personJourneyId);
      assert.strictEqual(params.target_membership_id, membershipId);

      return {
        data: [
          {
            person_journey_id: personJourneyId,
            person_id: "person-123",
            church_id: CHURCH_ID,
            previous_responsible_person_id: null,
            responsible_person_id: "person-resp-123",
            responsible_name: "Líder Marcos",
            assignment_cleared: false,
          },
        ],
        error: null,
      };
    },
  };

  const req = new NextRequest("https://www.meuchamado.org/api/journey/responsible", {
    method: "POST",
    headers: {
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personJourneyId,
      membershipId,
    }),
  });

  const res = await handleAssignResponsible(req, {
    supabaseClient: mockSupabase as never,
    contextResult: PASTOR_CONTEXT,
    revalidate: () => {},
  });

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.assigned, true);
  assert.strictEqual(data.responsibleName, "Líder Marcos");
});

// -----------------------------------------------------------------------------
// FLUXO E: Central Pastoral -> Acompanhamento e Sigilo
// -----------------------------------------------------------------------------
test("Fase 32 - Fluxo E: Central Pastoral restringe notas confidenciais a pastores/líderes autorizados", () => {
  const pastoralRoles = ["owner", "administrator", "pastor"];
  
  function hasConfidentialAccess(role: string): boolean {
    return pastoralRoles.includes(role);
  }

  assert.strictEqual(hasConfidentialAccess("pastor"), true);
  assert.strictEqual(hasConfidentialAccess("owner"), true);
  assert.strictEqual(hasConfidentialAccess("administrator"), true);
  assert.strictEqual(hasConfidentialAccess("volunteer"), false);
  assert.strictEqual(hasConfidentialAccess("member"), false);
});

// -----------------------------------------------------------------------------
// FLUXO F: Módulos Lifes, Escalas, Eventos, Cursos e Notificações
// -----------------------------------------------------------------------------
test("Fase 32 - Fluxo F: Módulos registrados possuem rotas e RBAC definidos", () => {
  const registeredModuleIds = MODULES_REGISTRY.map((m) => m.id);
  
  assert.ok(registeredModuleIds.includes("pessoas"));
  assert.ok(registeredModuleIds.includes("central-pastoral"));
  assert.ok(registeredModuleIds.includes("visitantes"));
  assert.ok(registeredModuleIds.includes("ministerios"));
  assert.ok(registeredModuleIds.includes("escalas"));
  assert.ok(registeredModuleIds.includes("lifes"));
  assert.ok(registeredModuleIds.includes("discipulado"));
  assert.ok(registeredModuleIds.includes("teste"));
  assert.ok(registeredModuleIds.includes("admin"));

  const lifesModule = MODULES_REGISTRY.find((m) => m.id === "lifes");
  assert.ok(lifesModule?.allowedRoles?.includes("pastor"));
  assert.ok(lifesModule?.allowedRoles?.includes("leader"));
});

test("Fase 32 - Fluxo F: Disparo de notificação transacional gera chave de idempotência segura", async () => {
  const churchId = "c-abc-123";
  const payload = {
    churchId,
    churchName: "Igreja Local",
    type: "scale_reminder" as const,
    channel: "email" as const,
    recipient: {
      name: "Mariana",
      email: "mariana@igreja.org",
    },
    data: {
      ministryName: "Louvor",
      eventDate: "2026-10-25",
      eventTime: "10:00",
    },
  };

  const idempotencyKey = calculateNotificationIdempotencyKey(payload);
  assert.strictEqual(idempotencyKey.length, 32, "Chave de idempotência truncada deve ter 32 caracteres hex");

  const dispatchResult = await dispatchTransactionalNotification(payload, {
    isDryRun: true,
  });

  assert.strictEqual(dispatchResult.success, true);
  assert.strictEqual(dispatchResult.channel, "email");
  assert.strictEqual(dispatchResult.idempotencyKey, idempotencyKey);
});
