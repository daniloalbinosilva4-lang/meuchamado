import { NextResponse, type NextRequest } from "next/server";
import {
  ACTIVE_CHURCH_COOKIE,
  getActiveChurchCookieOptions,
} from "@/lib/auth/active-church-cookie";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type ProfileLookupResult = {
  data: { status?: string } | null;
  error: { message: string } | null;
};

type MembershipLookupResult = {
  data: { id: string; role: string } | null;
  error: { message: string } | null;
};

type SelectChurchClient = {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: string) => {
    select: (fields: string) => {
      eq: (col: string, val: unknown) => {
        maybeSingle: () => Promise<ProfileLookupResult>;
        eq: (col2: string, val2: unknown) => {
          eq: (col3: string, val3: unknown) => {
            not: (col4: string, op: string, val4: unknown) => {
              maybeSingle: () => Promise<MembershipLookupResult>;
              order?: (
                orderCol: string,
                opts?: { ascending?: boolean },
              ) => {
                limit: (count: number) => {
                  maybeSingle: () => Promise<MembershipLookupResult>;
                };
              };
            };
          };
        };
      };
    };
  };
};

export type SelectChurchDependencies = {
  supabaseClient?: SelectChurchClient;
  adminClient?: SelectChurchClient | null;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUUID(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

function tryCreateAdminClient(): SelectChurchClient | null {
  try {
    return createAdminSupabaseClient() as unknown as SelectChurchClient;
  } catch {
    return null;
  }
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  const candidateHosts = [
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim(),
    request.headers.get("host")?.split(",")[0]?.trim(),
    request.nextUrl.host,
  ]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLowerCase());

  if (candidateHosts.length === 0) return false;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const originHostname = new URL(origin).hostname.toLowerCase();
    return candidateHosts.some(
      (candidate) =>
        originHost === candidate ||
        originHost === candidate.split(":")[0] ||
        originHostname === candidate.split(":")[0],
    );
  } catch {
    return false;
  }
}

async function queryUserProfile(
  client: SelectChurchClient,
  authUserId: string,
): Promise<ProfileLookupResult> {
  return client
    .from("user_profiles")
    .select("status")
    .eq("auth_user_id", authUserId)
    .maybeSingle();
}

async function queryActiveMembership(
  client: SelectChurchClient,
  authUserId: string,
  churchId: string,
  preferOrderedLimit = false,
): Promise<MembershipLookupResult> {
  const baseQuery = client
    .from("church_memberships")
    .select("id, role")
    .eq("auth_user_id", authUserId)
    .eq("church_id", churchId)
    .eq("status", "active")
    .not("accepted_at", "is", null);

  if (preferOrderedLimit && typeof baseQuery.order === "function") {
    return baseQuery.order("is_primary", { ascending: false }).limit(1).maybeSingle();
  }

  return baseQuery.maybeSingle();
}

export async function handleSelectChurch(
  request: NextRequest,
  deps: SelectChurchDependencies = {},
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Origem não permitida." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const client =
    deps.supabaseClient ?? (await createServerSupabaseClient());
  const supabase = client as unknown as SelectChurchClient;
  const adminClient =
    deps.adminClient !== undefined
      ? deps.adminClient
      : deps.supabaseClient
        ? null
        : tryCreateAdminClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json(
      { error: "Sessão não autenticada." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawChurchId =
    body && typeof body === "object" && "churchId" in body
      ? (body as { churchId: unknown }).churchId
      : null;

  if (!isValidUUID(rawChurchId)) {
    return NextResponse.json(
      { error: "Identificador de igreja inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const churchId = rawChurchId.trim();

  let [profileResult, membershipResult] = await Promise.all([
    queryUserProfile(supabase, user.id),
    queryActiveMembership(supabase, user.id, churchId),
  ]);

  if ((profileResult.error || !profileResult.data) && adminClient) {
    const adminProfileResult = await queryUserProfile(adminClient, user.id);
    if (!adminProfileResult.error && adminProfileResult.data) {
      profileResult = adminProfileResult;
    }
  }

  if (
    profileResult.error ||
    !profileResult.data ||
    profileResult.data.status !== "active"
  ) {
    return NextResponse.json(
      { error: "Perfil inativo ou não autorizado." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  if ((membershipResult.error || !membershipResult.data) && adminClient) {
    const adminMembershipResult = await queryActiveMembership(
      adminClient,
      user.id,
      churchId,
      true,
    );
    if (!adminMembershipResult.error && adminMembershipResult.data) {
      membershipResult = adminMembershipResult;
    }
  }

  if (membershipResult.error || !membershipResult.data) {
    return NextResponse.json(
      { error: "Acesso não autorizado para esta igreja." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const membership = membershipResult.data;

  const response = NextResponse.json(
    { ok: true, churchId, role: membership.role },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );

  response.cookies.set(
    ACTIVE_CHURCH_COOKIE,
    churchId,
    getActiveChurchCookieOptions(),
  );

  return response;
}

export async function POST(request: NextRequest) {
  return handleSelectChurch(request);
}

export async function handleDeleteActiveChurch(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Origem não permitida." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );

  response.cookies.set(ACTIVE_CHURCH_COOKIE, "", {
    ...getActiveChurchCookieOptions(),
    maxAge: 0,
  });

  return response;
}

export async function DELETE(request: NextRequest) {
  return handleDeleteActiveChurch(request);
}
