import Link from "next/link";
import { redirect } from "next/navigation";
import { cache } from "react";
import { connection } from "next/server";
import {
  ArrowRight,
  BrainCircuit,
  CalendarDays,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Compass,
  HeartHandshake,
  LayoutGrid,
  Route,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { AvatarFallback } from "@/components/ui/AvatarFallback";
import { ChurchSwitcher } from "@/components/auth/ChurchSwitcher";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getChurchJourneyMilestones } from "@/lib/journey/church-journey-service";
import { buildIntegralCareCoverage } from "@/lib/care/integral-coverage";

export const dynamic = "force-dynamic";

type PersonRow = {
  id: string;
  full_name: string;
  email_normalized: string | null;
  phone_normalized: string | null;
  situation: string;
  created_at: string;
  photo_url?: string | null;
};

type JourneyRow = {
  person_id: string;
  current_milestone_id: string | null;
  responsible_person_id: string | null;
  status: string;
  updated_at: string;
};

type MilestoneRow = {
  id: string;
  display_name: string;
  position: number;
};

type EventRow = {
  id: string;
  person_id: string;
  event_type_id: string;
  title: string;
  description: string | null;
  occurred_at: string;
  visibility?: string;
};

type EventTypeRow = {
  id: string;
  internal_key: string;
};

type NextStepRow = {
  id: string;
  person_id: string;
  title: string;
  reason: string | null;
  description: string | null;
  priority: string;
  due_at: string | null;
  status: string;
  created_at: string;
  responsible_person_id: string | null;
};

type IdentityGroup = {
  key: string;
  members: PersonRow[];
  canonical: PersonRow;
};

type Mission = {
  title: string;
  reason: string;
  priority: string;
  href: string;
  responsibleName: string;
  actionResponsibleName: string;
  origin: "registered" | "suggested";
  initials: string;
  photoUrl: string | null;
  isUnassignedAction?: boolean;
  isVisitorWelcome?: boolean;
  dueStatus?: {
    type: "overdue" | "warning_4h" | "due_today" | "upcoming" | "no_due";
    days?: number;
    label?: string;
  };
  filterCategory?: "overdue" | "warning_4h" | "unassigned" | "no_action" | "pending";
};

type CentralPastoralPageProps = {
  searchParams: Promise<{
    scope?: string | string[];
    filter?: string | string[];
    expanded?: string | string[];
  }>;
};

const giftTestEventKey =
  "spiritual_gifts_test_completed";

const priorityWeight: Record<string, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const getReferenceDate = cache(async () => {
  await connection();
  return Date.now();
});

function getParameter(
  value: string | string[] | undefined,
  fallback = "",
): string {
  return typeof value === "string"
    ? value
    : fallback;
}

function getIdentityKey(person: PersonRow): string {
  if (
    person.email_normalized &&
    person.phone_normalized
  ) {
    return [
      "email",
      person.email_normalized,
      "phone",
      person.phone_normalized,
    ].join(":");
  }

  if (person.email_normalized) {
    return `email:${person.email_normalized}`;
  }

  if (person.phone_normalized) {
    return `phone:${person.phone_normalized}`;
  }

  return `person:${person.id}`;
}

function getPriorityLabel(priority: string): string {
  const labels: Record<string, string> = {
    urgent: "Urgente",
    high: "Alta",
    medium: "Média",
    low: "Baixa",
  };

  return labels[priority] ?? "Média";
}

function formatRelativeDate(
  value: string,
  referenceDate: number,
): string {
  const date = new Date(value);
  const difference =
    referenceDate - date.getTime();

  const days = Math.max(
    0,
    Math.floor(difference / 86_400_000),
  );

  if (days === 0) {
    return "hoje";
  }

  if (days === 1) {
    return "há 1 dia";
  }

  return `há ${days} dias`;
}

function formatEventDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    timeZone: "America/Sao_Paulo",
  })
    .format(new Date(value))
    .replace(".", "")
    .toUpperCase();
}

function chooseCanonicalPerson(
  members: PersonRow[],
  eventsByPerson: Map<string, EventRow[]>,
  journeyByPerson: Map<string, JourneyRow>,
): PersonRow {
  return [...members].sort((first, second) => {
    const firstEvents =
      eventsByPerson.get(first.id)?.length ?? 0;

    const secondEvents =
      eventsByPerson.get(second.id)?.length ?? 0;

    if (firstEvents !== secondEvents) {
      return secondEvents - firstEvents;
    }

    const firstHasJourney = journeyByPerson.has(
      first.id,
    )
      ? 1
      : 0;

    const secondHasJourney = journeyByPerson.has(
      second.id,
    )
      ? 1
      : 0;

    if (
      firstHasJourney !== secondHasJourney
    ) {
      return (
        secondHasJourney - firstHasJourney
      );
    }

    return (
      new Date(first.created_at).getTime() -
      new Date(second.created_at).getTime()
    );
  })[0];
}

function buildIdentityGroups(
  people: PersonRow[],
  eventsByPerson: Map<string, EventRow[]>,
  journeyByPerson: Map<string, JourneyRow>,
): IdentityGroup[] {
  const grouped = new Map<string, PersonRow[]>();

  people.forEach((person) => {
    const key = getIdentityKey(person);
    const current = grouped.get(key) ?? [];

    current.push(person);
    grouped.set(key, current);
  });

  return Array.from(grouped.entries()).map(
    ([key, members]) => ({
      key,
      members,
      canonical: chooseCanonicalPerson(
        members,
        eventsByPerson,
        journeyByPerson,
      ),
    }),
  );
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

export default async function CentralPastoralPage({
  searchParams,
}: CentralPastoralPageProps) {
  const parameters = await searchParams;

  const selectedScope = getParameter(
    parameters.scope,
    "all",
  );

  const selectedFilter = getParameter(
    parameters.filter,
    "all",
  );

  const isExpanded = getParameter(
    parameters.expanded,
    "false",
  ) === "true";

  const supabase =
    await createServerSupabaseClient();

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
  const churchId = context.churchId;

  const [peopleResult, churchResult, availableChurches] = await Promise.all([
    supabase
      .from("people")
      .select(
        "id, full_name, email_normalized, phone_normalized, situation, created_at, photo_url",
      )
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .order("created_at", {
        ascending: true,
      }),

    churchId
      ? supabase
          .from("churches")
          .select("name")
          .eq("id", churchId)
          .maybeSingle()
      : Promise.resolve({ data: null }),

    getEligibleChurches(supabase, context.authUserId),
  ]);

  if (peopleResult.error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-5">
        <Card className="max-w-xl text-center">
          <CircleAlert className="mx-auto h-10 w-10 text-red-600" />

          <h1 className="mt-5 text-2xl font-black text-[#0B1D36]">
            Não foi possível carregar a Central
            Pastoral.
          </h1>

          <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">
            Tente novamente em alguns instantes.
          </p>

          <Button href="/" className="mt-6">
            Voltar ao site
          </Button>
        </Card>
      </main>
    );
  }

  const people: PersonRow[] =
    peopleResult.data ?? [];

  const personIds = people.map(
    (person) => person.id,
  );

  const pathsToSign = Array.from(new Set(people.map(p => p.photo_url).filter((url): url is string => Boolean(url))));
  const signedUrlsMap = new Map<string, string>();

  let journeys: JourneyRow[] = [];
  let allChurchMilestones: Array<MilestoneRow & { is_archived?: boolean; is_active?: boolean }> = [];
  let milestones: MilestoneRow[] = [];
  let events: EventRow[] = [];
  let eventTypes: EventTypeRow[] = [];
  let nextSteps: NextStepRow[] = [];

  if (personIds.length > 0) {
    const [
      signedUrlsResult,
      journeysResult,
      milestonesResult,
      eventsResult,
      eventTypesResult,
      nextStepsResult,
    ] = await Promise.all([
      pathsToSign.length > 0
        ? supabase.storage.from("profile-photos").createSignedUrls(pathsToSign, 3600)
        : Promise.resolve({ data: [] }),

      supabase
        .from("person_journeys")
        .select(
          "person_id, current_milestone_id, responsible_person_id, status, updated_at",
        )
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .in("status", [
          "not_started",
          "active",
          "paused",
        ])
        .order("updated_at", {
          ascending: false,
        }),

      getChurchJourneyMilestones(supabase, context.churchId, { includeArchived: true })
        .then((data) => ({ data, error: null }))
        .catch((error) => ({ data: [] as any[], error })),

      supabase
        .from("journey_events")
        .select(
          "id, person_id, event_type_id, title, description, occurred_at, visibility",
        )
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .eq("status", "valid")
        .order("occurred_at", {
          ascending: false,
        }),

      supabase
        .from("journey_event_types")
        .select("id, internal_key")
        .eq("is_active", true),

      supabase
        .from("next_steps")
        .select(
          "id, person_id, title, reason, description, priority, due_at, status, created_at, responsible_person_id",
        )
        .eq("church_id", context.churchId)
        .in("person_id", personIds)
        .in("status", [
          "pending",
          "in_progress",
        ])
        .order("created_at", {
          ascending: false,
        }),
    ]);

    if (signedUrlsResult.data) {
      signedUrlsResult.data.forEach(item => {
        if (!item.error && item.signedUrl && item.path) {
          signedUrlsMap.set(item.path, item.signedUrl);
        }
      });
    }

    const firstError = [
      journeysResult.error,
      milestonesResult.error,
      eventsResult.error,
      eventTypesResult.error,
      nextStepsResult.error,
    ].find(Boolean);

    if (firstError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-5">
          <Card className="max-w-xl text-center">
            <CircleAlert className="mx-auto h-10 w-10 text-red-600" />

            <h1 className="mt-5 text-2xl font-black text-[#0B1D36]">
              A Central Pastoral encontrou um
              problema.
            </h1>

            <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">
              Tente novamente em alguns instantes.
            </p>

            <Button href="/pessoas" className="mt-6">
              Abrir Pessoas
            </Button>
          </Card>
        </main>
      );
    }

    journeys = journeysResult.data ?? [];

    allChurchMilestones = (milestonesResult.data ?? []) as Array<MilestoneRow & { is_archived?: boolean; is_active?: boolean }>;

    milestones = allChurchMilestones.filter((m) => !m.is_archived && m.is_active !== false);

    const canViewConfidentialPastoral = ["owner", "pastor"].includes(context.role);
    events = (eventsResult.data ?? []).filter(
      (ev) => canViewConfidentialPastoral || (ev as { visibility?: string }).visibility !== "pastoral",
    );

    eventTypes = eventTypesResult.data ?? [];

    nextSteps = nextStepsResult.data ?? [];
  }

  let churchName = "Sua igreja";

  if (churchResult.data?.name) {
    churchName = churchResult.data.name;
  }

  const referenceDate = await getReferenceDate();
  const weekStart =
    referenceDate - 7 * 86_400_000;

  // Cobertura de Cuidado Integral P1 (membros >30d sem interação & voluntários sem cuidador/discipulador)
  const activeMinistryNamesByPersonId = new Map<string, string[]>();
  const activeCaregiverPersonIds = new Set<string>();
  if (personIds.length > 0 && ["owner", "administrator", "pastor", "leader"].includes(context.role)) {
    try {
      const [mmRes, mNamesRes, cgRes] = await Promise.all([
        supabase
          .from("ministry_memberships")
          .select("person_id, ministry_id")
          .eq("church_id", context.churchId)
          .eq("status", "active"),
        supabase
          .from("ministries")
          .select("id, name")
          .eq("church_id", context.churchId)
          .eq("is_active", true),
        supabase
          .from("person_caregiver_assignments")
          .select("person_id")
          .eq("church_id", context.churchId)
          .eq("status", "active"),
      ]);
      const mMap = new Map((mNamesRes.data ?? []).map((m: any) => [m.id, m.name as string]));
      for (const row of mmRes.data ?? []) {
        const mName = mMap.get((row as any).ministry_id);
        if (mName) {
          const arr = activeMinistryNamesByPersonId.get((row as any).person_id) ?? [];
          arr.push(mName);
          activeMinistryNamesByPersonId.set((row as any).person_id, arr);
        }
      }
      for (const cg of cgRes.data ?? []) {
        activeCaregiverPersonIds.add((cg as any).person_id);
      }
    } catch {
      // Tabelas opcionais de cuidados/ministérios não bloqueiam a Central Pastoral
    }
  }

  const peopleById = new Map(
    people.map((person) => [
      person.id,
      person,
    ]),
  );

  const journeyByPerson =
    new Map<string, JourneyRow>();

  journeys.forEach((journey) => {
    if (
      !journeyByPerson.has(
        journey.person_id,
      )
    ) {
      journeyByPerson.set(
        journey.person_id,
        journey,
      );
    }
  });

  const eventsByPerson =
    new Map<string, EventRow[]>();

  events.forEach((event) => {
    const current =
      eventsByPerson.get(event.person_id) ??
      [];

    current.push(event);

    eventsByPerson.set(
      event.person_id,
      current,
    );
  });

  const nextStepsByPerson =
    new Map<string, NextStepRow[]>();

  nextSteps.forEach((step) => {
    const current =
      nextStepsByPerson.get(step.person_id) ??
      [];

    current.push(step);

    nextStepsByPerson.set(
      step.person_id,
      current,
    );
  });

  const eventTypeById = new Map(
    eventTypes.map((eventType) => [
      eventType.id,
      eventType.internal_key,
    ]),
  );

  const milestoneById = new Map(
    allChurchMilestones.map((milestone) => [
      milestone.id,
      milestone.display_name,
    ]),
  );

  const identityGroups =
    buildIdentityGroups(
      people,
      eventsByPerson,
      journeyByPerson,
    );

  const groupByPersonId = new Map<
    string,
    IdentityGroup
  >();

  identityGroups.forEach((group) => {
    group.members.forEach((member) => {
      groupByPersonId.set(
        member.id,
        group,
      );
    });
  });

  const getJourneyForGroup = (
    group: IdentityGroup,
  ): JourneyRow | null => {
    const journeyMember =
      group.members.find((member) =>
        journeyByPerson.has(member.id),
      );

    return journeyMember
      ? journeyByPerson.get(journeyMember.id) ??
          null
      : null;
  };

  const getResponsibleNameForGroup = (
    group: IdentityGroup,
  ): string => {
    const journey =
      getJourneyForGroup(group);

    const responsiblePersonId =
      journey?.responsible_person_id;

    if (!responsiblePersonId) {
      return "Não definido";
    }

    return (
      groupByPersonId.get(
        responsiblePersonId,
      )?.canonical.full_name ??
      peopleById.get(responsiblePersonId)
        ?.full_name ??
      "Responsável não localizado"
    );
  };

  const currentUserPersonId =
    context.personId;

  const myIdentityGroups =
    identityGroups.filter((group) => {
      const journey =
        getJourneyForGroup(group);

      return (
        Boolean(currentUserPersonId) &&
        journey?.responsible_person_id ===
          currentUserPersonId
      );
    });

  const unassignedIdentityGroups =
    identityGroups.filter((group) => {
      const journey =
        getJourneyForGroup(group);

      return !journey?.responsible_person_id;
    });

  const scopedIdentityGroups =
    selectedScope === "mine"
      ? myIdentityGroups
      : selectedScope === "unassigned"
        ? unassignedIdentityGroups
        : identityGroups;

  const scopedPersonIds = new Set(
    scopedIdentityGroups.flatMap((group) =>
      group.members.map(
        (member) => member.id,
      ),
    ),
  );

  const scopedEvents = events.filter(
    (event) =>
      scopedPersonIds.has(event.person_id),
  );

  const scopedNextSteps =
    nextSteps.filter((step) =>
      scopedPersonIds.has(step.person_id),
    );

  const scopeLabel =
    selectedScope === "mine"
      ? "Meus acompanhamentos"
      : selectedScope === "unassigned"
        ? "Sem responsável"
        : "Todas as pessoas";

  const groupsWithJourney =
    scopedIdentityGroups.filter((group) =>
      group.members.some((member) =>
        journeyByPerson.has(member.id),
      ),
    );

  const groupsWithEvents =
    scopedIdentityGroups.filter((group) =>
      group.members.some(
        (member) =>
          (eventsByPerson.get(member.id)
            ?.length ?? 0) > 0,
      ),
    );

  const groupsWithGiftTest =
    scopedIdentityGroups.filter((group) =>
      group.members.some((member) =>
        (
          eventsByPerson.get(member.id) ??
          []
        ).some(
          (event) =>
            eventTypeById.get(
              event.event_type_id,
            ) === giftTestEventKey,
        ),
      ),
    );

  const groupsWithOpenStep =
    scopedIdentityGroups.filter((group) =>
      group.members.some(
        (member) =>
          (nextStepsByPerson.get(member.id)
            ?.length ?? 0) > 0,
      ),
    );

  const totalPeople =
    scopedIdentityGroups.length;

  const peopleWithJourney =
    groupsWithJourney.length;

  const peopleWithGiftTest =
    groupsWithGiftTest.length;

  const peopleWithoutNextStep =
    Math.max(
      0,
      totalPeople -
        groupsWithOpenStep.length,
    );

  const totalRawRecords =
    scopedIdentityGroups.reduce(
      (total, group) =>
        total + group.members.length,
      0,
    );
  const groupedDuplicateRecords = Math.max(
    0,
    totalRawRecords - totalPeople,
  );

  const coverageScore =
    totalPeople > 0
      ? Math.round(
          (peopleWithJourney /
            totalPeople) *
            40 +
            (groupsWithEvents.length /
              totalPeople) *
              35 +
            (groupsWithOpenStep.length /
              totalPeople) *
              25,
        )
      : 0;

  const coverageLabel =
    coverageScore >= 80
      ? "Forte"
      : coverageScore >= 60
        ? "Em desenvolvimento"
        : "Inicial";

  const stageCount = new Map<
    string,
    number
  >();

  scopedIdentityGroups.forEach((group) => {
    const journeyMember =
      group.members.find((member) =>
        journeyByPerson.has(member.id),
      );

    const journey = journeyMember
      ? journeyByPerson.get(journeyMember.id)
      : null;

    const stage =
      journey?.current_milestone_id
        ? milestoneById.get(
            journey.current_milestone_id,
          ) ?? "Jornada iniciada"
        : "Sem jornada";

    stageCount.set(
      stage,
      (stageCount.get(stage) ?? 0) + 1,
    );
  });

  const journeyDistribution = [
    ...milestones.map(
      (milestone) => ({
        label: milestone.display_name,
        count:
          stageCount.get(
            milestone.display_name,
          ) ?? 0,
      }),
    ),
    {
      label: "Sem jornada",
      count:
        stageCount.get("Sem jornada") ?? 0,
    },
  ].filter((item) => item.count > 0);

  const mostCommonStage =
    [...journeyDistribution].sort(
      (first, second) =>
        second.count - first.count,
    )[0] ?? null;

  const eventsThisWeek = scopedEvents.filter(
    (event) =>
      new Date(event.occurred_at).getTime() >=
      weekStart,
  ).length;

  const testsThisWeek = scopedEvents.filter(
    (event) =>
      eventTypeById.get(
        event.event_type_id,
      ) === giftTestEventKey &&
      new Date(event.occurred_at).getTime() >=
        weekStart,
  ).length;

  const newPeopleThisWeek =
    scopedIdentityGroups.filter((group) => {
      const firstCreatedAt = Math.min(
        ...group.members.map((member) =>
          new Date(
            member.created_at,
          ).getTime(),
        ),
      );

      return firstCreatedAt >= weekStart;
    }).length;

  const registeredMissions: Mission[] =
    [...scopedNextSteps]
      .sort((first, second) => {
        const priorityDifference =
          (priorityWeight[
            second.priority
          ] ?? 0) -
          (priorityWeight[
            first.priority
          ] ?? 0);

        if (priorityDifference !== 0) {
          return priorityDifference;
        }

        if (
          first.due_at &&
          second.due_at
        ) {
          return (
            new Date(
              first.due_at,
            ).getTime() -
            new Date(
              second.due_at,
            ).getTime()
          );
        }

        return 0;
      })
      .map((step) => {
        const group =
          groupByPersonId.get(
            step.person_id,
          );

        const person =
          group?.canonical ??
          peopleById.get(step.person_id);

        let dueStatus: Mission["dueStatus"] = { type: "no_due" };
        let filterCategory: Mission["filterCategory"] = "pending";

        if (step.due_at) {
          const due = new Date(step.due_at);
          const now = new Date();
          const diffMs = due.getTime() - now.getTime();
          const fourHoursMs = 4 * 60 * 60 * 1000;
          const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000 - 1);

          if (diffMs < 0) {
            const absHours = Math.max(1, Math.floor(Math.abs(diffMs) / (1000 * 60 * 60)));
            const days = Math.floor(absHours / 24);
            dueStatus = {
              type: "overdue",
              days,
              label: days >= 1 ? `Vencida há ${days} dia${days === 1 ? "" : "s"}` : `Vencida há ${absHours}h`,
            };
            filterCategory = "overdue";
          } else if (diffMs <= fourHoursMs) {
            const hoursLeft = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60)));
            const minsLeft = Math.max(1, Math.ceil((diffMs % (1000 * 60 * 60)) / (1000 * 60)));
            dueStatus = {
              type: "warning_4h",
              days: 0,
              label: hoursLeft > 0 ? `Atenção (${hoursLeft}h)` : `Atenção (${minsLeft}min)`,
            };
            filterCategory = "warning_4h";
          } else if (due <= todayEnd) {
            dueStatus = { type: "due_today", days: 0, label: "Vence hoje" };
          } else {
            const diffDaysMs = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime() - todayStart.getTime();
            const days = Math.floor(diffDaysMs / (1000 * 60 * 60 * 24));
            dueStatus = { type: "upcoming", days, label: `Vence em ${days} dia${days === 1 ? '' : 's'}` };
          }
        }

        const isVisitorWelcome = step.title === "Primeiro Contato com Visitante";

        return {
          title: step.title,
          reason:
            step.reason ??
            step.description ??
            "Ação registrada para acompanhamento.",
          priority: getPriorityLabel(
            step.priority,
          ),
          href: person
            ? `/pessoas/${person.id}`
            : "/pessoas",
          responsibleName: group
            ? getResponsibleNameForGroup(group)
            : "Não definido",

          actionResponsibleName:
            step.responsible_person_id
              ? groupByPersonId.get(
                  step.responsible_person_id,
                )?.canonical.full_name ??
                peopleById.get(
                  step.responsible_person_id,
                )?.full_name ??
                "Responsável não localizado"
              : "Sem responsável",

          origin: "registered",
          initials: getInitials(person?.full_name || step.title),
          photoUrl: person?.photo_url ? (signedUrlsMap.get(person.photo_url) || null) : null,
          isUnassignedAction: !step.responsible_person_id,
          isVisitorWelcome,
          dueStatus,
          filterCategory,
        };
      });

  const unassignedResponsibleMissions: Mission[] = scopedIdentityGroups
    .filter((group) => {
      const journey = getJourneyForGroup(group);
      return !journey?.responsible_person_id;
    })
    .map((group) => {
      return {
        title: `Pessoa sem responsável`,
        reason: `Nenhum líder foi designado para acompanhar a jornada pastoral de ${group.canonical.full_name}.`,
        priority: "Alta",
        href: `/pessoas/${group.canonical.id}`,
        responsibleName: "Não definido",
        actionResponsibleName: "A definir",
        origin: "suggested",
        initials: getInitials(group.canonical.full_name),
        photoUrl: group.canonical.photo_url ? (signedUrlsMap.get(group.canonical.photo_url) || null) : null,
        dueStatus: { type: "no_due", label: "Sem líder" },
        filterCategory: "unassigned",
      };
    });

  const suggestedMissions: Mission[] =
    scopedIdentityGroups
      .filter(
        (group) =>
          !group.members.some(
            (member) =>
              (nextStepsByPerson.get(member.id)
                ?.length ?? 0) > 0,
          ),
      )
      .map((group) => {
        const hasGiftTest =
          group.members.some((member) =>
            (
              eventsByPerson.get(member.id) ??
              []
            ).some(
              (event) =>
                eventTypeById.get(
                  event.event_type_id,
                ) === giftTestEventKey,
            ),
          );

        return {
          title: hasGiftTest
            ? `Definir próximo passo de ${group.canonical.full_name}`
            : `Convidar ${group.canonical.full_name} para o Teste de Dons`,

          reason: hasGiftTest
            ? "A pessoa concluiu o Teste de Dons, mas ainda não possui uma ação aberta."
            : "A pessoa ainda não possui um Teste de Dons concluído nem um próximo passo aberto.",

          priority: "Média",

          href: `/pessoas/${group.canonical.id}/proximo-passo`,

          responsibleName:
            getResponsibleNameForGroup(group),

          actionResponsibleName:
            "A definir",

          origin: "suggested",
          initials: getInitials(group.canonical.full_name),
          photoUrl: group.canonical.photo_url ? (signedUrlsMap.get(group.canonical.photo_url) || null) : null,
          dueStatus: { type: "no_due", label: "Sugestão" },
          filterCategory: "no_action",
        };
      });

  let allMissions = [
    ...registeredMissions,
    ...unassignedResponsibleMissions,
    ...suggestedMissions,
  ];

  const typeWeight: Record<string, number> = {
    overdue: 5,
    warning_4h: 4,
    due_today: 3,
    upcoming: 2,
    no_due: 1,
  };

  allMissions.sort((a, b) => {
    const wA = typeWeight[a.dueStatus?.type || "no_due"];
    const wB = typeWeight[b.dueStatus?.type || "no_due"];
    if (wA !== wB) return wB - wA;

    if (a.dueStatus?.type === "overdue" && b.dueStatus?.type === "overdue") {
       return (b.dueStatus.days || 0) - (a.dueStatus.days || 0);
    }
    if (a.dueStatus?.type === "upcoming" && b.dueStatus?.type === "upcoming") {
       return (a.dueStatus.days || 0) - (b.dueStatus.days || 0);
    }

    return 0;
  });

  if (selectedFilter !== "all") {
    allMissions = allMissions.filter((m) =>
      selectedFilter === "unassigned"
        ? m.filterCategory === "unassigned" || Boolean(m.isUnassignedAction)
        : m.filterCategory === selectedFilter,
    );
  }

  const totalMissionsCount = allMissions.length;
  const missions = isExpanded ? allMissions : allMissions.slice(0, 3);

  const actionsWithoutResponsible =
    scopedNextSteps.filter(
      (step) => !step.responsible_person_id,
    ).length;

  const recommendations: string[] = [];

  if (actionsWithoutResponsible > 0) {
    recommendations.push(
      `${actionsWithoutResponsible} ${
        actionsWithoutResponsible === 1
          ? "ação aberta está"
          : "ações abertas estão"
      } sem responsável definido.`,
    );
  }

  if (
    selectedScope !== "mine" &&
    unassignedIdentityGroups.length > 0
  ) {
    recommendations.push(
      `${unassignedIdentityGroups.length} ${
        unassignedIdentityGroups.length === 1
          ? "pessoa está"
          : "pessoas estão"
      } sem líder responsável definido.`,
    );
  }

  if (peopleWithoutNextStep > 0) {
    recommendations.push(
      `${peopleWithoutNextStep} ${
        peopleWithoutNextStep === 1
          ? "pessoa está"
          : "pessoas estão"
      } sem próximo passo aberto.`,
    );
  }

  if (testsThisWeek > 0) {
    recommendations.push(
      `${testsThisWeek} ${
        testsThisWeek === 1
          ? "Teste de Dons foi concluído"
          : "Testes de Dons foram concluídos"
      } nos últimos sete dias.`,
    );
  }

  if (mostCommonStage) {
    recommendations.push(
      `${mostCommonStage.count} ${
        mostCommonStage.count === 1
          ? "pessoa está"
          : "pessoas estão"
      } atualmente na etapa ${mostCommonStage.label}.`,
    );
  }

  if (groupedDuplicateRecords > 0) {
    recommendations.push(
      `${groupedDuplicateRecords} registros antigos foram agrupados provisoriamente por identidade exata.`,
    );
  }

  if (recommendations.length === 0) {
    recommendations.push(
      "Ainda não existem dados suficientes para produzir recomendações.",
    );
  }

  const recentEvents = scopedEvents
    .slice(0, 5)
    .map((event) => {
      const group =
        groupByPersonId.get(event.person_id);

      const personName =
        group?.canonical.full_name ??
        peopleById.get(event.person_id)
          ?.full_name ??
        "Pessoa não identificada";

      return {
        id: event.id,
        date: formatEventDate(
          event.occurred_at,
        ),
        title: event.title,
        personName,
        relativeDate: formatRelativeDate(
          event.occurred_at,
          referenceDate,
        ),
      };
    });

  const displayName =
    context.displayName ??
    "Líder";

  const latestEventByPersonId = new Map<string, string>();
  for (const ev of events) {
    if (!latestEventByPersonId.has(ev.person_id)) {
      latestEventByPersonId.set(ev.person_id, ev.occurred_at);
    }
  }
  const responsiblePersonByPersonId = new Map<string, string | null>();
  for (const j of journeys) {
    if (!responsiblePersonByPersonId.has(j.person_id)) {
      responsiblePersonByPersonId.set(j.person_id, j.responsible_person_id);
    }
  }
  const openNextStepPersonIds = new Set(nextSteps.map((s) => s.person_id));

  const integralCareSummary = buildIntegralCareCoverage({
    referenceDate: new Date(referenceDate),
    people,
    latestEventByPersonId,
    activeMinistryNamesByPersonId,
    activeCaregiverPersonIds,
    responsiblePersonByPersonId,
    openNextStepPersonIds,
  });

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={churchName}
      currentChurchId={context.churchId}
      availableChurches={availableChurches}
      userName={displayName}
    >
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="flex min-h-20 w-full items-center justify-between gap-5 px-4 lg:px-6">
          <div>
            <Link
              href="/painel"
              className="text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-[#0B1D36]"
            >
              Painel Principal
            </Link>

            <h1 className="mt-0.5 text-xl font-black text-[#0B1D36] sm:text-2xl">
              Central Pastoral
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {["owner", "administrator", "pastor"].includes(
              context.role,
            ) && (
              <>
                <Button href="/visitantes" variant="outline" className="px-3 sm:px-4" aria-label="Visitantes">
                  <UserRoundCheck className="h-5 w-5 sm:mr-2 sm:h-4 sm:w-4" />
                  <span className="hidden sm:inline">Visitantes</span>
                </Button>
                <Button href="/cuidados" variant="outline" className="px-3 sm:px-4" aria-label="Cuidadores">
                  <HeartHandshake className="h-5 w-5 sm:mr-2 sm:h-4 sm:w-4" />
                  <span className="hidden sm:inline">Cuidadores</span>
                </Button>
                <Button href="/ministerios" variant="outline" className="px-3 sm:px-4" aria-label="Ministérios">
                  <LayoutGrid className="h-5 w-5 sm:mr-2 sm:h-4 sm:w-4" />
                  <span className="hidden sm:inline">Ministérios</span>
                </Button>
              </>
            )}

            <Button href="/pessoas" className="px-3 sm:px-4">
              <span className="hidden sm:inline">Ver pessoas</span>
              <span className="sm:hidden">Pessoas</span>
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <div className="w-full px-4 py-6 lg:px-6">
        <section className="rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
          <div className="flex items-start gap-3">
            <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />

            <div>
              <p className="font-extrabold text-[#0B1D36]">
                Central conectada aos dados reais
              </p>

              <p className="mt-1 text-sm leading-6 text-[#122B4A]/65">
                Os indicadores abaixo são calculados
                a partir do Supabase. Duplicidades
                antigas com o mesmo e-mail e telefone
                são agrupadas provisoriamente.
              </p>
            </div>
          </div>
        </section>

        <section className="mt-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <ChurchSwitcher
              currentChurchId={context.churchId}
              currentChurchName={churchName}
              availableChurches={availableChurches}
            />

            <h2 className="mt-3 text-4xl font-black tracking-tight text-[#0B1D36] sm:text-5xl">
              Pessoas geram próximos passos.
            </h2>

            <p className="mt-4 max-w-2xl text-lg leading-8 text-[#122B4A]/65">
              Acompanhe a jornada, identifique
              oportunidades e transforme informações
              em cuidado ministerial.
            </p>

            <p className="mt-3 text-xs font-semibold text-[#122B4A]/40">
              Usuário atual: {displayName}
            </p>

            <div className="mt-6 flex flex-wrap gap-2">
              <Link
                href="/central-pastoral"
                className={`rounded-full border px-4 py-2 text-sm font-extrabold transition ${
                  selectedScope === "all"
                    ? "border-[#0B1D36] bg-[#0B1D36] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-[#C4A35A]"
                }`}
              >
                Todas ({identityGroups.length})
              </Link>

              <Link
                href="/central-pastoral?scope=mine"
                className={`rounded-full border px-4 py-2 text-sm font-extrabold transition ${
                  selectedScope === "mine"
                    ? "border-[#0B1D36] bg-[#0B1D36] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-[#C4A35A]"
                }`}
              >
                Meus acompanhamentos (
                {myIdentityGroups.length})
              </Link>

              <Link
                href="/central-pastoral?scope=unassigned"
                className={`rounded-full border px-4 py-2 text-sm font-extrabold transition ${
                  selectedScope === "unassigned"
                    ? "border-[#0B1D36] bg-[#0B1D36] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-[#C4A35A]"
                }`}
              >
                Sem responsável (
                {unassignedIdentityGroups.length})
              </Link>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-xs">
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-slate-500">
              Cobertura da Jornada
            </p>

            <p className="mt-1 text-xs font-bold text-[#9B7C39]">
              {scopeLabel}
            </p>

            <div className="mt-2 flex items-end gap-3">
              <span className="text-4xl font-black text-[#0B1D36]">
                {coverageScore}%
              </span>

              <span className="mb-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-extrabold text-slate-700">
                {coverageLabel}
              </span>
            </div>

            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, coverageScore))}%` }}
              />
            </div>

            <p className="mt-3 max-w-[260px] text-xs leading-5 text-slate-500">
              Indicador operacional baseado em jornada,
              eventos e próximos passos. Não representa
              maturidade espiritual.
            </p>
          </div>
        </section>

        <section className="mt-10 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <Card>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
              <Users className="h-6 w-6" />
            </div>

            <p className="mt-6 text-4xl font-black text-[#0B1D36]">
              {totalPeople}
            </p>

            <h3 className="mt-2 font-black text-[#0B1D36]">
              Pessoas acompanhadas
            </h3>

            <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
              {totalRawRecords} registros existentes no
              banco.
            </p>
          </Card>

          <Card>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
              <Route className="h-6 w-6" />
            </div>

            <p className="mt-6 text-4xl font-black text-[#0B1D36]">
              {peopleWithJourney}
            </p>

            <h3 className="mt-2 font-black text-[#0B1D36]">
              Em jornada
            </h3>

            <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
              Pessoas com uma jornada ativa ou em
              acompanhamento.
            </p>
          </Card>

          <Card>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
              <Compass className="h-6 w-6" />
            </div>

            <p className="mt-6 text-4xl font-black text-[#0B1D36]">
              {peopleWithGiftTest}
            </p>

            <h3 className="mt-2 font-black text-[#0B1D36]">
              Com Teste de Dons
            </h3>

            <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
              Pessoas que já possuem pelo menos um
              resultado registrado.
            </p>
          </Card>

          <Card>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
              <ClipboardCheck className="h-6 w-6" />
            </div>

            <p className="mt-6 text-4xl font-black text-[#0B1D36]">
              {peopleWithoutNextStep}
            </p>

            <h3 className="mt-2 font-black text-[#0B1D36]">
              Sem próximo passo
            </h3>

            <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
              Pessoas que ainda não possuem uma ação
              aberta.
            </p>
          </Card>
        </section>

        <section className="mt-8 grid gap-6 xl:grid-cols-[1.3fr_0.7fr]">
          <Card>
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                  Ações prioritárias
                </p>

                <h2 className="mt-2 text-2xl font-black text-[#0B1D36]">
                  Próximos passos
                </h2>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button href={`?scope=${selectedScope}&filter=all&expanded=${isExpanded}`} variant={selectedFilter === "all" ? "primary" : "outline"} size="sm">Todas</Button>
              <Button href={`?scope=${selectedScope}&filter=overdue&expanded=${isExpanded}`} variant={selectedFilter === "overdue" ? "primary" : "outline"} size="sm">Vencidas / Atrasadas</Button>
              <Button href={`?scope=${selectedScope}&filter=warning_4h&expanded=${isExpanded}`} variant={selectedFilter === "warning_4h" ? "primary" : "outline"} size="sm">Atenção (&lt;4h)</Button>
              <Button href={`?scope=${selectedScope}&filter=unassigned&expanded=${isExpanded}`} variant={selectedFilter === "unassigned" ? "primary" : "outline"} size="sm">Sem responsável</Button>
              <Button href={`?scope=${selectedScope}&filter=no_action&expanded=${isExpanded}`} variant={selectedFilter === "no_action" ? "primary" : "outline"} size="sm">Sem próxima ação</Button>
              <Button href={`?scope=${selectedScope}&filter=care_coverage&expanded=${isExpanded}`} variant={selectedFilter === "care_coverage" ? "primary" : "outline"} size="sm">
                Cobertura P1 ({integralCareSummary.items.length})
              </Button>
            </div>

            {selectedFilter === "care_coverage" ? (
              <div className="mt-6 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Membros &gt;30d sem registro
                    </p>
                    <p className="mt-1 text-2xl font-black text-[#0B1D36]">
                      {integralCareSummary.membersWithoutRecentInteractionCount}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Sinal operacional para contato gentil de cuidado
                    </p>
                  </div>
                  <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                      Voluntários sem cuidador/discipulador
                    </p>
                    <p className="mt-1 text-2xl font-black text-amber-950">
                      {integralCareSummary.volunteersWithoutCareCount}
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-800/80">
                      Acompanhamento de cuidado (sem pontuação espiritual)
                    </p>
                  </div>
                </div>
                {integralCareSummary.items.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-sm font-bold text-[#0B1D36]">
                    Todos os membros e voluntários possuem acompanhamento recente ou designado.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {integralCareSummary.items.slice(0, isExpanded ? 50 : 8).map((item) => (
                      <div key={`${item.personId}-${item.kind}`} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-sm text-[#0B1D36]">{item.fullName}</span>
                            <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-[#122B4A]">
                              {item.label}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{item.detail}</p>
                        </div>
                        <Button href={item.href} variant="outline" size="sm">
                          Abrir Perfil
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : missions.length > 0 ? (
              <>
                <div className="mt-6 divide-y divide-[#122B4A]/10">
                  {missions.map((mission) => (
                  <article
                    key={`${mission.href}-${mission.title}`}
                    className="grid gap-4 py-5 first:pt-0 last:pb-0 md:grid-cols-[1fr_auto] md:items-center"
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <AvatarFallback
                        photoUrl={mission.photoUrl}
                        alt={mission.title}
                        initials={mission.initials}
                        className="h-12 w-12 rounded-2xl text-base"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-black text-[#0B1D36]">
                          {mission.title}
                        </h3>

                        <span className="rounded-full bg-[#C4A35A]/15 px-2.5 py-1 text-xs font-bold text-[#8B7139]">
                            {mission.priority}
                          </span>
                          {mission.dueStatus?.type === "overdue" && (
                            <span className="rounded-full bg-red-600 px-2.5 py-1 text-xs font-black text-white">
                              🔴 {mission.dueStatus.label}
                            </span>
                          )}
                          {mission.dueStatus?.type === "warning_4h" && (
                            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900 border border-amber-300">
                              🟠 {mission.dueStatus.label}
                            </span>
                          )}
                          {mission.isUnassignedAction && (
                            <span className="rounded-full bg-orange-100 px-2.5 py-1 text-xs font-bold text-orange-900 border border-orange-300">
                              Sem responsável
                            </span>
                          )}
                          {mission.dueStatus?.type === "due_today" && (
                            <span className="rounded-full bg-orange-100 px-2.5 py-1 text-xs font-bold text-orange-700 border border-orange-200">
                              🟠 {mission.dueStatus.label}
                            </span>
                          )}
                          {mission.dueStatus?.type === "upcoming" && (
                            <span className="rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-bold text-yellow-700 border border-yellow-200">
                              🟡 {mission.dueStatus.label}
                            </span>
                          )}

                        {mission.origin ===
                          "suggested" && (
                          <span className="rounded-full bg-[#122B4A]/5 px-2.5 py-1 text-xs font-bold text-[#122B4A]/55">
                            Sugestão
                          </span>
                        )}
                      </div>

                      <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
                        {mission.reason}
                      </p>

                      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs font-extrabold text-[#122B4A]/50">
                        <p className="inline-flex items-center gap-2">
                          <UserRoundCheck className="h-4 w-4 text-[#9B7C39]" />
                          Jornada:{" "}
                          {mission.responsibleName}
                        </p>

                        <p className="inline-flex items-center gap-2">
                          <ClipboardCheck className="h-4 w-4 text-[#9B7C39]" />
                          Ação:{" "}
                          {mission.actionResponsibleName}
                        </p>
                      </div>
                    </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {mission.isVisitorWelcome && (
                        <Button
                          href="/visitantes"
                          variant="primary"
                          size="sm"
                        >
                          Acolher visitante
                        </Button>
                      )}
                      <Button
                        href={mission.href}
                        variant="outline"
                        size="sm"
                      >
                        Abrir pessoa
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
              {!isExpanded && totalMissionsCount > 3 && (
                <div className="mt-4 pt-4 border-t border-[#122B4A]/10 text-center">
                  <Button href={`?scope=${selectedScope}&filter=${selectedFilter}&expanded=true`} variant="outline" className="w-full sm:w-auto">
                    Ver todas ({totalMissionsCount})
                  </Button>
                </div>
              )}
              </>
            ) : (
              <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center">
                <CircleCheck className="mx-auto h-8 w-8 text-emerald-600" />

                <p className="mt-3 font-black text-[#0B1D36]">
                  Nenhuma ação prioritária
                </p>
              </div>
            )}
          </Card>

          <Card variant="dark">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-[#D5BC82]">
                <BrainCircuit className="h-6 w-6" />
              </div>

              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#D5BC82]">
                  Inteligência Ministerial
                </p>

                <h2 className="mt-1 text-xl font-black text-white">
                  Recomendações por regras
                </h2>
              </div>
            </div>

            <div className="mt-6 space-y-3">
              {recommendations
                .slice(0, 4)
                .map((recommendation) => (
                  <div
                    key={recommendation}
                    className="rounded-2xl border border-white/10 bg-white/[0.06] p-4"
                  >
                    <p className="text-sm font-semibold leading-6 text-white/85">
                      {recommendation}
                    </p>
                  </div>
                ))}
            </div>

            <p className="mt-5 border-t border-white/10 pt-5 text-xs leading-5 text-white/45">
              Estas recomendações são determinísticas e
              explicáveis. Nenhuma ação é executada sem
              confirmação humana.
            </p>
          </Card>
        </section>

        <section className="mt-8 grid gap-6 lg:grid-cols-2">
          <Card>
            <div className="flex items-center gap-3">
              <Route className="h-6 w-6 text-[#9B7C39]" />

              <h2 className="text-xl font-black text-[#0B1D36]">
                Distribuição das jornadas
              </h2>
            </div>

            {journeyDistribution.length > 0 ? (
              <div className="mt-7 space-y-5">
                {journeyDistribution.map(
                  (item) => {
                    const percentage =
                      totalPeople > 0
                        ? Math.round(
                            (item.count /
                              totalPeople) *
                              100,
                          )
                        : 0;

                    return (
                      <div key={item.label}>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-sm font-bold text-[#122B4A]">
                            {item.label}
                          </span>

                          <span className="text-sm font-black text-[#0B1D36]">
                            {item.count} ·{" "}
                            {percentage}%
                          </span>
                        </div>

                        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#122B4A]/8">
                          <div
                            className="h-full rounded-full bg-[#C4A35A]"
                            style={{
                              width: `${percentage}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  },
                )}
              </div>
            ) : (
              <div className="mt-7 rounded-2xl bg-slate-50 border border-slate-200 p-6 text-center">
                <p className="font-black text-[#0B1D36]">
                  Nenhuma jornada disponível
                </p>
              </div>
            )}
          </Card>

          <Card>
            <div className="flex items-center gap-3">
              <CalendarDays className="h-6 w-6 text-[#9B7C39]" />

              <h2 className="text-xl font-black text-[#0B1D36]">
                Acontecimentos recentes
              </h2>
            </div>

            {recentEvents.length > 0 ? (
              <div className="mt-6 space-y-4">
                {recentEvents.map((event) => (
                  <article
                    key={event.id}
                    className="flex gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4"
                  >
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#122B4A] text-center text-[10px] font-black text-white">
                      {event.date}
                    </div>

                    <div>
                      <h3 className="font-black text-[#0B1D36]">
                        {event.title}
                      </h3>

                      <p className="mt-1 text-sm font-semibold text-[#122B4A]/65">
                        {event.personName}
                      </p>

                      <p className="mt-1 text-xs text-[#122B4A]/45">
                        {event.relativeDate}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="mt-6 rounded-2xl bg-slate-50 border border-slate-200 p-6 text-center">
                <p className="font-black text-[#0B1D36]">
                  Nenhum acontecimento registrado
                </p>
              </div>
            )}
          </Card>
        </section>

        <section className="mt-8">
          <Card variant="highlight">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                  <HeartHandshake className="h-6 w-6" />
                </div>

                <div>
                  <h2 className="text-xl font-black text-[#0B1D36]">
                    Frutos dos últimos sete dias
                  </h2>

                  <p className="mt-2 max-w-3xl text-sm leading-6 text-[#122B4A]/65">
                    A Central Pastoral também deve
                    celebrar o desenvolvimento, não
                    apenas mostrar pendências.
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4 text-center">
                  <p className="text-2xl font-black text-[#0B1D36]">
                    {newPeopleThisWeek}
                  </p>

                  <p className="mt-1 text-xs font-bold text-[#122B4A]/55">
                    Novas pessoas
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4 text-center">
                  <p className="text-2xl font-black text-[#0B1D36]">
                    {testsThisWeek}
                  </p>

                  <p className="mt-1 text-xs font-bold text-[#122B4A]/55">
                    Testes concluídos
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4 text-center">
                  <p className="text-2xl font-black text-[#0B1D36]">
                    {eventsThisWeek}
                  </p>

                  <p className="mt-1 text-xs font-bold text-[#122B4A]/55">
                    Acontecimentos
                  </p>
                </div>
              </div>
            </div>
          </Card>
        </section>
      </div>
    </main>
    </AuthenticatedShell>
  );
}
