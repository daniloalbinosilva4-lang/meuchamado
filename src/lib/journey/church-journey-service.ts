import type {
  JourneyModel,
  JourneyMilestone,
  JourneyMilestoneCompletionType,
  PersonJourney,
} from "@/types/journey";
import { projectBaptismMilestone, type JourneyTimelineMilestone } from "@/lib/journey-timeline";
import {
  normalizeSmallGroupTerm,
  resolveSmallGroupMilestoneName,
  SMALL_GROUP_TERM_FALLBACK,
} from "@/lib/small-group-term";

export interface ChurchJourneyStage {
  id: string;
  name: string;
  internalKey: string;
  status: "completed" | "current" | "pending" | "skipped" | "blocked";
  date: string;
  position: number;
  isRequired: boolean;
  isArchived: boolean;
  isCustom: boolean;
  completionType: JourneyMilestoneCompletionType;
  iconName: string | null;
  colorHex: string | null;
  estimatedDays: number | null;
}

export interface PersonJourneyDetail {
  journey: PersonJourney;
  model: JourneyModel | null;
  stages: ChurchJourneyStage[];
  currentMilestone: ChurchJourneyStage | null;
  totalRequired: number;
  completedRequired: number;
  optionalCount: number;
  archivedHistoricCount: number;
  progressPercent: number;
  progressFormatted: string;
  isConfigured: boolean;
  responsiblePersonId: string | null;
}

export interface ChurchDashboardJourneyMetrics {
  totalJourneys: number;
  activeJourneys: number;
  completedJourneys: number;
  averageProgress: number;
  progressFormatted: string;
  isConfigured: boolean;
  requiredMilestonesCount: number;
}

/**
 * Regra Crítica P0: Identifica se um marco corresponde ao Teste de Dons Espirituais.
 * Impede conclusão manual ou início fora do fluxo de teste oficial de 90 perguntas.
 */
export function isSpiritualGiftsMilestone(milestone: {
  internal_key?: string | null;
  completion_type?: string | null;
}): boolean {
  const key = milestone.internal_key?.trim().toLowerCase();
  if (
    key === "spiritual_gifts_test" ||
    key === "spiritual_gifts" ||
    key === "descobrir_dons"
  ) {
    return true;
  }
  return milestone.completion_type === "spiritual_gifts_test";
}

/**
 * Cálculo canônico de progresso de jornada.
 * - Considera apenas marcos ativos, não arquivados e obrigatórios no denominador.
 * - Etapas opcionais NÃO reduzem nem aumentam o denominador obrigatório.
 * - Se não houver marcos obrigatórios (totalRequired === 0), retorna 0.00% (jornada não configurada),
 *   evitando estritamente qualquer divisão por zero.
 */
export function calculateJourneyProgress(
  milestones: Array<{
    id: string;
    is_required?: boolean;
    is_active?: boolean;
    is_archived?: boolean;
  }>,
  completedMilestoneIds: Set<string> | string[],
): {
  progressPercent: number;
  progressFormatted: string;
  totalRequired: number;
  completedRequired: number;
  isConfigured: boolean;
} {
  const completedSet =
    completedMilestoneIds instanceof Set
      ? completedMilestoneIds
      : new Set(completedMilestoneIds);

  const activeRequired = milestones.filter(
    (m) =>
      m.is_active !== false &&
      m.is_archived !== true &&
      m.is_required !== false,
  );

  const totalRequired = activeRequired.length;

  if (totalRequired === 0) {
    return {
      progressPercent: 0,
      progressFormatted: "0,00%",
      totalRequired: 0,
      completedRequired: 0,
      isConfigured: false,
    };
  }

  const completedRequired = activeRequired.filter((m) =>
    completedSet.has(m.id),
  ).length;

  const rawPercent = Math.min(
    100,
    Math.max(0, (completedRequired / totalRequired) * 100),
  );
  const rounded = Math.round(rawPercent * 100) / 100;
  const formatted = Number.isInteger(rounded)
    ? `${rounded}%`
    : `${rounded.toFixed(2).replace(".", ",")}%`;

  return {
    progressPercent: rounded,
    progressFormatted: formatted,
    totalRequired,
    completedRequired,
    isConfigured: true,
  };
}

/**
 * Cálculo de métricas agregadas da jornada para o Dashboard da igreja ativa.
 * Blindado contra divisão por zero e com denominadores consistentes.
 */
export function calculateChurchDashboardJourneyMetrics(
  journeys: Array<{
    progress_percent?: number | string | null;
    status?: string | null;
  }>,
  requiredMilestonesCount: number,
): ChurchDashboardJourneyMetrics {
  const isConfigured = requiredMilestonesCount > 0;
  const totalJourneys = journeys.length;

  if (!isConfigured || totalJourneys === 0) {
    const completed = journeys.filter((j) => j.status === "completed").length;
    const active = journeys.filter(
      (j) => j.status === "active" || j.status === "not_started",
    ).length;
    return {
      totalJourneys,
      activeJourneys: active,
      completedJourneys: completed,
      averageProgress: 0,
      progressFormatted: "0,00%",
      isConfigured,
      requiredMilestonesCount,
    };
  }

  let sumProgress = 0;
  let activeCount = 0;
  let completedCount = 0;

  for (const j of journeys) {
    const val = Number(j.progress_percent ?? 0);
    sumProgress += isNaN(val) ? 0 : Math.max(0, Math.min(100, val));
    if (j.status === "completed") {
      completedCount++;
    } else if (j.status === "active" || j.status === "not_started") {
      activeCount++;
    }
  }

  const avg = Math.min(100, Math.max(0, sumProgress / totalJourneys));
  const rounded = Math.round(avg * 100) / 100;
  const formatted = Number.isInteger(rounded)
    ? `${rounded}%`
    : `${rounded.toFixed(2).replace(".", ",")}%`;

  return {
    totalJourneys,
    activeJourneys: activeCount,
    completedJourneys: completedCount,
    averageProgress: rounded,
    progressFormatted: formatted,
    isConfigured: true,
    requiredMilestonesCount,
  };
}

/**
 * Helper para verificar se um erro do banco indica ausência de coluna
 * (migração 202611080001 ainda não aplicada remotamente).
 */
function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: string; message?: string; details?: string };
  if (err.code === "42703" || err.code === "PGRST204") return true;
  const msg = (err.message || "").toLowerCase();
  const details = (err.details || "").toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the") ||
    details.includes("does not exist") ||
    (msg.includes("column") && msg.includes("is_archived"))
  );
}

/**
 * Consulta o modelo de jornada ativo padrão da igreja.
 * Isolamento multi-tenant estrito por church_id.
 */
export async function getChurchActiveJourneyModel(
  supabase: any,
  churchId: string,
): Promise<JourneyModel | null> {
  if (!churchId) return null;

  try {
    const { data: defaultModel, error } = await supabase
      .from("journey_models")
      .select("*")
      .eq("church_id", churchId)
      .eq("status", "active")
      .eq("is_default", true)
      .maybeSingle();

    if (!error && defaultModel) {
      return defaultModel as JourneyModel;
    }

    // Fallback: se não houver modelo marcado como is_default, busca qualquer modelo ativo da igreja
    const { data: anyActiveModel, error: anyError } = await supabase
      .from("journey_models")
      .select("*")
      .eq("church_id", churchId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!anyError && anyActiveModel) {
      return anyActiveModel as JourneyModel;
    }

    return null;
  } catch (err) {
    if (isMissingColumnError(err)) {
      return null;
    }
    throw err;
  }
}

/**
 * Consulta segura ao termo configurado de pequeno grupo da igreja.
 */
export async function getChurchSmallGroupTerm(
  supabase: any,
  churchId: string,
): Promise<string> {
  if (!supabase || typeof supabase.from !== "function" || !churchId) {
    return SMALL_GROUP_TERM_FALLBACK;
  }

  try {
    const { data, error } = await supabase
      .from("churches")
      .select("small_group_term")
      .eq("id", churchId)
      .maybeSingle();

    if (!error && data && typeof (data as { small_group_term?: unknown }).small_group_term === "string") {
      return normalizeSmallGroupTerm((data as { small_group_term: string }).small_group_term);
    }
  } catch {
    // Fallback gracioso em mocks ou ambiente sem a coluna small_group_term
  }

  return SMALL_GROUP_TERM_FALLBACK;
}

/**
 * Consulta os marcos da igreja ativa com suporte resiliente a schema moderno e legado.
 * Preserva compatibilidade estrita caso colunas de personalização ainda não existam no banco.
 */
export async function getChurchJourneyMilestones(
  supabase: any,
  churchId: string,
  options?: {
    modelId?: string;
    modelName?: string | null;
    smallGroupTerm?: string | null;
    includeArchived?: boolean;
  },
): Promise<JourneyMilestone[]> {
  if (!churchId) return [];

  let modelId = options?.modelId;
  let modelName = options?.modelName ?? null;
  if (!modelId) {
    const model = await getChurchActiveJourneyModel(supabase, churchId);
    if (!model) return [];
    modelId = model.id;
    modelName = model.name;
  } else if (modelName === null && typeof supabase?.from === "function") {
    try {
      const { data: modelRow } = await supabase
        .from("journey_models")
        .select("name")
        .eq("id", modelId)
        .maybeSingle();
      modelName = (modelRow as { name?: string | null } | null)?.name ?? null;
    } catch {
      modelName = null;
    }
  }

  const smallGroupTerm =
    options?.smallGroupTerm !== undefined
      ? normalizeSmallGroupTerm(options.smallGroupTerm)
      : await getChurchSmallGroupTerm(supabase, churchId);

  const includeArchived = options?.includeArchived ?? false;
  let resolvedRows: JourneyMilestone[] | null = null;

  // Tentativa 1: Schema moderno com todas as colunas do Pacote 75.73.2
  try {
    let query = supabase
      .from("journey_milestones")
      .select(
        "id, journey_model_id, internal_key, display_name, description, position, icon_name, color_hex, is_required, is_active, is_archived, is_custom, completion_type, estimated_days, archived_at, created_at, updated_at",
      )
      .eq("journey_model_id", modelId);

    if (!includeArchived) {
      query = query.eq("is_archived", false);
    }

    const { data, error } = await query.order("position", { ascending: true });

    if (!error && Array.isArray(data)) {
      resolvedRows = data as JourneyMilestone[];
    } else if (error && !isMissingColumnError(error)) {
      console.error("Erro ao consultar journey_milestones (moderno):", error);
      throw error;
    }
  } catch (err) {
    if (!isMissingColumnError(err)) {
      throw err;
    }
  }

  if (resolvedRows === null) {
    // Tentativa 2 (Fallback gracioso): Schema legado
    const { data: legacyData, error: legacyError } = await supabase
      .from("journey_milestones")
      .select(
        "id, journey_model_id, internal_key, display_name, description, position, is_active, created_at, updated_at",
      )
      .eq("journey_model_id", modelId)
      .order("position", { ascending: true });

    if (legacyError) {
      console.error("Erro ao consultar journey_milestones (legado):", legacyError);
      throw legacyError;
    }

    if (!Array.isArray(legacyData)) {
      return [];
    }

    resolvedRows = legacyData.map((row: any) => ({
      id: row.id,
      journey_model_id: row.journey_model_id,
      internal_key: row.internal_key,
      display_name: row.display_name,
      description: row.description ?? null,
      position: row.position ?? 0,
      icon_name: null,
      color_hex: null,
      is_required: true,
      is_active: Boolean(row.is_active),
      is_archived: false,
      is_custom: false,
      completion_type: isSpiritualGiftsMilestone({ internal_key: row.internal_key })
        ? "spiritual_gifts_test"
        : "manual",
      estimated_days: null,
      archived_at: null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })) as JourneyMilestone[];
  }

  return resolvedRows.map((milestone) => ({
    ...milestone,
    display_name: resolveSmallGroupMilestoneName(
      milestone,
      smallGroupTerm,
      modelName,
    ),
  }));
}

/**
 * Consulta a jornada de uma pessoa com etapas dinâmicas, histórico completo e proteção de dados.
 * Utilizado pelo Perfil 360° para visualização precisa e sem perdas históricas.
 */
export async function getPersonJourneyWithMilestones(
  supabase: any,
  churchId: string,
  personId: string,
): Promise<PersonJourneyDetail | null> {
  if (!churchId || !personId) return null;

  // 1. Buscar a jornada da pessoa
  const { data: journey, error: journeyError } = await supabase
    .from("person_journeys")
    .select(
      "id, person_id, church_id, journey_model_id, current_milestone_id, responsible_person_id, status, progress_percent, last_progress_at, started_at, completed_at, created_at, updated_at",
    )
    .eq("church_id", churchId)
    .eq("person_id", personId)
    .in("status", ["not_started", "active", "paused", "completed"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (journeyError) {
    console.error("Erro ao consultar person_journeys:", journeyError);
    throw journeyError;
  }

  if (!journey) {
    return null;
  }

  // 2. Buscar o modelo de jornada da jornada da pessoa e a nomenclatura da igreja
  const [{ data: model }, smallGroupTerm] = await Promise.all([
    supabase
      .from("journey_models")
      .select("*")
      .eq("id", journey.journey_model_id)
      .maybeSingle(),
    getChurchSmallGroupTerm(supabase, churchId),
  ]);

  // 3. Buscar todos os marcos do modelo (incluindo arquivados para preservar conclusões históricas)
  const allModelMilestones = await getChurchJourneyMilestones(supabase, churchId, {
    modelId: journey.journey_model_id,
    modelName: (model as JourneyModel | null)?.name ?? null,
    smallGroupTerm,
    includeArchived: true,
  });

  // 4. Buscar os estados individuais da pessoa na jornada
  const { data: personMilestoneStates, error: statesError } = await supabase
    .from("person_journey_milestones")
    .select("id, milestone_id, status, started_at, completed_at, completed_by, completion_source, notes")
    .eq("person_journey_id", journey.id);

  if (statesError) {
    console.error("Erro ao consultar person_journey_milestones:", statesError);
    throw statesError;
  }

  const stateByMilestoneId = new Map<string, any>();
  const completedMilestoneIds = new Set<string>();

  (personMilestoneStates ?? []).forEach((state: any) => {
    stateByMilestoneId.set(state.milestone_id, state);
    if (state.status === "completed") {
      completedMilestoneIds.add(state.milestone_id);
    }
  });

  // 5. Separar marcos ativos da trilha atual vs marcos arquivados que a pessoa já completou no passado
  const activeMilestones = allModelMilestones.filter((m) => !m.is_archived && m.is_active);
  const archivedCompletedMilestones = allModelMilestones.filter(
    (m) => m.is_archived && completedMilestoneIds.has(m.id),
  );

  // 6. Compatibilidade de projeção do Batismo em modelos legados
  let baptismMilestoneForDisplay: JourneyTimelineMilestone | null = null;
  if (!activeMilestones.some((m) => m.internal_key === "baptism")) {
    const { data: defaultModel } = await supabase
      .from("journey_models")
      .select("id")
      .eq("church_id", churchId)
      .eq("status", "active")
      .eq("is_default", true)
      .neq("id", journey.journey_model_id)
      .maybeSingle();

    if (defaultModel) {
      const defaultMilestones = await getChurchJourneyMilestones(supabase, churchId, {
        modelId: defaultModel.id,
        includeArchived: false,
      });
      const baptism = defaultMilestones.find(
        (m) => m.internal_key === "baptism" && m.is_active,
      );
      if (baptism) {
        baptismMilestoneForDisplay = {
          id: baptism.id,
          displayName: baptism.display_name,
          internalKey: baptism.internal_key,
          isActive: baptism.is_active,
          position: baptism.position,
        };
      }
    }
  }

  const timelineMilestones: JourneyTimelineMilestone[] = activeMilestones.map((m) => ({
    id: m.id,
    displayName: m.display_name,
    internalKey: m.internal_key,
    isActive: m.is_active,
    position: m.position,
  }));

  const projectedMilestones = projectBaptismMilestone(
    timelineMilestones,
    baptismMilestoneForDisplay,
  );

  // Mapear cada marco ativo para ChurchJourneyStage
  const activeStages: ChurchJourneyStage[] = projectedMilestones.map((pm) => {
    const originalMilestone = allModelMilestones.find((m) => m.id === pm.id);
    const state = stateByMilestoneId.get(pm.id);

    let stageStatus: "completed" | "current" | "pending" | "skipped" | "blocked" =
      "pending";
    if (state?.status === "completed") {
      stageStatus = "completed";
    } else if (state?.status === "in_progress") {
      stageStatus = "current";
    } else if (state?.status === "skipped") {
      stageStatus = "skipped";
    } else if (state?.status === "blocked") {
      stageStatus = "blocked";
    }

    let dateText = "Ainda não iniciado";
    if (stageStatus === "completed") {
      dateText = state?.completed_at
        ? new Intl.DateTimeFormat("pt-BR", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          }).format(new Date(state.completed_at))
        : "Concluído";
    } else if (stageStatus === "current") {
      dateText = "Em andamento";
    }

    const completionType =
      originalMilestone?.completion_type ??
      (isSpiritualGiftsMilestone({ internal_key: pm.internalKey })
        ? "spiritual_gifts_test"
        : "manual");

    return {
      id: pm.id,
      name: pm.displayName,
      internalKey: pm.internalKey,
      status: stageStatus,
      date: dateText,
      position: pm.position,
      isRequired: originalMilestone?.is_required ?? true,
      isArchived: false,
      isCustom: originalMilestone?.is_custom ?? false,
      completionType,
      iconName: originalMilestone?.icon_name ?? null,
      colorHex: originalMilestone?.color_hex ?? null,
      estimatedDays: originalMilestone?.estimated_days ?? null,
    };
  });

  // Mapear marcos arquivados que foram concluídos para preservação histórica no histórico/perfil
  const archivedStages: ChurchJourneyStage[] = archivedCompletedMilestones.map((am) => {
    const state = stateByMilestoneId.get(am.id);
    const dateText = state?.completed_at
      ? new Intl.DateTimeFormat("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        }).format(new Date(state.completed_at))
      : "Concluído (Histórico)";

    return {
      id: am.id,
      name: am.display_name,
      internalKey: am.internal_key,
      status: "completed",
      date: dateText,
      position: am.position,
      isRequired: am.is_required,
      isArchived: true,
      isCustom: am.is_custom,
      completionType: am.completion_type,
      iconName: am.icon_name,
      colorHex: am.color_hex,
      estimatedDays: am.estimated_days,
    };
  });

  const allStages = [...activeStages, ...archivedStages];

  // 7. Cálculo dinâmico do progresso
  const progressCalc = calculateJourneyProgress(activeMilestones, completedMilestoneIds);

  // Identificar marco atual
  const currentMilestone =
    allStages.find((s) => s.id === journey.current_milestone_id) ?? null;

  return {
    journey: journey as PersonJourney,
    model: (model as JourneyModel) ?? null,
    stages: allStages,
    currentMilestone,
    totalRequired: progressCalc.totalRequired,
    completedRequired: progressCalc.completedRequired,
    optionalCount: activeMilestones.filter((m) => !m.is_required).length,
    archivedHistoricCount: archivedStages.length,
    progressPercent: progressCalc.progressPercent,
    progressFormatted: progressCalc.progressFormatted,
    isConfigured: progressCalc.isConfigured,
    responsiblePersonId: journey.responsible_person_id,
  };
}
