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

export interface ConvertVisitorDependencies {
  supabaseClient?: unknown;
  adminSupabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
}

export type VisitorRouteParam =
  | { id: string }
  | Promise<{ id: string }>
  | { params: Promise<{ id: string }> | { id: string } };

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

async function resolveRouteId(input: VisitorRouteParam): Promise<string | undefined> {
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
  in?: (col: string, vals: unknown[]) => SupabaseQueryFilter;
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

export async function handleConvertVisitorToMember(
  request: NextRequest,
  params: VisitorRouteParam,
  deps?: ConvertVisitorDependencies
) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const id = await resolveRouteId(params);
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ message: "Identificador de visitante inválido." }, { status: 400 });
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
      { message: "Você não possui permissão para converter visitantes em membros." },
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

  // Busca a pessoa no tenant ativo
  const { data: personData, error: personError } = (await supabase
    .from("people")
    .select("id, full_name, situation, email, phone")
    .eq("id", id)
    .eq("church_id", context.churchId)
    .maybeSingle()) as unknown as {
    data: { id: string; full_name: string; situation: string; email: string | null; phone: string | null } | null;
    error: { message: string } | null;
  };

  if (personError || !personData) {
    return NextResponse.json({ message: "Visitante não encontrado nesta igreja." }, { status: 404 });
  }

  if (personData.situation === "archived") {
    return NextResponse.json(
      { message: "Pessoas arquivadas não podem ser convertidas diretamente em membro. Reative o perfil primeiro." },
      { status: 400 }
    );
  }

  if (personData.situation === "member") {
    // Idempotência: já é membro
    return NextResponse.json(
      { message: "Pessoa já se encontra cadastrada como membro.", person: personData },
      { status: 200 }
    );
  }

  const now = new Date().toISOString();
  const writeClient = (deps?.adminSupabaseClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;

  const { data: updatedPerson, error: updateError } = (await writeClient
    .from("people")
    .update({
      situation: "member",
      updated_at: now,
    })
    .eq("id", id)
    .eq("church_id", context.churchId)
    .select("id, full_name, situation, updated_at")
    .maybeSingle()) as unknown as {
    data: Record<string, unknown> | null;
    error: { message: string } | null;
  };

  if (updateError || !updatedPerson) {
    return NextResponse.json({ message: "Não foi possível converter o visitante em membro." }, { status: 500 });
  }

  // Completa passo pendente de primeiro contato caso exista
  const { data: openFirstContact } = (await writeClient
    .from("next_steps")
    .select("id")
    .eq("person_id", id)
    .eq("church_id", context.churchId)
    .eq("title", "Primeiro Contato com Visitante")
    .eq("status", "pending")
    .maybeSingle()) as unknown as { data: { id: string } | null };

  if (openFirstContact) {
    await writeClient
      .from("next_steps")
      .update({
        status: "completed",
        completed_at: now,
      })
      .eq("id", openFirstContact.id)
      .eq("church_id", context.churchId);
  }

  // Cria próximo passo pastoral para novo membro: Integração / Inserção em Grupo
  const followUpStep = {
    church_id: context.churchId,
    person_id: id,
    title: "Inserir em um Life",
    description: "Apresentar as opções de Life (Pequenos Grupos) adequados ao perfil do novo membro.",
    reason: "Promover comunhão e discipulado contínuo para o novo membro.",
    priority: "medium",
    status: "pending",
  };

  await supabase.from("next_steps").insert(followUpStep);

  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate(`/pessoas/${id}`, deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);

  return NextResponse.json(
    {
      message: "Visitante convertido em membro com sucesso.",
      person: updatedPerson,
    },
    { status: 200 }
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleConvertVisitorToMember(request, context.params);
}
