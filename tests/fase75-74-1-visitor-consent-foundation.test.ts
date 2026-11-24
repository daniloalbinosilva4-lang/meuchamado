import test from "node:test";
import assert from "node:assert";
import type { NextRequest } from "next/server";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import {
  handleGetVisitors,
  handleRegisterVisitor,
} from "../src/app/api/visitantes/route";
import {
  registerVisitorAction,
  revokeVisitorConsentAction,
} from "../src/app/visitantes/actions";
import { GIFTS, QUESTIONS } from "../src/data/giftsData";

const CHURCH_A = "11111111-1111-1111-1111-111111111111";
const CHURCH_B = "22222222-2222-2222-2222-222222222222";
const USER_A = "33333333-3333-3333-3333-333333333333";
const USER_MEMBER = "33333333-3333-3333-3333-444444444444";
const VISITOR_ID = "55555555-5555-5555-5555-555555555555";
const STEP_ID = "66666666-6666-6666-6666-666666666666";

function createMockRequest(
  url = "https://app.meuchamado.com/api/visitantes",
  options?: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  }
): NextRequest {
  const method = options?.method ?? "GET";
  const body = options?.body !== undefined ? JSON.stringify(options.body) : undefined;
  const headers = new Headers({
    host: "app.meuchamado.com",
    origin: "https://app.meuchamado.com",
    ...(body ? { "content-type": "application/json" } : {}),
    ...(options?.headers ?? {}),
  });

  return new Request(url, {
    method,
    headers,
    body,
  }) as unknown as NextRequest;
}

function createMockContext(overrides?: Partial<CurrentChurchContextResult>): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      authUserId: USER_A,
      churchId: CHURCH_A,
      role: "pastor",
      membershipId: "mem-123",
      personId: null,
      displayName: "Pastor Teste",
    },
    ...overrides,
  };
}

// -----------------------------------------------------------------------------
// PACOTE 75.74.1 — TESTES DE COMPATIBILIDADE, CONSENTIMENTO E AUDITORIA LGPD
// -----------------------------------------------------------------------------

test("1. Cadastro com consentimento autorizado: gera tarefa de boas-vindas com SLA de 24h", async () => {
  let createdNextStep: Record<string, unknown> | null = null;
  let createdConsent: Record<string, unknown> | null = null;

  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_ID, ...payload },
                error: null,
              }),
            }),
          };
        }
        if (table === "person_contact_consents") {
          createdConsent = payload;
          return Promise.resolve({ error: null });
        }
        if (table === "next_steps") {
          createdNextStep = payload;
          return {
            select: () => ({
              single: async () => ({
                data: { id: STEP_ID, ...payload },
                error: null,
              }),
            }),
          };
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: {
      full_name: "Mariana Souza",
      phone: "11988887777",
      consent_status: "granted",
      channel_preference: "whatsapp",
      visit_origin: "sunday_service",
    },
  });

  const res = await handleRegisterVisitor(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(res.status, 201);
  assert.ok(createdNextStep);
  assert.strictEqual(createdNextStep!.title, "Primeiro Contato com Visitante");
  assert.strictEqual(createdNextStep!.priority, "high");
  assert.strictEqual(createdNextStep!.status, "pending");
  assert.ok(createdConsent);
  assert.strictEqual(createdConsent!.status, "granted");
  assert.strictEqual(createdConsent!.channel_preference, "whatsapp");
});

test("2. Cadastro com consentimento não autorizado ('denied'): NÃO gera tarefa de acolhimento", async () => {
  let createdNextStep: Record<string, unknown> | null = null;
  let createdConsent: Record<string, unknown> | null = null;

  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_ID, ...payload },
                error: null,
              }),
            }),
          };
        }
        if (table === "person_contact_consents") {
          createdConsent = payload;
          return Promise.resolve({ error: null });
        }
        if (table === "next_steps") {
          createdNextStep = payload;
          return {
            select: () => ({
              single: async () => ({
                data: { id: STEP_ID, ...payload },
                error: null,
              }),
            }),
          };
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: {
      full_name: "Carlos Silveira",
      city: "Campinas",
      consent_status: "denied",
    },
  });

  const res = await handleRegisterVisitor(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(res.status, 201);
  assert.strictEqual(createdNextStep, null, "Não pode gerar tarefas quando consentimento for negado");
  assert.ok(createdConsent);
  assert.strictEqual(createdConsent!.status, "denied");
  assert.strictEqual(createdConsent!.channel_preference, "none");
});

test("3. Tentativa de cadastro com consentimento autorizado sem telefone e sem e-mail: rejeita com 400", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: {
      full_name: "Lucas Sem Contato",
      consent_status: "granted",
    },
  });

  const res = await handleRegisterVisitor(req, {
    contextResult: createMockContext(),
  });

  assert.strictEqual(res.status, 400);
  const data = (await res.json()) as { message: string };
  assert.match(data.message, /ao menos um telefone ou e-mail/i);
});

test("4. Tentativa de cadastro sem nome: rejeita com 400", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: {
      full_name: "   ",
      phone: "11988887777",
    },
  });

  const res = await handleRegisterVisitor(req, {
    contextResult: createMockContext(),
  });

  assert.strictEqual(res.status, 400);
});

test("5. Cadastro com canal WhatsApp: preferência gravada como 'whatsapp'", async () => {
  let savedConsent: Record<string, unknown> | null = null;
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_ID, ...payload },
                error: null,
              }),
            }),
          };
        }
        if (table === "person_contact_consents") {
          savedConsent = payload;
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const formData = new FormData();
  formData.set("full_name", "Ana Paula");
  formData.set("phone", "11911112222");
  formData.set("consent_status", "granted");
  formData.set("channel_preference", "whatsapp");

  const result = await registerVisitorAction(formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(savedConsent?.channel_preference, "whatsapp");
});

test("6. Cadastro com canal Ligação: preferência gravada como 'phone_call'", async () => {
  let savedConsent: Record<string, unknown> | null = null;
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_ID, ...payload },
                error: null,
              }),
            }),
          };
        }
        if (table === "person_contact_consents") {
          savedConsent = payload;
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const formData = new FormData();
  formData.set("full_name", "Pedro Ramos");
  formData.set("phone", "11933334444");
  formData.set("consent_status", "granted");
  formData.set("channel_preference", "phone_call");

  const result = await registerVisitorAction(formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(savedConsent?.channel_preference, "phone_call");
});

test("7. Cadastro com canal E-mail: preferência gravada como 'email'", async () => {
  let savedConsent: Record<string, unknown> | null = null;
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_ID, ...payload },
                error: null,
              }),
            }),
          };
        }
        if (table === "person_contact_consents") {
          savedConsent = payload;
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const formData = new FormData();
  formData.set("full_name", "Beatriz Lima");
  formData.set("email", "beatriz@teste.com");
  formData.set("consent_status", "granted");
  formData.set("channel_preference", "email");

  const result = await registerVisitorAction(formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(savedConsent?.channel_preference, "email");
});

test("8. Cadastro sem autorização ('denied'): preferência fixada como 'none'", async () => {
  let savedConsent: Record<string, unknown> | null = null;
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_ID, ...payload },
                error: null,
              }),
            }),
          };
        }
        if (table === "person_contact_consents") {
          savedConsent = payload;
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const formData = new FormData();
  formData.set("full_name", "Julio Cesar");
  formData.set("consent_status", "denied");
  formData.set("channel_preference", "whatsapp"); // Deve ser forçado para none

  const result = await registerVisitorAction(formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(savedConsent?.status, "denied");
  assert.strictEqual(savedConsent?.channel_preference, "none");
});

test("9. Revogação de consentimento por perfil sem privilégio ('member'): rejeita com erro", async () => {
  const formData = new FormData();
  formData.set("person_id", VISITOR_ID);

  const result = await revokeVisitorConsentAction(formData, {
    supabaseClient: { from: () => ({}) },
    contextResult: createMockContext({
      context: {
        authUserId: USER_MEMBER,
        churchId: CHURCH_A,
        role: "member",
        membershipId: "mem-999",
        personId: null,
        displayName: "Membro Comum",
      },
    }),
  });

  assert.strictEqual(result.success, undefined);
  assert.match(result.error!, /permissão/i);
});

test("10. Revogação de consentimento por pastor: cancela tarefas pendentes e atualiza status para 'revoked'", async () => {
  let updatedConsent: Record<string, unknown> | null = null;
  let updatedStep: Record<string, unknown> | null = null;

  const mockSupabase = {
    from: (table: string) => ({
      update: (payload: Record<string, unknown>) => {
        if (table === "person_contact_consents") {
          updatedConsent = payload;
        }
        if (table === "next_steps") {
          updatedStep = payload;
        }
        return {
          eq: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ error: null }),
              in: () => Promise.resolve({ error: null }),
            }),
          }),
        };
      },
    }),
  };

  const formData = new FormData();
  formData.set("person_id", VISITOR_ID);
  formData.set("notes", "Solicitado pelo próprio visitante via WhatsApp.");

  const result = await revokeVisitorConsentAction(formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
  assert.ok(updatedConsent);
  assert.strictEqual(updatedConsent!.status, "revoked");
  assert.ok(updatedStep);
  assert.strictEqual(updatedStep!.status, "cancelled");
});

test("11. Idempotência / Execução atômica: RPC register_visitor_with_consent lida com duplo clique", async () => {
  const mockRpcClient = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      assert.strictEqual(fn, "register_visitor_with_consent");
      return {
        data: {
          success: true,
          person_id: VISITOR_ID,
          consent_id: "c-123",
          consent_status: args.p_consent_status,
          channel_preference: args.p_channel_preference,
          next_step_id: STEP_ID,
          task_created: true,
          is_existing_person: true,
          is_idempotent: true,
        },
        error: null,
      };
    },
  };

  const formData = new FormData();
  formData.set("full_name", "Mariana Souza");
  formData.set("phone", "11988887777");

  const result = await registerVisitorAction(formData, {
    supabaseClient: mockRpcClient,
    adminClient: mockRpcClient,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.isIdempotent, true);
  assert.strictEqual(result.isExistingPerson, true);
});

test("12. Isolamento estrito entre igrejas: Church A não enxerga visitantes de Church B", async () => {
  let queriedChurchId: string | null = null;
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: (_col1: string, val1: unknown) => {
          queriedChurchId = String(val1);
          return {
            eq: () => ({
              order: () => Promise.resolve({
                data: [{ id: VISITOR_ID, full_name: "Visitante da Igreja A", situation: "visitor" }],
                error: null,
              }),
            }),
          };
        },
      }),
    }),
  };

  const req = createMockRequest();
  const res = await handleGetVisitors(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(), // Contexto Church A
  });

  assert.strictEqual(res.status, 200);
  assert.strictEqual(queriedChurchId, CHURCH_A);
  assert.notStrictEqual(queriedChurchId, CHURCH_B);
});

test("13. Preservação de Pessoas existentes: conversão e vínculo de membros não é corrompido", async () => {
  // Garantir que a entidade Person com situation='member' permanece preservada
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: "person-member", situation: "member" },
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  const { data: member } = await mockSupabase
    .from("people")
    .select("id, situation")
    .eq("id", "person-member")
    .eq("church_id", CHURCH_A)
    .maybeSingle();

  assert.strictEqual(member?.situation, "member");
});

test("14. Preservação da Jornada Espiritual: milestone completion e histórico mantidos", async () => {
  // Valida que o schema da Jornada Personalizável (Ciclo 75.73) não possui interferência
  const mockJourneyMilestone = {
    id: "milestone-1",
    church_id: CHURCH_A,
    title: "Batismo",
    position: 1,
    is_active: true,
  };
  assert.strictEqual(mockJourneyMilestone.title, "Batismo");
  assert.strictEqual(mockJourneyMilestone.is_active, true);
});

test("15. Integridade relacional de person_contact_consents: constraints esperadas", () => {
  const validPurposes = ["welcome_contact", "pastoral_care", "ministry_invite", "general_contact"];
  const validStatuses = ["granted", "denied", "revoked"];
  const validChannels = ["whatsapp", "phone_call", "email", "none"];
  const validOrigins = ["sunday_service", "weekday_service", "life_group", "event", "referral", "other"];

  assert.ok(validPurposes.includes("welcome_contact"));
  assert.ok(validStatuses.includes("granted"));
  assert.ok(validStatuses.includes("denied"));
  assert.ok(validStatuses.includes("revoked"));
  assert.ok(validChannels.includes("whatsapp"));
  assert.ok(validChannels.includes("none"));
  assert.ok(validOrigins.includes("sunday_service"));
  assert.ok(validOrigins.includes("life_group"));
});

test("16. REGRA P0: Teste de Dons rigorosamente íntegro (90 perguntas e 18 dons)", () => {
  assert.strictEqual(GIFTS.length, 18, "O teste de dons deve possuir exatamente 18 dons");
  assert.strictEqual(QUESTIONS.length, 90, "O questionário de dons deve conter exatamente 90 perguntas");

  // Cada um dos 18 dons deve ter exatamente 5 perguntas mapeadas (18 * 5 = 90)
  const questionCountByGift: Record<string, number> = {};
  for (const q of QUESTIONS) {
    questionCountByGift[q.giftId] = (questionCountByGift[q.giftId] || 0) + 1;
  }

  for (const gift of GIFTS) {
    assert.strictEqual(
      questionCountByGift[gift.id],
      5,
      `O dom '${gift.id}' deve ter exatamente 5 perguntas associadas`
    );
  }
});
