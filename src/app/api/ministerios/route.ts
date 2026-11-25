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

export interface MinisteriosDependencies {
  supabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
}

type MinistryRow = {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

type MembershipCountRow = {
  ministry_id: string;
  role: string;
};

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

export async function handleGetMinistries(
  request: NextRequest,
  deps?: MinisteriosDependencies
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
    return NextResponse.json({ message: "Você não possui permissão para visualizar ministérios." }, { status: 403 });
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { data: ministriesData, error: ministriesError } = (await supabase
    .from("ministries")
    .select("id, name, description, is_active, created_at, updated_at")
    .eq("church_id", context.churchId)
    .order("is_active", { ascending: false })
    .order("name", { ascending: true })) as { data: MinistryRow[] | null; error: { message: string } | null };

  if (ministriesError) {
    return NextResponse.json({ message: "Não foi possível carregar os ministérios." }, { status: 500 });
  }

  const { data: membershipsData } = (await supabase
    .from("ministry_memberships")
    .select("ministry_id, role")
    .eq("church_id", context.churchId)
    .eq("status", "active")) as { data: MembershipCountRow[] | null; error: unknown };

  const ministries = ministriesData ?? [];
  const memberships = membershipsData ?? [];

  const counts: Record<string, { total: number; leaders: number; members: number }> = {};
  for (const m of memberships) {
    if (!counts[m.ministry_id]) {
      counts[m.ministry_id] = { total: 0, leaders: 0, members: 0 };
    }
    counts[m.ministry_id].total += 1;
    if (m.role === "leader") counts[m.ministry_id].leaders += 1;
    else counts[m.ministry_id].members += 1;
  }

  const enrichedMinistries = ministries.map((min) => ({
    ...min,
    counts: counts[min.id] ?? { total: 0, leaders: 0, members: 0 },
  }));

  return NextResponse.json({ ministries: enrichedMinistries }, { status: 200 });
}

export async function GET(request: NextRequest) {
  return handleGetMinistries(request);
}

export async function handleCreateMinistry(
  request: NextRequest,
  deps?: MinisteriosDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const nameInput = body.name;
  const descriptionInput = body.description;

  if (typeof nameInput !== "string" || !nameInput.trim()) {
    return NextResponse.json({ message: "Informe o nome do ministério." }, { status: 400 });
  }

  const name = nameInput.trim();
  if (name.length > 120) {
    return NextResponse.json({ message: "O nome do ministério é muito longo." }, { status: 400 });
  }

  let description: string | null = null;
  if (descriptionInput !== undefined && descriptionInput !== null) {
    if (typeof descriptionInput !== "string") {
      return NextResponse.json({ message: "Descrição inválida." }, { status: 400 });
    }
    const trimmed = descriptionInput.trim();
    if (trimmed.length > 500) {
      return NextResponse.json({ message: "A descrição é muito longa." }, { status: 400 });
    }
    if (trimmed) {
      description = trimmed;
    }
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
    return NextResponse.json({ message: "Você não possui permissão para criar ministérios." }, { status: 403 });
  }

  const billingBlock = await enforceApiWriteBillingGuard(context, request, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return billingBlock;
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { data, error } = (await supabase
    .from("ministries")
    .insert({
      church_id: context.churchId,
      name,
      description,
      is_active: true,
    })
    .select("id, name, description, is_active, created_at, updated_at")
    .single()) as { data: MinistryRow | null; error: { code?: string; message: string } | null };

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ message: "Já existe um ministério com esse nome nesta igreja." }, { status: 409 });
    }
    return NextResponse.json({ message: "Não foi possível criar o ministério." }, { status: 500 });
  }

  safeRevalidate("/ministerios", deps?.revalidate);

  return NextResponse.json({ ministry: data }, { status: 201 });
}

export async function POST(request: NextRequest) {
  return handleCreateMinistry(request);
}
