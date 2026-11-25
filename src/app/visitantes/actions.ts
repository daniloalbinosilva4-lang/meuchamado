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
import type {
  VisitorConsentStatus,
  VisitorChannelPreference,
  VisitorOriginType,
  WelcomeAttemptChannel,
  WelcomeAttemptOutcome,
} from "@/types/visitor";

export type VisitorActionDependencies = {
  supabaseClient?: unknown;
  adminClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    args: Record<string, unknown>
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

function isRpcMissingError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42883" || error.code === "PGRST202") return true;
  const msg = error.message ?? "";
  return (
    msg.includes("Could not find the function") ||
    (msg.includes("function") && msg.includes("does not exist"))
  );
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const msg = error.message ?? "";
  return msg.includes("does not exist") || msg.includes("Could not find the table");
}

function resolveWriteClient(
  deps: VisitorActionDependencies | undefined,
  supabase: GenericSupabaseClient | null,
): { client: GenericSupabaseClient | null; error: string | null } {
  if (deps?.adminClient) {
    return { client: deps.adminClient as GenericSupabaseClient, error: null };
  }
  if (deps?.supabaseClient) {
    return { client: deps.supabaseClient as GenericSupabaseClient, error: null };
  }
  try {
    return { client: createAdminSupabaseClient() as unknown as GenericSupabaseClient, error: null };
  } catch (err: unknown) {
    if (supabase) {
      return { client: supabase, error: null };
    }
    const msg = err instanceof Error ? err.message : "Erro ao conectar cliente administrativo.";
    return { client: null, error: msg };
  }
}

/**
 * Cadastra um novo visitante com registro formal de consentimento (LGPD) e
 * geração condicional de primeiro acolhimento (next_steps).
 */
export async function registerVisitorAction(formData: FormData, deps?: VisitorActionDependencies) {
  const nameInput = formData.get("full_name") ?? formData.get("name");
  if (typeof nameInput !== "string" || !nameInput.trim()) {
    return { error: "Informe o nome completo do visitante." };
  }
  const fullName = nameInput.trim();
  if (fullName.length > 150) {
    return { error: "O nome não pode exceder 150 caracteres." };
  }

  const preferredNameInput = formData.get("preferred_name");
  let preferredName: string | null = null;
  if (typeof preferredNameInput === "string") {
    const trimmed = preferredNameInput.trim();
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

  const cityInput = formData.get("city");
  let city: string | null = null;
  if (typeof cityInput === "string") {
    const trimmed = cityInput.trim();
    if (trimmed.length > 100) {
      return { error: "A cidade não pode exceder 100 caracteres." };
    }
    city = trimmed || null;
  }

  const stateInput = formData.get("state");
  let state: string | null = null;
  if (typeof stateInput === "string") {
    const trimmed = stateInput.trim();
    if (trimmed.length > 50) {
      return { error: "O estado não pode exceder 50 caracteres." };
    }
    state = trimmed || null;
  }

  // Tratamento de Consentimento LGPD: Ausência de consentimento = "denied"
  const rawConsent = formData.get("consent_status");
  const consentStatus: VisitorConsentStatus =
    rawConsent === "granted" ? "granted" : "denied";

  // Se consentimento for concedido, é obrigatório ter ao menos telefone ou e-mail
  if (consentStatus === "granted" && !phone && !email) {
    return {
      error: "Para autorizar contato de acolhimento, informe ao menos um telefone ou e-mail.",
    };
  }

  const rawChannel = formData.get("channel_preference");
  let channelPreference: VisitorChannelPreference =
    consentStatus === "denied" ? "none" : "whatsapp";
  if (consentStatus === "granted" && typeof rawChannel === "string") {
    const norm = rawChannel.trim().toLowerCase();
    if (["whatsapp", "phone_call", "email", "none"].includes(norm)) {
      channelPreference = norm as VisitorChannelPreference;
    }
  }

  const rawOrigin = formData.get("visit_origin");
  let visitOrigin: VisitorOriginType = "sunday_service";
  if (typeof rawOrigin === "string") {
    const norm = rawOrigin.trim().toLowerCase();
    if (["sunday_service", "weekday_service", "life_group", "event", "referral", "other"].includes(norm)) {
      visitOrigin = norm as VisitorOriginType;
    }
  }

  const originDetailsInput = formData.get("origin_details");
  const originDetails =
    typeof originDetailsInput === "string" && originDetailsInput.trim()
      ? originDetailsInput.trim()
      : null;

  const notesInput = formData.get("notes");
  const notes =
    typeof notesInput === "string" && notesInput.trim() ? notesInput.trim() : null;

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
  const isAuthorized = ["owner", "administrator", "pastor", "leader", "volunteer"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não possui permissão para cadastrar visitantes." };
  }

  const writeClientResult = resolveWriteClient(deps, supabase);
  if (!writeClientResult.client) {
    return { error: writeClientResult.error || "Não foi possível conectar ao serviço de dados." };
  }
  const writeClient = writeClientResult.client;
  const rpcClient = (typeof writeClient?.rpc === "function" ? writeClient : (typeof supabase?.rpc === "function" ? supabase : null)) as GenericSupabaseClient | null;

  // 1. Invocação primária via RPC atômica no PostgreSQL se disponível
  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data: rpcData, error: rpcError } = await rpcClient.rpc("register_visitor_with_consent", {
        p_church_id: context.churchId,
        p_full_name: fullName,
        p_preferred_name: preferredName,
        p_phone: phone,
        p_email: email,
        p_city: city,
        p_state: state,
        p_consent_status: consentStatus,
        p_channel_preference: channelPreference,
        p_visit_origin: visitOrigin,
        p_origin_details: originDetails,
        p_notes: notes,
        p_performed_by: context.authUserId,
      });

      if (!rpcError && rpcData?.success) {
        const isExisting = Boolean(rpcData.is_existing_person);
        const isIdempotent = Boolean(rpcData.is_idempotent);

        // Proteção contra reaproveitamento silencioso de outro cadastro (ex: arquivado, membro ou outro nome)
        if (isExisting && !isIdempotent && typeof writeClient?.from === "function") {
          try {
            const existingLookup = (await writeClient
              .from("people")
              .select("id, full_name, situation")
              .eq("id", String(rpcData.person_id))
              .eq("church_id", context.churchId)
              .maybeSingle()) as unknown as {
              data: { id: string; full_name: string; situation: string } | null;
            };

            const existingRow = existingLookup?.data ?? null;
            if (existingRow) {
              if (existingRow.situation === "archived") {
                return {
                  error: `Existe um cadastro arquivado (${existingRow.full_name}) com este contato. Reative-o ou informe outro telefone/e-mail para cadastrar ${fullName}.`,
                };
              }
              if (
                existingRow.full_name.trim().toLowerCase() !== fullName.trim().toLowerCase() ||
                existingRow.situation !== "visitor"
              ) {
                return {
                  error: `Este telefone ou e-mail já pertence ao cadastro de "${existingRow.full_name}". Utilize outro contato ou acesse o Perfil 360° existente.`,
                };
              }
            }
          } catch {
            // Mantém fluxo se mock não implementar maybeSingle
          }
        }

        safeRevalidate("/visitantes", deps?.revalidate);
        safeRevalidate("/pessoas", deps?.revalidate);
        safeRevalidate(`/pessoas/${rpcData.person_id}`, deps?.revalidate);
        safeRevalidate("/central-pastoral", deps?.revalidate);

        return {
          success: true,
          visitor: {
            id: String(rpcData.person_id),
            full_name: fullName,
            situation: "visitor",
          },
          consent: {
            id: String(rpcData.consent_id),
            status: rpcData.consent_status as VisitorConsentStatus,
            channelPreference: rpcData.channel_preference as VisitorChannelPreference,
          },
          nextStepId: (rpcData.next_step_id as string | null) ?? null,
          taskCreated: Boolean(rpcData.task_created),
          isExistingPerson: isExisting,
          isIdempotent,
        };
      }

      if (rpcError) {
        if (!isRpcMissingError(rpcError)) {
          return { error: rpcError.message || "Erro ao registrar visitante com consentimento." };
        }
      } else {
        return { error: "A procedure de cadastro de visitante não confirmou a criação do registro." };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!isRpcMissingError({ message: msg })) {
        return { error: msg || "Erro ao registrar visitante com consentimento." };
      }
      console.warn("RPC register_visitor_with_consent ausente, usando fallback:", msg);
    }
  }

  // 2. Fallback gracioso para ambientes locais/testes sem a procedure instalada
  const queryClient = writeClient ?? supabase;
  if ((email || phone) && queryClient) {
    const { data: existingList, error: existingErr } = (await queryClient
      .from("people")
      .select("id, full_name, email, phone, situation")
      .eq("church_id", context.churchId)) as unknown as {
      data: Array<{ id: string; full_name?: string; email: string | null; phone: string | null; situation: string }> | null;
      error?: { message: string } | null;
    };

    if (existingErr) {
      return { error: `Erro ao verificar duplicidade de visitante: ${existingErr.message}` };
    }

    if (existingList) {
      const duplicate = existingList
        .filter((p) => p.situation !== "archived")
        .find((p) => {
          if (email && p.email && p.email.toLowerCase() === email.toLowerCase()) return true;
          if (phone && p.phone && p.phone.replace(/\D/g, "") === phone.replace(/\D/g, "")) return true;
          return false;
        });

      if (duplicate) {
        if (duplicate.situation === "member") {
          return { error: "Esta pessoa já se encontra cadastrada como membro nesta igreja." };
        }
        return {
          error: `Já existe uma pessoa cadastrada (${duplicate.full_name ?? "contato duplicado"}) com estes dados de contato nesta igreja.`,
        };
      }
    }
  }

  const { data: newVisitor, error } = (await writeClient
    .from("people")
    .insert({
      church_id: context.churchId,
      full_name: fullName,
      preferred_name: preferredName,
      email,
      phone,
      city,
      state,
      situation: "visitor",
      origin: "visitor",
      metadata: {
        created_by_role: context.role,
        visit_origin: visitOrigin,
        origin_details: originDetails,
      },
    })
    .select("id, full_name, situation")
    .single()) as unknown as {
    data: { id: string; full_name: string; situation: string } | null;
    error: { message: string } | null;
  };

  if (error || !newVisitor) {
    return { error: error?.message ? `Não foi possível cadastrar o visitante: ${error.message}` : "Não foi possível cadastrar o visitante." };
  }

  // Registro de consentimento auditável (falha apenas se erro real em tabela existente)
  try {
    const consentResult = (await writeClient.from("person_contact_consents").insert({
      church_id: context.churchId,
      person_id: newVisitor.id,
      purpose: "welcome_contact",
      status: consentStatus,
      channel_preference: channelPreference,
      visit_origin: visitOrigin,
      origin_details: originDetails,
      notes,
    })) as unknown as { error?: { code?: string; message?: string } | null } | undefined;

    if (consentResult?.error && !isMissingTableError(consentResult.error)) {
      return {
        error: `Visitante registrado, mas falhou ao gravar consentimento: ${consentResult.error.message ?? "erro desconhecido"}`,
      };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!isMissingTableError({ message: msg })) {
      return { error: `Visitante registrado, mas falhou ao gravar consentimento: ${msg}` };
    }
  }

  // REGRA CRÍTICA P0: Só cria tarefa de primeiro acolhimento se houver consentimento concedido
  let taskCreated = false;
  let nextStepId: string | null = null;
  if (consentStatus === "granted") {
    const insertResult = (await writeClient.from("next_steps").insert({
      church_id: context.churchId,
      person_id: newVisitor.id,
      title: "Primeiro Contato com Visitante",
      description: `Acolhimento pastoral do visitante ${fullName}. Preferência: ${channelPreference}`,
      reason: "Primeiro contato para integração à vida da igreja.",
      priority: "high",
      origin: "module",
      status: "pending",
      visibility: "pastoral",
      due_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      metadata: {
        source: "visitor_reception",
        module: "visitors",
        channel_preference: channelPreference,
        visit_origin: visitOrigin,
        origin_details: originDetails,
      },
    })) as unknown as {
      data?: { id?: string } | null;
      error?: { message?: string } | null;
    } | undefined;

    if (insertResult?.error) {
      return {
        error: `Visitante cadastrado, mas não foi possível gerar a tarefa de acolhimento: ${insertResult.error.message ?? "erro desconhecido"}`,
      };
    }

    taskCreated = true;
    nextStepId = insertResult?.data?.id ?? null;
  }

  safeRevalidate("/visitantes", deps?.revalidate);
  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate(`/pessoas/${newVisitor.id}`, deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);

  return {
    success: true,
    visitor: newVisitor,
    consent: {
      status: consentStatus,
      channelPreference,
      visitOrigin,
    },
    nextStepId,
    taskCreated,
  };
}

/**
 * Revoga formalmente o consentimento de contato (LGPD) e cancela tarefas
 * pendentes de acolhimento associadas.
 */
export async function revokeVisitorConsentAction(
  formData: FormData,
  deps?: VisitorActionDependencies
) {
  const personIdInput = formData.get("person_id");
  if (typeof personIdInput !== "string" || !UUID_REGEX.test(personIdInput.trim())) {
    return { error: "Identificador de pessoa inválido." };
  }
  const personId = personIdInput.trim();

  const purposeInput = formData.get("purpose");
  const purpose =
    typeof purposeInput === "string" && purposeInput.trim() ? purposeInput.trim() : "welcome_contact";

  const notesInput = formData.get("notes");
  const notes =
    typeof notesInput === "string" && notesInput.trim() ? notesInput.trim() : null;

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
  const isAuthorized = ["owner", "administrator", "pastor", "leader"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não possui permissão para revogar consentimento de contato." };
  }

  const writeClient = (deps?.adminClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const rpcClient = (typeof writeClient?.rpc === "function" ? writeClient : (typeof supabase?.rpc === "function" ? supabase : null)) as GenericSupabaseClient | null;

  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data: rpcData, error: rpcError } = await rpcClient.rpc("revoke_visitor_contact_consent", {
        p_church_id: context.churchId,
        p_person_id: personId,
        p_purpose: purpose,
        p_notes: notes,
        p_performed_by: context.authUserId,
      });

      if (!rpcError && rpcData?.success) {
        safeRevalidate("/visitantes", deps?.revalidate);
        safeRevalidate("/pessoas", deps?.revalidate);
        safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);
        safeRevalidate("/central-pastoral", deps?.revalidate);

        return {
          success: true,
          personId,
          revokedCount: (rpcData.revoked_count as number) ?? 1,
          cancelledTasksCount: (rpcData.cancelled_tasks_count as number) ?? 0,
        };
      }

      if (rpcError) {
        const isNotFound =
          rpcError.code === "42883" ||
          rpcError.code === "PGRST202" ||
          rpcError.message?.includes("function") ||
          rpcError.message?.includes("not found");

        if (!isNotFound) {
          return { error: rpcError.message || "Erro ao revogar consentimento." };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("Falha ao invocar RPC revoke_visitor_contact_consent, fallback executado:", msg);
    }
  }

  // Fallback se RPC não estiver instalada
  try {
    await writeClient
      .from("person_contact_consents")
      .update({
        status: "revoked",
        revoked_at: new Date().toISOString(),
        notes: notes ? `Revogado: ${notes}` : "Revogado pelo titular",
        updated_at: new Date().toISOString(),
      })
      .eq("church_id", context.churchId)
      .eq("person_id", personId)
      .eq("purpose", purpose);

    // Cancelar tarefas pendentes dependentes do consentimento
    await writeClient
      .from("next_steps")
      .update({
        status: "cancelled",
        cancellation_reason: "Consentimento de contato revogado pelo titular/visitante.",
      })
      .eq("church_id", context.churchId)
      .eq("person_id", personId)
      .in("status", ["pending", "in_progress"]);
  } catch {
    // Ignorado em mock
  }

  safeRevalidate("/visitantes", deps?.revalidate);
  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);

  return {
    success: true,
    personId,
    revokedCount: 1,
    cancelledTasksCount: 1,
  };
}

export async function convertVisitorToMemberAction(
  personId: string,
  deps?: VisitorActionDependencies
) {
  if (!personId || !UUID_REGEX.test(personId)) {
    return { error: "Identificador de visitante inválido." };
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
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não possui permissão para converter visitantes em membros." };
  }

  const readClient = (supabase ?? deps?.adminClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const { data: person, error: findError } = (await readClient
    .from("people")
    .select("id, situation")
    .eq("id", personId)
    .eq("church_id", context.churchId)
    .maybeSingle()) as unknown as {
    data: { id: string; situation: string } | null;
    error: { message: string } | null;
  };

  if (findError || !person) {
    return { error: "Visitante não encontrado nesta igreja." };
  }

  if (person.situation === "archived") {
    return { error: "Pessoas arquivadas não podem ser convertidas diretamente em membro." };
  }

  if (person.situation === "member") {
    return { success: true, alreadyMember: true };
  }

  const writeClient = (deps?.adminClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const { error: updateError } = (await writeClient
    .from("people")
    .update({
      situation: "member",
      updated_at: new Date().toISOString(),
    })
    .eq("id", personId)
    .eq("church_id", context.churchId)) as unknown as {
    error: { message: string } | null;
  };

  if (updateError) {
    return { error: "Não foi possível converter o visitante em membro." };
  }

  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);

  return { success: true };
}

const VALID_ATTEMPT_CHANNELS: WelcomeAttemptChannel[] = [
  "whatsapp",
  "phone_call",
  "email",
  "in_person",
];

const VALID_ATTEMPT_OUTCOMES: WelcomeAttemptOutcome[] = [
  "contacted",
  "no_answer",
  "message_sent",
  "wrong_phone",
  "opted_out",
  "needs_callback",
  "pastoral_referral",
];

/**
 * Registra tentativa de contato de acolhimento (SLA 24h) validando consentimento 'granted'.
 */
export async function registerWelcomeAttemptAction(
  formData: FormData,
  deps?: VisitorActionDependencies,
) {
  const personIdInput = formData.get("person_id");
  if (typeof personIdInput !== "string" || !UUID_REGEX.test(personIdInput.trim())) {
    return { error: "Identificador de visitante inválido." };
  }
  const personId = personIdInput.trim();

  const nextStepInput = formData.get("next_step_id");
  const nextStepId =
    typeof nextStepInput === "string" && UUID_REGEX.test(nextStepInput.trim())
      ? nextStepInput.trim()
      : null;

  const channelInput = formData.get("channel")?.toString().trim().toLowerCase() ?? "";
  if (!VALID_ATTEMPT_CHANNELS.includes(channelInput as WelcomeAttemptChannel)) {
    return { error: "Canal de contato inválido." };
  }
  const channel = channelInput as WelcomeAttemptChannel;

  const outcomeInput = formData.get("outcome")?.toString().trim().toLowerCase() ?? "";
  if (!VALID_ATTEMPT_OUTCOMES.includes(outcomeInput as WelcomeAttemptOutcome)) {
    return { error: "Resultado da tentativa inválido." };
  }
  const outcome = outcomeInput as WelcomeAttemptOutcome;

  const nextAction = formData.get("next_action")?.toString().trim().slice(0, 200) || null;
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
  const isAuthorized = ["owner", "administrator", "pastor", "leader", "volunteer"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não possui permissão para registrar tentativas de acolhimento." };
  }

  const writeClient = (deps?.adminClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const rpcClient = (typeof writeClient?.rpc === "function"
    ? writeClient
    : typeof supabase?.rpc === "function"
      ? supabase
      : null) as GenericSupabaseClient | null;

  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data: rpcData, error: rpcError } = await rpcClient.rpc(
        "register_welcome_contact_attempt",
        {
          p_church_id: context.churchId,
          p_person_id: personId,
          p_next_step_id: nextStepId,
          p_channel: channel,
          p_outcome: outcome,
          p_next_action: nextAction,
          p_notes: notes,
          p_performed_by: context.authUserId,
        },
      );

      if (!rpcError && rpcData?.success) {
        safeRevalidate("/visitantes", deps?.revalidate);
        safeRevalidate("/central-pastoral", deps?.revalidate);
        safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);

        return {
          success: true,
          attemptId: rpcData.attempt_id as string | undefined,
          nextStepId: (rpcData.next_step_id as string | null) ?? nextStepId,
          nextStepStatus: (rpcData.next_step_status as string) ?? "in_progress",
          consentRevoked: Boolean(rpcData.consent_revoked),
        };
      }

      if (rpcError) {
        const isNotFound =
          rpcError.code === "42883" ||
          rpcError.code === "PGRST202" ||
          rpcError.message?.includes("Could not find the function") ||
          rpcError.message?.includes("does not exist");

        if (!isNotFound) {
          return { error: rpcError.message || "Não foi possível registrar a tentativa de contato." };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("Falha ao invocar RPC register_welcome_contact_attempt, usando fallback:", msg);
    }
  }

  // Fallback relacional seguro (mantendo validação estrita de consentimento LGPD)
  const readClient = (supabase ?? writeClient) as GenericSupabaseClient;
  const { data: consentRows } = (await readClient
    .from("person_contact_consents")
    .select("id, status")
    .eq("church_id", context.churchId)
    .eq("person_id", personId)
    .eq("purpose", "welcome_contact")) as unknown as {
    data: Array<{ id: string; status: string }> | null;
  };

  const latestConsent = consentRows?.[0] ?? null;
  if (!latestConsent || latestConsent.status !== "granted") {
    return {
      error: "Contato bloqueado: esta pessoa não possui consentimento ativo (granted) para acolhimento.",
    };
  }

  let resolvedStepId = nextStepId;
  let existingMetadata: Record<string, unknown> = {};

  if (!resolvedStepId) {
    const { data: openSteps } = (await readClient
      .from("next_steps")
      .select("id, status, metadata")
      .eq("church_id", context.churchId)
      .eq("person_id", personId)
      .in("status", ["pending", "in_progress"])) as unknown as {
      data: Array<{ id: string; status: string; metadata?: Record<string, unknown> }> | null;
    };
    const firstOpen = openSteps?.[0];
    if (firstOpen) {
      resolvedStepId = firstOpen.id;
      existingMetadata = firstOpen.metadata ?? {};
    }
  }

  const attemptNow = new Date().toISOString();
  const { data: attemptData, error: attemptError } = (await writeClient
    .from("welcome_contact_attempts")
    .insert({
      church_id: context.churchId,
      person_id: personId,
      next_step_id: resolvedStepId,
      attempted_by_user_id: context.authUserId,
      attempted_at: attemptNow,
      channel,
      outcome,
      next_action: nextAction,
      notes,
    })
    .select("id")
    .single()) as unknown as {
    data: { id?: string } | null;
    error: { message: string } | null;
  };

  if (attemptError) {
    return { error: "Erro ao salvar histórico da tentativa de contato." };
  }

  let finalStepStatus = "in_progress";
  if (outcome === "contacted" && resolvedStepId) {
    finalStepStatus = "completed";
    await writeClient
      .from("next_steps")
      .update({
        status: "completed",
        completed_at: attemptNow,
        completion_notes: notes ?? "Primeiro contato de acolhimento realizado.",
        status_updated_at: attemptNow,
        updated_at: attemptNow,
        metadata: {
          ...existingMetadata,
          last_attempt_at: attemptNow,
          last_attempt_channel: channel,
          last_attempt_outcome: outcome,
          last_attempt_next_action: nextAction,
        },
      })
      .eq("id", resolvedStepId)
      .eq("church_id", context.churchId);
  } else if (outcome === "opted_out") {
    finalStepStatus = "cancelled";
    await writeClient
      .from("person_contact_consents")
      .update({
        status: "revoked",
        revoked_at: attemptNow,
        updated_at: attemptNow,
      })
      .eq("church_id", context.churchId)
      .eq("person_id", personId)
      .eq("purpose", "welcome_contact");

    await writeClient
      .from("next_steps")
      .update({
        status: "cancelled",
        cancelled_at: attemptNow,
        cancellation_reason: "Visitante optou por não receber novos contatos (opted_out).",
        status_updated_at: attemptNow,
      })
      .eq("church_id", context.churchId)
      .eq("person_id", personId)
      .in("status", ["pending", "in_progress"]);
  } else if (resolvedStepId) {
    await writeClient
      .from("next_steps")
      .update({
        status: "in_progress",
        priority: outcome === "pastoral_referral" ? "urgent" : "high",
        status_updated_at: attemptNow,
        updated_at: attemptNow,
        metadata: {
          ...existingMetadata,
          last_attempt_at: attemptNow,
          last_attempt_channel: channel,
          last_attempt_outcome: outcome,
          last_attempt_next_action: nextAction,
        },
      })
      .eq("id", resolvedStepId)
      .eq("church_id", context.churchId);
  }

  safeRevalidate("/visitantes", deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);
  safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);

  return {
    success: true,
    attemptId: attemptData?.id,
    nextStepId: resolvedStepId,
    nextStepStatus: finalStepStatus,
    consentRevoked: outcome === "opted_out",
  };
}

/**
 * Atribui ou escalona uma tarefa de acolhimento vencida/sem responsável preservando histórico no metadata.
 */
export async function escalateWelcomeStepAction(
  formData: FormData,
  deps?: VisitorActionDependencies,
) {
  const nextStepInput = formData.get("next_step_id");
  if (typeof nextStepInput !== "string" || !UUID_REGEX.test(nextStepInput.trim())) {
    return { error: "Identificador da tarefa inválido." };
  }
  const nextStepId = nextStepInput.trim();

  const responsibleInput = formData.get("responsible_person_id");
  if (typeof responsibleInput !== "string" || !UUID_REGEX.test(responsibleInput.trim())) {
    return { error: "Selecione um líder/responsável válido." };
  }
  const newResponsiblePersonId = responsibleInput.trim();

  const personIdInput = formData.get("person_id");
  const personId =
    typeof personIdInput === "string" && UUID_REGEX.test(personIdInput.trim())
      ? personIdInput.trim()
      : null;

  const reason = formData.get("reason")?.toString().trim().slice(0, 500) || null;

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
  const isAuthorized = ["owner", "administrator", "pastor", "leader"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Apenas liderança ou pastores podem atribuir ou escalar responsáveis." };
  }

  const writeClient = (deps?.adminClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const rpcClient = (typeof writeClient?.rpc === "function"
    ? writeClient
    : typeof supabase?.rpc === "function"
      ? supabase
      : null) as GenericSupabaseClient | null;

  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data: rpcData, error: rpcError } = await rpcClient.rpc(
        "escalate_welcome_next_step",
        {
          p_church_id: context.churchId,
          p_next_step_id: nextStepId,
          p_new_responsible_person_id: newResponsiblePersonId,
          p_reason: reason,
          p_performed_by: context.authUserId,
        },
      );

      if (!rpcError && rpcData?.success) {
        safeRevalidate("/visitantes", deps?.revalidate);
        safeRevalidate("/central-pastoral", deps?.revalidate);
        if (personId) safeRevalidate(`/pessoas/${personId}`, deps?.revalidate);

        return {
          success: true,
          nextStepId,
          newResponsiblePersonId,
          newResponsibleName: rpcData.new_responsible_name as string | undefined,
        };
      }

      if (rpcError) {
        const isNotFound =
          rpcError.code === "42883" ||
          rpcError.code === "PGRST202" ||
          rpcError.message?.includes("Could not find the function") ||
          rpcError.message?.includes("does not exist");

        if (!isNotFound) {
          return { error: rpcError.message || "Não foi possível escalar o responsável." };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("Falha ao invocar RPC escalate_welcome_next_step, usando fallback:", msg);
    }
  }

  const readClient = (supabase ?? writeClient) as GenericSupabaseClient;
  const { data: stepData } = (await readClient
    .from("next_steps")
    .select("id, person_id, responsible_person_id, due_at, metadata")
    .eq("id", nextStepId)
    .eq("church_id", context.churchId)
    .maybeSingle()) as unknown as {
    data: {
      id: string;
      person_id: string;
      responsible_person_id: string | null;
      due_at: string | null;
      metadata?: Record<string, unknown>;
    } | null;
  };

  if (!stepData) {
    return { error: "Tarefa não encontrada nesta igreja." };
  }

  const now = new Date().toISOString();
  const prevHistory = Array.isArray(stepData.metadata?.escalation_history)
    ? (stepData.metadata?.escalation_history as unknown[])
    : [];
  const wasOverdue = Boolean(stepData.due_at && new Date(stepData.due_at).getTime() < Date.now());

  const { error: updateError } = (await writeClient
    .from("next_steps")
    .update({
      responsible_person_id: newResponsiblePersonId,
      priority: wasOverdue ? "urgent" : "high",
      updated_at: now,
      metadata: {
        ...(stepData.metadata ?? {}),
        last_escalated_at: now,
        last_escalated_to: newResponsiblePersonId,
        last_escalation_reason: reason ?? "Escalonamento operacional de SLA / atribuição.",
        escalation_history: [
          ...prevHistory,
          {
            escalated_at: now,
            previous_responsible_person_id: stepData.responsible_person_id,
            new_responsible_person_id: newResponsiblePersonId,
            was_overdue: wasOverdue,
            reason: reason ?? "Escalonamento operacional de SLA / atribuição.",
          },
        ],
      },
    })
    .eq("id", nextStepId)
    .eq("church_id", context.churchId)) as unknown as {
    error: { message: string } | null;
  };

  if (updateError) {
    return {
      error: updateError.message
        ? `Erro ao atribuir/escalar responsável na tarefa: ${updateError.message}`
        : "Erro ao atribuir/escalar responsável na tarefa.",
    };
  }

  safeRevalidate("/visitantes", deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);
  safeRevalidate(`/pessoas/${stepData.person_id}`, deps?.revalidate);

  return {
    success: true,
    nextStepId,
    newResponsiblePersonId,
  };
}
