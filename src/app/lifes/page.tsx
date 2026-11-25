import { redirect } from "next/navigation";
import { HeartHandshake } from "lucide-react";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { LifeList } from "@/components/lifes/LifeList";
import { LifeForm } from "@/components/lifes/LifeForm";
import { getSmallGroupTerms } from "@/lib/small-group-term";
import type { LifeWithSummary } from "@/types/life";

export const dynamic = "force-dynamic";

export default async function LifesPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado"
    );
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor", "leader"].includes(
    context.role
  );
  if (!isAuthorized) {
    redirect("/acesso-negado");
  }

  // Busca paralela de igrejas elegíveis, nomenclatura e lista de pequenos grupos
  const [availableChurches, churchRes, modernLifesRes] = await Promise.all([
    getEligibleChurches(supabase, context.authUserId),
    supabase
      .from("churches")
      .select("small_group_term")
      .eq("id", context.churchId)
      .maybeSingle(),
    supabase
      .from("lifes")
      .select("id, church_id, name, leader_person_id, secondary_leader_person_id, neighborhood, meeting_day, meeting_time, is_active, created_at")
      .eq("church_id", context.churchId)
      .order("name", { ascending: true }),
  ]);

  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";
  const smallGroupTermRaw = churchRes.data?.small_group_term ?? null;
  const smallGroupTerms = getSmallGroupTerms(smallGroupTermRaw);

  let lifes: LifeWithSummary[] = [];
  let isPersisted = false;

  try {
    let rawLifes = modernLifesRes.data as any[] | null;
    let error = modernLifesRes.error;

    if (error && error.message?.includes("secondary_leader_person_id")) {
      const legacyLifesRes = await supabase
        .from("lifes")
        .select("id, church_id, name, leader_person_id, neighborhood, meeting_day, meeting_time, is_active, created_at")
        .eq("church_id", context.churchId)
        .order("name", { ascending: true });
      rawLifes = legacyLifesRes.data as any[] | null;
      error = legacyLifesRes.error;
    }

    if (!error && Array.isArray(rawLifes)) {
      isPersisted = true;
      if (rawLifes.length > 0) {
        const leaderIds = Array.from(
          new Set(
            rawLifes
              .flatMap((l: any) => [l.leader_person_id, l.secondary_leader_person_id])
              .filter(Boolean),
          ),
        );
        const lifeIds = rawLifes.map((l: any) => l.id);

        const [leadersRes, membersRes] = await Promise.all([
          leaderIds.length > 0
            ? supabase.from("people").select("id, full_name").in("id", leaderIds)
            : Promise.resolve({ data: [] }),
          supabase.from("life_members").select("life_id").in("life_id", lifeIds),
        ]);

        const leaderMap = new Map((leadersRes.data ?? []).map((p: any) => [p.id, p.full_name]));
        const countMap = new Map<string, number>();
        for (const m of (membersRes.data ?? [])) {
          countMap.set(m.life_id, (countMap.get(m.life_id) ?? 0) + 1);
        }

        lifes = rawLifes.map((item: any) => ({
          ...item,
          weekday: (item.meeting_day || "quarta") as any,
          leader_name: leaderMap.get(item.leader_person_id) ?? "Líder do Grupo",
          secondary_leader_name: item.secondary_leader_person_id
            ? leaderMap.get(item.secondary_leader_person_id) ?? null
            : null,
          participants_count: countMap.get(item.id) ?? 0,
        })) as LifeWithSummary[];
      }
    }
  } catch {
    lifes = [];
    isPersisted = false;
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
          title={smallGroupTerms.plural}
          subtitle="Gestão de pequenos grupos, liderança, encontros e acompanhamento comunitário."
          icon={<HeartHandshake className="h-5 w-5" />}
          churchName={currentChurchName}
          role={context.role}
          badge="Cuidado & Comunidade"
        />

        <main className="w-full px-4 py-6 lg:px-6 space-y-6">
          <LifeForm smallGroupTerm={smallGroupTerms} />
          <LifeList lifes={lifes} smallGroupTerm={smallGroupTerms} isPersisted={isPersisted} />
        </main>
      </div>
    </AuthenticatedShell>
  );
}
