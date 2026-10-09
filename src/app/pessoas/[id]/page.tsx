import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Circle,
  CircleCheck,
  Clock3,
  Compass,
  Crown,
  Droplet,
  HeartHandshake,
  Mail,
  MapPin,
  Phone,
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
import { PersonAvatar } from "./PersonAvatar";
import { ResponsibleLeaderManager } from "./ResponsibleLeaderManager";
import { NEXT_STEP_TEMPLATES } from "@/lib/next-step-templates";
import {
  projectBaptismMilestone,
  type JourneyTimelineMilestone,
} from "@/lib/journey-timeline";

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
  internalKey: string;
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

function getStageIcon(stage: JourneyStage) {
  switch (stage.internalKey) {
    case "baptism":
      return Droplet;

    default:
      break;
  }

  switch (stage.name) {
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
        "id, church_id, full_name, email, phone, city, state, situation, created_at, photo_url",
      )
      .eq("id", id)
      .eq("church_id", context.churchId)
      .maybeSingle();

  if (personError || !personData) {
    notFound();
  }

  let signedUrl: string | null = null;
  if (personData.photo_url) {
    const { data: signedUrlData } = await supabase.storage
      .from("profile-photos")
      .createSignedUrl(personData.photo_url, 3600);
    signedUrl = signedUrlData?.signedUrl ?? null;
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
    internal_key: string;
    is_active: boolean;
    position: number;
  }> = [];

  let milestoneStatesData: Array<{
    milestone_id: string;
    status: JourneyMilestoneStatus;
    started_at: string | null;
    completed_at: string | null;
  }> = [];

  let baptismMilestoneForDisplay: JourneyTimelineMilestone | null =
    null;

  if (journeyData) {
    const [milestonesResult, statesResult] =
      await Promise.all([
        supabase
          .from("journey_milestones")
          .select(
            "id, display_name, position, internal_key, is_active",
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

    // Existing journeys remain attached to their original model. When that
    // model predates Baptism, project the active Baptism milestone from this
    // church's current model only for the visual trail; never persist it.
    if (
      !milestonesData.some(
        (milestone) => milestone.internal_key === "baptism",
      )
    ) {
      const { data: currentModelBaptism } = await supabase
        .from("journey_milestones")
        .select("id")
        .eq("journey_model_id", journeyData.journey_model_id)
        .eq("internal_key", "baptism")
        .limit(1);

      if (!currentModelBaptism?.length) {
        const { data: defaultJourneyModel } = await supabase
          .from("journey_models")
          .select("id")
          .eq("church_id", context.churchId)
          .eq("status", "active")
          .eq("is_default", true)
          .neq("id", journeyData.journey_model_id)
          .maybeSingle();

        if (defaultJourneyModel) {
          const { data: baptismMilestone } = await supabase
            .from("journey_milestones")
            .select(
              "id, display_name, position, internal_key, is_active",
            )
            .eq("journey_model_id", defaultJourneyModel.id)
            .eq("internal_key", "baptism")
            .eq("is_active", true)
            .maybeSingle();

          if (baptismMilestone) {
            baptismMilestoneForDisplay = {
              id: baptismMilestone.id,
              displayName: baptismMilestone.display_name,
              internalKey: baptismMilestone.internal_key,
              isActive: baptismMilestone.is_active,
              position: baptismMilestone.position,
            };
          }
        }
      }
    }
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

  let milestoneToComplete: {
    personJourneyId: string;
    milestoneId: string;
    milestoneName: string;
  } | null = null;

  if (openNextStep && journeyData && canManageJourney) {
    const matchedTemplate = NEXT_STEP_TEMPLATES.find((t) => t.title === openNextStep.title);
    if (matchedTemplate?.relatedMilestoneKey) {
      const targetMilestone = milestonesData.find((m) => m.internal_key === matchedTemplate.relatedMilestoneKey);

      // Apenas avança se a milestone for exatamente a atual da jornada da pessoa.
      if (targetMilestone && targetMilestone.id === journeyData.current_milestone_id && targetMilestone.is_active) {
        const state = milestoneStatesData.find((s) => s.milestone_id === targetMilestone.id);

        // Só permite completar simultaneamente se já estiver explicitamente "in_progress".
        // (Se estiver 'pending', significa que o usuário precisaria primeiro iniciar a etapa)
        if (state?.status === "in_progress") {
          milestoneToComplete = {
            personJourneyId: journeyData.id,
            milestoneId: targetMilestone.id,
            milestoneName: targetMilestone.display_name,
          };
        }
      }
    }
  }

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

  const timelineMilestones: JourneyTimelineMilestone[] =
    milestonesData.map((milestone) => ({
      id: milestone.id,
      displayName: milestone.display_name,
      internalKey: milestone.internal_key,
      isActive: milestone.is_active,
      position: milestone.position,
    }));

  const displayMilestones = projectBaptismMilestone(
    timelineMilestones,
    baptismMilestoneForDisplay,
  );

  const stages: JourneyStage[] =
    displayMilestones.map((milestone) => {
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
        name: milestone.displayName,
        internalKey: milestone.internalKey,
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

  const currentResponsibleMembershipId =
    leaderOptions.find(
      (leader) =>
        leader.personId ===
        journeyData?.responsible_person_id,
    )?.membershipId ?? null;

  const memberSince = personData.created_at
    ? `Cadastrado em ${new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(personData.created_at))}`
    : "Data de cadastro não registrada";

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
        <section className="rounded-[24px] border border-[#122B4A]/10 bg-[#FFFCF7] p-5 sm:px-8 sm:py-6">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <PersonAvatar
                personId={personData.id}
                fullName={personData.full_name}
                photoUrl={personData.photo_url}
                signedUrl={signedUrl}
                canEdit={canManageJourney}
              />

              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-2xl font-black tracking-tight text-[#0B1D36] sm:text-3xl">
                    {personData.full_name}
                  </h2>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 border border-emerald-200">
                    {getSituationLabel(personData.situation)}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-[#122B4A]/60">
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5" />
                    {personData.phone ?? "Telefone não informado"}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5" />
                    {personData.email ?? "E-mail não informado"}
                  </span>
                  <span className="inline-flex items-center gap-1.5 sm:border-l sm:border-[#122B4A]/20 sm:pl-5">
                    {memberSince}
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-[#122B4A]/60">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
                    {churchData?.name ?? "Igreja não identificada"} — {cityState || "Localidade não informada"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 xl:min-w-[280px]">
              {journeyData ? (
                <details className="group [&_summary::-webkit-details-marker]:hidden">
                  <summary className="list-none cursor-pointer outline-none">
                    {/* VISÃO COMPACTA (PADRÃO) */}
                    <div className="rounded-xl bg-[#F6F2E9] p-4 border border-[#122B4A]/5 hover:border-[#122B4A]/15 transition group-open:hidden">
                      <div className="flex items-center justify-between">
                        <p className="text-[9px] font-black uppercase tracking-[0.15em] text-[#122B4A]/45">
                          Líder Responsável
                        </p>
                        {canManageJourney && (
                          <span className="text-[9px] font-bold text-[#C4A35A] uppercase tracking-wider hover:underline">
                            Alterar
                          </span>
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#122B4A]/10 text-[10px] font-black text-[#122B4A]">
                          {getInitials(responsibleLeader)}
                        </div>
                        <div className="min-w-0">
                          <p className="font-black text-sm text-[#0B1D36] truncate">
                            {responsibleLeader}
                          </p>
                          <p className="text-[9px] uppercase font-bold text-[#122B4A]/40 truncate mt-0.5">
                            Liderança de acompanhamento
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* BOTÃO DE FECHAR (MODO EDIÇÃO) */}
                    <div className="hidden group-open:flex justify-end mb-2">
                      <span className="text-[9px] font-bold text-[#122B4A]/40 uppercase tracking-wider hover:underline">
                        Cancelar alteração
                      </span>
                    </div>
                  </summary>

                  <div className="animate-in fade-in slide-in-from-top-2 duration-200">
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
                </details>
              ) : (
                <div className="rounded-xl bg-[#F6F2E9] p-4 border border-[#122B4A]/5">
                  <p className="text-[9px] font-black uppercase tracking-[0.15em] text-[#122B4A]/45">
                    Líder Responsável
                  </p>
                  <div className="mt-2 flex items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#122B4A]/10 text-[10px] font-black text-[#122B4A]">
                      {getInitials(responsibleLeader)}
                    </div>
                    <div className="min-w-0">
                      <p className="font-black text-sm text-[#0B1D36] truncate">
                        {responsibleLeader}
                      </p>
                      <p className="text-[9px] uppercase font-bold text-[#122B4A]/40 truncate mt-0.5">
                        Liderança de acompanhamento
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 2. JORNADA e 3. PRÓXIMO PASSO */}
        <section className="grid items-start gap-6 xl:grid-cols-[1fr_360px]">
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
              <div className="mt-8">
                <div className="flex items-center justify-end gap-5 mb-5 text-[10px] font-bold uppercase tracking-wider text-[#122B4A]/60">
                  <span className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-emerald-500"></div> Concluído</span>
                  <span className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-[#C4A35A]"></div> Em andamento</span>
                  <span className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-[#122B4A]/15"></div> Pendente</span>
                </div>

                <div className="relative">
                  {/* Connecting Line (hidden on mobile, visible on lg) */}
                  <div className="absolute top-[22px] left-5 right-5 h-1 bg-[#122B4A]/10 hidden lg:block rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full transition-all duration-500" style={{ width: `${progress}%` }} />
                  </div>

                  <div className="flex flex-col lg:flex-row lg:justify-between gap-4 lg:gap-1">
                    {stages.map((stage) => {
                      const Icon = getStageIcon(stage);
                      const isCompleted = stage.status === "completed";
                      const isCurrent = stage.status === "current";
                      const isBlocked = stage.status === "blocked";

                      const circleColor = isCompleted ? "bg-emerald-500 text-white border-emerald-500"
                                        : isCurrent ? "bg-[#C4A35A] text-white border-[#C4A35A]"
                                        : isBlocked ? "bg-red-100 text-red-500 border-red-200"
                                        : "bg-white text-[#122B4A]/30 border-[#122B4A]/15";

                      return (
                        <div key={stage.id} className="relative z-10 flex lg:flex-col items-center gap-3 lg:gap-2 text-left lg:text-center group flex-1">
                          {/* Circle */}
                          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 ${circleColor} transition-transform group-hover:scale-105 bg-[#FFFCF7]`}>
                            {isCompleted ? <CircleCheck className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
                          </div>

                          {/* Text */}
                          <div className="flex-1 lg:w-full">
                            <h3 className={`font-black text-[11px] sm:text-xs leading-tight ${isCurrent || isCompleted ? "text-[#0B1D36]" : "text-[#0B1D36]/60"}`}>
                              {stage.name}
                            </h3>
                            <p className={`mt-0.5 text-[9px] sm:text-[10px] font-bold ${isCurrent ? "text-[#C4A35A]" : "text-[#122B4A]/40"}`}>
                              {stage.date}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-8 rounded-2xl bg-[#F6F2E9] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-[#122B4A]/5">
                  <div>
                    <div className="flex items-center gap-2 text-[13px] font-black text-[#0B1D36]">
                      <Sparkles className="h-3.5 w-3.5 text-[#C4A35A]" />
                      Indicador de Maturidade Ministerial
                    </div>
                    <p className="mt-1 text-[11px] text-[#122B4A]/60">
                      Mostra em que ponto da jornada a pessoa se encontra e qual o próximo passo recomendado.
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-base font-black text-[#0B1D36]">{progress}% <span className="text-[10px] font-semibold text-[#122B4A]/60">da jornada concluída</span></p>
                    <div className="mt-1.5 h-1.5 w-full sm:w-40 overflow-hidden rounded-full bg-[#122B4A]/10 ml-auto">
                      <div className="h-full rounded-full bg-[#C4A35A]" style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-8 rounded-2xl bg-[#F6F2E9] p-6 text-center">
                <p className="font-black text-[#0B1D36]">
                  Jornada ainda não configurada
                </p>
              </div>
            )}



          </Card>

          <Card className="flex flex-col !border-[#9B7C39]/30">
            <div className="flex items-center gap-3">
              <Route className="h-5 w-5 text-[#9B7C39]" />
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                Próxima Ação
              </p>
            </div>

            {openNextStep ? (
              <div className="mt-5 flex flex-col">
                <h2 className="text-lg font-black text-[#0B1D36] leading-tight">
                  {openNextStep.title}
                </h2>

                <p className="mt-1.5 text-xs leading-5 text-[#122B4A]/70">
                  {openNextStep.reason ?? openNextStep.description ?? "Ação registrada para acompanhamento."}
                </p>

                <div className="mt-5 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-[#122B4A]/5 pb-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#122B4A]/50 uppercase tracking-wider">
                      <UserRoundCheck className="h-3.5 w-3.5" />
                      Responsável
                    </div>
                    <span className="text-xs font-semibold text-[#0B1D36]">
                      {openNextStepResponsibleName}
                    </span>
                  </div>

                  <div className="flex items-center justify-between border-b border-[#122B4A]/5 pb-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#122B4A]/50 uppercase tracking-wider">
                      <CalendarDays className="h-3.5 w-3.5" />
                      Prazo
                    </div>
                    <span className="text-xs font-semibold text-[#0B1D36]">
                      {formatDeadline(openNextStep.due_at)}
                    </span>
                  </div>
                </div>

                <div className="mt-5">
                  <NextStepStatusActions
                    nextStepId={openNextStep.id}
                    personId={personData.id}
                    title={openNextStep.title}
                    status={openNextStep.status}
                    canManage={canManageJourney}
                    milestoneToComplete={milestoneToComplete}
                  />
                </div>
              </div>
            ) : (
              <div className="mt-6 flex-1 flex flex-col justify-center">
                <h2 className="text-xl font-black text-[#0B1D36]">
                  {!journeyData ? "Esta pessoa ainda não iniciou sua Jornada" : "Nenhuma ação pendente"}
                </h2>
                <p className="mt-2 text-sm leading-6 text-[#122B4A]/70">
                  {!journeyData ? "O primeiro passo é iniciar o desenvolvimento ministerial desta pessoa." : "Crie uma ação clara para ajudar esta pessoa a avançar em sua jornada."}
                </p>
                {canManageJourney && (
                  <div className="mt-6 flex flex-col gap-3">
                    {!journeyData ? (
                      <>
                        <div className="rounded-xl border border-[#122B4A]/10 bg-[#FFFCF7] px-4 py-3 text-xs text-[#122B4A]/70">
                          Configure a Jornada Ministerial desta pessoa no painel de acompanhamento para rastrear seu progresso completo.
                        </div>
                        <Button
                          href={`/pessoas/${id}/proximo-passo`}
                          variant="outline"
                          fullWidth
                        >
                          Criar outra ação
                        </Button>
                      </>
                    ) : (
                      <Button
                        href={`/pessoas/${id}/proximo-passo`}
                        fullWidth
                      >
                        Criar ação
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>
        </section>

        {/* 4. TIMELINE, DONS, MINISTÉRIOS */}
        <section className="grid gap-6 lg:grid-cols-3 items-start">
          <Card className="order-2 lg:order-1">
            <div className="flex items-center gap-3">
              <Clock3 className="h-6 w-6 text-[#9B7C39]" />
              <h2 className="text-xl font-black text-[#0B1D36]">
                Linha do tempo
              </h2>
            </div>

            {timeline.length > 0 ? (
              <div className="mt-6 space-y-5">
                {timeline.map((item, index) => {
                  const isLatest = index === 0;

                  return (
                    <article key={item.id} className="relative flex gap-4">
                      {index < timeline.length - 1 && (
                        <div className="absolute left-[19px] top-10 h-[calc(100%+4px)] w-px bg-[#122B4A]/10" />
                      )}

                      <div
                        className={`relative z-10 flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-full text-center text-[7px] font-black uppercase tracking-wider ${
                          item.type === "action_cancelled"
                            ? "bg-red-50 text-red-700"
                            : item.type === "action_completed"
                              ? "bg-emerald-50 text-emerald-700"
                              : isLatest
                                ? "bg-[#C4A35A] text-[#0B1D36]"
                                : "bg-[#122B4A]/5 text-[#122B4A]"
                        }`}
                      >
                        <span className="text-[11px] leading-tight">{item.date.substring(0, 2)}</span>
                        <span className="opacity-70">{item.date.substring(3)}</span>
                      </div>

                      <div className="pt-0.5 pb-1">
                        <h3 className="font-black text-sm text-[#0B1D36]">
                          {item.title}
                        </h3>
                        <p className="mt-0.5 text-[11px] leading-5 text-[#122B4A]/60">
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

          <Card className="order-1 lg:order-2">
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

          <Card className="order-3 lg:order-3">
            <div className="flex flex-col h-full justify-between gap-5">
              <div>
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#122B4A] text-white">
                    <Users className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black text-[#0B1D36] mt-1.5">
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
                    <p className="text-[10px] font-black uppercase tracking-[0.13em] text-emerald-600 mb-1">Atual</p>
                    {personMinistries.map(m => (
                      <div key={m.id} className="rounded-2xl border border-[#122B4A]/5 bg-[#FFFCF7] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                        <div className="flex items-center gap-4">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#C4A35A]/10 text-[#9B7C39]">
                            <Users className="h-4 w-4" />
                          </div>
                          <div>
                            <h3 className="font-black text-sm text-[#0B1D36]">
                              <Link href={`/ministerios/${m.ministry_id}`} className="hover:underline">
                                {m.ministry_name}
                              </Link>
                            </h3>
                            <p className="text-[10px] font-bold text-[#122B4A]/40 uppercase mt-0.5">
                              Desde {m.joined_at ? new Date(m.joined_at).toLocaleDateString("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }) : 'data não registrada'}
                            </p>
                          </div>
                        </div>
                        <span className={`inline-flex shrink-0 rounded-full px-3 py-1 text-[10px] font-black uppercase tracking-wider ${
                          m.role === 'leader'
                            ? 'bg-[#C4A35A]/15 text-[#8B7139]'
                            : 'bg-[#122B4A]/5 text-[#122B4A]/60'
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
        </section>

        {/* AVANÇO DA JORNADA */}
        {(journeyData?.status === "active" || journeyData?.status === "completed") && (
          <section>
            <Card>
              {journeyData?.status === "active" && currentMilestone && (
                <div>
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
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                  <p className="font-black text-emerald-900">
                    Jornada concluída
                  </p>
                  <p className="mt-2 text-sm leading-6 text-emerald-800/75">
                    Todas as etapas desta jornada foram concluídas.
                  </p>
                </div>
              )}
            </Card>
          </section>
        )}

        {/* 5. PASTOREIO */}
        <section>

          <Card>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-start sm:items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                  <HeartHandshake className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#9B7C39]">
                    Registros Confidenciais
                  </p>
                  <h2 className="mt-1 text-xl font-black text-[#0B1D36]">
                    Observações Pastorais
                  </h2>
                </div>
              </div>
            </div>
            <div className="mt-6 rounded-2xl bg-[#F6F2E9] p-5">
              <p className="font-black text-[#0B1D36]">
                Área restrita
              </p>
              <p className="mt-2 text-[13px] leading-6 text-[#122B4A]/60">
                Anotações e registros pastorais confidenciais da pessoa permanecerão separados da timeline geral, protegidos por permissões específicas de Liderança.
              </p>
            </div>
          </Card>
        </section>
      </div>
    </main>
  );
}
