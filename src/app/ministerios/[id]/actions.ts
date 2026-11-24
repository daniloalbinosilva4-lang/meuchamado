"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resolveCurrentChurchContext, type CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";

export type MinistryMembershipActionDependencies = {
  supabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  revalidate?: (path: string) => void;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    insert: (payload: Record<string, unknown>) => Promise<{ error: { code?: string; message: string } | null }>;
    update: (payload: Record<string, unknown>) => SupabaseQueryFilter;
  };
}

export async function addPersonToMinistry(
  ministryId: string,
  personId: string,
  role: string,
  deps?: MinistryMembershipActionDependencies
) {
  if (!ministryId || !personId) {
    return { error: "Ministério e pessoa são obrigatórios." };
  }

  if (!UUID_REGEX.test(ministryId) || !UUID_REGEX.test(personId)) {
    return { error: "Identificadores inválidos." };
  }

  if (role !== "leader" && role !== "member") {
    return { error: "Função inválida." };
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;
  const contextResult = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase as never));

  if (!contextResult.ok) {
    return { error: contextResult.reason === "unauthenticated" ? "Sessão expirada." : "Acesso negado à igreja atual." };
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);

  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  // Verificar se pessoa e ministério pertencem à igreja
  const [{ data: ministry }, { data: person }] = (await Promise.all([
    supabase.from("ministries").select("id, is_active").eq("id", ministryId).eq("church_id", context.churchId).maybeSingle(),
    supabase.from("people").select("id, situation").eq("id", personId).eq("church_id", context.churchId).maybeSingle()
  ])) as [
    { data: { id: string; is_active: boolean } | null },
    { data: { id: string; situation?: string } | null }
  ];

  if (!ministry) return { error: "Ministério não encontrado ou não pertence a esta igreja." };
  if (!ministry.is_active) return { error: "Não é possível adicionar participantes a um ministério inativo." };
  if (!person) return { error: "Pessoa não encontrada ou não pertence a esta igreja." };
  if (person.situation === "archived") return { error: "Pessoas arquivadas não podem ser vinculadas a ministérios." };

  const { data: existing } = (await supabase
    .from("ministry_memberships")
    .select("id")
    .eq("ministry_id", ministryId)
    .eq("person_id", personId)
    .eq("church_id", context.churchId)
    .eq("status", "active")
    .maybeSingle()) as { data: { id: string } | null };

  if (existing) {
    return { error: "A pessoa já possui um vínculo ativo neste ministério." };
  }

  const { error } = await supabase
    .from("ministry_memberships")
    .insert({
      church_id: context.churchId,
      ministry_id: ministryId,
      person_id: personId,
      role: role,
      status: "active",
      joined_at: new Date().toISOString()
    });

  if (error) {
    console.error("Erro ao adicionar pessoa ao ministério:", error);
    if (error.code === "23505") {
      return { error: "Esta pessoa já possui uma participação ativa neste ministério." };
    }
    return { error: "Não foi possível adicionar a pessoa ao ministério." };
  }

  safeRevalidate(`/ministerios/${ministryId}`, deps?.revalidate);
  safeRevalidate("/ministerios", deps?.revalidate);
  return { success: true };
}

export async function changeMinistryMembershipRole(
  membershipId: string,
  role: string,
  deps?: MinistryMembershipActionDependencies
) {
  if (!membershipId || !UUID_REGEX.test(membershipId)) return { error: "Vínculo não informado ou inválido." };
  if (role !== "leader" && role !== "member") return { error: "Função inválida." };

  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(
      (deps?.supabaseClient as never) ?? (await createServerSupabaseClient())
    ));

  if (!contextResult.ok) {
    return { error: "Acesso negado à igreja atual." };
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  // Verificar se o membership pertence à igreja e está ativo
  const { data: membership } = (await supabase
    .from("ministry_memberships")
    .select("id, ministry_id")
    .eq("id", membershipId)
    .eq("church_id", context.churchId)
    .eq("status", "active")
    .maybeSingle()) as { data: { id: string; ministry_id: string } | null };

  if (!membership) {
    return { error: "Vínculo não encontrado, inativo ou de outra igreja." };
  }

  const { data: updated, error } = (await supabase
    .from("ministry_memberships")
    .update({ role })
    .eq("id", membershipId)
    .eq("church_id", context.churchId)
    .eq("status", "active")
    .select("id")
    .maybeSingle()) as { data: { id: string } | null; error: { message: string } | null };

  if (error) {
    console.error("Erro ao alterar função:", error);
    return { error: "Não foi possível alterar a função." };
  }

  if (!updated) {
    return { error: "O vínculo não está mais ativo ou não está disponível para alteração." };
  }

  safeRevalidate(`/ministerios/${membership.ministry_id}`, deps?.revalidate);
  return { success: true };
}

export async function endMinistryMembership(
  membershipId: string,
  deps?: MinistryMembershipActionDependencies
) {
  if (!membershipId || !UUID_REGEX.test(membershipId)) return { error: "Vínculo não informado ou inválido." };

  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(
      (deps?.supabaseClient as never) ?? (await createServerSupabaseClient())
    ));

  if (!contextResult.ok) {
    return { error: "Acesso negado à igreja atual." };
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  const { data: membership } = (await supabase
    .from("ministry_memberships")
    .select("id, ministry_id, status, joined_at")
    .eq("id", membershipId)
    .eq("church_id", context.churchId)
    .maybeSingle()) as { data: { id: string; ministry_id: string; status: string; joined_at: string } | null };

  if (!membership) {
    return { error: "Vínculo não encontrado ou pertence a outra igreja." };
  }

  if (membership.status === "inactive") {
    return { success: true }; // idempotente
  }

  const now = new Date();
  const joinedAt = new Date(membership.joined_at);
  const endedAt = now > joinedAt ? now : joinedAt;

  const { error } = (await supabase
    .from("ministry_memberships")
    .update({
      status: "inactive",
      ended_at: endedAt.toISOString()
    })
    .eq("id", membershipId)
    .eq("church_id", context.churchId)) as unknown as { error: { message: string } | null };

  if (error) {
    console.error("Erro ao encerrar vínculo:", error);
    return { error: "Não foi possível encerrar a participação." };
  }

  safeRevalidate(`/ministerios/${membership.ministry_id}`, deps?.revalidate);
  safeRevalidate("/ministerios", deps?.revalidate);
  return { success: true };
}

export async function updateMinistry(
  ministryId: string,
  data: { name: string; description?: string | null },
  deps?: MinistryMembershipActionDependencies
) {
  if (!ministryId || !UUID_REGEX.test(ministryId)) return { error: "Ministério inválido." };
  const name = data.name?.trim();
  if (!name) return { error: "Nome do ministério é obrigatório." };
  if (name.length > 120) return { error: "Nome muito longo." };
  const description = data.description?.trim() ? data.description.trim() : null;
  if (description && description.length > 500) return { error: "Descrição muito longa." };

  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(
      (deps?.supabaseClient as never) ?? (await createServerSupabaseClient())
    ));

  if (!contextResult.ok) {
    return { error: "Acesso negado à igreja atual." };
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { error } = (await supabase
    .from("ministries")
    .update({ name, description })
    .eq("id", ministryId)
    .eq("church_id", context.churchId)) as unknown as { error: { code?: string; message: string } | null };

  if (error) {
    if (error.code === "23505") return { error: "Já existe outro ministério com esse nome." };
    return { error: "Não foi possível atualizar o ministério." };
  }

  safeRevalidate(`/ministerios/${ministryId}`, deps?.revalidate);
  safeRevalidate("/ministerios", deps?.revalidate);
  return { success: true };
}

export async function toggleMinistryActive(
  ministryId: string,
  deps?: MinistryMembershipActionDependencies
) {
  if (!ministryId || !UUID_REGEX.test(ministryId)) return { error: "Ministério inválido." };

  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(
      (deps?.supabaseClient as never) ?? (await createServerSupabaseClient())
    ));

  if (!contextResult.ok) {
    return { error: "Acesso negado à igreja atual." };
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { data: ministry } = (await supabase
    .from("ministries")
    .select("id, is_active")
    .eq("id", ministryId)
    .eq("church_id", context.churchId)
    .maybeSingle()) as { data: { id: string; is_active: boolean } | null };

  if (!ministry) return { error: "Ministério não encontrado." };

  const nextActive = !ministry.is_active;

  const { error } = (await supabase
    .from("ministries")
    .update({ is_active: nextActive })
    .eq("id", ministryId)
    .eq("church_id", context.churchId)) as unknown as { error: { message: string } | null };

  if (error) {
    return { error: "Não foi possível alterar o estado do ministério." };
  }

  safeRevalidate(`/ministerios/${ministryId}`, deps?.revalidate);
  safeRevalidate("/ministerios", deps?.revalidate);
  return { success: true, isActive: nextActive };
}
