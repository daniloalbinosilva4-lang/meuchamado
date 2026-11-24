/**
 * Contratos tipados para o módulo de Eventos e Inscrições.
 * Meu Chamado - Desenvolvimento Ministerial
 */

export type EventRegistrationStatus =
  | "confirmed"
  | "waitlist"
  | "checked_in"
  | "cancelled";

export interface ChurchEvent {
  id: string;
  church_id: string;
  title: string;
  description?: string | null;
  event_date: string; // YYYY-MM-DD
  start_time: string; // HH:mm
  end_time?: string | null;
  location?: string | null;
  max_capacity?: number | null;
  event_type?: string | null;
  allows_visitor_checkin?: boolean;
  requires_registration: boolean;
  is_published: boolean;
  created_at: string;
  updated_at?: string;
}

export interface EventRegistration {
  id: string;
  event_id: string;
  person_id?: string | null;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  is_visitor?: boolean;
  is_child?: boolean;
  guardian_name?: string | null;
  status: EventRegistrationStatus;
  checked_in_at?: string | null;
  created_at: string;
}

export interface EventCapacitySummary {
  totalRegistrations: number;
  confirmedCount: number;
  waitlistCount: number;
  checkedInCount: number;
  maxCapacity: number | null;
  isFull: boolean;
  availableSpots: number | null;
  occupancyPercent: number;
}

/**
 * Calcula a lotação e estatísticas de inscrições de um evento.
 */
export function calculateEventCapacity(
  event: ChurchEvent,
  registrations: EventRegistration[]
): EventCapacitySummary {
  const activeRegistrations = registrations.filter(
    (r) => r.status !== "cancelled"
  );
  const checkedIn = activeRegistrations.filter((r) => r.status === "checked_in");
  const confirmed = activeRegistrations.filter(
    (r) => r.status === "confirmed" || r.status === "checked_in"
  );
  const waitlist = activeRegistrations.filter((r) => r.status === "waitlist");

  const max = event.max_capacity ?? null;
  const confirmedCount = confirmed.length;
  const isFull = max !== null && confirmedCount >= max;
  const availableSpots = max !== null ? Math.max(0, max - confirmedCount) : null;
  const occupancyPercent =
    max !== null && max > 0
      ? Math.min(100, Math.round((confirmedCount / max) * 100))
      : 100;

  return {
    totalRegistrations: activeRegistrations.length,
    confirmedCount,
    waitlistCount: waitlist.length,
    checkedInCount: checkedIn.length,
    maxCapacity: max,
    isFull,
    availableSpots,
    occupancyPercent,
  };
}
