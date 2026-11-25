import { revalidatePath } from "next/cache";
import {
  NextResponse,
  type NextRequest,
} from "next/server";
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

export type AssignResponsibleDependencies = {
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

type AssignResponsibleBody = {
  personJourneyId?: unknown;
  membershipId?: unknown;
  responsiblePersonId?: unknown;
};

type AssignResponsibleDatabaseRow = {
  person_journey_id: string;
  person_id: string;
  church_id: string;
  previous_responsible_person_id: string | null;
  responsible_person_id: string | null;
  responsible_name: string | null;
  assignment_cleared: boolean;
};

function getText(
  value: unknown,
  maximumLength: number,
): string {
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

function isSameOrigin(
  request: NextRequest,
): boolean {
  const origin =
    request.headers.get("origin");

  if (!origin) {
    return true;
  }

  const forwardedHost =
    request.headers.get(
      "x-forwarded-host",
    );

  const host =
    forwardedHost ??
    request.headers.get("host");

  if (!host) {
    return false;
  }

  try {
    return (
      new URL(origin).host === host
    );
  } catch {
    return false;
  }
}

function getSafeDatabaseError(
  message: string,
): {
  status: number;
  message: string;
} {
  const knownErrors = [
    "A jornada informada não foi encontrada.",
    "Não é possível alterar o responsável de uma jornada encerrada.",
    "O líder selecionado não está disponível para esta igreja.",
    "O tipo de evento de responsável não está configurado.",
  ];

  const knownError = knownErrors.find(
    (item) => message.includes(item),
  );

  if (knownError) {
    return {
      status: 400,
      message: knownError,
    };
  }

  if (
    message.includes(
      "Você não possui permissão",
    )
  ) {
    return {
      status: 403,
      message:
        "Você não possui permissão para definir o responsável.",
    };
  }

  if (
    message.includes(
      "É necessário estar autenticado",
    )
  ) {
    return {
      status: 401,
      message:
        "Sua sessão expirou. Entre novamente.",
    };
  }

  return {
    status: 500,
    message:
      "Não foi possível definir o responsável pela jornada.",
  };
}

export async function handleAssignResponsible(
  request: NextRequest,
  deps: AssignResponsibleDependencies = {},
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
    request.headers.get(
      "content-length",
    ) ?? 0,
  );

  if (contentLength > 10_000) {
    return NextResponse.json(
      {
        message:
          "Solicitação muito grande.",
      },
      {
        status: 413,
      },
    );
  }

  let body: AssignResponsibleBody;

  try {
    body =
      (await request.json()) as
        AssignResponsibleBody;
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

  const personJourneyId = getText(
    body.personJourneyId,
    50,
  );

  const membershipId =
    body.membershipId === null ||
    body.membershipId === undefined ||
    body.membershipId === ""
      ? null
      : getText(body.membershipId, 50);

  const responsiblePersonId =
    body.responsiblePersonId === null ||
    body.responsiblePersonId === undefined ||
    body.responsiblePersonId === ""
      ? null
      : getText(body.responsiblePersonId, 50);

  const targetSelectionId = membershipId ?? responsiblePersonId;

  if (
    !isValidUuid(personJourneyId)
  ) {
    return NextResponse.json(
      {
        message: "Jornada inválida.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    targetSelectionId &&
    !isValidUuid(targetSelectionId)
  ) {
    return NextResponse.json(
      {
        message:
          "Líder selecionado inválido.",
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
      accessStateOverride: deps.billingAccessState,
    },
  );
  if (billingBlock) {
    return billingBlock;
  }

  const { data, error } =
    await supabase.rpc(
      "assign_journey_responsible",
      {
        target_person_journey_id:
          personJourneyId,

        target_membership_id:
          targetSelectionId,
      },
    );

  if (error) {
    console.error("Erro ao definir responsável.");

    const safeError =
      getSafeDatabaseError(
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
    Array.isArray(data)
      ? data[0]
      : data
  ) as AssignResponsibleDatabaseRow | null;

  if (
    !row?.person_journey_id ||
    !row.person_id
  ) {
    return NextResponse.json(
      {
        message:
          "A atribuição não foi confirmada pelo servidor.",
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
      personJourneyId:
        row.person_journey_id,

      personId: row.person_id,

      previousResponsiblePersonId:
        row.previous_responsible_person_id,

      responsiblePersonId:
        row.responsible_person_id,

      responsibleName:
        row.responsible_name,

      assignmentCleared:
        row.assignment_cleared,

      assigned: true,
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
  return handleAssignResponsible(request);
}
