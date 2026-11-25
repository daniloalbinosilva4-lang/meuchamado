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
import {
  getChurchJourneyMilestones,
  getChurchSmallGroupTerm,
} from "@/lib/journey/church-journey-service";
import { validateRetroactiveCompletedMilestones } from "@/lib/journey/milestone-guards";
import {
  ensureJourneyEventTypeId,
  resolveActorPersonId,
} from "@/lib/journey/independent-milestone-lifecycle";

export type PessoaActionDependencies = {
  supabaseClient?: unknown;
  adminClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const VALID_SITUATIONS = ["active", "visitor", "member", "inactive", "archived"] as const;
type PersonSituation = (typeof VALID_SITUATIONS)[number];

interface SupabaseQueryFilter
  extends PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> {
  eq: (col: string, val: unknown) => SupabaseQueryFilter;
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

export async function createPerson(formData: FormData, deps?: PessoaActionDependencies) {
  const nameInput = formData.get("full_name") ?? formData.get("name");
  if (typeof nameInput !== "string" || !nameInput.trim()) {
    return { error: "Informe o nome da pessoa." };
  }
  const fullName = nameInput.trim();
  if (fullName.length > 150) {
    return { error: "O nome não pode exceder 150 caracteres." };
  }

  const preferredInput = formData.get("preferred_name");
  let preferredName: string | null = null;
  if (typeof preferredInput === "string") {
    const trimmed = preferredInput.trim();
    if (trimmed.length > 100) {
      return { error: "O nome preferido não pode exceder 100 caracteres." };
    }
    preferredName = trimmed || null;
  }

  const emailInput = formData.get("email");
  let email: string | null = null;
  if (typeof emailInput === "string") {
    const trimmed = emailInput.trim();
    if (trimmed) {
      if (!EMAIL_REGEX.test(trimmed) || trimmed.length > 255) {
        return { error: "Formato de e-mail inválido." };
      }
      email = trimmed;
    }
  }

  const phoneInput = formData.get("phone");
  let phone: string | null = null;
  if (typeof phoneInput === "string") {
    const trimmed = phoneInput.trim();
    if (trimmed.length > 30) {
      return { error: "O telefone não pode exceder 30 caracteres." };
    }
    phone = trimmed || null;
  }

  const situationInput = formData.get("situation");
  let situation: PersonSituation = "active";
  if (typeof situationInput === "string" && situationInput.trim()) {
    const val = situationInput.trim();
    if (!VALID_SITUATIONS.includes(val as PersonSituation)) {
      return { error: "Situação informada é inválida." };
    }
    situation = val as PersonSituation;
  }

  const cityInput = formData.get("city");
  let city: string | null = null;
  if (typeof cityInput === "string" && cityInput.trim()) {
    const trimmed = cityInput.trim();
    if (trimmed.length > 100) {
      return { error: "A cidade não pode exceder 100 caracteres." };
    }
    city = trimmed;
  }

  const stateInput = formData.get("state");
  let state: string | null = null;
  if (typeof stateInput === "string" && stateInput.trim()) {
    const trimmed = stateInput.trim().toUpperCase();
    if (trimmed.length > 2) {
      return { error: "Informe apenas a sigla do Estado (2 letras)." };
    }
    state = trimmed;
  }

  const startJourneyInput = formData.get("start_journey");
  const rawCompletedIds = formData.getAll("completed_milestone_ids");
  const requestedCompletedMilestoneIds = Array.from(
    new Set(
      rawCompletedIds
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );

  if (requestedCompletedMilestoneIds.some((id) => !UUID_REGEX.test(id))) {
    return { error: "Uma ou mais etapas selecionadas são inválidas." };
  }

  const shouldInitializeJourney =
    startJourneyInput === "true" ||
    startJourneyInput === "1" ||
    requestedCompletedMilestoneIds.length > 0;

  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(
      (deps?.supabaseClient ?? (await createServerSupabaseClient())) as never,
    ));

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
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não possui permissão para cadastrar pessoas." };
  }

  const writeClient = (deps?.adminClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;

  let journeyModelId: string | null = null;
  let activeMilestones: Awaited<ReturnType<typeof getChurchJourneyMilestones>> = [];
  let validatedJourney: ReturnType<typeof validateRetroactiveCompletedMilestones> | null = null;

  if (shouldInitializeJourney) {
    const { data: modelRow } = await (writeClient as any)
      .from("journey_models")
      .select("id, name")
      .eq("church_id", context.churchId)
      .eq("status", "active")
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    journeyModelId = (modelRow?.id as string | undefined) ?? null;

    if (!journeyModelId && requestedCompletedMilestoneIds.length === 0) {
      const smallGroupTerm = await getChurchSmallGroupTerm(writeClient, context.churchId);
      const { data: createdModel } = await (writeClient as any)
        .from("journey_models")
        .insert({
          church_id: context.churchId,
          name: "Trilha de Crescimento",
          description: "Modelo padrão de desenvolvimento ministerial.",
          is_default: true,
          status: "active",
          version: 1,
        })
        .select("id")
        .single();

      if (createdModel?.id) {
        journeyModelId = createdModel.id as string;
        const defaultMilestones = [
          { internal_key: "first_contact", display_name: "Primeiro Contato", position: 1, icon_name: "heart-handshake", completion_type: "manual" },
          { internal_key: "integration", display_name: "Integração", position: 2, icon_name: "users", completion_type: "manual" },
          { internal_key: "community_life", display_name: smallGroupTerm, position: 3, icon_name: "users", completion_type: "manual" },
          { internal_key: "baptism", display_name: "Batismo", position: 4, icon_name: "droplet", completion_type: "manual" },
          { internal_key: "growth", display_name: "Crescimento", position: 5, icon_name: "book-open", completion_type: "manual" },
          { internal_key: "spiritual_gifts_test", display_name: "Teste de Dons", position: 6, icon_name: "sparkles", completion_type: "spiritual_gifts_test" },
          { internal_key: "calling_discovery", display_name: "Descoberta do Chamado", position: 7, icon_name: "compass", completion_type: "spiritual_gifts_test" },
          { internal_key: "service", display_name: "Serviço", position: 8, icon_name: "user-round", completion_type: "manual" },
          { internal_key: "leadership", display_name: "Liderança", position: 9, icon_name: "crown", completion_type: "manual" },
          { internal_key: "multiplication", display_name: "Multiplicação", position: 10, icon_name: "star", completion_type: "manual" },
        ];
        await (writeClient as any).from("journey_milestones").insert(
          defaultMilestones.map((m) => ({
            journey_model_id: journeyModelId,
            internal_key: m.internal_key,
            display_name: m.display_name,
            position: m.position,
            icon_name: m.icon_name,
            is_required: true,
            is_active: true,
            completion_type: m.completion_type,
          })),
        );
      }
    }

    if (journeyModelId) {
      activeMilestones = await getChurchJourneyMilestones(writeClient, context.churchId, {
        modelId: journeyModelId,
        modelName: (modelRow?.name as string | undefined) ?? null,
        includeArchived: false,
      });

      validatedJourney = validateRetroactiveCompletedMilestones(
        activeMilestones,
        requestedCompletedMilestoneIds,
      );

      if (!validatedJourney.ok) {
        return { error: validatedJourney.error };
      }
    } else if (requestedCompletedMilestoneIds.length > 0) {
      return {
        error: "A igreja não possui etapas configuradas na jornada ativa.",
      };
    }
  }

  const personInsertPayload: Record<string, unknown> = {
    church_id: context.churchId,
    full_name: fullName,
    preferred_name: preferredName,
    email,
    phone,
    situation,
    origin: "manual",
    metadata: { created_by_role: context.role },
  };
  if (city !== null) {
    personInsertPayload.city = city;
  }
  if (state !== null) {
    personInsertPayload.state = state;
  }

  const { data: created, error } = (await writeClient
    .from("people")
    .insert(personInsertPayload)
    .select("id, full_name, situation")
    .single()) as unknown as {
    data: { id: string; full_name: string; situation: string } | null;
    error: { message: string } | null;
  };

  if (error || !created) {
    if ((error as { code?: string })?.code === "23505") {
      return { error: "Já existe uma pessoa cadastrada com este e-mail nesta congregação." };
    }
    return {
      error: error?.message
        ? `Não foi possível cadastrar a pessoa: ${error.message}`
        : "Não foi possível cadastrar a pessoa.",
    };
  }

  if (shouldInitializeJourney && journeyModelId && validatedJourney?.ok && activeMilestones.length > 0) {
    try {
      const nowIso = new Date().toISOString();
      const actorPersonId = await resolveActorPersonId(
        writeClient,
        context.authUserId,
        context.churchId,
      );

      const { data: createdJourney } = await (writeClient as any)
        .from("person_journeys")
        .insert({
          church_id: context.churchId,
          person_id: created.id,
          journey_model_id: journeyModelId,
          current_milestone_id: validatedJourney.nextManualMilestoneId,
          status: validatedJourney.journeyCompleted ? "completed" : "active",
          started_at: nowIso,
          completed_at: validatedJourney.journeyCompleted ? nowIso : null,
          last_progress_at: nowIso,
          progress_percent: validatedJourney.progressPercent,
          metadata: {
            created_by: "person_create_modal",
            retroactive_completed_count: validatedJourney.completedIds.length,
          },
        })
        .select("id")
        .single();

      if (createdJourney?.id) {
        const milestoneRows = activeMilestones.map((m) => {
          const isCompleted = validatedJourney.completedSet.has(m.id);
          const isCurrent =
            !isCompleted &&
            validatedJourney.nextManualMilestoneId !== null &&
            m.id === validatedJourney.nextManualMilestoneId;

          return {
            person_journey_id: createdJourney.id,
            milestone_id: m.id,
            status: isCompleted ? "completed" : isCurrent ? "in_progress" : "pending",
            started_at: isCompleted || isCurrent ? nowIso : null,
            completed_at: isCompleted ? nowIso : null,
            completion_source: isCompleted || isCurrent ? "manual" : null,
            completed_by: isCompleted ? actorPersonId : null,
            metadata: {
              initialized_at: nowIso,
              retroactive_onboarding: isCompleted,
            },
          };
        });

        await (writeClient as any)
          .from("person_journey_milestones")
          .insert(milestoneRows);

        const startEventTypeId = await ensureJourneyEventTypeId(
          writeClient,
          "journey_started",
          "Jornada Ministerial iniciada",
          "Jornada Ministerial iniciada.",
        );

        if (startEventTypeId) {
          const completedNames = activeMilestones
            .filter((m) => validatedJourney.completedSet.has(m.id))
            .map((m) => m.display_name);

          await (writeClient as any).from("journey_events").insert({
            church_id: context.churchId,
            person_id: created.id,
            person_journey_id: createdJourney.id,
            event_type_id: startEventTypeId,
            title: "Jornada Ministerial iniciada",
            description:
              completedNames.length > 0
                ? `Pessoa cadastrada com ${completedNames.length} etapa(s) já concluída(s): ${completedNames.join(", ")}.`
                : "Jornada Ministerial iniciada no cadastro.",
            created_by_person_id: actorPersonId,
            occurred_at: nowIso,
            origin: "manual",
            status: "valid",
            visibility: "person",
            metadata: {
              completed_milestone_ids: validatedJourney.completedIds,
              progress_percent: validatedJourney.progressPercent,
            },
          });
        }
      }
    } catch (journeyInitErr) {
      console.warn("[createPerson] Aviso ao inicializar jornada no cadastro:", journeyInitErr);
    }
  }

  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate("/visitantes", deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);
  safeRevalidate("/painel", deps?.revalidate);

  return { success: true, person: created };
}

export async function updatePerson(
  personId: string,
  formData: FormData,
  deps?: PessoaActionDependencies
) {
  if (!personId || !UUID_REGEX.test(personId)) {
    return { error: "Identificador de pessoa inválido." };
  }

  const updates: Record<string, unknown> = {};

  const nameInput = formData.get("full_name") ?? formData.get("name");
  if (nameInput !== null && nameInput !== undefined) {
    if (typeof nameInput !== "string" || !nameInput.trim()) {
      return { error: "O nome não pode ser vazio." };
    }
    const trimmed = nameInput.trim();
    if (trimmed.length > 150) {
      return { error: "O nome não pode exceder 150 caracteres." };
    }
    updates.full_name = trimmed;
  }

  const preferredInput = formData.get("preferred_name");
  if (preferredInput !== null && preferredInput !== undefined) {
    if (typeof preferredInput === "string") {
      const trimmed = preferredInput.trim();
      if (trimmed.length > 100) {
        return { error: "O nome preferido não pode exceder 100 caracteres." };
      }
      updates.preferred_name = trimmed || null;
    }
  }

  const emailInput = formData.get("email");
  if (emailInput !== null && emailInput !== undefined) {
    if (typeof emailInput === "string") {
      const trimmed = emailInput.trim();
      if (trimmed) {
        if (!EMAIL_REGEX.test(trimmed) || trimmed.length > 255) {
          return { error: "Formato de e-mail inválido." };
        }
        updates.email = trimmed;
      } else {
        updates.email = null;
      }
    }
  }

  const phoneInput = formData.get("phone");
  if (phoneInput !== null && phoneInput !== undefined) {
    if (typeof phoneInput === "string") {
      const trimmed = phoneInput.trim();
      if (trimmed.length > 30) {
        return { error: "O telefone não pode exceder 30 caracteres." };
      }
      updates.phone = trimmed || null;
    }
  }

  const birthDateInput = formData.get("birth_date");
  if (birthDateInput !== null && birthDateInput !== undefined) {
    if (typeof birthDateInput === "string") {
      const trimmed = birthDateInput.trim();
      if (trimmed) {
        if (!DATE_REGEX.test(trimmed) || isNaN(new Date(trimmed).getTime())) {
          return { error: "Data de nascimento inválida (use AAAA-MM-DD)." };
        }
        updates.birth_date = trimmed;
      } else {
        updates.birth_date = null;
      }
    }
  }

  const cityInput = formData.get("city");
  if (cityInput !== null && cityInput !== undefined) {
    if (typeof cityInput === "string") {
      const trimmed = cityInput.trim();
      if (trimmed.length > 100) {
        return { error: "A cidade não pode exceder 100 caracteres." };
      }
      updates.city = trimmed || null;
    }
  }

  const stateInput = formData.get("state");
  if (stateInput !== null && stateInput !== undefined) {
    if (typeof stateInput === "string") {
      const trimmed = stateInput.trim();
      if (trimmed.length > 50) {
        return { error: "O estado não pode exceder 50 caracteres." };
      }
      updates.state = trimmed || null;
    }
  }

  const situationInput = formData.get("situation");
  if (situationInput !== null && situationInput !== undefined) {
    if (typeof situationInput === "string") {
      const trimmed = situationInput.trim();
      if (!VALID_SITUATIONS.includes(trimmed as PersonSituation)) {
        return { error: "Situação informada é inválida." };
      }
      updates.situation = trimmed;
    }
  }

  if (Object.keys(updates).length === 0) {
    return { error: "Nenhum dado informado para atualização." };
  }

  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(
      (deps?.supabaseClient ?? (await createServerSupabaseClient())) as never,
    ));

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
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não possui permissão para editar os dados desta pessoa." };
  }

  // Verifica existência no tenant ativo
  const supabase = (deps?.supabaseClient ?? deps?.adminClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;
  const { data: existing, error: existingError } = (await supabase
    .from("people")
    .select("id")
    .eq("id", personId)
    .eq("church_id", context.churchId)
    .maybeSingle()) as unknown as {
    data: { id: string } | null;
    error: { message: string } | null;
  };

  if (existingError || !existing) {
    return { error: "Pessoa não encontrada nesta igreja." };
  }

  updates.updated_at = new Date().toISOString();

  const writeClient = (deps?.adminClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const { error: updateError } = (await writeClient
    .from("people")
    .update(updates)
    .eq("id", personId)
    .eq("church_id", context.churchId)) as unknown as {
    error: { message: string } | null;
  };

  if (updateError) {
    return { error: "Não foi possível atualizar a pessoa." };
  }

  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);

  return { success: true };
}

export async function archivePerson(
  personId: string,
  deps?: PessoaActionDependencies
) {
  if (!personId || !UUID_REGEX.test(personId)) {
    return { error: "Identificador de pessoa inválido." };
  }

  const formData = new FormData();
  formData.set("situation", "archived");
  return updatePerson(personId, formData, deps);
}
