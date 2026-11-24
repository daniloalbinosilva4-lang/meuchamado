import { NextResponse, type NextRequest } from "next/server";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export interface CentralPastoralRouteDependencies {
  supabaseClient?: unknown;
  contextResult?: CurrentChurchContextResult;
}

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
  neq: (col: string, val: unknown) => SupabaseQueryFilter;
  in: (col: string, vals: unknown[]) => SupabaseQueryFilter;
  order: (col: string, opts?: { ascending?: boolean }) => SupabaseQueryFilter;
  select: (cols?: string) => SupabaseQueryFilter;
  single: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  maybeSingle: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
}

interface GenericSupabaseClient {
  from: (table: string) => {
    select: (cols?: string) => SupabaseQueryFilter;
  };
}

export async function handleGetCentralPastoral(
  request: NextRequest,
  deps?: CentralPastoralRouteDependencies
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
      { message: "Você não possui permissão para acessar a Central Pastoral." },
      { status: 403 }
    );
  }

  const supabase = (deps?.supabaseClient ?? (await createServerSupabaseClient())) as GenericSupabaseClient;

  // Busca pessoas ativas do tenant (exclui arquivadas)
  const { data: peopleData, error: peopleError } = (await supabase
    .from("people")
    .select("id, full_name, email, phone, situation, created_at")
    .eq("church_id", context.churchId)
    .neq("situation", "archived")
    .order("created_at", { ascending: true })) as unknown as {
    data: Array<{
      id: string;
      full_name: string;
      email: string | null;
      phone: string | null;
      situation: string;
      created_at: string;
    }> | null;
    error: { message: string } | null;
  };

  if (peopleError) {
    return NextResponse.json(
      { message: "Não foi possível carregar os dados da Central Pastoral." },
      { status: 500 }
    );
  }

  const people = peopleData ?? [];
  const personIds = people.map((p) => p.id);

  let journeys: Array<{ person_id: string; current_milestone_id: string | null; responsible_person_id: string | null; status: string }> = [];
  let nextSteps: Array<{ id: string; person_id: string; title: string; priority: string; due_at: string | null; status: string; responsible_person_id: string | null }> = [];
  let events: Array<{ id: string; person_id: string; event_type_id: string; title: string }> = [];

  if (personIds.length > 0) {
    const [journeysResult, nextStepsResult, eventsResult] = await Promise.all([
      supabase
        .from("person_journeys")
        .select("person_id, current_milestone_id, responsible_person_id, status")
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .in("status", ["not_started", "active", "paused"]),

      supabase
        .from("next_steps")
        .select("id, person_id, title, priority, due_at, status, responsible_person_id")
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .in("status", ["pending", "in_progress"]),

      supabase
        .from("journey_events")
        .select("id, person_id, event_type_id, title")
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .eq("status", "valid"),
    ]);

    journeys = (journeysResult as unknown as { data: typeof journeys | null }).data ?? [];
    nextSteps = (nextStepsResult as unknown as { data: typeof nextSteps | null }).data ?? [];
    events = (eventsResult as unknown as { data: typeof events | null }).data ?? [];
  }

  const totalPeople = people.length;
  const journeyByPersonId = new Set(journeys.map((j) => j.person_id));
  const openStepByPersonId = new Set(nextSteps.map((s) => s.person_id));
  const eventsByPersonId = new Set(events.map((e) => e.person_id));

  const peopleWithJourney = people.filter((p) => journeyByPersonId.has(p.id)).length;
  const peopleWithOpenStep = people.filter((p) => openStepByPersonId.has(p.id)).length;
  const peopleWithEvents = people.filter((p) => eventsByPersonId.has(p.id)).length;
  const peopleWithoutNextStep = Math.max(0, totalPeople - peopleWithOpenStep);

  const coverageScore =
    totalPeople > 0
      ? Math.round(
          (peopleWithJourney / totalPeople) * 40 +
            (peopleWithEvents / totalPeople) * 35 +
            (peopleWithOpenStep / totalPeople) * 25
        )
      : 0;

  const coverageLabel =
    coverageScore >= 80
      ? "Forte"
      : coverageScore >= 60
      ? "Em desenvolvimento"
      : "Inicial";

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  let overdueStepsCount = 0;
  for (const step of nextSteps) {
    if (step.due_at) {
      const due = new Date(step.due_at);
      if (due < todayStart) {
        overdueStepsCount += 1;
      }
    }
  }

  const unassignedJourneysCount = journeys.filter((j) => !j.responsible_person_id).length;
  const unassignedStepsCount = nextSteps.filter((s) => !s.responsible_person_id).length;

  return NextResponse.json(
    {
      metrics: {
        totalPeople,
        peopleWithJourney,
        peopleWithOpenStep,
        peopleWithoutNextStep,
        coverageScore,
        coverageLabel,
        overdueStepsCount,
        unassignedJourneysCount,
        unassignedStepsCount,
      },
      nextStepsSummary: {
        totalOpen: nextSteps.length,
        overdue: overdueStepsCount,
        unassigned: unassignedStepsCount,
      },
    },
    { status: 200 }
  );
}

export async function GET(request: NextRequest) {
  return handleGetCentralPastoral(request);
}
