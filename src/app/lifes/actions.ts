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
import type { LifeRole } from "@/types/life";

export type LifeActionDependencies = {
  supabaseClient?: unknown;
  adminClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SupabaseQueryFilter {
  eq: (col: string, val: unknown) => SupabaseQueryFilter;
  select: (cols?: string) => SupabaseQueryFilter;
  in?: (col: string, vals: unknown[]) => SupabaseQueryFilter;
  delete?: () => SupabaseQueryFilter;
  update?: (payload: Record<string, unknown>) => SupabaseQueryFilter;
  maybeSingle: () => Promise<{
    data: any | null;
    error: { code?: string; message: string } | null;
  }>;
  single?: () => Promise<{
    data: any | null;
    error: { code?: string; message: string } | null;
  }>;
  insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => Promise<{
    data?: any;
    error: { code?: string; message: string } | null;
  }>;
}

interface GenericSupabaseClient {
  from: (table: string) => SupabaseQueryFilter;
  rpc?: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{
    data: any;
    error: { code?: string; message?: string } | null;
  }>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Cadastra um novo Pequeno Grupo (Life) com isolamento estrito por church_id.
 */
export async function createLifeAction(
  formData: FormData,
  deps?: LifeActionDependencies,
) {
  const nameInput = formData.get("name");
  const neighborhoodInput = formData.get("neighborhood");
  const meetingDayInput = formData.get("meeting_day");
  const meetingTimeInput = formData.get("meeting_time");
  const leaderPersonIdInput = formData.get("leader_person_id");

  if (typeof nameInput !== "string" || !nameInput.trim()) {
    return { error: "Informe o nome do grupo." };
  }

  const name = nameInput.trim();
  if (name.length > 120) {
    return { error: "O nome do grupo é muito longo (máx. 120 caracteres)." };
  }

  let neighborhood: string | null = null;
  if (typeof neighborhoodInput === "string") {
    const trimmed = neighborhoodInput.trim();
    if (trimmed.length > 100) {
      return { error: "O bairro é muito longo (máx. 100 caracteres)." };
    }
    if (trimmed) {
      neighborhood = trimmed;
    }
  }

  let meetingDay: string | null = null;
  if (typeof meetingDayInput === "string") {
    const trimmed = meetingDayInput.trim().toLowerCase();
    if (trimmed && trimmed !== "todos") {
      meetingDay = trimmed;
    }
  }

  let meetingTime: string | null = null;
  if (typeof meetingTimeInput === "string") {
    const trimmed = meetingTimeInput.trim();
    if (trimmed) {
      meetingTime = trimmed;
    }
  }

  let leaderPersonId: string | null = null;
  if (typeof leaderPersonIdInput === "string") {
    const trimmed = leaderPersonIdInput.trim();
    if (UUID_REGEX.test(trimmed)) {
      leaderPersonId = trimmed;
    }
  }

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(supabase as never));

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

  const isAuthorized = [
    "owner",
    "administrator",
    "pastor",
    "leader",
  ].includes(context.role);

  if (!isAuthorized) {
    return { error: "Você não tem permissão para cadastrar pequenos grupos." };
  }

  const { error } = await supabase.from("lifes").insert({
    church_id: context.churchId,
    name,
    neighborhood: neighborhood || null,
    meeting_day: meetingDay || "quarta",
    meeting_time: meetingTime || "20:00",
    leader_person_id: leaderPersonId || null,
    is_active: true,
  });

  if (error) {
    console.error("Erro ao criar pequeno grupo:", error);

    if (error.code === "23505") {
      return { error: "Já existe um grupo com esse nome nesta igreja." };
    }

    return {
      error:
        "Não foi possível cadastrar o grupo. Verifique a configuração da igreja.",
    };
  }

  if (deps?.revalidate) {
    deps.revalidate("/lifes");
  } else {
    try {
      revalidatePath("/lifes");
    } catch {
      // Ignorado em testes unitários fora de runtime Next.js
    }
  }

  return { success: true };
}

/**
 * Adiciona um ou múltiplos participantes a um Pequeno Grupo com validação multi-tenant e RBAC.
 */
export async function addLifeMemberAction(
  formData: FormData,
  deps?: LifeActionDependencies,
) {
  const lifeIdInput = formData.get("life_id");
  const roleInput = formData.get("role");

  if (typeof lifeIdInput !== "string" || !UUID_REGEX.test(lifeIdInput.trim())) {
    return { error: "Identificador de grupo inválido." };
  }
  const lifeId = lifeIdInput.trim();

  // Permite obter múltiplos person_ids ou um único person_id
  const personIdsRaw = formData.getAll("person_ids");
  const singlePersonId = formData.get("person_id");

  const targetPersonIds: string[] = [];
  if (personIdsRaw.length > 0) {
    for (const val of personIdsRaw) {
      if (typeof val === "string" && UUID_REGEX.test(val.trim())) {
        targetPersonIds.push(val.trim());
      }
    }
  } else if (typeof singlePersonId === "string" && UUID_REGEX.test(singlePersonId.trim())) {
    targetPersonIds.push(singlePersonId.trim());
  }

  if (targetPersonIds.length === 0) {
    return { error: "Selecione ao menos uma pessoa para adicionar ao grupo." };
  }

  let role: LifeRole = "member";
  if (typeof roleInput === "string") {
    const trimmedRole = roleInput.trim().toLowerCase();
    if (["leader", "co_leader", "host", "member"].includes(trimmedRole)) {
      role = trimmedRole as LifeRole;
    }
  }

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(supabase as never));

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

  // 1. Valida se o grupo existe e pertence à igreja ativa
  const { data: life, error: lifeError } = await supabase
    .from("lifes")
    .select("id, church_id, leader_person_id, co_leader_person_id")
    .eq("id", lifeId)
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (lifeError || !life) {
    return { error: "Pequeno grupo não encontrado nesta igreja." };
  }

  // 2. Validação RBAC: Administradores, Pastores e Owners gerenciam qualquer grupo.
  // Líderes gerenciam exclusivamente os grupos sob sua responsabilidade.
  const isPrivileged = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isPrivileged) {
    if (context.role === "leader") {
      const isAssignedLeader =
        (life.leader_person_id && life.leader_person_id === context.personId) ||
        (life.co_leader_person_id && life.co_leader_person_id === context.personId);

      if (!isAssignedLeader) {
        return {
          error: "Você só pode gerenciar os participantes dos seus próprios pequenos grupos.",
        };
      }
    } else {
      return {
        error: "Você não tem permissão para gerenciar participantes deste grupo.",
      };
    }
  }

  // 3. Validação de cada pessoa (pertencente à igreja e não arquivada)
  let addedCount = 0;
  for (const personId of targetPersonIds) {
    const { data: person, error: personError } = await supabase
      .from("people")
      .select("id, church_id, situation, full_name")
      .eq("id", personId)
      .eq("church_id", context.churchId)
      .maybeSingle();

    if (personError || !person) {
      return { error: `Pessoa não encontrada na igreja atual (ID: ${personId}).` };
    }

    if (person.situation === "archived") {
      return {
        error: `A pessoa ${person.full_name || ""} está arquivada e não pode ser adicionada.`,
      };
    }

    // 4. Inserção com proteção contra duplicidade
    const { error: insertError } = await supabase.from("life_members").insert({
      life_id: lifeId,
      person_id: personId,
      role,
      joined_at: new Date().toISOString(),
    });

    if (insertError) {
      console.error("Erro ao inserir participante:", insertError);
      if (insertError.code === "23505" || insertError.message?.includes("unique")) {
        return {
          error: `A pessoa ${person.full_name || "selecionada"} já participa deste Pequeno Grupo.`,
        };
      }
      return {
        error: "Não foi possível adicionar o participante. Tente novamente.",
      };
    }

    addedCount++;
  }

  // 5. Se o papel adicionado for auxiliar (co_leader) e não houver co_leader_person_id definido
  if (role === "co_leader" && !life.co_leader_person_id && targetPersonIds.length > 0) {
    await (supabase.from("lifes") as any)
      .update({
        co_leader_person_id: targetPersonIds[0],
        updated_at: new Date().toISOString(),
      })
      .eq("id", lifeId)
      .eq("church_id", context.churchId);
  }

  if (deps?.revalidate) {
    deps.revalidate("/lifes");
    deps.revalidate(`/lifes/${lifeId}`);
  } else {
    try {
      revalidatePath("/lifes");
      revalidatePath(`/lifes/${lifeId}`);
    } catch {
      // Ignorado em testes unitários fora de runtime Next.js
    }
  }

  return { success: true, count: addedCount };
}

/**
 * Remove um participante de um Pequeno Grupo com segurança (nunca exclui public.people).
 */
export async function removeLifeMemberAction(
  formData: FormData,
  deps?: LifeActionDependencies,
) {
  const lifeIdInput = formData.get("life_id");
  const memberIdInput = formData.get("member_id");

  if (typeof lifeIdInput !== "string" || !UUID_REGEX.test(lifeIdInput.trim())) {
    return { error: "Identificador de grupo inválido." };
  }
  if (typeof memberIdInput !== "string" || !UUID_REGEX.test(memberIdInput.trim())) {
    return { error: "Identificador de membro inválido." };
  }

  const lifeId = lifeIdInput.trim();
  const memberId = memberIdInput.trim();

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(supabase as never));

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

  // 1. Valida se o grupo existe e pertence à igreja ativa
  const { data: life, error: lifeError } = await supabase
    .from("lifes")
    .select("id, church_id, leader_person_id, co_leader_person_id")
    .eq("id", lifeId)
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (lifeError || !life) {
    return { error: "Pequeno grupo não encontrado nesta igreja." };
  }

  // 2. Validação RBAC
  const isPrivileged = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isPrivileged) {
    if (context.role === "leader") {
      const isAssignedLeader =
        (life.leader_person_id && life.leader_person_id === context.personId) ||
        (life.co_leader_person_id && life.co_leader_person_id === context.personId);

      if (!isAssignedLeader) {
        return {
          error: "Você só pode gerenciar os participantes dos seus próprios pequenos grupos.",
        };
      }
    } else {
      return {
        error: "Você não tem permissão para remover participantes deste grupo.",
      };
    }
  }

  // 3. Localiza o vínculo na tabela life_members
  const { data: membership, error: memberError } = await supabase
    .from("life_members")
    .select("id, life_id, person_id, role")
    .eq("id", memberId)
    .eq("life_id", lifeId)
    .maybeSingle();

  if (memberError || !membership) {
    return { error: "Participante não encontrado neste Pequeno Grupo." };
  }

  // 4. Proteção do líder responsável
  if (life.leader_person_id && life.leader_person_id === membership.person_id) {
    return {
      error:
        "O líder responsável não pode ser removido como participante comum. Altere a liderança do grupo primeiro.",
    };
  }

  // 5. Exclusão segura apenas do vínculo em life_members (public.people JAMAIS é tocada)
  const { error: deleteError } = await (supabase.from("life_members") as any)
    .delete()
    .eq("id", memberId)
    .eq("life_id", lifeId);

  if (deleteError) {
    console.error("Erro ao remover participante:", deleteError);
    return { error: "Não foi possível remover o participante. Tente novamente." };
  }

  // 6. Se o membro removido constava como co-líder (auxiliar) em lifes, desvincula
  if (life.co_leader_person_id && life.co_leader_person_id === membership.person_id) {
    await (supabase.from("lifes") as any)
      .update({ co_leader_person_id: null, updated_at: new Date().toISOString() })
      .eq("id", lifeId)
      .eq("church_id", context.churchId);
  }

  if (deps?.revalidate) {
    deps.revalidate("/lifes");
    deps.revalidate(`/lifes/${lifeId}`);
  } else {
    try {
      revalidatePath("/lifes");
      revalidatePath(`/lifes/${lifeId}`);
    } catch {
      // Ignorado em testes unitários fora de runtime Next.js
    }
  }

  return { success: true };
}

/**
 * Define ou substitui o líder principal do Pequeno Grupo (Life).
 * - Apenas administradores, pastores e owners podem executar.
 * - Executa transação PostgreSQL atômica exclusiva via RPC (set_life_leader).
 * - Row lock FOR UPDATE, atomicidade total e sem fallback REST inseguro.
 */
export async function setLifeLeaderAction(
  formData: FormData,
  deps?: LifeActionDependencies,
) {
  const lifeIdInput = formData.get("life_id");
  const leaderPersonIdInput = formData.get("leader_person_id");

  if (typeof lifeIdInput !== "string" || !UUID_REGEX.test(lifeIdInput.trim())) {
    return { error: "Identificador de grupo inválido." };
  }
  if (typeof leaderPersonIdInput !== "string" || !UUID_REGEX.test(leaderPersonIdInput.trim())) {
    return { error: "Identificador de pessoa inválido." };
  }

  const lifeId = lifeIdInput.trim();
  const leaderPersonId = leaderPersonIdInput.trim();

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(supabase as never));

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

  // 1. RBAC estrito na camada de aplicação antes da RPC
  const canManageLeader = ["owner", "administrator", "pastor"].includes(context.role);
  if (!canManageLeader) {
    return {
      error: "Apenas administradores e pastores podem definir ou substituir o líder principal do grupo.",
    };
  }

  // 2. Invocação estrita da procedure transacional atômica no PostgreSQL (sem fallback REST parcial)
  try {
    const { data: rpcData, error: rpcError } = await (supabase as any).rpc("set_life_leader", {
      p_life_id: lifeId,
      p_leader_person_id: leaderPersonId,
      p_church_id: context.churchId,
      p_performed_by: context.authUserId,
    });

    if (rpcError) {
      console.error("Erro na procedure set_life_leader:", rpcError);
      if (
        rpcError.code === "42883" ||
        rpcError.code === "PGRST202" ||
        rpcError.message?.includes("function") ||
        rpcError.message?.includes("not found")
      ) {
        return {
          error: "A operação de liderança está temporariamente indisponível no servidor. Tente novamente mais tarde.",
        };
      }
      return {
        error: rpcError.message || "Não foi possível definir o líder do grupo.",
      };
    }

    if (!rpcData?.success) {
      return {
        error: "Falha ao confirmar a definição de liderança no servidor.",
      };
    }

    if (deps?.revalidate) {
      deps.revalidate("/lifes");
      deps.revalidate(`/lifes/${lifeId}`);
    } else {
      try {
        revalidatePath("/lifes");
        revalidatePath(`/lifes/${lifeId}`);
      } catch {
        // Ignorado fora do runtime Next.js
      }
    }

    return {
      success: true,
      leaderPersonId,
      previousLeaderId: rpcData.previous_leader_person_id ?? null,
      isAtomicTransaction: true,
    };
  } catch (err: any) {
    console.error("Exceção ao invocar set_life_leader:", err);
    return {
      error: "A operação de liderança está temporariamente indisponível no servidor. Tente novamente mais tarde.",
    };
  }
}

/**
 * Define, substitui ou remove (leader_person_id vazio) o 2º líder do Pequeno Grupo (ex.: casal / coliderança).
 */
export async function setLifeSecondaryLeaderAction(
  formData: FormData,
  deps?: LifeActionDependencies,
) {
  const lifeIdInput = formData.get("life_id");
  const secondaryLeaderInput = formData.get("secondary_leader_person_id");

  if (typeof lifeIdInput !== "string" || !UUID_REGEX.test(lifeIdInput.trim())) {
    return { error: "Identificador de grupo inválido." };
  }

  const rawPerson =
    typeof secondaryLeaderInput === "string" ? secondaryLeaderInput.trim() : "";
  if (rawPerson !== "" && !UUID_REGEX.test(rawPerson)) {
    return { error: "Identificador de pessoa inválido." };
  }

  const lifeId = lifeIdInput.trim();
  const secondaryLeaderPersonId = rawPerson || null;

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(supabase as never));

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

  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    return {
      error: "Apenas administradores e pastores podem definir o 2º líder do grupo.",
    };
  }

  try {
    const { data: rpcData, error: rpcError } = await (supabase as any).rpc(
      "set_life_secondary_leader",
      {
        p_life_id: lifeId,
        p_leader_person_id: secondaryLeaderPersonId,
        p_church_id: context.churchId,
        p_performed_by: context.authUserId,
      },
    );

    if (rpcError) {
      if (
        rpcError.code === "42883" ||
        rpcError.code === "PGRST202" ||
        rpcError.message?.includes("Could not find the function") ||
        rpcError.message?.includes("does not exist")
      ) {
        return {
          error:
            "O suporte ao 2º líder depende da migração 202611250001 no Supabase. Aplique-a no SQL Editor para habilitar.",
        };
      }
      return {
        error: rpcError.message || "Não foi possível atualizar o 2º líder do grupo.",
      };
    }

    if (!rpcData?.success) {
      return {
        error: "Falha ao confirmar a definição do 2º líder no servidor.",
      };
    }

    if (deps?.revalidate) {
      deps.revalidate("/lifes");
      deps.revalidate(`/lifes/${lifeId}`);
    } else {
      try {
        revalidatePath("/lifes");
        revalidatePath(`/lifes/${lifeId}`);
      } catch {
        // Ignorado fora do runtime Next.js
      }
    }

    return {
      success: true,
      secondaryLeaderPersonId,
      previousSecondaryLeaderId: rpcData.previous_secondary_leader_person_id ?? null,
      isAtomicTransaction: true,
    };
  } catch (err: any) {
    console.error("Exceção ao invocar set_life_secondary_leader:", err);
    return {
      error: "Não foi possível atualizar o 2º líder do grupo no momento.",
    };
  }
}

/**
 * Define ou adiciona um Auxiliar (co_leader) ao Pequeno Grupo.
 * - Executa transação PostgreSQL atômica exclusiva via RPC (set_life_auxiliary).
 * - Sem fallback REST parcial inseguro.
 */
export async function setLifeAuxiliaryAction(
  formData: FormData,
  deps?: LifeActionDependencies,
) {
  const lifeIdInput = formData.get("life_id");
  const personIdInput = formData.get("person_id");

  if (typeof lifeIdInput !== "string" || !UUID_REGEX.test(lifeIdInput.trim())) {
    return { error: "Identificador de grupo inválido." };
  }
  if (typeof personIdInput !== "string" || !UUID_REGEX.test(personIdInput.trim())) {
    return { error: "Identificador de pessoa inválido." };
  }

  const lifeId = lifeIdInput.trim();
  const personId = personIdInput.trim();

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(supabase as never));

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

  // Invocação estrita da procedure transacional atômica no PostgreSQL (sem fallback REST parcial)
  try {
    const { data: rpcData, error: rpcError } = await (supabase as any).rpc("set_life_auxiliary", {
      p_life_id: lifeId,
      p_person_id: personId,
      p_church_id: context.churchId,
      p_performed_by: context.authUserId,
    });

    if (rpcError) {
      console.error("Erro na procedure set_life_auxiliary:", rpcError);
      if (
        rpcError.code === "42883" ||
        rpcError.code === "PGRST202" ||
        rpcError.message?.includes("function") ||
        rpcError.message?.includes("not found")
      ) {
        return {
          error: "A operação de auxiliar está temporariamente indisponível no servidor. Tente novamente mais tarde.",
        };
      }
      return {
        error: rpcError.message || "Não foi possível vincular o auxiliar.",
      };
    }

    if (!rpcData?.success) {
      return {
        error: "Falha ao confirmar a vinculação do auxiliar no servidor.",
      };
    }

    if (deps?.revalidate) {
      deps.revalidate("/lifes");
      deps.revalidate(`/lifes/${lifeId}`);
    } else {
      try {
        revalidatePath("/lifes");
        revalidatePath(`/lifes/${lifeId}`);
      } catch {
        // Ignorado fora do runtime Next.js
      }
    }

    return { success: true, personId, isAtomicTransaction: true };
  } catch (err: any) {
    console.error("Exceção ao invocar set_life_auxiliary:", err);
    return {
      error: "A operação de auxiliar está temporariamente indisponível no servidor. Tente novamente mais tarde.",
    };
  }
}

/**
 * Altera a função de um membro no grupo (Auxiliar, Anfitrião ou Participante).
 * - Executa transação PostgreSQL atômica exclusiva via RPC (update_life_member_role).
 * - Sem fallback REST parcial inseguro.
 */
export async function updateLifeMemberRoleAction(
  formData: FormData,
  deps?: LifeActionDependencies,
) {
  const lifeIdInput = formData.get("life_id");
  const memberIdInput = formData.get("member_id");
  const roleInput = formData.get("role");

  if (typeof lifeIdInput !== "string" || !UUID_REGEX.test(lifeIdInput.trim())) {
    return { error: "Identificador de grupo inválido." };
  }
  if (typeof memberIdInput !== "string" || !UUID_REGEX.test(memberIdInput.trim())) {
    return { error: "Identificador de membro inválido." };
  }

  const lifeId = lifeIdInput.trim();
  const memberId = memberIdInput.trim();

  const allowedRoles = ["co_leader", "host", "member"];
  if (typeof roleInput !== "string" || !allowedRoles.includes(roleInput.trim().toLowerCase())) {
    return {
      error:
        "Função inválida. Escolha entre Auxiliar, Anfitrião ou Participante. Para alterar o Líder, use a ação específica de liderança.",
    };
  }
  const targetRole = roleInput.trim().toLowerCase() as LifeRole;

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(supabase as never));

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

  // Invocação estrita da procedure transacional atômica no PostgreSQL (sem fallback REST parcial)
  try {
    const { data: rpcData, error: rpcError } = await (supabase as any).rpc("update_life_member_role", {
      p_life_id: lifeId,
      p_member_id: memberId,
      p_target_role: targetRole,
      p_church_id: context.churchId,
      p_performed_by: context.authUserId,
    });

    if (rpcError) {
      console.error("Erro na procedure update_life_member_role:", rpcError);
      if (
        rpcError.code === "42883" ||
        rpcError.code === "PGRST202" ||
        rpcError.message?.includes("function") ||
        rpcError.message?.includes("not found")
      ) {
        return {
          error: "A alteração de função está temporariamente indisponível no servidor. Tente novamente mais tarde.",
        };
      }
      return {
        error: rpcError.message || "Não foi possível alterar a função.",
      };
    }

    if (!rpcData?.success) {
      return {
        error: "Falha ao confirmar a alteração de função no servidor.",
      };
    }

    if (deps?.revalidate) {
      deps.revalidate("/lifes");
      deps.revalidate(`/lifes/${lifeId}`);
    } else {
      try {
        revalidatePath("/lifes");
        revalidatePath(`/lifes/${lifeId}`);
      } catch {
        // Ignorado fora do runtime Next.js
      }
    }

    return { success: true, memberId, role: targetRole, isAtomicTransaction: true };
  } catch (err: any) {
    console.error("Exceção ao invocar update_life_member_role:", err);
    return {
      error: "A alteração de função está temporariamente indisponível no servidor. Tente novamente mais tarde.",
    };
  }
}

/**
 * Cadastra uma nova pessoa diretamente na igreja e a vincula ao Pequeno Grupo (Life).
 * - Multi-tenant estrito: church_id extraído do contexto de sessão segura.
 * - RBAC: Administradores, Pastores, Owners e Líderes atribuídos a este grupo.
 * - Suporta atribuição de papel: Participante (member), Auxiliar (co_leader) ou Anfitrião (host).
 * - Proteção contra duplicidade de e-mail e falhas parciais.
 */
export async function createPersonAndAddToLifeAction(
  formData: FormData,
  deps?: LifeActionDependencies,
) {
  const lifeIdInput = formData.get("life_id");
  const fullNameInput = formData.get("full_name") ?? formData.get("name");
  const preferredNameInput = formData.get("preferred_name");
  const emailInput = formData.get("email");
  const phoneInput = formData.get("phone");
  const situationInput = formData.get("situation");
  const roleInput = formData.get("role");

  // 1. Validação de UUID do Life
  if (typeof lifeIdInput !== "string" || !UUID_REGEX.test(lifeIdInput.trim())) {
    return { error: "Identificador de grupo inválido." };
  }
  const lifeId = lifeIdInput.trim();

  // 2. Validação do Nome Completo (obrigatório, 1-150 caracteres)
  if (typeof fullNameInput !== "string" || !fullNameInput.trim()) {
    return { error: "Informe o nome completo da pessoa." };
  }
  const fullName = fullNameInput.trim();
  if (fullName.length > 150) {
    return { error: "O nome não pode exceder 150 caracteres." };
  }

  // 3. Validação do Nome Preferido (opcional, máx 100 caracteres)
  let preferredName: string | null = null;
  if (typeof preferredNameInput === "string") {
    const trimmed = preferredNameInput.trim();
    if (trimmed.length > 100) {
      return { error: "O nome preferido não pode exceder 100 caracteres." };
    }
    preferredName = trimmed || null;
  }

  // 4. Validação de E-mail (opcional, formato válido se preenchido)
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

  // 5. Validação de Telefone (opcional, máx 30 caracteres)
  let phone: string | null = null;
  if (typeof phoneInput === "string") {
    const trimmed = phoneInput.trim();
    if (trimmed.length > 30) {
      return { error: "O telefone não pode exceder 30 caracteres." };
    }
    phone = trimmed || null;
  }

  // 6. Situação cadastral
  let situation = "active";
  if (typeof situationInput === "string" && situationInput.trim()) {
    const val = situationInput.trim().toLowerCase();
    if (["active", "visitor", "member"].includes(val)) {
      situation = val;
    }
  }

  // 7. Papel no Pequeno Grupo
  let role: LifeRole = "member";
  if (typeof roleInput === "string") {
    const trimmedRole = roleInput.trim().toLowerCase();
    if (["co_leader", "host", "member"].includes(trimmedRole)) {
      role = trimmedRole as LifeRole;
    }
  }

  // 8. Resolução de contexto seguro
  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(supabase as never));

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

  // Invocação estrita da procedure transacional atômica no PostgreSQL (sem múltiplos REST parciais)
  try {
    const { data: rpcData, error: rpcError } = await (supabase as any).rpc("create_person_and_add_to_life", {
      p_life_id: lifeId,
      p_church_id: context.churchId,
      p_full_name: fullName,
      p_preferred_name: preferredName,
      p_email: email,
      p_phone: phone,
      p_situation: situation,
      p_role: role,
      p_performed_by: context.authUserId,
    });

    if (rpcError) {
      console.error("Erro na procedure create_person_and_add_to_life:", rpcError);
      if (
        rpcError.code === "42883" ||
        rpcError.code === "PGRST202" ||
        rpcError.message?.includes("function") ||
        rpcError.message?.includes("not found")
      ) {
        return {
          error: "A operação de cadastro no grupo está temporariamente indisponível no servidor. Tente novamente mais tarde.",
        };
      }
      return {
        error: rpcError.message || "Não foi possível cadastrar e adicionar a pessoa ao grupo.",
      };
    }

    if (!rpcData?.success) {
      return {
        error: "Falha ao confirmar o cadastro e vínculo no servidor.",
      };
    }

    // Revalidação das rotas
    if (deps?.revalidate) {
      deps.revalidate("/lifes");
      deps.revalidate(`/lifes/${lifeId}`);
      deps.revalidate("/pessoas");
    } else {
      try {
        revalidatePath("/lifes");
        revalidatePath(`/lifes/${lifeId}`);
        revalidatePath("/pessoas");
      } catch {
        // Ignorado fora do runtime Next.js
      }
    }

    return {
      success: true,
      memberId: rpcData.member_id,
      person: {
        id: rpcData.person_id,
        full_name: rpcData.full_name,
        email: rpcData.email ?? null,
        phone: rpcData.phone ?? null,
        situation: rpcData.situation,
      },
      role: rpcData.role,
      isAtomicTransaction: true,
      isIdempotent: Boolean(rpcData.is_idempotent),
    };
  } catch (err: any) {
    console.error("Exceção ao invocar create_person_and_add_to_life:", err);
    return {
      error: "A operação de cadastro no grupo está temporariamente indisponível no servidor. Tente novamente mais tarde.",
    };
  }
}

export type LifeAttendanceInput = {
  person_id: string;
  present: boolean;
  notes?: string | null;
};

/**
 * Registra um encontro de Life com lista de presença e contador de visitantes via RPC atômica.
 */
export async function recordLifeMeetingAction(
  input: {
    lifeId: string;
    meetingDate: string;
    topic: string;
    notes?: string;
    visitorsCount: number;
    attendances: LifeAttendanceInput[];
  },
  deps?: LifeActionDependencies,
) {
  if (!UUID_REGEX.test((input.lifeId ?? "").trim())) {
    return { error: "Identificador do grupo inválido." };
  }
  const cleanTopic = (input.topic ?? "").trim();
  if (cleanTopic.length < 2) {
    return { error: "Informe o tema ou assunto do encontro." };
  }
  if (cleanTopic.length > 160) {
    return { error: "Tema do encontro muito longo (máx. 160 caracteres)." };
  }

  const meetingDate = (input.meetingDate ?? "").trim() || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meetingDate)) {
    return { error: "Data do encontro inválida." };
  }

  const visitorsCount = Math.max(0, Math.floor(Number(input.visitorsCount) || 0));
  const cleanNotes = (input.notes ?? "").trim().slice(0, 2000) || null;
  const sanitizedAttendances = (input.attendances ?? [])
    .filter((a) => UUID_REGEX.test((a.person_id ?? "").trim()))
    .map((a) => ({
      person_id: a.person_id.trim(),
      present: Boolean(a.present),
      notes: (a.notes ?? "").trim().slice(0, 300) || null,
    }));

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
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
  const { data: life, error: lifeError } = await supabase
    .from("lifes")
    .select("id, church_id, leader_person_id, co_leader_person_id")
    .eq("id", input.lifeId.trim())
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (lifeError || !life) {
    return { error: "Grupo não encontrado nesta igreja." };
  }

  const isPrivileged = ["owner", "administrator", "pastor"].includes(context.role);
  const isAssignedLeader =
    context.role === "leader" &&
    Boolean(
      (life.leader_person_id && life.leader_person_id === context.personId) ||
        (life.co_leader_person_id && life.co_leader_person_id === context.personId),
    );

  if (!isPrivileged && !isAssignedLeader) {
    return { error: "Permissão insuficiente para registrar encontro neste grupo." };
  }

  const { data: rpcData, error: rpcError } = await (supabase as any).rpc(
    "record_life_meeting_with_attendance",
    {
      p_life_id: input.lifeId.trim(),
      p_meeting_date: meetingDate,
      p_topic: cleanTopic,
      p_notes: cleanNotes,
      p_visitors_count: visitorsCount,
      p_attendances: sanitizedAttendances,
    },
  );

  if (rpcError) {
    console.error("Erro ao registrar encontro do Life:", rpcError);
    if (rpcError.code === "42883" || rpcError.code === "PGRST202") {
      return {
        error:
          "Migration 202611210007_life_meetings_attendance_and_multiplication.sql pendente no banco Staging.",
      };
    }
    return { error: rpcError.message || "Não foi possível registrar o encontro." };
  }

  const paths = [`/lifes`, `/lifes/${input.lifeId.trim()}`, `/pessoas`, `/relatorios`];
  for (const p of paths) {
    if (deps?.revalidate) {
      deps.revalidate(p);
    } else {
      try {
        revalidatePath(p);
      } catch {
        // fora do runtime Next
      }
    }
  }

  return {
    success: true,
    meetingId: rpcData?.meeting_id as string | undefined,
    presentCount: Number(rpcData?.present_count ?? 0),
    absentCount: Number(rpcData?.absent_count ?? 0),
    visitorsCount: Number(rpcData?.visitors_count ?? visitorsCount),
  };
}

/**
 * Multiplica um Life criando grupo derivado e transferindo membros selecionados com histórico preservado.
 */
export async function multiplyLifeGroupAction(
  input: {
    sourceLifeId: string;
    newName: string;
    newLeaderPersonId?: string | null;
    neighborhood?: string;
    meetingDay?: string;
    meetingTime?: string;
    memberPersonIds: string[];
  },
  deps?: LifeActionDependencies,
) {
  if (!UUID_REGEX.test((input.sourceLifeId ?? "").trim())) {
    return { error: "Grupo de origem inválido." };
  }

  const cleanName = (input.newName ?? "").trim();
  if (cleanName.length < 2) {
    return { error: "Informe o nome do novo Life multiplicado." };
  }
  if (cleanName.length > 120) {
    return { error: "Nome do novo Life muito longo (máx. 120 caracteres)." };
  }

  const newLeaderId =
    input.newLeaderPersonId && UUID_REGEX.test(input.newLeaderPersonId.trim())
      ? input.newLeaderPersonId.trim()
      : null;

  const memberIds = Array.from(
    new Set(
      (input.memberPersonIds ?? [])
        .map((id) => id.trim())
        .filter((id) => UUID_REGEX.test(id)),
    ),
  );

  const supabase = (deps?.supabaseClient ??
    (await createServerSupabaseClient())) as GenericSupabaseClient;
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
  const { data: sourceLife, error: sourceError } = await supabase
    .from("lifes")
    .select("id, church_id, leader_person_id, co_leader_person_id")
    .eq("id", input.sourceLifeId.trim())
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (sourceError || !sourceLife) {
    return { error: "Grupo de origem não encontrado nesta igreja." };
  }

  const isPrivileged = ["owner", "administrator", "pastor"].includes(context.role);
  const isAssignedLeader =
    context.role === "leader" &&
    Boolean(
      (sourceLife.leader_person_id && sourceLife.leader_person_id === context.personId) ||
        (sourceLife.co_leader_person_id && sourceLife.co_leader_person_id === context.personId),
    );

  if (!isPrivileged && !isAssignedLeader) {
    return { error: "Permissão insuficiente para multiplicar este grupo." };
  }

  const { data: rpcData, error: rpcError } = await (supabase as any).rpc(
    "multiply_life_group",
    {
      p_source_life_id: input.sourceLifeId.trim(),
      p_new_name: cleanName,
      p_new_leader_person_id: newLeaderId,
      p_neighborhood: (input.neighborhood ?? "").trim() || null,
      p_meeting_day: (input.meetingDay ?? "").trim() || "quarta",
      p_meeting_time: (input.meetingTime ?? "").trim() || "20:00",
      p_member_person_ids: memberIds,
    },
  );

  if (rpcError) {
    console.error("Erro ao multiplicar Life:", rpcError);
    if (rpcError.code === "42883" || rpcError.code === "PGRST202") {
      return {
        error:
          "Migration 202611210007_life_meetings_attendance_and_multiplication.sql pendente no banco Staging.",
      };
    }
    return { error: rpcError.message || "Não foi possível multiplicar o grupo." };
  }

  const newLifeId = rpcData?.new_life_id as string | undefined;
  const paths = ["/lifes", `/lifes/${input.sourceLifeId.trim()}`, "/pessoas"];
  if (newLifeId) {
    paths.push(`/lifes/${newLifeId}`);
  }
  for (const p of paths) {
    if (deps?.revalidate) {
      deps.revalidate(p);
    } else {
      try {
        revalidatePath(p);
      } catch {
        // fora do runtime Next
      }
    }
  }

  return {
    success: true,
    newLifeId,
    newLifeName: (rpcData?.new_life_name as string) ?? cleanName,
    transferredCount: Number(rpcData?.transferred_count ?? memberIds.length),
  };
}
