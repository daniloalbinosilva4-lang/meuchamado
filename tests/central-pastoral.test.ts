import test from "node:test";
import assert from "node:assert";
import type { NextRequest } from "next/server";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import { handleGetCentralPastoral } from "../src/app/api/central-pastoral/route";

const CHURCH_A = "11111111-1111-1111-1111-111111111111";
const USER_A = "33333333-3333-3333-3333-333333333333";
const PERSON_1 = "44444444-4444-4444-4444-444444444444";
const PERSON_2 = "55555555-5555-5555-5555-555555555555";

function createMockRequest(
  url = "https://app.meuchamado.com/api/central-pastoral",
  options?: {
    headers?: Record<string, string>;
  }
): NextRequest {
  const headers = new Headers({
    host: "app.meuchamado.com",
    origin: "https://app.meuchamado.com",
    ...(options?.headers ?? {}),
  });

  return new Request(url, {
    method: "GET",
    headers,
  }) as unknown as NextRequest;
}

function createMockContext(overrides?: Partial<CurrentChurchContextResult>): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      userId: USER_A,
      churchId: CHURCH_A,
      role: "pastor",
      membershipId: "mem-123",
      membershipStatus: "active",
      membershipAcceptedAt: "2026-01-01T00:00:00Z",
      membershipRole: "pastor",
    },
    ...overrides,
  };
}

test("API /api/central-pastoral: 1. Rejeita requisição com origem divergente (403)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/central-pastoral", {
    headers: { origin: "https://unknown.com" },
  });
  const res = await handleGetCentralPastoral(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 403);
});

test("API /api/central-pastoral: 2. Rejeita sessão não autenticada (401)", async () => {
  const req = createMockRequest();
  const res = await handleGetCentralPastoral(req, {
    contextResult: { ok: false, reason: "unauthenticated" },
  });
  assert.strictEqual(res.status, 401);
});

test("API /api/central-pastoral: 3. Rejeita papel sem permissão pastoral (403)", async () => {
  const req = createMockRequest();
  const res = await handleGetCentralPastoral(req, {
    contextResult: createMockContext({
      context: {
        userId: USER_A,
        churchId: CHURCH_A,
        role: "member",
        membershipId: "mem-123",
        membershipStatus: "active",
        membershipAcceptedAt: "2026-01-01T00:00:00Z",
        membershipRole: "member",
      },
    }),
  });
  assert.strictEqual(res.status, 403);
});

test("API /api/central-pastoral: 4. Retorna empty state limpo para igreja sem pessoas (200)", async () => {
  const req = createMockRequest();
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          neq: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      }),
    }),
  };

  const res = await handleGetCentralPastoral(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(res.status, 200);
  const data = (await res.json()) as {
    metrics: {
      totalPeople: number;
      coverageScore: number;
      coverageLabel: string;
      peopleWithJourney: number;
    };
  };

  assert.strictEqual(data.metrics.totalPeople, 0);
  assert.strictEqual(data.metrics.coverageScore, 0);
  assert.strictEqual(data.metrics.coverageLabel, "Inicial");
  assert.strictEqual(data.metrics.peopleWithJourney, 0);
});

test("API /api/central-pastoral: 5. Isola tenant e calcula métricas pastorais consolidadas (200)", async () => {
  let queriedChurchId: string | null = null;
  const req = createMockRequest();

  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, val: unknown) => {
          if (table === "people") queriedChurchId = String(val);
          return {
            neq: () => ({
              order: () => Promise.resolve({
                data: [
                  { id: PERSON_1, full_name: "Alice Lima", situation: "active" },
                  { id: PERSON_2, full_name: "Bruno Costa", situation: "member" },
                ],
                error: null,
              }),
            }),
            in: () => ({
              in: () => {
                if (table === "person_journeys") {
                  return Promise.resolve({
                    data: [
                      { person_id: PERSON_1, current_milestone_id: "m-1", responsible_person_id: "leader-1", status: "active" },
                      { person_id: PERSON_2, current_milestone_id: "m-2", responsible_person_id: null, status: "active" },
                    ],
                    error: null,
                  });
                }
                if (table === "next_steps") {
                  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
                  return Promise.resolve({
                    data: [
                      { id: "s-1", person_id: PERSON_1, title: "Ligar para Alice", priority: "high", due_at: yesterday, status: "pending", responsible_person_id: null },
                    ],
                    error: null,
                  });
                }
                return Promise.resolve({ data: [], error: null });
              },
              eq: () => {
                if (table === "journey_events") {
                  return Promise.resolve({
                    data: [
                      { id: "e-1", person_id: PERSON_1, event_type_id: "t-1", title: "Primeiro Contato" },
                    ],
                    error: null,
                  });
                }
                return Promise.resolve({ data: [], error: null });
              },
            }),
          };
        },
      }),
    }),
  };

  const res = await handleGetCentralPastoral(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(res.status, 200);
  assert.strictEqual(queriedChurchId, CHURCH_A);

  const data = (await res.json()) as {
    metrics: {
      totalPeople: number;
      peopleWithJourney: number;
      peopleWithOpenStep: number;
      overdueStepsCount: number;
      unassignedJourneysCount: number;
      unassignedStepsCount: number;
      coverageScore: number;
    };
  };

  assert.strictEqual(data.metrics.totalPeople, 2);
  assert.strictEqual(data.metrics.peopleWithJourney, 2);
  assert.strictEqual(data.metrics.peopleWithOpenStep, 1);
  assert.strictEqual(data.metrics.overdueStepsCount, 1);
  assert.strictEqual(data.metrics.unassignedJourneysCount, 1);
  assert.strictEqual(data.metrics.unassignedStepsCount, 1);
  assert.ok(data.metrics.coverageScore > 0);
});
