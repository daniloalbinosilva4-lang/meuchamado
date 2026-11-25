import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Check,
  Circle,
  CircleCheck,
  Clock3,
  Compass,
  Crown,
  Droplet,
  HeartHandshake,
  Lock,
  Mail,
  MapPin,
  Phone,
  Route,
  Sparkles,
  Star,
  UserRound,
  UserRoundCheck,
  Users,
  ShieldCheck,
  ShieldAlert,
  ShieldOff,
  Flame,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { classifyWelcomeSla } from "@/lib/visitors/sla";
import { loadEligibleDisciplerOptions } from "@/lib/discipleship/eligible-disciplers";
import {
  buildDeterministicCareGuidance,
  splitTimelineAndPastoralNotes,
} from "@/lib/pessoas/profile-guidance";
import GiftsChart from "@/components/GiftsChart";
import { BatchCompleteMilestonesButton } from "./BatchCompleteMilestonesButton";
import { MilestoneActionButtons } from "./MilestoneActionButtons";
import { StartJourneyButton } from "./StartJourneyButton";
import { NextStepStatusActions } from "./NextStepStatusActions";
import { PersonAvatar } from "./PersonAvatar";
import { ResponsibleLeaderManager } from "./ResponsibleLeaderManager";
import {
  CaregiverAssignmentManager,
  type ApprovedCaregiverOption,
} from "./CaregiverAssignmentManager";
import { EditPersonModal } from "./EditPersonModal";
import { ConvertVisitorButton } from "@/app/visitantes/ConvertVisitorButton";
import { NEXT_STEP_TEMPLATES } from "@/lib/next-step-templates";
import { JourneyIcon } from "@/components/journey/JourneyIcon";
import {
  getChurchJourneyMilestones,
  getChurchSmallGroupTerm,
  getPersonJourneyWithMilestones,
  isSpiritualGiftsMilestone,
  type ChurchJourneyStage,
} from "@/lib/journey/church-journey-service";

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

type JourneyStage = ChurchJourneyStage;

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
  milestone_id?: string | null;
  action_key?: string | null;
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

function getSituationBadge(situation: string): string {
  const styles: Record<string, string> = {
    active: "bg-emerald-50 text-emerald-700 border-emerald-200",
    member: "bg-emerald-50 text-emerald-700 border-emerald-200",
    visitor: "bg-amber-50 text-amber-700 border-amber-200",
    inactive: "bg-slate-50 text-slate-700 border-slate-200",
    archived: "bg-rose-50 text-rose-700 border-rose-200",
  };

  return styles[situation] ?? "bg-slate-50 text-slate-700 border-slate-200";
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
    case "first_contact":
      return HeartHandshake;

    case "integration":
    case "community_life":
      return Users;

    case "baptism":
      return Droplet;

    case "growth":
      return BookOpen;

    case "calling_discovery":
      return Compass;

    case "service":
      return UserRound;

    case "leadership":
      return Crown;

    case "multiplication":
      return Star;

    default:
      break;
  }

  switch (stage.name) {
    case "Primeiro Contato":
      return HeartHandshake;

    case "Integração":
    case "Life":
      return Users;

    case "Batismo":
      return Droplet;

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

  const canManageJourney = [
    "owner",
    "administrator",
    "pastor",
  ].includes(context.role);

  const canAccessMinistries = [
    "owner",
    "administrator",
    "pastor",
  ].includes(context.role);

  const [
    personResult,
    churchResult,
    journeyResult,
    eventsResult,
    nextStepsResult,
    resultsResult,
    ministriesResult,
    leaderMembershipsResult,
  ] = await Promise.all([
    supabase
      .from("people")
      .select(
        "id, church_id, full_name, email, phone, city, state, situation, created_at, photo_url",
      )
      .eq("id", id)
      .eq("church_id", context.churchId)
      .maybeSingle(),

    supabase
      .from("churches")
      .select("name")
      .eq("id", context.churchId)
      .maybeSingle(),

    supabase
      .from("person_journeys")
      .select(
        "id, journey_model_id, current_milestone_id, responsible_person_id, status, progress_percent, notes",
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
      .maybeSingle(),

    supabase
      .from("journey_events")
      .select(
        "id, title, description, occurred_at, event_type_id, metadata, visibility",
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
        "id, title, description, reason, priority, due_at, status, created_at, started_at, completed_at, cancelled_at, cancellation_reason, responsible_person_id, milestone_id, action_key",
      )
      .eq("church_id", context.churchId)
      .eq("person_id", id)
      .order("created_at", {
        ascending: false,
      }),

    supabase
      .from("results")
      .select("scores, top_gifts, created_at")
      .eq("person_id", id)
      .eq("church_id", context.churchId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),

    canAccessMinistries
      ? supabase
          .from("ministry_memberships")
          .select("id, ministry_id, role, joined_at, ministries(name, is_active)")
          .eq("person_id", id)
          .eq("church_id", context.churchId)
          .eq("status", "active")
          .order("joined_at", { ascending: false })
      : Promise.resolve({ data: null, error: null }),

    supabase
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
      ]),
  ]);

  const personData = personResult.data;
  if (personResult.error || !personData) {
    notFound();
  }

  const churchData = churchResult.data;
  const journeyData = journeyResult.data;
  const resultsData = resultsResult.data;
  const {
    canViewPastoral: canViewConfidentialPastoral,
    operationalEvents: events,
    pastoralEvents,
  } = splitTimelineAndPastoralNotes(eventsResult.data ?? [], context.role);
  const journeyConfidentialNotes = canViewConfidentialPastoral
    ? ((journeyData as { notes?: string | null } | null)?.notes ?? null)
    : null;
  const nextSteps: NextStepRow[] = nextStepsResult.data ?? [];

  const leaderMemberships = (leaderMembershipsResult.data ?? []) as Array<{
    id: string;
    person_id: string;
    role: string;
  }>;

  const leaderPersonIds = journeyData
    ? Array.from(new Set(leaderMemberships.map((membership) => membership.person_id)))
    : [];

  // Stage 2: Parallel fetch for signed photo, leader details, nomenclature, and person/church milestones
  const [
    signedUrlResult,
    leaderPeopleResult,
    smallGroupTerm,
    personJourneyDetail,
    churchDefaultMilestones,
  ] = await Promise.all([
    personData.photo_url
      ? supabase.storage
          .from("profile-photos")
          .createSignedUrl(personData.photo_url, 3600)
      : Promise.resolve({ data: null }),

    leaderPersonIds.length > 0
      ? supabase
          .from("people")
          .select("id, full_name, preferred_name, situation")
          .eq("church_id", context.churchId)
          .in("id", leaderPersonIds)
          .neq("situation", "archived")
      : Promise.resolve({ data: [] }),

    getChurchSmallGroupTerm(supabase, context.churchId),

    journeyData
      ? getPersonJourneyWithMilestones(supabase, context.churchId, id)
      : Promise.resolve(null),

    !journeyData
      ? getChurchJourneyMilestones(supabase, context.churchId, {
          includeArchived: false,
        }).catch(() => [])
      : Promise.resolve([]),
  ]);

  const startJourneyMilestones = churchDefaultMilestones.map((m) => ({
    id: m.id,
    name: m.display_name,
    internalKey: m.internal_key,
    completionType: m.completion_type,
  }));

  const signedUrl: string | null = signedUrlResult.data?.signedUrl ?? null;

  // Buscar Cuidador de Referência aprovado e vínculo ativo desta pessoa (resiliente se tabela não estiver migrada)
  let currentCaregiverProfileId: string | null = null;
  let currentCaregiverName: string | null = null;
  let currentCaregiverSupervisorName: string | null = null;
  let approvedCaregiverOptions: ApprovedCaregiverOption[] = [];

  try {
    const [profilesRes, activeAssignmentRes] = await Promise.all([
      supabase
        .from("caregiver_profiles")
        .select("id, person_id, status, supervisor_person_id")
        .eq("church_id", context.churchId)
        .eq("status", "approved"),
      supabase
        .from("person_caregiver_assignments")
        .select("id, caregiver_profile_id, supervisor_person_id")
        .eq("church_id", context.churchId)
        .eq("person_id", id)
        .eq("status", "active")
        .maybeSingle(),
    ]);

    const approvedRows = (profilesRes.data ?? []) as Array<{
      id: string;
      person_id: string;
      status: string;
      supervisor_person_id: string | null;
    }>;

    const caregiverPersonIds = Array.from(
      new Set(
        approvedRows
          .flatMap((r) => [r.person_id, r.supervisor_person_id])
          .filter(Boolean) as string[],
      ),
    );

    const caregiverNamesMap = new Map<string, string>();
    if (caregiverPersonIds.length > 0) {
      const { data: cgPeople } = await supabase
        .from("people")
        .select("id, full_name")
        .eq("church_id", context.churchId)
        .neq("situation", "archived")
        .in("id", caregiverPersonIds);

      for (const cp of (cgPeople ?? []) as Array<{ id: string; full_name: string }>) {
        caregiverNamesMap.set(cp.id, cp.full_name);
      }
    }

    approvedCaregiverOptions = approvedRows.map((r) => ({
      profileId: r.id,
      personId: r.person_id,
      fullName: caregiverNamesMap.get(r.person_id) ?? "Cuidador Aprovado",
      supervisorName: r.supervisor_person_id
        ? caregiverNamesMap.get(r.supervisor_person_id) ?? null
        : null,
    }));

    const activeAssignment = activeAssignmentRes.data as {
      id: string;
      caregiver_profile_id: string;
      supervisor_person_id: string | null;
    } | null;

    if (activeAssignment) {
      currentCaregiverProfileId = activeAssignment.caregiver_profile_id;
      const matched = approvedCaregiverOptions.find(
        (c) => c.profileId === activeAssignment.caregiver_profile_id,
      );
      currentCaregiverName = matched?.fullName ?? "Cuidador Designado";
      currentCaregiverSupervisorName = activeAssignment.supervisor_person_id
        ? caregiverNamesMap.get(activeAssignment.supervisor_person_id) ?? matched?.supervisorName ?? null
        : matched?.supervisorName ?? null;
    }
  } catch {
    approvedCaregiverOptions = [];
  }

  // Buscar Life / Pequeno Grupo ativo da pessoa e consentimento LGPD (resiliente se tabelas propostas não existirem)
  let activeLife: { id: string; name: string } | null = null;
  let visitorConsentStatus: "granted" | "denied" | "revoked" | null = null;
  let visitorConsentChannel: string | null = null;

  try {
    const [lifeMemberRes, consentRes] = await Promise.all([
      supabase
        .from("life_members")
        .select("life_id")
        .eq("person_id", id)
        .limit(1)
        .maybeSingle(),
      supabase
        .from("person_contact_consents")
        .select("status, channel_preference")
        .eq("church_id", context.churchId)
        .eq("person_id", id)
        .eq("purpose", "welcome_contact")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const lifeMemberRow = lifeMemberRes.data as { life_id?: string } | null;
    if (lifeMemberRow?.life_id) {
      const { data: lifeRow } = await supabase
        .from("lifes")
        .select("id, name, is_active")
        .eq("id", lifeMemberRow.life_id)
        .eq("church_id", context.churchId)
        .maybeSingle();
      if (lifeRow && (lifeRow as { is_active?: boolean }).is_active !== false) {
        activeLife = {
          id: (lifeRow as { id: string }).id,
          name: (lifeRow as { name: string }).name,
        };
      }
    }

    const latestConsent = consentRes.data as {
      status?: "granted" | "denied" | "revoked";
      channel_preference?: string;
    } | null;
    if (latestConsent?.status) {
      visitorConsentStatus = latestConsent.status;
      visitorConsentChannel = latestConsent.channel_preference ?? null;
    }
  } catch {
    activeLife = null;
  }

  let leaderOptions: LeaderOption[] = [];

  if (journeyData) {
    const { options: eligibleDisciplers } = await loadEligibleDisciplerOptions(
      supabase,
      context.churchId,
      leaderMemberships,
    );
    leaderOptions = eligibleDisciplers.map((opt) => ({
      membershipId: opt.membershipId,
      personId: opt.personId,
      name: opt.fullName,
      role: opt.role,
    }));
  }

  // Garante compatibilidade caso leaderPeopleResult tenha sido consultado em Stage 2
  void leaderPeopleResult;



  let personMinistries: Array<{
    id: string;
    ministry_id: string;
    role: string;
    joined_at: string;
    ministry_name: string;
  }> = [];
  let ministriesError = false;

  if (canAccessMinistries && ministriesResult) {
    type MinistryMembershipRecord = {
      id: string;
      ministry_id: string;
      role: string;
      joined_at: string;
      ministries: { name: string; is_active: boolean } | Array<{ name: string; is_active: boolean }> | null;
    };
    const memData = ministriesResult.data as MinistryMembershipRecord[] | null;
    const memError = ministriesResult.error;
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

  const completedStepsCount = nextSteps.filter((step) => step.status === "completed").length;
  const hasStandaloneActions = !journeyData && completedStepsCount > 0;

  const openNextStep =
    nextSteps.find(isOpenNextStep) ?? null;

  const openNextStepResponsibleName =
    openNextStep?.responsible_person_id
      ? leaderOptions.find(
          (leader) =>
            leader.personId ===
            openNextStep.responsible_person_id,
        )?.name ??
        approvedCaregiverOptions.find(
          (caregiver) =>
            caregiver.personId ===
            openNextStep.responsible_person_id,
        )?.fullName ??
        "Responsável não localizado"
      : "A definir";

  let milestoneToComplete: {
    personJourneyId: string;
    milestoneId: string;
    milestoneName: string;
  } | null = null;

  const openNextStepsList = nextSteps.filter(isOpenNextStep);
  const hasStageOpenNextStep = (stage: { id: string; internalKey: string }) =>
    openNextStepsList.some(
      (step) =>
        step.milestone_id === stage.id ||
        (!step.milestone_id && step.action_key === stage.internalKey),
    );

  if (openNextStep && journeyData && canManageJourney && personJourneyDetail) {
    const matchedTemplate = NEXT_STEP_TEMPLATES.find((t) => t.title === openNextStep.title);
    if (matchedTemplate?.relatedMilestoneKey) {
      const targetStage = personJourneyDetail.stages.find(
        (s) => s.internalKey === matchedTemplate.relatedMilestoneKey,
      );

      // Avança qualquer etapa que esteja ativamente em andamento e vinculada ao próximo passo
      if (
        targetStage &&
        !targetStage.isArchived &&
        targetStage.status === "current" &&
        !isSpiritualGiftsMilestone({
          internalKey: targetStage.internalKey,
          completionType: targetStage.completionType,
          displayName: targetStage.name,
        })
      ) {
        milestoneToComplete = {
          personJourneyId: journeyData.id,
          milestoneId: targetStage.id,
          milestoneName: targetStage.name,
        };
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

  let gifts: Gift[] = [];
  if (resultsData?.scores) {
    gifts = extractGifts({ scores: resultsData.scores, top_gifts: resultsData.top_gifts });
  } else if (giftTestEvent) {
    gifts = extractGifts(giftTestEvent.metadata);
  }

  let responsibleLeader = "Não definido";

  if (journeyData?.responsible_person_id) {
    const matchedLeader = leaderOptions.find((l) => l.personId === journeyData.responsible_person_id);
    if (matchedLeader) {
      responsibleLeader = matchedLeader.name;
    } else {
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
  }

  const stages: JourneyStage[] = personJourneyDetail?.stages ?? [];

  const currentMilestone = personJourneyDetail?.currentMilestone
    ? {
        id: personJourneyDetail.currentMilestone.id,
        display_name: personJourneyDetail.currentMilestone.name,
        internal_key: personJourneyDetail.currentMilestone.internalKey,
        position: personJourneyDetail.currentMilestone.position,
        is_active: !personJourneyDetail.currentMilestone.isArchived,
      }
    : null;

  const rawProgress = personJourneyDetail?.progressPercent ?? Number(journeyData?.progress_percent ?? 0);
  const progress = Math.max(
    0,
    Math.min(
      100,
      Math.round(rawProgress),
    ),
  );
  const progressFormatted = personJourneyDetail?.progressFormatted ?? (
    Number.isInteger(rawProgress)
      ? `${rawProgress}%`
      : `${rawProgress.toFixed(2).replace(".", ",")}%`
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

  const openStepSla = openNextStep
    ? classifyWelcomeSla(openNextStep.due_at, openNextStep.status)
    : null;

  const careGuidanceItems = buildDeterministicCareGuidance({
    personId: personData.id,
    situation: personData.situation,
    hasJourney: Boolean(journeyData),
    journeyStatus: journeyData?.status ?? null,
    hasResponsibleLeader: Boolean(journeyData?.responsible_person_id),
    hasCaregiver: Boolean(currentCaregiverProfileId),
    hasActiveLife: Boolean(activeLife),
    lifeName: activeLife?.name ?? null,
    smallGroupTerm,
    hasGiftsResult: gifts.length > 0,
    openNextStep: openNextStep
      ? {
          id: openNextStep.id,
          title: openNextStep.title,
          dueAt: openNextStep.due_at,
          status: openNextStep.status,
        }
      : null,
  });

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={churchData?.name ?? null}
      userName={context.displayName}
    >
      <main className="min-h-screen min-w-0 overflow-x-hidden bg-[#F8FAFC] text-[#122B4A]">
      <header className="relative z-20 border-b border-slate-200 bg-white">
        <div className="flex min-h-20 w-full flex-wrap items-center justify-between gap-4 px-4 py-3 lg:px-6 sm:py-0">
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

          <div className="relative z-20 flex flex-wrap items-center gap-2.5">
            {canManageJourney && (
              <Link
                href={`/pessoas/${id}/proximo-passo`}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2.5 text-sm font-extrabold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#0B1D36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122B4A] focus-visible:ring-offset-2"
              >
                + Novo próximo passo
              </Link>
            )}
            <Button
              href="/central-pastoral"
              variant="outline"
            >
              Central Pastoral
            </Button>
          </div>
        </div>
      </header>

      <div className="w-full space-y-6 px-4 py-6 lg:px-6 sm:py-8">
        {/* 1. CABEÇALHO DA PESSOA */}
        <section className="rounded-[24px] border border-slate-200 bg-white p-5 sm:px-8 sm:py-6">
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
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-2xl font-black tracking-tight text-[#0B1D36] sm:text-3xl">
                    {personData.full_name}
                  </h2>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold border ${getSituationBadge(personData.situation)}`}>
                    {getSituationLabel(personData.situation)}
                  </span>
                  {activeLife && (
                    <Link
                      href={`/lifes/${activeLife.id}`}
                      className="inline-flex items-center gap-1 rounded-full bg-[#122B4A]/5 px-2.5 py-1 text-[11px] font-bold text-[#122B4A] border border-[#122B4A]/10 hover:border-[#C4A35A] transition"
                    >
                      <Users className="h-3 w-3 text-[#9B7C39]" />
                      {smallGroupTerm}: {activeLife.name}
                    </Link>
                  )}
                  {visitorConsentStatus === "granted" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                      <ShieldCheck className="h-3 w-3 text-emerald-600" />
                      Contato Autorizado{visitorConsentChannel ? ` (${visitorConsentChannel})` : ""}
                    </span>
                  )}
                  {visitorConsentStatus === "denied" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-700 border border-gray-300">
                      <ShieldAlert className="h-3 w-3 text-gray-500" />
                      Sem Autorização de Contato
                    </span>
                  )}
                  {visitorConsentStatus === "revoked" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-800 border border-red-200">
                      <ShieldOff className="h-3 w-3 text-red-600" />
                      Consentimento Revogado
                    </span>
                  )}
                  {personData.situation === "visitor" && !visitorConsentStatus && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 border border-amber-200">
                      <ShieldAlert className="h-3 w-3 text-amber-600" />
                      Sem consentimento registrado
                    </span>
                  )}
                  {personData.situation === "visitor" && canManageJourney && (
                    <ConvertVisitorButton personId={personData.id} personName={personData.full_name} />
                  )}
                  {canManageJourney && (
                    <EditPersonModal person={personData} />
                  )}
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

            <div className="flex flex-col gap-3 min-w-0 xl:w-[300px] xl:shrink-0">
              {journeyData ? (
                <details className="group [&_summary::-webkit-details-marker]:hidden">
                  <summary className="list-none cursor-pointer outline-none">
                    {/* VISÃO COMPACTA (PADRÃO) */}
                    <div className="rounded-xl bg-slate-50 p-4 border border-slate-200/80 hover:border-slate-300 transition group-open:hidden">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[9px] font-black uppercase tracking-[0.15em] text-[#122B4A]/45">
                          Discipulador / Líder Responsável
                        </p>
                        {["owner", "administrator", "pastor", "leader"].includes(context.role) && (
                          <span className="text-[9px] font-bold text-[#C4A35A] uppercase tracking-wider hover:underline shrink-0">
                            {responsibleLeader === "Não definido" ? "Atribuir" : "Alterar"}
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
                        ["owner", "administrator", "pastor", "leader"].includes(context.role) &&
                        ["not_started", "active", "paused"].includes(journeyData.status)
                      }
                    />
                  </div>
                </details>
              ) : (
                <div className="rounded-xl bg-slate-50 p-4 border border-slate-200/80 space-y-2.5">
                  <p className="text-[9px] font-black uppercase tracking-[0.15em] text-[#122B4A]/45">
                    Discipulador / Líder Responsável
                  </p>
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#122B4A]/10 text-[10px] font-black text-[#122B4A]">
                      {getInitials(responsibleLeader)}
                    </div>
                    <div className="min-w-0">
                      <p className="font-black text-sm text-[#0B1D36] truncate">
                        {responsibleLeader}
                      </p>
                      <p className="text-[9px] uppercase font-bold text-[#122B4A]/40 truncate mt-0.5">
                        Inicie a jornada abaixo para atribuir
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <CaregiverAssignmentManager
                personId={personData.id}
                currentCaregiverProfileId={currentCaregiverProfileId}
                currentCaregiverName={currentCaregiverName}
                currentSupervisorName={currentCaregiverSupervisorName}
                approvedCaregivers={approvedCaregiverOptions}
                canManage={["owner", "administrator", "pastor", "leader"].includes(context.role)}
              />
            </div>
          </div>
        </section>

        {/* 2. JORNADA e 3. PRÓXIMO PASSO */}
        <section className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Card className="min-w-0 overflow-hidden">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                  Desenvolvimento ministerial
                </p>
                <h2 className="mt-2 text-2xl font-black text-[#0B1D36]">
                  Jornada da Pessoa
                </h2>
              </div>
              {journeyData ? (
                <div className="flex flex-wrap items-center gap-2">
                  {journeyData.status === "active" && canManageJourney && (
                    <BatchCompleteMilestonesButton
                      personJourneyId={journeyData.id}
                      personName={personData.full_name}
                      stages={stages}
                    />
                  )}
                  <div className="rounded-full bg-slate-100 border border-slate-200 px-4 py-2 text-sm font-black text-[#0B1D36]">
                    {progressFormatted} concluída
                  </div>
                </div>
              ) : hasStandaloneActions ? (
                <div className="rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs font-extrabold text-amber-800">
                  Acompanhamento sem jornada formal
                </div>
              ) : (
                <div className="rounded-full border border-slate-200 bg-slate-100 px-3.5 py-1.5 text-xs font-bold text-[#122B4A]/65">
                  Jornada não iniciada
                </div>
              )}
            </div>

            {journeyData && (
              <div className="mt-6 h-2.5 overflow-hidden rounded-full bg-[#122B4A]/10">
                <div
                  className="h-full rounded-full bg-[#C4A35A]"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}

            {stages.length > 0 ? (
              <div className="mt-8">
                <div className="flex items-center justify-end gap-5 mb-5 text-[10px] font-bold uppercase tracking-wider text-[#122B4A]/60">
                  <span className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-emerald-500"></div> Concluído</span>
                  <span className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-[#C4A35A]"></div> Em andamento</span>
                  <span className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-[#122B4A]/15"></div> Pendente</span>
                </div>

                <div className="relative w-full max-w-full">
                  {/* Linha horizontal contínua conectando os círculos no centro (visível em desktop) */}
                  <div className="absolute top-[28px] left-8 right-8 h-[3px] bg-slate-200 hidden lg:block rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full transition-all duration-500" style={{ width: `${progress}%` }} />
                  </div>

                  {/* DESKTOP (lg): Stepper horizontal limpo sem cards retangulares individuais */}
                  <div className="hidden lg:flex w-full max-w-full items-start justify-between gap-1.5 overflow-x-auto pb-4 pt-1">
                    {stages.map((stage) => {
                      const Icon = getStageIcon(stage);
                      const isCompleted = stage.status === "completed";
                      const isCurrent = stage.status === "current";
                      const isBlocked = stage.status === "blocked";

                      const circleColor = isCompleted
                        ? "bg-emerald-500 text-white border-emerald-500 shadow-sm"
                        : isCurrent
                          ? "bg-[#D4A037] text-white border-[#D4A037] ring-4 ring-amber-100 shadow-sm"
                          : isBlocked
                            ? "bg-red-100 text-red-500 border-red-200"
                            : stage.isArchived
                              ? "bg-amber-50 text-amber-600 border-amber-300"
                              : "bg-slate-50 text-slate-400 border-slate-300 group-hover:border-[#122B4A]/40 group-hover:text-[#122B4A]/70";

                      return (
                        <div
                          key={stage.id}
                          className="relative z-10 flex flex-1 min-w-[84px] max-w-[136px] flex-col items-center text-center px-1 group"
                        >
                          {/* Círculo 48px-52px + Ícone nítido + Badge de check em concluído */}
                          <div className="relative flex items-center justify-center">
                            <div
                              className={`flex h-12 w-12 xl:h-[52px] xl:w-[52px] shrink-0 items-center justify-center rounded-full border-2 ${circleColor} transition-transform group-hover:scale-105`}
                            >
                              {stage.iconName ? (
                                <JourneyIcon name={stage.iconName} className="h-5 w-5" />
                              ) : (
                                <Icon className="h-5 w-5" />
                              )}
                            </div>
                            {isCompleted && (
                              <span
                                aria-label="Concluído"
                                className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-emerald-600 ring-2 ring-emerald-500 shadow-xs"
                              >
                                <Check className="h-3 w-3 stroke-[3]" />
                              </span>
                            )}
                          </div>

                          {/* Título com altura mínima padronizada para alinhamento */}
                          <div className="mt-2.5 w-full min-h-[38px] flex items-center justify-center">
                            <h3 className={`font-black text-[11px] leading-tight line-clamp-2 ${isCurrent || isCompleted ? "text-[#0B1D36]" : "text-[#0B1D36]/60"}`}>
                              {stage.name}
                            </h3>
                          </div>

                          {/* Data ou status compacto */}
                          <p className={`mt-0.5 text-[10px] font-bold min-h-[16px] ${isCurrent ? "text-[#9B7C39]" : isCompleted ? "text-emerald-700" : "text-slate-400"}`}>
                            {stage.date || (isCurrent ? "Em andamento" : "Pendente")}
                          </p>

                          {/* Badges de etapa com altura uniforme */}
                          <div className="mt-1 min-h-[22px] flex items-center justify-center gap-1">
                            {stage.isArchived ? (
                              <span className="inline-block text-[8px] font-extrabold uppercase tracking-wide text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                Histórico
                              </span>
                            ) : !stage.isRequired ? (
                              <span className="inline-block text-[8px] font-bold text-[#8B7139] bg-[#C4A35A]/15 px-1.5 py-0.5 rounded">
                                Opcional
                              </span>
                            ) : isSpiritualGiftsMilestone({
                                internalKey: stage.internalKey,
                                completionType: stage.completionType,
                                displayName: stage.name,
                              }) ? (
                              <span className="inline-flex items-center gap-0.5 text-[8px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                                <Lock className="h-2 w-2" /> Dons
                              </span>
                            ) : null}
                          </div>

                          {/* Ação compacta / clique direto logo abaixo do círculo */}
                          <div className="mt-2 w-full pt-2 border-t border-[#122B4A]/5">
                            <MilestoneActionButtons
                              personJourneyId={journeyData?.id || ""}
                              milestoneId={stage.id}
                              milestoneName={stage.name}
                              internalKey={stage.internalKey}
                              completionType={stage.completionType}
                              status={stage.status}
                              canManage={canManageJourney}
                              hasOpenNextStep={hasStageOpenNextStep(stage)}
                              isArchived={stage.isArchived}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* MOBILE & TABLET (< lg): Lista vertical com ícones visíveis e alinhados */}
                  <div className="flex flex-col gap-3 lg:hidden">
                    {stages.map((stage) => {
                      const Icon = getStageIcon(stage);
                      const isCompleted = stage.status === "completed";
                      const isCurrent = stage.status === "current";
                      const isBlocked = stage.status === "blocked";

                      const circleColor = isCompleted
                        ? "bg-emerald-500 text-white border-emerald-500"
                        : isCurrent
                          ? "bg-[#D4A037] text-white border-[#D4A037]"
                          : isBlocked
                            ? "bg-red-100 text-red-500 border-red-200"
                            : stage.isArchived
                              ? "bg-amber-50 text-amber-600 border-amber-300"
                              : "bg-slate-50 text-slate-400 border-slate-300";

                      return (
                        <div
                          key={stage.id}
                          className="relative z-10 flex items-center justify-between p-3.5 rounded-2xl bg-white border border-slate-200 shadow-xs gap-3"
                        >
                          {/* Lado Esquerdo: Círculo + Identificação */}
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="relative shrink-0">
                              <div className={`flex h-11 w-11 items-center justify-center rounded-full border-2 ${circleColor}`}>
                                {stage.iconName ? (
                                  <JourneyIcon name={stage.iconName} className="h-5 w-5" />
                                ) : (
                                  <Icon className="h-5 w-5" />
                                )}
                              </div>
                              {isCompleted && (
                                <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-white text-emerald-600 ring-2 ring-emerald-500">
                                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className={`font-black text-xs sm:text-sm leading-tight truncate ${isCurrent || isCompleted ? "text-[#0B1D36]" : "text-[#0B1D36]/70"}`}>
                                  {stage.name}
                                </h3>
                                {stage.isArchived && (
                                  <span className="text-[8px] font-extrabold uppercase text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                    Histórico
                                  </span>
                                )}
                                {!stage.isRequired && !stage.isArchived && (
                                  <span className="text-[8px] font-bold text-[#8B7139] bg-[#C4A35A]/15 px-1.5 py-0.5 rounded">
                                    Opcional
                                  </span>
                                )}
                                {isSpiritualGiftsMilestone({
                                  internalKey: stage.internalKey,
                                  completionType: stage.completionType,
                                  displayName: stage.name,
                                }) && (
                                  <span className="inline-flex items-center gap-0.5 text-[8px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                                    <Lock className="h-2 w-2" /> Dons
                                  </span>
                                )}
                              </div>
                              <p className={`mt-0.5 text-[10px] font-bold ${isCurrent ? "text-[#C4A35A]" : "text-[#122B4A]/50"}`}>
                                {stage.date || "Etapa da jornada ministerial"}
                              </p>
                            </div>
                          </div>

                          {/* Lado Direito: Caixa de Status / Ação com Largura Fixa e Alinhamento Perfeito */}
                          <div className="w-32 sm:w-36 shrink-0 flex items-center justify-end">
                            <MilestoneActionButtons
                              personJourneyId={journeyData?.id || ""}
                              milestoneId={stage.id}
                              milestoneName={stage.name}
                              internalKey={stage.internalKey}
                              completionType={stage.completionType}
                              status={stage.status}
                              canManage={canManageJourney}
                              hasOpenNextStep={hasStageOpenNextStep(stage)}
                              isArchived={stage.isArchived}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-8 rounded-2xl bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-slate-200">
                  <div>
                    <div className="flex items-center gap-2 text-[13px] font-black text-[#0B1D36]">
                      <Sparkles className="h-3.5 w-3.5 text-[#C4A35A]" />
                      Progresso da Jornada Ministerial
                    </div>
                    <p className="mt-1 text-[11px] text-[#122B4A]/60">
                      Mostra em que ponto da jornada a pessoa se encontra e qual o próximo passo recomendado. Reflete a conclusão de etapas administrativas e formativas, não uma avaliação da espiritualidade da pessoa.
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-base font-black text-[#0B1D36]">
                      {progressFormatted}{" "}
                      <span className="text-[10px] font-semibold text-[#122B4A]/60">
                        {personJourneyDetail && !personJourneyDetail.isConfigured
                          ? "(Jornada não configurada)"
                          : "da jornada concluída"}
                      </span>
                    </p>
                    <div className="mt-1.5 h-1.5 w-full sm:w-40 overflow-hidden rounded-full bg-[#122B4A]/10 ml-auto">
                      <div className="h-full rounded-full bg-[#C4A35A]" style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-8 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center sm:p-8">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#C4A35A]/15 text-[#9B7C39]">
                  <Route className="h-7 w-7" />
                </div>

                <h3 className="mt-4 text-lg font-black text-[#0B1D36]">
                  {hasStandaloneActions
                    ? "Acompanhamento Pastoral Ativo"
                    : "Jornada Ministerial não iniciada"}
                </h3>

                <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-[#122B4A]/70">
                  {hasStandaloneActions
                    ? `Esta pessoa possui ${completedStepsCount} ${completedStepsCount === 1 ? "ação concluída" : "ações concluídas"} na Linha do Tempo, mas sua Jornada Ministerial formal ainda não foi iniciada. Iniciar a jornada estrutura marcos como Integração, ${smallGroupTerm}, Batismo e Liderança com cálculo de progresso percentual.`
                    : `A Jornada Ministerial formal permite acompanhar e estruturar o desenvolvimento espiritual da pessoa através de etapas como Integração, ${smallGroupTerm}, Batismo, Dons e Liderança.`}
                </p>

                {canManageJourney && (
                  <div className="mt-6 flex justify-center">
                    <StartJourneyButton
                      personId={personData.id}
                      personName={personData.full_name}
                      milestones={startJourneyMilestones}
                      smallGroupTerm={smallGroupTerm}
                    />
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card className="min-w-0 flex flex-col !border-[#9B7C39]/30">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Route className="h-5 w-5 text-[#9B7C39]" />
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                  Próxima Ação
                </p>
              </div>
              {openStepSla?.level === "overdue" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-black text-white">
                  <Flame className="h-3 w-3" />
                  {openStepSla.label}
                </span>
              )}
              {openStepSla?.level === "warning_4h" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900 border border-amber-300">
                  <AlertTriangle className="h-3 w-3 text-amber-700" />
                  {openStepSla.label}
                </span>
              )}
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
                {!journeyData ? (
                  hasStandaloneActions ? (
                    <>
                      <div className="flex items-center gap-2">
                        <CircleCheck className="h-5 w-5 text-emerald-600" />
                        <h2 className="text-lg font-black text-[#0B1D36]">
                          Acompanhamento em dia
                        </h2>
                      </div>
                      <p className="mt-2 text-xs leading-5 text-[#122B4A]/70">
                        Esta pessoa possui {completedStepsCount}{" "}
                        {completedStepsCount === 1 ? "ação concluída" : "ações concluídas"}{" "}
                        na Linha do Tempo e nenhuma pendência no momento.
                      </p>
                      {canManageJourney && (
                        <div className="mt-5 flex flex-col gap-2.5">
                          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-[#122B4A]/70">
                            Inicie a Jornada Ministerial formal para estruturar etapas e acompanhar o progresso percentual.
                          </div>
                          <StartJourneyButton
                            personId={personData.id}
                            personName={personData.full_name}
                            milestones={startJourneyMilestones}
                            smallGroupTerm={smallGroupTerm}
                            fullWidth
                          />
                          <Button
                            href={`/pessoas/${id}/proximo-passo`}
                            variant="outline"
                            fullWidth
                          >
                            Nova ação pastoral
                          </Button>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <h2 className="text-lg font-black text-[#0B1D36]">
                        Nenhuma ação pendente
                      </h2>
                      <p className="mt-2 text-xs leading-5 text-[#122B4A]/70">
                        Esta pessoa ainda não possui ações registradas nem jornada formal iniciada.
                      </p>
                      {canManageJourney && (
                        <div className="mt-5 flex flex-col gap-2.5">
                          <StartJourneyButton
                            personId={personData.id}
                            personName={personData.full_name}
                            milestones={startJourneyMilestones}
                            smallGroupTerm={smallGroupTerm}
                            fullWidth
                          />
                          <Button
                            href={`/pessoas/${id}/proximo-passo`}
                            variant="outline"
                            fullWidth
                          >
                            Criar ação avulsa
                          </Button>
                        </div>
                      )}
                    </>
                  )
                ) : journeyData.status === "completed" || progress === 100 ? (
                  <>
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-5 w-5 text-[#C4A35A]" />
                      <h2 className="text-lg font-black text-[#0B1D36]">
                        Jornada Concluída!
                      </h2>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-[#122B4A]/70">
                      Todas as etapas da Jornada Ministerial foram concluídas com êxito.
                    </p>
                    {canManageJourney && (
                      <div className="mt-5 flex flex-col gap-2.5">
                        <Button
                          href={`/pessoas/${id}/proximo-passo`}
                          variant="outline"
                          fullWidth
                        >
                          Nova ação pastoral
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <h2 className="text-lg font-black text-[#0B1D36]">
                      Nenhuma ação pendente
                    </h2>
                    <p className="mt-2 text-xs leading-5 text-[#122B4A]/70">
                      {currentMilestone
                        ? `Próxima etapa: ${currentMilestone.display_name}. Agende um próximo passo para continuar o avanço.`
                        : "Crie uma ação clara para ajudar esta pessoa a avançar em sua jornada."}
                    </p>
                    {canManageJourney && (
                      <div className="mt-5 flex flex-col gap-2.5">
                        <Button
                          href={`/pessoas/${id}/proximo-passo`}
                          fullWidth
                        >
                          Agendar próximo passo
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ORIENTAÇÃO OPERACIONAL DETERMINÍSTICA (FACTUAL) */}
            <div className="mt-6 pt-5 border-t border-[#122B4A]/10 space-y-2.5">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#122B4A]/50">
                Orientação Operacional
              </p>
              <div className="space-y-2">
                {careGuidanceItems.slice(0, 4).map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      item.tone === "urgent"
                        ? "border-red-200 bg-red-50/70 text-red-900"
                        : item.tone === "warning"
                          ? "border-amber-200 bg-amber-50/70 text-amber-950"
                          : item.tone === "ok"
                            ? "border-emerald-200 bg-emerald-50/60 text-emerald-900"
                            : "border-slate-200 bg-slate-50 text-[#122B4A]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span>{item.label}</span>
                      {item.href && (
                        <Link href={item.href} className="text-[10px] text-[#9B7C39] hover:underline shrink-0">
                          Abrir
                        </Link>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] opacity-80">{item.detail}</p>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-[#122B4A]/45 leading-relaxed">
                Indicadores factuais baseados nos registros do sistema; não avaliam espiritualidade.
              </p>
            </div>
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
              <div className="mt-6 space-y-5 max-h-[460px] overflow-y-auto pr-1">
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
              <div className="mt-7 rounded-2xl bg-slate-50 border border-slate-200/80 p-6 text-center">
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
              <div className="mt-6 space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  {gifts.slice(0, 3).map((g) => (
                    <span
                      key={g.name}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-bold text-[#0B1D36]"
                    >
                      {g.name} · {Math.round(g.percentage)}%
                    </span>
                  ))}
                </div>
                <GiftsChart data={gifts} />
              </div>
            ) : (
              <div className="mt-6 rounded-2xl bg-slate-50 border border-slate-200/80 p-5">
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
                  <div className="mt-6 rounded-2xl bg-slate-50 border border-slate-200/80 p-5">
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
                      <div key={m.id} className="rounded-2xl border border-slate-200 bg-slate-50/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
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
                  <div className="mt-6 rounded-2xl bg-slate-50 border border-slate-200/80 p-5">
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
            {canViewConfidentialPastoral ? (
              <div className="mt-6 space-y-4">
                {journeyConfidentialNotes && (
                  <div className="rounded-2xl border border-purple-200 bg-purple-50/40 p-4">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-purple-800">
                      Notas da Jornada Ministerial
                    </p>
                    <p className="mt-1.5 text-sm leading-6 text-[#0B1D36] whitespace-pre-line">
                      {journeyConfidentialNotes}
                    </p>
                  </div>
                )}

                {pastoralEvents.length > 0 ? (
                  <div className="space-y-2.5">
                    {pastoralEvents.map((pev) => (
                      <div
                        key={pev.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50 p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-black text-[#0B1D36] flex items-center gap-1.5">
                            <Lock className="h-3.5 w-3.5 text-purple-700" />
                            {pev.title}
                          </span>
                          <span className="text-xs font-semibold text-[#122B4A]/55">
                            {formatDate(pev.occurred_at)}
                          </span>
                        </div>
                        {pev.description && (
                          <p className="mt-1.5 text-sm leading-6 text-[#122B4A]/75">
                            {pev.description}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : !journeyConfidentialNotes ? (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-5">
                    <p className="font-black text-[#0B1D36]">
                      Nenhum registro confidencial lançado
                    </p>
                    <p className="mt-1.5 text-[13px] leading-6 text-[#122B4A]/60">
                      Notas confidenciais registradas em encontros de discipulado (visibilidade pastoral) aparecerão exclusivamente aqui para Pastores e Owner.
                    </p>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-6 rounded-2xl bg-slate-50 border border-slate-200/80 p-5">
                <p className="font-black text-[#0B1D36] flex items-center gap-2">
                  <Lock className="h-4 w-4 text-[#122B4A]/55" />
                  Área restrita
                </p>
                <p className="mt-2 text-[13px] leading-6 text-[#122B4A]/60">
                  Anotações e registros pastorais confidenciais permanecem separados da timeline geral, acessíveis exclusivamente para Pastores e Owner.
                </p>
              </div>
            )}
          </Card>
        </section>
      </div>
    </main>
    </AuthenticatedShell>
  );
}
