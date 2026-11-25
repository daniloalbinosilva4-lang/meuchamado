import { revalidatePath } from "next/cache";
import {
  calculateJourneyProgress,
  getChurchJourneyMilestones,
  isSpiritualGiftsMilestone,
} from "@/lib/journey/church-journey-service";
import { ensureJourneyEventTypeId } from "@/lib/journey/independent-milestone-lifecycle";

export type SyncSpiritualGiftsJourneyResult = {
  synced: boolean;
  reason?:
    | "missing_context"
    | "result_not_found"
    | "no_journey"
    | "no_gifts_milestone"
    | "db_error";
  personJourneyId?: string;
  completedMilestoneIds: string[];
  completedMilestoneNames: string[];
  progressPercent?: number;
  journeyCompleted?: boolean;
};

/**
 * Conclui automaticamente todos os marcos vinculados ao Teste de Dons Espirituais
 * (incluindo "Descoberta do Chamado" / spiritual_gifts_test / descobrir_dons)
 * após a finalização oficial do questionário de 90 perguntas.
 *
 * Funciona independentemente do status atual da etapa (not_started/pending ou in_progress),
 * atualiza person_journeys (status, current_milestone_id, progress_percent), registra evento
 * em journey_events e conclui próximos passos abertos vinculados ao teste.
 */
type MilestoneStateRow = {
  id: string;
  milestone_id: string;
  status: string;
  started_at?: string | null;
  completed_at?: string | null;
  notes?: string | null;
  metadata?: unknown;
};

type PersonJourneyRow = {
  id: string;
  person_id: string;
  church_id: string;
  journey_model_id: string;
  current_milestone_id?: string | null;
  status: string;
  started_at?: string | null;
};

type OpenNextStepRow = {
  id: string;
  milestone_id?: string | null;
  action_key?: string | null;
  metadata?: unknown;
};

type AdminClientLike = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
  rpc?: (
    name: string,
    params: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
};

export async function syncSpiritualGiftsMilestonesAfterOfficialTest(params: {
  adminClient: unknown;
  personId: string;
  resultId: string;
  churchId?: string | null;
  revalidate?: (path: string) => void;
}): Promise<SyncSpiritualGiftsJourneyResult> {
  const { personId, resultId } = params;
  const adminClient = params.adminClient as AdminClientLike | null | undefined;

  if (!adminClient || typeof adminClient.from !== "function" || !personId || !resultId) {
    return {
      synced: false,
      reason: "missing_context",
      completedMilestoneIds: [],
      completedMilestoneNames: [],
    };
  }

  // 1. Confirma evidência real do resultado persistido e resolve church_id
  let resolvedChurchId = params.churchId ?? null;
  let verifiedCompletedAt: string | null = null;

  const { data: resultRow, error: resultError } = await adminClient
    .from("results")
    .select("id, person_id, church_id, created_at")
    .eq("id", resultId)
    .eq("person_id", personId)
    .maybeSingle();

  if (resultError || !resultRow) {
    return {
      synced: false,
      reason: "result_not_found",
      completedMilestoneIds: [],
      completedMilestoneNames: [],
    };
  }

  resolvedChurchId = resolvedChurchId ?? (resultRow.church_id as string | null) ?? null;
  verifiedCompletedAt = (resultRow.created_at as string | null) ?? null;

  if (!resolvedChurchId) {
    const { data: personRow } = await adminClient
      .from("people")
      .select("church_id")
      .eq("id", personId)
      .maybeSingle();
    resolvedChurchId = (personRow?.church_id as string | null) ?? null;
  }

  if (!resolvedChurchId) {
    return {
      synced: false,
      reason: "missing_context",
      completedMilestoneIds: [],
      completedMilestoneNames: [],
    };
  }

  // 2. Tenta a RPC oficial primeiro (melhor-esforço; abaixo garantimos paridade com todos os marcos P0)
  if (typeof adminClient.rpc === "function") {
    try {
      await adminClient.rpc("sync_spiritual_gifts_journey_milestone", {
        target_person_id: personId,
        target_church_id: resolvedChurchId,
        target_result_id: resultId,
      });
    } catch {
      // Fallback determinístico abaixo garante conclusão completa mesmo se a RPC antiga ainda estiver em produção
    }
  }

  // 3. Localiza a jornada da pessoa nesta igreja (not_started, active ou paused)
  const { data: journeys, error: journeyError } = await adminClient
    .from("person_journeys")
    .select("id, person_id, church_id, journey_model_id, current_milestone_id, status, started_at")
    .eq("person_id", personId)
    .eq("church_id", resolvedChurchId)
    .in("status", ["not_started", "active", "paused"])
    .order("updated_at", { ascending: false })
    .limit(5);

  if (journeyError) {
    console.error("[sync-spiritual-gifts] Erro ao consultar person_journeys:", journeyError);
    return {
      synced: false,
      reason: "db_error",
      completedMilestoneIds: [],
      completedMilestoneNames: [],
    };
  }

  const journeyList = Array.isArray(journeys) ? (journeys as PersonJourneyRow[]) : [];
  const activeJourney =
    journeyList.find((j) => j.status === "active") ?? journeyList[0] ?? null;

  if (!activeJourney) {
    return {
      synced: false,
      reason: "no_journey",
      completedMilestoneIds: [],
      completedMilestoneNames: [],
    };
  }

  // 4. Carrega marcos ativos do modelo e identifica todos os marcos P0 (Teste de Dons / Descoberta do Chamado)
  const activeMilestones = await getChurchJourneyMilestones(
    adminClient,
    resolvedChurchId,
    {
      modelId: activeJourney.journey_model_id,
      includeArchived: false,
    },
  );

  const giftsMilestones = activeMilestones.filter((m) =>
    isSpiritualGiftsMilestone(m),
  );

  if (giftsMilestones.length === 0) {
    return {
      synced: false,
      reason: "no_gifts_milestone",
      personJourneyId: activeJourney.id,
      completedMilestoneIds: [],
      completedMilestoneNames: [],
    };
  }

  // 5. Carrega estados atuais dos marcos da jornada
  const { data: existingStates, error: statesError } = await adminClient
    .from("person_journey_milestones")
    .select("id, milestone_id, status, started_at, completed_at, notes, metadata")
    .eq("person_journey_id", activeJourney.id);

  if (statesError) {
    console.error("[sync-spiritual-gifts] Erro ao consultar person_journey_milestones:", statesError);
    return {
      synced: false,
      reason: "db_error",
      personJourneyId: activeJourney.id,
      completedMilestoneIds: [],
      completedMilestoneNames: [],
    };
  }

  const states = Array.isArray(existingStates) ? (existingStates as MilestoneStateRow[]) : [];
  const stateByMilestoneId = new Map<string, MilestoneStateRow>(
    states.map((s) => [s.milestone_id, s]),
  );

  const nowIso = new Date().toISOString();
  const effectiveCompletedAt = verifiedCompletedAt ?? nowIso;
  const newlyCompletedIds: string[] = [];
  const newlyCompletedNames: string[] = [];

  for (const milestone of giftsMilestones) {
    const existing = stateByMilestoneId.get(milestone.id);
    const alreadyCompleted = existing?.status === "completed";

    if (!alreadyCompleted) {
      newlyCompletedIds.push(milestone.id);
      newlyCompletedNames.push(milestone.display_name);
    }

    const baseMetadata =
      existing?.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
        ? existing.metadata
        : {};

    if (existing) {
      const { error: updateError } = await adminClient
        .from("person_journey_milestones")
        .update({
          status: "completed",
          started_at: existing.started_at ?? effectiveCompletedAt,
          completed_at: existing.completed_at ?? effectiveCompletedAt,
          completion_source: "module",
          notes: existing.notes
            ? String(existing.notes).includes("Teste de Dons")
              ? existing.notes
              : `${existing.notes} [Concluído automaticamente pelo Teste de Dons Espirituais]`
            : "Concluído automaticamente pelo fluxo oficial do Teste de Dons Espirituais.",
          metadata: {
            ...baseMetadata,
            auto_completed: true,
            source: "official_spiritual_gifts_test",
            result_id: resultId,
            completed_at: effectiveCompletedAt,
          },
          updated_at: nowIso,
        })
        .eq("id", existing.id);

      if (updateError) {
        console.error("[sync-spiritual-gifts] Erro ao atualizar marco:", updateError);
        return {
          synced: false,
          reason: "db_error",
          personJourneyId: activeJourney.id,
          completedMilestoneIds: newlyCompletedIds,
          completedMilestoneNames: newlyCompletedNames,
        };
      }
    } else {
      const { error: insertError } = await adminClient
        .from("person_journey_milestones")
        .insert({
          person_journey_id: activeJourney.id,
          milestone_id: milestone.id,
          status: "completed",
          started_at: effectiveCompletedAt,
          completed_at: effectiveCompletedAt,
          completion_source: "module",
          notes: "Concluído automaticamente pelo fluxo oficial do Teste de Dons Espirituais.",
          metadata: {
            auto_completed: true,
            source: "official_spiritual_gifts_test",
            result_id: resultId,
            completed_at: effectiveCompletedAt,
          },
          updated_at: nowIso,
        });

      if (insertError) {
        console.error("[sync-spiritual-gifts] Erro ao inserir marco concluído:", insertError);
        return {
          synced: false,
          reason: "db_error",
          personJourneyId: activeJourney.id,
          completedMilestoneIds: newlyCompletedIds,
          completedMilestoneNames: newlyCompletedNames,
        };
      }
    }
  }

  // 6. Recalcula progresso canônico e atualiza person_journeys
  const completedIds = new Set<string>(
    states
      .filter((s) => s.status === "completed")
      .map((s) => s.milestone_id),
  );
  for (const m of giftsMilestones) {
    completedIds.add(m.id);
  }

  const progress = calculateJourneyProgress(activeMilestones, completedIds);
  const journeyCompleted =
    progress.isConfigured &&
    progress.totalRequired > 0 &&
    progress.completedRequired >= progress.totalRequired;

  const giftsMilestoneIdSet = new Set(giftsMilestones.map((m) => m.id));
  const sortedActive = [...activeMilestones].sort(
    (a, b) => (a.position ?? 0) - (b.position ?? 0),
  );

  let nextCurrentMilestoneId: string | null = activeJourney.current_milestone_id ?? null;
  if (journeyCompleted) {
    nextCurrentMilestoneId = null;
  } else if (!nextCurrentMilestoneId || giftsMilestoneIdSet.has(nextCurrentMilestoneId)) {
    const existingInProgressManual = sortedActive.find((m) => {
      const st = stateByMilestoneId.get(m.id);
      return st?.status === "in_progress" && !completedIds.has(m.id) && !isSpiritualGiftsMilestone(m);
    });
    const nextManual =
      existingInProgressManual ??
      sortedActive.find((m) => !completedIds.has(m.id) && !isSpiritualGiftsMilestone(m)) ??
      null;
    nextCurrentMilestoneId = nextManual?.id ?? null;
  }

  const { error: updateJourneyError } = await adminClient
    .from("person_journeys")
    .update({
      status: journeyCompleted ? "completed" : "active",
      started_at: activeJourney.started_at ?? effectiveCompletedAt,
      completed_at: journeyCompleted ? nowIso : null,
      current_milestone_id: nextCurrentMilestoneId,
      progress_percent: progress.progressPercent,
      last_progress_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", activeJourney.id);

  if (updateJourneyError) {
    console.error("[sync-spiritual-gifts] Erro ao atualizar person_journeys:", updateJourneyError);
    return {
      synced: false,
      reason: "db_error",
      personJourneyId: activeJourney.id,
      completedMilestoneIds: giftsMilestones.map((m) => m.id),
      completedMilestoneNames: giftsMilestones.map((m) => m.display_name),
    };
  }

  // 7. Registra evento de conclusão automática na timeline (melhor-esforço)
  if (newlyCompletedIds.length > 0) {
    const eventTypeId = await ensureJourneyEventTypeId(
      adminClient,
      "journey_milestone_completed",
      "Etapa da Jornada Concluída",
      "Etapa ministerial concluída automaticamente pelo Teste de Dons Espirituais.",
    );

    if (eventTypeId) {
      try {
        await adminClient.from("journey_events").insert({
          church_id: resolvedChurchId,
          person_id: personId,
          person_journey_id: activeJourney.id,
          event_type_id: eventTypeId,
          title:
            newlyCompletedNames.length === 1
              ? `Etapa concluída automaticamente: ${newlyCompletedNames[0]}`
              : `Etapas concluídas automaticamente via Teste de Dons`,
          description:
            "Conclusão automática após finalização oficial do Teste de Dons Espirituais (90 respostas válidas).",
          origin: "assessments",
          source_table: "person_journey_milestones",
          source_record_id: `${activeJourney.id}:${resultId}`,
          visibility: "person",
          status: "valid",
          occurred_at: effectiveCompletedAt,
          metadata: {
            assessment: "spiritual_gifts",
            auto_completed: true,
            completion_source: "module",
            result_id: resultId,
            completed_milestone_ids: newlyCompletedIds,
            completed_milestone_names: newlyCompletedNames,
            progress_percent: progress.progressPercent,
            journey_completed: journeyCompleted,
          },
        });
      } catch {
        // Evento de auditoria complementar é melhor-esforço após atualização do estado
      }
    }
  }

  // 8. Conclui automaticamente próximos passos abertos vinculados ao Teste de Dons
  try {
    const { data: openSteps } = await adminClient
      .from("next_steps")
      .select("id, milestone_id, action_key, metadata")
      .eq("church_id", resolvedChurchId)
      .eq("person_id", personId)
      .in("status", ["pending", "in_progress"]);

    const stepsToComplete = (
      Array.isArray(openSteps) ? (openSteps as OpenNextStepRow[]) : []
    ).filter((step) => {
      if (step.milestone_id && giftsMilestoneIdSet.has(step.milestone_id)) {
        return true;
      }
      return isSpiritualGiftsMilestone({ internal_key: step.action_key });
    });

    for (const step of stepsToComplete) {
      const stepMeta =
        step.metadata && typeof step.metadata === "object" && !Array.isArray(step.metadata)
          ? step.metadata
          : {};
      await adminClient
        .from("next_steps")
        .update({
          status: "completed",
          completed_at: nowIso,
          metadata: {
            ...stepMeta,
            auto_completed_by: "spiritual_gifts_test",
            result_id: resultId,
          },
          updated_at: nowIso,
        })
        .eq("id", step.id);
    }
  } catch {
    // Melhor-esforço para ações abertas vinculadas
  }

  try {
    const revalidate = params.revalidate ?? revalidatePath;
    revalidate("/central-pastoral");
    revalidate("/pessoas");
    revalidate(`/pessoas/${personId}`);
    revalidate("/painel");
  } catch {
    // Ignorado fora do runtime Next
  }

  return {
    synced: true,
    personJourneyId: activeJourney.id,
    completedMilestoneIds: giftsMilestones.map((m) => m.id),
    completedMilestoneNames: giftsMilestones.map((m) => m.display_name),
    progressPercent: progress.progressPercent,
    journeyCompleted,
  };
}
