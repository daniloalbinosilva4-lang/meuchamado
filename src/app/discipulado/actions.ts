"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  enforceActionWriteBillingGuard,
  type BillingAccessStateRow,
} from "@/lib/billing/guard";

export type DiscipleshipActionDependencies = {
  supabaseClient?: unknown;
  adminClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface SupabaseQueryFilter
  extends PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> {
  eq: (col: string, val: unknown) => SupabaseQueryFilter;
  in: (col: string, vals: unknown[]) => SupabaseQueryFilter;
  order: (col: string, opts?: { ascending?: boolean }) => SupabaseQueryFilter;
  limit: (n: number) => SupabaseQueryFilter;
  select: (cols?: string) => SupabaseQueryFilter;
  single: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  maybeSingle: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
}

interface GenericSupabaseClient {
  from: (table: string) => {
    select: (cols?: string) => SupabaseQueryFilter;
    insert: (payload: Record<string, unknown>) => SupabaseQueryFilter;
    update: (payload: Record<string, unknown>) => SupabaseQueryFilter;
  };
  rpc?: (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
}

function safeRevalidate(path: string, customRevalidate?: (p: string) => void) {
  if (customRevalidate) {
    customRevalidate(path);
    return;
  }
  try {
    revalidatePath(path);
  } catch {
    // Ignorado em testes unitários fora de runtime Next.js
  }
}

/**
 * Atribui ou troca o discipulador responsável por uma jornada usando o motor canônico
 * (person_journeys.responsible_person_id e RPC assign_journey_responsible).
 */
export async function assignDisciplerAction(
  formData: FormData,
  deps?: DiscipleshipActionDependencies,
) {
  const personJourneyId = formData.get("person_journey_id")?.toString().trim() ?? "";
  if (!UUID_REGEX.test(personJourneyId)) {
    return { error: "Identificador da jornada inválido." };
  }

  const membershipRaw = formData.get("membership_id")?.toString().trim() ?? "";
  if (membershipRaw && !UUID_REGEX.test(membershipRaw)) {
    return { error: "Discipulador selecionado inválido." };
  }
  const membershipId = membershipRaw || null;

  const personIdRaw = formData.get("person_id")?.toString().trim() ?? "";

  const supabase = (deps?.supabaseClient ??
    (deps?.contextResult ? null : await createServerSupabaseClient())) as GenericSupabaseClient | null;
  const contextResult =
    deps?.contextResult ?? (await resolveCurrentChurchContext(supabase as never));

  if (!contextResult.ok) {
    return {
      error:
        contextResult.reason === "unauthenticated"
          ? "Sessão expirada. Faça login novamente."
          : "Acesso negado à igreja atual.",
    };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    adminSupabaseClient: deps?.adminClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }
  if (!["owner", "administrator", "pastor", "leader"].includes(context.role)) {
    return { error: "Você não possui permissão para atribuir discipulador." };
  }

  // Tenta RPC canônica assign_journey_responsible com sessão do usuário
  if (supabase && typeof supabase.rpc === "function") {
    try {
      const { data, error } = await supabase.rpc("assign_journey_responsible", {
        target_person_journey_id: personJourneyId,
        target_membership_id: membershipId,
      });

      if (!error) {
        const row = (Array.isArray(data) ? data[0] : data) as {
          person_id?: string;
          responsible_person_id?: string | null;
          responsible_name?: string | null;
        } | null;

        const targetPersonId = row?.person_id ?? personIdRaw;
        safeRevalidate("/discipulado", deps?.revalidate);
        safeRevalidate("/central-pastoral", deps?.revalidate);
        if (targetPersonId) safeRevalidate(`/pessoas/${targetPersonId}`, deps?.revalidate);

        return {
          success: true,
          personId: targetPersonId,
          responsiblePersonId: row?.responsible_person_id ?? null,
          responsibleName: row?.responsible_name ?? null,
        };
      }

      const isNotFoundOrLegacyPerm =
        error.code === "42883" ||
        error.code === "PGRST202" ||
        error.message?.includes("Could not find the function") ||
        (context.role === "leader" && error.message?.includes("Você não possui permissão"));

      if (!isNotFoundOrLegacyPerm) {
        return { error: error.message || "Não foi possível definir o discipulador." };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("Falha na RPC assign_journey_responsible, tentando atualização segura:", msg);
    }
  }

  const writeClient = (deps?.adminClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const readClient = (supabase ?? writeClient) as GenericSupabaseClient;

  let resolvedPersonId: string | null = null;
  let resolvedName: string | null = null;

  if (membershipId) {
    const { data: membership } = (await readClient
      .from("church_memberships")
      .select("person_id, role")
      .eq("id", membershipId)
      .eq("church_id", context.churchId)
      .eq("status", "active")
      .maybeSingle()) as unknown as {
      data: { person_id: string | null; role: string } | null;
    };

    if (membership?.person_id) {
      resolvedPersonId = membership.person_id;
    } else {
      // Permite também personId de líder/auxiliar de Life ou cuidador aprovado da igreja
      const [{ data: lifeMatch }, { data: cgMatch }] = (await Promise.all([
        readClient
          .from("lifes")
          .select("leader_person_id, co_leader_person_id")
          .eq("church_id", context.churchId)
          .eq("is_active", true),
        readClient
          .from("caregiver_profiles")
          .select("person_id, status")
          .eq("church_id", context.churchId)
          .eq("person_id", membershipId)
          .eq("status", "approved")
          .maybeSingle(),
      ])) as unknown as [
        { data: Array<{ leader_person_id: string | null; co_leader_person_id: string | null }> | null },
        { data: { person_id: string; status: string } | null },
      ];

      const isLifeLeader = (lifeMatch ?? []).some(
        (l) => l.leader_person_id === membershipId || l.co_leader_person_id === membershipId,
      );

      if (isLifeLeader || cgMatch?.person_id === membershipId) {
        resolvedPersonId = membershipId;
      } else {
        return { error: "O discipulador selecionado não está ativo nesta igreja." };
      }
    }

    const { data: leaderPerson } = (await readClient
      .from("people")
      .select("full_name")
      .eq("id", resolvedPersonId)
      .eq("church_id", context.churchId)
      .maybeSingle()) as unknown as { data: { full_name: string } | null };
    resolvedName = leaderPerson?.full_name ?? null;
  }

  const { data: updatedJourney, error: updateError } = (await writeClient
    .from("person_journeys")
    .update({
      responsible_person_id: resolvedPersonId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", personJourneyId)
    .eq("church_id", context.churchId)
    .select("id, person_id")
    .single()) as unknown as {
    data: { id: string; person_id: string } | null;
    error: { message: string } | null;
  };

  if (updateError || !updatedJourney) {
    return { error: "Não foi possível atualizar o discipulador na jornada." };
  }

  safeRevalidate("/discipulado", deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);
  safeRevalidate(`/pessoas/${updatedJourney.person_id}`, deps?.revalidate);

  return {
    success: true,
    personId: updatedJourney.person_id,
    responsiblePersonId: resolvedPersonId,
    responsibleName: resolvedName,
  };
}

/**
 * Registra encontro de discipulado em journey_events (origin='discipleship', visibility='leaders'|'pastoral')
 * atualizando person_journeys.last_progress_at e opcionalmente criando um próximo passo.
 */
export async function recordDiscipleshipMeetingAction(
  formData: FormData,
  deps?: DiscipleshipActionDependencies,
) {
  const personId = formData.get("person_id")?.toString().trim() ?? "";
  if (!UUID_REGEX.test(personId)) {
    return { error: "Identificador do discípulo inválido." };
  }

  const personJourneyRaw = formData.get("person_journey_id")?.toString().trim() ?? "";
  const personJourneyId = UUID_REGEX.test(personJourneyRaw) ? personJourneyRaw : null;

  const title =
    formData.get("title")?.toString().trim().slice(0, 150) || "Encontro de Discipulado";
  const summary = formData.get("summary")?.toString().trim().slice(0, 1500) || null;
  const pastoralNote = formData.get("pastoral_note")?.toString().trim().slice(0, 1500) || null;
  const occurredAtRaw = formData.get("occurred_at")?.toString().trim() || "";
  const occurredAt =
    occurredAtRaw && !Number.isNaN(new Date(occurredAtRaw).getTime())
      ? new Date(occurredAtRaw).toISOString()
      : new Date().toISOString();

  const createNextStep = formData.get("create_next_step")?.toString() === "true";
  const nextStepTitle =
    formData.get("next_step_title")?.toString().trim().slice(0, 180) || null;
  const nextStepDueRaw = formData.get("next_step_due_at")?.toString().trim() || "";
  const nextStepDueAt =
    nextStepDueRaw && !Number.isNaN(new Date(nextStepDueRaw).getTime())
      ? new Date(nextStepDueRaw).toISOString()
      : null;

  if (!summary && !pastoralNote) {
    return { error: "Informe ao menos um resumo operacional do encontro." };
  }

  const supabase = (deps?.supabaseClient ??
    (deps?.contextResult ? null : await createServerSupabaseClient())) as GenericSupabaseClient | null;
  const contextResult =
    deps?.contextResult ?? (await resolveCurrentChurchContext(supabase as never));

  if (!contextResult.ok) {
    return {
      error:
        contextResult.reason === "unauthenticated"
          ? "Sessão expirada. Faça login novamente."
          : "Acesso negado à igreja atual.",
    };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    adminSupabaseClient: deps?.adminClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }
  if (!["owner", "administrator", "pastor", "leader", "discipler"].includes(context.role)) {
    return { error: "Você não possui permissão para registrar encontros de discipulado." };
  }

  const writeClient = (deps?.adminClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const rpcClient = (typeof writeClient?.rpc === "function"
    ? writeClient
    : typeof supabase?.rpc === "function"
      ? supabase
      : null) as GenericSupabaseClient | null;

  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data, error } = await rpcClient.rpc("record_discipleship_meeting", {
        p_church_id: context.churchId,
        p_person_id: personId,
        p_person_journey_id: personJourneyId,
        p_title: title,
        p_summary: summary,
        p_pastoral_note: pastoralNote,
        p_occurred_at: occurredAt,
        p_create_next_step: createNextStep,
        p_next_step_title: nextStepTitle,
        p_next_step_due_at: nextStepDueAt,
        p_performed_by: context.authUserId,
      });

      const rpcRes = data as {
        success?: boolean;
        meeting_event_id?: string;
        pastoral_event_id?: string | null;
        next_step_id?: string | null;
      } | null;

      if (!error && rpcRes?.success) {
        safeRevalidate("/discipulado", deps?.revalidate);
        safeRevalidate("/central-pastoral", deps?.revalidate);
        safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);

        return {
          success: true,
          meetingEventId: rpcRes.meeting_event_id,
          pastoralEventId: rpcRes.pastoral_event_id ?? null,
          nextStepId: rpcRes.next_step_id ?? null,
        };
      }

      if (error) {
        const isNotFound =
          error.code === "42883" ||
          error.code === "PGRST202" ||
          error.message?.includes("Could not find the function") ||
          error.message?.includes("does not exist");
        if (!isNotFound) {
          return { error: error.message || "Não foi possível registrar o encontro." };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("Falha na RPC record_discipleship_meeting, usando fallback:", msg);
    }
  }

  // Fallback relacional seguro (mantendo segregação discipler e visibilidade leaders/pastoral)
  const readClient = (supabase ?? writeClient) as GenericSupabaseClient;
  const { data: journeyRow } = (await readClient
    .from("person_journeys")
    .select("id, responsible_person_id")
    .eq("church_id", context.churchId)
    .eq("person_id", personId)
    .maybeSingle()) as unknown as {
    data: { id: string; responsible_person_id: string | null } | null;
  };

  if (context.role === "discipler") {
    if (!journeyRow || !context.personId || journeyRow.responsible_person_id !== context.personId) {
      return {
        error: "Acesso negado: discipulador só pode registrar encontros para seus próprios discípulos.",
      };
    }
  }

  const { data: eventTypes } = (await readClient
    .from("journey_event_types")
    .select("id, internal_key")
    .in("internal_key", ["discipleship_meeting", "journey_responsible_changed"])) as unknown as {
    data: Array<{ id: string; internal_key: string }> | null;
  };

  const eventTypeId =
    eventTypes?.find((et) => et.internal_key === "discipleship_meeting")?.id ??
    eventTypes?.[0]?.id ??
    null;

  if (!eventTypeId) {
    return { error: "Tipo de evento de encontro não configurado." };
  }

  const { data: meetingEvent, error: eventError } = (await writeClient
    .from("journey_events")
    .insert({
      church_id: context.churchId,
      person_id: personId,
      person_journey_id: personJourneyId ?? journeyRow?.id ?? null,
      event_type_id: eventTypeId,
      title,
      description: summary,
      occurred_at: occurredAt,
      origin: "discipleship",
      visibility: "leaders",
      status: "valid",
      created_by_person_id: context.personId,
      metadata: {
        module: "discipleship",
        has_pastoral_note: Boolean(pastoralNote),
      },
    })
    .select("id")
    .single()) as unknown as { data: { id?: string } | null; error: { message: string } | null };

  if (eventError || !meetingEvent?.id) {
    return { error: "Erro ao registrar encontro de discipulado." };
  }

  let pastoralEventId: string | null = null;
  if (pastoralNote) {
    const { data: pEvent } = (await writeClient
      .from("journey_events")
      .insert({
        church_id: context.churchId,
        person_id: personId,
        person_journey_id: personJourneyId ?? journeyRow?.id ?? null,
        event_type_id: eventTypeId,
        title: "Nota Confidencial de Discipulado",
        description: pastoralNote,
        occurred_at: occurredAt,
        origin: "discipleship",
        visibility: "pastoral",
        status: "valid",
        created_by_person_id: context.personId,
        metadata: {
          module: "discipleship",
          confidential: true,
          parent_meeting_event_id: meetingEvent.id,
        },
      })
      .select("id")
      .single()) as unknown as { data: { id?: string } | null };
    pastoralEventId = pEvent?.id ?? null;
  }

  if (personJourneyId ?? journeyRow?.id) {
    await writeClient
      .from("person_journeys")
      .update({
        last_progress_at: occurredAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", personJourneyId ?? journeyRow?.id)
      .eq("church_id", context.churchId);
  }

  let nextStepId: string | null = null;
  if (createNextStep) {
    const { data: stepRow } = (await writeClient
      .from("next_steps")
      .insert({
        church_id: context.churchId,
        person_id: personId,
        person_journey_id: personJourneyId ?? journeyRow?.id ?? null,
        source_event_id: meetingEvent.id,
        action_key: "start_discipleship",
        title: nextStepTitle || "Acompanhamento pós-encontro de discipulado",
        description: summary ?? "Próximo passo combinado durante encontro de discipulado.",
        reason: "Continuidade combinada no encontro de discipulado.",
        priority: "medium",
        origin: "module",
        status: "pending",
        visibility: "leaders",
        responsible_person_id: journeyRow?.responsible_person_id ?? context.personId ?? null,
        due_at: nextStepDueAt,
        metadata: {
          module: "discipleship",
          meeting_event_id: meetingEvent.id,
        },
      })
      .select("id")
      .single()) as unknown as { data: { id?: string } | null };
    nextStepId = stepRow?.id ?? null;
  }

  safeRevalidate("/discipulado", deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);
  safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);

  return {
    success: true,
    meetingEventId: meetingEvent.id,
    pastoralEventId,
    nextStepId,
  };
}
