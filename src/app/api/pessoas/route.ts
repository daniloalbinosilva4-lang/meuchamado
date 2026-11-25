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
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export interface PessoasRouteDependencies {
  supabaseClient?: unknown;
  adminSupabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
}

const VALID_SITUATIONS = ["active", "visitor", "member", "inactive", "archived"] as const;
type PersonSituation = (typeof VALID_SITUATIONS)[number];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host");

  if (!origin) return true;
  if (!host) return false;

  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

interface SupabaseQueryFilter
  extends PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> {
  eq: (col: string, val: unknown) => SupabaseQueryFilter;
  order: (col: string, opts?: { ascending?: boolean }) => SupabaseQueryFilter;
  select: (cols?: string) => SupabaseQueryFilter;
  single: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  maybeSingle: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
}

interface GenericSupabaseClient {
  from: (table: string) => {
    select: (cols?: string) => SupabaseQueryFilter;
    insert: (payload: Record<string, unknown>) => SupabaseQueryFilter;
  };
}

function safeRevalidate(path: string, customRevalidate?: (p: string) => void) {
  if (customRevalidate) {
    customRevalidate(path);
    return;
  }
  try {
    revalidatePath(path);
  } catch {
    // Ignorado em testes unitários fora de runtime Next.js
  }
}

export async function handleGetPeople(
  request: NextRequest,
  deps?: PessoasRouteDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(
      (deps?.supabaseClient as never) ?? (await createServerSupabaseClient())
    ));

  if (!contextResult.ok) {
    return NextResponse.json(
      { message: contextResult.reason === "unauthenticated" ? "Sessão expirada." : "Sem permissão." },
      { status: contextResult.reason === "unauthenticated" ? 401 : 403 }
    );
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return NextResponse.json(
      { message: "Você não possui permissão para visualizar o cadastro de pessoas." },
      { status: 403 }
    );
  }

  const searchParams = request.nextUrl?.searchParams ?? new URL(request.url).searchParams;
  const q = searchParams.get("q")?.trim() || "";
  const situationFilter = searchParams.get("situation")?.trim();

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  let query = supabase
    .from("people")
    .select("id, full_name, preferred_name, email, phone, city, state, situation, photo_url, created_at, updated_at")
    .eq("church_id", context.churchId);

  if (situationFilter && VALID_SITUATIONS.includes(situationFilter as PersonSituation)) {
    query = query.eq("situation", situationFilter);
  }

  query = query.order("full_name", { ascending: true });

  const { data: peopleData, error: peopleError } = (await query) as unknown as {
    data: Array<{
      id: string;
      full_name: string;
      preferred_name: string | null;
      email: string | null;
      phone: string | null;
      city: string | null;
      state: string | null;
      situation: string;
      photo_url: string | null;
      created_at: string;
      updated_at: string;
    }> | null;
    error: { message: string } | null;
  };

  if (peopleError) {
    return NextResponse.json({ message: "Não foi possível carregar a lista de pessoas." }, { status: 500 });
  }

  let items = peopleData ?? [];
  if (q) {
    const lowerQ = q.toLowerCase();
    items = items.filter(
      (p) =>
        p.full_name?.toLowerCase().includes(lowerQ) ||
        p.preferred_name?.toLowerCase().includes(lowerQ) ||
        p.email?.toLowerCase().includes(lowerQ) ||
        p.phone?.includes(lowerQ)
    );
  }

  return NextResponse.json({ people: items, total: items.length }, { status: 200 });
}

export async function GET(request: NextRequest) {
  return handleGetPeople(request);
}

export async function handleCreatePerson(
  request: NextRequest,
  deps?: PessoasRouteDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const fullNameInput = body.full_name ?? body.name;

  if (typeof fullNameInput !== "string" || !fullNameInput.trim()) {
    return NextResponse.json({ message: "O nome da pessoa é obrigatório." }, { status: 400 });
  }

  const fullName = fullNameInput.trim();
  if (fullName.length > 150) {
    return NextResponse.json({ message: "O nome não pode exceder 150 caracteres." }, { status: 400 });
  }

  let preferredName: string | null = null;
  if (body.preferred_name !== undefined && body.preferred_name !== null) {
    if (typeof body.preferred_name !== "string") {
      return NextResponse.json({ message: "Nome preferido inválido." }, { status: 400 });
    }
    const trimmed = body.preferred_name.trim();
    if (trimmed.length > 100) {
      return NextResponse.json({ message: "O nome preferido não pode exceder 100 caracteres." }, { status: 400 });
    }
    preferredName = trimmed || null;
  }

  let email: string | null = null;
  if (body.email !== undefined && body.email !== null) {
    if (typeof body.email !== "string") {
      return NextResponse.json({ message: "E-mail inválido." }, { status: 400 });
    }
    const trimmed = body.email.trim();
    if (trimmed) {
      if (!EMAIL_REGEX.test(trimmed) || trimmed.length > 255) {
        return NextResponse.json({ message: "Formato de e-mail inválido." }, { status: 400 });
      }
      email = trimmed;
    }
  }

  let phone: string | null = null;
  if (body.phone !== undefined && body.phone !== null) {
    if (typeof body.phone !== "string") {
      return NextResponse.json({ message: "Telefone inválido." }, { status: 400 });
    }
    const trimmed = body.phone.trim();
    if (trimmed) {
      if (trimmed.length > 30) {
        return NextResponse.json({ message: "O telefone não pode exceder 30 caracteres." }, { status: 400 });
      }
      phone = trimmed;
    }
  }

  let city: string | null = null;
  if (body.city !== undefined && body.city !== null) {
    if (typeof body.city !== "string") {
      return NextResponse.json({ message: "Cidade inválida." }, { status: 400 });
    }
    const trimmed = body.city.trim();
    if (trimmed.length > 100) {
      return NextResponse.json({ message: "A cidade não pode exceder 100 caracteres." }, { status: 400 });
    }
    city = trimmed || null;
  }

  let state: string | null = null;
  if (body.state !== undefined && body.state !== null) {
    if (typeof body.state !== "string") {
      return NextResponse.json({ message: "Estado inválido." }, { status: 400 });
    }
    const trimmed = body.state.trim();
    if (trimmed.length > 50) {
      return NextResponse.json({ message: "O estado não pode exceder 50 caracteres." }, { status: 400 });
    }
    state = trimmed || null;
  }

  let situation: PersonSituation = "active";
  if (body.situation !== undefined && body.situation !== null) {
    if (typeof body.situation !== "string" || !VALID_SITUATIONS.includes(body.situation as PersonSituation)) {
      return NextResponse.json(
        { message: `Situação inválida. Use uma das opções: ${VALID_SITUATIONS.join(", ")}.` },
        { status: 400 }
      );
    }
    situation = body.situation as PersonSituation;
  }

  const contextResult =
    deps?.contextResult ??
    (await resolveCurrentChurchContext(
      (deps?.supabaseClient as never) ?? (await createServerSupabaseClient())
    ));

  if (!contextResult.ok) {
    return NextResponse.json(
      { message: contextResult.reason === "unauthenticated" ? "Sessão expirada." : "Sem permissão." },
      { status: contextResult.reason === "unauthenticated" ? 401 : 403 }
    );
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);
  if (!isAuthorized) {
    return NextResponse.json(
      { message: "Você não possui permissão para cadastrar pessoas." },
      { status: 403 }
    );
  }

  const billingBlock = await enforceApiWriteBillingGuard(context, request, {
    supabaseClient: deps?.supabaseClient,
    adminSupabaseClient: deps?.adminSupabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return billingBlock;
  }

  const payload = {
    church_id: context.churchId,
    full_name: fullName,
    preferred_name: preferredName,
    email,
    phone,
    city,
    state,
    situation,
    origin: "manual",
    metadata: { created_by_role: context.role },
  };

  const writeClient = (deps?.adminSupabaseClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;

  const { data: newPerson, error: insertError } = (await writeClient
    .from("people")
    .insert(payload)
    .select("id, full_name, preferred_name, email, phone, city, state, situation, photo_url, created_at, updated_at")
    .single()) as unknown as {
    data: Record<string, unknown> | null;
    error: { code?: string; message: string } | null;
  };

  if (insertError) {
    if (insertError.code === "23505") {
      return NextResponse.json(
        { message: "Já existe uma pessoa cadastrada com este e-mail nesta congregação." },
        { status: 409 }
      );
    }
    return NextResponse.json({ message: "Não foi possível cadastrar a pessoa." }, { status: 500 });
  }

  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);

  return NextResponse.json({ person: newPerson }, { status: 201 });
}

export async function POST(request: NextRequest) {
  return handleCreatePerson(request);
}
