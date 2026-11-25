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
import type {
  VisitorConsentStatus,
  VisitorChannelPreference,
  VisitorOriginType,
} from "@/types/visitor";

export const dynamic = "force-dynamic";

export interface VisitantesRouteDependencies {
  supabaseClient?: unknown;
  adminSupabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
}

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
  rpc?: (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: Record<string, unknown> | null; error: { code?: string; message: string } | null }>;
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

function isRpcMissingError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42883" || error.code === "PGRST202") return true;
  const msg = error.message ?? "";
  return (
    msg.includes("Could not find the function") ||
    (msg.includes("function") && msg.includes("does not exist"))
  );
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const msg = error.message ?? "";
  return msg.includes("does not exist") || msg.includes("Could not find the table");
}

export async function handleGetVisitors(
  request: NextRequest,
  deps?: VisitantesRouteDependencies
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
  const isAuthorized = ["owner", "administrator", "pastor", "leader", "volunteer"].includes(context.role);
  if (!isAuthorized) {
    return NextResponse.json(
      { message: "Você não possui permissão para visualizar visitantes." },
      { status: 403 }
    );
  }

  const searchParams = request.nextUrl?.searchParams ?? new URL(request.url).searchParams;
  const q = searchParams.get("q")?.trim() || "";

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  const { data: visitorsData, error: visitorsError } = (await supabase
    .from("people")
    .select("id, full_name, preferred_name, email, phone, city, state, situation, photo_url, created_at, updated_at")
    .eq("church_id", context.churchId)
    .eq("situation", "visitor")
    .order("created_at", { ascending: false })) as unknown as {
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

  if (visitorsError) {
    return NextResponse.json({ message: "Não foi possível carregar a lista de visitantes." }, { status: 500 });
  }

  let items = visitorsData ?? [];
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

  return NextResponse.json({ visitors: items, total: items.length }, { status: 200 });
}

export async function GET(request: NextRequest) {
  return handleGetVisitors(request);
}

export async function handleRegisterVisitor(
  request: NextRequest,
  deps?: VisitantesRouteDependencies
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
    return NextResponse.json({ message: "Informe o nome completo do visitante." }, { status: 400 });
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

  // Tratamento de Consentimento LGPD: Ausência de consentimento = "denied"
  const rawConsent = body.consent_status;
  const consentStatus: VisitorConsentStatus =
    rawConsent === "granted" ? "granted" : "denied";

  // Se consentimento for concedido, é obrigatório ter ao menos telefone ou e-mail
  if (consentStatus === "granted" && !phone && !email) {
    return NextResponse.json(
      { message: "Para autorizar contato de acolhimento, informe ao menos um telefone ou e-mail." },
      { status: 400 }
    );
  }

  let channelPreference: VisitorChannelPreference =
    consentStatus === "denied" ? "none" : "whatsapp";
  if (consentStatus === "granted" && typeof body.channel_preference === "string") {
    const norm = body.channel_preference.trim().toLowerCase();
    if (["whatsapp", "phone_call", "email", "none"].includes(norm)) {
      channelPreference = norm as VisitorChannelPreference;
    }
  }

  let visitOrigin: VisitorOriginType = "sunday_service";
  if (typeof body.visit_origin === "string") {
    const norm = body.visit_origin.trim().toLowerCase();
    if (["sunday_service", "weekday_service", "life_group", "event", "referral", "other"].includes(norm)) {
      visitOrigin = norm as VisitorOriginType;
    }
  }

  const originDetails =
    typeof body.origin_details === "string" && body.origin_details.trim()
      ? body.origin_details.trim()
      : null;

  const notes =
    typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null;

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
  const isAuthorized = ["owner", "administrator", "pastor", "leader", "volunteer"].includes(context.role);
  if (!isAuthorized) {
    return NextResponse.json(
      { message: "Você não possui permissão para cadastrar visitantes." },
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
  const writeClient = (deps?.adminSupabaseClient ?? deps?.supabaseClient ?? createAdminSupabaseClient()) as GenericSupabaseClient;
  const rpcClient = (typeof writeClient?.rpc === "function" ? writeClient : (typeof supabase?.rpc === "function" ? supabase : null)) as GenericSupabaseClient | null;

  // 1. Invocação primária via RPC se disponível
  if (rpcClient && typeof rpcClient.rpc === "function") {
    try {
      const { data: rpcData, error: rpcError } = await rpcClient.rpc("register_visitor_with_consent", {
        p_church_id: context.churchId,
        p_full_name: fullName,
        p_preferred_name: preferredName,
        p_phone: phone,
        p_email: email,
        p_city: city,
        p_state: state,
        p_consent_status: consentStatus,
        p_channel_preference: channelPreference,
        p_visit_origin: visitOrigin,
        p_origin_details: originDetails,
        p_notes: notes,
        p_performed_by: context.authUserId,
      });

      if (!rpcError && rpcData?.success) {
        const isExisting = Boolean(rpcData.is_existing_person);
        const isIdempotent = Boolean(rpcData.is_idempotent);

        if (isExisting && !isIdempotent && typeof writeClient?.from === "function") {
          try {
            const existingLookup = (await writeClient
              .from("people")
              .select("id, full_name, situation")
              .eq("id", String(rpcData.person_id))
              .eq("church_id", context.churchId)
              .maybeSingle()) as unknown as {
              data: { id: string; full_name: string; situation: string } | null;
            };
            const existingRow = existingLookup?.data ?? null;
            if (existingRow) {
              if (existingRow.situation === "archived") {
                return NextResponse.json(
                  {
                    message: `Existe um cadastro arquivado (${existingRow.full_name}) com este contato.`,
                    existingPersonId: existingRow.id,
                  },
                  { status: 409 }
                );
              }
              if (
                existingRow.full_name.trim().toLowerCase() !== fullName.trim().toLowerCase() ||
                existingRow.situation !== "visitor"
              ) {
                return NextResponse.json(
                  {
                    message: `Este telefone ou e-mail já pertence ao cadastro de "${existingRow.full_name}".`,
                    existingPersonId: existingRow.id,
                  },
                  { status: 409 }
                );
              }
            }
          } catch {
            // Mock sem maybeSingle
          }
        }

        safeRevalidate("/visitantes", deps?.revalidate);
        safeRevalidate("/pessoas", deps?.revalidate);
        safeRevalidate(`/pessoas/${rpcData.person_id}`, deps?.revalidate);
        safeRevalidate("/central-pastoral", deps?.revalidate);

        return NextResponse.json(
          {
            visitor: {
              id: String(rpcData.person_id),
              full_name: fullName,
              preferred_name: preferredName,
              email,
              phone,
              city,
              state,
              situation: "visitor",
            },
            consent: {
              id: String(rpcData.consent_id),
              status: rpcData.consent_status,
              channel_preference: rpcData.channel_preference,
            },
            nextStep: rpcData.next_step_id ? { id: String(rpcData.next_step_id) } : null,
            taskCreated: Boolean(rpcData.task_created),
            isExistingPerson: isExisting,
            isIdempotent,
          },
          { status: 201 }
        );
      }

      if (rpcError) {
        if (!isRpcMissingError(rpcError)) {
          return NextResponse.json(
            { message: rpcError.message || "Erro ao cadastrar visitante com consentimento." },
            { status: 500 }
          );
        }
      } else {
        return NextResponse.json(
          { message: "A procedure de cadastro de visitante não confirmou a criação do registro." },
          { status: 500 }
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!isRpcMissingError({ message: msg })) {
        return NextResponse.json(
          { message: msg || "Erro ao cadastrar visitante com consentimento." },
          { status: 500 }
        );
      }
      console.warn("Falha ao invocar RPC register_visitor_with_consent na API route:", msg);
    }
  }

  // 2. Fallback gracioso para ambientes locais/testes sem a procedure instalada
  if (email || phone) {
    const { data: existingList, error: existingErr } = (await supabase
      .from("people")
      .select("id, full_name, email, phone, situation")
      .eq("church_id", context.churchId)) as unknown as {
      data: Array<{ id: string; full_name: string; email: string | null; phone: string | null; situation: string }> | null;
      error?: { message: string } | null;
    };

    if (existingErr) {
      return NextResponse.json({ message: `Erro ao validar contato existente: ${existingErr.message}` }, { status: 500 });
    }

    if (existingList) {
      const duplicate = existingList
        .filter((p) => p.situation !== "archived")
        .find((p) => {
          if (email && p.email && p.email.toLowerCase() === email.toLowerCase()) {
            return true;
          }
          if (phone && p.phone && p.phone.replace(/\D/g, "") === phone.replace(/\D/g, "")) {
            return true;
          }
          return false;
        });

      if (duplicate) {
        return NextResponse.json(
          {
            message: "Já existe uma pessoa cadastrada com estes dados de contato nesta igreja.",
            existingPersonId: duplicate.id,
            situation: duplicate.situation,
          },
          { status: 409 }
        );
      }
    }
  }

  const payload = {
    church_id: context.churchId,
    full_name: fullName,
    preferred_name: preferredName,
    email,
    phone,
    city,
    state,
    situation: "visitor",
    origin: "visitor",
    metadata: {
      created_by_role: context.role,
      visit_origin: visitOrigin,
      origin_details: originDetails,
    },
  };

  const { data: newVisitor, error: insertError } = (await writeClient
    .from("people")
    .insert(payload)
    .select("id, full_name, preferred_name, email, phone, city, state, situation, created_at, updated_at")
    .single()) as unknown as {
    data: { id: string; full_name: string; situation: string } | null;
    error: { message: string } | null;
  };

  if (insertError || !newVisitor) {
    return NextResponse.json(
      { message: insertError?.message ? `Não foi possível cadastrar o visitante: ${insertError.message}` : "Não foi possível cadastrar o visitante." },
      { status: 500 }
    );
  }

  // Registro de consentimento
  try {
    const consentRes = (await writeClient.from("person_contact_consents").insert({
      church_id: context.churchId,
      person_id: newVisitor.id,
      purpose: "welcome_contact",
      status: consentStatus,
      channel_preference: channelPreference,
      visit_origin: visitOrigin,
      origin_details: originDetails,
      notes,
    })) as unknown as { error?: { code?: string; message?: string } | null } | undefined;

    if (consentRes?.error && !isMissingTableError(consentRes.error)) {
      return NextResponse.json(
        { message: `Visitante cadastrado, mas erro ao gravar consentimento: ${consentRes.error.message ?? "erro"}` },
        { status: 500 }
      );
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!isMissingTableError({ message: msg })) {
      return NextResponse.json(
        { message: `Visitante cadastrado, mas erro ao gravar consentimento: ${msg}` },
        { status: 500 }
      );
    }
  }

  // Gera próximo passo SOMENTE se consentimento concedido
  let nextStep: Record<string, unknown> | null = null;
  if (consentStatus === "granted") {
    const nextStepPayload = {
      church_id: context.churchId,
      person_id: newVisitor.id,
      title: "Primeiro Contato com Visitante",
      description: `Fazer contato de acolhimento com ${fullName} e apresentar os próximos passos da igreja.`,
      reason: "Acolhimento de novo visitante para facilitar a integração.",
      priority: "high",
      origin: "module",
      status: "pending",
      visibility: "pastoral",
      metadata: {
        source: "visitor_reception",
        module: "visitors",
        channel_preference: channelPreference,
        visit_origin: visitOrigin,
      },
    };

    const { data: stepData, error: stepError } = (await writeClient
      .from("next_steps")
      .insert(nextStepPayload)
      .select("id, title, priority, status")
      .single()) as unknown as {
      data: Record<string, unknown> | null;
      error?: { message?: string } | null;
    };
    if (stepError) {
      return NextResponse.json(
        { message: `Visitante cadastrado, mas erro ao criar tarefa de acolhimento: ${stepError.message ?? "erro"}` },
        { status: 500 }
      );
    }
    nextStep = stepData;
  }

  safeRevalidate("/visitantes", deps?.revalidate);
  safeRevalidate("/pessoas", deps?.revalidate);
  safeRevalidate(`/pessoas/${newVisitor.id}`, deps?.revalidate);
  safeRevalidate("/central-pastoral", deps?.revalidate);

  return NextResponse.json(
    {
      visitor: newVisitor,
      consent: {
        status: consentStatus,
        channel_preference: channelPreference,
        visit_origin: visitOrigin,
      },
      nextStep: nextStep ?? null,
    },
    { status: 201 }
  );
}

export async function POST(request: NextRequest) {
  return handleRegisterVisitor(request);
}
