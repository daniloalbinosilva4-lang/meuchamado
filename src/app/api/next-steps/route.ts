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
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export type CreateNextStepDependencies = {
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

type CreateNextStepBody = {
  personId?: unknown;
  title?: unknown;
  description?: unknown;
  reason?: unknown;
  priority?: unknown;
  dueAt?: unknown;
  responsiblePersonId?: unknown;
  clientRequestId?: unknown;
  milestoneId?: unknown;
  actionKey?: unknown;
};

type CreatedNextStepRow = {
  next_step_id: string;
  person_id: string;
  church_id: string;
};

const allowedPriorities = new Set([
  "low",
  "medium",
  "high",
  "urgent",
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
  const knownErrors = [
    "O título deve possuir pelo menos 3 caracteres.",
    "O título deve possuir no máximo 180 caracteres.",
    "A descrição deve possuir no máximo 2000 caracteres.",
    "O motivo deve possuir no máximo 1500 caracteres.",
    "Prioridade inválida.",
    "O prazo não pode estar no passado.",
    "A pessoa não foi encontrada ou está arquivada.",
    "O responsável não pertence à mesma igreja.",
    "O responsável selecionado não é um usuário interno ativo desta igreja.",
    "Identificador da solicitação não informado.",
  ];

  const knownError = knownErrors.find((item) =>
    message.includes(item),
  );

  if (knownError) {
    return {
      status: 400,
      message: knownError,
    };
  }

  if (message.includes("Você não possui permissão")) {
    return {
      status: 403,
      message:
        "Você não possui permissão para criar próximos passos.",
    };
  }

  if (message.includes("É necessário estar autenticado")) {
    return {
      status: 401,
      message:
        "Sua sessão expirou. Entre novamente.",
    };
  }

  return {
    status: 500,
    message:
      "Não foi possível criar o próximo passo.",
  };
}

export async function handleCreateNextStep(
  request: NextRequest,
  deps: CreateNextStepDependencies = {},
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      {
        message:
          "Origem da solicitação não autorizada.",
      },
      {
        status: 403,
      },
    );
  }

  const contentLength = Number(
    request.headers.get("content-length") ?? 0,
  );

  if (contentLength > 30_000) {
    return NextResponse.json(
      {
        message: "Solicitação muito grande.",
      },
      {
        status: 413,
      },
    );
  }

  let body: CreateNextStepBody;

  try {
    body = (await request.json()) as CreateNextStepBody;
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

  const personId = getText(body.personId, 50);
  const clientRequestId = getText(body.clientRequestId, 50);
  const title = getText(body.title, 180);
  const description = getText(body.description, 2000);
  const reason = getText(body.reason, 1500);
  const priority = getText(body.priority, 20);
  const responsiblePersonId = getText(
    body.responsiblePersonId,
    50,
  );

  if (
    !isValidUuid(personId) ||
    !isValidUuid(clientRequestId)
  ) {
    return NextResponse.json(
      {
        message:
          "Pessoa ou solicitação inválida.",
      },
      {
        status: 400,
      },
    );
  }

  if (title.length < 3) {
    return NextResponse.json(
      {
        message:
          "O título deve possuir pelo menos 3 caracteres.",
      },
      {
        status: 400,
      },
    );
  }

  if (!allowedPriorities.has(priority)) {
    return NextResponse.json(
      {
        message: "Prioridade inválida.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    responsiblePersonId &&
    !isValidUuid(responsiblePersonId)
  ) {
    return NextResponse.json(
      {
        message: "Responsável inválido.",
      },
      {
        status: 400,
      },
    );
  }

  let dueAt: string | null = null;

  if (
    typeof body.dueAt === "string" &&
    body.dueAt.trim()
  ) {
    const parsedDate = new Date(body.dueAt);

    if (Number.isNaN(parsedDate.getTime())) {
      return NextResponse.json(
        {
          message: "Prazo inválido.",
        },
        {
          status: 400,
        },
      );
    }

    if (parsedDate.getTime() <= Date.now()) {
      return NextResponse.json(
        {
          message:
            "O prazo deve ser uma data futura.",
        },
        {
          status: 400,
        },
      );
    }

    dueAt = parsedDate.toISOString();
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

  const milestoneId =
    typeof body.milestoneId === "string" && isValidUuid(body.milestoneId)
      ? body.milestoneId
      : null;

  const actionKey =
    typeof body.actionKey === "string" && body.actionKey.trim()
      ? body.actionKey.trim()
      : null;

  let data: unknown;
  let error: { message: string } | null = null;

  const v2Res = await supabase.rpc(
    "create_manual_next_step_v2",
    {
      target_person_id: personId,
      step_title: title,
      client_request_id: clientRequestId,
      step_description: description || null,
      step_reason: reason || null,
      step_priority: priority,
      step_due_at: dueAt,
      target_responsible_person_id:
        responsiblePersonId || null,
      target_milestone_id: milestoneId || null,
      target_action_key: actionKey || null,
    },
  );

  data = v2Res.data;
  error = v2Res.error;

  // Fallback para RPC legada de 8 parâmetros caso a v2 não exista no schema local
  if (
    error &&
    (error.message.includes("Could not find the function") ||
      error.message.includes("does not exist") ||
      (error as any).code === "42883" ||
      (error as any).code === "PGRST202")
  ) {
    const legacyRes = await supabase.rpc(
      "create_manual_next_step",
      {
        target_person_id: personId,
        step_title: title,
        client_request_id: clientRequestId,
        step_description: description || null,
        step_reason: reason || null,
        step_priority: priority,
        step_due_at: dueAt,
        target_responsible_person_id:
          responsiblePersonId || null,
      },
    );
    data = legacyRes.data;
    error = legacyRes.error;
  }

  if (error) {
    console.error("Erro ao criar próximo passo.");

    const safeError = getSafeDatabaseError(
      error.message,
    );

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
  ) as CreatedNextStepRow | null;

  if (
    !row?.next_step_id ||
    !row.person_id
  ) {
    return NextResponse.json(
      {
        message: "O próximo passo não foi confirmado pelo servidor.",
      },
      {
        status: 500,
      },
    );
  }

  // Sem reconciliação por UPDATE secundário: a criação na v2 já é atômica e definitiva

  const revalidate = deps.revalidate ?? revalidatePath;
  revalidate("/central-pastoral");
  revalidate("/pessoas");
  revalidate(`/pessoas/${row.person_id}`);

  return NextResponse.json(
    {
      nextStepId: row.next_step_id,
      personId: row.person_id,
      created: true,
    },
    {
      status: 201,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function POST(request: NextRequest) {
  return handleCreateNextStep(request);
}
