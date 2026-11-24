import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  CircleCheck,
  Clock3,
  Filter,
  Route,
  Search,
  Sparkles,
  UserRound,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { AvatarFallback } from "@/components/ui/AvatarFallback";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getChurchJourneyMilestones } from "@/lib/journey/church-journey-service";
import { CreatePersonModal } from "./CreatePersonModal";

export const dynamic = "force-dynamic";

type PeoplePageProps = {
  searchParams: Promise<{
    q?: string | string[];
    stage?: string | string[];
    situation?: string | string[];
    responsibility?: string | string[];
  }>;
};

type PersonRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  situation: string;
  city: string | null;
  created_at: string;
  photo_url?: string | null;
};

type JourneyRow = {
  person_id: string;
  current_milestone_id: string | null;
  responsible_person_id: string | null;
  status: string;
};

type MilestoneRow = {
  id: string;
  display_name: string;
};

type EventRow = {
  person_id: string;
  title: string;
  occurred_at: string;
  event_type_id: string;
};

type EventTypeRow = {
  id: string;
  internal_key: string;
};

type NextStepRow = {
  person_id: string;
  title: string;
  priority: string;
  created_at: string;
  responsible_person_id: string | null;
};

type PersonListItem = {
  id: string;
  name: string;
  email: string;
  phone: string;
  currentStage: string;
  situation: string;
  latestEvent: string;
  hasGiftTest: boolean;
  nextStep: string;
  nextStepResponsibleName: string;
  responsiblePersonId: string | null;
  responsibleName: string;
  isMine: boolean;
  initials: string;
  photoUrl: string | null;
};

function getParameter(
  value: string | string[] | undefined,
  fallback = "",
): string {
  return typeof value === "string" ? value : fallback;
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length === 0) {
    return "MC";
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getSituationLabel(situation: string): string {
  const labels: Record<string, string> = {
    active: "Ativa",
    visitor: "Visitante",
    member: "Membro",
    inactive: "Inativa",
    archived: "Arquivada",
  };

  return labels[situation] ?? situation;
}

function formatRelativeDate(value: string): string {
  const date = new Date(value);
  const difference = Date.now() - date.getTime();
  const days = Math.max(0, Math.floor(difference / 86_400_000));

  if (days === 0) {
    return "hoje";
  }

  if (days === 1) {
    return "há 1 dia";
  }

  return `há ${days} dias`;
}

export default async function PeoplePage({
  searchParams,
}: PeoplePageProps) {
  const parameters = await searchParams;

  const query = getParameter(parameters.q);
  const selectedStage = getParameter(
    parameters.stage,
    "Todas as etapas",
  );
  const selectedSituation = getParameter(
    parameters.situation,
    "Todas as situações",
  );

  const selectedResponsibility = getParameter(
    parameters.responsibility,
    "all",
  );

  const supabase = await createServerSupabaseClient();

  const contextResult =
    await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated"
        ? "/entrar"
        : "/acesso-negado",
    );
  }

  const { context } = contextResult;

  // Stage 1: Parallel fetch of people and church-wide journey metadata
  const [peopleResult, initialMilestonesResult, initialEventTypesResult] = await Promise.all([
    supabase
      .from("people")
      .select(
        "id, full_name, email, phone, situation, city, created_at, photo_url",
      )
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .order("full_name", {
        ascending: true,
      }),

    getChurchJourneyMilestones(supabase, context.churchId, { includeArchived: true })
      .then((data) => ({ data, error: null }))
      .catch((error) => ({ data: [] as any[], error })),

    supabase
      .from("journey_event_types")
      .select("id, internal_key")
      .eq("is_active", true),
  ]);

  const { data: peopleData, error: peopleError } = peopleResult;

  if (peopleError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-5">
        <Card className="max-w-xl text-center">
          <h1 className="text-2xl font-black text-[#0B1D36]">
            Não foi possível carregar as pessoas.
          </h1>

          <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">
            Tente novamente em alguns instantes.
          </p>

          <Button href="/central-pastoral" className="mt-6">
            Voltar à Central Pastoral
          </Button>
        </Card>
      </main>
    );
  }

  const people: PersonRow[] = peopleData ?? [];
  const personIds = people.map((person) => person.id);

  const pathsToSign = Array.from(new Set(people.map(p => p.photo_url).filter((url): url is string => Boolean(url))));
  const signedUrlsMap = new Map<string, string>();

  let journeys: JourneyRow[] = [];
  let events: EventRow[] = [];
  let nextSteps: NextStepRow[] = [];
  const milestones: MilestoneRow[] = (initialMilestonesResult.data ?? []) as MilestoneRow[];
  const eventTypes: EventTypeRow[] = (initialEventTypesResult.data ?? []) as EventTypeRow[];
  const peopleWithGiftTest = new Set<string>();

  if (personIds.length > 0) {
    const [
      signedUrlsResult,
      journeysResult,
      eventsResult,
      nextStepsResult,
      resultsData,
    ] = await Promise.all([
      pathsToSign.length > 0
        ? supabase.storage.from("profile-photos").createSignedUrls(pathsToSign, 3600)
        : Promise.resolve({ data: [] }),

      supabase
        .from("person_journeys")
        .select(
          "person_id, current_milestone_id, responsible_person_id, status",
        )
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .in("status", ["not_started", "active", "paused"]),

      supabase
        .from("journey_events")
        .select(
          "person_id, title, occurred_at, event_type_id",
        )
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .eq("status", "valid")
        .order("occurred_at", { ascending: false }),

      supabase
        .from("next_steps")
        .select(
          "person_id, title, priority, created_at, responsible_person_id",
        )
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .in("status", ["pending", "in_progress"])
        .order("created_at", { ascending: false }),

      supabase
        .from("results")
        .select("person_id")
        .eq("church_id", context.churchId)
        .in("person_id", personIds),
    ]);

    if (signedUrlsResult.data) {
      signedUrlsResult.data.forEach(item => {
        if (!item.error && item.signedUrl && item.path) {
          signedUrlsMap.set(item.path, item.signedUrl);
        }
      });
    }

    journeys = journeysResult.data ?? [];
    events = eventsResult.data ?? [];
    nextSteps = nextStepsResult.data ?? [];

    (resultsData.data ?? []).forEach((r: { person_id: string }) => {
      if (r.person_id) {
        peopleWithGiftTest.add(r.person_id);
      }
    });
  }

  const milestoneById = new Map(
    milestones.map((milestone) => [
      milestone.id,
      milestone.display_name,
    ]),
  );

  const eventTypeById = new Map(
    eventTypes.map((eventType) => [
      eventType.id,
      eventType.internal_key,
    ]),
  );

  const journeyByPerson = new Map<string, JourneyRow>();

  journeys.forEach((journey) => {
    if (!journeyByPerson.has(journey.person_id)) {
      journeyByPerson.set(journey.person_id, journey);
    }
  });

  const latestEventByPerson = new Map<string, EventRow>();

  events.forEach((event) => {
    if (!latestEventByPerson.has(event.person_id)) {
      latestEventByPerson.set(event.person_id, event);
    }

    if (
      eventTypeById.get(event.event_type_id) ===
      "spiritual_gifts_test_completed"
    ) {
      peopleWithGiftTest.add(event.person_id);
    }
  });

  const nextStepByPerson = new Map<string, NextStepRow>();

  nextSteps.forEach((step) => {
    if (!nextStepByPerson.has(step.person_id)) {
      nextStepByPerson.set(step.person_id, step);
    }
  });

  const peopleById = new Map(
    people.map((person) => [person.id, person]),
  );

  const currentUserPersonId = context.personId;

  const items: PersonListItem[] = people.map((person) => {
    const journey = journeyByPerson.get(person.id);
    const latestEvent = latestEventByPerson.get(person.id);
    const nextStep = nextStepByPerson.get(person.id);

    const currentStage = journey?.current_milestone_id
      ? milestoneById.get(journey.current_milestone_id) ??
        "Jornada iniciada"
      : "Jornada não iniciada";

    const responsiblePersonId =
      journey?.responsible_person_id ?? null;

    const responsibleName = responsiblePersonId
      ? peopleById.get(responsiblePersonId)?.full_name ??
        "Responsável não localizado"
      : "Não definido";

    const nextStepResponsibleName =
      nextStep?.responsible_person_id
        ? peopleById.get(
            nextStep.responsible_person_id,
          )?.full_name ??
          "Responsável não localizado"
        : "A definir";

    return {
      id: person.id,
      name: person.full_name,
      email: person.email ?? "E-mail não informado",
      phone: person.phone ?? "Telefone não informado",
      currentStage,
      situation: getSituationLabel(person.situation),
      latestEvent: latestEvent
        ? `${latestEvent.title} ${formatRelativeDate(
            latestEvent.occurred_at,
          )}`
        : "Nenhum acontecimento registrado",
      hasGiftTest: peopleWithGiftTest.has(person.id),
      nextStep:
        nextStep?.title ?? "Nenhum próximo passo definido",
      nextStepResponsibleName,
      responsiblePersonId,
      responsibleName,
      isMine:
        Boolean(currentUserPersonId) &&
        responsiblePersonId === currentUserPersonId,
      initials: getInitials(person.full_name),
      photoUrl: person.photo_url ? (signedUrlsMap.get(person.photo_url) || null) : null,
    };
  });

  const availableStages = Array.from(
    new Set(items.map((item) => item.currentStage)),
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

  const availableSituations = Array.from(
    new Set(items.map((item) => item.situation)),
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

  const normalizedQuery = normalizeText(query);

  const myFollowupsCount = items.filter(
    (person) => person.isMine,
  ).length;

  const unassignedCount = items.filter(
    (person) => !person.responsiblePersonId,
  ).length;

  const filteredItems = items.filter((person) => {
    const matchesSearch =
      normalizedQuery.length === 0 ||
      normalizeText(
        `${person.name} ${person.email} ${person.phone}`,
      ).includes(normalizedQuery);

    const matchesStage =
      selectedStage === "Todas as etapas" ||
      person.currentStage === selectedStage;

    const matchesSituation =
      selectedSituation === "Todas as situações" ||
      person.situation === selectedSituation;

    const matchesResponsibility =
      selectedResponsibility === "all" ||
      (selectedResponsibility === "mine" &&
        person.isMine) ||
      (selectedResponsibility === "unassigned" &&
        !person.responsiblePersonId);

    return (
      matchesSearch &&
      matchesStage &&
      matchesSituation &&
      matchesResponsibility
    );
  });

  return (
    <AuthenticatedShell role={context.role} userName={context.displayName}>
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6 lg:px-8">
          <div>
            <Link
              href="/central-pastoral"
              className="text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              Central Pastoral
            </Link>

            <h1 className="mt-1 text-xl font-black text-[#0B1D36]">
              Pessoas
            </h1>
          </div>

          <Button href="/central-pastoral" variant="outline">
            Voltar à Central
          </Button>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <section className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#9B7C39]">
              Jornada e desenvolvimento
            </p>

            <h2 className="mt-3 text-4xl font-black tracking-tight text-[#0B1D36] sm:text-5xl">
              Pessoas antes de processos.
            </h2>

            <p className="mt-4 max-w-2xl text-lg leading-8 text-[#122B4A]/65">
              Localize uma pessoa, compreenda onde ela está na
              jornada e identifique seu próximo passo.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <CreatePersonModal
              journeyMilestones={(
                (initialMilestonesResult.data ?? []) as Array<{
                  id: string;
                  display_name: string;
                  internal_key: string;
                  completion_type?: string | null;
                  is_archived?: boolean;
                  is_active?: boolean;
                }>
              )
                .filter((m) => !m.is_archived && m.is_active !== false)
                .map((m) => ({
                  id: m.id,
                  name: m.display_name,
                  internalKey: m.internal_key,
                  completionType: m.completion_type ?? null,
                }))}
            />
            <Card className="min-w-[260px]">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                  <Users className="h-6 w-6" />
                </div>

                <div>
                  <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#122B4A]/45">
                    Pessoas encontradas
                  </p>

                  <p className="mt-1 text-3xl font-black text-[#0B1D36]">
                    {filteredItems.length}
                  </p>

                  <p className="mt-1 text-xs font-semibold text-[#122B4A]/45">
                    {items.length} no total
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </section>

        <form
          method="get"
          className="mt-10 rounded-[20px] border border-slate-200 bg-white p-5"
        >
          <div className="grid gap-4 xl:grid-cols-[1fr_220px_210px_230px_auto]">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#122B4A]/40" />

              <input
                name="q"
                type="search"
                defaultValue={query}
                placeholder="Buscar por nome, e-mail ou telefone"
                className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              />
            </label>

            <select
              name="stage"
              defaultValue={selectedStage}
              className="min-h-12 rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#122B4A] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            >
              <option>Todas as etapas</option>

              {availableStages.map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>

            <select
              name="situation"
              defaultValue={selectedSituation}
              className="min-h-12 rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#122B4A] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            >
              <option>Todas as situações</option>

              {availableSituations.map((situation) => (
                <option key={situation}>{situation}</option>
              ))}
            </select>

            <select
              name="responsibility"
              defaultValue={selectedResponsibility}
              className="min-h-12 rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#122B4A] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            >
              <option value="all">
                Todos os responsáveis
              </option>

              <option value="mine">
                Meus acompanhamentos ({myFollowupsCount})
              </option>

              <option value="unassigned">
                Sem responsável ({unassignedCount})
              </option>
            </select>

            <Button type="submit">
              <Filter className="h-4 w-4" />
              Filtrar
            </Button>
          </div>

          {(query ||
            selectedStage !== "Todas as etapas" ||
            selectedSituation !== "Todas as situações" ||
            selectedResponsibility !== "all") && (
            <div className="mt-4">
              <Link
                href="/pessoas"
                className="text-sm font-bold text-[#9B7C39] hover:text-[#122B4A]"
              >
                Limpar filtros
              </Link>
            </div>
          )}
        </form>

        {filteredItems.length === 0 ? (
          <section className="mt-8">
            <Card className="py-14 text-center">
              <Search className="mx-auto h-10 w-10 text-[#122B4A]/25" />

              <h2 className="mt-5 text-xl font-black text-[#0B1D36]">
                Nenhuma pessoa encontrada
              </h2>

              <p className="mt-2 text-sm text-[#122B4A]/55">
                Tente alterar os termos da busca ou remover os
                filtros.
              </p>
            </Card>
          </section>
        ) : (
          <section className="mt-8 grid gap-5 lg:grid-cols-2">
            {filteredItems.map((person) => (
              <Card key={person.id} className="h-full">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                  <AvatarFallback
                    photoUrl={person.photoUrl}
                    alt={person.name}
                    initials={person.initials}
                    className="h-14 w-14 rounded-2xl text-lg"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div>
                        <h3 className="text-xl font-black text-[#0B1D36]">
                          {person.name}
                        </h3>

                        <p className="mt-1 truncate text-sm text-[#122B4A]/55">
                          {person.email}
                        </p>

                        <p className="mt-1 text-sm text-[#122B4A]/55">
                          {person.phone}
                        </p>
                      </div>

                      <span className="w-fit rounded-full bg-slate-100 border border-slate-200 px-3 py-1.5 text-xs font-extrabold text-[#122B4A]/75">
                        {person.situation}
                      </span>
                    </div>

                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4">
                        <div className="flex items-center gap-2">
                          <UserRound className="h-4 w-4 text-[#9B7C39]" />

                          <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                            Etapa atual
                          </p>
                        </div>

                        <p className="mt-2 font-black text-[#0B1D36]">
                          {person.currentStage}
                        </p>
                      </div>

                      <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4">
                        <div className="flex items-center gap-2">
                          <Clock3 className="h-4 w-4 text-[#9B7C39]" />

                          <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                            Último acontecimento
                          </p>
                        </div>

                        <p className="mt-2 text-sm font-bold leading-6 text-[#0B1D36]">
                          {person.latestEvent}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex items-center gap-2">
                        <UserRoundCheck className="h-4 w-4 text-[#9B7C39]" />

                        <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                          Líder responsável
                        </p>

                        {person.isMine && (
                          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-emerald-700">
                            Você
                          </span>
                        )}
                      </div>

                      <p className="mt-2 text-sm font-black text-[#0B1D36]">
                        {person.responsibleName}
                      </p>
                    </div>

                    <div className="mt-3 rounded-2xl border border-[#C4A35A]/20 bg-[#C4A35A]/8 p-4">
                      <div className="flex items-center gap-2">
                        <Route className="h-4 w-4 text-[#9B7C39]" />

                        <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                          Próximo passo
                        </p>
                      </div>

                      <p className="mt-2 text-sm font-black text-[#0B1D36]">
                        {person.nextStep}
                      </p>

                      <p className="mt-2 text-xs font-extrabold text-[#122B4A]/50">
                        Responsável pela ação:{" "}
                        {person.nextStepResponsibleName}
                      </p>
                    </div>

                    <div className="mt-5 flex flex-col justify-between gap-4 border-t border-[#122B4A]/10 pt-5 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-2">
                        {person.hasGiftTest ? (
                          <>
                            <CircleCheck className="h-5 w-5 text-emerald-600" />

                            <span className="text-sm font-bold text-[#122B4A]/70">
                              Teste de Dons concluído
                            </span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-5 w-5 text-[#9B7C39]" />

                            <span className="text-sm font-bold text-[#122B4A]/70">
                              Teste de Dons pendente
                            </span>
                          </>
                        )}
                      </div>

                      <Button
                        href={`/pessoas/${person.id}`}
                        variant="outline"
                        size="sm"
                      >
                        Abrir jornada
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </section>
        )}
      </div>
    </main>
    </AuthenticatedShell>
  );
}
