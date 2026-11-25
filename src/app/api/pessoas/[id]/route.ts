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

export interface PessoaDetailDependencies {
  supabaseClient?: unknown;
  adminSupabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
}

export type PersonRouteParam =
  | { id: string }
  | Promise<{ id: string }>
  | { params: Promise<{ id: string }> | { id: string } };

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const VALID_SITUATIONS = ["active", "visitor", "member", "inactive", "archived"] as const;
type PersonSituation = (typeof VALID_SITUATIONS)[number];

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

async function resolveRouteId(input: PersonRouteParam): Promise<string | undefined> {
  const resolved = await input;
  if (resolved && typeof resolved === "object" && "params" in resolved) {
    const inner = await (resolved as { params: Promise<{ id: string }> | { id: string } }).params;
    return inner?.id;
  }
  return (resolved as { id?: string })?.id;
}

interface SupabaseQueryFilter
  extends PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> {
  eq: (col: string, val: unknown) => SupabaseQueryFilter;
  in: (col: string, vals: unknown[]) => SupabaseQueryFilter;
  order: (col: string, opts?: { ascending?: boolean }) => SupabaseQueryFilter;
  select: (cols?: string) => SupabaseQueryFilter;
  single: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  maybeSingle: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
}

interface GenericSupabaseClient {
  from: (table: string) => {
    select: (cols?: string) => SupabaseQueryFilter;
    update: (payload: Record<string, unknown>) => SupabaseQueryFilter;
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

export async function handleGetPerson(
  request: NextRequest,
  params: PersonRouteParam,
  deps?: PessoaDetailDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const id = await resolveRouteId(params);
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ message: "Identificador de pessoa inválido." }, { status: 400 });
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
      { message: "Você não possui permissão para visualizar o perfil desta pessoa." },
      { status: 403 }
    );
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { data: personData, error: personError } = (await supabase
    .from("people")
    .select("id, church_id, full_name, preferred_name, email, phone, birth_date, city, state, photo_url, origin, situation, created_at, updated_at")
    .eq("id", id)
    .eq("church_id", context.churchId)
    .maybeSingle()) as unknown as {
    data: Record<string, unknown> | null;
    error: { message: string } | null;
  };

  if (personError || !personData) {
    return NextResponse.json({ message: "Pessoa não encontrada." }, { status: 404 });
  }

  const [journeyResult, nextStepsResult, membershipsResult] = await Promise.all([
    supabase
      .from("person_journeys")
      .select("id, status, progress_percent, current_milestone_id")
      .eq("church_id", context.churchId)
      .eq("person_id", id)
      .maybeSingle(),
    supabase
      .from("next_steps")
      .select("id, title, priority, status, due_at, created_at")
      .eq("church_id", context.churchId)
      .eq("person_id", id),
    supabase
      .from("ministry_memberships")
      .select("id, ministry_id, role, status, joined_at, ministries(name, is_active)")
      .eq("church_id", context.churchId)
      .eq("person_id", id)
      .eq("status", "active"),
  ]);

  const journey = (journeyResult as unknown as { data: Record<string, unknown> | null }).data;
  const nextSteps = ((nextStepsResult as unknown as { data: unknown[] | null }).data ?? []) as Array<Record<string, unknown>>;
  const memberships = ((membershipsResult as unknown as { data: unknown[] | null }).data ?? []) as Array<Record<string, unknown>>;

  const activeNextSteps = nextSteps.filter(
    (step) => step.status === "pending" || step.status === "in_progress"
  );

  return NextResponse.json(
    {
      person: personData,
      journey: journey ?? null,
      activeNextStepsCount: activeNextSteps.length,
      activeNextSteps,
      activeMinistries: memberships,
    },
    { status: 200 }
  );
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleGetPerson(request, context.params);
}

export async function handleUpdatePerson(
  request: NextRequest,
  params: PersonRouteParam,
  deps?: PessoaDetailDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const id = await resolveRouteId(params);
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ message: "Identificador de pessoa inválido." }, { status: 400 });
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const updates: Record<string, unknown> = {};

  if (body.full_name !== undefined || body.name !== undefined) {
    const nameVal = body.full_name ?? body.name;
    if (typeof nameVal !== "string" || !nameVal.trim()) {
      return NextResponse.json({ message: "O nome não pode ser vazio." }, { status: 400 });
    }
    const trimmed = nameVal.trim();
    if (trimmed.length > 150) {
      return NextResponse.json({ message: "O nome não pode exceder 150 caracteres." }, { status: 400 });
    }
    updates.full_name = trimmed;
  }

  if (body.preferred_name !== undefined) {
    if (body.preferred_name !== null && typeof body.preferred_name !== "string") {
      return NextResponse.json({ message: "Nome preferido inválido." }, { status: 400 });
    }
    const trimmed = typeof body.preferred_name === "string" ? body.preferred_name.trim() : "";
    if (trimmed.length > 100) {
      return NextResponse.json({ message: "O nome preferido não pode exceder 100 caracteres." }, { status: 400 });
    }
    updates.preferred_name = trimmed || null;
  }

  if (body.email !== undefined) {
    if (body.email !== null && typeof body.email !== "string") {
      return NextResponse.json({ message: "E-mail inválido." }, { status: 400 });
    }
    const trimmed = typeof body.email === "string" ? body.email.trim() : "";
    if (trimmed) {
      if (!EMAIL_REGEX.test(trimmed) || trimmed.length > 255) {
        return NextResponse.json({ message: "Formato de e-mail inválido." }, { status: 400 });
      }
      updates.email = trimmed;
    } else {
      updates.email = null;
    }
  }

  if (body.phone !== undefined) {
    if (body.phone !== null && typeof body.phone !== "string") {
      return NextResponse.json({ message: "Telefone inválido." }, { status: 400 });
    }
    const trimmed = typeof body.phone === "string" ? body.phone.trim() : "";
    if (trimmed.length > 30) {
      return NextResponse.json({ message: "O telefone não pode exceder 30 caracteres." }, { status: 400 });
    }
    updates.phone = trimmed || null;
  }

  if (body.birth_date !== undefined) {
    if (body.birth_date !== null && typeof body.birth_date !== "string") {
      return NextResponse.json({ message: "Data de nascimento inválida." }, { status: 400 });
    }
    const trimmed = typeof body.birth_date === "string" ? body.birth_date.trim() : "";
    if (trimmed) {
      if (!DATE_REGEX.test(trimmed) || isNaN(new Date(trimmed).getTime())) {
        return NextResponse.json({ message: "Data de nascimento inválida (use AAAA-MM-DD)." }, { status: 400 });
      }
      updates.birth_date = trimmed;
    } else {
      updates.birth_date = null;
    }
  }

  if (body.city !== undefined) {
    if (body.city !== null && typeof body.city !== "string") {
      return NextResponse.json({ message: "Cidade inválida." }, { status: 400 });
    }
    const trimmed = typeof body.city === "string" ? body.city.trim() : "";
    if (trimmed.length > 100) {
      return NextResponse.json({ message: "A cidade não pode exceder 100 caracteres." }, { status: 400 });
    }
    updates.city = trimmed || null;
  }

  if (body.state !== undefined) {
    if (body.state !== null && typeof body.state !== "string") {
      return NextResponse.json({ message: "Estado inválido." }, { status: 400 });
    }
    const trimmed = typeof body.state === "string" ? body.state.trim() : "";
    if (trimmed.length > 50) {
      return NextResponse.json({ message: "O estado não pode exceder 50 caracteres." }, { status: 400 });
    }
    updates.state = trimmed || null;
  }

  if (body.situation !== undefined) {
    if (
      typeof body.situation !== "string" ||
      !VALID_SITUATIONS.includes(body.situation as PersonSituation)
    ) {
      return NextResponse.json(
        { message: `Situação inválida. Use uma das opções: ${VALID_SITUATIONS.join(", ")}.` },
        { status: 400 }
      );
    }
    updates.situation = body.situation;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ message: "Nenhum campo válido para atualização informado." }, { status: 400 });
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
      { message: "Você não possui permissão para editar os dados desta pessoa." },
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

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  // Verifica existência da pessoa no tenant ativo
  const { data: existingPerson, error: existingError } = (await supabase
    .from("people")
    .select("id, situation")
    .eq("id", id)
    .eq("church_id", context.churchId)
    .maybeSingle()) as unknown as {
    data: { id: string; situation: string } | null;
    error: { message: string } | null;
  };

  if (existingError || !existingPerson) {
    return NextResponse.json({ message: "Pessoa não encontrada para atualização." }, { status: 404 });
  }

  updates.updated_at = new Date().toISOString();

  const writeClient = (deps?.adminSupabaseClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;

  const { data: updatedPerson, error: updateError } = (await writeClient
    .from("people")
    .update(updates)
    .eq("id", id)
    .eq("church_id", context.churchId)
    .select("id, full_name, preferred_name, email, phone, birth_date, city, state, situation, photo_url, updated_at")
    .maybeSingle()) as unknown as {
    data: Record<string, unknown> | null;
    error: { message: string } | null;
  };

  if (updateError || !updatedPerson) {
    return NextResponse.json({ message: "Não foi possível atualizar os dados da pessoa." }, { status: 500 });
  }

  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate(`/pessoas/${id}`, deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);

  return NextResponse.json({ person: updatedPerson }, { status: 200 });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdatePerson(request, context.params);
}
