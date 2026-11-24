import { redirect } from "next/navigation";
import { CalendarDays } from "lucide-react";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScalesClient } from "@/components/scales/ScalesClient";
import type { ScaleWithAssignments } from "@/types/scale";

export const dynamic = "force-dynamic";

export default async function EscalasPage() {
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
    "ministry_leader",
    "leader",
  ].includes(context.role);

  if (!isAuthorized) {
    redirect("/acesso-negado");
  }

  const [availableChurches, ministriesRes, peopleRes] = await Promise.all([
    getEligibleChurches(supabase, context.authUserId),
    supabase
      .from("ministries")
      .select("id, name")
      .eq("church_id", context.churchId)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("people")
      .select("id, full_name")
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .order("full_name", { ascending: true }),
  ]);
  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";

  const ministries = (ministriesRes.data ?? []) as Array<{ id: string; name: string }>;
  const people = (peopleRes.data ?? []) as Array<{ id: string; full_name: string }>;
  const personMap = new Map(people.map((p) => [p.id, p.full_name]));
  const ministryMap = new Map(ministries.map((m) => [m.id, m.name]));

  let scales: ScaleWithAssignments[] = [];
  let isPersisted = false;

  try {
    const { data: scalesData, error } = await supabase
      .from("ministry_scales")
      .select("id, church_id, ministry_id, event_name, event_date, start_time, end_time, status, notes, created_at")
      .eq("church_id", context.churchId)
      .order("event_date", { ascending: true });

    if (!error && Array.isArray(scalesData)) {
      isPersisted = true;
      if (scalesData.length > 0) {
        const scaleIds = scalesData.map((s: any) => s.id);
        const { data: rawAssignments } = await supabase
          .from("scale_assignments")
          .select("id, scale_id, person_id, role_name, status, confirmation_status, substituted_by_person_id, confirmed_at, notes")
          .in("scale_id", scaleIds);

        const assignmentsByScale = new Map<string, any[]>();
        for (const a of rawAssignments ?? []) {
          const list = assignmentsByScale.get(a.scale_id) ?? [];
          list.push({
            id: a.id,
            scale_id: a.scale_id,
            person_id: a.person_id,
            person_name: personMap.get(a.person_id) ?? "Voluntário",
            role: a.role_name ?? "Voluntário",
            status: (a.confirmation_status ?? a.status ?? "pending") as any,
            confirmation_status: (a.confirmation_status ?? a.status ?? "pending") as any,
            substituted_by_person_id: a.substituted_by_person_id ?? null,
            confirmed_at: a.confirmed_at ?? null,
          });
          assignmentsByScale.set(a.scale_id, list);
        }

        scales = scalesData.map((s: any) => ({
          id: s.id,
          church_id: s.church_id,
          ministry_id: s.ministry_id,
          ministry_name: ministryMap.get(s.ministry_id) ?? "Ministério",
          title: s.event_name,
          date: s.event_date,
          start_time: s.start_time,
          end_time: s.end_time,
          status: s.status,
          notes: s.notes,
          created_at: s.created_at,
          assignments: assignmentsByScale.get(s.id) ?? [],
        }));
      }
    }
  } catch {
    scales = [];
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
          title="Escalas Ministeriais"
          subtitle="Organize cultos, funções de voluntários e confirmações de serviço."
          icon={<CalendarDays className="h-5 w-5" />}
          churchName={currentChurchName}
          role={context.role}
          badge="Voluntariado"
        />

        <main className="w-full px-4 py-6 lg:px-6">
          <ScalesClient
            scales={scales}
            ministries={ministries}
            people={people}
            isPersisted={isPersisted}
          />
        </main>
      </div>
    </AuthenticatedShell>
  );
}
