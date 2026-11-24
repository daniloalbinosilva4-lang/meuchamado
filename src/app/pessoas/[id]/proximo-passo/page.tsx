import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  ClipboardCheck,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  getChurchJourneyMilestones,
  getChurchSmallGroupTerm,
} from "@/lib/journey/church-journey-service";
import { loadEligibleResponsibleCandidates } from "@/lib/caregivers/eligible-responsibles";
import { NextStepForm } from "./NextStepForm";

type NewNextStepPageProps = {
  params: Promise<{
    id: string;
  }>;
};

type LeaderOption = {
  personId: string;
  name: string;
  role: string;
};

export default async function NewNextStepPage({
  params,
}: NewNextStepPageProps) {
  const { id } = await params;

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

  if (
    !["owner", "administrator", "pastor"].includes(
      context.role,
    )
  ) {
    notFound();
  }

  const { data: person, error: personError } = await supabase
    .from("people")
    .select("id, full_name, situation, church_id")
    .eq("id", id)
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (
    personError ||
    !person ||
    person.situation === "archived"
  ) {
    notFound();
  }

  const [
    eventTypesResult,
    openStepsResult,
    journeyResult,
    leaderMembershipsResult,
  ] = await Promise.all([
      supabase
        .from("journey_event_types")
        .select("id")
        .eq(
          "internal_key",
          "spiritual_gifts_test_completed",
        )
        .eq("is_active", true),

      supabase
        .from("next_steps")
        .select("id, title, due_at, responsible_person_id")
        .eq("church_id", context.churchId)
        .eq("person_id", id)
        .in("status", ["pending", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),

      supabase
        .from("person_journeys")
        .select(
          "id, journey_model_id, responsible_person_id, status, current_milestone_id, updated_at",
        )
        .eq("church_id", context.churchId)
        .eq("person_id", id)
        .in("status", [
          "not_started",
          "active",
          "paused",
        ])
        .order("updated_at", {
          ascending: false,
        })
        .limit(1)
        .maybeSingle(),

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

  const giftEventTypeIds = (
    eventTypesResult.data ?? []
  ).map((item) => item.id);

  let hasGiftTest = false;

  if (giftEventTypeIds.length > 0) {
    const { count } = await supabase
      .from("journey_events")
      .select("id", {
        count: "exact",
        head: true,
      })
      .eq("church_id", context.churchId)
      .eq("person_id", id)
      .eq("status", "valid")
      .in("event_type_id", giftEventTypeIds);

    hasGiftTest = (count ?? 0) > 0;
  }

  const leaderMemberships =
    (leaderMembershipsResult.data ?? []) as Array<{
      id: string;
      person_id: string;
      role: string;
    }>;

  const { candidates: responsibleCandidates } =
    await loadEligibleResponsibleCandidates(
      supabase,
      context.churchId,
      leaderMemberships,
    );

  const leaders: LeaderOption[] = responsibleCandidates.map((candidate) => ({
    personId: candidate.personId,
    name: candidate.fullName,
    role: candidate.role,
  }));

  const journeyResponsiblePersonId =
    journeyResult.data?.responsible_person_id ??
    null;

  const defaultResponsiblePersonId =
    leaders.some(
      (leader) =>
        leader.personId ===
        journeyResponsiblePersonId,
    )
      ? journeyResponsiblePersonId
      : null;

  const openStep = openStepsResult.data;

  // We need to fetch current milestone internal_key if a journey is active
  let currentMilestoneInternalKey: string | null = null;
  let hasBaptismMilestone = false;

  if (journeyResult.data?.journey_model_id) {
    const milestones = await getChurchJourneyMilestones(supabase, context.churchId, {
      modelId: journeyResult.data.journey_model_id,
      includeArchived: false,
    });

    if (milestones && milestones.length > 0) {
      const current = milestones.find((m) => m.id === journeyResult.data?.current_milestone_id);
      currentMilestoneInternalKey = current?.internal_key ?? null;
      hasBaptismMilestone = milestones.some((m) => m.internal_key === "baptism");
    }
  }

  const [
    smallGroupTerm,
    ministriesResult,
  ] = await Promise.all([
    getChurchSmallGroupTerm(supabase, context.churchId),
    supabase
      .from("ministry_memberships")
      .select("id", { count: "exact", head: true })
      .eq("person_id", id)
      .eq("church_id", context.churchId)
      .eq("status", "active"),
  ]);
  const hasMinistries = (ministriesResult.count ?? 0) > 0;

  let suggestedTemplateIds: string[] = [];

  if (!journeyResult.data) {
    // Quando não há jornada iniciada, sugerir ações pastorais avulsas (sem vínculo de marco)
    suggestedTemplateIds = ["pastoral_contact", "start_discipleship"];
  } else if (currentMilestoneInternalKey === "integration") {
    suggestedTemplateIds = ["invite_integration", "join_life"];
  } else if (currentMilestoneInternalKey === "community_life") {
    if (hasBaptismMilestone) {
      suggestedTemplateIds = ["baptism_followup", "spiritual_gifts_test"];
    } else {
      suggestedTemplateIds = ["spiritual_gifts_test", "ministry_conversation"];
    }
  } else if (!hasGiftTest) {
    suggestedTemplateIds = ["spiritual_gifts_test", "ministry_conversation"];
  } else if (hasGiftTest && !hasMinistries) {
    suggestedTemplateIds = ["ministry_conversation", "join_ministry"];
  } else {
    suggestedTemplateIds = ["pastoral_contact"];
  }

  return (
    <AuthenticatedShell role={context.role} userName={context.displayName}>
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-4xl items-center px-4 sm:px-6 lg:px-8">
          <div>
            <Link
              href={`/pessoas/${id}`}
              className="inline-flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar à Jornada
            </Link>

            <h1 className="mt-1 text-xl font-black text-[#0B1D36]">
              Novo Próximo Passo
            </h1>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <section>
          <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#9B7C39]">
            Cuidado e desenvolvimento
          </p>

          <h2 className="mt-3 text-4xl font-black tracking-tight text-[#0B1D36] sm:text-5xl">
            Transforme informação em ação.
          </h2>

          <p className="mt-4 max-w-2xl text-lg leading-8 text-[#122B4A]/65">
            Defina uma ação clara para ajudar{" "}
            {person.full_name} a avançar em sua jornada.
          </p>
        </section>

        {openStep ? (
          <section className="mt-8 space-y-6">
            <Card className="border-amber-200 bg-amber-50">
              <div className="flex items-start gap-3">
                <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div className="flex-1">
                  <h3 className="font-black text-amber-950">
                    Já existe uma próxima ação em andamento
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-amber-900/75">
                    Conclua ou cancele a ação atual antes de criar uma nova para {person.full_name}.
                  </p>

                  <div className="mt-4 rounded-xl bg-white border border-amber-200/50 p-4 space-y-3">
                    <div>
                      <span className="text-[10px] font-bold text-amber-900/50 uppercase tracking-wider block mb-1">Ação atual</span>
                      <span className="text-sm font-semibold text-amber-950">{openStep.title}</span>
                    </div>
                    {openStep.responsible_person_id && (
                      <div>
                        <span className="text-[10px] font-bold text-amber-900/50 uppercase tracking-wider block mb-1">Responsável</span>
                        <span className="text-sm font-semibold text-amber-950">
                          {leaders.find(l => l.personId === openStep.responsible_person_id)?.name ?? "Responsável atribuído"}
                        </span>
                      </div>
                    )}
                    {openStep.due_at && (
                      <div>
                        <span className="text-[10px] font-bold text-amber-900/50 uppercase tracking-wider block mb-1">Prazo</span>
                        <span className="text-sm font-semibold text-amber-950">
                          {new Date(openStep.due_at).toLocaleDateString("pt-BR")}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-6">
                    <Link
                      href={`/pessoas/${person.id}`}
                      className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-[#122B4A] px-6 font-bold text-white transition-all hover:bg-[#0B1D36] focus:outline-none focus:ring-2 focus:ring-[#122B4A]/20"
                    >
                      Voltar para o Perfil 360°
                    </Link>
                  </div>
                </div>
              </div>
            </Card>
          </section>
        ) : (
          <section className="mt-8">
            {!journeyResult.data && (
              <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 leading-relaxed">
                <span className="font-bold">Acompanhamento pastoral avulso:</span> Esta pessoa não possui uma Jornada Ministerial formal iniciada. Esta ação será registrada como acompanhamento na Linha do Tempo sem vínculo com marcos de desenvolvimento.
              </div>
            )}
            <NextStepForm
              personId={person.id}
              personName={person.full_name}
              suggestedTemplateIds={suggestedTemplateIds}
              leaders={leaders}
              defaultResponsiblePersonId={
                defaultResponsiblePersonId
              }
              smallGroupTerm={smallGroupTerm}
            />
          </section>
        )}

        <section className="mt-8">
          <Card variant="highlight">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                <ClipboardCheck className="h-6 w-6" />
              </div>

              <div>
                <h2 className="text-xl font-black text-[#0B1D36]">
                  Uma ação deve ser simples e verificável.
                </h2>

                <p className="mt-2 text-sm leading-6 text-[#122B4A]/65">
                  Prefira ações como “realizar contato”,
                  “convidar para {smallGroupTerm}” ou “apresentar
                  ministérios” em vez de orientações vagas
                  como “acompanhar melhor”.
                </p>
              </div>
            </div>
          </Card>
        </section>
      </div>
    </main>
    </AuthenticatedShell>
  );
}
