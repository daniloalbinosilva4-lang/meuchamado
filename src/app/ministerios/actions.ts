"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";

export async function createMinistry(formData: FormData) {
  const nameInput = formData.get("name");
  const descriptionInput = formData.get("description");

  if (typeof nameInput !== "string" || !nameInput.trim()) {
    return { error: "Informe o nome do ministério." };
  }

  const name = nameInput.trim();
  if (name.length > 120) {
    return { error: "O nome do ministério é muito longo." };
  }

  let description: string | null = null;
  if (typeof descriptionInput === "string") {
    const trimmed = descriptionInput.trim();
    if (trimmed.length > 500) {
      return { error: "A descrição é muito longa." };
    }
    if (trimmed) {
      description = trimmed;
    }
  }

  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    return { error: contextResult.reason === "unauthenticated" ? "Sessão expirada. Faça login novamente." : "Acesso negado à igreja atual." };
  }

  const { context } = contextResult;

  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return { error: "Você não tem permissão para gerenciar ministérios." };
  }

  const { error } = await supabase
    .from("ministries")
    .insert({
      church_id: context.churchId,
      name,
      description: description || null,
      is_active: true,
    });

  if (error) {
    console.error("Erro ao criar ministério:", error);

    // Unique constraint on name for this church
    if (error.code === "23505") {
      return { error: "Já existe um ministério com esse nome nesta igreja." };
    }

    return { error: "Não foi possível criar o ministério. Ocorreu um erro interno." };
  }

  revalidatePath("/ministerios");
  return { success: true };
}
