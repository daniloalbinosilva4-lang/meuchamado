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
import { startMilestoneServerFallback } from "@/lib/journey/independent-milestone-lifecycle";
import {
  isSpiritualGiftsMilestone,
  SPIRITUAL_GIFTS_MANUAL_START_BLOCK_MESSAGE,
} from "@/lib/journey/spiritual-gifts-milestone";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export type StartMilestoneDependencies = {
  supabaseClient?: {
    rpc: (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
  };
  adminSupabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

type StartMilestoneBody = {
  personJourneyId?: unknown;
  milestoneId?: unknown;
};

type StartMilestoneDatabaseRow = {
  person_journey_id: string;
  person_id: string;
  church_id: string;
  started_milestone_id: string;
  started_milestone_name: string;
  milestone_status: string;
  progress_percent: number | string;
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
    "Somente uma jornada ativa pode ter etapas iniciadas.",
    "Esta etapa já foi concluída anteriormente.",
    "A etapa informada não foi encontrada na jornada da pessoa.",
    "O tipo de evento de início de etapa não está configurado.",
    "O marco Teste de Dons possui ciclo de vida automatizado e não pode ser iniciado manualmente. Direcione o membro para responder ao questionário oficial.",
  ];

  const knownError = knownErrors.find((item) => message.includes(item));

  if (knownError) {
    return {
      status: 400,
      message: knownError,
    };
  }

  if (message.includes("Você não possui permissão")) {
    return {
      status: 403,
      message: "Você não possui permissão para iniciar esta etapa.",
    };
  }

  if (message.includes("É necessário estar autenticado")) {
    return {
      status: 401,
      message: "Sua sessão expirou. Entre novamente.",
    };
  }

  return {
    status: 500,
    message: "Não foi possível iniciar a etapa da jornada.",
  };
}

export async function handleStartMilestone(
  request: NextRequest,
  deps: StartMilestoneDependencies = {},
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

  let body: StartMilestoneBody;

  try {
    body = (await request.json()) as StartMilestoneBody;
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

  const billingBlock = await enforceApiWriteBillingGuard(
    contextResult.context,
    request,
    {
      supabaseClient: deps.supabaseClient,
      adminSupabaseClient: deps.adminSupabaseClient,
      accessStateOverride: deps.billingAccessState,
    },
  );
  if (billingBlock) {
    return billingBlock;
  }

  // REGRA CRÍTICA P0: Bloqueio estrito no servidor para início manual do Teste de Dons / Descoberta do Chamado
  let targetMilestone: {
    internal_key?: string | null;
    completion_type?: string | null;
    display_name?: string | null;
  } | null = null;
  if (typeof (supabase as any).from === "function") {
    try {
      const res = await (supabase as any)
        .from("journey_milestones")
        .select("internal_key, completion_type, display_name")
        .eq("id", milestoneId)
        .maybeSingle();
      if (!res?.error && res?.data) {
        targetMilestone = res.data;
      } else if (res?.error) {
        const legacyRes = await (supabase as any)
          .from("journey_milestones")
          .select("internal_key, display_name")
          .eq("id", milestoneId)
          .maybeSingle();
        targetMilestone = legacyRes?.data || null;
      }
    } catch {
      const legacyRes = await (supabase as any)
        .from("journey_milestones")
        .select("internal_key, display_name")
        .eq("id", milestoneId)
        .maybeSingle();
      targetMilestone = legacyRes?.data || null;
    }
  }

  if (
    targetMilestone?.completion_type === "spiritual_gifts_test" ||
    isSpiritualGiftsMilestone(targetMilestone)
  ) {
    return NextResponse.json(
      {
        message: SPIRITUAL_GIFTS_MANUAL_START_BLOCK_MESSAGE,
      },
      {
        status: 400,
      },
    );
  }

  const { data, error } = await supabase.rpc("start_journey_milestone", {
    target_person_journey_id: personJourneyId,
    target_milestone_id: milestoneId,
  });

  if (error) {
    const canUseServerFallback =
      typeof (supabase as { from?: unknown }).from === "function" ||
      Boolean(deps.adminSupabaseClient);

    const errLower = (error.message || "").toLowerCase();
    const shouldFallback =
      canUseServerFallback &&
      (errLower.includes("start_journey_milestone") ||
        errLower.includes("não foi encontrada na jornada") ||
        errLower.includes("could not find") ||
        errLower.includes("42883") ||
        errLower.includes("event_type_id") ||
        errLower.includes("completed_by"));

    if (shouldFallback) {
      const adminClient = deps.adminSupabaseClient ?? createAdminSupabaseClient();
      const fallback = await startMilestoneServerFallback({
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
          startedMilestoneId: fallback.startedMilestoneId,
          startedMilestoneName: fallback.startedMilestoneName,
          milestoneStatus: fallback.milestoneStatus,
          progressPercent: fallback.progressPercent,
          started: true,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    }

    console.error("Erro ao iniciar etapa da jornada.");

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
  ) as StartMilestoneDatabaseRow | null;

  if (
    !row?.person_journey_id ||
    !row.person_id ||
    !row.started_milestone_id
  ) {
    return NextResponse.json(
      {
        message: "O início da etapa não foi confirmado pelo servidor.",
      },
      {
        status: 500,
      },
    );
  }

  const revalidate = deps.revalidate ?? revalidatePath;
  revalidate("/central-pastoral");
  revalidate("/pessoas");
  revalidate(`/pessoas/${row.person_id}`);

  return NextResponse.json(
    {
      personJourneyId: row.person_journey_id,
      personId: row.person_id,
      startedMilestoneId: row.started_milestone_id,
      startedMilestoneName: row.started_milestone_name,
      milestoneStatus: row.milestone_status,
      progressPercent: Number(row.progress_percent ?? 0),
      started: true,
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
  return handleStartMilestone(request);
}
