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

export interface MinistryMembersDependencies {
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

export async function handleAddMember(
  request: NextRequest,
  params: MinistryRouteParam,
  deps?: MinistryMembersDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const ministryId = await resolveRouteId(params);
  if (!ministryId || !UUID_REGEX.test(ministryId)) {
    return NextResponse.json({ message: "Identificador de ministério inválido." }, { status: 400 });
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const personId = body.personId;
  const role = body.role;

  if (typeof personId !== "string" || !UUID_REGEX.test(personId)) {
    return NextResponse.json({ message: "Identificador de pessoa inválido." }, { status: 400 });
  }

  if (role !== "leader" && role !== "member") {
    return NextResponse.json({ message: "Função inválida. Use 'leader' ou 'member'." }, { status: 400 });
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
    return NextResponse.json({ message: "Você não possui permissão para gerenciar voluntários em ministérios." }, { status: 403 });
  }

  const billingBlock = await enforceApiWriteBillingGuard(context, request, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return billingBlock;
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const [{ data: ministry }, { data: person }] = (await Promise.all([
    supabase
      .from("ministries")
      .select("id, is_active")
      .eq("id", ministryId)
      .eq("church_id", context.churchId)
      .maybeSingle(),
    supabase
      .from("people")
      .select("id, situation")
      .eq("id", personId)
      .eq("church_id", context.churchId)
      .maybeSingle(),
  ])) as [
    { data: { id: string; is_active: boolean } | null },
    { data: { id: string; situation: string } | null }
  ];

  if (!ministry) {
    return NextResponse.json({ message: "Ministério não encontrado nesta igreja." }, { status: 404 });
  }
  if (!ministry.is_active) {
    return NextResponse.json({ message: "Não é possível vincular pessoas a um ministério inativo." }, { status: 400 });
  }

  if (!person) {
    return NextResponse.json({ message: "Pessoa não encontrada nesta igreja." }, { status: 404 });
  }
  if (person.situation === "archived") {
    return NextResponse.json({ message: "Pessoas arquivadas não podem ser vinculadas a ministérios." }, { status: 400 });
  }

  const { data: existing } = (await supabase
    .from("ministry_memberships")
    .select("id")
    .eq("ministry_id", ministryId)
    .eq("person_id", personId)
    .eq("church_id", context.churchId)
    .eq("status", "active")
    .maybeSingle()) as { data: { id: string } | null };

  if (existing) {
    return NextResponse.json({ message: "A pessoa já possui um vínculo ativo neste ministério." }, { status: 409 });
  }

  const { data, error } = (await supabase
    .from("ministry_memberships")
    .insert({
      church_id: context.churchId,
      ministry_id: ministryId,
      person_id: personId,
      role,
      status: "active",
      joined_at: new Date().toISOString(),
    })
    .select("id, ministry_id, person_id, role, status, joined_at")
    .single()) as { data: Record<string, unknown> | null; error: { code?: string; message: string } | null };

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ message: "A pessoa já possui um vínculo ativo neste ministério." }, { status: 409 });
    }
    return NextResponse.json({ message: "Não foi possível vincular a pessoa ao ministério." }, { status: 500 });
  }

  safeRevalidate(`/ministerios/${ministryId}`, deps?.revalidate);
  safeRevalidate("/ministerios", deps?.revalidate);

  return NextResponse.json({ membership: data }, { status: 201 });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleAddMember(request, context.params);
}

export async function handleUpdateMember(
  request: NextRequest,
  params: MinistryRouteParam,
  deps?: MinistryMembersDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const ministryId = await resolveRouteId(params);
  if (!ministryId || !UUID_REGEX.test(ministryId)) {
    return NextResponse.json({ message: "Identificador de ministério inválido." }, { status: 400 });
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const membershipId = body.membershipId;
  const role = body.role;

  if (typeof membershipId !== "string" || !UUID_REGEX.test(membershipId)) {
    return NextResponse.json({ message: "Identificador de vínculo inválido." }, { status: 400 });
  }

  if (role !== "leader" && role !== "member") {
    return NextResponse.json({ message: "Função inválida. Use 'leader' ou 'member'." }, { status: 400 });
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
    return NextResponse.json({ message: "Você não possui permissão para alterar funções." }, { status: 403 });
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
    .from("ministry_memberships")
    .update({ role })
    .eq("id", membershipId)
    .eq("ministry_id", ministryId)
    .eq("church_id", context.churchId)
    .eq("status", "active")
    .select("id, role, status")
    .maybeSingle()) as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (error) {
    return NextResponse.json({ message: "Não foi possível alterar a função." }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ message: "Vínculo ativo não encontrado neste ministério." }, { status: 404 });
  }

  safeRevalidate(`/ministerios/${ministryId}`, deps?.revalidate);

  return NextResponse.json({ membership: data }, { status: 200 });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdateMember(request, context.params);
}

export async function handleRemoveMember(
  request: NextRequest,
  params: MinistryRouteParam,
  deps?: MinistryMembersDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const ministryId = await resolveRouteId(params);
  if (!ministryId || !UUID_REGEX.test(ministryId)) {
    return NextResponse.json({ message: "Identificador de ministério inválido." }, { status: 400 });
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return NextResponse.json({ message: "Corpo da requisição inválido." }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const membershipId = body.membershipId;

  if (typeof membershipId !== "string" || !UUID_REGEX.test(membershipId)) {
    return NextResponse.json({ message: "Identificador de vínculo inválido." }, { status: 400 });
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
    return NextResponse.json({ message: "Você não possui permissão para encerrar vínculos." }, { status: 403 });
  }

  const billingBlock = await enforceApiWriteBillingGuard(context, request, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return billingBlock;
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { data: membership } = (await supabase
    .from("ministry_memberships")
    .select("id, status, joined_at")
    .eq("id", membershipId)
    .eq("ministry_id", ministryId)
    .eq("church_id", context.churchId)
    .maybeSingle()) as { data: { id: string; status: string; joined_at: string } | null };

  if (!membership) {
    return NextResponse.json({ message: "Vínculo não encontrado neste ministério." }, { status: 404 });
  }

  if (membership.status === "inactive") {
    return NextResponse.json({ message: "Vínculo já se encontra inativo." }, { status: 200 });
  }

  const now = new Date();
  const joinedAt = new Date(membership.joined_at);
  const endedAt = now > joinedAt ? now : joinedAt;

  const { error } = (await supabase
    .from("ministry_memberships")
    .update({
      status: "inactive",
      ended_at: endedAt.toISOString(),
    })
    .eq("id", membershipId)
    .eq("church_id", context.churchId)) as unknown as { error: { message: string } | null };

  if (error) {
    return NextResponse.json({ message: "Não foi possível encerrar a participação." }, { status: 500 });
  }

  safeRevalidate(`/ministerios/${ministryId}`, deps?.revalidate);
  safeRevalidate("/ministerios", deps?.revalidate);

  return NextResponse.json({ message: "Participação encerrada com sucesso." }, { status: 200 });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleRemoveMember(request, context.params);
}
