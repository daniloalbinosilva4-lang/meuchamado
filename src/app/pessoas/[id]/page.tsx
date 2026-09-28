import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  BookOpen,
  CalendarDays,
  Circle,
  CircleCheck,
  Clock3,
  Compass,
  Crown,
  HeartHandshake,
  Mail,
  MapPin,
  Phone,
  PlayCircle,
  Route,
  Sparkles,
  Star,
  UserRound,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import GiftsChart from "@/components/GiftsChart";
import { CompleteMilestoneButton } from "./CompleteMilestoneButton";
import { NextStepStatusActions } from "./NextStepStatusActions";
import { ResponsibleLeaderManager } from "./ResponsibleLeaderManager";

export const dynamic = "force-dynamic";

type PersonJourneyPageProps = {
  params: Promise<{
    id: string;
  }>;
};

type JourneyStageStatus =
  | "completed"
  | "current"
  | "pending"
  | "skipped"
  | "blocked";

type JourneyMilestoneStatus =
  | "completed"
  | "in_progress"
  | "pending"
  | "skipped"
  | "blocked";

type JourneyStage = {
  id: string;
  name: string;
  status: JourneyStageStatus;
  date: string;
};

type TimelineItem = {
  id: string;
  date: string;
  title: string;
  description: string;
  occurredAt: string;
  type:
    | "journey"
    | "action_created"
    | "action_started"
    | "action_completed"
    | "action_cancelled";
};

type Gift = {
  name: string;
  percentage: number;
};

type NextStepRow = {
  id: string;
  title: string;
  description: string | null;
  reason: string | null;
  priority: string;
  due_at: string | null;
  status:
    | "pending"
    | "in_progress"
    | "completed"
    | "cancelled";
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  responsible_person_id: string | null;
};

type OpenNextStepRow = NextStepRow & {
  status: "pending" | "in_progress";
};

function isOpenNextStep(
  step: NextStepRow,
): step is OpenNextStepRow {
  return (
    step.status === "pending" ||
    step.status === "in_progress"
  );
}

type LeaderOption = {
  membershipId: string;
  personId: string;
  name: string;
  role: string;
};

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

function getNextStepStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    pending: "Pendente",
    in_progress: "Em andamento",
    completed: "Concluída",
    cancelled: "Cancelada",
  };

  return labels[status] ?? status;
}

function getPriorityLabel(priority: string): string {
  const labels: Record<string, string> = {
    low: "Baixa",
    medium: "Média",
    high: "Alta",
    urgent: "Urgente",
  };

  return labels[priority] ?? "Média";
}

function formatDate(value: string | null): string {
  if (!value) {
    return "Ainda não iniciado";
  }

  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function formatTimelineDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    timeZone: "America/Sao_Paulo",
  })
    .format(new Date(value))
    .replace(".", "")
    .toUpperCase();
}

function formatDeadline(value: string | null): string {
  if (!value) {
    return "Sem prazo definido";
  }

  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function asObject(
  value: unknown,
): Record<string, unknown> {
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    return value as Record<string, unknown>;
  }

  return {};
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(
    (item): item is string =>
      typeof item === "string",
  );
}

function getGiftName(key: string): string {
  const names: Record<string, string> = {
    administracao: "Administração",
    apostolado: "Apostolado",
    conhecimento: "Conhecimento",
    cura: "Cura",
    discernimento: "Discernimento",
    ensino: "Ensino",
    evangelismo: "Evangelismo",
    exortacao: "Exortação",
    fe: "Fé",
    generosidade: "Generosidade",
    hospitalidade: "Hospitalidade",
    intercessao: "Intercessão",
    lideranca: "Liderança",
    misericordia: "Misericórdia",
    pastoreio: "Pastoreio",
    profecia: "Profecia",
    sabedoria: "Sabedoria",
    servico: "Serviço",
  };

  return (
    names[key] ??
    key
      .replace(/_/g, " ")
      .replace(/\b\w/g, (letter) =>
        letter.toUpperCase(),
      )
  );
}

function extractGifts(
  metadataValue: unknown,
): Gift[] {
  const metadata = asObject(metadataValue);
  const scores = asObject(metadata.scores);
  const topGifts = asStringArray(
    metadata.top_gifts,
  );

  const giftKeys =
    topGifts.length > 0
      ? topGifts
      : Object.keys(scores)
          .sort(
            (first, second) =>
              Number(scores[second] ?? 0) -
              Number(scores[first] ?? 0),
          )
          .slice(0, 5);

  return giftKeys.slice(0, 5).map((key) => ({
    name: getGiftName(key),
    percentage: Math.max(
      0,
      Math.min(
        100,
        Number(scores[key] ?? 0),
      ),
    ),
  }));
}

function getStageIcon(stageName: string) {
  switch (stageName) {
    case "Primeiro Contato":
      return HeartHandshake;

    case "Integração":
    case "Life":
      return Users;

    case "Crescimento":
      return BookOpen;

    case "Descoberta do Chamado":
      return Compass;

    case "Serviço":
      return UserRound;

    case "Liderança":
      return Crown;

    case "Multiplicação":
      return Star;

    default:
      return Circle;
  }
}

function getTimelineIcon(type: TimelineItem["type"]) {
  switch (type) {
    case "action_started":
      return PlayCircle;

    case "action_completed":
      return CircleCheck;

    case "action_cancelled":
      return Ban;

    case "action_created":
      return Route;

    default:
      return Clock3;
  }
}

export default async function PersonJourneyPage({
  params,
}: PersonJourneyPageProps) {
  const { id } = await params;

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

  const { data: personData, error: personError } =
    await supabase
      .from("people")
      .select(
        "id, church_id, full_name, email, phone, city, state, situation",
      )
      .eq("id", id)
      .eq("church_id", context.churchId)
      .maybeSingle();

  if (personError || !personData) {
    notFound();
  }

  const canManageJourney = [
    "owner",
    "administrator",
    "pastor",
  ].includes(context.role);

  const { data: churchData } = await supabase
    .from("churches")
    .select("name")
    .eq("id", context.churchId)
    .maybeSingle();

  const { data: journeyData } = await supabase
    .from("person_journeys")
    .select(
      "id, journey_model_id, current_milestone_id, responsible_person_id, status, progress_percent",
    )
    .eq("church_id", context.churchId)
    .eq("person_id", id)
    .in("status", [
      "not_started",
      "active",
      "paused",
      "completed",
    ])
    .order("created_at", {
      ascending: false,
    })
    .limit(1)
    .maybeSingle();

  let leaderOptions: LeaderOption[] = [];

  if (journeyData) {
    const { data: leaderMembershipsData } =
      await supabase
        .from("church_memberships")
        .select("id, person_id, role")
        .eq("church_id", context.churchId)
        .eq("status", "active")
        .not("accepted_at", "is", null)
        .not("person_id", "is", null)
        .in("role", [
          "owner",
          "administrator",
          "pastor",
          "leader",
          "discipler",
          "cell_leader",
        ]);

    const leaderMemberships =
      (leaderMembershipsData ?? []) as Array<{
        id: string;
        person_id: string;
        role: string;
      }>;

    const leaderPersonIds = Array.from(
      new Set(
        leaderMemberships.map(
          (membership) => membership.person_id,
        ),
      ),
    );

    if (leaderPersonIds.length > 0) {
      const { data: leaderPeopleData } =
        await supabase
          .from("people")
          .select(
            "id, full_name, preferred_name, situation",
          )
          .eq("church_id", context.churchId)
          .in("id", leaderPersonIds)
          .neq("situation", "archived");

      const leaderPeopleById = new Map(
        (leaderPeopleData ?? []).map((person) => [
          person.id,
          person,
        ]),
      );

      const roleWeight: Record<string, number> = {
        owner: 1,
        administrator: 2,
        pastor: 3,
        leader: 4,
        discipler: 5,
        cell_leader: 6,
      };

      const seenPeople = new Set<string>();

      leaderOptions = [...leaderMemberships]
        .sort((first, second) => {
          const roleDifference =
            (roleWeight[first.role] ?? 99) -
            (roleWeight[second.role] ?? 99);

          if (roleDifference !== 0) {
            return roleDifference;
          }

          const firstName =
            leaderPeopleById.get(first.person_id)
              ?.full_name ?? "";

          const secondName =
            leaderPeopleById.get(second.person_id)
              ?.full_name ?? "";

          return firstName.localeCompare(
            secondName,
            "pt-BR",
          );
        })
        .flatMap((membership) => {
          if (
            seenPeople.has(membership.person_id)
          ) {
            return [];
          }

          const person = leaderPeopleById.get(
            membership.person_id,
          );

          if (!person) {
            return [];
          }

          seenPeople.add(membership.person_id);

          return [
            {
              membershipId: membership.id,
              personId: membership.person_id,
              name:
                person.preferred_name?.trim() ||
                person.full_name,
              role: membership.role,
            },
          ];
        });
    }
  }

  let milestonesData: Array<{
    id: string;
    display_name: string;
    position: number;
  }> = [];

  let milestoneStatesData: Array<{
    milestone_id: string;
    status: JourneyMilestoneStatus;
    started_at: string | null;
    completed_at: string | null;
  }> = [];

  if (journeyData) {
    const [milestonesResult, statesResult] =
      await Promise.all([
        supabase
          .from("journey_milestones")
          .select(
            "id, display_name, position",
          )
          .eq(
            "journey_model_id",
            journeyData.journey_model_id,
          )
          .eq("is_active", true)
          .order("position", {
            ascending: true,
          }),

        supabase
          .from(
            "person_journey_milestones",
          )
          .select(
            "milestone_id, status, started_at, completed_at",
          )
          .eq(
            "person_journey_id",
            journeyData.id,
          ),
      ]);

    milestonesData =
      milestonesResult.data ?? [];

    milestoneStatesData =
      (statesResult.data ??
        []) as typeof milestoneStatesData;
  }

  const [
    eventsResult,
    nextStepsResult,
  ] = await Promise.all([
    supabase
      .from("journey_events")
      .select(
        "id, title, description, occurred_at, event_type_id, metadata",
      )
      .eq("church_id", context.churchId)
      .eq("person_id", id)
      .eq("status", "valid")
      .order("occurred_at", {
        ascending: false,
      }),

    supabase
      .from("next_steps")
      .select(
        "id, title, description, reason, priority, due_at, status, created_at, started_at, completed_at, cancelled_at, cancellation_reason, responsible_person_id",
      )
      .eq("church_id", context.churchId)
      .eq("person_id", id)
      .order("created_at", {
        ascending: false,
      }),
  ]);

  const canAccessMinistries = [
    "owner",
    "administrator",
    "pastor",
  ].includes(context.role);

  let personMinistries: Array<{
    id: string;
    ministry_id: string;
    role: string;
    joined_at: string;
    ministry_name: string;
  }> = [];
  let ministriesError = false;

  if (canAccessMinistries) {
    const { data: memData, error: memError } = await supabase
      .from("ministry_memberships")
      .select("id, ministry_id, role, joined_at, ministries(name, is_active)")
      .eq("person_id", id)
      .eq("church_id", context.churchId)
      .eq("status", "active")
      .order("joined_at", { ascending: false });

    if (memError) {
      console.error("Erro ao carregar ministérios da pessoa:", memError);
      ministriesError = true;
    } else if (memData) {
      personMinistries = memData
        .filter((m) => {
          const min = Array.isArray(m.ministries) ? m.ministries[0] : m.ministries;
          return min?.is_active === true;
        })
        .map((m) => {
          const min = Array.isArray(m.ministries) ? m.ministries[0] : m.ministries;
          return {
            id: m.id,
            ministry_id: m.ministry_id,
            role: m.role,
            joined_at: m.joined_at,
            ministry_name: min?.name ?? "Ministério Desconhecido",
          };
        });
    }
  }

  const events = eventsResult.data ?? [];

  const nextSteps: NextStepRow[] =
    nextStepsResult.data ?? [];

  const openNextStep =
    nextSteps.find(isOpenNextStep) ?? null;

  const openNextStepResponsibleName =
    openNextStep?.responsible_person_id
      ? leaderOptions.find(
          (leader) =>
            leader.personId ===
            openNextStep.responsible_person_id,
        )?.name ??
        "Responsável não localizado"
      : "A definir";

  const eventTypeIds = Array.from(
    new Set(
      events
        .map((event) => event.event_type_id)
        .filter(Boolean),
    ),
  );

  let eventTypeData: Array<{
    id: string;
    internal_key: string;
  }> = [];

  if (eventTypeIds.length > 0) {
    const { data } = await supabase
      .from("journey_event_types")
      .select("id, internal_key")
      .in("id", eventTypeIds);

    eventTypeData = data ?? [];
  }

  const eventTypeById = new Map(
    eventTypeData.map((eventType) => [
      eventType.id,
      eventType.internal_key,
    ]),
  );

  const giftTestEvent = events.find(
    (event) =>
      eventTypeById.get(
        event.event_type_id,
      ) ===
      "spiritual_gifts_test_completed",
  );

  const gifts = giftTestEvent
    ? extractGifts(giftTestEvent.metadata)
    : [];

  let responsibleLeader = "Não definido";

  if (
    journeyData?.responsible_person_id
  ) {
    const { data } = await supabase
      .from("people")
      .select("full_name")
      .eq("church_id", context.churchId)
      .eq(
        "id",
        journeyData.responsible_person_id,
      )
      .maybeSingle();

    responsibleLeader =
      data?.full_name ?? "Não definido";
  }

  const milestoneStateById = new Map(
    milestoneStatesData.map((state) => [
      state.milestone_id,
      state,
    ]),
  );

  const stages: JourneyStage[] =
    milestonesData.map((milestone) => {
      const state =
        milestoneStateById.get(milestone.id);

      let status: JourneyStageStatus =
        "pending";

      if (state?.status === "completed") {
        status = "completed";
      } else if (
        state?.status === "in_progress"
      ) {
        status = "current";
      } else if (
        state?.status === "skipped"
      ) {
        status = "skipped";
      } else if (
        state?.status === "blocked"
      ) {
        status = "blocked";
      }

      return {
        id: milestone.id,
        name: milestone.display_name,
        status,
        date:
          status === "completed"
            ? formatDate(
                state?.completed_at ?? null,
              )
            : status === "current"
              ? "Em andamento"
              : "Ainda não iniciado",
      };
    });

  const currentMilestone =
    milestonesData.find(
      (milestone) =>
        milestone.id ===
        journeyData?.current_milestone_id,
    );

  const progress = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        Number(
          journeyData?.progress_percent ?? 0,
        ),
      ),
    ),
  );

  const timeline: TimelineItem[] =
    events.map((event) => ({
      id: `event-${event.id}`,
      date: formatTimelineDate(
        event.occurred_at,
      ),
      title: event.title,
      description:
        event.description ??
        "Acontecimento registrado na jornada.",
      occurredAt: event.occurred_at,
      type: "journey",
    }));

  nextSteps.forEach((step) => {
    timeline.push({
      id: `next-step-created-${step.id}`,
      date: formatTimelineDate(
        step.created_at,
      ),
      title: "Próximo passo criado",
      description: `A ação “${step.title}” foi registrada.`,
      occurredAt: step.created_at,
      type: "action_created",
    });

    if (step.started_at) {
      timeline.push({
        id: `next-step-started-${step.id}`,
        date: formatTimelineDate(
          step.started_at,
        ),
        title: "Próximo passo iniciado",
        description: `A execução de “${step.title}” foi iniciada.`,
        occurredAt: step.started_at,
        type: "action_started",
      });
    }

    if (step.completed_at) {
      timeline.push({
        id: `next-step-completed-${step.id}`,
        date: formatTimelineDate(
          step.completed_at,
        ),
        title: "Próximo passo concluído",
        description: `A ação “${step.title}” foi concluída.`,
        occurredAt: step.completed_at,
        type: "action_completed",
      });
    }

    if (step.cancelled_at) {
      timeline.push({
        id: `next-step-cancelled-${step.id}`,
        date: formatTimelineDate(
          step.cancelled_at,
        ),
        title: "Próximo passo cancelado",
        description:
          step.cancellation_reason
            ? `A ação “${step.title}” foi cancelada. Motivo: ${step.cancellation_reason}`
            : `A ação “${step.title}” foi cancelada.`,
        occurredAt: step.cancelled_at,
        type: "action_cancelled",
      });
    }
  });

  timeline.sort(
    (first, second) =>
      new Date(
        second.occurredAt,
      ).getTime() -
      new Date(
        first.occurredAt,
      ).getTime(),
  );

  const cityState = [
    personData.city,
    personData.state,
  ]
    .filter(Boolean)
    .join(" - ");

  const currentStageLabel =
    journeyData?.status === "completed"
      ? "Jornada concluída"
      : currentMilestone?.display_name ??
        "Jornada não iniciada";

  const currentResponsibleMembershipId =
    leaderOptions.find(
      (leader) =>
        leader.personId ===
        journeyData?.responsible_person_id,
    )?.membershipId ?? null;

  return (
    <main className="min-h-screen bg-[#F6F2E9] text-[#122B4A]">
      <header className="border-b border-[#122B4A]/10 bg-[#FFFCF7]">
        <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6 lg:px-8">
          <div>
            <Link
              href="/pessoas"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              <ArrowLeft className="h-4 w-4" />
              Pessoas
            </Link>

            <h1 className="mt-1 text-xl font-black text-[#0B1D36]">
              Perfil 360° da Pessoa
            </h1>
          </div>

          <Button
            href="/central-pastoral"
            variant="outline"
          >
            Central Pastoral
          </Button>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {/* 1. CABEÇALHO DA PESSOA */}
        <section className="rounded-[24px] border border-[#122B4A]/10 bg-[#FFFCF7] p-6 sm:p-8">
          <div className="flex flex-col gap-7 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-[24px] bg-[#122B4A] text-2xl font-black text-white">
                {getInitials(personData.full_name)}
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-3xl font-black tracking-tight text-[#0B1D36] sm:text-4xl">
                    {personData.full_name}
                  </h2>
                  <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-700">
                    {getSituationLabel(personData.situation)}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-[#122B4A]/60">
                  <span className="inline-flex items-center gap-2">
                    <Mail className="h-4 w-4" />
                    {personData.email ?? "E-mail não informado"}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <Phone className="h-4 w-4" />
                    {personData.phone ?? "Telefone não informado"}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <MapPin className="h-4 w-4" />
                    {cityState || "Localidade não informada"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 xl:min-w-[300px]">
              <div className="rounded-2xl bg-[#F6F2E9] p-5">
                <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/45">
                  Responsável pelo Acompanhamento
                </p>
                <p className="mt-2 font-black text-[#0B1D36]">
                  {responsibleLeader}
                </p>
              </div>
            </div>
          </div>
          <p className="mt-5 text-xs font-semibold text-[#122B4A]/40">
            {churchData?.name ?? "Igreja não identificada"}
          </p>
        </section>

        {/* 2. VISÃO RÁPIDA */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="flex flex-col justify-center p-5">
            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/45">
              Progresso
            </p>
            <p className="mt-1 text-2xl font-black text-[#0B1D36]">
              {progress}%
            </p>
          </Card>

          <Card className="flex flex-col justify-center p-5">
            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/45">
              Etapa Atual
            </p>
            <p className="mt-1 text-lg font-black text-[#0B1D36] truncate" title={currentStageLabel}>
              {currentStageLabel}
            </p>
          </Card>

          <Card className="flex flex-col justify-center p-5">
            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/45">
              Próxima Ação
            </p>
            <p className="mt-1 text-lg font-black text-[#0B1D36] truncate" title={openNextStep ? openNextStep.title : "Nenhuma ação aberta"}>
              {openNextStep ? openNextStep.title : "Nenhuma ação aberta"}
            </p>
          </Card>

          <Card className="flex flex-col justify-center p-5">
            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/45">
              Teste de Dons
            </p>
            <p className="mt-1 text-lg font-black text-[#0B1D36]">
              {gifts.length > 0 ? "Realizado" : "Pendente"}
            </p>
          </Card>
        </section>

        {/* 3. JORNADA e 4. PRÓXIMO PASSO */}
        <section className="grid gap-6 xl:grid-cols-[1fr_360px]">
          <Card>
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                  Desenvolvimento ministerial
                </p>
                <h2 className="mt-2 text-2xl font-black text-[#0B1D36]">
                  Jornada da Pessoa
                </h2>
              </div>
              <div className="rounded-full bg-[#F6F2E9] px-4 py-2 text-sm font-black text-[#0B1D36]">
                {progress}% concluída
              </div>
            </div>

            <div className="mt-6 h-2.5 overflow-hidden rounded-full bg-[#122B4A]/10">
              <div
                className="h-full rounded-full bg-[#C4A35A]"
                style={{ width: `${progress}%` }}
              />
            </div>

            {stages.length > 0 ? (
              <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {stages.map((stage) => {
                  const Icon = getStageIcon(stage.name);
                  const stageStyles =
                    stage.status === "completed"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : stage.status === "current"
                        ? "border-[#C4A35A]/40 bg-[#C4A35A]/10 text-[#9B7C39]"
                        : stage.status === "blocked"
                          ? "border-red-200 bg-red-50 text-red-700"
                          : "border-[#122B4A]/10 bg-[#F6F2E9] text-[#122B4A]/40";

                  return (
                    <article key={stage.id} className={`rounded-2xl border p-4 ${stageStyles}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/70">
                          {stage.status === "completed" ? (
                            <CircleCheck className="h-5 w-5" />
                          ) : stage.status === "current" ? (
                            <Clock3 className="h-5 w-5" />
                          ) : (
                            <Icon className="h-5 w-5" />
                          )}
                        </div>
                        <span className="text-[10px] font-black uppercase tracking-[0.12em]">
                          {stage.status === "completed"
                            ? "Concluído"
                            : stage.status === "current"
                              ? "Em andamento"
                              : stage.status === "blocked"
                                ? "Bloqueado"
                                : "Pendente"}
                        </span>
                      </div>
                      <h3 className="mt-4 font-black text-[#0B1D36]">
                        {stage.name}
                      </h3>
                      <p className="mt-2 text-xs font-semibold opacity-75">
                        {stage.date}
                      </p>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="mt-8 rounded-2xl bg-[#F6F2E9] p-6 text-center">
                <p className="font-black text-[#0B1D36]">
                  Jornada ainda não configurada
                </p>
              </div>
            )}

            {journeyData?.status === "active" && currentMilestone && (
              <div className="mt-8 border-t border-[#122B4A]/10 pt-6">
                <p className="mb-4 text-xs font-extrabold uppercase tracking-[0.15em] text-[#9B7C39]">
                  Avanço da jornada
                </p>
                <CompleteMilestoneButton
                  personJourneyId={journeyData.id}
                  milestoneId={currentMilestone.id}
                  milestoneName={currentMilestone.display_name}
                  hasOpenNextStep={Boolean(openNextStep)}
                  canManage={canManageJourney}
                />
              </div>
            )}

            {journeyData?.status === "completed" && (
              <div className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                <p className="font-black text-emerald-900">
                  Jornada concluída
                </p>
                <p className="mt-2 text-sm leading-6 text-emerald-800/75">
                  Todas as etapas desta jornada foram concluídas.
                </p>
              </div>
            )}

            {journeyData && (
              <div className="mt-8 border-t border-[#122B4A]/10 pt-6">
                <p className="mb-4 text-xs font-extrabold uppercase tracking-[0.15em] text-[#9B7C39]">
                  Responsável pelo acompanhamento
                </p>
                <ResponsibleLeaderManager
                  personJourneyId={journeyData.id}
                  currentResponsiblePersonId={journeyData.responsible_person_id}
                  currentResponsibleMembershipId={currentResponsibleMembershipId}
                  currentResponsibleName={responsibleLeader}
                  leaders={leaderOptions}
                  canManage={
                    canManageJourney &&
                    ["not_started", "active", "paused"].includes(journeyData.status)
                  }
                />
              </div>
            )}
          </Card>

          <Card variant="highlight">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
              <Route className="h-6 w-6" />
            </div>

            <p className="mt-6 text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
              Próxima ação
            </p>

            {openNextStep ? (
              <>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#122B4A]/8 px-3 py-1 text-xs font-extrabold text-[#122B4A]/65">
                    {getNextStepStatusLabel(openNextStep.status)}
                  </span>
                  <span className="rounded-full bg-[#C4A35A]/15 px-3 py-1 text-xs font-extrabold text-[#8B7139]">
                    Prioridade {getPriorityLabel(openNextStep.priority)}
                  </span>
                </div>

                <h2 className="mt-4 text-2xl font-black text-[#0B1D36]">
                  {openNextStep.title}
                </h2>

                <p className="mt-4 text-sm leading-7 text-[#122B4A]/65">
                  {openNextStep.reason ?? openNextStep.description ?? "Ação registrada para acompanhamento."}
                </p>

                <div className="mt-5 rounded-2xl border border-[#122B4A]/10 bg-[#FFFCF7] p-4">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-[#9B7C39]" />
                    <span className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                      Prazo
                    </span>
                  </div>
                  <p className="mt-2 font-black text-[#0B1D36]">
                    {formatDeadline(openNextStep.due_at)}
                  </p>
                </div>

                <div className="mt-3 rounded-2xl border border-[#122B4A]/10 bg-[#FFFCF7] p-4">
                  <div className="flex items-center gap-2">
                    <UserRoundCheck className="h-4 w-4 text-[#9B7C39]" />
                    <span className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                      Responsável pela ação
                    </span>
                  </div>
                  <p className="mt-2 font-black text-[#0B1D36]">
                    {openNextStepResponsibleName}
                  </p>
                </div>

                <NextStepStatusActions
                  nextStepId={openNextStep.id}
                  personId={personData.id}
                  title={openNextStep.title}
                  status={openNextStep.status}
                  canManage={canManageJourney}
                />
              </>
            ) : (
              <>
                <h2 className="mt-3 text-2xl font-black text-[#0B1D36]">
                  Nenhum próximo passo aberto
                </h2>
                <p className="mt-4 text-sm leading-7 text-[#122B4A]/65">
                  Crie uma ação clara para ajudar esta pessoa a avançar em sua jornada.
                </p>
                {canManageJourney && (
                  <Button
                    href={`/pessoas/${id}/proximo-passo`}
                    fullWidth
                    className="mt-5"
                  >
                    Criar próximo passo
                  </Button>
                )}
              </>
            )}
          </Card>
        </section>

        {/* 5. DONS E CHAMADO & 6. TIMELINE */}
        <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <div className="grid gap-6">


            <Card>
              <div className="flex items-center gap-3">
                <Compass className="h-6 w-6 text-[#9B7C39]" />
                <h2 className="text-xl font-black text-[#0B1D36]">
                  Dons e Chamado
                </h2>
              </div>

              {gifts.length > 0 ? (
                <div className="mt-6">
                  <GiftsChart data={gifts} />
                </div>
              ) : (
                <div className="mt-6 rounded-2xl bg-[#F6F2E9] p-5">
                  <Sparkles className="h-6 w-6 text-[#9B7C39]" />
                  <p className="mt-3 font-black text-[#0B1D36]">
                    Teste ainda não realizado
                  </p>
                  <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
                    O resultado aparecerá aqui após a conclusão do teste.
                  </p>
                </div>
              )}
            </Card>
          </div>

          <Card>
            <div className="flex items-center gap-3">
              <Clock3 className="h-6 w-6 text-[#9B7C39]" />
              <h2 className="text-xl font-black text-[#0B1D36]">
                Linha do tempo
              </h2>
            </div>

            {timeline.length > 0 ? (
              <div className="mt-7 space-y-6">
                {timeline.map((item, index) => {
                  const Icon = getTimelineIcon(item.type);
                  const isLatest = index === 0;

                  return (
                    <article key={item.id} className="relative flex gap-4">
                      {index < timeline.length - 1 && (
                        <div className="absolute left-[27px] top-12 h-[calc(100%+16px)] w-px bg-[#122B4A]/15" />
                      )}

                      <div
                        className={`relative z-10 flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl text-center text-[9px] font-black ${
                          item.type === "action_cancelled"
                            ? "bg-red-50 text-red-700"
                            : item.type === "action_completed"
                              ? "bg-emerald-50 text-emerald-700"
                              : isLatest
                                ? "bg-[#C4A35A] text-[#0B1D36]"
                                : "bg-[#122B4A] text-white"
                        }`}
                      >
                        <Icon className="mb-1 h-4 w-4" />
                        {item.date}
                      </div>

                      <div className="pt-1">
                        <h3 className="font-black text-[#0B1D36]">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-sm leading-6 text-[#122B4A]/60">
                          {item.description}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="mt-7 rounded-2xl bg-[#F6F2E9] p-6 text-center">
                <p className="font-black text-[#0B1D36]">
                  Nenhum acontecimento registrado
                </p>
              </div>
            )}
          </Card>
        </section>

        {/* 7. MINISTÉRIOS & 8. PASTOREIO */}
        <section className="grid gap-6 md:grid-cols-2">
          <Card>
            <div className="flex flex-col h-full justify-between gap-5">
              <div>
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                    <Users className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-[0.15em] text-[#9B7C39]">
                      Módulo de Serviço
                    </p>
                    <h2 className="mt-2 text-xl font-black text-[#0B1D36]">
                      Ministérios
                    </h2>
                  </div>
                </div>
                {!canAccessMinistries ? (
                  <div className="mt-6 rounded-2xl bg-[#F6F2E9] p-5">
                    <p className="font-black text-[#0B1D36]">
                      Área restrita
                    </p>
                    <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
                      Seu perfil atual não possui permissão para visualizar vínculos ministeriais.
                    </p>
                  </div>
                ) : ministriesError ? (
                  <div className="mt-6 rounded-2xl bg-red-50 p-5">
                    <p className="font-black text-red-900">
                      Erro ao carregar
                    </p>
                    <p className="mt-2 text-sm leading-6 text-red-800/70">
                      Não foi possível carregar os ministérios desta pessoa no momento.
                    </p>
                  </div>
                ) : personMinistries.length > 0 ? (
                  <div className="mt-6 flex flex-col gap-3">
                    {personMinistries.map(m => (
                      <div key={m.id} className="rounded-2xl border border-[#122B4A]/10 bg-[#FFFCF7] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <h3 className="font-black text-[#0B1D36]">
                            <Link href={`/ministerios/${m.ministry_id}`} className="hover:underline">
                              {m.ministry_name}
                            </Link>
                          </h3>
                          <p className="text-xs font-semibold text-[#122B4A]/60">
                            Desde {m.joined_at ? new Date(m.joined_at).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }) : 'data não registrada'}
                          </p>
                        </div>
                        <span className={`inline-flex rounded-full px-3 py-1 text-[10px] font-black uppercase tracking-wider ${
                          m.role === 'leader'
                            ? 'bg-[#C4A35A]/15 text-[#8B7139]'
                            : 'bg-[#122B4A]/10 text-[#122B4A]/65'
                        }`}>
                          {m.role === 'leader' ? 'Líder' : 'Membro'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-6 rounded-2xl bg-[#F6F2E9] p-5">
                    <UserRound className="h-6 w-6 text-[#9B7C39]" />
                    <p className="mt-3 font-black text-[#0B1D36]">
                      Nenhum ministério ativo no momento.
                    </p>
                    <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
                      Os ministérios em que esta pessoa estiver servindo aparecerão aqui.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </Card>

          <Card>
            <div className="flex flex-col h-full justify-between gap-5">
              <div>
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                    <HeartHandshake className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-[0.15em] text-[#9B7C39]">
                      Registros Confidenciais
                    </p>
                    <h2 className="mt-2 text-xl font-black text-[#0B1D36]">
                      Pastoreio
                    </h2>
                  </div>
                </div>
                <div className="mt-6 rounded-2xl bg-[#F6F2E9] p-5">
                  <p className="font-black text-[#0B1D36]">
                    Área restrita
                  </p>
                  <p className="mt-2 text-sm leading-6 text-[#122B4A]/60">
                    Anotações e registros pastorais confidenciais da pessoa permanecerão separados da timeline geral, protegidos por permissões específicas de Liderança.
                  </p>
                </div>
              </div>
              <Button variant="outline" disabled className="w-full opacity-50">
                Adicionar registro
              </Button>
            </div>
          </Card>
        </section>
      </div>
    </main>
  );
}
