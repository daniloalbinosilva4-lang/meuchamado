"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  enforceActionWriteBillingGuard,
  type BillingAccessStateRow,
} from "@/lib/billing/guard";
import { calculateEventCapacity, type ChurchEvent, type EventRegistration } from "@/types/event";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type EventActionDeps = {
  supabaseClient?: any;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

const EVENT_MANAGERS = ["owner", "administrator", "pastor", "leader"];

function revalidateEvents(deps?: EventActionDeps) {
  for (const p of ["/eventos", "/painel", "/visitantes"]) {
    if (deps?.revalidate) deps.revalidate(p);
    else {
      try {
        revalidatePath(p);
      } catch {
        // outside Next runtime
      }
    }
  }
}

export async function createEventAction(
  input: {
    title: string;
    description?: string;
    eventDate: string;
    startTime: string;
    endTime?: string;
    location?: string;
    maxCapacity?: number | null;
    eventType?: string;
  },
  deps?: EventActionDeps,
) {
  const title = (input.title ?? "").trim();
  if (title.length < 2) {
    return { error: "Informe o título do evento." };
  }
  const eventDate = (input.eventDate ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    return { error: "Data do evento inválida." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const ctxRes = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase));
  if (!ctxRes.ok) {
    return { error: "Sessão inválida ou acesso negado." };
  }
  const { context } = ctxRes;
  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }
  if (!EVENT_MANAGERS.includes(context.role)) {
    return { error: "Permissão insuficiente para criar eventos." };
  }

  const maxCapacity =
    input.maxCapacity && Number(input.maxCapacity) > 0
      ? Math.floor(Number(input.maxCapacity))
      : null;

  const { data, error } = await supabase
    .from("events")
    .insert({
      church_id: context.churchId,
      title: title.slice(0, 140),
      description: (input.description ?? "").trim().slice(0, 1000) || null,
      event_date: eventDate,
      start_time: (input.startTime ?? "").trim() || "19:30",
      end_time: (input.endTime ?? "").trim() || null,
      location: (input.location ?? "").trim().slice(0, 140) || null,
      max_capacity: maxCapacity,
      event_type: (input.eventType ?? "general").trim() || "general",
      allows_visitor_checkin: true,
      requires_registration: true,
      is_published: true,
    })
    .select("id")
    .single();

  if (error) {
    return { error: error.message || "Erro ao criar evento." };
  }

  revalidateEvents(deps);
  return { success: true, eventId: data?.id as string };
}

export async function registerForEventAction(
  input: {
    eventId: string;
    personId?: string | null;
    fullName: string;
    phone?: string;
    email?: string;
    isVisitor?: boolean;
    isChild?: boolean;
    guardianName?: string;
    notes?: string;
  },
  deps?: EventActionDeps,
) {
  if (!UUID_REGEX.test((input.eventId ?? "").trim())) {
    return { error: "Evento inválido." };
  }
  const fullName = (input.fullName ?? "").trim();
  if (fullName.length < 2) {
    return { error: "Informe o nome completo do participante." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const ctxRes = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase));
  if (!ctxRes.ok) {
    return { error: "Sessão inválida ou acesso negado." };
  }
  const { context } = ctxRes;
  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }
  if (!EVENT_MANAGERS.includes(context.role)) {
    return { error: "Permissão insuficiente para inscrever participantes." };
  }

  const { data: event } = await supabase
    .from("events")
    .select("id, church_id, max_capacity, title, event_date, start_time, requires_registration, is_published, created_at")
    .eq("id", input.eventId.trim())
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (!event) {
    return { error: "Evento não encontrado na igreja ativa." };
  }

  let personId: string | null = null;
  if (input.personId && UUID_REGEX.test(input.personId.trim())) {
    const { data: person } = await supabase
      .from("people")
      .select("id")
      .eq("id", input.personId.trim())
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .maybeSingle();
    if (!person) {
      return { error: "Pessoa selecionada não pertence à igreja ativa." };
    }
    personId = person.id;
  }

  const { data: existingRegs } = await supabase
    .from("event_registrations")
    .select("id, event_id, status, full_name, created_at")
    .eq("event_id", event.id);

  const summary = calculateEventCapacity(
    event as ChurchEvent,
    (existingRegs ?? []) as EventRegistration[],
  );

  const status = summary.isFull ? "waitlist" : "confirmed";

  const { error } = await supabase.from("event_registrations").insert({
    event_id: event.id,
    person_id: personId,
    full_name: fullName.slice(0, 140),
    phone: (input.phone ?? "").trim().slice(0, 30) || null,
    email: (input.email ?? "").trim().slice(0, 140) || null,
    is_visitor: Boolean(input.isVisitor),
    is_child: Boolean(input.isChild),
    guardian_name: input.isChild ? (input.guardianName ?? "").trim().slice(0, 140) || null : null,
    status,
    notes: (input.notes ?? "").trim().slice(0, 300) || null,
  });

  if (error) {
    if (error.code === "23505") {
      return { error: "Esta pessoa já está inscrita neste evento." };
    }
    return { error: error.message || "Erro ao registrar inscrição no evento." };
  }

  revalidateEvents(deps);
  return { success: true, status };
}

export async function checkInEventRegistrationAction(
  input: {
    registrationId: string;
    undo?: boolean;
  },
  deps?: EventActionDeps,
) {
  if (!UUID_REGEX.test((input.registrationId ?? "").trim())) {
    return { error: "Inscrição inválida." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const ctxRes = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase));
  if (!ctxRes.ok) {
    return { error: "Sessão inválida ou acesso negado." };
  }
  const { context } = ctxRes;
  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }
  if (!EVENT_MANAGERS.includes(context.role)) {
    return { error: "Permissão insuficiente para realizar check-in." };
  }

  const { data: reg } = await supabase
    .from("event_registrations")
    .select("id, event_id")
    .eq("id", input.registrationId.trim())
    .maybeSingle();

  if (!reg) {
    return { error: "Inscrição não encontrada." };
  }

  const { data: event } = await supabase
    .from("events")
    .select("id")
    .eq("id", reg.event_id)
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (!event) {
    return { error: "Evento não pertence à igreja ativa." };
  }

  const { error } = await supabase
    .from("event_registrations")
    .update({
      status: input.undo ? "confirmed" : "checked_in",
      checked_in_at: input.undo ? null : new Date().toISOString(),
      checked_in_by_user_id: input.undo ? null : context.authUserId,
    })
    .eq("id", reg.id);

  if (error) {
    return { error: error.message || "Erro ao registrar check-in." };
  }

  revalidateEvents(deps);
  return { success: true };
}
