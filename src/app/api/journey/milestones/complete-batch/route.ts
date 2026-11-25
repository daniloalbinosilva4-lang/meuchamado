import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  enforceApiWriteBillingGuard,
  type BillingAccessStateRow,
} from "@/lib/billing/guard";
import {
  calculateJourneyProgress,
  getChurchJourneyMilestones,
  isSpiritualGiftsMilestone,
} from "@/lib/journey/church-journey-service";
import {
  ALLOWED_MILESTONE_MANAGER_ROLES,
  ensureJourneyEventTypeId,
  resolveActorPersonId,
} from "@/lib/journey/independent-milestone-lifecycle";
import { SPIRITUAL_GIFTS_MANUAL_BLOCK_MESSAGE } from "@/lib/journey/spiritual-gifts-milestone";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export type BatchCompleteDependencies = {
  supabaseClient?: unknown;
  adminSupabaseClient?: any;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

type BatchCompleteBody = {
  personJourneyId?: unknown;
  milestoneIds?: unknown;
};

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost ?? request.headers.get("host");
  if (!host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function handleBatchCompleteMilestones(
  request: NextRequest,
  deps: BatchCompleteDependencies = {},
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { message: "Origem da solicitação não autorizada." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 20_000) {
    return NextResponse.json(
      { message: "Solicitação muito grande." },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: BatchCompleteBody;
  try {
    body = (await request.json()) as BatchCompleteBody;
  } catch {
    return NextResponse.json(
      { message: "Dados inválidos." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const personJourneyId =
    typeof body.personJourneyId === "string" ? body.personJourneyId.trim() : "";
  if (!isValidUuid(personJourneyId)) {
    return NextResponse.json(
      { message: "Jornada inválida." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!Array.isArray(body.milestoneIds) || body.milestoneIds.length === 0) {
    return NextResponse.json(
      { message: "Selecione ao menos uma etapa para concluir." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const requestedIds = Array.from(
    new Set(
      body.milestoneIds
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter(Boolean),
    ),
  );

  if (requestedIds.length === 0 || requestedIds.some((id) => !isValidUuid(id))) {
    return NextResponse.json(
      { message: "Uma ou mais etapas informadas são inválidas." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const contextResult =
    deps.contextResult ??
    (await resolveCurrentChurchContext(
      (deps.supabaseClient ?? (await createServerSupabaseClient())) as Parameters<
        typeof resolveCurrentChurchContext
      >[0],
    ));

  if (!contextResult.ok) {
    return NextResponse.json(
      {
        message:
          contextResult.reason === "unauthenticated"
            ? "Sua sessão expirou. Entre novamente."
            : "Acesso não autorizado.",
      },
      {
        status: contextResult.reason === "unauthenticated" ? 401 : 403,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const { context } = contextResult;
  if (!(ALLOWED_MILESTONE_MANAGER_ROLES as readonly string[]).includes(context.role)) {
    return NextResponse.json(
      { message: "Você não possui permissão para concluir etapas desta jornada." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const billingBlock = await enforceApiWriteBillingGuard(context, request, {
    supabaseClient: deps.supabaseClient,
    adminSupabaseClient: deps.adminSupabaseClient,
    accessStateOverride: deps.billingAccessState,
  });
  if (billingBlock) {
    return billingBlock;
  }

  const adminClient = (deps.adminSupabaseClient ??
    createAdminSupabaseClient()) as any;

  const { data: journey, error: journeyError } = await adminClient
    .from("person_journeys")
    .select("id, person_id, church_id, journey_model_id, status")
    .eq("id", personJourneyId)
    .maybeSingle();

  if (journeyError || !journey) {
    return NextResponse.json(
      { message: "A jornada informada não foi encontrada." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (journey.church_id !== context.churchId) {
    return NextResponse.json(
      { message: "Você não possui permissão para alterar esta jornada." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!["active", "not_started", "in_progress"].includes(journey.status)) {
    return NextResponse.json(
      { message: "Somente uma jornada ativa pode registrar etapas concluídas." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const activeMilestones = await getChurchJourneyMilestones(
    adminClient,
    context.churchId,
    {
      modelId: journey.journey_model_id,
      includeArchived: false,
    },
  );

  const milestoneById = new Map(activeMilestones.map((m) => [m.id, m]));
  const requestedMilestones = requestedIds
    .map((id) => milestoneById.get(id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  if (requestedMilestones.length !== requestedIds.length) {
    return NextResponse.json(
      { message: "Uma ou mais etapas selecionadas não pertencem à jornada ativa." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  // REGRA OBRIGATÓRIA P0: O Teste de Dons / Descoberta do Chamado não pode ser concluído manualmente/retroativamente
  if (requestedMilestones.some((m) => isSpiritualGiftsMilestone(m))) {
    return NextResponse.json(
      {
        message: SPIRITUAL_GIFTS_MANUAL_BLOCK_MESSAGE,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { data: openSteps } = await adminClient
    .from("next_steps")
    .select("id, milestone_id, action_key")
    .eq("church_id", context.churchId)
    .eq("person_id", journey.person_id)
    .in("status", ["pending", "in_progress"]);

  const openStepList = Array.isArray(openSteps) ? openSteps : [];
  const blockingMilestone = requestedMilestones.find((m) =>
    openStepList.some(
      (step: { milestone_id?: string | null; action_key?: string | null }) =>
        step.milestone_id === m.id ||
        (!step.milestone_id && step.action_key === m.internal_key),
    ),
  );

  if (blockingMilestone) {
    return NextResponse.json(
      {
        message: `Conclua ou cancele o próximo passo em aberto vinculado à etapa "${blockingMilestone.display_name}" antes de concluí-la.`,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { data: existingStates } = await adminClient
    .from("person_journey_milestones")
    .select("id, milestone_id, status, started_at")
    .eq("person_journey_id", personJourneyId);

  const states = Array.isArray(existingStates) ? existingStates : [];
  const stateByMilestoneId = new Map<string, any>(
    states.map((s: any) => [s.milestone_id, s]),
  );

  const nowIso = new Date().toISOString();
  const actorPersonId = await resolveActorPersonId(
    adminClient,
    context.authUserId,
    context.churchId,
  );

  const newlyCompletedNames: string[] = [];

  for (const milestone of requestedMilestones) {
    const existing = stateByMilestoneId.get(milestone.id);
    if (existing?.status === "completed") continue;

    newlyCompletedNames.push(milestone.display_name);

    if (existing) {
      await adminClient
        .from("person_journey_milestones")
        .update({
          status: "completed",
          started_at: existing.started_at ?? nowIso,
          completed_at: nowIso,
          completion_source: "manual",
          completed_by: actorPersonId,
          updated_at: nowIso,
        })
        .eq("id", existing.id);
    } else {
      await adminClient.from("person_journey_milestones").insert({
        person_journey_id: personJourneyId,
        milestone_id: milestone.id,
        status: "completed",
        started_at: nowIso,
        completed_at: nowIso,
        completion_source: "manual",
        completed_by: actorPersonId,
        updated_at: nowIso,
      });
    }
  }

  const completedSet = new Set<string>(
    states
      .filter((s: any) => s.status === "completed")
      .map((s: any) => s.milestone_id as string),
  );
  for (const id of requestedIds) {
    completedSet.add(id);
  }

  const sortedActive = [...activeMilestones].sort(
    (a, b) => (a.position ?? 0) - (b.position ?? 0),
  );

  const nextManualMilestone =
    sortedActive.find(
      (m) => !completedSet.has(m.id) && !isSpiritualGiftsMilestone(m),
    ) ?? null;

  const progress = calculateJourneyProgress(activeMilestones, completedSet);
  const journeyCompleted =
    progress.isConfigured &&
    progress.totalRequired > 0 &&
    progress.completedRequired >= progress.totalRequired;

  if (!journeyCompleted && nextManualMilestone) {
    const nextState = stateByMilestoneId.get(nextManualMilestone.id);
    if (nextState && nextState.status === "pending") {
      await adminClient
        .from("person_journey_milestones")
        .update({
          status: "in_progress",
          started_at: nextState.started_at ?? nowIso,
          updated_at: nowIso,
        })
        .eq("id", nextState.id);
    } else if (!nextState) {
      await adminClient.from("person_journey_milestones").insert({
        person_journey_id: personJourneyId,
        milestone_id: nextManualMilestone.id,
        status: "in_progress",
        started_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  await adminClient
    .from("person_journeys")
    .update({
      status: journeyCompleted ? "completed" : "active",
      completed_at: journeyCompleted ? nowIso : null,
      current_milestone_id: journeyCompleted
        ? null
        : (nextManualMilestone?.id ?? null),
      progress_percent: progress.progressPercent,
      last_progress_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", personJourneyId);

  if (newlyCompletedNames.length > 0) {
    const eventTypeId = await ensureJourneyEventTypeId(
      adminClient,
      "journey_milestone_completed",
      "Etapa da Jornada Concluída",
      "Etapas ministeriais registradas como concluídas.",
    );

    if (eventTypeId) {
      try {
        await adminClient.from("journey_events").insert({
          church_id: context.churchId,
          person_id: journey.person_id,
          person_journey_id: personJourneyId,
          event_type_id: eventTypeId,
          title:
            newlyCompletedNames.length === 1
              ? `Etapa concluída: ${newlyCompletedNames[0]}`
              : `${newlyCompletedNames.length} etapas anteriores registradas`,
          description: `Etapas concluídas em lote pela liderança: ${newlyCompletedNames.join(", ")}.`,
          created_by_person_id: actorPersonId,
          origin: "manual",
          visibility: "person",
          status: "valid",
          occurred_at: nowIso,
          metadata: {
            completed_milestone_ids: requestedIds,
            completed_milestone_names: newlyCompletedNames,
            next_milestone_id: journeyCompleted
              ? null
              : (nextManualMilestone?.id ?? null),
            progress_percent: progress.progressPercent,
            retroactive_batch: true,
          },
        });
      } catch {
        // Melhor-esforço após atualização das etapas
      }
    }
  }

  try {
    const revalidate = deps.revalidate ?? revalidatePath;
    revalidate("/central-pastoral");
    revalidate("/pessoas");
    revalidate(`/pessoas/${journey.person_id}`);
    revalidate("/painel");
  } catch {
    // Ignorado fora do runtime Next
  }

  return NextResponse.json(
    {
      success: true,
      personJourneyId,
      personId: journey.person_id,
      completedCount: requestedIds.length,
      nextMilestoneId: journeyCompleted
        ? null
        : (nextManualMilestone?.id ?? null),
      nextMilestoneName: journeyCompleted
        ? null
        : (nextManualMilestone?.display_name ?? null),
      progressPercent: progress.progressPercent,
      journeyCompleted,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  return handleBatchCompleteMilestones(request);
}
