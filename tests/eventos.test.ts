import test from "node:test";
import assert from "node:assert";
import {
  calculateEventCapacity,
  type ChurchEvent,
  type EventRegistration,
} from "../src/types/event";

test("Eventos: 1. Calcula capacidade e ocupação com precisão", () => {
  const event: ChurchEvent = {
    id: "e-1",
    church_id: "c-1",
    title: "Conferência de Liderança",
    event_date: "2026-11-15",
    start_time: "09:00",
    max_capacity: 100,
    requires_registration: true,
    is_published: true,
    created_at: "2026-10-01",
  };

  const registrations: EventRegistration[] = [
    { id: "r-1", event_id: "e-1", full_name: "P1", status: "confirmed", created_at: "2026-10-02" },
    { id: "r-2", event_id: "e-1", full_name: "P2", status: "confirmed", created_at: "2026-10-02" },
    { id: "r-3", event_id: "e-1", full_name: "P3", status: "checked_in", created_at: "2026-10-02" },
    { id: "r-4", event_id: "e-1", full_name: "P4", status: "cancelled", created_at: "2026-10-02" },
  ];

  const summary = calculateEventCapacity(event, registrations);
  assert.strictEqual(summary.totalRegistrations, 3);
  assert.strictEqual(summary.confirmedCount, 3);
  assert.strictEqual(summary.checkedInCount, 1);
  assert.strictEqual(summary.availableSpots, 97);
  assert.strictEqual(summary.isFull, false);
  assert.strictEqual(summary.occupancyPercent, 3);
});

test("Eventos: 2. Identifica evento esgotado e direciona para lista de espera", () => {
  const event: ChurchEvent = {
    id: "e-2",
    church_id: "c-1",
    title: "Retiro de Casais",
    event_date: "2026-12-05",
    start_time: "18:00",
    max_capacity: 2,
    requires_registration: true,
    is_published: true,
    created_at: "2026-10-01",
  };

  const registrations: EventRegistration[] = [
    { id: "r-1", event_id: "e-2", full_name: "Casal 1", status: "confirmed", created_at: "2026-10-02" },
    { id: "r-2", event_id: "e-2", full_name: "Casal 2", status: "confirmed", created_at: "2026-10-02" },
    { id: "r-3", event_id: "e-2", full_name: "Casal 3", status: "waitlist", created_at: "2026-10-03" },
  ];

  const summary = calculateEventCapacity(event, registrations);
  assert.strictEqual(summary.confirmedCount, 2);
  assert.strictEqual(summary.waitlistCount, 1);
  assert.strictEqual(summary.availableSpots, 0);
  assert.strictEqual(summary.isFull, true);
  assert.strictEqual(summary.occupancyPercent, 100);
});

test("Eventos: 3. Suporta evento sem limite pré-definido de vagas (capacidade livre)", () => {
  const event: ChurchEvent = {
    id: "e-3",
    church_id: "c-1",
    title: "Culto de Gratidão",
    event_date: "2026-12-31",
    start_time: "21:00",
    max_capacity: null,
    requires_registration: false,
    is_published: true,
    created_at: "2026-10-01",
  };

  const summary = calculateEventCapacity(event, []);
  assert.strictEqual(summary.maxCapacity, null);
  assert.strictEqual(summary.isFull, false);
  assert.strictEqual(summary.availableSpots, null);
});

test("Eventos: 4. createEventAction, registerForEventAction (visitante/infantil) e checkInEventRegistrationAction", async () => {
  const {
    createEventAction,
    registerForEventAction,
    checkInEventRegistrationAction,
  } = await import("../src/app/eventos/actions");

  const eventId = "11111111-1111-4111-8111-111111111111";
  const regId = "22222222-2222-4222-8222-222222222222";
  let insertedReg: any = null;
  let checkedInPayload: any = null;

  const mockSupabase: any = {
    from: (table: string) => ({
      select: () => mockSupabase.from(table),
      eq: (col: string) => {
        if (table === "event_registrations" && col === "event_id") {
          return Promise.resolve({ data: [], error: null });
        }
        return mockSupabase.from(table);
      },
      maybeSingle: async () => {
        if (table === "events") {
          return {
            data: { id: eventId, church_id: "church-1", max_capacity: 50, event_date: "2026-11-30", start_time: "19:30", requires_registration: true, is_published: true, created_at: "2026-11-21" },
            error: null,
          };
        }
        return { data: { id: regId, event_id: eventId }, error: null };
      },
      insert: (payload: any) => {
        if (table === "event_registrations") {
          insertedReg = payload;
          return Promise.resolve({ error: null });
        }
        return { select: () => ({ single: async () => ({ data: { id: eventId }, error: null }) }) };
      },
      update: (payload: any) => {
        checkedInPayload = payload;
        return { eq: async () => ({ error: null }) };
      },
    }),
  };

  const deps: any = {
    supabaseClient: mockSupabase,
    contextResult: {
      ok: true,
      context: { churchId: "church-1", userId: "u-1", role: "leader", displayName: "Líder" },
    },
    revalidate: () => {},
  };

  const ev = await createEventAction(
    { title: "Culto Paz Kids", eventDate: "2026-11-30", startTime: "19:30", eventType: "kids" },
    deps,
  );
  assert.strictEqual(ev.success, true);

  const reg = await registerForEventAction(
    { eventId, fullName: "Pedro Silva", isVisitor: true, isChild: true, guardianName: "Maria Silva" },
    deps,
  );
  assert.strictEqual(reg.success, true);
  assert.strictEqual(reg.status, "confirmed");
  assert.strictEqual(insertedReg?.is_child, true);
  assert.strictEqual(insertedReg?.guardian_name, "Maria Silva");

  const ci = await checkInEventRegistrationAction({ registrationId: regId }, deps);
  assert.strictEqual(ci.success, true);
  assert.strictEqual(checkedInPayload?.status, "checked_in");
  assert.ok(checkedInPayload?.checked_in_at);
});
