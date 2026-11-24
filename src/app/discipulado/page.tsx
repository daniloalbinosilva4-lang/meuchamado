import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, HeartHandshake, ShieldCheck, ArrowRight } from "lucide-react";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { loadEligibleDisciplerOptions } from "@/lib/discipleship/eligible-disciplers";
import { DiscipleshipClient } from "./DiscipleshipClient";
import {
  filterEventsByVisibilityRole,
  type DiscipleCardItem,
  type DisciplerOption,
  type DiscipleshipMeetingItem,
  type JourneyEventVisibility,
} from "@/types/discipleship";

export const dynamic = "force-dynamic";

interface JourneyDbRow {
  id: string;
  person_id: string;
  status: string;
  progress_percent: number | string;
  last_progress_at: string | null;
  responsible_person_id: string | null;
  current_milestone_id: string | null;
}

interface PersonDbRow {
  id: string;
  full_name: string;
  photo_url: string | null;
  situation: string;
}

interface MilestoneDbRow {
  id: string;
  display_name: string;
  position: number;
}

interface NextStepDbRow {
  id: string;
  person_id: string;
  status: string;
}

interface MembershipDbRow {
  id: string;
  person_id: string | null;
  role: string;
}

interface JourneyEventDbRow {
  id: string;
  person_id: string;
  title: string;
  description: string | null;
  occurred_at: string;
  visibility: string;
}

interface LifeDbRow {
  id: string;
  name: string;
  leader_person_id: string | null;
}

interface LifeMemberDbRow {
  life_id: string;
  person_id: string;
}

export default async function DiscipuladoPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado",
    );
  }

  const { context } = contextResult;
  const isAuthorized = [
    "owner",
    "administrator",
    "pastor",
    "leader",
    "discipler",
  ].includes(context.role);

  if (!isAuthorized) {
    redirect("/acesso-negado");
  }

  const canAssignDiscipler = ["owner", "administrator", "pastor", "leader"].includes(context.role);

  const [
    journeysRes,
    peopleRes,
    milestonesRes,
    nextStepsRes,
    membershipsRes,
    eventsRes,
  ] = await Promise.all([
    supabase
      .from("person_journeys")
      .select(`
        id,
        person_id,
        status,
        progress_percent,
        last_progress_at,
        responsible_person_id,
        current_milestone_id
      `)
      .eq("church_id", context.churchId)
      .order("progress_percent", { ascending: false }),

    supabase
      .from("people")
      .select("id, full_name, photo_url, situation")
      .eq("church_id", context.churchId)
      .neq("situation", "archived"),

    supabase
      .from("journey_milestones")
      .select("id, display_name, position")
      .order("position", { ascending: true }),

    supabase
      .from("next_steps")
      .select("id, person_id, status")
      .eq("church_id", context.churchId)
      .in("status", ["pending", "in_progress"]),

    supabase
      .from("church_memberships")
      .select("id, person_id, role")
      .eq("church_id", context.churchId)
      .eq("status", "active")
      .not("accepted_at", "is", null)
      .not("person_id", "is", null)
      .in("role", ["owner", "administrator", "pastor", "leader", "discipler", "cell_leader"]),

    supabase
      .from("journey_events")
      .select("id, person_id, title, description, occurred_at, visibility")
      .eq("church_id", context.churchId)
      .eq("origin", "discipleship")
      .eq("status", "valid")
      .order("occurred_at", { ascending: false }),
  ]);

  // Cruzamento opcional e seguro com lifes / life_members
  let lifeRows: LifeDbRow[] = [];
  let lifeMemberRows: LifeMemberDbRow[] = [];
  try {
    const lifesRes = await supabase
      .from("lifes")
      .select("id, name, leader_person_id")
      .eq("church_id", context.churchId)
      .eq("is_active", true);
    lifeRows = (lifesRes.data ?? []) as unknown as LifeDbRow[];

    const lifeIds = lifeRows.map((l) => l.id);
    if (lifeIds.length > 0) {
      const lmRes = await supabase
        .from("life_members")
        .select("life_id, person_id")
        .in("life_id", lifeIds);
      lifeMemberRows = (lmRes.data ?? []) as unknown as LifeMemberDbRow[];
    }
  } catch {
    lifeRows = [];
    lifeMemberRows = [];
  }

  const peopleMap = new Map<string, PersonDbRow>();
  for (const p of (peopleRes.data ?? []) as unknown as PersonDbRow[]) {
    peopleMap.set(p.id, p);
  }

  const milestonesMap = new Map<string, string>();
  for (const m of (milestonesRes.data ?? []) as unknown as MilestoneDbRow[]) {
    milestonesMap.set(m.id, m.display_name);
  }

  const nextStepsCountMap = new Map<string, number>();
  for (const ns of (nextStepsRes.data ?? []) as unknown as NextStepDbRow[]) {
    nextStepsCountMap.set(ns.person_id, (nextStepsCountMap.get(ns.person_id) ?? 0) + 1);
  }

  const rawMemberships = (membershipsRes.data ?? []) as unknown as MembershipDbRow[];
  const { options: disciplerOptions, optionByPersonId: disciplerByPersonId } =
    await loadEligibleDisciplerOptions(supabase, context.churchId, rawMemberships);

  const lifeById = new Map<string, LifeDbRow>();
  for (const l of lifeRows) {
    lifeById.set(l.id, l);
  }

  const lifeByPersonId = new Map<string, LifeDbRow>();
  for (const lm of lifeMemberRows) {
    if (!lifeByPersonId.has(lm.person_id)) {
      const l = lifeById.get(lm.life_id);
      if (l) lifeByPersonId.set(lm.person_id, l);
    }
  }

  // Segregação estrita de sigilo pastoral antes de enviar dados ao Client Component
  const rawEvents = (eventsRes.data ?? []) as unknown as JourneyEventDbRow[];
  const safeEvents = filterEventsByVisibilityRole(rawEvents, context.role);

  const meetingsByPerson = new Map<string, DiscipleshipMeetingItem[]>();
  for (const ev of safeEvents) {
    const list = meetingsByPerson.get(ev.person_id) ?? [];
    list.push({
      id: ev.id,
      personId: ev.person_id,
      title: ev.title,
      description: ev.description,
      occurredAt: ev.occurred_at,
      visibility: ev.visibility as JourneyEventVisibility,
    });
    meetingsByPerson.set(ev.person_id, list);
  }

  const items: DiscipleCardItem[] = [];
  for (const j of (journeysRes.data ?? []) as unknown as JourneyDbRow[]) {
    const person = peopleMap.get(j.person_id);
    if (!person) continue;

    // Se o usuário é apenas 'discipler', não vaza sequer a existência de outros discípulos para o client
    if (context.role === "discipler" && j.responsible_person_id !== context.personId) {
      continue;
    }

    const responsibleName = j.responsible_person_id
      ? peopleMap.get(j.responsible_person_id)?.full_name ?? "Líder Atribuído"
      : "Sem discipulador";

    const responsibleMembershipId = j.responsible_person_id
      ? disciplerByPersonId.get(j.responsible_person_id)?.membershipId ?? null
      : null;

    const milestoneName = j.current_milestone_id
      ? milestonesMap.get(j.current_milestone_id) ?? "Marco Inicial"
      : "Início da Jornada";

    const life = lifeByPersonId.get(j.person_id);
    const lifeLeaderName =
      life?.leader_person_id ? peopleMap.get(life.leader_person_id)?.full_name ?? null : null;

    items.push({
      journeyId: j.id,
      personId: j.person_id,
      fullName: person.full_name,
      photoUrl: person.photo_url ?? null,
      status: j.status,
      progressPercent: Number(j.progress_percent) || 0,
      currentMilestoneName: milestoneName,
      responsiblePersonId: j.responsible_person_id,
      responsibleMembershipId,
      responsibleName,
      lifeId: life?.id ?? null,
      lifeName: life?.name ?? null,
      lifeLeaderPersonId: life?.leader_person_id ?? null,
      lifeLeaderName,
      nextStepsCount: nextStepsCountMap.get(j.person_id) ?? 0,
      lastProgressAt: j.last_progress_at,
      recentMeetings: meetingsByPerson.get(j.person_id) ?? [],
    });
  }

  return (
    <AuthenticatedShell role={context.role} userName={context.displayName}>
      <div className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xl">
        <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4">
            <Link
              href="/painel"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#122B4A]/10 bg-white text-[#122B4A] transition hover:bg-[#122B4A]/5"
              title="Voltar ao Painel"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>

            <div>
              <div className="flex items-center gap-2">
                <HeartHandshake className="h-5 w-5 text-[#9B7C39]" />
                <h1 className="text-xl font-black text-[#0B1D36] sm:text-2xl">
                  Discipulado e Acompanhamento
                </h1>
              </div>
              <p className="text-xs font-semibold text-[#122B4A]/60">
                {context.displayName ?? "Igreja Local"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#122B4A]/15 bg-white px-3 py-1 text-xs font-bold text-[#122B4A]/70">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              {context.role}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                Cuidado Pastoral Intencional
              </p>
              <h2 className="text-lg font-black text-[#0B1D36] mt-1">
                Acompanhando o crescimento e a maturidade de cada discípulo
              </h2>
              <p className="text-sm text-[#122B4A]/70 mt-1 max-w-2xl">
                O discipulador acompanha encontros, próximos passos e marcos de fé dos seus discípulos. Notas confidenciais pastorais permanecem estritamente restritas aos pastores e owner da igreja.
              </p>
            </div>

            <Link
              href="/central-pastoral"
              className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#0B1D36] shrink-0"
            >
              Central Pastoral
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <DiscipleshipClient
          userRole={context.role}
          userPersonId={context.personId}
          canAssignDiscipler={canAssignDiscipler}
          items={items}
          disciplerOptions={disciplerOptions}
        />
      </main>
    </div>
    </AuthenticatedShell>
  );
}
