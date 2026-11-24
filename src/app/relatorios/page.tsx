import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BarChart3,
  Users,
  UserRoundCheck,
  Route,
  CheckCircle2,
  Clock,
  HeartHandshake,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import {
  calculateDemographicMetrics,
  calculateNextStepsMetrics,
  calculateDiscipleshipMetrics,
} from "@/types/reports";
import {
  calculateExecutiveBiMetrics,
  buildMinistryGiftRecommendations,
} from "@/lib/reports/executive-intelligence";

export const dynamic = "force-dynamic";

export default async function RelatoriosPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado",
    );
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(
    context.role,
  );

  if (!isAuthorized) {
    redirect("/acesso-negado");
  }

  const [availableChurches, peopleRes, nextStepsRes, journeysRes, ministriesRes, mmRes, lmRes, resultsRes, milestonesRes] =
    await Promise.all([
      getEligibleChurches(supabase, context.authUserId),
      supabase
        .from("people")
        .select("id, full_name, situation, origin")
        .eq("church_id", context.churchId),
      supabase
        .from("next_steps")
        .select("id, status")
        .eq("church_id", context.churchId),
      supabase
        .from("person_journeys")
        .select("id, person_id, status, progress_percent, responsible_person_id, current_milestone_id")
        .eq("church_id", context.churchId),
      supabase
        .from("ministries")
        .select("id, name, is_active")
        .eq("church_id", context.churchId),
      supabase
        .from("ministry_memberships")
        .select("person_id")
        .eq("church_id", context.churchId)
        .eq("status", "active"),
      supabase
        .from("life_members")
        .select("person_id, life_id"),
      supabase
        .from("results")
        .select("person_id, top_gifts, created_at")
        .eq("church_id", context.churchId)
        .order("created_at", { ascending: false }),
      supabase
        .from("journey_milestones")
        .select("id, display_name"),
    ]);

  const people = (peopleRes.data ?? []) as Array<{
    id: string;
    full_name: string;
    situation: string;
    origin?: string | null;
  }>;
  const nextSteps = nextStepsRes.data ?? [];
  const journeys = (journeysRes.data ?? []) as Array<{
    id: string;
    person_id: string;
    status: string;
    progress_percent: number;
    responsible_person_id: string | null;
    current_milestone_id?: string | null;
  }>;
  const ministries = (ministriesRes.data ?? []) as Array<{
    id: string;
    name: string;
    is_active: boolean;
  }>;

  const demoMetrics = calculateDemographicMetrics(people);
  const stepsMetrics = calculateNextStepsMetrics(nextSteps);
  const discipleshipMetrics = calculateDiscipleshipMetrics(
    journeys,
    demoMetrics.membersCount + demoMetrics.activeCount,
  );

  const activeMinistries = ministries.filter((m) => m.is_active);
  const activeMinistryPersonIds = new Set(
    (mmRes.data ?? []).map((r: any) => r.person_id as string).filter(Boolean),
  );
  const churchPersonIds = new Set(people.map((p) => p.id));
  const lifeMemberPersonIds = new Set(
    (lmRes.data ?? [])
      .map((r: any) => r.person_id as string)
      .filter((id) => churchPersonIds.has(id)),
  );

  const biMetrics = calculateExecutiveBiMetrics({
    people,
    lifeMemberPersonIds,
    journeys,
    activeMinistryPersonIds,
  });

  const milestoneNameMap = new Map(
    (milestonesRes.data ?? []).map((m: any) => [m.id as string, m.display_name as string]),
  );
  const currentStageByPersonId = new Map<string, string>();
  for (const j of journeys) {
    if (j.current_milestone_id) {
      currentStageByPersonId.set(
        j.person_id,
        milestoneNameMap.get(j.current_milestone_id) ?? "Em jornada",
      );
    }
  }

  const topGiftsByPersonId = new Map<string, string[]>();
  for (const res of resultsRes.data ?? []) {
    const pid = (res as any).person_id as string | null;
    if (!pid || topGiftsByPersonId.has(pid)) continue;
    const rawTop = (res as any).top_gifts;
    if (Array.isArray(rawTop)) {
      const names = rawTop
        .map((g: any) => (typeof g === "string" ? g : g?.name ?? g?.gift_name))
        .filter((s): s is string => typeof s === "string" && s.length > 0);
      if (names.length > 0) {
        topGiftsByPersonId.set(pid, names);
      }
    }
  }

  const recommendations = buildMinistryGiftRecommendations({
    people,
    topGiftsByPersonId,
    activeMinistryPersonIds,
    ministries: activeMinistries,
    currentStageByPersonId,
  });

  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={currentChurchName}
      currentChurchId={context.churchId}
      availableChurches={availableChurches}
      userName={context.displayName}
    >
      <div className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
        <PageHeader
          title="Relatórios, BI Executivo & Recomendações"
          subtitle="Indicadores de integração, retenção e alocação ministerial baseada em dons."
          icon={<BarChart3 className="h-5 w-5" />}
          churchName={currentChurchName}
          role={context.role}
          badge="BI Executivo"
        />

        <main className="w-full px-4 py-6 lg:px-6 space-y-6">
          {/* Bloco 1: Demografia e Membresia */}
          <section>
            <div className="mb-4">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                Composição da Comunidade
              </p>
              <h2 className="text-xl font-black text-[#0B1D36] mt-1">
                Demografia e Membresia
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#122B4A]/60">Total Cadastrados</span>
                  <Users className="h-5 w-5 text-[#9B7C39]" />
                </div>
                <p className="mt-3 text-4xl font-black text-[#0B1D36]">{demoMetrics.totalPeople}</p>
                <p className="mt-1 text-xs text-[#122B4A]/50">registros na igreja</p>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#122B4A]/60">Membros / Ativos</span>
                  <UserRoundCheck className="h-5 w-5 text-emerald-600" />
                </div>
                <p className="mt-3 text-4xl font-black text-[#0B1D36]">
                  {demoMetrics.membersCount + demoMetrics.activeCount}
                </p>
                <p className="mt-1 text-xs text-emerald-700 font-semibold">participantes integrados</p>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#122B4A]/60">Visitantes Atuais</span>
                  <Users className="h-5 w-5 text-amber-600" />
                </div>
                <p className="mt-3 text-4xl font-black text-[#0B1D36]">{demoMetrics.visitorsCount}</p>
                <p className="mt-1 text-xs text-[#122B4A]/50">em processo de integração</p>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#122B4A]/60">Inativos / Arquivados</span>
                  <Clock className="h-5 w-5 text-slate-400" />
                </div>
                <p className="mt-3 text-4xl font-black text-[#0B1D36]">
                  {demoMetrics.inactiveCount + demoMetrics.archivedCount}
                </p>
                <p className="mt-1 text-xs text-[#122B4A]/50">histórico ou afastamento</p>
              </Card>
            </div>
          </section>

          {/* Bloco 2: BI Executivo (Fase 12) */}
          <section>
            <div className="mb-4">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                BI Executivo (Funil de Integração)
              </p>
              <h2 className="text-xl font-black text-[#0B1D36] mt-1">
                Retenção de Visitantes, Conversão Life &rarr; Discipulado e Engajamento Ministerial
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#122B4A]/60">Retenção de Visitantes</span>
                  <TrendingUp className="h-5 w-5 text-emerald-600" />
                </div>
                <p className="mt-3 text-4xl font-black text-[#0B1D36]">
                  {biMetrics.visitorRetentionRatePercent}%
                </p>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-emerald-600"
                    style={{ width: `${Math.min(100, Math.max(0, biMetrics.visitorRetentionRatePercent))}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {biMetrics.visitorsConvertedToMembers} convertidos • {biMetrics.visitorsInLifeCount} em Life
                </p>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#122B4A]/60">Life &rarr; Discipulado</span>
                  <Route className="h-5 w-5 text-[#9B7C39]" />
                </div>
                <p className="mt-3 text-4xl font-black text-[#0B1D36]">
                  {biMetrics.lifeToDiscipleshipConversionPercent}%
                </p>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#0B1D36]"
                    style={{ width: `${Math.min(100, Math.max(0, biMetrics.lifeToDiscipleshipConversionPercent))}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  participantes de Life com discipulador ativo
                </p>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#122B4A]/60">Engajamento Ministerial</span>
                  <CheckCircle2 className="h-5 w-5 text-[#122B4A]" />
                </div>
                <p className="mt-3 text-4xl font-black text-[#0B1D36]">
                  {biMetrics.ministryEngagementPercent}%
                </p>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-indigo-600"
                    style={{ width: `${Math.min(100, Math.max(0, biMetrics.ministryEngagementPercent))}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {biMetrics.activeVolunteersCount} voluntário(s) servindo ativamente
                </p>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#122B4A]/60">Conclusão de Passos</span>
                  <HeartHandshake className="h-5 w-5 text-emerald-600" />
                </div>
                <p className="mt-3 text-4xl font-black text-[#0B1D36]">
                  {stepsMetrics.completionRatePercent}%
                </p>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-amber-500"
                    style={{ width: `${Math.min(100, Math.max(0, stepsMetrics.completionRatePercent))}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {stepsMetrics.completed} concluídos • {discipleshipMetrics.disciplesWithMentorCount} em discipulado
                </p>
              </Card>
            </div>
          </section>

          {/* Bloco 3: Motor Determinístico Dons x Ministérios (Fase 13) */}
          <section>
            <div className="mb-4">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                Inteligência Ministerial Determinística
              </p>
              <h2 className="text-xl font-black text-[#0B1D36] mt-1 flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-[#9B7C39]" />
                Conexão Sugerida: Dons Concluídos &times; Ministérios Abertos
              </h2>
            </div>

            <Card className="p-6">
              {recommendations.length === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center">
                  Nenhuma sugestão pendente: todas as pessoas com Teste de Dons concluído já estão alocadas em ministérios ou ainda não há resultados cadastrados.
                </p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {recommendations.map((rec) => (
                    <div
                      key={rec.personId}
                      className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/pessoas/${rec.personId}`}
                            className="font-black text-sm text-[#0B1D36] hover:underline"
                          >
                            {rec.personName}
                          </Link>
                          <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-[#122B4A]">
                            {rec.currentStageName}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          Dons principais: <strong>{rec.topGifts.join(", ")}</strong> — {rec.rationale}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="rounded-xl bg-[#122B4A]/5 border border-slate-200 px-3 py-1.5 text-xs font-extrabold text-[#0B1D36]">
                          Sugerido: {rec.suggestedMinistryName}
                        </span>
                        <Link
                          href={`/pessoas/${rec.personId}`}
                          className="rounded-xl bg-[#122B4A] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#0B1D36]"
                        >
                          Ver Perfil
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </section>
        </main>
      </div>
    </AuthenticatedShell>
  );
}
