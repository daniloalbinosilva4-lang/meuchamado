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
import type { CaregiverProfileStatus } from "@/types/caregiver";

export type CaregiverActionDependencies = {
  supabaseClient?: unknown;
  adminClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_PROFILE_STATUSES: CaregiverProfileStatus[] = [
  "pending",
  "approved",
  "suspended",
  "revoked",
];

interface SupabaseQueryFilter
  extends PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> {
  eq: (col: string, val: unknown) => SupabaseQueryFilter;
  neq: (col: string, val: unknown) => SupabaseQueryFilter;
  select: (cols?: string) => SupabaseQueryFilter;
  single: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  maybeSingle: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
}

interface GenericSupabaseClient {
  from: (table: string) => {
    select: (cols?: string) => SupabaseQueryFilter;
    insert: (payload: Record<string, unknown>) => SupabaseQueryFilter;
    update: (payload: Record<string, unknown>) => SupabaseQueryFilter;
    upsert?: (
      payload: Record<string, unknown>,
      opts?: { onConflict?: string },
    ) => SupabaseQueryFilter;
  };
  rpc?: (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: Record<string, unknown> | null; error: { code?: string; message: string } | null }>;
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

function getMissingTableMessage(error: { code?: string; message?: string } | null | undefined, tableName: string): string | null {
  if (!error) return null;
  const code = (error.code || "").toUpperCase();
  const msg = (error.message || "").toLowerCase();
  if (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache") ||
    msg.includes(`could not find the table 'public.${tableName}'`)
  ) {
    return `A tabela de Cuidadores (${tableName}) ainda não foi criada no banco de dados. Aplique as migrações pendentes no SQL Editor do Supabase.`;
  }
  return null;
}

function resolveWriteClient(
  deps?: CaregiverActionDependencies,
  supabase?: GenericSupabaseClient | null,
): GenericSupabaseClient {
  if (deps?.adminClient) return deps.adminClient as GenericSupabaseClient;
  if (deps?.supabaseClient) return deps.supabaseClient as GenericSupabaseClient;
  try {
    return createAdminSupabaseClient() as unknown as GenericSupabaseClient;
  } catch {
    if (supabase) return supabase;
    throw new Error("Cliente Supabase indisponível para gravação de cuidadores.");
  }
}

/**
 * Cadastra, aprova, suspende ou revoga um perfil de Cuidador de Referência.
 */
export async function upsertCaregiverProfileAction(
  formData: FormData,
  deps?: CaregiverActionDependencies,
) {
  const personIdInput = formData.get("person_id")?.toString().trim() ?? "";
  if (!UUID_REGEX.test(personIdInput)) {
    return { error: "Pessoa selecionada inválida." };
  }

  const statusInput = formData.get("status")?.toString().trim().toLowerCase() ?? "approved";
  if (!VALID_PROFILE_STATUSES.includes(statusInput as CaregiverProfileStatus)) {
    return { error: "Status de cuidador inválido." };
  }
  const status = statusInput as CaregiverProfileStatus;

  const supervisorRaw = formData.get("supervisor_person_id")?.toString().trim() ?? "";
  if (supervisorRaw && !UUID_REGEX.test(supervisorRaw)) {
    return { error: "Supervisor selecionado inválido." };
  }
  const supervisorPersonId = supervisorRaw || null;

  const maxLoadRaw = Number(formData.get("max_care_load") ?? 5);
  const maxCareLoad = Number.isFinite(maxLoadRaw) ? Math.min(50, Math.max(1, Math.round(maxLoadRaw))) : 5;
  const trainingNotes = formData.get("training_notes")?.toString().trim().slice(0, 500) || null;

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
    return { error: "Apenas liderança ou pastores podem aprovar ou gerenciar cuidadores." };
  }

  const writeClient = resolveWriteClient(deps, supabase);
  const rpcClient = (typeof supabase?.rpc === "function"
    ? supabase
    : typeof writeClient?.rpc === "function"
      ? writeClient
      : null) as GenericSupabaseClient | null;

  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data, error } = await rpcClient.rpc("upsert_caregiver_profile", {
        p_church_id: context.churchId,
        p_person_id: personIdInput,
        p_status: status,
        p_supervisor_person_id: supervisorPersonId,
        p_training_notes: trainingNotes,
        p_max_care_load: maxCareLoad,
        p_performed_by: context.authUserId,
      });

      if (!error && data?.success) {
        safeRevalidate("/cuidados", deps?.revalidate);
        safeRevalidate("/visitantes", deps?.revalidate);
        safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);
        return {
          success: true,
          caregiverProfileId: data.caregiver_profile_id as string | undefined,
          status,
        };
      }

      if (error) {
        const missingTable = getMissingTableMessage(error, "caregiver_profiles");
        if (missingTable) {
          return { error: missingTable };
        }
        const isRpcUnavailable =
          error.code === "42883" ||
          error.code === "PGRST202" ||
          error.message?.includes("Could not find the function") ||
          error.message?.includes("schema cache") ||
          error.message?.includes("does not exist") ||
          error.message?.includes("Acesso não autenticado");
        if (!isRpcUnavailable) {
          return { error: error.message || "Não foi possível salvar o perfil do cuidador." };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("Falha na RPC upsert_caregiver_profile, executando fallback:", msg);
    }
  }

  // Valida que a pessoa (e o supervisor opcional) pertencem à igreja no ambiente real
  if (!deps?.adminClient && !deps?.supabaseClient) {
    const { data: personRow, error: personCheckError } = (await writeClient
      .from("people")
      .select("id, situation")
      .eq("id", personIdInput)
      .eq("church_id", context.churchId)
      .maybeSingle()) as unknown as {
      data: { id: string; situation: string } | null;
      error: { code?: string; message: string } | null;
    };

    if (personCheckError || !personRow || personRow.situation === "archived") {
      return { error: "Pessoa selecionada não pertence a esta igreja ou está arquivada." };
    }

    if (supervisorPersonId) {
      const { data: supRow } = (await writeClient
        .from("people")
        .select("id, situation")
        .eq("id", supervisorPersonId)
        .eq("church_id", context.churchId)
        .maybeSingle()) as unknown as {
        data: { id: string; situation: string } | null;
      };
      if (!supRow || supRow.situation === "archived") {
        return { error: "Supervisor informado não pertence a esta igreja." };
      }
    }
  }

  const now = new Date().toISOString();
  const payload = {
    church_id: context.churchId,
    person_id: personIdInput,
    status,
    approved_by_user_id: status === "approved" ? context.authUserId : null,
    approved_at: status === "approved" ? now : null,
    supervisor_person_id: supervisorPersonId,
    training_notes: trainingNotes,
    max_care_load: maxCareLoad,
    updated_at: now,
  };

  // Verifica se já existe perfil quando o query builder suportar filtros .eq
  try {
    const selectQuery = writeClient.from("caregiver_profiles").select("id");
    if (selectQuery && typeof selectQuery.eq === "function") {
      const { data: existingProfile, error: existingErr } = (await selectQuery
        .eq("church_id", context.churchId)
        .eq("person_id", personIdInput)
        .maybeSingle()) as unknown as {
        data: { id?: string } | null;
        error: { code?: string; message: string } | null;
      };

      const missingTable = getMissingTableMessage(existingErr, "caregiver_profiles");
      if (missingTable) {
        return { error: missingTable };
      }

      if (existingProfile?.id) {
        const updateQuery = writeClient.from("caregiver_profiles").update({
          status: payload.status,
          approved_by_user_id: payload.approved_by_user_id,
          approved_at: payload.approved_at,
          supervisor_person_id: payload.supervisor_person_id,
          training_notes: payload.training_notes,
          max_care_load: payload.max_care_load,
          updated_at: now,
        });
        const { data: updatedData, error: updateErr } = (await updateQuery
          .eq("id", existingProfile.id)
          .select("id")
          .single()) as unknown as {
          data: { id?: string } | null;
          error: { code?: string; message: string } | null;
        };

        if (updateErr) {
          return {
            error:
              getMissingTableMessage(updateErr, "caregiver_profiles") ??
              `Erro ao atualizar perfil do cuidador: ${updateErr.message}`,
          };
        }

        safeRevalidate("/cuidados", deps?.revalidate);
        safeRevalidate("/visitantes", deps?.revalidate);
        safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);
        return { success: true, caregiverProfileId: updatedData?.id ?? existingProfile.id, status };
      }
    }
  } catch {
    // Segue para upsert/insert abaixo
  }

  if (typeof writeClient.from("caregiver_profiles").upsert === "function") {
    const { data, error } = (await writeClient
      .from("caregiver_profiles")
      .upsert!(payload, { onConflict: "church_id,person_id" })
      .select("id")
      .single()) as unknown as {
      data: { id?: string } | null;
      error: { code?: string; message: string } | null;
    };

    if (error) {
      return {
        error:
          getMissingTableMessage(error, "caregiver_profiles") ??
          `Erro ao atualizar perfil do cuidador: ${error.message}`,
      };
    }
    safeRevalidate("/cuidados", deps?.revalidate);
    safeRevalidate("/visitantes", deps?.revalidate);
    safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);
    return { success: true, caregiverProfileId: data?.id, status };
  }

  const { data, error } = (await writeClient
    .from("caregiver_profiles")
    .insert(payload)
    .select("id")
    .single()) as unknown as {
    data: { id?: string } | null;
    error: { code?: string; message: string } | null;
  };

  if (error) {
    return {
      error:
        getMissingTableMessage(error, "caregiver_profiles") ??
        `Erro ao registrar perfil do cuidador: ${error.message}`,
    };
  }

  safeRevalidate("/cuidados", deps?.revalidate);
  safeRevalidate("/visitantes", deps?.revalidate);
  safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);
  return { success: true, caregiverProfileId: data?.id, status };
}

/**
 * Designa ou substitui o Cuidador de Referência de uma pessoa.
 * Regra P0: NUNCA altera people.primary_leader_id.
 */
export async function assignCaregiverAction(
  formData: FormData,
  deps?: CaregiverActionDependencies,
) {
  const personIdInput = formData.get("person_id")?.toString().trim() ?? "";
  if (!UUID_REGEX.test(personIdInput)) {
    return { error: "Pessoa inválida." };
  }

  const caregiverProfileRaw = formData.get("caregiver_profile_id")?.toString().trim() ?? "";
  if (caregiverProfileRaw && !UUID_REGEX.test(caregiverProfileRaw)) {
    return { error: "Cuidador selecionado inválido." };
  }
  const caregiverProfileId = caregiverProfileRaw || null;
  const handoffNotes = formData.get("handoff_notes")?.toString().trim().slice(0, 500) || null;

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
    return { error: "Apenas liderança ou pastores podem designar cuidadores de referência." };
  }

  const writeClient = resolveWriteClient(deps, supabase);
  const rpcClient = (typeof supabase?.rpc === "function"
    ? supabase
    : typeof writeClient?.rpc === "function"
      ? writeClient
      : null) as GenericSupabaseClient | null;

  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data, error } = await rpcClient.rpc("assign_person_caregiver", {
        p_church_id: context.churchId,
        p_person_id: personIdInput,
        p_caregiver_profile_id: caregiverProfileId,
        p_handoff_notes: handoffNotes,
        p_performed_by: context.authUserId,
      });

      if (!error && data?.success) {
        safeRevalidate("/cuidados", deps?.revalidate);
        safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);
        safeRevalidate("/visitantes", deps?.revalidate);
        return {
          success: true,
          assignmentId: (data.assignment_id as string | null) ?? null,
          cleared: Boolean(data.cleared),
        };
      }

      if (error) {
        const isNotFound =
          error.code === "42883" ||
          error.code === "PGRST202" ||
          error.message?.includes("Could not find the function") ||
          error.message?.includes("does not exist");
        if (!isNotFound) {
          return { error: error.message || "Não foi possível designar o cuidador." };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("Falha na RPC assign_person_caregiver, usando fallback:", msg);
    }
  }

  const readClient = (supabase ?? writeClient) as GenericSupabaseClient;
  const now = new Date().toISOString();

  if (!caregiverProfileId) {
    await writeClient
      .from("person_caregiver_assignments")
      .update({ status: "ended", ended_at: now })
      .eq("church_id", context.churchId)
      .eq("person_id", personIdInput)
      .eq("status", "active");

    safeRevalidate("/cuidados", deps?.revalidate);
    safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);
    return { success: true, assignmentId: null, cleared: true };
  }

  const { data: profileRow } = (await readClient
    .from("caregiver_profiles")
    .select("id, person_id, status, supervisor_person_id, max_care_load")
    .eq("id", caregiverProfileId)
    .eq("church_id", context.churchId)
    .maybeSingle()) as unknown as {
    data: {
      id: string;
      person_id: string;
      status: string;
      supervisor_person_id: string | null;
      max_care_load: number;
    } | null;
  };

  if (!profileRow || profileRow.status !== "approved") {
    return { error: "Somente cuidadores aprovados podem ser designados." };
  }

  if (profileRow.person_id === personIdInput) {
    return { error: "Uma pessoa não pode ser designada como cuidadora de si mesma." };
  }

  await writeClient
    .from("person_caregiver_assignments")
    .update({ status: "transferred", ended_at: now })
    .eq("church_id", context.churchId)
    .eq("person_id", personIdInput)
    .eq("status", "active");

  const { data: created, error: insertError } = (await writeClient
    .from("person_caregiver_assignments")
    .insert({
      church_id: context.churchId,
      person_id: personIdInput,
      caregiver_profile_id: profileRow.id,
      supervisor_person_id: profileRow.supervisor_person_id,
      status: "active",
      started_at: now,
      handoff_notes: handoffNotes,
    })
    .select("id")
    .single()) as unknown as { data: { id?: string } | null; error: { message: string } | null };

  if (insertError) {
    return { error: "Erro ao gravar vínculo com o cuidador." };
  }

  safeRevalidate("/cuidados", deps?.revalidate);
  safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);
  return { success: true, assignmentId: created?.id ?? null, cleared: false };
}

/**
 * Registra acompanhamento operacional ou solicita Encaminhamento Pastoral ao supervisor/pastor.
 * Garante que cuidadores só registrem para pessoas ativamente vinculadas a si.
 */
export async function registerCaregiverFollowUpAction(
  formData: FormData,
  deps?: CaregiverActionDependencies,
) {
  const personIdInput = formData.get("person_id")?.toString().trim() ?? "";
  if (!UUID_REGEX.test(personIdInput)) {
    return { error: "Pessoa inválida." };
  }

  const modeRaw = formData.get("mode")?.toString().trim().toLowerCase() ?? "follow_up";
  const mode = modeRaw === "pastoral_referral" ? "pastoral_referral" : "follow_up";
  const notes = formData.get("notes")?.toString().trim().slice(0, 1000) || null;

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
  const writeClient = resolveWriteClient(deps, supabase);
  const rpcClient = (typeof supabase?.rpc === "function"
    ? supabase
    : typeof writeClient?.rpc === "function"
      ? writeClient
      : null) as GenericSupabaseClient | null;

  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data, error } = await rpcClient.rpc("request_caregiver_pastoral_referral", {
        p_church_id: context.churchId,
        p_person_id: personIdInput,
        p_mode: mode,
        p_notes: notes,
        p_performed_by: context.authUserId,
      });

      if (!error && data?.success) {
        safeRevalidate("/cuidados", deps?.revalidate);
        safeRevalidate("/central-pastoral", deps?.revalidate);
        safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);
        return {
          success: true,
          nextStepId: data.next_step_id as string | undefined,
          mode,
        };
      }

      if (error) {
        const isNotFound =
          error.code === "42883" ||
          error.code === "PGRST202" ||
          error.message?.includes("Could not find the function") ||
          error.message?.includes("does not exist");
        if (!isNotFound) {
          return { error: error.message || "Não foi possível registrar o acompanhamento." };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("Falha na RPC request_caregiver_pastoral_referral, usando fallback:", msg);
    }
  }

  // Fallback seguro verificando vínculo ativo caso não seja liderança
  const readClient = (supabase ?? writeClient) as GenericSupabaseClient;
  const { data: activeAssignments } = (await readClient
    .from("person_caregiver_assignments")
    .select("id, caregiver_profile_id, supervisor_person_id")
    .eq("church_id", context.churchId)
    .eq("person_id", personIdInput)
    .eq("status", "active")) as unknown as {
    data: Array<{ id: string; caregiver_profile_id: string; supervisor_person_id: string | null }> | null;
  };

  const assignment = activeAssignments?.[0] ?? null;
  const isLeaderOrPastor = ["owner", "administrator", "pastor", "leader"].includes(context.role);

  if (!isLeaderOrPastor) {
    if (!assignment || !context.personId) {
      return {
        error: "Acesso negado: você só pode registrar acompanhamento de pessoas ativamente vinculadas a você.",
      };
    }
    const { data: ownProfile } = (await readClient
      .from("caregiver_profiles")
      .select("id, status")
      .eq("church_id", context.churchId)
      .eq("person_id", context.personId)
      .maybeSingle()) as unknown as { data: { id: string; status: string } | null };

    if (!ownProfile || ownProfile.status !== "approved" || ownProfile.id !== assignment.caregiver_profile_id) {
      return {
        error: "Acesso negado: você só pode registrar acompanhamento de pessoas ativamente vinculadas a você.",
      };
    }
  }

  const dueAt = new Date(
    Date.now() + (mode === "pastoral_referral" ? 24 : 7 * 24) * 60 * 60 * 1000,
  ).toISOString();

  const { data: stepData, error: stepError } = (await writeClient
    .from("next_steps")
    .insert({
      church_id: context.churchId,
      person_id: personIdInput,
      title:
        mode === "pastoral_referral"
          ? "Encaminhamento Pastoral Solicitado (Cuidador)"
          : "Acompanhamento de Cuidador de Referência",
      description: notes ?? "Registro operacional de cuidado contínuo.",
      reason:
        mode === "pastoral_referral"
          ? "Solicitação de intervenção ou orientação pastoral do supervisor."
          : "Continuidade do acolhimento próximo pelo cuidador de referência.",
      priority: mode === "pastoral_referral" ? "urgent" : "medium",
      origin: "module",
      status: "pending",
      visibility: mode === "pastoral_referral" ? "pastoral" : "leaders",
      responsible_person_id:
        mode === "pastoral_referral" ? assignment?.supervisor_person_id ?? null : context.personId ?? null,
      due_at: dueAt,
      metadata: {
        module: "caregivers",
        source: mode,
        assignment_id: assignment?.id ?? null,
      },
    })
    .select("id")
    .single()) as unknown as { data: { id?: string } | null; error: { message: string } | null };

  if (stepError) {
    return { error: "Erro ao registrar acompanhamento / encaminhamento." };
  }

  safeRevalidate("/cuidados", deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);
  safeRevalidate(`/pessoas/${personIdInput}`, deps?.revalidate);

  return {
    success: true,
    nextStepId: stepData?.id,
    mode,
  };
}
