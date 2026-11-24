import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  Search,
  UserCheck,
  Users,
  Clock,
  CheckCircle2,
  Phone,
  Mail,
  Calendar,
  ShieldCheck,
  ShieldOff,
  ShieldAlert,
  MapPin,
  AlertTriangle,
  Flame,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { classifyWelcomeSla } from "@/lib/visitors/sla";
import { loadEligibleResponsibleCandidates } from "@/lib/caregivers/eligible-responsibles";
import { RegisterVisitorModal } from "./RegisterVisitorModal";
import { ConvertVisitorButton } from "./ConvertVisitorButton";
import { RevokeConsentButton } from "./RevokeConsentButton";
import { RegisterAttemptModal } from "./RegisterAttemptModal";
import { EscalateStepModal } from "./EscalateStepModal";
import type {
  ResponsibleCandidate,
  WelcomeAttemptChannel,
  WelcomeAttemptOutcome,
  WelcomeContactAttemptRecord,
} from "@/types/visitor";

export const dynamic = "force-dynamic";

interface VisitantesPageProps {
  searchParams: Promise<{
    q?: string;
    sla?: string;
  }>;
}

interface VisitorRecord {
  id: string;
  full_name: string;
  preferred_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  created_at: string;
  photo_url: string | null;
  metadata: Record<string, unknown> | null;
}

interface StepRecord {
  id: string;
  person_id: string;
  status: string;
  title: string;
  priority: string;
  due_at: string | null;
  responsible_person_id: string | null;
  metadata: Record<string, unknown> | null;
}

interface ConsentRecord {
  person_id: string;
  status: "granted" | "denied" | "revoked";
  channel_preference: string;
  visit_origin: string;
  origin_details: string | null;
  granted_at: string;
  created_at: string;
}

interface AttemptDbRow {
  id: string;
  church_id: string;
  person_id: string;
  next_step_id: string | null;
  responsible_person_id: string | null;
  attempted_by_user_id: string | null;
  attempted_at: string;
  channel: string;
  outcome: string;
  next_action: string | null;
  notes: string | null;
  created_at: string;
}

interface MembershipRow {
  person_id: string | null;
  role: string;
}

const ORIGIN_LABELS: Record<string, string> = {
  sunday_service: "Culto de Domingo",
  weekday_service: "Culto de Semana",
  life_group: "Pequeno Grupo / Life",
  event: "Evento Especial",
  referral: "Indicação / Convite",
  other: "Outro",
};

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  phone_call: "Ligação",
  email: "E-mail",
  none: "Nenhum",
};

export default async function VisitantesPage({ searchParams }: VisitantesPageProps) {
  const { q, sla } = await searchParams;
  const query = q?.trim() || "";
  const slaFilter = sla?.trim() || "all";

  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado");
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor", "leader", "volunteer"].includes(context.role);
  if (!isAuthorized) {
    redirect("/acesso-negado");
  }
  const canEscalate = ["owner", "administrator", "pastor", "leader"].includes(context.role);

  // Papéis de recepção ('leader', 'volunteer') podem estar limitados por people_select_full_access_roles no banco;
  // após validar o contexto multi-tenant e RBAC acima, garante leitura estritamente escopada ao church_id e visitantes.
  let readClient = supabase;
  if (["leader", "volunteer"].includes(context.role)) {
    try {
      readClient = createAdminSupabaseClient();
    } catch {
      readClient = supabase;
    }
  }

  let dbQuery = readClient
    .from("people")
    .select("id, full_name, preferred_name, email, phone, city, state, created_at, photo_url, metadata")
    .eq("church_id", context.churchId)
    .eq("situation", "visitor")
    .order("created_at", { ascending: false });

  if (query) {
    dbQuery = dbQuery.or(`full_name.ilike.%${query}%,email.ilike.%${query}%,phone.ilike.%${query}%`);
  }

  const [{ data: visitorsData, error: visitorsError }, { data: membershipsData }] = await Promise.all([
    dbQuery,
    readClient
      .from("church_memberships")
      .select("person_id, role")
      .eq("church_id", context.churchId)
      .eq("status", "active")
      .not("accepted_at", "is", null)
      .in("role", ["owner", "administrator", "pastor", "leader", "discipler", "cell_leader"]),
  ]);

  if (visitorsError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-5">
        <Card className="max-w-xl text-center">
          <h1 className="text-2xl font-black text-[#0B1D36]">Erro ao carregar visitantes</h1>
          <p className="mt-3 text-sm text-[#122B4A]/60">Tente novamente em alguns instantes.</p>
          <Button href="/central-pastoral" className="mt-6">Voltar à Central Pastoral</Button>
        </Card>
      </main>
    );
  }

  const visitors = (visitorsData ?? []) as unknown as VisitorRecord[];
  const visitorIds = visitors.map((v) => v.id);

  // Resolver nomes de líderes elegíveis e cuidadores aprovados (caregiver_profiles.status = 'approved') da igreja
  const typedMemberships = (membershipsData ?? []) as unknown as MembershipRow[];
  const { candidates: responsibleCandidates, namesByPersonId: peopleNamesById } =
    await loadEligibleResponsibleCandidates(readClient, context.churchId, typedMemberships);

  // Consultar status de Próximos Passos de acolhimento
  const stepsByVisitor = new Map<
    string,
    {
      id: string;
      status: string;
      title: string;
      priority: string;
      dueAt: string | null;
      responsiblePersonId: string | null;
      metadata: Record<string, unknown> | null;
    }
  >();

  // Consultar registros de consentimento de contato (LGPD)
  const consentsByVisitor = new Map<
    string,
    {
      status: "granted" | "denied" | "revoked";
      channelPreference: string;
      visitOrigin: string;
      originDetails?: string | null;
      grantedAt?: string;
    }
  >();

  // Consultar histórico de tentativas de acolhimento
  const attemptsByVisitor = new Map<string, WelcomeContactAttemptRecord[]>();

  if (visitorIds.length > 0) {
    const [stepsRes, consentsRes, attemptsRes] = await Promise.all([
      readClient
        .from("next_steps")
        .select("id, person_id, status, title, priority, due_at, responsible_person_id, metadata")
        .eq("church_id", context.churchId)
        .in("person_id", visitorIds)
        .order("created_at", { ascending: false }),
      readClient
        .from("person_contact_consents")
        .select("person_id, status, channel_preference, visit_origin, origin_details, granted_at, created_at")
        .eq("church_id", context.churchId)
        .in("person_id", visitorIds)
        .order("created_at", { ascending: false }),
      readClient
        .from("welcome_contact_attempts")
        .select(
          "id, church_id, person_id, next_step_id, responsible_person_id, attempted_by_user_id, attempted_at, channel, outcome, next_action, notes, created_at",
        )
        .eq("church_id", context.churchId)
        .in("person_id", visitorIds)
        .order("attempted_at", { ascending: false }),
    ]);

    if (stepsRes.data) {
      const typedSteps = stepsRes.data as unknown as StepRecord[];
      typedSteps.forEach((st) => {
        if (!stepsByVisitor.has(st.person_id)) {
          stepsByVisitor.set(st.person_id, {
            id: st.id,
            status: st.status,
            title: st.title,
            priority: st.priority,
            dueAt: st.due_at,
            responsiblePersonId: st.responsible_person_id,
            metadata: st.metadata,
          });
        }
      });
    }

    if (consentsRes.data) {
      const typedConsents = consentsRes.data as unknown as ConsentRecord[];
      typedConsents.forEach((c) => {
        if (!consentsByVisitor.has(c.person_id)) {
          consentsByVisitor.set(c.person_id, {
            status: c.status,
            channelPreference: c.channel_preference,
            visitOrigin: c.visit_origin,
            originDetails: c.origin_details,
            grantedAt: c.granted_at,
          });
        }
      });
    }

    if (attemptsRes.data && !attemptsRes.error) {
      for (const row of attemptsRes.data as unknown as AttemptDbRow[]) {
        const list = attemptsByVisitor.get(row.person_id) ?? [];
        list.push({
          id: row.id,
          churchId: row.church_id,
          personId: row.person_id,
          nextStepId: row.next_step_id,
          responsiblePersonId: row.responsible_person_id,
          attemptedByUserId: row.attempted_by_user_id,
          attemptedAt: row.attempted_at,
          channel: row.channel as WelcomeAttemptChannel,
          outcome: row.outcome as WelcomeAttemptOutcome,
          nextAction: row.next_action,
          notes: row.notes,
          createdAt: row.created_at,
        });
        attemptsByVisitor.set(row.person_id, list);
      }
    }
  }

  const now = new Date();
  const slaByVisitor = new Map<string, ReturnType<typeof classifyWelcomeSla>>();
  for (const v of visitors) {
    const step = stepsByVisitor.get(v.id);
    slaByVisitor.set(v.id, classifyWelcomeSla(step?.dueAt, step?.status, now));
  }

  const overdueCount = visitors.filter((v) => slaByVisitor.get(v.id)?.level === "overdue").length;
  const warning4hCount = visitors.filter((v) => slaByVisitor.get(v.id)?.level === "warning_4h").length;
  const unassignedCount = visitors.filter((v) => {
    const step = stepsByVisitor.get(v.id);
    return step && (step.status === "pending" || step.status === "in_progress") && !step.responsiblePersonId;
  }).length;
  const pendingContactCount = visitors.filter((v) => {
    const step = stepsByVisitor.get(v.id);
    return step && (step.status === "pending" || step.status === "in_progress");
  }).length;
  const completedContactCount = visitors.filter((v) => {
    const step = stepsByVisitor.get(v.id);
    return step?.status === "completed";
  }).length;

  const filteredVisitors = visitors.filter((v) => {
    const step = stepsByVisitor.get(v.id);
    const slaInfo = slaByVisitor.get(v.id);
    if (slaFilter === "overdue") return slaInfo?.level === "overdue";
    if (slaFilter === "warning_4h") return slaInfo?.level === "warning_4h";
    if (slaFilter === "unassigned") {
      return Boolean(step && (step.status === "pending" || step.status === "in_progress") && !step.responsiblePersonId);
    }
    if (slaFilter === "pending") {
      return Boolean(step && (step.status === "pending" || step.status === "in_progress"));
    }
    if (slaFilter === "completed") return step?.status === "completed";
    return true;
  });

  function buildFilterUrl(filterKey: string) {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (filterKey !== "all") params.set("sla", filterKey);
    const qs = params.toString();
    return qs ? `/visitantes?${qs}` : "/visitantes";
  }

  return (
    <AuthenticatedShell role={context.role} userName={context.displayName}>
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6 lg:px-8">
          <div>
            <Link
              href="/painel"
              className="flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              <ArrowLeft className="h-4 w-4" />
              Painel
            </Link>
            <h1 className="mt-1 flex items-center gap-3 text-xl font-black text-[#0B1D36]">
              <Users className="h-6 w-6 text-[#122B4A]/40" />
              Acolhimento de Visitantes
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <RegisterVisitorModal />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* CARDS DE RESUMO E ALERTAS DE SLA 24H */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-5">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                <Users className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#122B4A]/50">
                  Total de Visitantes
                </p>
                <p className="text-2xl font-black text-[#0B1D36] mt-0.5">{visitors.length}</p>
              </div>
            </div>
          </Card>

          <Card className={`p-5 ${overdueCount > 0 ? "border-red-300 bg-red-50/40" : ""}`}>
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-red-700">
                <Flame className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-red-800/75">
                  SLA 24h Vencido
                </p>
                <p className="text-2xl font-black text-red-900 mt-0.5">{overdueCount}</p>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#C4A35A]/20 text-[#8B7139]">
                <Clock className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#122B4A]/50">
                  Acolhimento Pendente (24h)
                </p>
                <p className="text-2xl font-black text-[#0B1D36] mt-0.5">{pendingContactCount}</p>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
                <UserCheck className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#122B4A]/50">
                  Primeiro Contato Realizado
                </p>
                <p className="text-2xl font-black text-[#0B1D36] mt-0.5">
                  {completedContactCount}
                </p>
              </div>
            </div>
          </Card>
        </section>

        {/* BUSCA E FILTROS RÁPIDOS DE SLA */}
        <div className="rounded-[20px] border border-slate-200 bg-white p-4 space-y-3">
          <form method="get" className="flex items-center gap-3">
            {slaFilter !== "all" && <input type="hidden" name="sla" value={slaFilter} />}
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#122B4A]/40" />
              <input
                name="q"
                type="search"
                defaultValue={query}
                placeholder="Buscar visitante por nome, e-mail ou telefone..."
                className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              />
            </div>
            <Button type="submit" variant="outline">
              Buscar
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button href={buildFilterUrl("all")} variant={slaFilter === "all" ? "primary" : "outline"} size="sm">
              Todos ({visitors.length})
            </Button>
            <Button
              href={buildFilterUrl("overdue")}
              variant={slaFilter === "overdue" ? "primary" : "outline"}
              size="sm"
              className={overdueCount > 0 && slaFilter !== "overdue" ? "border-red-300 text-red-700 hover:bg-red-50" : ""}
            >
              Vencido ({overdueCount})
            </Button>
            <Button
              href={buildFilterUrl("warning_4h")}
              variant={slaFilter === "warning_4h" ? "primary" : "outline"}
              size="sm"
              className={warning4hCount > 0 && slaFilter !== "warning_4h" ? "border-amber-300 text-amber-800 hover:bg-amber-50" : ""}
            >
              Atenção &lt;4h ({warning4hCount})
            </Button>
            <Button
              href={buildFilterUrl("unassigned")}
              variant={slaFilter === "unassigned" ? "primary" : "outline"}
              size="sm"
            >
              Sem responsável ({unassignedCount})
            </Button>
            <Button
              href={buildFilterUrl("pending")}
              variant={slaFilter === "pending" ? "primary" : "outline"}
              size="sm"
            >
              Em acolhimento ({pendingContactCount})
            </Button>
            <Button
              href={buildFilterUrl("completed")}
              variant={slaFilter === "completed" ? "primary" : "outline"}
              size="sm"
            >
              Concluídos ({completedContactCount})
            </Button>
          </div>
        </div>

        {/* LISTAGEM DE VISITANTES */}
        {filteredVisitors.length === 0 ? (
          <Card className="py-14 text-center">
            <Users className="mx-auto h-10 w-10 text-[#122B4A]/25" />
            <h2 className="mt-5 text-xl font-black text-[#0B1D36]">
              {query || slaFilter !== "all"
                ? "Nenhum visitante encontrado neste filtro"
                : "Nenhum visitante cadastrado"}
            </h2>
            <p className="mt-2 text-sm text-[#122B4A]/55 max-w-md mx-auto">
              {query || slaFilter !== "all"
                ? "Tente limpar o filtro de SLA ou buscar por outro termo."
                : "Cadastre novos visitantes com registro de consentimento para iniciar o acompanhamento pastoral seguro."}
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {filteredVisitors.map((v) => {
              const step = stepsByVisitor.get(v.id);
              const consent = consentsByVisitor.get(v.id);
              const attempts = attemptsByVisitor.get(v.id) ?? [];
              const slaInfo = slaByVisitor.get(v.id) ?? { level: "no_sla", label: "", minutesRemaining: null };
              const meta = v.metadata || {};
              const visitOrigin = consent?.visitOrigin || (typeof meta.visit_origin === "string" ? meta.visit_origin : "sunday_service");
              const originLabel = ORIGIN_LABELS[visitOrigin] || "Culto";

              const isContacted = step?.status === "completed";
              const hasActiveStep = Boolean(step && (step.status === "pending" || step.status === "in_progress"));
              const responsibleName = step?.responsiblePersonId
                ? peopleNamesById.get(step.responsiblePersonId) ?? "Líder atribuído"
                : null;

              const hasConsentRecord = Boolean(consent);
              const consentStatus = consent?.status;
              const channelPref = consent?.channelPreference || "whatsapp";
              const channelLabel = CHANNEL_LABELS[channelPref] || channelPref;

              return (
                <Card
                  key={v.id}
                  className={`p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition hover:shadow-sm ${
                    slaInfo.level === "overdue"
                      ? "border-red-300 bg-red-50/25"
                      : slaInfo.level === "warning_4h"
                        ? "border-amber-300 bg-amber-50/25"
                        : ""
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A]/10 text-base font-black text-[#122B4A]">
                      {v.full_name.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/pessoas/${v.id}`}
                          className="font-black text-lg text-[#0B1D36] hover:text-[#C4A35A] transition-colors"
                        >
                          {v.full_name}
                        </Link>
                        {v.preferred_name && (
                          <span className="text-xs font-semibold text-[#122B4A]/50">
                            ({v.preferred_name})
                          </span>
                        )}
                        <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800 border border-amber-200">
                          Visitante
                        </span>
                        <span className="rounded-full bg-[#122B4A]/5 px-2.5 py-0.5 text-xs font-semibold text-[#122B4A]/70">
                          {originLabel}
                        </span>

                        {slaInfo.level === "overdue" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-black text-white">
                            <Flame className="h-3 w-3" />
                            {slaInfo.label}
                          </span>
                        )}

                        {slaInfo.level === "warning_4h" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 border border-amber-300">
                            <AlertTriangle className="h-3 w-3 text-amber-700" />
                            {slaInfo.label}
                          </span>
                        )}

                        {hasActiveStep && !step?.responsiblePersonId && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-orange-900 border border-orange-300">
                            <UserX className="h-3 w-3 text-orange-700" />
                            Sem responsável
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#122B4A]/60">
                        {v.phone && (
                          <span className="flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {v.phone}
                          </span>
                        )}
                        {v.email && (
                          <span className="flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {v.email}
                          </span>
                        )}
                        {(v.city || v.state) && (
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {[v.city, v.state].filter(Boolean).join(" - ")}
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          Cadastrado em {new Date(v.created_at).toLocaleDateString("pt-BR")}
                        </span>
                        {responsibleName && (
                          <span className="flex items-center gap-1 font-bold text-[#0B1D36]">
                            <UserCheck className="h-3 w-3 text-[#8B7139]" />
                            Resp.: {responsibleName}
                          </span>
                        )}
                      </div>

                      {/* BADGES DE CONSENTIMENTO E STATUS DE ACOLHIMENTO */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        {hasConsentRecord && consentStatus === "granted" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800 border border-emerald-200">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                            Contato Autorizado: {channelLabel}
                          </span>
                        )}

                        {hasConsentRecord && consentStatus === "denied" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700 border border-gray-300">
                            <ShieldAlert className="h-3.5 w-3.5 text-gray-500" />
                            Contato Não Autorizado
                          </span>
                        )}

                        {hasConsentRecord && consentStatus === "revoked" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-bold text-red-800 border border-red-200">
                            <ShieldOff className="h-3.5 w-3.5 text-red-600" />
                            Consentimento Revogado
                          </span>
                        )}

                        {!hasConsentRecord && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 border border-amber-200">
                            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                            Sem consentimento registrado
                          </span>
                        )}

                        {isContacted ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Acolhimento Realizado
                          </span>
                        ) : hasActiveStep ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#8B7139]">
                            <Clock className="h-3.5 w-3.5" />
                            {slaInfo.level === "on_track" ? slaInfo.label : "Acolhimento em Andamento"}
                          </span>
                        ) : null}

                        {attempts.length > 0 && (
                          <span className="rounded-full bg-[#122B4A]/5 px-2.5 py-0.5 text-[11px] font-bold text-[#122B4A]/75">
                            {attempts.length} {attempts.length === 1 ? "tentativa" : "tentativas"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* AÇÕES */}
                  <div className="flex flex-wrap items-center gap-2 self-end lg:self-center shrink-0">
                    {hasConsentRecord && consentStatus === "granted" && (
                      <RegisterAttemptModal
                        personId={v.id}
                        personName={v.full_name}
                        phone={v.phone}
                        nextStepId={step?.id ?? null}
                        consentStatus={consentStatus}
                        channelPreference={channelPref}
                        attempts={attempts}
                      />
                    )}

                    {canEscalate && hasActiveStep && step && (
                      <EscalateStepModal
                        personId={v.id}
                        personName={v.full_name}
                        nextStepId={step.id}
                        currentResponsibleId={step.responsiblePersonId}
                        isOverdue={slaInfo.level === "overdue"}
                        candidates={responsibleCandidates}
                      />
                    )}

                    <Button href={`/pessoas/${v.id}`} variant="outline" size="sm">
                      Perfil 360°
                    </Button>

                    {hasConsentRecord && consentStatus === "granted" && (
                      <RevokeConsentButton personId={v.id} personName={v.full_name} />
                    )}

                    <ConvertVisitorButton personId={v.id} personName={v.full_name} />
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </main>
    </AuthenticatedShell>
  );
}
