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
import type { AssignmentStatus } from "@/types/scale";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ScaleActionDeps = {
  supabaseClient?: any;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

const SCALE_MANAGERS = ["owner", "administrator", "pastor", "ministry_leader", "leader"];

function revalidateScales(deps?: ScaleActionDeps) {
  for (const p of ["/escalas", "/painel"]) {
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

export async function createMinistryScaleAction(
  input: {
    ministryId: string;
    eventName: string;
    eventDate: string;
    startTime: string;
    endTime?: string;
    notes?: string;
  },
  deps?: ScaleActionDeps,
) {
  if (!UUID_REGEX.test((input.ministryId ?? "").trim())) {
    return { error: "Selecione um ministério válido." };
  }
  const eventName = (input.eventName ?? "").trim();
  if (eventName.length < 2) {
    return { error: "Informe o nome do culto ou evento da escala." };
  }
  const eventDate = (input.eventDate ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    return { error: "Data da escala inválida." };
  }
  const startTime = (input.startTime ?? "").trim() || "19:00";
  const endTime = (input.endTime ?? "").trim() || "21:00";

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
  if (!SCALE_MANAGERS.includes(context.role)) {
    return { error: "Permissão insuficiente para criar escalas ministeriais." };
  }

  const { data: ministry } = await supabase
    .from("ministries")
    .select("id")
    .eq("id", input.ministryId.trim())
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (!ministry) {
    return { error: "Ministério não encontrado na igreja ativa." };
  }

  const { data, error } = await supabase
    .from("ministry_scales")
    .insert({
      church_id: context.churchId,
      ministry_id: input.ministryId.trim(),
      event_name: eventName.slice(0, 140),
      event_date: eventDate,
      start_time: startTime,
      end_time: endTime,
      status: "published",
      notes: (input.notes ?? "").trim().slice(0, 500) || null,
    })
    .select("id")
    .single();

  if (error) {
    return { error: error.message || "Erro ao criar escala ministerial." };
  }

  revalidateScales(deps);
  return { success: true, scaleId: data?.id as string };
}

export async function assignVolunteerToScaleAction(
  input: {
    scaleId: string;
    personId: string;
    roleName: string;
    allowConflictOverride?: boolean;
  },
  deps?: ScaleActionDeps,
) {
  if (!UUID_REGEX.test((input.scaleId ?? "").trim())) {
    return { error: "Escala inválida." };
  }
  if (!UUID_REGEX.test((input.personId ?? "").trim())) {
    return { error: "Selecione um voluntário válido." };
  }
  const roleName = (input.roleName ?? "").trim() || "Voluntário";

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
  if (!SCALE_MANAGERS.includes(context.role)) {
    return { error: "Permissão insuficiente para alocar voluntários em escalas." };
  }

  const { data: scale } = await supabase
    .from("ministry_scales")
    .select("id, church_id, event_date, start_time, end_time, event_name")
    .eq("id", input.scaleId.trim())
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (!scale) {
    return { error: "Escala não encontrada nesta igreja." };
  }

  const { data: person } = await supabase
    .from("people")
    .select("id, full_name")
    .eq("id", input.personId.trim())
    .eq("church_id", context.churchId)
    .neq("situation", "archived")
    .maybeSingle();

  if (!person) {
    return { error: "Voluntário não pertence à igreja ativa." };
  }

  // Verifica conflito de data/horário na mesma igreja antes de alocar
  let conflictWarning: string | null = null;
  const { data: sameDayScales } = await supabase
    .from("ministry_scales")
    .select("id, event_name, start_time")
    .eq("church_id", context.churchId)
    .eq("event_date", scale.event_date)
    .neq("status", "cancelled")
    .neq("id", scale.id);

  const otherScaleIds = (sameDayScales ?? []).map((s: any) => s.id);
  if (otherScaleIds.length > 0) {
    const { data: existingAssignments } = await supabase
      .from("scale_assignments")
      .select("id, scale_id, status, confirmation_status")
      .eq("person_id", person.id)
      .in("scale_id", otherScaleIds);

    const activeConflict = (existingAssignments ?? []).find((a: any) => {
      const st = a.confirmation_status ?? a.status;
      return st !== "declined" && st !== "substituted";
    });

    if (activeConflict) {
      const conflictScale = (sameDayScales ?? []).find(
        (s: any) => s.id === activeConflict.scale_id,
      );
      conflictWarning = `${person.full_name} já possui escala em "${conflictScale?.event_name ?? "outro ministério"}" nesta mesma data (${scale.event_date}).`;
      if (!input.allowConflictOverride) {
        return {
          conflict: true,
          warning: conflictWarning,
          error: `Conflito de horário detectado: ${conflictWarning} Marque confirmação explícita se desejar manter.`,
        };
      }
    }
  }

  const { error } = await supabase.from("scale_assignments").insert({
    scale_id: scale.id,
    church_id: context.churchId,
    person_id: person.id,
    role_name: roleName.slice(0, 80),
    status: "pending",
    confirmation_status: "pending",
  });

  if (error) {
    if (error.code === "23505") {
      return { error: "Este voluntário já está alocado nesta função nessa escala." };
    }
    return { error: error.message || "Erro ao alocar voluntário na escala." };
  }

  revalidateScales(deps);
  return { success: true, warning: conflictWarning };
}

export async function updateScaleAssignmentStatusAction(
  input: {
    assignmentId: string;
    status: AssignmentStatus;
    substitutedByPersonId?: string | null;
    notes?: string;
  },
  deps?: ScaleActionDeps,
) {
  if (!UUID_REGEX.test((input.assignmentId ?? "").trim())) {
    return { error: "Alocação inválida." };
  }
  if (!["pending", "confirmed", "declined", "substituted"].includes(input.status)) {
    return { error: "Status inválido." };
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

  const { data: assignment } = await supabase
    .from("scale_assignments")
    .select("id, scale_id, person_id, role_name")
    .eq("id", input.assignmentId.trim())
    .maybeSingle();

  if (!assignment) {
    return { error: "Alocação não encontrada." };
  }

  const { data: scale } = await supabase
    .from("ministry_scales")
    .select("id, church_id")
    .eq("id", assignment.scale_id)
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (!scale) {
    return { error: "Escala não pertence à igreja ativa." };
  }

  const isManager = SCALE_MANAGERS.includes(context.role);
  const isSelfVolunteer = Boolean(context.personId && assignment.person_id === context.personId);

  if (!isManager && !isSelfVolunteer) {
    return { error: "Permissão insuficiente para atualizar esta alocação." };
  }

  let subPersonId: string | null = null;
  if (input.status === "substituted" && input.substitutedByPersonId) {
    if (!UUID_REGEX.test(input.substitutedByPersonId.trim())) {
      return { error: "Substituto inválido." };
    }
    const { data: subPerson } = await supabase
      .from("people")
      .select("id")
      .eq("id", input.substitutedByPersonId.trim())
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .maybeSingle();
    if (!subPerson) {
      return { error: "Substituto não pertence à igreja ativa." };
    }
    subPersonId = subPerson.id;
  }

  const updatePayload: Record<string, unknown> = {
    status: input.status,
    confirmation_status: input.status,
    confirmed_at: input.status === "confirmed" ? new Date().toISOString() : null,
    substituted_by_person_id: subPersonId,
    updated_at: new Date().toISOString(),
  };
  if (typeof input.notes === "string" && input.notes.trim()) {
    updatePayload.notes = input.notes.trim().slice(0, 300);
  }

  const { error } = await supabase
    .from("scale_assignments")
    .update(updatePayload)
    .eq("id", assignment.id);

  if (error) {
    return { error: error.message || "Erro ao atualizar status da escala." };
  }

  // Quando substituído por outra pessoa, adiciona o substituto já confirmado na escala
  if (input.status === "substituted" && subPersonId) {
    await supabase.from("scale_assignments").insert({
      scale_id: assignment.scale_id,
      church_id: context.churchId,
      person_id: subPersonId,
      role_name: assignment.role_name,
      status: "confirmed",
      confirmation_status: "confirmed",
      confirmed_at: new Date().toISOString(),
      notes: "Substituição de escala",
    });
  }

  revalidateScales(deps);
  return { success: true };
}
