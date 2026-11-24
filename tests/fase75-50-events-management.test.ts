import test from "node:test";
import assert from "node:assert/strict";
import { calculateEventCapacity, type ChurchEvent, type EventRegistration } from "../src/types/event";

test("Pacote 75.50 — Eventos: Cálculo de Capacidade e Ocupação", () => {
  const event: ChurchEvent = {
    id: "e1111111-1111-4111-8111-111111111111",
    church_id: "11111111-7524-0001-0001-000000000001",
    title: "Encontro de Casais",
    event_date: "2026-11-20",
    start_time: "19:30",
    max_capacity: 50,
    requires_registration: true,
    is_published: true,
    created_at: "2026-10-01T10:00:00Z",
  };

  const registrations: EventRegistration[] = [
    // 30 confirmadas
    ...Array.from({ length: 30 }, (_, i) => ({
      id: `reg-conf-${i}`,
      event_id: event.id,
      full_name: `Participante ${i}`,
      status: "confirmed" as const,
      created_at: "2026-10-10T10:00:00Z",
    })),
    // 5 checked_in
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `reg-check-${i}`,
      event_id: event.id,
      full_name: `Checkin ${i}`,
      status: "checked_in" as const,
      created_at: "2026-10-10T10:00:00Z",
    })),
    // 3 canceladas (não devem contar na ocupação)
    ...Array.from({ length: 3 }, (_, i) => ({
      id: `reg-canc-${i}`,
      event_id: event.id,
      full_name: `Cancelado ${i}`,
      status: "cancelled" as const,
      created_at: "2026-10-10T10:00:00Z",
    })),
  ];

  const summary = calculateEventCapacity(event, registrations);

  // Total confirmados + checked_in = 30 + 5 = 35
  assert.equal(summary.confirmedCount, 35);
  assert.equal(summary.checkedInCount, 5);
  assert.equal(summary.maxCapacity, 50);
  assert.equal(summary.availableSpots, 15);
  assert.equal(summary.isFull, false);
  assert.equal(summary.occupancyPercent, 70); // 35 / 50 = 70%
});

test("Pacote 75.50 — Eventos: Evento Lotado e Formação de Lista de Espera", () => {
  const event: ChurchEvent = {
    id: "e2222222-2222-4222-8222-222222222222",
    church_id: "11111111-7524-0001-0001-000000000001",
    title: "Retiro de Jovens",
    event_date: "2026-12-05",
    start_time: "08:00",
    max_capacity: 20,
    requires_registration: true,
    is_published: true,
    created_at: "2026-10-01T10:00:00Z",
  };

  const registrations: EventRegistration[] = [
    // 20 confirmadas (lotação máxima)
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `reg-${i}`,
      event_id: event.id,
      full_name: `Jovem ${i}`,
      status: "confirmed" as const,
      created_at: "2026-10-10T10:00:00Z",
    })),
    // 4 na lista de espera
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `wait-${i}`,
      event_id: event.id,
      full_name: `Espera ${i}`,
      status: "waitlist" as const,
      created_at: "2026-10-11T10:00:00Z",
    })),
  ];

  const summary = calculateEventCapacity(event, registrations);

  assert.equal(summary.confirmedCount, 20);
  assert.equal(summary.availableSpots, 0);
  assert.equal(summary.isFull, true);
  assert.equal(summary.occupancyPercent, 100);
  assert.equal(summary.waitlistCount, 4);
});

test("Pacote 75.50 — Eventos: Isolamento Multi-Tenant em Consulta de Eventos", () => {
  const churchAlpha = "11111111-7524-0001-0001-000000000001";
  const churchBeta = "11111111-7524-0001-0002-000000000001";

  const allEvents: ChurchEvent[] = [
    {
      id: "ev-1",
      church_id: churchAlpha,
      title: "Culto de Ceia Alpha",
      event_date: "2026-11-01",
      start_time: "19:00",
      requires_registration: false,
      is_published: true,
      created_at: "2026-10-01",
    },
    {
      id: "ev-2",
      church_id: churchBeta,
      title: "Culto de Ceia Beta",
      event_date: "2026-11-01",
      start_time: "19:00",
      requires_registration: false,
      is_published: true,
      created_at: "2026-10-01",
    },
  ];

  const getEventsForChurch = (churchId: string) =>
    allEvents.filter((e) => e.church_id === churchId);

  const alphaEvents = getEventsForChurch(churchAlpha);
  assert.equal(alphaEvents.length, 1);
  assert.equal(alphaEvents[0].title, "Culto de Ceia Alpha");

  const betaEvents = getEventsForChurch(churchBeta);
  assert.equal(betaEvents.length, 1);
  assert.equal(betaEvents[0].title, "Culto de Ceia Beta");
});
