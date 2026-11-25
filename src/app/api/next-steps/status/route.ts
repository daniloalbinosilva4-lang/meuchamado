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
  isSpiritualGiftsMilestone,
  SPIRITUAL_GIFTS_MANUAL_BLOCK_MESSAGE,
} from "@/lib/journey/spiritual-gifts-milestone";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export type ChangeStatusDependencies = {
  supabaseClient?: {
    rpc: (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
  };
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

type ChangeStatusBody = {
  nextStepId?: unknown;
  targetStatus?: unknown;
  cancellationReason?: unknown;
  personJourneyId?: unknown;
  milestoneId?: unknown;
};

type ChangedStatusRow = {
  next_step_id: string;
  person_id: string;
  church_id: string;
  previous_status: string;
  new_status: string;
  journey_completed?: boolean;
};

const allowedStatuses = new Set([
  "in_progress",
  "completed",
  "cancelled",
]);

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
  const relationalErrors = [
    "Parâmetros de jornada incompletos",
    "Próximo passo vinculado a outra jornada",
    "Próximo passo vinculado a outra etapa",
    "O próximo passo pertence a uma pessoa diferente da jornada",
    "O próximo passo pertence a uma igreja diferente da jornada",
    "A etapa informada não é a etapa atual da jornada desta pessoa",
    "Estado da etapa não encontrado para esta jornada",
    "A etapa precisa estar em progresso (in_progress) para ser concluída simultaneamente com a ação"
  ];

  if (relationalErrors.some((item) => message.includes(item))) {
    return {
      status: 400,
      message: "Os dados da ação não correspondem à etapa atual da Jornada.",
    };
  }

  const knownErrors = [
    "O próximo passo não foi encontrado.",
    "Próximo passo não encontrado ou acesso negado.",
    "Jornada não encontrada ou acesso negado.",
    "Situação de destino inválida.",
    "Uma ação concluída ou cancelada não pode ser alterada.",
    "Transição de situação não permitida.",
    "Informe uma justificativa para o cancelamento.",
    "A justificativa deve possuir no máximo 1000 caracteres.",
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
      message: "Você não possui permissão para alterar esta ação.",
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
    message: "Não foi possível atualizar o próximo passo.",
  };
}

export async function handleChangeStatus(
  request: NextRequest,
  deps: ChangeStatusDependencies = {},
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

  const contentLength = Number(
    request.headers.get("content-length") ?? 0,
  );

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

  let body: ChangeStatusBody;

  try {
    body = (await request.json()) as ChangeStatusBody;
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

  const nextStepId = getText(body.nextStepId, 50);
  const targetStatus = getText(body.targetStatus, 30);
  const cancellationReason = getText(
    body.cancellationReason,
    1000,
  );

  if (!isValidUuid(nextStepId)) {
    return NextResponse.json(
      {
        message: "O próximo passo informado é inválido.",
      },
      {
        status: 400,
      },
    );
  }

  if (!allowedStatuses.has(targetStatus)) {
    return NextResponse.json(
      {
        message: "Situação inválida.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    targetStatus === "cancelled" &&
    cancellationReason.length < 5
  ) {
    return NextResponse.json(
      {
        message: "Informe uma justificativa para o cancelamento.",
      },
      {
        status: 400,
      },
    );
  }

  const personJourneyId = body.personJourneyId ? getText(body.personJourneyId, 50) : null;
  const milestoneId = body.milestoneId ? getText(body.milestoneId, 50) : null;

  if ((personJourneyId && !milestoneId) || (!personJourneyId && milestoneId)) {
    return NextResponse.json(
      { message: "Dados inconsistentes para o avanço da jornada." },
      { status: 400 },
    );
  }

  if (personJourneyId && !isValidUuid(personJourneyId)) {
    return NextResponse.json(
      { message: "A jornada informada é inválida." },
      { status: 400 },
    );
  }

  if (milestoneId && !isValidUuid(milestoneId)) {
    return NextResponse.json(
      { message: "A etapa informada é inválida." },
      { status: 400 },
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
      accessStateOverride: deps.billingAccessState,
    },
  );
  if (billingBlock) {
    return billingBlock;
  }

  let data;
  let error;

  if (targetStatus === "completed") {
    // REGRA CRÍTICA P0: Próximo passo nunca pode concluir manualmente Teste de Dons / Descoberta do Chamado
    if (milestoneId && typeof (supabase as { from?: unknown }).from === "function") {
      try {
        const res = await (supabase as any)
          .from("journey_milestones")
          .select("internal_key, completion_type, display_name")
          .eq("id", milestoneId)
          .maybeSingle();
        let targetMilestone = !res?.error ? res?.data : null;
        if (!targetMilestone && res?.error) {
          const legacyRes = await (supabase as any)
            .from("journey_milestones")
            .select("internal_key, display_name")
            .eq("id", milestoneId)
            .maybeSingle();
          targetMilestone = legacyRes?.data ?? null;
        }
        if (isSpiritualGiftsMilestone(targetMilestone)) {
          return NextResponse.json(
            {
              message: SPIRITUAL_GIFTS_MANUAL_BLOCK_MESSAGE,
            },
            { status: 400 },
          );
        }
      } catch {
        // RPC complete_journey_milestone também reforça a Regra P0 no banco
      }
    }

    const res = await supabase.rpc(
      "complete_next_step_with_optional_milestone",
      {
        target_next_step_id: nextStepId,
        target_person_journey_id: personJourneyId,
        target_milestone_id: milestoneId,
      },
    );
    data = res.data;
    error = res.error;
  } else {
    const res = await supabase.rpc(
      "change_next_step_status",
      {
        target_next_step_id: nextStepId,
        target_status: targetStatus,
        cancel_reason:
          targetStatus === "cancelled"
            ? cancellationReason
            : null,
      },
    );
    data = res.data;
    error = res.error;
  }

  if (error) {
    console.error("Erro ao alterar próximo passo.", error);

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
  ) as ChangedStatusRow | null;

  if (
    !row?.next_step_id ||
    !row.person_id ||
    !row.new_status
  ) {
    return NextResponse.json(
      {
        message: "A atualização não foi confirmada pelo servidor.",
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
      nextStepId: row.next_step_id,
      personId: row.person_id,
      previousStatus: row.previous_status,
      newStatus: row.new_status,
      updated: true,
      // If we also completed the milestone, row will contain journey info too
      journeyCompleted: row.journey_completed,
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
  return handleChangeStatus(request);
}
