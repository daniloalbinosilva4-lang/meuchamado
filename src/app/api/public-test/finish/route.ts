import { type NextRequest } from "next/server";
import {
  deletePublicResultSessionCookie,
  digestPublicResultSessionToken,
  isPublicResultSessionEnabled,
  readPublicResultSessionToken,
} from "@/lib/public-result-session";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  PrivateApiResponse as NextResponse,
} from "@/lib/private-api-response";
import {
  areValidSpiritualGiftIds,
  areValidSpiritualGiftScores,
} from "@/lib/spiritual-gifts-result";

export const dynamic = "force-dynamic";

type FinishTestBody = {
  participantId?: unknown;
  assessmentToken?: unknown;
  answers?: unknown;
  scores?: unknown;
  topGifts?: unknown;
};

type FinishTestDatabaseRow = {
  result_id: string;
  person_id: string;
};

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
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

  const forwardedHost =
    request.headers.get("x-forwarded-host");
  const host =
    forwardedHost ?? request.headers.get("host");

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function areValidAnswers(
  answers: Record<string, unknown>,
): boolean {
  const values = Object.values(answers);

  return (
    values.length === 90 &&
    values.every(
      (value) =>
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 3,
    )
  );
}

function publicSessionUnauthorizedResponse() {
  return NextResponse.json(
    {
      message:
        "Não foi possível autorizar esta sessão de resultado.",
    },
    {
      status: 401,
      headers: {
        "Cache-Control": "no-store",
        Vary: "Cookie",
      },
    },
  );
}

async function finishWithPublicResultSession({
  participantId,
  assessmentToken,
  answers,
  scores,
  topGifts,
}: {
  participantId: string;
  assessmentToken: string;
  answers: Record<string, unknown>;
  scores: Record<string, unknown>;
  topGifts: string[];
}) {
  try {
    const token =
      await readPublicResultSessionToken();

    if (!token) {
      return publicSessionUnauthorizedResponse();
    }

    const digest =
      digestPublicResultSessionToken(token);
    const supabase =
      createAdminSupabaseClient();
    const { data, error } = await supabase.rpc(
      "complete_spiritual_gifts_assessment_with_session",
      {
        session_token_digest: digest,
        target_participant_id: participantId,
        target_access_token: assessmentToken,
        submitted_answers: answers,
        submitted_scores: scores,
        submitted_top_gifts: topGifts,
      },
    );

    if (error?.code === "28000") {
      await deletePublicResultSessionCookie();
      return publicSessionUnauthorizedResponse();
    }

    if (error) {
      console.error(
        "Não foi possível concluir o Teste de Dons com sessão pública via RPC:",
        error.message,
      );

      return NextResponse.json(
        {
          message:
            "O resultado foi calculado, mas não pôde ser sincronizado.",
        },
        { status: 500 },
      );
    }

    const row = (
      Array.isArray(data) ? data[0] : data
    ) as FinishTestDatabaseRow | null;

    if (!row?.result_id || !row.person_id) {
      await deletePublicResultSessionCookie();
      return publicSessionUnauthorizedResponse();
    }

    return NextResponse.json(
      {
        resultId: row.result_id,
        personId: row.person_id,
        synchronized: true,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          Vary: "Cookie",
        },
      },
    );
  } catch {
    console.error(
      "A infraestrutura da sessão pública de resultado não está disponível.",
    );

    return NextResponse.json(
      {
        message:
          "O resultado foi calculado, mas não pôde ser sincronizado.",
      },
      { status: 503 },
    );
  }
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

  const contentLength = Number(
    request.headers.get("content-length") ?? 0,
  );

  if (contentLength > 100_000) {
    return NextResponse.json(
      {
        message: "Solicitação muito grande.",
      },
      {
        status: 413,
      },
    );
  }

  let body: FinishTestBody;

  try {
    body = (await request.json()) as FinishTestBody;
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

  const participantId =
    typeof body.participantId === "string"
      ? body.participantId.trim()
      : "";

  const assessmentToken =
    typeof body.assessmentToken === "string"
      ? body.assessmentToken.trim()
      : "";

  if (
    !isValidUuid(participantId) ||
    !isValidUuid(assessmentToken)
  ) {
    return NextResponse.json(
      {
        message: "Tentativa de teste inválida.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    !isRecord(body.answers) ||
    !areValidAnswers(body.answers)
  ) {
    return NextResponse.json(
      {
        message:
          "O conjunto de respostas está incompleto.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    !areValidSpiritualGiftScores(body.scores)
  ) {
    return NextResponse.json(
      {
        message:
          "As pontuações calculadas são inválidas.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    !areValidSpiritualGiftIds(body.topGifts)
  ) {
    return NextResponse.json(
      {
        message:
          "A ordenação dos dons está inválida.",
      },
      {
        status: 400,
      },
    );
  }

  if (isPublicResultSessionEnabled()) {
    return finishWithPublicResultSession({
      participantId,
      assessmentToken,
      answers: body.answers,
      scores: body.scores,
      topGifts: body.topGifts,
    });
  }

  const supabase =
    await createServerSupabaseClient();

  const { data, error } = await supabase.rpc(
    "complete_spiritual_gifts_assessment",
    {
      target_participant_id: participantId,
      target_access_token: assessmentToken,
      submitted_answers: body.answers,
      submitted_scores: body.scores,
      submitted_top_gifts: body.topGifts,
    },
  );

  if (error) {
    if (
      error.message?.includes("Tentativa inválida") ||
      error.message?.includes("token de acesso incorreto")
    ) {
      return NextResponse.json(
        {
          message: "Tentativa de teste inválida.",
        },
        {
          status: 400,
        },
      );
    }

    console.error(
      "Nao foi possivel concluir o Teste de Dons via RPC oficial:",
      error.message,
    );

    return NextResponse.json(
      {
        message:
          "O resultado foi calculado, mas não pôde ser sincronizado.",
      },
      {
        status: 500,
      },
    );
  }

  const row = (
    Array.isArray(data) ? data[0] : data
  ) as FinishTestDatabaseRow | null;

  if (!row?.result_id || !row.person_id) {
    return NextResponse.json(
      {
        message:
          "O resultado não foi confirmado pelo servidor.",
      },
      {
        status: 500,
      },
    );
  }

  return NextResponse.json(
    {
      resultId: row.result_id,
      personId: row.person_id,
      synchronized: true,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
