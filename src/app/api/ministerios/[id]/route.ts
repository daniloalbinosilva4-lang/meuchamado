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

export interface MinisteriosDetailDependencies {
  supabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    update: (payload: Record<string, unknown>) => SupabaseQueryFilter;
    delete: () => SupabaseQueryFilter;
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

export type MinistryRouteParam =
  | { id: string }
  | Promise<{ id: string }>
  | { params: Promise<{ id: string }> | { id: string } };

async function resolveRouteId(input: MinistryRouteParam): Promise<string | undefined> {
  const resolved = await input;
  if (resolved && typeof resolved === "object" && "params" in resolved) {
    const inner = await (resolved as { params: Promise<{ id: string }> | { id: string } }).params;
    return inner?.id;
  }
  return (resolved as { id?: string })?.id;
}

export async function handleGetMinistry(
  request: NextRequest,
  params: MinistryRouteParam,
  deps?: MinisteriosDetailDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const id = await resolveRouteId(params);
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ message: "Identificador de ministério inválido." }, { status: 400 });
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

  const { data: ministry, error: ministryError } = (await supabase
    .from("ministries")
    .select("id, name, description, is_active, created_at, updated_at")
    .eq("id", id)
    .eq("church_id", context.churchId)
    .maybeSingle()) as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (ministryError || !ministry) {
    return NextResponse.json({ message: "Ministério não encontrado." }, { status: 404 });
  }

  const { data: memberships } = (await supabase
    .from("ministry_memberships")
    .select("id, role, person_id, status, joined_at, ended_at, people(id, full_name, photo_url)")
    .eq("ministry_id", id)
    .eq("church_id", context.churchId)) as { data: unknown[] | null; error: unknown };

  return NextResponse.json({ ministry, memberships: memberships ?? [] }, { status: 200 });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleGetMinistry(request, context.params);
}

export async function handleUpdateMinistry(
  request: NextRequest,
  params: MinistryRouteParam,
  deps?: MinisteriosDetailDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const id = await resolveRouteId(params);
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ message: "Identificador de ministério inválido." }, { status: 400 });
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const updates: Record<string, unknown> = {};

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ message: "O nome do ministério não pode ser vazio." }, { status: 400 });
    }
    const trimmed = body.name.trim();
    if (trimmed.length > 120) {
      return NextResponse.json({ message: "O nome do ministério é muito longo." }, { status: 400 });
    }
    updates.name = trimmed;
  }

  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== "string") {
      return NextResponse.json({ message: "Descrição inválida." }, { status: 400 });
    }
    const trimmed = typeof body.description === "string" ? body.description.trim() : "";
    if (trimmed.length > 500) {
      return NextResponse.json({ message: "A descrição é muito longa." }, { status: 400 });
    }
    updates.description = trimmed || null;
  }

  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") {
      return NextResponse.json({ message: "Campo is_active deve ser booleano." }, { status: 400 });
    }
    updates.is_active = body.is_active;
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
    return NextResponse.json({ message: "Você não possui permissão para editar ministérios." }, { status: 403 });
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
    .update(updates)
    .eq("id", id)
    .eq("church_id", context.churchId)
    .select("id, name, description, is_active, updated_at")
    .maybeSingle()) as { data: Record<string, unknown> | null; error: { code?: string; message: string } | null };

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ message: "Já existe um ministério com esse nome nesta igreja." }, { status: 409 });
    }
    return NextResponse.json({ message: "Não foi possível atualizar o ministério." }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ message: "Ministério não encontrado para atualização." }, { status: 404 });
  }

  safeRevalidate("/ministerios", deps?.revalidate);
  safeRevalidate(`/ministerios/${id}`, deps?.revalidate);

  return NextResponse.json({ ministry: data }, { status: 200 });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdateMinistry(request, context.params);
}

export async function handleDeleteMinistry(
  request: NextRequest,
  params: MinistryRouteParam,
  deps?: MinisteriosDetailDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const id = await resolveRouteId(params);
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ message: "Identificador de ministério inválido." }, { status: 400 });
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
    return NextResponse.json({ message: "Você não possui permissão para inativar ministérios." }, { status: 403 });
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
    .update({ is_active: false })
    .eq("id", id)
    .eq("church_id", context.churchId)
    .select("id")
    .maybeSingle()) as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (error) {
    return NextResponse.json({ message: "Não foi possível inativar o ministério." }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ message: "Ministério não encontrado." }, { status: 404 });
  }

  safeRevalidate("/ministerios", deps?.revalidate);
  safeRevalidate(`/ministerios/${id}`, deps?.revalidate);

  return NextResponse.json({ message: "Ministério inativado com sucesso." }, { status: 200 });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleDeleteMinistry(request, context.params);
}
