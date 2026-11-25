import {
  calculateJourneyProgress,
  getChurchJourneyMilestones,
  isSpiritualGiftsMilestone,
} from "@/lib/journey/church-journey-service";

export const ALLOWED_MILESTONE_MANAGER_ROLES = [
  "owner",
  "administrator",
  "pastor",
  "leader",
  "cell_leader",
  "discipler",
] as const;

type DatabaseErrorLike = {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
};

type LifecycleFailure = {
  ok: false;
  status: number;
  message: string;
  errorCode?: string;
  errorDetail?: string;
};

function buildLifecycleDbFailure(
  prefix: string,
  operation: string,
  error: DatabaseErrorLike | null | undefined,
): LifecycleFailure {
  const rawMessage =
    typeof error?.message === "string" ? error.message.trim() : "";
  const code = typeof error?.code === "string" ? error.code.trim() : "";
  const details =
    typeof error?.details === "string" ? error.details.trim() : "";
  const hint = typeof error?.hint === "string" ? error.hint.trim() : "";

  console.error(`[journey/lifecycle] Falha em ${operation}:`, {
    code: code || null,
    message: rawMessage || null,
    details: details || null,
    hint: hint || null,
  });

  const detailParts = [
    code ? `[${code}]` : "",
    rawMessage || `erro desconhecido em ${operation}`,
    details && !rawMessage.includes(details) ? details : "",
  ].filter(Boolean);
  const errorDetail = detailParts.join(" ").slice(0, 300);

  return {
    ok: false,
    status: 500,
    message: `${prefix} (${errorDetail}).`,
    ...(code ? { errorCode: code } : {}),
    errorDetail,
  };
}

type StartSuccess = {
  ok: true;
  personJourneyId: string;
  personId: string;
  churchId: string;
  startedMilestoneId: string;
  startedMilestoneName: string;
  milestoneStatus: "in_progress";
  progressPercent: number;
};

type CompleteSuccess = {
  ok: true;
  personJourneyId: string;
  personId: string;
  churchId: string;
  completedMilestoneId: string;
  completedMilestoneName: string;
  nextMilestoneId: string | null;
  nextMilestoneName: string | null;
  progressPercent: number;
  journeyCompleted: boolean;
};

function isAllowedRole(role: string): boolean {
  return (ALLOWED_MILESTONE_MANAGER_ROLES as readonly string[]).includes(role);
}

export async function ensureJourneyEventTypeId(
  adminClient: any,
  internalKey: string,
  displayName: string,
  description: string,
): Promise<string | null> {
  if (!adminClient || typeof adminClient.from !== "function") return null;

  try {
    const { data: existing } = await adminClient
      .from("journey_event_types")
      .select("id")
      .eq("internal_key", internalKey)
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      return existing.id as string;
    }

    const { data: created } = await adminClient
      .from("journey_event_types")
      .insert({
        church_id: null,
        internal_key: internalKey,
        display_name: displayName,
        description,
        category: "journey",
        is_system: true,
        is_active: true,
      })
      .select("id")
      .maybeSingle();

    return (created?.id as string | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function resolveActorPersonId(
  adminClient: any,
  authUserId: string | undefined,
  churchId: string,
): Promise<string | null> {
  if (!adminClient || typeof adminClient.from !== "function" || !authUserId) {
    return null;
  }

  try {
    const { data: membership } = await adminClient
      .from("church_memberships")
      .select("person_id")
      .eq("auth_user_id", authUserId)
      .eq("church_id", churchId)
      .eq("status", "active")
      .maybeSingle();

    const candidatePersonId = membership?.person_id as string | undefined;
    if (!candidatePersonId) return null;

    const { data: personRow } = await adminClient
      .from("people")
      .select("id")
      .eq("id", candidatePersonId)
      .eq("church_id", churchId)
      .maybeSingle();

    return (personRow?.id as string | undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * Inicia uma etapa da jornada diretamente via servidor (usado quando a RPC
 * start_journey_milestone ainda não foi aplicada no banco ou diverge no legado).
 */
export async function startMilestoneServerFallback(params: {
  churchId: string;
  authUserId?: string;
  role: string;
  personJourneyId: string;
  milestoneId: string;
  adminClient: any;
}): Promise<StartSuccess | LifecycleFailure> {
  const { churchId, authUserId, role, personJourneyId, milestoneId, adminClient } =
    params;

  if (!isAllowedRole(role)) {
    return {
      ok: false,
      status: 403,
      message: "Você não possui permissão para iniciar esta etapa.",
    };
  }

  const { data: journey, error: journeyError } = await adminClient
    .from("person_journeys")
    .select("id, person_id, church_id, journey_model_id, status, started_at")
    .eq("id", personJourneyId)
    .maybeSingle();

  if (journeyError) {
    return buildLifecycleDbFailure(
      "Não foi possível consultar a jornada para iniciar a etapa",
      "startMilestoneServerFallback:person_journeys.select",
      journeyError,
    );
  }

  if (!journey) {
    return {
      ok: false,
      status: 404,
      message: "A jornada informada não foi encontrada.",
    };
  }

  if (journey.church_id !== churchId) {
    return {
      ok: false,
      status: 403,
      message: "Você não possui permissão para iniciar esta etapa.",
    };
  }

  if (!["active", "not_started", "in_progress"].includes(journey.status)) {
    return {
      ok: false,
      status: 400,
      message: "Somente uma jornada ativa pode ter etapas iniciadas.",
    };
  }

  const activeMilestones = await getChurchJourneyMilestones(adminClient, churchId, {
    modelId: journey.journey_model_id,
    includeArchived: false,
  });

  const targetMilestone = activeMilestones.find((m) => m.id === milestoneId);
  if (!targetMilestone) {
    return {
      ok: false,
      status: 404,
      message: "A etapa informada não foi encontrada na jornada ativa da igreja.",
    };
  }

  if (isSpiritualGiftsMilestone(targetMilestone)) {
    return {
      ok: false,
      status: 400,
      message:
        "O marco Teste de Dons possui ciclo de vida automatizado e não pode ser iniciado manualmente. Direcione o membro para responder ao questionário oficial.",
    };
  }

  const { data: existingStates, error: existingStatesError } = await adminClient
    .from("person_journey_milestones")
    .select("id, milestone_id, status, started_at")
    .eq("person_journey_id", personJourneyId);

  if (existingStatesError) {
    return buildLifecycleDbFailure(
      "Não foi possível consultar o estado das etapas da jornada",
      "startMilestoneServerFallback:person_journey_milestones.select",
      existingStatesError,
    );
  }

  const states = Array.isArray(existingStates) ? existingStates : [];
  const currentState = states.find((s: any) => s.milestone_id === milestoneId);

  if (currentState?.status === "completed") {
    return {
      ok: false,
      status: 400,
      message: "Esta etapa já foi concluída anteriormente.",
    };
  }

  const nowIso = new Date().toISOString();

  if (currentState) {
    const { error: updateStateError } = await adminClient
      .from("person_journey_milestones")
      .update({
        status: "in_progress",
        started_at: currentState.started_at ?? nowIso,
        updated_at: nowIso,
      })
      .eq("id", currentState.id);

    if (updateStateError) {
      return buildLifecycleDbFailure(
        "Não foi possível iniciar a etapa da jornada",
        "startMilestoneServerFallback:person_journey_milestones.update",
        updateStateError,
      );
    }
  } else {
    const { error: insertStateError } = await adminClient
      .from("person_journey_milestones")
      .insert({
        person_journey_id: personJourneyId,
        milestone_id: milestoneId,
        status: "in_progress",
        started_at: nowIso,
        updated_at: nowIso,
      });

    if (insertStateError) {
      return buildLifecycleDbFailure(
        "Não foi possível iniciar a etapa da jornada",
        "startMilestoneServerFallback:person_journey_milestones.insert",
        insertStateError,
      );
    }
  }

  const completedIds = new Set<string>(
    states
      .filter((s: any) => s.status === "completed")
      .map((s: any) => s.milestone_id as string),
  );
  const progress = calculateJourneyProgress(activeMilestones, completedIds);

  const { error: updateJourneyError } = await adminClient
    .from("person_journeys")
    .update({
      status: "active",
      current_milestone_id: milestoneId,
      started_at: journey.started_at ?? nowIso,
      progress_percent: progress.progressPercent,
      updated_at: nowIso,
    })
    .eq("id", personJourneyId);

  if (updateJourneyError) {
    return buildLifecycleDbFailure(
      "Não foi possível atualizar a jornada ao iniciar a etapa",
      "startMilestoneServerFallback:person_journeys.update",
      updateJourneyError,
    );
  }

  const actorPersonId = await resolveActorPersonId(adminClient, authUserId, churchId);
  const eventTypeId = await ensureJourneyEventTypeId(
    adminClient,
    "journey_milestone_started",
    "Etapa da Jornada Iniciada",
    "Etapa ministerial colocada em acompanhamento.",
  );

  if (eventTypeId) {
    try {
      await adminClient.from("journey_events").insert({
        church_id: churchId,
        person_id: journey.person_id,
        person_journey_id: personJourneyId,
        event_type_id: eventTypeId,
        title: `Etapa iniciada: ${targetMilestone.display_name}`,
        description: "Acompanhamento da etapa iniciado pela liderança.",
        created_by_person_id: actorPersonId,
        origin: "manual",
        visibility: "leaders",
        status: "valid",
        occurred_at: nowIso,
        metadata: {
          started_milestone_id: milestoneId,
          started_milestone_name: targetMilestone.display_name,
        },
      });
    } catch {
      // Log na timeline é melhor-esforço após atualização do estado
    }
  }

  return {
    ok: true,
    personJourneyId,
    personId: journey.person_id,
    churchId,
    startedMilestoneId: milestoneId,
    startedMilestoneName: targetMilestone.display_name,
    milestoneStatus: "in_progress",
    progressPercent: progress.progressPercent,
  };
}

/**
 * Conclui uma etapa ativa em andamento mesmo quando múltiplas etapas estão em andamento
 * ou quando person_journeys.current_milestone_id está dessincronizado (elimina o erro
 * "A etapa informada não é a etapa atual da jornada.").
 */
export async function completeMilestoneServerFallback(params: {
  churchId: string;
  authUserId?: string;
  role: string;
  personJourneyId: string;
  milestoneId: string;
  adminClient: any;
}): Promise<CompleteSuccess | LifecycleFailure> {
  const { churchId, authUserId, role, personJourneyId, milestoneId, adminClient } =
    params;

  if (!isAllowedRole(role)) {
    return {
      ok: false,
      status: 403,
      message: "Você não possui permissão para concluir esta etapa.",
    };
  }

  const { data: journey, error: journeyError } = await adminClient
    .from("person_journeys")
    .select("id, person_id, church_id, journey_model_id, current_milestone_id, status")
    .eq("id", personJourneyId)
    .maybeSingle();

  if (journeyError) {
    return buildLifecycleDbFailure(
      "Não foi possível consultar a jornada para concluir a etapa",
      "completeMilestoneServerFallback:person_journeys.select",
      journeyError,
    );
  }

  if (!journey) {
    return {
      ok: false,
      status: 404,
      message: "A jornada informada não foi encontrada.",
    };
  }

  if (journey.church_id !== churchId) {
    return {
      ok: false,
      status: 403,
      message: "Você não possui permissão para concluir esta etapa.",
    };
  }

  if (!["active", "not_started", "in_progress"].includes(journey.status)) {
    return {
      ok: false,
      status: 400,
      message: "Somente uma jornada ativa pode avançar de etapa.",
    };
  }

  const activeMilestones = await getChurchJourneyMilestones(adminClient, churchId, {
    modelId: journey.journey_model_id,
    includeArchived: false,
  });

  const targetMilestone = activeMilestones.find((m) => m.id === milestoneId);
  if (!targetMilestone) {
    return {
      ok: false,
      status: 404,
      message: "A etapa informada não foi encontrada na jornada da pessoa.",
    };
  }

  if (isSpiritualGiftsMilestone(targetMilestone)) {
    return {
      ok: false,
      status: 400,
      message:
        "O marco Teste de Dons NÃO pode ser concluído manualmente por líderes ou administradores. A conclusão ocorre exclusivamente de forma automática após a finalização legítima do teste pelo membro.",
    };
  }

  const { data: existingStates, error: existingStatesError } = await adminClient
    .from("person_journey_milestones")
    .select("id, milestone_id, status, started_at")
    .eq("person_journey_id", personJourneyId);

  if (existingStatesError) {
    return buildLifecycleDbFailure(
      "Não foi possível consultar o estado das etapas da jornada",
      "completeMilestoneServerFallback:person_journey_milestones.select",
      existingStatesError,
    );
  }

  const states = Array.isArray(existingStates) ? existingStates : [];
  const currentState = states.find((s: any) => s.milestone_id === milestoneId);

  if (currentState?.status === "completed") {
    return {
      ok: false,
      status: 400,
      message: "Esta etapa já foi concluída anteriormente.",
    };
  }

  const isTargetCurrent =
    currentState?.status === "in_progress" ||
    journey.current_milestone_id === milestoneId;

  if (!isTargetCurrent) {
    return {
      ok: false,
      status: 400,
      message: "Somente uma etapa em andamento pode ser concluída.",
    };
  }

  // Valida ações abertas vinculadas especificamente a esta etapa
  const { data: openSteps } = await adminClient
    .from("next_steps")
    .select("id, milestone_id, action_key")
    .eq("church_id", churchId)
    .eq("person_id", journey.person_id)
    .in("status", ["pending", "in_progress"]);

  const hasMilestoneOpenStep = (openSteps ?? []).some(
    (step: { milestone_id?: string | null; action_key?: string | null }) =>
      step.milestone_id === milestoneId ||
      (!step.milestone_id && step.action_key === targetMilestone.internal_key),
  );

  if (hasMilestoneOpenStep) {
    return {
      ok: false,
      status: 400,
      message: "Conclua ou cancele a ação aberta antes de concluir a etapa.",
    };
  }

  const nowIso = new Date().toISOString();
  const actorPersonId = await resolveActorPersonId(adminClient, authUserId, churchId);

  if (currentState) {
    const { error: completeError } = await adminClient
      .from("person_journey_milestones")
      .update({
        status: "completed",
        started_at: currentState.started_at ?? nowIso,
        completed_at: nowIso,
        completion_source: "manual",
        completed_by: actorPersonId,
        updated_at: nowIso,
      })
      .eq("id", currentState.id);

    if (completeError) {
      return buildLifecycleDbFailure(
        "Não foi possível concluir a etapa da jornada",
        "completeMilestoneServerFallback:person_journey_milestones.update",
        completeError,
      );
    }
  } else {
    const { error: insertError } = await adminClient
      .from("person_journey_milestones")
      .insert({
        person_journey_id: personJourneyId,
        milestone_id: milestoneId,
        status: "completed",
        started_at: nowIso,
        completed_at: nowIso,
        completion_source: "manual",
        completed_by: actorPersonId,
        updated_at: nowIso,
      });

    if (insertError) {
      return buildLifecycleDbFailure(
        "Não foi possível concluir a etapa da jornada",
        "completeMilestoneServerFallback:person_journey_milestones.insert",
        insertError,
      );
    }
  }

  const completedIds = new Set<string>(
    states
      .filter((s: any) => s.status === "completed")
      .map((s: any) => s.milestone_id as string),
  );
  completedIds.add(milestoneId);

  const otherInProgressIds = new Set<string>(
    states
      .filter((s: any) => s.status === "in_progress" && s.milestone_id !== milestoneId)
      .map((s: any) => s.milestone_id as string),
  );

  // Nunca permitir que spiritual_gifts_test fique marcado como current_milestone_id manual
  const sortedActive = [...activeMilestones].sort(
    (a, b) => (a.position ?? 0) - (b.position ?? 0),
  );

  const alreadyInProgressManual =
    sortedActive.find(
      (m) => otherInProgressIds.has(m.id) && !isSpiritualGiftsMilestone(m),
    ) ?? null;

  const nextCandidateManual =
    sortedActive.find(
      (m) =>
        m.position > targetMilestone.position &&
        !completedIds.has(m.id) &&
        !isSpiritualGiftsMilestone(m),
    ) ??
    sortedActive.find(
      (m) => !completedIds.has(m.id) && !isSpiritualGiftsMilestone(m),
    ) ??
    null;

  const nextMilestone = alreadyInProgressManual ?? nextCandidateManual;

  if (nextMilestone && !otherInProgressIds.has(nextMilestone.id)) {
    const existingNextState = states.find(
      (s: any) => s.milestone_id === nextMilestone.id,
    );
    if (existingNextState) {
      await adminClient
        .from("person_journey_milestones")
        .update({
          status: "in_progress",
          started_at: existingNextState.started_at ?? nowIso,
          completed_at: null,
          updated_at: nowIso,
        })
        .eq("id", existingNextState.id);
    } else {
      await adminClient.from("person_journey_milestones").insert({
        person_journey_id: personJourneyId,
        milestone_id: nextMilestone.id,
        status: "in_progress",
        started_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  const progress = calculateJourneyProgress(activeMilestones, completedIds);
  const journeyCompleted =
    progress.isConfigured &&
    progress.totalRequired > 0 &&
    progress.completedRequired >= progress.totalRequired;

  const { error: updateJourneyError } = await adminClient
    .from("person_journeys")
    .update({
      status: journeyCompleted ? "completed" : "active",
      completed_at: journeyCompleted ? nowIso : null,
      current_milestone_id: journeyCompleted ? null : (nextMilestone?.id ?? null),
      progress_percent: progress.progressPercent,
      last_progress_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", personJourneyId);

  if (updateJourneyError) {
    return buildLifecycleDbFailure(
      "Não foi possível atualizar o progresso da jornada após concluir a etapa",
      "completeMilestoneServerFallback:person_journeys.update",
      updateJourneyError,
    );
  }

  const eventTypeId = await ensureJourneyEventTypeId(
    adminClient,
    "journey_milestone_completed",
    "Etapa da Jornada Concluída",
    "Etapa ministerial concluída pela liderança.",
  );

  if (eventTypeId) {
    try {
      await adminClient.from("journey_events").insert({
        church_id: churchId,
        person_id: journey.person_id,
        person_journey_id: personJourneyId,
        event_type_id: eventTypeId,
        title: `Etapa concluída: ${targetMilestone.display_name}`,
        description: "Etapa ministerial concluída pela liderança.",
        created_by_person_id: actorPersonId,
        origin: "manual",
        visibility: "person",
        status: "valid",
        occurred_at: nowIso,
        metadata: {
          completed_milestone_id: milestoneId,
          completed_milestone_name: targetMilestone.display_name,
          next_milestone_id: nextMilestone?.id ?? null,
          next_milestone_name: nextMilestone?.display_name ?? null,
          progress_percent: progress.progressPercent,
          journey_completed: journeyCompleted,
        },
      });
    } catch {
      // Registro na timeline é melhor-esforço após concluir etapa
    }
  }

  return {
    ok: true,
    personJourneyId,
    personId: journey.person_id,
    churchId,
    completedMilestoneId: milestoneId,
    completedMilestoneName: targetMilestone.display_name,
    nextMilestoneId: journeyCompleted ? null : (nextMilestone?.id ?? null),
    nextMilestoneName: journeyCompleted ? null : (nextMilestone?.display_name ?? null),
    progressPercent: progress.progressPercent,
    journeyCompleted,
  };
}

/**
 * Evita que uma RPC legada deixe o marco Teste de Dons marcado como 'in_progress'
 * ou como current_milestone_id após concluir uma etapa anterior.
 */
export async function sanitizePostRpcSpiritualGiftsPointer(
  adminClient: any,
  churchId: string,
  personJourneyId: string,
): Promise<{ nextMilestoneId: string | null; nextMilestoneName: string | null } | null> {
  if (!adminClient || typeof adminClient.from !== "function") return null;

  try {
    const { data: journey } = await adminClient
      .from("person_journeys")
      .select("id, journey_model_id, current_milestone_id, status")
      .eq("id", personJourneyId)
      .eq("church_id", churchId)
      .maybeSingle();

    if (!journey || journey.status === "completed") return null;

    const activeMilestones = await getChurchJourneyMilestones(adminClient, churchId, {
      modelId: journey.journey_model_id,
      includeArchived: false,
    });

    const giftsMilestones = activeMilestones.filter((m) =>
      isSpiritualGiftsMilestone(m),
    );
    if (giftsMilestones.length === 0) return null;

    const giftsIds = new Set(giftsMilestones.map((m) => m.id));
    const currentPointsToGifts =
      Boolean(journey.current_milestone_id) &&
      giftsIds.has(journey.current_milestone_id);

    const { data: states } = await adminClient
      .from("person_journey_milestones")
      .select("id, milestone_id, status, started_at")
      .eq("person_journey_id", personJourneyId);

    const stateRows = Array.isArray(states) ? states : [];
    const giftsInProgressStates = stateRows.filter(
      (s: any) => giftsIds.has(s.milestone_id) && s.status === "in_progress",
    );

    if (!currentPointsToGifts && giftsInProgressStates.length === 0) {
      return null;
    }

    const nowIso = new Date().toISOString();
    for (const s of giftsInProgressStates) {
      await adminClient
        .from("person_journey_milestones")
        .update({ status: "pending", started_at: null, updated_at: nowIso })
        .eq("id", s.id);
    }

    const completedIds = new Set<string>(
      stateRows
        .filter((s: any) => s.status === "completed")
        .map((s: any) => s.milestone_id as string),
    );

    const sortedActive = [...activeMilestones].sort(
      (a, b) => (a.position ?? 0) - (b.position ?? 0),
    );

    const nextManual =
      sortedActive.find(
        (m) => !completedIds.has(m.id) && !isSpiritualGiftsMilestone(m),
      ) ?? null;

    if (nextManual) {
      const existingNext = stateRows.find(
        (s: any) => s.milestone_id === nextManual.id,
      );
      if (existingNext && existingNext.status === "pending") {
        await adminClient
          .from("person_journey_milestones")
          .update({
            status: "in_progress",
            started_at: existingNext.started_at ?? nowIso,
            updated_at: nowIso,
          })
          .eq("id", existingNext.id);
      } else if (!existingNext) {
        await adminClient.from("person_journey_milestones").insert({
          person_journey_id: personJourneyId,
          milestone_id: nextManual.id,
          status: "in_progress",
          started_at: nowIso,
          updated_at: nowIso,
        });
      }
    }

    await adminClient
      .from("person_journeys")
      .update({
        current_milestone_id: nextManual?.id ?? null,
        updated_at: nowIso,
      })
      .eq("id", personJourneyId);

    return {
      nextMilestoneId: nextManual?.id ?? null,
      nextMilestoneName: nextManual?.display_name ?? null,
    };
  } catch {
    return null;
  }
}
