"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { enforceActionWriteBillingGuard } from "@/lib/billing/guard";
import { normalizeSmallGroupTerm } from "@/lib/small-group-term";
import {
  applyJourneyModelTemplateFallback,
  archiveChurchJourneyMilestoneFallback,
  createChurchJourneyMilestoneFallback,
  isRpcMissingOrModelNotFoundError,
  reorderChurchJourneyMilestonesFallback,
  restoreChurchJourneyMilestoneFallback,
  updateChurchJourneyMilestoneFallback,
} from "@/lib/journey/journey-admin-fallback";
import type {
  CreateChurchJourneyMilestoneInput,
  UpdateChurchJourneyMilestoneInput,
  ReorderChurchJourneyMilestonesInput,
  ArchiveChurchJourneyMilestoneInput,
  RestoreChurchJourneyMilestoneInput,
  ApplyJourneyModelTemplateInput,
  JourneyActionResult,
} from "@/types/journey";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

function formatJourneyRpcError(errorMessage: string): string {
  if (!errorMessage) return "Ocorreu um erro inesperado ao processar a jornada.";
  if (errorMessage.includes("uq_journey_milestones_active_position")) {
    return "Conflito na sequência de posições das etapas. A operação foi cancelada para preservar a integridade.";
  }
  if (errorMessage.includes("uq_journey_milestones_active_key")) {
    return "Já existe uma etapa ativa com este identificador na jornada desta igreja.";
  }
  if (errorMessage.includes("journey_milestones_position_check")) {
    return "A posição da etapa deve ser um número inteiro positivo.";
  }
  return errorMessage;
}

/**
 * Adiciona uma nova etapa ao modelo de jornada da igreja ativa.
 */
export async function createChurchJourneyMilestoneAction(
  input: CreateChurchJourneyMilestoneInput
): Promise<JourneyActionResult> {
  const contextResult = await resolveCurrentChurchContext();
  if (!contextResult.ok) {
    return { success: false, error: "Acesso negado: sessão expirada ou não autenticada." };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context);
  if (billingBlock) {
    return { success: false, error: billingBlock.error };
  }
  const churchId = input.churchId || context.churchId;

  if (churchId !== context.churchId) {
    return { success: false, error: "Acesso negado: tentativa de alteração cross-tenant." };
  }

  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    return { success: false, error: "Acesso negado: permissão insuficiente para gerenciar a jornada." };
  }

  const displayName = input.displayName?.trim();
  if (!displayName || displayName.length < 2 || displayName.length > 100) {
    return { success: false, error: "Nome da etapa deve ter entre 2 e 100 caracteres." };
  }

  if (input.colorHex && !HEX_COLOR_REGEX.test(input.colorHex)) {
    return { success: false, error: "Formato de cor hexadecimal inválido (#RRGGBB)." };
  }

  const supabase = await createServerSupabaseClient();
  let { data, error } = await supabase.rpc("create_church_journey_milestone", {
    p_church_id: churchId,
    p_display_name: displayName,
    p_description: input.description?.trim() || null,
    p_is_required: input.isRequired ?? true,
    p_position: input.position ?? null,
    p_internal_key: input.internalKey?.trim() || null,
    p_icon_name: input.iconName?.trim() || "check-circle",
    p_color_hex: input.colorHex?.trim() || "#0D9488",
    p_completion_type: input.completionType || "manual",
    p_estimated_days: input.estimatedDays ?? null,
  });

  if (error && isRpcMissingOrModelNotFoundError(error)) {
    const fallbackRes = await createChurchJourneyMilestoneFallback(
      createAdminSupabaseClient(),
      churchId,
      {
        displayName,
        description: input.description?.trim() || null,
        isRequired: input.isRequired ?? true,
        position: input.position ?? null,
        internalKey: input.internalKey?.trim() || null,
        iconName: input.iconName?.trim() || "check-circle",
        colorHex: input.colorHex?.trim() || "#0D9488",
        completionType: input.completionType || "manual",
        estimatedDays: input.estimatedDays ?? null,
      },
    );
    if (!fallbackRes.success) {
      return { success: false, error: fallbackRes.error };
    }
    data = fallbackRes.data;
    error = null;
  }

  if (error) {
    return { success: false, error: formatJourneyRpcError(error.message) };
  }

  revalidatePath("/admin/jornada");
  revalidatePath("/admin/journey");
  revalidatePath("/pessoas");
  revalidatePath("/central-pastoral");
  revalidatePath("/painel");

  return { success: true, data };
}

/**
 * Atualiza propriedades e configurações de uma etapa ministerial existente.
 */
export async function updateChurchJourneyMilestoneAction(
  input: UpdateChurchJourneyMilestoneInput
): Promise<JourneyActionResult> {
  const contextResult = await resolveCurrentChurchContext();
  if (!contextResult.ok) {
    return { success: false, error: "Acesso negado: usuário não autenticado." };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context);
  if (billingBlock) {
    return { success: false, error: billingBlock.error };
  }
  const churchId = input.churchId || context.churchId;

  if (churchId !== context.churchId) {
    return { success: false, error: "Acesso negado: tentativa de alteração cross-tenant." };
  }

  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    return { success: false, error: "Acesso negado: permissão insuficiente." };
  }

  if (!UUID_REGEX.test(input.milestoneId)) {
    return { success: false, error: "Identificador da etapa inválido." };
  }

  if (input.displayName !== undefined) {
    const trimmed = input.displayName?.trim();
    if (!trimmed || trimmed.length < 2 || trimmed.length > 100) {
      return { success: false, error: "Nome da etapa deve ter entre 2 e 100 caracteres." };
    }
  }

  if (input.colorHex && !HEX_COLOR_REGEX.test(input.colorHex)) {
    return { success: false, error: "Formato de cor hexadecimal inválido (#RRGGBB)." };
  }

  const supabase = await createServerSupabaseClient();
  let { data, error } = await supabase.rpc("update_church_journey_milestone", {
    p_church_id: churchId,
    p_milestone_id: input.milestoneId,
    p_display_name: input.displayName?.trim() ?? null,
    p_description: input.description?.trim() ?? null,
    p_is_required: input.isRequired ?? null,
    p_icon_name: input.iconName?.trim() ?? null,
    p_color_hex: input.colorHex?.trim() ?? null,
    p_estimated_days: input.estimatedDays ?? null,
  });

  if (error && isRpcMissingOrModelNotFoundError(error)) {
    const fallbackRes = await updateChurchJourneyMilestoneFallback(
      createAdminSupabaseClient(),
      churchId,
      {
        milestoneId: input.milestoneId,
        displayName: input.displayName?.trim() ?? null,
        description: input.description?.trim() ?? null,
        isRequired: input.isRequired ?? null,
        iconName: input.iconName?.trim() ?? null,
        colorHex: input.colorHex?.trim() ?? null,
        estimatedDays: input.estimatedDays ?? null,
      },
    );
    if (!fallbackRes.success) {
      return { success: false, error: fallbackRes.error };
    }
    data = fallbackRes.data;
    error = null;
  }

  if (error) {
    return { success: false, error: formatJourneyRpcError(error.message) };
  }

  revalidatePath("/admin/jornada");
  revalidatePath("/admin/journey");
  revalidatePath("/pessoas");
  revalidatePath("/central-pastoral");
  revalidatePath("/painel");

  return { success: true, data };
}

/**
 * Reordena em lote as etapas ativas do modelo da igreja.
 */
export async function reorderChurchJourneyMilestonesAction(
  input: ReorderChurchJourneyMilestonesInput
): Promise<JourneyActionResult> {
  const contextResult = await resolveCurrentChurchContext();
  if (!contextResult.ok) {
    return { success: false, error: "Acesso negado: não autenticado." };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context);
  if (billingBlock) {
    return { success: false, error: billingBlock.error };
  }
  const churchId = input.churchId || context.churchId;

  if (churchId !== context.churchId) {
    return { success: false, error: "Acesso negado: tentativa de alteração cross-tenant." };
  }

  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    return { success: false, error: "Acesso negado: permissão insuficiente." };
  }

  if (!UUID_REGEX.test(input.modelId) || !Array.isArray(input.milestoneIds) || input.milestoneIds.length === 0) {
    return { success: false, error: "Parâmetros de reordenação inválidos." };
  }

  const supabase = await createServerSupabaseClient();
  let { data, error } = await supabase.rpc("reorder_church_journey_milestones", {
    p_church_id: churchId,
    p_model_id: input.modelId,
    p_milestone_ids: input.milestoneIds,
  });

  if (error && isRpcMissingOrModelNotFoundError(error)) {
    const fallbackRes = await reorderChurchJourneyMilestonesFallback(
      createAdminSupabaseClient(),
      churchId,
      input.modelId,
      input.milestoneIds,
    );
    if (!fallbackRes.success) {
      return { success: false, error: fallbackRes.error };
    }
    data = fallbackRes.data;
    error = null;
  }

  if (error) {
    return { success: false, error: formatJourneyRpcError(error.message) };
  }

  revalidatePath("/admin/jornada");
  revalidatePath("/admin/journey");
  revalidatePath("/pessoas");
  revalidatePath("/central-pastoral");
  revalidatePath("/painel");
  return { success: true, data };
}

/**
 * Realiza o arquivamento lógico de uma etapa (soft archive), preservando o histórico de membros.
 */
export async function archiveChurchJourneyMilestoneAction(
  input: ArchiveChurchJourneyMilestoneInput
): Promise<JourneyActionResult> {
  const contextResult = await resolveCurrentChurchContext();
  if (!contextResult.ok) {
    return { success: false, error: "Acesso negado: não autenticado." };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context);
  if (billingBlock) {
    return { success: false, error: billingBlock.error };
  }
  const churchId = input.churchId || context.churchId;

  if (churchId !== context.churchId) {
    return { success: false, error: "Acesso negado: tentativa de alteração cross-tenant." };
  }

  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    return { success: false, error: "Acesso negado: permissão insuficiente." };
  }

  if (!UUID_REGEX.test(input.milestoneId)) {
    return { success: false, error: "Identificador de etapa inválido." };
  }

  const supabase = await createServerSupabaseClient();
  let { data, error } = await supabase.rpc("archive_church_journey_milestone", {
    p_church_id: churchId,
    p_milestone_id: input.milestoneId,
    p_reason: input.reason?.trim() || null,
  });

  if (error && isRpcMissingOrModelNotFoundError(error)) {
    const fallbackRes = await archiveChurchJourneyMilestoneFallback(
      createAdminSupabaseClient(),
      churchId,
      input.milestoneId,
    );
    if (!fallbackRes.success) {
      return { success: false, error: fallbackRes.error };
    }
    data = fallbackRes.data;
    error = null;
  }

  if (error) {
    return { success: false, error: formatJourneyRpcError(error.message) };
  }

  revalidatePath("/admin/jornada");
  revalidatePath("/admin/journey");
  revalidatePath("/pessoas");
  revalidatePath("/central-pastoral");
  revalidatePath("/painel");

  return { success: true, data };
}

/**
 * Restaura uma etapa previamente arquivada, posicionando-a ao final da trilha ativa.
 */
export async function restoreChurchJourneyMilestoneAction(
  input: RestoreChurchJourneyMilestoneInput
): Promise<JourneyActionResult> {
  const contextResult = await resolveCurrentChurchContext();
  if (!contextResult.ok) {
    return { success: false, error: "Acesso negado: não autenticado." };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context);
  if (billingBlock) {
    return { success: false, error: billingBlock.error };
  }
  const churchId = input.churchId || context.churchId;

  if (churchId !== context.churchId) {
    return { success: false, error: "Acesso negado: tentativa de alteração cross-tenant." };
  }

  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    return { success: false, error: "Acesso negado: permissão insuficiente." };
  }

  if (!UUID_REGEX.test(input.milestoneId)) {
    return { success: false, error: "Identificador de etapa inválido." };
  }

  const supabase = await createServerSupabaseClient();
  let { data, error } = await supabase.rpc("restore_church_journey_milestone", {
    p_church_id: churchId,
    p_milestone_id: input.milestoneId,
  });

  if (error && isRpcMissingOrModelNotFoundError(error)) {
    const fallbackRes = await restoreChurchJourneyMilestoneFallback(
      createAdminSupabaseClient(),
      churchId,
      input.milestoneId,
    );
    if (!fallbackRes.success) {
      return { success: false, error: fallbackRes.error };
    }
    data = fallbackRes.data;
    error = null;
  }

  if (error) {
    return { success: false, error: formatJourneyRpcError(error.message) };
  }

  revalidatePath("/admin/jornada");
  revalidatePath("/admin/journey");
  revalidatePath("/pessoas");
  revalidatePath("/central-pastoral");
  revalidatePath("/painel");

  return { success: true, data };
}

/**
 * Aplica um template padrão homologado (Padrão Nacional, Paz Church, Quadrangular)
 * com arquivamento seguro das etapas anteriores.
 */
export async function applyJourneyModelTemplateAction(
  input: ApplyJourneyModelTemplateInput
): Promise<JourneyActionResult> {
  const contextResult = await resolveCurrentChurchContext();
  if (!contextResult.ok) {
    return { success: false, error: "Acesso negado: não autenticado." };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context);
  if (billingBlock) {
    return { success: false, error: billingBlock.error };
  }
  const churchId = input.churchId || context.churchId;

  if (churchId !== context.churchId) {
    return { success: false, error: "Acesso negado: tentativa de alteração cross-tenant." };
  }

  if (!["owner", "administrator"].includes(context.role)) {
    return { success: false, error: "Acesso negado: apenas Proprietários e Administradores podem aplicar templates." };
  }

  if (!["padrao_nacional", "paz_church", "quadrangular"].includes(input.templateKey)) {
    return { success: false, error: "Template selecionado inválido." };
  }

  const supabase = await createServerSupabaseClient();
  let { data, error } = await supabase.rpc("apply_journey_model_template", {
    p_church_id: churchId,
    p_template_key: input.templateKey,
  });

  if (error && isRpcMissingOrModelNotFoundError(error)) {
    const fallbackRes = await applyJourneyModelTemplateFallback(
      createAdminSupabaseClient(),
      churchId,
      input.templateKey,
    );
    if (!fallbackRes.success) {
      return { success: false, error: fallbackRes.error || "Não foi possível aplicar o modelo." };
    }
    data = fallbackRes.data;
    error = null;
  }

  if (error) {
    return { success: false, error: formatJourneyRpcError(error.message) };
  }

  // Sincroniza o nome do modelo e a nomenclatura de pequenos grupos da igreja
  try {
    const adminSupabase = createAdminSupabaseClient();
    const { data: churchRow } = await adminSupabase
      .from("churches")
      .select("small_group_term")
      .eq("id", churchId)
      .maybeSingle();

    const currentTerm = normalizeSmallGroupTerm(
      (churchRow as { small_group_term?: string | null } | null)?.small_group_term,
    );

    let nextTerm = currentTerm;
    let modelDisplayName = "Jornada Meu Chamado";
    if (input.templateKey === "paz_church") {
      nextTerm = "Life";
      modelDisplayName = "Jornada Paz Church";
    } else if (input.templateKey === "quadrangular") {
      if (currentTerm.toLowerCase() === "life") {
        nextTerm = "Grupo Missionário";
      }
      modelDisplayName = "Jornada Quadrangular";
    } else {
      if (currentTerm.toLowerCase() === "life") {
        nextTerm = "Pequeno Grupo";
      }
      modelDisplayName = "Jornada Meu Chamado";
    }

    if (nextTerm !== currentTerm || input.templateKey === "paz_church") {
      await adminSupabase
        .from("churches")
        .update({ small_group_term: nextTerm })
        .eq("id", churchId);
    }

    const modelId = (data as { model_id?: string } | null)?.model_id;
    if (modelId) {
      await adminSupabase
        .from("journey_models")
        .update({ name: modelDisplayName, updated_at: new Date().toISOString() })
        .eq("id", modelId)
        .eq("church_id", churchId);

      if (input.templateKey === "padrao_nacional") {
        const updateMilestoneLabel = async (internalKey: string, nextDisplayName: string) => {
          const { error: modernErr } = await adminSupabase
            .from("journey_milestones")
            .update({
              display_name: nextDisplayName,
              updated_at: new Date().toISOString(),
            })
            .eq("journey_model_id", modelId)
            .eq("internal_key", internalKey)
            .eq("is_archived", false);

          if (modernErr) {
            await adminSupabase
              .from("journey_milestones")
              .update({
                display_name: nextDisplayName,
                updated_at: new Date().toISOString(),
              })
              .eq("journey_model_id", modelId)
              .eq("internal_key", internalKey);
          }
        };

        await Promise.all([
          updateMilestoneLabel("integrado_life", `Integração em ${nextTerm}`),
          updateMilestoneLabel("lider_life", `Liderança de ${nextTerm}`),
        ]);
      }
    }
  } catch (syncError) {
    console.warn("[applyJourneyModelTemplateAction] Aviso ao sincronizar nomenclatura:", syncError);
  }

  revalidatePath("/admin/jornada");
  revalidatePath("/admin/journey");
  revalidatePath("/pessoas");
  revalidatePath("/lifes");
  revalidatePath("/central-pastoral");
  revalidatePath("/painel");

  return { success: true, data };
}

/**
 * Atualiza a nomenclatura de pequenos grupos da igreja (Pequeno Grupo, Célula, Life ou customizado)
 * e sincroniza as etapas correspondentes no modelo ativo da jornada.
 */
export async function updateChurchSmallGroupTermAction(input: {
  churchId?: string;
  smallGroupTerm: string;
}): Promise<JourneyActionResult<{ smallGroupTerm: string }>> {
  const contextResult = await resolveCurrentChurchContext();
  if (!contextResult.ok) {
    return { success: false, error: "Acesso negado: usuário não autenticado." };
  }

  const { context } = contextResult;
  const billingBlock = await enforceActionWriteBillingGuard(context);
  if (billingBlock) {
    return { success: false, error: billingBlock.error };
  }
  const churchId = input.churchId || context.churchId;

  if (churchId !== context.churchId) {
    return { success: false, error: "Acesso negado: tentativa de alteração cross-tenant." };
  }

  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    return { success: false, error: "Acesso negado: permissão insuficiente." };
  }

  const trimmed = typeof input.smallGroupTerm === "string" ? input.smallGroupTerm.trim() : "";
  if (trimmed.length < 2 || trimmed.length > 40) {
    return {
      success: false,
      error: "A nomenclatura dos pequenos grupos deve ter entre 2 e 40 caracteres.",
    };
  }

  const normalizedTerm = normalizeSmallGroupTerm(trimmed);
  const adminSupabase = createAdminSupabaseClient();

  const { error: churchError } = await adminSupabase
    .from("churches")
    .update({
      small_group_term: normalizedTerm,
      updated_at: new Date().toISOString(),
    })
    .eq("id", churchId);

  if (churchError) {
    return {
      success: false,
      error: `Não foi possível salvar a nomenclatura: ${churchError.message}`,
    };
  }

  // Sincroniza etapas padrão vinculadas a pequeno grupo no modelo ativo (sem alterar etapas customizadas)
  try {
    const { data: models } = await adminSupabase
      .from("journey_models")
      .select("id")
      .eq("church_id", churchId)
      .eq("status", "active");

    const modelIds = (models ?? []).map((m) => m.id).filter(Boolean);
    if (modelIds.length > 0) {
      const syncMilestoneLabel = async (internalKey: string, nextDisplayName: string) => {
        const { error: modernErr } = await adminSupabase
          .from("journey_milestones")
          .update({
            display_name: nextDisplayName,
            updated_at: new Date().toISOString(),
          })
          .in("journey_model_id", modelIds)
          .eq("internal_key", internalKey)
          .eq("is_custom", false);

        if (modernErr) {
          await adminSupabase
            .from("journey_milestones")
            .update({
              display_name: nextDisplayName,
              updated_at: new Date().toISOString(),
            })
            .in("journey_model_id", modelIds)
            .eq("internal_key", internalKey);
        }
      };

      await Promise.all([
        syncMilestoneLabel("community_life", normalizedTerm),
        syncMilestoneLabel("integrado_life", `Integração em ${normalizedTerm}`),
        syncMilestoneLabel("lider_life", `Liderança de ${normalizedTerm}`),
      ]);
    }
  } catch (syncError) {
    console.warn("[updateChurchSmallGroupTermAction] Aviso ao sincronizar marcos:", syncError);
  }

  revalidatePath("/admin/jornada");
  revalidatePath("/admin/journey");
  revalidatePath("/pessoas");
  revalidatePath("/lifes");
  revalidatePath("/central-pastoral");
  revalidatePath("/painel");

  return { success: true, data: { smallGroupTerm: normalizedTerm } };
}
