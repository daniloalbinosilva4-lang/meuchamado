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
  completeMilestoneServerFallback,
  sanitizePostRpcSpiritualGiftsPointer,
} from "@/lib/journey/independent-milestone-lifecycle";
import {
  isSpiritualGiftsMilestone,
  SPIRITUAL_GIFTS_MANUAL_BLOCK_MESSAGE,
} from "@/lib/journey/spiritual-gifts-milestone";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type RpcErrorLike = {
  message: string;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
};

export type CompleteMilestoneDependencies = {
  supabaseClient?: {
    rpc: (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: RpcErrorLike | null }>;
  };
  adminSupabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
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

function isStrictBusinessRejection(message: string): boolean {
  const strictErrors = [
    "É necessário estar autenticado",
    "Você não possui permissão",
    "O marco Teste de Dons",
    "Esta etapa é concluída automaticamente",
    "spiritual_gifts_test",
    "calling_discovery",
    "Descoberta do Chamado",
    "Teste de Dons",
    "A jornada informada não foi encontrada.",
    "Esta etapa já foi concluída anteriormente.",
    "Somente uma etapa em andamento pode ser concluída.",
    "Conclua ou cancele a ação aberta antes de concluir a etapa.",
  ];

  return strictErrors.some((item) => message.includes(item));
}

function getSafeDatabaseError(error: RpcErrorLike | string): {
  status: number;
  message: string;
  errorCode?: string;
  errorDetail?: string;
} {
  const message = typeof error === "string" ? error : (error.message ?? "");
  const code =
    typeof error === "string" ? "" : (error.code?.trim() ?? "");
  const details =
    typeof error === "string" ? "" : (error.details?.trim() ?? "");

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
    message.includes("calling_discovery") ||
    message.includes("Descoberta do Chamado") ||
    message.includes("Teste de Dons")
  ) {
    return {
      status: 400,
      message: SPIRITUAL_GIFTS_MANUAL_BLOCK_MESSAGE,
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

  const rawDetailParts = [
    code ? `[${code}]` : "",
    message.trim(),
    details && !message.includes(details) ? details : "",
  ].filter(Boolean);
  const errorDetail = rawDetailParts.join(" ").slice(0, 300);

  if (message.includes("violates foreign key constraint") || code === "23503") {
    return {
      status: 400,
      message: `Não foi possível concluir a etapa porque há vínculo de histórico/evento pendente de configuração no banco (${errorDetail}).`,
      ...(code ? { errorCode: code } : {}),
      errorDetail,
    };
  }

  if (message.includes("null value in column") || code === "23502") {
    return {
      status: 400,
      message: `Não foi possível concluir a etapa por falta de metadado obrigatório no registro de auditoria (${errorDetail}).`,
      ...(code ? { errorCode: code } : {}),
      errorDetail,
    };
  }

  if (message.toLowerCase().includes("ambiguous") || code === "42702") {
    return {
      status: 500,
      message: `Falha SQL na RPC de conclusão de etapa (${errorDetail}).`,
      ...(code ? { errorCode: code } : {}),
      errorDetail,
    };
  }

  return {
    status: 500,
    message: errorDetail
      ? `Não foi possível concluir a etapa da jornada (${errorDetail}).`
      : "Não foi possível concluir a etapa da jornada.",
    ...(code ? { errorCode: code } : {}),
    ...(errorDetail ? { errorDetail } : {}),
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
    ) => Promise<{ data: unknown; error: RpcErrorLike | null }>;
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

  // REGRA CRÍTICA P0: Bloqueio estrito no servidor para conclusão manual do Teste de Dons / Descoberta do Chamado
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
        message: SPIRITUAL_GIFTS_MANUAL_BLOCK_MESSAGE,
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

    console.error("[api/journey/milestones/complete] Erro na RPC complete_journey_milestone:", {
      code: error.code ?? null,
      message: errMessage,
      details: error.details ?? null,
      hint: error.hint ?? null,
      personJourneyId,
      milestoneId,
    });

    const shouldUseServerFallback =
      canUseServerFallback && !isStrictBusinessRejection(errMessage);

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
        if (fallback.status >= 500) {
          console.error(
            "[api/journey/milestones/complete] Falha no fallback de conclusão de etapa:",
            {
              status: fallback.status,
              message: fallback.message,
              errorCode: fallback.errorCode ?? null,
              errorDetail: fallback.errorDetail ?? null,
              rpcError: errMessage,
              personJourneyId,
              milestoneId,
            },
          );
        }

        return NextResponse.json(
          {
            message: fallback.message,
            ...(fallback.errorCode ? { errorCode: fallback.errorCode } : {}),
            ...(fallback.errorDetail ? { errorDetail: fallback.errorDetail } : {}),
          },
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

    const safeError = getSafeDatabaseError(error);

    return NextResponse.json(
      {
        message: safeError.message,
        ...(safeError.errorCode ? { errorCode: safeError.errorCode } : {}),
        ...(safeError.errorDetail ? { errorDetail: safeError.errorDetail } : {}),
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
