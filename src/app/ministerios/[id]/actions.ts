"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";

export async function addPersonToMinistry(ministryId: string, personId: string, role: string) {
  if (!ministryId || !personId) {
    return { error: "Ministério e pessoa são obrigatórios." };
  }

  if (role !== "leader" && role !== "member") {
    return { error: "Função inválida." };
  }

  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    return { error: contextResult.reason === "unauthenticated" ? "Sessão expirada." : "Acesso negado à igreja atual." };
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);

  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  // Verificar se pessoa e ministério pertencem à igreja
  const [{ data: ministry }, { data: person }] = await Promise.all([
    supabase.from("ministries").select("id").eq("id", ministryId).eq("church_id", context.churchId).single(),
    supabase.from("people").select("id").eq("id", personId).eq("church_id", context.churchId).single()
  ]);

  if (!ministry) return { error: "Ministério não encontrado ou não pertence a esta igreja." };
  if (!person) return { error: "Pessoa não encontrada ou não pertence a esta igreja." };

  // Inserir ignorando constraints temporárias, contando com pre-validação ou constraint 23505.
  // Manteremos a busca para evitar oneração
  const { data: existing } = await supabase
    .from("ministry_memberships")
    .select("id")
    .eq("ministry_id", ministryId)
    .eq("person_id", personId)
    .eq("church_id", context.churchId)
    .eq("status", "active")
    .single();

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

  revalidatePath(`/ministerios/${ministryId}`);
  revalidatePath("/ministerios");
  return { success: true };
}

export async function changeMinistryMembershipRole(membershipId: string, role: string) {
  if (!membershipId) return { error: "Vínculo não informado." };
  if (role !== "leader" && role !== "member") return { error: "Função inválida." };

  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    return { error: "Acesso negado à igreja atual." };
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  // Verificar se o membership pertence à igreja e está ativo
  const { data: membership } = await supabase
    .from("ministry_memberships")
    .select("id, ministry_id")
    .eq("id", membershipId)
    .eq("church_id", context.churchId)
    .eq("status", "active")
    .single();

  if (!membership) {
    return { error: "Vínculo não encontrado, inativo ou de outra igreja." };
  }

  const { data: updated, error } = await supabase
    .from("ministry_memberships")
    .update({ role })
    .eq("id", membershipId)
    .eq("church_id", context.churchId)
    .eq("status", "active")
    .select("id");

  if (error) {
    console.error("Erro ao alterar função:", error);
    return { error: "Não foi possível alterar a função." };
  }

  if (!updated || updated.length === 0) {
    return { error: "O vínculo não está mais ativo ou não está disponível para alteração." };
  }

  revalidatePath(`/ministerios/${membership.ministry_id}`);
  return { success: true };
}

export async function endMinistryMembership(membershipId: string) {
  if (!membershipId) return { error: "Vínculo não informado." };

  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    return { error: "Acesso negado à igreja atual." };
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  const { data: membership } = await supabase
    .from("ministry_memberships")
    .select("id, ministry_id, status, joined_at")
    .eq("id", membershipId)
    .eq("church_id", context.churchId)
    .single();

  if (!membership) {
    return { error: "Vínculo não encontrado ou pertence a outra igreja." };
  }

  if (membership.status === "inactive") {
    return { success: true }; // idempotente
  }

  const now = new Date();
  const joinedAt = new Date(membership.joined_at);
  const endedAt = now > joinedAt ? now : joinedAt;

  const { error } = await supabase
    .from("ministry_memberships")
    .update({
      status: "inactive",
      ended_at: endedAt.toISOString()
    })
    .eq("id", membershipId)
    .eq("church_id", context.churchId);

  if (error) {
    console.error("Erro ao encerrar vínculo:", error);
    return { error: "Não foi possível encerrar a participação." };
  }

  revalidatePath(`/ministerios/${membership.ministry_id}`);
  revalidatePath("/ministerios");
  return { success: true };
}
