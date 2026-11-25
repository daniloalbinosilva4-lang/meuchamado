import { redirect, notFound } from "next/navigation";
import {
  HeartHandshake,
  Calendar,
  Clock,
  MapPin,
  Shield,
  Crown,
} from "lucide-react";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { getSmallGroupTerms } from "@/lib/small-group-term";
import {
  LifeMembersManagement,
  type LifeMemberItem,
  type AvailablePersonItem,
} from "@/components/lifes/LifeMembersManagement";
import { LifeMeetingsAndMultiplication } from "@/components/lifes/LifeMeetingsAndMultiplication";
import type { LifeMeetingRecord } from "@/types/life";

export const dynamic = "force-dynamic";

type LifeDetailPageProps = {
  params: Promise<{ id: string }>;
};

const weekdayLabels: Record<string, string> = {
  domingo: "Domingo",
  segunda: "Segunda-feira",
  terca: "Terça-feira",
  quarta: "Quarta-feira",
  quinta: "Quinta-feira",
  sexta: "Sexta-feira",
  sabado: "Sábado",
};

export default async function LifeDetailPage({ params }: LifeDetailPageProps) {
  const { id } = await params;

  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado"
    );
  }

  const { context } = contextResult;

  // 1. Busca paralela de grupo, igrejas elegíveis e nomenclatura
  const [modernLifeRes, availableChurches, churchRes] = await Promise.all([
    supabase
      .from("lifes")
      .select(
        "id, church_id, name, leader_person_id, secondary_leader_person_id, co_leader_person_id, host_name, address, neighborhood, meeting_day, meeting_time, is_active, created_at"
      )
      .eq("id", id)
      .eq("church_id", context.churchId)
      .maybeSingle(),
    getEligibleChurches(supabase, context.authUserId),
    supabase
      .from("churches")
      .select("small_group_term")
      .eq("id", context.churchId)
      .maybeSingle(),
  ]);

  let life: any = modernLifeRes.data;
  let lifeError = modernLifeRes.error;
  if (lifeError && lifeError.message?.includes("secondary_leader_person_id")) {
    const legacyLifeRes = await supabase
      .from("lifes")
      .select(
        "id, church_id, name, leader_person_id, co_leader_person_id, host_name, address, neighborhood, meeting_day, meeting_time, is_active, created_at"
      )
      .eq("id", id)
      .eq("church_id", context.churchId)
      .maybeSingle();
    life = legacyLifeRes.data;
    lifeError = legacyLifeRes.error;
  }

  if (lifeError || !life) {
    notFound();
  }

  // 2. Validação RBAC:
  // Owners, Admins e Pastores gerenciam todos os grupos e podem definir a liderança.
  // Líderes gerenciam apenas se forem 1º líder, 2º líder ou auxiliar deste grupo específico.
  const isPrivileged = ["owner", "administrator", "pastor"].includes(context.role);
  let isAuthorized = isPrivileged;

  if (!isAuthorized && context.role === "leader") {
    isAuthorized =
      Boolean(life.leader_person_id && life.leader_person_id === context.personId) ||
      Boolean(
        life.secondary_leader_person_id &&
          life.secondary_leader_person_id === context.personId
      ) ||
      Boolean(life.co_leader_person_id && life.co_leader_person_id === context.personId);
  }

  if (!isAuthorized) {
    redirect("/acesso-negado");
  }

  const canManageLeader = isPrivileged;
  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";
  const smallGroupTermRaw = churchRes.data?.small_group_term ?? null;
  const smallGroupTerms = getSmallGroupTerms(smallGroupTermRaw);

  // 3. Busca líderes e pessoas vinculadas ao grupo
  const personIdsToFetch = [
    life.leader_person_id,
    life.secondary_leader_person_id,
    life.co_leader_person_id,
  ].filter(Boolean) as string[];

  const [leadersRes, membersRes, availablePeopleRes] = await Promise.all([
    personIdsToFetch.length > 0
      ? supabase
          .from("people")
          .select("id, full_name")
          .in("id", personIdsToFetch)
      : Promise.resolve({ data: [] }),
    supabase
      .from("life_members")
      .select("id, person_id, role, joined_at")
      .eq("life_id", id)
      .order("joined_at", { ascending: true }),
    supabase
      .from("people")
      .select("id, full_name, phone, email, photo_url")
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .order("full_name", { ascending: true }),
  ]);

  const leaderMap = new Map((leadersRes.data ?? []).map((p: any) => [p.id, p.full_name]));
  const leaderInfo = life.leader_person_id
    ? {
        id: life.leader_person_id,
        name: leaderMap.get(life.leader_person_id) ?? "Líder",
      }
    : null;

  const secondaryLeaderInfo = life.secondary_leader_person_id
    ? {
        id: life.secondary_leader_person_id,
        name: leaderMap.get(life.secondary_leader_person_id) ?? "2º Líder",
      }
    : null;

  const coLeaderInfo = life.co_leader_person_id
    ? {
        id: life.co_leader_person_id,
        name: leaderMap.get(life.co_leader_person_id) ?? "Auxiliar",
      }
    : null;

  const rawMembers = membersRes.data ?? [];
  const memberPersonIds = rawMembers.map((m: any) => m.person_id);

  // Busca dados de pessoas para os membros
  let memberPeopleMap = new Map<string, any>();
  if (memberPersonIds.length > 0) {
    const { data: memberPeopleData } = await supabase
      .from("people")
      .select("id, full_name, phone, email, photo_url")
      .in("id", memberPersonIds);

    memberPeopleMap = new Map((memberPeopleData ?? []).map((p: any) => [p.id, p]));
  }

  const initialMembers: LifeMemberItem[] = rawMembers.map((m: any) => {
    const person = memberPeopleMap.get(m.person_id);
    return {
      id: m.id,
      person_id: m.person_id,
      role: m.role || "member",
      joined_at: m.joined_at,
      full_name: person?.full_name ?? "Participante",
      phone: person?.phone ?? null,
      email: person?.email ?? null,
      photo_url: person?.photo_url ?? null,
    };
  });

  const availablePeople: AvailablePersonItem[] = (availablePeopleRes.data ?? []).map(
    (p: any) => ({
      id: p.id,
      full_name: p.full_name,
      phone: p.phone,
      email: p.email,
      photo_url: p.photo_url,
    })
  );

  let initialMeetings: LifeMeetingRecord[] = [];
  let derivedLifes: Array<{ id: string; name: string; multiplied_at?: string | null }> = [];

  try {
    const [meetingsRes, attendancesRes, childrenRes] = await Promise.all([
      supabase
        .from("life_meetings")
        .select("id, church_id, life_id, meeting_date, topic, notes, visitors_count, created_at")
        .eq("church_id", context.churchId)
        .eq("life_id", id)
        .order("meeting_date", { ascending: false })
        .limit(30),
      supabase
        .from("life_meeting_attendances")
        .select("id, church_id, meeting_id, person_id, present, notes")
        .eq("church_id", context.churchId),
      supabase
        .from("lifes")
        .select("id, name, multiplied_at")
        .eq("church_id", context.churchId)
        .eq("parent_life_id", id)
        .order("created_at", { ascending: false }),
    ]);

    if (!childrenRes.error && Array.isArray(childrenRes.data)) {
      derivedLifes = childrenRes.data;
    }

    if (!meetingsRes.error && Array.isArray(meetingsRes.data)) {
      const attByMeeting = new Map<string, any[]>();
      if (!attendancesRes.error && Array.isArray(attendancesRes.data)) {
        for (const row of attendancesRes.data) {
          const list = attByMeeting.get(row.meeting_id) ?? [];
          list.push(row);
          attByMeeting.set(row.meeting_id, list);
        }
      }

      initialMeetings = meetingsRes.data.map((m: any) => {
        const rows = attByMeeting.get(m.id) ?? [];
        const presentCount = rows.filter((r) => Boolean(r.present)).length;
        const absentCount = rows.filter((r) => !r.present).length;
        return {
          id: m.id,
          church_id: m.church_id,
          life_id: m.life_id,
          meeting_date: m.meeting_date,
          topic: m.topic,
          notes: m.notes ?? null,
          visitors_count: Number(m.visitors_count ?? 0),
          created_at: m.created_at,
          present_count: presentCount,
          absent_count: absentCount,
          attendances: rows,
        };
      });
    }
  } catch {
    initialMeetings = [];
    derivedLifes = [];
  }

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
          title={life.name}
          subtitle={`${smallGroupTerms.singular} · Gestão de participantes, presença e multiplicação`}
          icon={<HeartHandshake className="h-5 w-5" />}
          backHref="/lifes"
          backLabel={`Voltar para ${smallGroupTerms.plural}`}
          churchName={currentChurchName}
          role={context.role}
          badge={life.is_active ? "Ativo" : "Inativo"}
        />

      {/* CONTEÚDO PRINCIPAL */}
      <main className="w-full px-4 py-6 lg:px-6 space-y-6">
        {/* CARTÃO RESUMO DE DETALHES DO GRUPO */}
        <div className="rounded-2xl bg-white border border-[#122B4A]/10 p-6 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 text-xs font-semibold text-[#122B4A]/80">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#122B4A]/5 text-[#8B7139]">
                <Calendar className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] text-[#122B4A]/50 uppercase tracking-wider font-bold">
                  Dia de Encontro
                </p>
                <p className="text-sm font-bold text-[#0B1D36]">
                  {weekdayLabels[life.meeting_day] || life.meeting_day || "Não informado"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#122B4A]/5 text-[#8B7139]">
                <Clock className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] text-[#122B4A]/50 uppercase tracking-wider font-bold">
                  Horário
                </p>
                <p className="text-sm font-bold text-[#0B1D36]">
                  {life.meeting_time || "Não informado"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#122B4A]/5 text-[#8B7139]">
                <MapPin className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] text-[#122B4A]/50 uppercase tracking-wider font-bold">
                  Bairro / Local
                </p>
                <p className="text-sm font-bold text-[#0B1D36]">
                  {life.neighborhood || life.address || "Local não informado"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <Crown className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] text-amber-800/60 uppercase tracking-wider font-bold">
                  Líder Principal
                </p>
                <p className="text-sm font-bold text-[#0B1D36]">
                  {leaderInfo?.name || "Sem líder definido"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <Crown className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] text-amber-800/60 uppercase tracking-wider font-bold">
                  2º Líder (Casal)
                </p>
                <p className="text-sm font-bold text-[#0B1D36]">
                  {secondaryLeaderInfo?.name || "Opcional / Não definido"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <Shield className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] text-blue-800/60 uppercase tracking-wider font-bold">
                  Auxiliar
                </p>
                <p className="text-sm font-bold text-[#0B1D36]">
                  {coLeaderInfo?.name || "Sem auxiliar definido"}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* GESTÃO DE PARTICIPANTES E LIDERANÇA */}
        <LifeMembersManagement
          lifeId={life.id}
          lifeName={life.name}
          leader={leaderInfo}
          secondaryLeader={secondaryLeaderInfo}
          coLeader={coLeaderInfo}
          initialMembers={initialMembers}
          availablePeople={availablePeople}
          smallGroupTerm={smallGroupTerms}
          canManage={isAuthorized}
          canManageLeader={canManageLeader}
        />

        {/* ENCONTROS, PRESENÇA & MULTIPLICAÇÃO */}
        <LifeMeetingsAndMultiplication
          lifeId={life.id}
          lifeName={life.name}
          defaultNeighborhood={life.neighborhood}
          defaultMeetingDay={life.meeting_day}
          defaultMeetingTime={life.meeting_time}
          members={initialMembers}
          availablePeople={availablePeople}
          initialMeetings={initialMeetings}
          derivedLifes={derivedLifes}
          canManage={isAuthorized}
          smallGroupSingular={smallGroupTerms.singular}
        />
      </main>
    </div>
    </AuthenticatedShell>
  );
}
