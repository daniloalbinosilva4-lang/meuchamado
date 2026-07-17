import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  ClipboardCheck,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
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
        .select("id", {
          count: "exact",
          head: true,
        })
        .eq("church_id", context.churchId)
        .eq("person_id", id)
        .in("status", ["pending", "in_progress"]),

      supabase
        .from("person_journeys")
        .select(
          "id, responsible_person_id, status, updated_at",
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

  const leaderPersonIds = Array.from(
    new Set(
      leaderMemberships.map(
        (membership) => membership.person_id,
      ),
    ),
  );

  let leaders: LeaderOption[] = [];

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
      (leaderPeopleData ?? []).map((leader) => [
        leader.id,
        leader,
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

    leaders = [...leaderMemberships]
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
        if (seenPeople.has(membership.person_id)) {
          return [];
        }

        const leader = leaderPeopleById.get(
          membership.person_id,
        );

        if (!leader) {
          return [];
        }

        seenPeople.add(membership.person_id);

        return [
          {
            personId: membership.person_id,
            name:
              leader.preferred_name?.trim() ||
              leader.full_name,
            role: membership.role,
          },
        ];
      });
  }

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

  const openStepsCount = openStepsResult.count ?? 0;

  const defaultTitle = hasGiftTest
    ? "Definir próximo passo após o Teste de Dons"
    : "Convidar para realizar o Teste de Dons";

  const defaultReason = hasGiftTest
    ? "A pessoa concluiu o Teste de Dons e precisa de uma ação ministerial coerente com sua jornada, seus dons e sua disponibilidade."
    : "O Teste de Dons pode apoiar a descoberta do chamado e ajudar na identificação de oportunidades de desenvolvimento e serviço.";

  return (
    <main className="min-h-screen bg-[#F6F2E9] text-[#122B4A]">
      <header className="border-b border-[#122B4A]/10 bg-[#FFFCF7]">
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

        {openStepsCount > 0 && (
          <section className="mt-8">
            <Card className="border-amber-200 bg-amber-50">
              <div className="flex items-start gap-3">
                <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />

                <div>
                  <h3 className="font-black text-amber-950">
                    Já existem ações abertas
                  </h3>

                  <p className="mt-1 text-sm leading-6 text-amber-900/75">
                    {person.full_name} possui{" "}
                    {openStepsCount}{" "}
                    {openStepsCount === 1
                      ? "próximo passo aberto"
                      : "próximos passos abertos"}
                    . Confirme se esta nova ação realmente é
                    necessária.
                  </p>
                </div>
              </div>
            </Card>
          </section>
        )}

        <section className="mt-8">
          <NextStepForm
            personId={person.id}
            personName={person.full_name}
            defaultTitle={defaultTitle}
            defaultReason={defaultReason}
            leaders={leaders}
            defaultResponsiblePersonId={
              defaultResponsiblePersonId
            }
          />
        </section>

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
                  “convidar para uma Life” ou “apresentar
                  ministérios” em vez de orientações vagas
                  como “acompanhar melhor”.
                </p>
              </div>
            </div>
          </Card>
        </section>
      </div>
    </main>
  );
}
