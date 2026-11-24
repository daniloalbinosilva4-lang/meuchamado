import {
  calculateJourneyProgress,
  getChurchSmallGroupTerm,
  isSpiritualGiftsMilestone,
} from "@/lib/journey/church-journey-service";
import { normalizeSmallGroupTerm } from "@/lib/small-group-term";
import type {
  JourneyMilestoneCompletionType,
  JourneyTemplateKey,
} from "@/types/journey";

export function isRpcMissingOrModelNotFoundError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  const code = (error.code || "").toUpperCase();
  const msg = (error.message || "").toLowerCase();
  return (
    code === "42883" ||
    code === "PGRST202" ||
    code === "MC404" ||
    msg.includes("could not find the function") ||
    msg.includes("in the schema cache") ||
    msg.includes("modelo ativo não localizado") ||
    msg.includes("modelo de jornada ativo não encontrado")
  );
}

function isLegacySchemaOrConstraintError(
  error: { code?: string; message?: string; details?: string } | null | undefined,
): boolean {
  if (!error) return false;
  const code = (error.code || "").toUpperCase();
  const msg = (error.message || "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    code === "23514" ||
    msg.includes("is_archived") ||
    msg.includes("completion_type") ||
    msg.includes("estimated_days") ||
    msg.includes("icon_name") ||
    msg.includes("color_hex") ||
    msg.includes("position_check") ||
    msg.includes("does not exist")
  );
}

function slugifyMilestoneKey(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return base || "etapa";
}

export async function ensureActiveChurchJourneyModel(
  adminSupabase: any,
  churchId: string,
  defaultName = "Trilha de Crescimento",
): Promise<{ id: string; version: number; name: string }> {
  const { data: defaultModel } = await adminSupabase
    .from("journey_models")
    .select("id, version, name")
    .eq("church_id", churchId)
    .eq("is_default", true)
    .eq("status", "active")
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (defaultModel?.id) {
    return {
      id: defaultModel.id as string,
      version: Number(defaultModel.version ?? 1),
      name: (defaultModel.name as string) || defaultName,
    };
  }

  const { data: anyModel } = await adminSupabase
    .from("journey_models")
    .select("id, version, name")
    .eq("church_id", churchId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (anyModel?.id) {
    await adminSupabase
      .from("journey_models")
      .update({ is_default: true, updated_at: new Date().toISOString() })
      .eq("id", anyModel.id);

    return {
      id: anyModel.id as string,
      version: Number(anyModel.version ?? 1),
      name: (anyModel.name as string) || defaultName,
    };
  }

  const { data: created, error: createErr } = await adminSupabase
    .from("journey_models")
    .insert({
      church_id: churchId,
      name: defaultName,
      description: "Modelo oficial de desenvolvimento ministerial da igreja.",
      is_default: true,
      status: "active",
      version: 1,
    })
    .select("id, version, name")
    .single();

  if (createErr || !created?.id) {
    throw new Error(
      createErr?.message || "Não foi possível criar o modelo de jornada da igreja.",
    );
  }

  return {
    id: created.id as string,
    version: Number(created.version ?? 1),
    name: (created.name as string) || defaultName,
  };
}

async function fetchModelMilestonesRaw(
  adminSupabase: any,
  modelId: string,
): Promise<Array<Record<string, any>>> {
  const modern = await adminSupabase
    .from("journey_milestones")
    .select(
      "id, journey_model_id, internal_key, display_name, description, position, icon_name, color_hex, is_required, is_active, is_archived, is_custom, completion_type, estimated_days, archived_at",
    )
    .eq("journey_model_id", modelId)
    .order("position", { ascending: true });

  if (!modern.error && Array.isArray(modern.data)) {
    return modern.data as Array<Record<string, any>>;
  }

  const legacy = await adminSupabase
    .from("journey_milestones")
    .select(
      "id, journey_model_id, internal_key, display_name, description, position, is_required, is_active, created_at, updated_at",
    )
    .eq("journey_model_id", modelId)
    .order("position", { ascending: true });

  if (!legacy.error && Array.isArray(legacy.data)) {
    return (legacy.data as Array<Record<string, any>>).map((row) => ({
      ...row,
      is_archived: row.is_active === false,
      is_custom: false,
      completion_type: isSpiritualGiftsMilestone({ internal_key: row.internal_key })
        ? "spiritual_gifts_test"
        : "manual",
    }));
  }

  const minimal = await adminSupabase
    .from("journey_milestones")
    .select("id, journey_model_id, internal_key, display_name, description, position, is_active")
    .eq("journey_model_id", modelId)
    .order("position", { ascending: true });

  return ((minimal.data as Array<Record<string, any>>) ?? []).map((row) => ({
    ...row,
    is_required: true,
    is_archived: row.is_active === false,
    is_custom: false,
    completion_type: isSpiritualGiftsMilestone({ internal_key: row.internal_key })
      ? "spiritual_gifts_test"
      : "manual",
  }));
}

export async function recalculateChurchJourneysProgressFallback(
  adminSupabase: any,
  churchId: string,
  modelId: string,
): Promise<void> {
  try {
    const allMilestones = await fetchModelMilestonesRaw(adminSupabase, modelId);
    const activeMilestones = allMilestones.map((m) => ({
      id: m.id as string,
      is_required: m.is_required !== false,
      is_active: m.is_active !== false,
      is_archived: Boolean(m.is_archived),
    }));

    const { data: journeys } = await adminSupabase
      .from("person_journeys")
      .select("id, completed_at")
      .eq("church_id", churchId)
      .eq("journey_model_id", modelId);

    if (!Array.isArray(journeys) || journeys.length === 0) return;

    const journeyIds = journeys.map((j: { id: string }) => j.id);
    const { data: states } = await adminSupabase
      .from("person_journey_milestones")
      .select("person_journey_id, milestone_id, status")
      .in("person_journey_id", journeyIds)
      .eq("status", "completed");

    const completedByJourney = new Map<string, Set<string>>();
    for (const st of (states ?? []) as Array<{
      person_journey_id: string;
      milestone_id: string;
    }>) {
      const set = completedByJourney.get(st.person_journey_id) ?? new Set<string>();
      set.add(st.milestone_id);
      completedByJourney.set(st.person_journey_id, set);
    }

    const nowIso = new Date().toISOString();
    for (const j of journeys as Array<{ id: string; completed_at: string | null }>) {
      const completedSet = completedByJourney.get(j.id) ?? new Set<string>();
      const calc = calculateJourneyProgress(activeMilestones, completedSet);
      const isCompleted =
        calc.isConfigured &&
        calc.totalRequired > 0 &&
        calc.completedRequired >= calc.totalRequired;

      await adminSupabase
        .from("person_journeys")
        .update({
          progress_percent: calc.progressPercent,
          status: isCompleted ? "completed" : "active",
          completed_at: isCompleted ? (j.completed_at ?? nowIso) : null,
          last_progress_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", j.id);
    }
  } catch (err) {
    console.warn("[journey-admin-fallback] Aviso ao recalcular progresso:", err);
  }
}

async function archiveMilestonesSafely(
  adminSupabase: any,
  modelId: string,
  targetIds?: string[],
): Promise<void> {
  const all = await fetchModelMilestonesRaw(adminSupabase, modelId);
  const toArchive = all.filter(
    (m) =>
      !m.is_archived &&
      m.is_active !== false &&
      (!targetIds || targetIds.includes(m.id as string)),
  );
  if (toArchive.length === 0) return;

  const nowIso = new Date().toISOString();
  const maxPos = Math.max(0, ...all.map((m) => Number(m.position ?? 0)));

  for (let i = 0; i < toArchive.length; i += 1) {
    const m = toArchive[i];
    const modernUpdate = await adminSupabase
      .from("journey_milestones")
      .update({
        is_archived: true,
        is_active: false,
        archived_at: nowIso,
        position: 0,
        updated_at: nowIso,
      })
      .eq("id", m.id);

    if (modernUpdate.error && isLegacySchemaOrConstraintError(modernUpdate.error)) {
      await adminSupabase
        .from("journey_milestones")
        .update({
          is_active: false,
          position: maxPos + 5000 + i + 1,
          internal_key: `${m.internal_key}_arch_${String(m.id).slice(0, 6)}`,
          updated_at: nowIso,
        })
        .eq("id", m.id);
    }
  }
}

async function insertMilestonesResilient(
  adminSupabase: any,
  rows: Array<{
    journey_model_id: string;
    internal_key: string;
    display_name: string;
    description?: string | null;
    position: number;
    is_required: boolean;
    icon_name: string;
    color_hex: string;
    completion_type: JourneyMilestoneCompletionType;
    is_custom?: boolean;
    estimated_days?: number | null;
  }>,
) {
  const modernRows = rows.map((r) => ({
    journey_model_id: r.journey_model_id,
    internal_key: r.internal_key,
    display_name: r.display_name,
    description: r.description ?? null,
    position: r.position,
    is_required: r.is_required,
    is_active: true,
    is_archived: false,
    is_custom: Boolean(r.is_custom),
    completion_type: r.completion_type,
    estimated_days: r.estimated_days ?? null,
    icon_name: r.icon_name,
    color_hex: r.color_hex,
  }));

  const modernRes = await adminSupabase
    .from("journey_milestones")
    .insert(modernRows)
    .select("id");

  if (!modernRes.error) {
    return { error: null, data: modernRes.data };
  }

  if (!isLegacySchemaOrConstraintError(modernRes.error)) {
    return { error: modernRes.error, data: null };
  }

  const legacyRows = rows.map((r) => ({
    journey_model_id: r.journey_model_id,
    internal_key: r.internal_key,
    display_name: r.display_name,
    description: r.description ?? null,
    position: r.position,
    is_required: r.is_required,
    is_active: true,
  }));

  const legacyRes = await adminSupabase
    .from("journey_milestones")
    .insert(legacyRows)
    .select("id");

  if (!legacyRes.error) {
    return { error: null, data: legacyRes.data };
  }

  if (!isLegacySchemaOrConstraintError(legacyRes.error)) {
    return { error: legacyRes.error, data: null };
  }

  const minimalRows = rows.map((r) => ({
    journey_model_id: r.journey_model_id,
    internal_key: r.internal_key,
    display_name: r.display_name,
    description: r.description ?? null,
    position: r.position,
    is_active: true,
  }));

  const minimalRes = await adminSupabase
    .from("journey_milestones")
    .insert(minimalRows)
    .select("id");

  return { error: minimalRes.error, data: minimalRes.data };
}

export async function applyJourneyModelTemplateFallback(
  adminSupabase: any,
  churchId: string,
  templateKey: JourneyTemplateKey,
): Promise<{
  success: boolean;
  error?: string;
  data?: {
    success: true;
    template_applied: JourneyTemplateKey;
    model_id: string;
    new_version: number;
  };
}> {
  const model = await ensureActiveChurchJourneyModel(
    adminSupabase,
    churchId,
    templateKey === "paz_church"
      ? "Jornada Paz Church"
      : templateKey === "quadrangular"
        ? "Jornada Quadrangular"
        : "Jornada Meu Chamado",
  );

  const currentTerm = await getChurchSmallGroupTerm(adminSupabase, churchId);
  let resolvedTerm = currentTerm;
  if (templateKey === "paz_church") {
    resolvedTerm = "Life";
  } else if (templateKey === "padrao_nacional" && currentTerm.toLowerCase() === "life") {
    resolvedTerm = "Pequeno Grupo";
  } else if (templateKey === "quadrangular" && currentTerm.toLowerCase() === "life") {
    resolvedTerm = "Grupo Missionário";
  }

  try {
    await adminSupabase
      .from("churches")
      .update({ small_group_term: resolvedTerm })
      .eq("id", churchId);
  } catch {
    // Segue mesmo se small_group_term ainda não existir no banco
  }

  await archiveMilestonesSafely(adminSupabase, model.id);

  type TemplateMilestoneDef = {
    internal_key: string;
    display_name: string;
    position: number;
    is_required: boolean;
    icon_name: string;
    color_hex: string;
    completion_type: JourneyMilestoneCompletionType;
  };

  let templateMilestones: TemplateMilestoneDef[];
  let modelName = "Jornada Meu Chamado";

  if (templateKey === "paz_church") {
    modelName = "Jornada Paz Church";
    templateMilestones = [
      { internal_key: "visitante_culto", display_name: "Visitante no Culto", position: 1, is_required: true, icon_name: "user-plus", color_hex: "#0D9488", completion_type: "manual" },
      { internal_key: "participante_life", display_name: "Participante de Life", position: 2, is_required: true, icon_name: "users", color_hex: "#2563EB", completion_type: "manual" },
      { internal_key: "decisao_cristo", display_name: "Decisão por Cristo", position: 3, is_required: true, icon_name: "heart", color_hex: "#E11D48", completion_type: "manual" },
      { internal_key: "encontro_com_deus", display_name: "Encontro com Deus", position: 4, is_required: true, icon_name: "sun", color_hex: "#EA580C", completion_type: "manual" },
      { internal_key: "batismo_aguas", display_name: "Batismo nas Águas", position: 5, is_required: true, icon_name: "droplet", color_hex: "#0284C7", completion_type: "manual" },
      { internal_key: "escola_vida", display_name: "Escola da Vida", position: 6, is_required: true, icon_name: "book-open", color_hex: "#D97706", completion_type: "manual" },
      { internal_key: "descobrir_dons", display_name: "Teste de Dons Ministeriais", position: 7, is_required: true, icon_name: "sparkles", color_hex: "#9333EA", completion_type: "spiritual_gifts_test" },
      { internal_key: "lider_treinamento", display_name: "Líder em Treinamento", position: 8, is_required: true, icon_name: "shield-check", color_hex: "#7C3AED", completion_type: "manual" },
      { internal_key: "lider_life_ativo", display_name: "Líder de Life Ativo", position: 9, is_required: false, icon_name: "crown", color_hex: "#059669", completion_type: "manual" },
    ];
  } else if (templateKey === "quadrangular") {
    modelName = "Jornada Quadrangular";
    templateMilestones = [
      { internal_key: "visitante", display_name: "Visitante", position: 1, is_required: true, icon_name: "user-plus", color_hex: "#0D9488", completion_type: "manual" },
      { internal_key: "salvacao", display_name: "Jesus Salva (Decisão)", position: 2, is_required: true, icon_name: "cross", color_hex: "#DC2626", completion_type: "manual" },
      { internal_key: "batismo_aguas", display_name: "Batismo nas Águas", position: 3, is_required: true, icon_name: "droplet", color_hex: "#2563EB", completion_type: "manual" },
      { internal_key: "discipulado_crescimento", display_name: "Discipulado de Crescimento", position: 4, is_required: true, icon_name: "book-open", color_hex: "#D97706", completion_type: "manual" },
      { internal_key: "comunhao_pg", display_name: "Comunhão no Grupo Missionário", position: 5, is_required: true, icon_name: "users", color_hex: "#0D9488", completion_type: "manual" },
      { internal_key: "descobrir_dons", display_name: "Descobrir Dons Espirituais", position: 6, is_required: true, icon_name: "sparkles", color_hex: "#9333EA", completion_type: "spiritual_gifts_test" },
      { internal_key: "servico_cristao", display_name: "Serviço Cristão", position: 7, is_required: true, icon_name: "hand-metal", color_hex: "#059669", completion_type: "manual" },
      { internal_key: "instituto_teologico", display_name: "ITQ / Formação de Líderes", position: 8, is_required: false, icon_name: "graduation-cap", color_hex: "#4F46E5", completion_type: "manual" },
      { internal_key: "lideranca_ativa", display_name: "Liderança de Grupo / Departamento", position: 9, is_required: false, icon_name: "crown", color_hex: "#EA580C", completion_type: "manual" },
    ];
  } else {
    const cleanTerm = normalizeSmallGroupTerm(resolvedTerm);
    modelName = "Jornada Meu Chamado";
    templateMilestones = [
      { internal_key: "primeira_visita", display_name: "Primeira Visita", position: 1, is_required: true, icon_name: "user-plus", color_hex: "#0D9488", completion_type: "manual" },
      { internal_key: "novo_convertido", display_name: "Decisão por Jesus", position: 2, is_required: true, icon_name: "heart", color_hex: "#E11D48", completion_type: "manual" },
      { internal_key: "integrado_life", display_name: `Integração em ${cleanTerm}`, position: 3, is_required: true, icon_name: "users", color_hex: "#2563EB", completion_type: "manual" },
      { internal_key: "discipulado", display_name: "Discipulado Inicial", position: 4, is_required: true, icon_name: "book-open", color_hex: "#D97706", completion_type: "manual" },
      { internal_key: "batismo", display_name: "Batismo nas Águas", position: 5, is_required: true, icon_name: "droplet", color_hex: "#0284C7", completion_type: "manual" },
      { internal_key: "membro_oficial", display_name: "Membro Oficial", position: 6, is_required: true, icon_name: "award", color_hex: "#7C3AED", completion_type: "manual" },
      { internal_key: "descobrir_dons", display_name: "Descoberta de Dons", position: 7, is_required: true, icon_name: "sparkles", color_hex: "#9333EA", completion_type: "spiritual_gifts_test" },
      { internal_key: "voluntario", display_name: "Voluntariado Ministerial", position: 8, is_required: true, icon_name: "hand-metal", color_hex: "#059669", completion_type: "manual" },
      { internal_key: "escola_lideres", display_name: "Escola de Líderes", position: 9, is_required: false, icon_name: "graduation-cap", color_hex: "#4F46E5", completion_type: "manual" },
      { internal_key: "lider_life", display_name: `Liderança de ${cleanTerm}`, position: 10, is_required: false, icon_name: "crown", color_hex: "#EA580C", completion_type: "manual" },
    ];
  }

  const insertRes = await insertMilestonesResilient(
    adminSupabase,
    templateMilestones.map((m) => ({
      ...m,
      journey_model_id: model.id,
      is_custom: false,
    })),
  );

  if (insertRes.error) {
    return {
      success: false,
      error: `Não foi possível aplicar o modelo: ${insertRes.error.message}`,
    };
  }

  const newVersion = model.version + 1;
  await adminSupabase
    .from("journey_models")
    .update({
      name: modelName,
      version: newVersion,
      updated_at: new Date().toISOString(),
    })
    .eq("id", model.id);

  await recalculateChurchJourneysProgressFallback(adminSupabase, churchId, model.id);

  return {
    success: true,
    data: {
      success: true,
      template_applied: templateKey,
      model_id: model.id,
      new_version: newVersion,
    },
  };
}

export async function createChurchJourneyMilestoneFallback(
  adminSupabase: any,
  churchId: string,
  input: {
    displayName: string;
    description?: string | null;
    isRequired?: boolean;
    position?: number | null;
    internalKey?: string | null;
    iconName?: string | null;
    colorHex?: string | null;
    completionType?: JourneyMilestoneCompletionType;
    estimatedDays?: number | null;
  },
): Promise<{
  success: boolean;
  error?: string;
  data?: { milestone_id: string; position: number; internal_key: string };
}> {
  const model = await ensureActiveChurchJourneyModel(adminSupabase, churchId);
  const all = await fetchModelMilestonesRaw(adminSupabase, model.id);
  const active = all.filter((m) => !m.is_archived && m.is_active !== false);

  const completionType = input.completionType ?? "manual";
  let finalKey = input.internalKey?.trim()
    ? slugifyMilestoneKey(input.internalKey)
    : slugifyMilestoneKey(input.displayName);

  const isGifts = isSpiritualGiftsMilestone({
    internal_key: finalKey,
    completion_type: completionType,
  });

  if (
    isGifts &&
    active.some((m) =>
      isSpiritualGiftsMilestone({
        internal_key: m.internal_key,
        completion_type: m.completion_type,
      }),
    )
  ) {
    return {
      success: false,
      error: "A jornada já possui uma etapa ativa vinculada ao Teste de Dons.",
    };
  }

  if (all.some((m) => m.internal_key === finalKey)) {
    finalKey = `${finalKey}_${Math.random().toString(36).slice(2, 6)}`;
  }

  const maxActivePos = active.reduce(
    (max, m) => Math.max(max, Number(m.position ?? 0)),
    0,
  );
  const targetPos =
    input.position && input.position >= 1 && input.position <= maxActivePos + 1
      ? input.position
      : maxActivePos + 1;

  // Desloca etapas subsequentes com offset positivo para nunca violar índice único
  const toShift = active
    .filter((m) => Number(m.position ?? 0) >= targetPos)
    .sort((a, b) => Number(b.position ?? 0) - Number(a.position ?? 0));

  if (toShift.length > 0) {
    const offset = maxActivePos + 1000;
    for (const m of toShift) {
      await adminSupabase
        .from("journey_milestones")
        .update({ position: Number(m.position ?? 0) + offset })
        .eq("id", m.id);
    }
    for (const m of toShift) {
      await adminSupabase
        .from("journey_milestones")
        .update({ position: Number(m.position ?? 0) + 1 })
        .eq("id", m.id);
    }
  }

  const insertRes = await insertMilestonesResilient(adminSupabase, [
    {
      journey_model_id: model.id,
      internal_key: finalKey,
      display_name: input.displayName.trim(),
      description: input.description?.trim() || null,
      position: targetPos,
      is_required: input.isRequired ?? true,
      icon_name: input.iconName?.trim() || "check-circle",
      color_hex: input.colorHex?.trim() || "#0D9488",
      completion_type: completionType,
      is_custom: true,
      estimated_days: input.estimatedDays ?? null,
    },
  ]);

  if (insertRes.error || !insertRes.data?.[0]?.id) {
    return {
      success: false,
      error: insertRes.error?.message || "Não foi possível criar a etapa.",
    };
  }

  await adminSupabase
    .from("journey_models")
    .update({ version: model.version + 1, updated_at: new Date().toISOString() })
    .eq("id", model.id);

  if (input.isRequired !== false) {
    await recalculateChurchJourneysProgressFallback(adminSupabase, churchId, model.id);
  }

  return {
    success: true,
    data: {
      milestone_id: insertRes.data[0].id as string,
      position: targetPos,
      internal_key: finalKey,
    },
  };
}

export async function updateChurchJourneyMilestoneFallback(
  adminSupabase: any,
  churchId: string,
  input: {
    milestoneId: string;
    displayName?: string | null;
    description?: string | null;
    isRequired?: boolean | null;
    iconName?: string | null;
    colorHex?: string | null;
    estimatedDays?: number | null;
  },
): Promise<{ success: boolean; error?: string; data?: Record<string, unknown> }> {
  const model = await ensureActiveChurchJourneyModel(adminSupabase, churchId);
  const nowIso = new Date().toISOString();

  const modernPayload: Record<string, unknown> = { updated_at: nowIso };
  if (input.displayName) modernPayload.display_name = input.displayName.trim();
  if (input.description !== undefined) modernPayload.description = input.description;
  if (input.isRequired !== undefined && input.isRequired !== null) {
    modernPayload.is_required = input.isRequired;
  }
  if (input.iconName) modernPayload.icon_name = input.iconName;
  if (input.colorHex) modernPayload.color_hex = input.colorHex;
  if (input.estimatedDays !== undefined) modernPayload.estimated_days = input.estimatedDays;

  let res = await adminSupabase
    .from("journey_milestones")
    .update(modernPayload)
    .eq("id", input.milestoneId)
    .eq("journey_model_id", model.id);

  if (res.error && isLegacySchemaOrConstraintError(res.error)) {
    const legacyPayload: Record<string, unknown> = { updated_at: nowIso };
    if (input.displayName) legacyPayload.display_name = input.displayName.trim();
    if (input.description !== undefined) legacyPayload.description = input.description;
    if (input.isRequired !== undefined && input.isRequired !== null) {
      legacyPayload.is_required = input.isRequired;
    }
    res = await adminSupabase
      .from("journey_milestones")
      .update(legacyPayload)
      .eq("id", input.milestoneId)
      .eq("journey_model_id", model.id);
  }

  if (res.error) {
    return { success: false, error: res.error.message };
  }

  await recalculateChurchJourneysProgressFallback(adminSupabase, churchId, model.id);
  return { success: true, data: { updated: true, milestone_id: input.milestoneId } };
}

export async function reorderChurchJourneyMilestonesFallback(
  adminSupabase: any,
  churchId: string,
  modelId: string,
  milestoneIds: string[],
): Promise<{ success: boolean; error?: string; data?: Record<string, unknown> }> {
  const all = await fetchModelMilestonesRaw(adminSupabase, modelId);
  const offset = Math.max(0, ...all.map((m) => Number(m.position ?? 0))) + 10000;
  const nowIso = new Date().toISOString();

  for (let i = 0; i < milestoneIds.length; i += 1) {
    await adminSupabase
      .from("journey_milestones")
      .update({ position: offset + i + 1, updated_at: nowIso })
      .eq("id", milestoneIds[i])
      .eq("journey_model_id", modelId);
  }

  for (let i = 0; i < milestoneIds.length; i += 1) {
    const res = await adminSupabase
      .from("journey_milestones")
      .update({ position: i + 1, updated_at: nowIso })
      .eq("id", milestoneIds[i])
      .eq("journey_model_id", modelId);
    if (res.error) {
      return { success: false, error: res.error.message };
    }
  }

  await recalculateChurchJourneysProgressFallback(adminSupabase, churchId, modelId);
  return { success: true, data: { reordered: milestoneIds.length } };
}

export async function archiveChurchJourneyMilestoneFallback(
  adminSupabase: any,
  churchId: string,
  milestoneId: string,
): Promise<{ success: boolean; error?: string; data?: Record<string, unknown> }> {
  const model = await ensureActiveChurchJourneyModel(adminSupabase, churchId);
  await archiveMilestonesSafely(adminSupabase, model.id, [milestoneId]);

  const remaining = (await fetchModelMilestonesRaw(adminSupabase, model.id)).filter(
    (m) => !m.is_archived && m.is_active !== false,
  );
  if (remaining.length > 0) {
    await reorderChurchJourneyMilestonesFallback(
      adminSupabase,
      churchId,
      model.id,
      remaining.map((m) => m.id as string),
    );
  }

  return { success: true, data: { archived_milestone_id: milestoneId } };
}

export async function restoreChurchJourneyMilestoneFallback(
  adminSupabase: any,
  churchId: string,
  milestoneId: string,
): Promise<{ success: boolean; error?: string; data?: Record<string, unknown> }> {
  const model = await ensureActiveChurchJourneyModel(adminSupabase, churchId);
  const all = await fetchModelMilestonesRaw(adminSupabase, model.id);
  const active = all.filter((m) => !m.is_archived && m.is_active !== false);
  const nextPos = active.reduce((max, m) => Math.max(max, Number(m.position ?? 0)), 0) + 1;
  const nowIso = new Date().toISOString();

  let res = await adminSupabase
    .from("journey_milestones")
    .update({
      is_archived: false,
      is_active: true,
      archived_at: null,
      position: nextPos,
      updated_at: nowIso,
    })
    .eq("id", milestoneId)
    .eq("journey_model_id", model.id);

  if (res.error && isLegacySchemaOrConstraintError(res.error)) {
    res = await adminSupabase
      .from("journey_milestones")
      .update({
        is_active: true,
        position: nextPos,
        updated_at: nowIso,
      })
      .eq("id", milestoneId)
      .eq("journey_model_id", model.id);
  }

  if (res.error) {
    return { success: false, error: res.error.message };
  }

  await recalculateChurchJourneysProgressFallback(adminSupabase, churchId, model.id);
  return { success: true, data: { restored_milestone_id: milestoneId, new_position: nextPos } };
}
