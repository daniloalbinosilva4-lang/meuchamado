import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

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
    "Somente uma etapa em andamento pode ser concluída.",
    "Conclua ou cancele a ação aberta antes de concluir a etapa.",
    "O tipo de evento de conclusão de etapa não está configurado.",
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
      message: "Você não possui permissão para concluir esta etapa.",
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
    message: "Não foi possível concluir a etapa da jornada.",
  };
}

export async function POST(request: NextRequest) {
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

  const supabase = await createServerSupabaseClient();

  const contextResult =
    await resolveCurrentChurchContext(supabase);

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

  const { data, error } = await supabase.rpc("complete_journey_milestone", {
    target_person_journey_id: personJourneyId,
    target_milestone_id: milestoneId,
  });

  if (error) {
    console.error("Erro ao concluir etapa da jornada.");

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

  revalidatePath("/central-pastoral");
  revalidatePath("/pessoas");
  revalidatePath(`/pessoas/${row.person_id}`);

  return NextResponse.json(
    {
      personJourneyId: row.person_journey_id,
      personId: row.person_id,
      completedMilestoneId: row.completed_milestone_id,
      completedMilestoneName: row.completed_milestone_name,
      nextMilestoneId: row.next_milestone_id,
      nextMilestoneName: row.next_milestone_name,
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
