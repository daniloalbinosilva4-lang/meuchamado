import {
  deletePublicResultSessionCookie,
  digestPublicResultSessionToken,
  isPublicResultSessionEnabled,
  readPublicResultSessionToken,
} from "@/lib/public-result-session";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  PrivateApiResponse as NextResponse,
} from "@/lib/private-api-response";
import {
  areValidSpiritualGiftIds,
  areValidSpiritualGiftScores,
} from "@/lib/spiritual-gifts-result";

export const dynamic = "force-dynamic";

type LatestResultDatabaseRow = {
  scores: unknown;
  top_gifts: unknown;
  completed_at: string;
};

const privateResponseHeaders = {
  "Cache-Control": "no-store",
  Vary: "Cookie",
};

function unauthorizedResponse() {
  return NextResponse.json(
    {
      message:
        "Não foi possível autorizar esta sessão de resultado.",
    },
    {
      status: 401,
      headers: privateResponseHeaders,
    },
  );
}

export async function GET() {
  if (!isPublicResultSessionEnabled()) {
    return NextResponse.json(
      {
        message:
          "A recuperação remota de resultados ainda não está disponível.",
      },
      {
        status: 503,
        headers: privateResponseHeaders,
      },
    );
  }

  try {
    const token =
      await readPublicResultSessionToken();

    if (!token) {
      return unauthorizedResponse();
    }

    const digest =
      digestPublicResultSessionToken(token);
    const supabase =
      createAdminSupabaseClient();
    const { data, error } = await supabase.rpc(
      "get_latest_public_spiritual_gifts_result",
      {
        session_token_digest: digest,
      },
    );

    if (error?.code === "28000") {
      await deletePublicResultSessionCookie();
      return unauthorizedResponse();
    }

    if (error) {
      console.error(
        "Não foi possível recuperar o resultado da sessão pública.",
      );

      return NextResponse.json(
        {
          message:
            "Não foi possível recuperar o resultado.",
        },
        {
          status: 500,
          headers: privateResponseHeaders,
        },
      );
    }

    const row = (
      Array.isArray(data) ? data[0] : data
    ) as LatestResultDatabaseRow | null;

    if (!row) {
      return NextResponse.json(
        {
          message:
            "Nenhum resultado está disponível para esta sessão.",
        },
        {
          status: 404,
          headers: privateResponseHeaders,
        },
      );
    }

    if (
      !areValidSpiritualGiftScores(row.scores) ||
      !areValidSpiritualGiftIds(row.top_gifts) ||
      typeof row.completed_at !== "string" ||
      Number.isNaN(Date.parse(row.completed_at))
    ) {
      console.error(
        "O resultado da sessão pública possui formato inválido.",
      );

      return NextResponse.json(
        {
          message:
            "Não foi possível recuperar o resultado.",
        },
        {
          status: 500,
        },
      );
    }

    return NextResponse.json(
      {
        scores: row.scores,
        topGifts: row.top_gifts,
        completedAt: row.completed_at,
      },
      {
        status: 200,
        headers: privateResponseHeaders,
      },
    );
  } catch {
    console.error(
      "A infraestrutura da sessão pública de resultado não está disponível.",
    );

    return NextResponse.json(
      {
        message:
          "A recuperação remota de resultados está temporariamente indisponível.",
      },
      {
        status: 503,
        headers: privateResponseHeaders,
      },
    );
  }
}
