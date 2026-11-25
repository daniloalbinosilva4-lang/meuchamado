import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  completeMilestoneServerFallback,
  sanitizePostRpcSpiritualGiftsPointer,
} from "@/lib/journey/independent-milestone-lifecycle";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export type CompleteMilestoneDependencies = {
  supabaseClient?: {
    rpc: (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
  };
  adminSupabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  revalidate?: (path: string) => void;
};

type CompleteMilestoneBody = {
  personJourneyId?: unknown;
  milestoneId?: unknown;
};

type CompleteMilestoneDatabaseRow = {
  person_journey_id: string;
  person_id: string;
  church_id: string;
  completed_milestone_id: string;
  completed_milestone_name: string;
  next_milestone_id: string | null;
  next_milestone_name: string | null;
  progress_percent: number | string;
  journey_completed: boolean;
};

function getText(value: unknown, maximumLength: number): string {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().slice(0, maximumLength);
}

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return true;
  }

  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost ?? request.headers.get("host");

  if (!host) {
    return false;
  }

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function getSafeDatabaseError(message: string): {
  status: number;
  message: string;
} {
  const knownErrors = [
    "A jornada informada não foi encontrada.",
    "Somente uma jornada ativa pode avançar de etapa.",
    "A etapa informada não é a etapa atual da jornada.",
    "A etapa atual não foi encontrada na jornada da pessoa.",
    "A etapa informada não foi encontrada na jornada da pessoa.",
    "Esta etapa já foi concluída anteriormente.",
    "Somente uma etapa em andamento pode ser concluída.",
    "Conclua ou cancele a ação aberta antes de concluir a etapa.",
    "O tipo de evento de conclusão de etapa não está configurado.",
    "O marco Teste de Dons NÃO pode ser concluído manualmente por líderes ou administradores. A conclusão ocorre exclusivamente de forma automática após a finalização legítima do teste pelo membro.",
  ];

  const knownError = knownErrors.find((item) => message.includes(item));

  if (knownError) {
    return {
      status: 400,
      message: knownError,
    };
  }

  if (
    message.includes("spiritual_gifts_test") ||
    message.includes("Teste de Dons")
  ) {
    return {
      status: 400,
      message:
        "O marco Teste de Dons NÃO pode ser concluído manualmente por líderes ou administradores. A conclusão ocorre exclusivamente de forma automática após a finalização legítima do teste pelo membro.",
    };
  }

  if (message.includes("Você não possui permissão")) {
    return {
      status: 403,
      message: "Você não possui permissão para concluir esta etapa.",
    };
  }

  if (message.includes("É necessário estar autenticado")) {
    return {
      status: 401,
      message: "Sua sessão expirou. Entre novamente.",
    };
  }

  if (message.includes("violates foreign key constraint")) {
    return {
      status: 400,
      message:
        "Não foi possível concluir a etapa porque há vínculo de histórico/evento pendente de configuração no banco.",
    };
  }

  if (message.includes("null value in column")) {
    return {
      status: 400,
      message:
        "Não foi possível concluir a etapa por falta de metadado obrigatório no registro de auditoria.",
    };
  }

  return {
    status: 500,
    message: "Não foi possível concluir a etapa da jornada.",
  };
}

export async function handleCompleteMilestone(
  request: NextRequest,
  deps: CompleteMilestoneDependencies = {},
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      {
        message: "Origem da solicitação não autorizada.",
      },
      {
        status: 403,
      },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);

  if (contentLength > 10_000) {
    return NextResponse.json(
      {
        message: "Solicitação muito grande.",
      },
      {
        status: 413,
      },
    );
  }

  let body: CompleteMilestoneBody;

  try {
    body = (await request.json()) as CompleteMilestoneBody;
  } catch {
    return NextResponse.json(
      {
        message: "Dados inválidos.",
      },
      {
        status: 400,
      },
    );
  }

  const personJourneyId = getText(body.personJourneyId, 50);

  const milestoneId = getText(body.milestoneId, 50);

  if (!isValidUuid(personJourneyId) || !isValidUuid(milestoneId)) {
    return NextResponse.json(
      {
        message: "Jornada ou etapa inválida.",
      },
      {
        status: 400,
      },
    );
  }

  const client = deps.supabaseClient ?? (await createServerSupabaseClient());
  const supabase = client as Parameters<typeof resolveCurrentChurchContext>[0] & {
    rpc: (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
  };

  const contextResult =
    deps.contextResult ?? (await resolveCurrentChurchContext(supabase));

  if (!contextResult.ok) {
    return NextResponse.json(
      {
        message: contextResult.reason === "unauthenticated"
          ? "Sua sessão expirou. Entre novamente."
          : "Acesso não autorizado.",
      },
      {
        status: contextResult.reason === "unauthenticated" ? 401 : 403,
      },
    );
  }

  // REGRA CRÍTICA P0: Bloqueio estrito no servidor para conclusão manual do Teste de Dons
  let targetMilestone: { internal_key?: string; completion_type?: string } | null = null;
  if (typeof (supabase as any).from === "function") {
    try {
      const res = await (supabase as any)
        .from("journey_milestones")
        .select("internal_key, completion_type")
        .eq("id", milestoneId)
        .maybeSingle();
      if (!res?.error && res?.data) {
        targetMilestone = res.data;
      } else if (res?.error) {
        const legacyRes = await (supabase as any)
          .from("journey_milestones")
          .select("internal_key")
          .eq("id", milestoneId)
          .maybeSingle();
        targetMilestone = legacyRes?.data || null;
      }
    } catch {
      const legacyRes = await (supabase as any)
        .from("journey_milestones")
        .select("internal_key")
        .eq("id", milestoneId)
        .maybeSingle();
      targetMilestone = legacyRes?.data || null;
    }
  }

  if (
    targetMilestone?.internal_key === "spiritual_gifts_test" ||
    targetMilestone?.internal_key === "spiritual_gifts" ||
    targetMilestone?.internal_key === "descobrir_dons" ||
    targetMilestone?.completion_type === "spiritual_gifts_test"
  ) {
    return NextResponse.json(
      {
        message:
          "O marco Teste de Dons NÃO pode ser concluído manualmente por líderes ou administradores. A conclusão ocorre exclusivamente de forma automática após a finalização legítima do teste pelo membro.",
      },
      {
        status: 400,
      },
    );
  }

  const canUseServerFallback =
    typeof (supabase as { from?: unknown }).from === "function" ||
    Boolean(deps.adminSupabaseClient);

  const { data, error } = await supabase.rpc("complete_journey_milestone", {
    target_person_journey_id: personJourneyId,
    target_milestone_id: milestoneId,
  });

  if (error) {
    const errMessage = error.message || "";
    const errLower = errMessage.toLowerCase();
    const shouldUseServerFallback =
      canUseServerFallback &&
      (errMessage.includes("A etapa informada não é a etapa atual da jornada.") ||
        errMessage.includes("O tipo de evento de conclusão de etapa não está configurado.") ||
        errMessage.includes("A etapa informada não foi encontrada na jornada da pessoa.") ||
        errLower.includes("completed_by") ||
        errLower.includes("event_type_id") ||
        errLower.includes("journey_events") ||
        errLower.includes("violates") ||
        errLower.includes("null value") ||
        errLower.includes("does not exist") ||
        errLower.includes("42883") ||
        errLower.includes("pgrst202") ||
        errLower.includes("could not find"));

    if (shouldUseServerFallback) {
      const adminClient = deps.adminSupabaseClient ?? createAdminSupabaseClient();
      const fallback = await completeMilestoneServerFallback({
        churchId: contextResult.context.churchId,
        authUserId: contextResult.context.authUserId,
        role: contextResult.context.role,
        personJourneyId,
        milestoneId,
        adminClient,
      });

      if (!fallback.ok) {
        return NextResponse.json(
          { message: fallback.message },
          { status: fallback.status },
        );
      }

      const revalidate = deps.revalidate ?? revalidatePath;
      revalidate("/central-pastoral");
      revalidate("/pessoas");
      revalidate(`/pessoas/${fallback.personId}`);

      return NextResponse.json(
        {
          personJourneyId: fallback.personJourneyId,
          personId: fallback.personId,
          completedMilestoneId: fallback.completedMilestoneId,
          completedMilestoneName: fallback.completedMilestoneName,
          nextMilestoneId: fallback.nextMilestoneId,
          nextMilestoneName: fallback.nextMilestoneName,
          progressPercent: fallback.progressPercent,
          journeyCompleted: fallback.journeyCompleted,
          completed: true,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    }

    console.error("Erro ao concluir etapa da jornada:", error.message);

    const safeError = getSafeDatabaseError(error.message);

    return NextResponse.json(
      {
        message: safeError.message,
      },
      {
        status: safeError.status,
      },
    );
  }

  const row = (
    Array.isArray(data) ? data[0] : data
  ) as CompleteMilestoneDatabaseRow | null;

  if (
    !row?.person_journey_id ||
    !row.person_id ||
    !row.completed_milestone_id
  ) {
    return NextResponse.json(
      {
        message: "A conclusão não foi confirmada pelo servidor.",
      },
      {
        status: 500,
      },
    );
  }

  let resolvedNextMilestoneId = row.next_milestone_id;
  let resolvedNextMilestoneName = row.next_milestone_name;
  if (canUseServerFallback) {
    const adjusted = await sanitizePostRpcSpiritualGiftsPointer(
      deps.adminSupabaseClient ?? createAdminSupabaseClient(),
      contextResult.context.churchId,
      row.person_journey_id,
    );
    if (adjusted) {
      resolvedNextMilestoneId = adjusted.nextMilestoneId;
      resolvedNextMilestoneName = adjusted.nextMilestoneName;
    }
  }

  const revalidate = deps.revalidate ?? revalidatePath;
  revalidate("/central-pastoral");
  revalidate("/pessoas");
  revalidate(`/pessoas/${row.person_id}`);

  return NextResponse.json(
    {
      personJourneyId: row.person_journey_id,
      personId: row.person_id,
      completedMilestoneId: row.completed_milestone_id,
      completedMilestoneName: row.completed_milestone_name,
      nextMilestoneId: resolvedNextMilestoneId,
      nextMilestoneName: resolvedNextMilestoneName,
      progressPercent: Number(row.progress_percent ?? 0),
      journeyCompleted: row.journey_completed,
      completed: true,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function POST(request: NextRequest) {
  return handleCompleteMilestone(request);
}
