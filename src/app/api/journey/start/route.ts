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
import { getChurchSmallGroupTerm } from "@/lib/journey/church-journey-service";
import { validateRetroactiveCompletedMilestones } from "@/lib/journey/milestone-guards";
import { resolveActorPersonId } from "@/lib/journey/independent-milestone-lifecycle";
import { resolveSmallGroupMilestoneName } from "@/lib/small-group-term";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export type StartJourneyDependencies = {
  supabaseClient?: unknown;
  adminSupabaseClient?: {
    from: (table: string) => {
      select: (fields: string) => {
        eq: (col: string, val: string | boolean) => {
          eq?: (col2: string, val2: string | boolean) => {
            order?: (col3: string, opts?: { ascending?: boolean }) => {
              limit?: (n: number) => {
                maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
              };
            };
            maybeSingle?: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
          };
          in?: (col2: string, vals: string[]) => {
            order?: (col3: string, opts?: { ascending?: boolean }) => {
              limit?: (n: number) => {
                maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
              };
            };
          };
          order?: (col3: string, opts?: { ascending?: boolean }) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
          maybeSingle?: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
        };
      };
      insert: (payload: unknown) => {
        select?: (fields: string) => {
          single: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
        };
      } & Promise<{ data?: unknown; error: { message: string } | null }>;
    };
  };
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

type StartJourneyBody = {
  personId?: unknown;
  completedMilestoneIds?: unknown;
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

export async function handleStartJourney(
  request: NextRequest,
  deps: StartJourneyDependencies = {},
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { message: "Origem da solicitação não autorizada." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 10_000) {
    return NextResponse.json(
      { message: "Solicitação muito grande." },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: StartJourneyBody;
  try {
    body = (await request.json()) as StartJourneyBody;
  } catch {
    return NextResponse.json(
      { message: "Dados inválidos." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawPersonId = typeof body.personId === "string" ? body.personId.trim() : "";
  if (!isValidUuid(rawPersonId)) {
    return NextResponse.json(
      { message: "Identificador de pessoa inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  let requestedCompletedIds: string[] = [];
  if (body.completedMilestoneIds !== undefined && body.completedMilestoneIds !== null) {
    if (!Array.isArray(body.completedMilestoneIds)) {
      return NextResponse.json(
        { message: "Lista de etapas concluídas inválida." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const cleanedIds = Array.from(
      new Set(
        body.completedMilestoneIds
          .map((item) => (typeof item === "string" ? item.trim() : ""))
          .filter(Boolean),
      ),
    );

    if (cleanedIds.some((id) => !isValidUuid(id))) {
      return NextResponse.json(
        { message: "Uma ou mais etapas selecionadas são inválidas." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    requestedCompletedIds = cleanedIds;
  }

  const contextResult =
    deps.contextResult ??
    (await resolveCurrentChurchContext(
      (deps.supabaseClient ??
        (await createServerSupabaseClient())) as Parameters<
        typeof resolveCurrentChurchContext
      >[0],
    ));

  if (!contextResult.ok) {
    return NextResponse.json(
      {
        message: contextResult.reason === "unauthenticated"
          ? "Sua sessão expirou. Entre novamente."
          : "Acesso não autorizado.",
      },
      { status: contextResult.reason === "unauthenticated" ? 401 : 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { context } = contextResult;

  // Apenas papéis pastorais podem iniciar jornadas
  const canManage = ["owner", "administrator", "pastor"].includes(context.role);
  if (!canManage) {
    return NextResponse.json(
      { message: "Você não possui permissão para iniciar jornadas nesta igreja." },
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

  // Admin client para mutações com privilégios de integridade e RLS
  const adminClient = (deps.adminSupabaseClient ??
    createAdminSupabaseClient()) as ReturnType<
    typeof createAdminSupabaseClient
  >;

  // 1. Validar que a pessoa existe, pertence estritamente a esta igreja e não está arquivada
  const { data: person, error: personError } = await adminClient
    .from("people")
    .select("id, full_name, church_id, situation")
    .eq("id", rawPersonId)
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (personError || !person) {
    return NextResponse.json(
      { message: "Pessoa não encontrada nesta congregação." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (person.situation === "archived") {
    return NextResponse.json(
      { message: "Não é possível iniciar a jornada de uma pessoa arquivada." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  // 2. Verificar se já existe jornada ativa ou não iniciada para esta pessoa
  const { data: existingJourney } = await adminClient
    .from("person_journeys")
    .select("id, status, progress_percent, current_milestone_id")
    .eq("church_id", context.churchId)
    .eq("person_id", rawPersonId)
    .in("status", ["not_started", "active", "paused", "completed"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existingJourney) {
    try {
      const revalidate = deps.revalidate ?? revalidatePath;
      revalidate("/central-pastoral");
      revalidate("/pessoas");
      revalidate(`/pessoas/${rawPersonId}`);
      revalidate("/painel");
    } catch (revalidateError) {
      console.warn("[start-journey] Aviso ao revalidar cache:", revalidateError);
    }

    // Idempotência: se já existe, retorna os dados da jornada existente
    return NextResponse.json(
      {
        success: true,
        alreadyExisted: true,
        personJourneyId: existingJourney.id,
        status: existingJourney.status,
        progressPercent: Number(existingJourney.progress_percent ?? 0),
        message: "Esta pessoa já possui uma jornada configurada.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  // 3. Obter nomenclatura de pequeno grupo da igreja (resiliente se não mockada) e modelo ativo
  const smallGroupTerm = await getChurchSmallGroupTerm(adminClient, context.churchId);

  let targetModelId: string | null = null;
  let targetModelName: string | null = null;
  const { data: defaultModel } = await adminClient
    .from("journey_models")
    .select("id, name, version")
    .eq("church_id", context.churchId)
    .eq("is_default", true)
    .eq("status", "active")
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (defaultModel) {
    targetModelId = defaultModel.id as string;
    targetModelName = (defaultModel.name as string | undefined) ?? null;
  } else {
    // Busca qualquer modelo ativo da igreja
    const { data: anyModel } = await adminClient
      .from("journey_models")
      .select("id, name")
      .eq("church_id", context.churchId)
      .eq("status", "active")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (anyModel) {
      targetModelId = anyModel.id as string;
      targetModelName = (anyModel.name as string | undefined) ?? null;
    }
  }

  // Se a igreja ainda não possui nenhum modelo configurado, cria o modelo padrão usando a nomenclatura da igreja
  if (!targetModelId) {
    const { data: createdModel, error: modelError } = await adminClient
      .from("journey_models")
      .insert({
        church_id: context.churchId,
        name: "Trilha de Crescimento",
        description: "Modelo padrão de desenvolvimento ministerial.",
        is_default: true,
        status: "active",
        version: 1,
      })
      .select("id")
      .single();

    if (modelError || !createdModel) {
      console.error("[start-journey] Erro ao criar modelo padrão:", modelError);
      return NextResponse.json(
        { message: "Não foi possível inicializar o modelo de jornada da igreja." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    targetModelId = createdModel.id as string;
    targetModelName = "Trilha de Crescimento";

    const defaultMilestones = [
      { internal_key: "first_contact", display_name: "Primeiro Contato", position: 1, icon_name: "heart-handshake", completion_type: "manual" },
      { internal_key: "integration", display_name: "Integração", position: 2, icon_name: "users", completion_type: "manual" },
      { internal_key: "community_life", display_name: smallGroupTerm, position: 3, icon_name: "users", completion_type: "manual" },
      { internal_key: "baptism", display_name: "Batismo", position: 4, icon_name: "droplet", completion_type: "manual" },
      { internal_key: "growth", display_name: "Crescimento", position: 5, icon_name: "book-open", completion_type: "manual" },
      { internal_key: "spiritual_gifts_test", display_name: "Teste de Dons", position: 6, icon_name: "sparkles", completion_type: "spiritual_gifts_test" },
      { internal_key: "calling_discovery", display_name: "Descoberta do Chamado", position: 7, icon_name: "compass", completion_type: "spiritual_gifts_test" },
      { internal_key: "service", display_name: "Serviço", position: 8, icon_name: "user-round", completion_type: "manual" },
      { internal_key: "leadership", display_name: "Liderança", position: 9, icon_name: "crown", completion_type: "manual" },
      { internal_key: "multiplication", display_name: "Multiplicação", position: 10, icon_name: "star", completion_type: "manual" },
    ];

    try {
      const insertWithType = await adminClient.from("journey_milestones").insert(
        defaultMilestones.map((m) => ({
          journey_model_id: targetModelId,
          internal_key: m.internal_key,
          display_name: m.display_name,
          position: m.position,
          icon_name: m.icon_name,
          is_required: true,
          is_active: true,
          completion_type: m.completion_type,
        })),
      );
      if ((insertWithType as { error?: { message?: string } | null })?.error) {
        await adminClient.from("journey_milestones").insert(
          defaultMilestones.map((m) => ({
            journey_model_id: targetModelId,
            internal_key: m.internal_key,
            display_name: m.display_name,
            position: m.position,
            icon_name: m.icon_name,
            is_required: true,
            is_active: true,
          })),
        );
      }
    } catch {
      await adminClient.from("journey_milestones").insert(
        defaultMilestones.map((m) => ({
          journey_model_id: targetModelId,
          internal_key: m.internal_key,
          display_name: m.display_name,
          position: m.position,
          icon_name: m.icon_name,
          is_required: true,
          is_active: true,
        })),
      );
    }
  }

  // 4. Obter as milestones ativas ordenadas por posição (resiliente a schema legado ou mocks)
  let rawMilestones: Array<Record<string, unknown>> | null = null;
  let milestonesError: { message: string } | null = null;

  try {
    const modernRes = await (adminClient as any)
      .from("journey_milestones")
      .select(
        "id, internal_key, display_name, position, is_required, is_active, is_archived, is_custom, completion_type",
      )
      .eq("journey_model_id", targetModelId)
      .eq("is_active", true)
      .order("position", { ascending: true });

    if (!modernRes?.error && Array.isArray(modernRes?.data)) {
      rawMilestones = modernRes.data as Array<Record<string, unknown>>;
    } else if (modernRes?.error) {
      const legacyRes = await adminClient
        .from("journey_milestones")
        .select("id, internal_key, display_name, position")
        .eq("journey_model_id", targetModelId)
        .eq("is_active", true)
        .order("position", { ascending: true });
      rawMilestones = (legacyRes.data as Array<Record<string, unknown>> | null) ?? null;
      milestonesError = legacyRes.error;
    }
  } catch {
    const legacyRes = await adminClient
      .from("journey_milestones")
      .select("id, internal_key, display_name, position")
      .eq("journey_model_id", targetModelId)
      .eq("is_active", true)
      .order("position", { ascending: true });
    rawMilestones = (legacyRes.data as Array<Record<string, unknown>> | null) ?? null;
    milestonesError = legacyRes.error;
  }

  const milestones = (rawMilestones ?? [])
    .filter((m) => m.is_archived !== true)
    .map((m) => ({
      id: m.id as string,
      internal_key: (m.internal_key as string | undefined) ?? "",
      display_name: resolveSmallGroupMilestoneName(
        {
          internal_key: (m.internal_key as string | undefined) ?? "",
          display_name: (m.display_name as string | undefined) ?? "Etapa",
          is_custom: Boolean(m.is_custom),
        },
        smallGroupTerm,
        targetModelName,
      ),
      position: Number(m.position ?? 0),
      is_required: m.is_required !== false,
      is_active: m.is_active !== false,
      is_archived: Boolean(m.is_archived),
      completion_type: (m.completion_type as string | undefined) ?? "manual",
    }));

  if (milestonesError || milestones.length === 0) {
    console.error("[start-journey] Erro ao carregar etapas:", milestonesError);
    return NextResponse.json(
      { message: "O modelo de jornada não possui etapas configuradas." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Validação obrigatória de seleção múltipla para membros antigos + bloqueio P0 do Teste de Dons
  const selectionValidation = validateRetroactiveCompletedMilestones(
    milestones,
    requestedCompletedIds,
  );
  if (!selectionValidation.ok) {
    return NextResponse.json(
      { message: selectionValidation.error },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const nowIso = new Date().toISOString();
  const actorPersonId = await resolveActorPersonId(
    adminClient as any,
    context.authUserId,
    context.churchId,
  );

  const initialCurrentMilestoneId = selectionValidation.nextManualMilestoneId;
  const initialCurrentMilestoneName =
    selectionValidation.nextManualMilestoneName ??
    milestones.find((m) => m.id === initialCurrentMilestoneId)?.display_name ??
    milestones[0].display_name;
  const initialStatus = selectionValidation.journeyCompleted ? "completed" : "active";

  // 5. Inserir a nova jornada individual da pessoa
  const { data: newJourney, error: journeyError } = await adminClient
    .from("person_journeys")
    .insert({
      church_id: context.churchId,
      person_id: rawPersonId,
      journey_model_id: targetModelId,
      current_milestone_id: initialCurrentMilestoneId,
      status: initialStatus,
      started_at: nowIso,
      completed_at: selectionValidation.journeyCompleted ? nowIso : null,
      last_progress_at: nowIso,
      progress_percent: selectionValidation.progressPercent,
      metadata: {
        created_by:
          requestedCompletedIds.length > 0
            ? "retroactive_veteran_start"
            : "manual_journey_start",
        started_by_role: context.role,
        retroactive_completed_count: selectionValidation.completedIds.length,
      },
    })
    .select("id")
    .single();

  if (journeyError || !newJourney) {
    console.error("[start-journey] Erro ao criar person_journey:", journeyError);
    return NextResponse.json(
      { message: "Não foi possível iniciar a jornada da pessoa." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  // 6. Inserir estados individuais das etapas em person_journey_milestones
  const milestoneRows = milestones.map((m) => {
    const isCompleted = selectionValidation.completedSet.has(m.id);
    const isCurrent =
      !isCompleted && initialCurrentMilestoneId !== null && m.id === initialCurrentMilestoneId;

    return {
      person_journey_id: newJourney.id,
      milestone_id: m.id,
      status: isCompleted ? "completed" : isCurrent ? "in_progress" : "pending",
      started_at: isCompleted || isCurrent ? nowIso : null,
      completed_at: isCompleted ? nowIso : null,
      completion_source: isCompleted || isCurrent ? "manual" : null,
      completed_by: isCompleted ? actorPersonId : null,
      metadata: {
        initialized_at: nowIso,
        retroactive_onboarding: isCompleted,
      },
    };
  });

  const { error: pjmError } = await adminClient
    .from("person_journey_milestones")
    .insert(milestoneRows);

  if (pjmError) {
    console.error("[start-journey] Erro ao criar person_journey_milestones:", pjmError);
    // Não interrompe o sucesso caso já tenha criado a jornada principal, mas loga para auditoria
  }

  // 7. Registrar evento na Linha do Tempo e garantir tipos de eventos
  try {
    let startEventTypeId: string | null = null;
    const { data: eventType } = await adminClient
      .from("journey_event_types")
      .select("id")
      .eq("internal_key", "journey_started")
      .maybeSingle();

    if (eventType) {
      startEventTypeId = eventType.id as string;
    } else {
      const { data: createdEventType } = await adminClient
        .from("journey_event_types")
        .insert({
          internal_key: "journey_started",
          display_name: "Jornada Ministerial iniciada",
          is_system: true,
          is_active: true,
        })
        .select("id")
        .single();
      if (createdEventType) {
        startEventTypeId = createdEventType.id as string;
      }
    }

    // Garantir também que o tipo de evento de marco concluído exista para que complete_journey_milestone funcione
    const { data: milestoneCompletedType } = await adminClient
      .from("journey_event_types")
      .select("id")
      .eq("internal_key", "journey_milestone_completed")
      .maybeSingle();

    if (!milestoneCompletedType) {
      await adminClient.from("journey_event_types").insert({
        internal_key: "journey_milestone_completed",
        display_name: "Etapa da Jornada Concluída",
        is_system: true,
        is_active: true,
      });
    }

    if (startEventTypeId) {
      const completedNames = milestones
        .filter((m) => selectionValidation.completedSet.has(m.id))
        .map((m) => m.display_name);

      const description =
        completedNames.length > 0
          ? initialCurrentMilestoneId
            ? `Jornada iniciada com ${completedNames.length} etapa(s) anterior(es) concluída(s) (${completedNames.join(", ")}) e prosseguimento na etapa “${initialCurrentMilestoneName}”.`
            : `Jornada iniciada com ${completedNames.length} etapa(s) concluída(s): ${completedNames.join(", ")}.`
          : `A Jornada de desenvolvimento foi iniciada na etapa “${initialCurrentMilestoneName}”.`;

      await adminClient.from("journey_events").insert({
        church_id: context.churchId,
        person_id: rawPersonId,
        person_journey_id: newJourney.id,
        event_type_id: startEventTypeId,
        title: "Jornada Ministerial iniciada",
        description,
        occurred_at: nowIso,
        origin: "manual",
        status: "valid",
        visibility: "person",
        metadata: {
          journey_model_id: targetModelId,
          started_milestone_id: initialCurrentMilestoneId,
          completed_milestone_ids: selectionValidation.completedIds,
          progress_percent: selectionValidation.progressPercent,
        },
      });
    }
  } catch (eventError) {
    console.warn("[start-journey] Aviso: Falha ao registrar evento na linha do tempo:", eventError);
  }

  // 8. Revalidações de cache
  try {
    const revalidate = deps.revalidate ?? revalidatePath;
    revalidate("/central-pastoral");
    revalidate("/pessoas");
    revalidate(`/pessoas/${rawPersonId}`);
    revalidate("/painel");
  } catch (revalidateError) {
    console.warn("[start-journey] Aviso ao revalidar cache:", revalidateError);
  }

  return NextResponse.json(
    {
      success: true,
      personJourneyId: newJourney.id,
      firstMilestoneName: initialCurrentMilestoneName,
      completedCount: selectionValidation.completedIds.length,
      progressPercent: selectionValidation.progressPercent,
      message:
        selectionValidation.completedIds.length > 0
          ? `Jornada iniciada com ${selectionValidation.completedIds.length} etapa(s) concluída(s) (${selectionValidation.progressPercent}%).`
          : `Jornada iniciada com sucesso na etapa ${initialCurrentMilestoneName}.`,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  return handleStartJourney(request);
}
