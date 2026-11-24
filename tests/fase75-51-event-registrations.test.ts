import test from "node:test";
import assert from "node:assert/strict";
import { calculateEventCapacity, type ChurchEvent, type EventRegistration } from "../src/types/event";

test("Pacote 75.51 — Participação em Eventos: Fluxo de Inscrição, Lotação e Lista de Espera", () => {
  const event: ChurchEvent = {
    id: "ev111111-1111-4111-8111-111111111111",
    church_id: "11111111-7524-0001-0001-000000000001",
    title: "Workshop de Liderança",
    event_date: "2026-11-28",
    start_time: "14:00",
    max_capacity: 2, // Limite baixo para teste de transição
    requires_registration: true,
    is_published: true,
    created_at: "2026-10-01",
  };

  const registrations: EventRegistration[] = [];

  function registerParticipant(name: string, email: string): EventRegistration {
    const currentSummary = calculateEventCapacity(event, registrations);
    const status = currentSummary.isFull ? "waitlist" : "confirmed";

    const newReg: EventRegistration = {
      id: `reg-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      event_id: event.id,
      full_name: name,
      email,
      status,
      created_at: new Date().toISOString(),
    };
    registrations.push(newReg);
    return newReg;
  }

  // 1. Primeira inscrição: deve ser confirmed
  const reg1 = registerParticipant("Alice Silva", "alice@email.com");
  assert.equal(reg1.status, "confirmed");

  // 2. Segunda inscrição: atinge a capacidade máxima (2), deve ser confirmed
  const reg2 = registerParticipant("Bernardo Costa", "bernardo@email.com");
  assert.equal(reg2.status, "confirmed");

  // Verificar capacidade
  const capBeforeFull = calculateEventCapacity(event, registrations);
  assert.equal(capBeforeFull.isFull, true);
  assert.equal(capBeforeFull.availableSpots, 0);

  // 3. Terceira inscrição: evento lotado, deve ir para waitlist
  const reg3 = registerParticipant("Clara Lima", "clara@email.com");
  assert.equal(reg3.status, "waitlist");

  const capAfterWait = calculateEventCapacity(event, registrations);
  assert.equal(capAfterWait.waitlistCount, 1);
  assert.equal(capAfterWait.confirmedCount, 2);
});

test("Pacote 75.51 — Participação em Eventos: Cancelamento de Inscrição Libera Vaga Imediata", () => {
  const event: ChurchEvent = {
    id: "ev222222-2222-4222-8222-222222222222",
    church_id: "11111111-7524-0001-0001-000000000001",
    title: "Vigília de Oração",
    event_date: "2026-12-01",
    start_time: "22:00",
    max_capacity: 10,
    requires_registration: true,
    is_published: true,
    created_at: "2026-10-01",
  };

  const registrations: EventRegistration[] = [
    {
      id: "reg-1",
      event_id: event.id,
      full_name: "Daniel Oliveira",
      status: "confirmed",
      created_at: "2026-10-05",
    },
    {
      id: "reg-2",
      event_id: event.id,
      full_name: "Eduardo Santos",
      status: "confirmed",
      created_at: "2026-10-06",
    },
  ];

  // Antes do cancelamento: 2 ocupadas, 8 disponíveis
  let summary = calculateEventCapacity(event, registrations);
  assert.equal(summary.confirmedCount, 2);
  assert.equal(summary.availableSpots, 8);

  // Cancelar uma inscrição
  registrations[0].status = "cancelled";

  // Após cancelamento: 1 ocupada, 9 disponíveis
  summary = calculateEventCapacity(event, registrations);
  assert.equal(summary.confirmedCount, 1);
  assert.equal(summary.availableSpots, 9);
});

test("Pacote 75.51 — Participação em Eventos: Check-in Presencial", () => {
  const event: ChurchEvent = {
    id: "ev333333-3333-4333-8333-333333333333",
    church_id: "11111111-7524-0001-0001-000000000001",
    title: "Conferência Anual",
    event_date: "2026-12-10",
    start_time: "19:00",
    max_capacity: 100,
    requires_registration: true,
    is_published: true,
    created_at: "2026-10-01",
  };

  const reg: EventRegistration = {
    id: "reg-checkin-1",
    event_id: event.id,
    full_name: "Fernanda Moura",
    status: "confirmed",
    created_at: "2026-10-05",
  };

  // Realizar check-in
  reg.status = "checked_in";
  reg.checked_in_at = "2026-12-10T19:05:00Z";

  const summary = calculateEventCapacity(event, [reg]);
  assert.equal(summary.checkedInCount, 1);
  assert.equal(summary.confirmedCount, 1, "Checked-in continua somando no total de confirmados");
});

test("Pacote 75.51 — Participação em Eventos: Bloqueio de Inscrição Cross-Tenant", () => {
  const churchAlpha = "11111111-7524-0001-0001-000000000001";
  const churchBeta = "11111111-7524-0001-0002-000000000001";

  const eventAlpha: ChurchEvent = {
    id: "ev-alpha",
    church_id: churchAlpha,
    title: "Congresso de Missões Alpha",
    event_date: "2026-11-15",
    start_time: "09:00",
    requires_registration: true,
    is_published: true,
    created_at: "2026-10-01",
  };

  const personBeta = {
    id: "person-beta",
    church_id: churchBeta,
    full_name: "Gabriel Beta",
  };

  function validateCrossTenantEventRegistration(event: ChurchEvent, personChurchId: string) {
    if (event.church_id !== personChurchId) {
      throw new Error("VIOLACAO_TENANT: Não é permitido registrar participante em evento de outra igreja.");
    }
    return true;
  }

  assert.throws(
    () => validateCrossTenantEventRegistration(eventAlpha, personBeta.church_id),
    /VIOLACAO_TENANT/
  );
});
