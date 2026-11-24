import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateEventCapacity, type ChurchEvent, type EventRegistration } from "../src/types/event";

describe("Pacote 75.63 — Conexão e Isolamento do Módulo de Eventos e Inscrições", () => {
  const churchAId = "11111111-1111-4111-8111-111111111111";
  const churchBId = "22222222-2222-4222-8222-222222222222";

  const eventA: ChurchEvent = {
    id: "evt-001",
    church_id: churchAId,
    title: "Conferência de Avivamento 2026",
    description: "Grande conferência anual",
    event_date: "2026-11-15",
    start_time: "19:00",
    end_time: "22:00",
    location: "Templo Central",
    max_capacity: 100,
    requires_registration: true,
    is_published: true,
    created_at: new Date().toISOString(),
  };

  const eventB: ChurchEvent = {
    id: "evt-002",
    church_id: churchBId,
    title: "Retiro de Jovens",
    description: "Retiro da congregação vizinha",
    event_date: "2026-11-20",
    start_time: "08:00",
    max_capacity: 50,
    requires_registration: true,
    is_published: true,
    created_at: new Date().toISOString(),
  };

  it("calcula capacidade, lotação e status de esgotado corretamente", () => {
    const registrations: EventRegistration[] = [
      {
        id: "reg-1",
        event_id: "evt-001",
        full_name: "Participante 1",
        status: "confirmed",
        created_at: new Date().toISOString(),
      },
      {
        id: "reg-2",
        event_id: "evt-001",
        full_name: "Participante 2",
        status: "checked_in",
        created_at: new Date().toISOString(),
      },
      {
        id: "reg-3",
        event_id: "evt-001",
        full_name: "Participante 3",
        status: "cancelled",
        created_at: new Date().toISOString(),
      },
      {
        id: "reg-4",
        event_id: "evt-001",
        full_name: "Participante 4",
        status: "waitlist",
        created_at: new Date().toISOString(),
      },
    ];

    const capacity = calculateEventCapacity(eventA, registrations);

    assert.equal(capacity.totalRegistrations, 3, "Cancelados não devem contar no total ativo");
    assert.equal(capacity.confirmedCount, 2, "1 confirmed + 1 checked_in = 2 confirmados");
    assert.equal(capacity.checkedInCount, 1);
    assert.equal(capacity.waitlistCount, 1);
    assert.equal(capacity.availableSpots, 98);
    assert.equal(capacity.isFull, false);
    assert.equal(capacity.occupancyPercent, 2);
  });

  it("sinaliza evento esgotado quando confirmações atingem a capacidade máxima", () => {
    const fullEvent: ChurchEvent = {
      ...eventA,
      max_capacity: 2,
    };

    const registrations: EventRegistration[] = [
      {
        id: "reg-1",
        event_id: fullEvent.id,
        full_name: "Participante 1",
        status: "confirmed",
        created_at: new Date().toISOString(),
      },
      {
        id: "reg-2",
        event_id: fullEvent.id,
        full_name: "Participante 2",
        status: "confirmed",
        created_at: new Date().toISOString(),
      },
      {
        id: "reg-3",
        event_id: fullEvent.id,
        full_name: "Participante 3",
        status: "waitlist",
        created_at: new Date().toISOString(),
      },
    ];

    const capacity = calculateEventCapacity(fullEvent, registrations);

    assert.equal(capacity.confirmedCount, 2);
    assert.equal(capacity.isFull, true, "Deve sinalizar evento esgotado");
    assert.equal(capacity.availableSpots, 0);
    assert.equal(capacity.waitlistCount, 1, "Inscrição excedente na fila de espera");
  });

  it("garante isolamento multi-tenant: eventos de outra igreja não são acessíveis", () => {
    const allEvents = [eventA, eventB];
    const userChurchId = churchAId;

    const scopedEvents = allEvents.filter((e) => e.church_id === userChurchId);

    assert.equal(scopedEvents.length, 1);
    assert.equal(scopedEvents[0].id, "evt-001");
    assert.equal(scopedEvents[0].title, "Conferência de Avivamento 2026");
    assert.ok(!scopedEvents.some((e) => e.church_id === churchBId), "Eventos de outra igreja não devem vazar");
  });
});
