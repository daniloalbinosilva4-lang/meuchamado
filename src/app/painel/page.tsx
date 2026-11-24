import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CircleAlert,
  Compass,
  HeartHandshake,
  Home,
  Route,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { ChurchSwitcher } from "@/components/auth/ChurchSwitcher";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { getAppVersionInfo } from "@/lib/version";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { MODULES_REGISTRY } from "@/lib/modules";
import {
  getChurchJourneyMilestones,
  calculateChurchDashboardJourneyMetrics,
} from "@/lib/journey/church-journey-service";

export const dynamic = "force-dynamic";

const ROLE_LABELS: Record<string, string> = {
  owner: "Proprietário",
  administrator: "Administrador",
  pastor: "Pastor(a)",
  leader: "Líder",
  volunteer: "Voluntário(a)",
  member: "Membro",
};

type FunnelStep = {
  id: string;
  label: string;
  helper: string;
  count: number;
  percent: number;
  barClass: string;
  href: string;
};

type StageDistributionItem = {
  id: string;
  position: number;
  name: string;
  count: number;
  percent: number;
};

export default async function PainelPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated"
        ? "/entrar"
        : "/acesso-negado",
    );
  }

  const { context } = contextResult;
  const isPrivileged = ["owner", "administrator", "pastor"].includes(context.role);

  const safeSelect = async <T,>(queryPromise: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
    try {
      const res = await queryPromise;
      if (res.error || !Array.isArray(res.data)) return [];
      return res.data;
    } catch {
      return [];
    }
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  const [
    availableChurches,
    peopleRows,
    ministriesRows,
    ministryMemberRows,
    lifesRows,
    lifeMemberRows,
    journeysRows,
    nextStepsRows,
    churchMilestones,
    upcomingEventsRows,
  ] = await Promise.all([
    getEligibleChurches(supabase, context.authUserId),
    isPrivileged
      ? safeSelect<{
          id: string;
          situation: string | null;
          primary_leader_id: string | null;
          created_at: string | null;
        }>(
          supabase
            .from("people")
            .select("id, situation, primary_leader_id, created_at")
            .eq("church_id", context.churchId)
            .neq("situation", "archived"),
        )
      : Promise.resolve([]),
    isPrivileged
      ? safeSelect<{ id: string }>(
          supabase
            .from("ministries")
            .select("id")
            .eq("church_id", context.churchId)
            .eq("is_active", true),
        )
      : Promise.resolve([]),
    isPrivileged
      ? safeSelect<{ person_id: string | null; status: string | null }>(
          supabase
            .from("ministry_memberships")
            .select("person_id, status")
            .eq("church_id", context.churchId)
            .eq("status", "active"),
        )
      : Promise.resolve([]),
    isPrivileged
      ? safeSelect<{ id: string; is_active: boolean | null }>(
          supabase
            .from("lifes")
            .select("id, is_active")
            .eq("church_id", context.churchId)
            .eq("is_active", true),
        )
      : Promise.resolve([]),
    isPrivileged
      ? safeSelect<{ person_id: string | null }>(
          supabase
            .from("life_members")
            .select("person_id")
            .eq("church_id", context.churchId),
        )
      : Promise.resolve([]),
    isPrivileged
      ? safeSelect<{
          id: string;
          person_id: string | null;
          status: string | null;
          progress_percent: number | null;
          current_milestone_id: string | null;
          responsible_person_id: string | null;
        }>(
          supabase
            .from("person_journeys")
            .select(
              "id, person_id, status, progress_percent, current_milestone_id, responsible_person_id",
            )
            .eq("church_id", context.churchId),
        )
      : Promise.resolve([]),
    isPrivileged
      ? safeSelect<{
          id: string;
          person_id: string | null;
          status: string | null;
          due_at: string | null;
          title: string | null;
        }>(
          supabase
            .from("next_steps")
            .select("id, person_id, status, due_at, title")
            .eq("church_id", context.churchId),
        )
      : Promise.resolve([]),
    isPrivileged
      ? getChurchJourneyMilestones(supabase, context.churchId, {
          includeArchived: false,
        }).catch(() => [])
      : Promise.resolve([]),
    isPrivileged
      ? safeSelect<{ id: string; title: string | null; event_date: string | null }>(
          supabase
            .from("events")
            .select("id, title, event_date")
            .eq("church_id", context.churchId)
            .eq("is_published", true)
            .gte("event_date", todayIso)
            .order("event_date", { ascending: true })
            .limit(4),
        )
      : Promise.resolve([]),
  ]);

  const currentChurch = availableChurches.find((c) => c.id === context.churchId);
  const currentChurchName = currentChurch?.name ?? "Igreja Ativa";

  // Agregações executivas
  const peopleCounts = { total: 0, members: 0, visitors: 0, active: 0, inactive: 0 };
  const visitorIds = new Set<string>();
  const peopleWithLeader = new Set<string>();

  for (const person of peopleRows) {
    peopleCounts.total++;
    if (person.situation === "member") peopleCounts.members++;
    else if (person.situation === "visitor") {
      peopleCounts.visitors++;
      visitorIds.add(person.id);
    } else if (person.situation === "active") peopleCounts.active++;
    else if (person.situation === "inactive") peopleCounts.inactive++;

    if (person.primary_leader_id) {
      peopleWithLeader.add(person.id);
    }
  }

  for (const j of journeysRows) {
    if (j.person_id && j.responsible_person_id) {
      peopleWithLeader.add(j.person_id);
    }
  }

  const activeLifesCount = lifesRows.length;
  const activeMinistriesCount = ministriesRows.length;

  const peopleInLifes = new Set(
    lifeMemberRows.map((m) => m.person_id).filter((id): id is string => Boolean(id)),
  );
  const peopleInMinistries = new Set(
    ministryMemberRows
      .map((m) => m.person_id)
      .filter((id): id is string => Boolean(id)),
  );
  const peopleDiscipleshipOrMinistry = new Set([
    ...peopleWithLeader,
    ...peopleInMinistries,
  ]);

  let pendingNextSteps = 0;
  let overdueNextSteps = 0;
  let visitorsAwaiting24h = 0;
  const peopleWithCompletedWelcomeOrJourney = new Set<string>();

  for (const step of nextStepsRows) {
    if (step.status === "pending" || step.status === "in_progress") {
      pendingNextSteps++;
      if (step.due_at && step.due_at < nowIso) {
        overdueNextSteps++;
      }
      if (step.person_id && visitorIds.has(step.person_id)) {
        visitorsAwaiting24h++;
      }
    } else if (step.status === "completed" && step.person_id) {
      peopleWithCompletedWelcomeOrJourney.add(step.person_id);
    }
  }

  for (const j of journeysRows) {
    if (j.person_id && (j.progress_percent ?? 0) > 0) {
      peopleWithCompletedWelcomeOrJourney.add(j.person_id);
    }
  }

  const requiredMilestonesCount = (churchMilestones as Array<{ is_required?: boolean }>).filter(
    (m) => m.is_required !== false,
  ).length;
  const journeyMetrics = calculateChurchDashboardJourneyMetrics(
    journeysRows as Array<{ id: string; status: string; progress_percent: number | null }>,
    requiredMilestonesCount,
  );

  const withoutDisciplerCount = Math.max(
    0,
    peopleCounts.total - peopleWithLeader.size,
  );

  const basePeopleDenom = Math.max(1, peopleCounts.total);
  const pct = (value: number, denom = basePeopleDenom) =>
    Math.min(100, Math.round((value / Math.max(1, denom)) * 100));

  const funnelSteps: FunnelStep[] = [
    {
      id: "visitors",
      label: "Visitantes",
      helper: "Pessoas cadastradas em fase de acolhimento",
      count: peopleCounts.visitors,
      percent: pct(peopleCounts.visitors),
      barClass: "bg-amber-500",
      href: "/visitantes",
    },
    {
      id: "first_contact",
      label: "Primeiro Contato",
      helper: "Com passo inicial concluído ou jornada em curso",
      count: peopleWithCompletedWelcomeOrJourney.size,
      percent: pct(peopleWithCompletedWelcomeOrJourney.size),
      barClass: "bg-sky-600",
      href: "/central-pastoral",
    },
    {
      id: "life_group",
      label: "Life Group",
      helper: "Participantes integrados em pequenos grupos",
      count: peopleInLifes.size,
      percent: pct(peopleInLifes.size),
      barClass: "bg-indigo-600",
      href: "/lifes",
    },
    {
      id: "discipleship",
      label: "Discipulado",
      helper: "Pessoas com discipulador ou cuidador definido",
      count: peopleWithLeader.size,
      percent: pct(peopleWithLeader.size),
      barClass: "bg-[#0B1D36]",
      href: "/discipulado",
    },
    {
      id: "ministry",
      label: "Ministério",
      helper: "Servindo ativamente em equipes ministeriais",
      count: peopleInMinistries.size,
      percent: pct(peopleInMinistries.size),
      barClass: "bg-emerald-600",
      href: "/ministerios",
    },
  ];

  // Distribuição por etapas da Jornada
  const stageCountsMap = new Map<string, number>();
  for (const j of journeysRows) {
    if (j.current_milestone_id) {
      stageCountsMap.set(
        j.current_milestone_id,
        (stageCountsMap.get(j.current_milestone_id) ?? 0) + 1,
      );
    }
  }

  const stageDistribution: StageDistributionItem[] = (
    churchMilestones as Array<{
      id: string;
      position?: number | null;
      display_name?: string | null;
      is_active?: boolean;
    }>
  )
    .filter((m) => m.is_active !== false)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .slice(0, 8)
    .map((m, idx) => {
      const count = stageCountsMap.get(m.id) ?? 0;
      const denom = Math.max(1, journeysRows.length);
      return {
        id: m.id,
        position: m.position ?? idx + 1,
        name: m.display_name ?? `Etapa ${idx + 1}`,
        count,
        percent: Math.round((count / denom) * 100),
      };
    });

  const availableModules = MODULES_REGISTRY.filter((module) => {
    if (!module.allowedRoles) return true;
    return module.allowedRoles.includes(context.role);
  }).sort((a, b) => a.order - b.order);

  const appVersion = getAppVersionInfo();

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={currentChurchName}
      currentChurchId={context.churchId}
      availableChurches={availableChurches}
      userName={context.displayName}
    >
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
        {/* TOP HEADER EXECUTIVO */}
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md">
          <div className="flex w-full flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#0B1D36]/8 px-2.5 py-0.5 text-[11px] font-bold text-[#0B1D36]">
                  Painel Executivo
                </span>
                <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  {ROLE_LABELS[context.role] ?? context.role}
                </span>
              </div>
              <h1 className="mt-1 truncate text-xl font-black tracking-tight text-[#0B1D36] sm:text-2xl">
                {currentChurchName}
              </h1>
              <p className="text-xs font-medium text-slate-500">
                Panorama de cuidado pastoral, acolhimento de visitantes, pequenos grupos e jornada ministerial.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <ChurchSwitcher
                currentChurchId={context.churchId}
                currentChurchName={currentChurchName}
                availableChurches={availableChurches}
              />
              {isPrivileged && (
                <Link
                  href="/pessoas/nova"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1D36] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#122B4A]"
                >
                  <UserPlus className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>Nova Pessoa</span>
                </Link>
              )}
            </div>
          </div>
        </header>

        <div className="w-full space-y-6 px-4 py-6 lg:px-6">
          {/* BLOCO EXECUTIVO PARA LIDERANÇA E PASTORES */}
          {isPrivileged && (
            <>
              {/* 4 KPI CARDS PRINCIPAIS */}
              <section aria-label="Indicadores principais">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Pessoas Ativas
                      </span>
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-[#0B1D36]">
                        <Users className="h-4.5 w-4.5" />
                      </span>
                    </div>
                    <p className="mt-3 text-3xl font-black tracking-tight text-[#0B1D36]">
                      {peopleCounts.total}
                    </p>
                    <p className="mt-1.5 text-xs font-medium text-slate-600">
                      <span className="font-bold text-[#0B1D36]">{peopleCounts.members}</span> membros ·{" "}
                      <span className="font-bold text-amber-700">{peopleCounts.visitors}</span> visitantes
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-700">
                        Visitantes em Acolhimento 24h
                      </span>
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                        <HeartHandshake className="h-4.5 w-4.5" />
                      </span>
                    </div>
                    <p className="mt-3 text-3xl font-black tracking-tight text-[#0B1D36]">
                      {visitorsAwaiting24h > 0 ? visitorsAwaiting24h : peopleCounts.visitors}
                    </p>
                    <p className="mt-1.5 text-xs font-medium text-slate-600">
                      {visitorsAwaiting24h > 0
                        ? `${visitorsAwaiting24h} passo(s) abertos para acolhimento`
                        : `${peopleCounts.visitors} visitante(s) ativos na igreja`}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Pequenos Grupos / Lifes Ativos
                      </span>
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                        <Home className="h-4.5 w-4.5" />
                      </span>
                    </div>
                    <p className="mt-3 text-3xl font-black tracking-tight text-[#0B1D36]">
                      {activeLifesCount}
                    </p>
                    <p className="mt-1.5 text-xs font-medium text-slate-600">
                      <span className="font-bold text-indigo-700">{peopleInLifes.size}</span> pessoas integradas (
                      {pct(peopleInLifes.size)}% da base)
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                        Em Discipulado &amp; Ministérios
                      </span>
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                        <ShieldCheck className="h-4.5 w-4.5" />
                      </span>
                    </div>
                    <p className="mt-3 text-3xl font-black tracking-tight text-[#0B1D36]">
                      {peopleDiscipleshipOrMinistry.size}
                    </p>
                    <p className="mt-1.5 text-xs font-medium text-slate-600">
                      <span className="font-bold text-emerald-700">{activeMinistriesCount}</span> ministérios ·{" "}
                      <span className="font-bold text-[#0B1D36]">{peopleWithLeader.size}</span> com discipulador
                    </p>
                  </div>
                </div>
              </section>

              {/* VISUALIZAÇÕES EXECUTIVAS: FUNIL + DISTRIBUIÇÃO DA JORNADA */}
              <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                {/* 1. FUNIL DE INTEGRAÇÃO & CUIDADO */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                        Jornada de Acolhimento
                      </p>
                      <h2 className="mt-0.5 text-lg font-black text-[#0B1D36]">
                        Funil de Integração &amp; Cuidado
                      </h2>
                      <p className="text-xs text-slate-500">
                        Acompanhe o engajamento pastoral em cada estágio de cuidado comunitário.
                      </p>
                    </div>
                    <Link
                      href="/relatorios"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-[#0B1D36] hover:bg-slate-100 shrink-0"
                    >
                      <span>Ver BI</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>

                  <div className="mt-4 space-y-3.5">
                    {funnelSteps.map((step) => (
                      <Link
                        key={step.id}
                        href={step.href}
                        className="group block rounded-xl border border-slate-100 bg-slate-50/60 p-3 transition hover:border-slate-200 hover:bg-white"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-bold text-[#0B1D36] group-hover:text-amber-700 transition-colors">
                              {step.label}
                            </span>
                            <span className="ml-2 hidden sm:inline text-[11px] text-slate-500">
                              {step.helper}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-black text-[#0B1D36]">{step.count}</span>
                            <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              {step.percent}%
                            </span>
                          </div>
                        </div>
                        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${step.barClass}`}
                            style={{ width: `${Math.max(step.count > 0 ? 6 : 0, step.percent)}%` }}
                          />
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>

                {/* 2. DISTRIBUIÇÃO POR ETAPAS DA JORNADA */}
                <div
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                  title="Representa a conclusão de etapas administrativas e formativas da igreja ativa, não uma avaliação da espiritualidade da pessoa."
                >
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        Etapas Administrativas e Formativas
                      </p>
                      <h2 className="mt-0.5 text-lg font-black text-[#0B1D36]">
                        Distribuição por Etapas da Jornada
                      </h2>
                      <p className="text-xs text-slate-500">
                        Posição atual nas etapas configuradas para a igreja ativa.
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-right shrink-0">
                      <p className="text-[10px] font-bold uppercase text-slate-500">
                        Média da Trilha
                      </p>
                      <p className="text-sm font-black text-[#0B1D36]">
                        {journeyMetrics.isConfigured
                          ? journeyMetrics.progressFormatted
                          : "Não configurada"}
                      </p>
                    </div>
                  </div>

                  {stageDistribution.length === 0 ? (
                    <div className="mt-6 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center">
                      <Route className="mx-auto h-8 w-8 text-slate-300" />
                      <p className="mt-2 text-sm font-bold text-[#0B1D36]">
                        Jornada ainda sem etapas cadastradas
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Configure as etapas da Jornada em Administração para acompanhar a distribuição.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {stageDistribution.map((stage) => (
                        <div key={stage.id} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0B1D36] text-[10px] font-black text-[#D4AF37]">
                                {stage.position}
                              </span>
                              <span className="truncate font-bold text-[#0B1D36]">
                                {stage.name}
                              </span>
                            </div>
                            <span className="shrink-0 font-bold text-slate-600">
                              {stage.count} {stage.count === 1 ? "pessoa" : "pessoas"} ({stage.percent}%)
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#0B1D36] transition-all duration-500"
                              style={{ width: `${Math.max(stage.count > 0 ? 5 : 0, stage.percent)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-400">
                    Indicador meramente organizacional de conclusão de etapas formativas; não pontua espiritualidade ou valor pessoal.
                  </p>
                </div>
              </section>

              {/* ATALHOS RÁPIDOS & ALERTAS ACIONÁVEIS */}
              <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h2 className="text-base font-black text-[#0B1D36]">
                      Alertas &amp; Acompanhamento Prioritário
                    </h2>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Ações Recomendadas
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Link
                      href="/visitantes"
                      className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 transition hover:bg-amber-50"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                          Acolhimento SLA 24h
                        </span>
                        <HeartHandshake className="h-4 w-4 text-amber-700" />
                      </div>
                      <p className="mt-2 text-2xl font-black text-amber-950">
                        {visitorsAwaiting24h}
                      </p>
                      <p className="mt-1 text-xs font-medium text-amber-800">
                        {visitorsAwaiting24h > 0
                          ? "Visitantes aguardando retorno inicial"
                          : "Sem pendências abertas no SLA 24h"}
                      </p>
                    </Link>

                    <Link
                      href="/discipulado"
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-slate-300 hover:bg-white"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          Sem Discipulador
                        </span>
                        <Compass className="h-4 w-4 text-[#0B1D36]" />
                      </div>
                      <p className="mt-2 text-2xl font-black text-[#0B1D36]">
                        {withoutDisciplerCount}
                      </p>
                      <p className="mt-1 text-xs font-medium text-slate-600">
                        {withoutDisciplerCount > 0
                          ? "Pessoas sem responsável pastoral definido"
                          : "Todas as pessoas têm acompanhamento"}
                      </p>
                    </Link>

                    <Link
                      href="/central-pastoral"
                      className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-4 transition hover:bg-rose-50"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
                          Próximos Passos Abertos
                        </span>
                        <AlertTriangle className="h-4 w-4 text-rose-600" />
                      </div>
                      <p className="mt-2 text-2xl font-black text-rose-950">
                        {pendingNextSteps}
                      </p>
                      <p className="mt-1 text-xs font-medium text-rose-800">
                        {overdueNextSteps > 0
                          ? `${overdueNextSteps} com prazo vencido para atenção`
                          : "Prazos em dia na fila pastoral"}
                      </p>
                    </Link>
                  </div>
                </div>

                {/* PRÓXIMOS EVENTOS & ATALHOS */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <h2 className="text-base font-black text-[#0B1D36]">
                        Atalhos &amp; Agenda
                      </h2>
                      <Link
                        href="/eventos"
                        className="text-xs font-bold text-[#0B1D36] hover:text-amber-700"
                      >
                        Eventos &rarr;
                      </Link>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link
                        href="/pessoas"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-[#0B1D36] hover:bg-slate-100"
                      >
                        <UserCheck className="h-3.5 w-3.5" /> Pessoas
                      </Link>
                      <Link
                        href="/central-pastoral"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-[#0B1D36] hover:bg-slate-100"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-amber-600" /> Central Pastoral
                      </Link>
                      <Link
                        href="/escalas"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-[#0B1D36] hover:bg-slate-100"
                      >
                        <Calendar className="h-3.5 w-3.5" /> Escalas
                      </Link>
                    </div>

                    <div className="mt-4 space-y-2">
                      {upcomingEventsRows.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Nenhum evento publicado nos próximos dias.
                        </p>
                      ) : (
                        upcomingEventsRows.slice(0, 3).map((ev) => (
                          <Link
                            key={ev.id}
                            href="/eventos"
                            className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs hover:bg-slate-100"
                          >
                            <span className="truncate font-bold text-[#0B1D36]">
                              {ev.title ?? "Evento"}
                            </span>
                            <span className="shrink-0 font-semibold text-slate-500">
                              {ev.event_date
                                ? new Date(`${ev.event_date}T12:00:00`).toLocaleDateString("pt-BR")
                                : "Em breve"}
                            </span>
                          </Link>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* GRADE DE MÓDULOS */}
          <section>
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-black tracking-tight text-[#0B1D36] sm:text-2xl">
                  Módulos Disponíveis
                </h2>
                <p className="text-sm text-slate-600">
                  Acesse as principais áreas do Meu Chamado para gerenciar o cuidado da igreja.
                </p>
              </div>
              <span className="text-xs font-bold text-slate-500">
                {availableModules.length} módulos ativos para seu perfil
              </span>
            </div>

            {availableModules.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-slate-200 bg-white py-14 text-center shadow-xs">
                <CircleAlert className="mx-auto h-10 w-10 text-slate-300" />
                <h2 className="mt-4 text-lg font-black text-[#0B1D36]">
                  Nenhum módulo disponível
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Nenhum módulo está disponível para seu perfil no momento.
                </p>
              </div>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {availableModules.map((module) => {
                  const Icon = module.icon;
                  return (
                    <Link
                      key={module.id}
                      href={module.href}
                      className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1D36]/40"
                    >
                      <div className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white shadow-xs transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-slate-300 group-hover:shadow-md">
                        <div className="flex flex-1 flex-col gap-3 p-5">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B1D36] text-[#D4AF37]">
                            <Icon className="h-5 w-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-black text-[#0B1D36] transition-colors group-hover:text-amber-700">
                              {module.name}
                            </h3>
                            <p className="mt-1 text-xs leading-5 text-slate-600">
                              {module.description}
                            </p>
                          </div>
                        </div>
                        <div className="mt-auto flex justify-end rounded-b-2xl border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 transition-colors group-hover:text-[#0B1D36]">
                            Acessar &rarr;
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* SOBRE A PLATAFORMA */}
          <section className="border-t border-slate-200 pt-4">
            <div className="flex flex-col justify-between gap-2 text-xs text-slate-500 sm:flex-row sm:items-center">
              <div>
                <span className="font-bold text-[#0B1D36]">Meu Chamado</span> — {appVersion.version} (Build {appVersion.build})
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    appVersion.isProduction
                      ? "bg-blue-100 text-blue-800"
                      : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  {appVersion.environment}
                </span>
                <span>Web Platform</span>
              </div>
            </div>
          </section>
        </div>
      </main>
    </AuthenticatedShell>
  );
}
