import { type NextRequest } from "next/server";
import {
  createPublicResultSessionCredential,
  createPublicResultSessionExpiration,
  deletePublicResultSessionCookie,
  digestPublicResultSessionToken,
  isPublicResultSessionEnabled,
  readPublicResultSessionToken,
  writePublicResultSessionCookie,
} from "@/lib/public-result-session";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  PrivateApiResponse as NextResponse,
} from "@/lib/private-api-response";

export const dynamic = "force-dynamic";

type StartTestBody = {
  name?: unknown;
  whatsapp?: unknown;
  email?: unknown;
  church?: unknown;
  city?: unknown;
  churchId?: unknown;
};

type StartTestDatabaseRow = {
  participant_id: string;
  person_id: string;
  access_token: string;
  reused_existing_person: boolean;
  identity_review_required: boolean;
};

type PublicResultSessionDatabaseRow = {
  session_id: string;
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

async function startWithPublicResultSession({
  churchId,
  name,
  whatsapp,
  email,
  church,
  city,
}: {
  churchId: string;
  name: string;
  whatsapp: string;
  email: string;
  church: string;
  city: string;
}) {
  try {
    const supabase =
      createAdminSupabaseClient();
    let token =
      await readPublicResultSessionToken();
    let digest: string | null = null;
    let shouldWriteCookie = false;

    if (token) {
      digest =
        digestPublicResultSessionToken(token);
      const expiration =
        createPublicResultSessionExpiration();
      const { data, error } = await supabase.rpc(
        "ensure_public_result_session",
        {
          session_token_digest: digest,
          requested_idle_expires_at:
            expiration.idleExpiresAt,
          requested_absolute_expires_at:
            expiration.absoluteExpiresAt,
        },
      );
      const sessionRow = (
        Array.isArray(data) ? data[0] : data
      ) as PublicResultSessionDatabaseRow | null;

      if (error?.code === "28000") {
        await deletePublicResultSessionCookie();
        token = null;
        digest = null;
      } else if (error) {
        console.error(
          "Não foi possível preparar a sessão pública de resultado.",
        );

        return NextResponse.json(
          {
            message:
              "O Teste de Dons está temporariamente indisponível.",
          },
          { status: 503 },
        );
      } else if (!sessionRow?.session_id) {
        await deletePublicResultSessionCookie();
        token = null;
        digest = null;
      }
    }

    if (!token || !digest) {
      const credential =
        createPublicResultSessionCredential();
      const { data, error } = await supabase.rpc(
        "ensure_public_result_session",
        {
          session_token_digest:
            credential.digest,
          requested_idle_expires_at:
            credential.idleExpiresAt,
          requested_absolute_expires_at:
            credential.absoluteExpiresAt,
        },
      );
      const sessionRow = (
        Array.isArray(data) ? data[0] : data
      ) as PublicResultSessionDatabaseRow | null;

      if (error || !sessionRow?.session_id) {
        console.error(
          "Não foi possível criar a sessão pública de resultado.",
        );

        return NextResponse.json(
          {
            message:
              "O Teste de Dons está temporariamente indisponível.",
          },
          { status: 503 },
        );
      }

      token = credential.token;
      digest = credential.digest;
      shouldWriteCookie = true;
    }

    const { data, error } = await supabase.rpc(
      "start_spiritual_gifts_assessment_with_session",
      {
        session_token_digest: digest,
        target_church_id: churchId,
        submitted_name: name,
        submitted_phone: whatsapp,
        submitted_email: email,
        submitted_church_name: church || null,
        submitted_city: city || null,
      },
    );

    if (error) {
      console.error(
        "Não foi possível iniciar o Teste de Dons com sessão pública.",
      );

      return NextResponse.json(
        {
          message:
            "Não foi possível iniciar o teste. Tente novamente.",
        },
        { status: 500 },
      );
    }

    const row = (
      Array.isArray(data) ? data[0] : data
    ) as StartTestDatabaseRow | null;

    if (
      !row?.participant_id ||
      !row.person_id ||
      !row.access_token
    ) {
      await deletePublicResultSessionCookie();

      return NextResponse.json(
        {
          message:
            "Não foi possível autorizar esta sessão de resultado.",
        },
        { status: 401 },
      );
    }

    if (shouldWriteCookie) {
      await writePublicResultSessionCookie(token);
    }

    return NextResponse.json(
      {
        participantId: row.participant_id,
        personId: row.person_id,
        assessmentToken: row.access_token,
        reusedExistingPerson:
          row.reused_existing_person,
        identityReviewRequired:
          row.identity_review_required,
      },
      {
        status: 201,
        headers: {
          "Cache-Control": "no-store",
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
          "O Teste de Dons está temporariamente indisponível.",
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

  if (contentLength > 20_000) {
    return NextResponse.json(
      {
        message: "Solicitação muito grande.",
      },
      {
        status: 413,
      },
    );
  }

  let body: StartTestBody;

  try {
    body = (await request.json()) as StartTestBody;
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

  const rawEnvChurchId = (process.env.PUBLIC_TEST_CHURCH_ID || "").trim();

  // O endpoint público não deve confiar em churchId enviado pelo navegador.
  // Bloqueio de churchId arbitrário enviado pelo cliente:
  if (
    body.churchId !== undefined &&
    body.churchId !== null &&
    body.churchId !== ""
  ) {
    if (
      typeof body.churchId !== "string" ||
      body.churchId.trim() !== rawEnvChurchId
    ) {
      return NextResponse.json(
        {
          message: "Identificador de igreja não autorizado.",
        },
        {
          status: 400,
        },
      );
    }
  }

  // Utilizar exclusivamente PUBLIC_TEST_CHURCH_ID configurado no servidor
  const churchId = rawEnvChurchId;

  if (!churchId || !isValidUuid(churchId)) {
    console.error(
      "PUBLIC_TEST_CHURCH_ID não está configurado.",
    );

    return NextResponse.json(
      {
        message:
          "O Teste de Dons está temporariamente indisponível.",
      },
      {
        status: 503,
      },
    );
  }

  const name = getText(body.name, 150);
  const whatsapp = getText(body.whatsapp, 30);
  const email = getText(body.email, 254).toLowerCase();
  const church = getText(body.church, 150);
  const city = getText(body.city, 150);

  if (!name || !whatsapp || !email) {
    return NextResponse.json(
      {
        message:
          "Nome, WhatsApp e e-mail são obrigatórios.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return NextResponse.json(
      {
        message: "Informe um e-mail válido.",
      },
      {
        status: 400,
      },
    );
  }

  const normalizedPhone = whatsapp.replace(/\D/g, "");

  if (
    normalizedPhone.length < 10 ||
    normalizedPhone.length > 13
  ) {
    return NextResponse.json(
      {
        message: "Informe um WhatsApp válido.",
      },
      {
        status: 400,
      },
    );
  }

  if (isPublicResultSessionEnabled()) {
    return startWithPublicResultSession({
      churchId,
      name,
      whatsapp,
      email,
      church,
      city,
    });
  }

  const supabase =
    await createServerSupabaseClient();

  const { data, error } = await supabase.rpc(
    "start_spiritual_gifts_assessment",
    {
      target_church_id: churchId,
      submitted_name: name,
      submitted_phone: whatsapp,
      submitted_email: email,
      submitted_church_name: church || null,
      submitted_city: city || null,
    },
  );

  if (error) {
    console.error(
      "Nao foi possivel iniciar o Teste de Dons.",
    );

    return NextResponse.json(
      {
        message:
          "Não foi possível iniciar o teste. Tente novamente.",
      },
      {
        status: 500,
      },
    );
  }

  const row = (
    Array.isArray(data) ? data[0] : data
  ) as StartTestDatabaseRow | null;

  if (
    !row?.participant_id ||
    !row.person_id ||
    !row.access_token
  ) {
    console.error(
      "Resposta inválida ao iniciar o teste:",
    );

    return NextResponse.json(
      {
        message:
          "Não foi possível preparar o teste.",
      },
      {
        status: 500,
      },
    );
  }

  return NextResponse.json(
    {
      participantId: row.participant_id,
      personId: row.person_id,
      assessmentToken: row.access_token,
      reusedExistingPerson:
        row.reused_existing_person,
      identityReviewRequired:
        row.identity_review_required,
    },
    {
      status: 201,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
