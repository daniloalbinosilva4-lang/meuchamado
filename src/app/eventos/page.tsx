import { redirect } from "next/navigation";
import { Calendar } from "lucide-react";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { EventsClient } from "@/components/events/EventsClient";
import type { ChurchEvent, EventRegistration } from "@/types/event";

export const dynamic = "force-dynamic";

export default async function EventosPage() {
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
  ].includes(context.role);

  if (!isAuthorized) {
    redirect("/acesso-negado");
  }

  const [availableChurches, peopleRes] = await Promise.all([
    getEligibleChurches(supabase, context.authUserId),
    supabase
      .from("people")
      .select("id, full_name, phone, email")
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .order("full_name", { ascending: true }),
  ]);
  const peopleData = peopleRes.data;
  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";

  const people = (peopleData ?? []) as Array<{
    id: string;
    full_name: string;
    phone?: string | null;
    email?: string | null;
  }>;

  let events: ChurchEvent[] = [];
  let isPersisted = false;
  const registrationsByEvent: Record<string, EventRegistration[]> = {};

  try {
    const { data, error } = await supabase
      .from("events")
      .select("id, church_id, title, description, event_date, start_time, end_time, location, max_capacity, event_type, allows_visitor_checkin, requires_registration, is_published, created_at")
      .eq("church_id", context.churchId)
      .order("event_date", { ascending: true });

    if (!error) {
      isPersisted = true;
      if (Array.isArray(data)) {
        events = data as ChurchEvent[];
        if (events.length > 0) {
          const eventIds = events.map((e) => e.id);
          const { data: regData, error: regError } = await supabase
            .from("event_registrations")
            .select("id, event_id, person_id, full_name, email, phone, is_visitor, is_child, guardian_name, status, checked_in_at, created_at")
            .in("event_id", eventIds)
            .order("created_at", { ascending: true });

          if (!regError && Array.isArray(regData)) {
            for (const reg of regData as EventRegistration[]) {
              if (!registrationsByEvent[reg.event_id]) {
                registrationsByEvent[reg.event_id] = [];
              }
              registrationsByEvent[reg.event_id].push(reg);
            }
          }
        }
      }
    }
  } catch {
    events = [];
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
          title="Eventos e Inscrições"
          subtitle="Agenda da igreja, inscrições abertas e check-in de participantes."
          icon={<Calendar className="h-5 w-5" />}
          churchName={currentChurchName}
          role={context.role}
          badge="Agenda & Check-in"
        />

        <main className="w-full px-4 py-6 lg:px-6">
          <EventsClient
            events={events}
            registrationsByEvent={registrationsByEvent}
            people={people}
            isPersisted={isPersisted}
          />
        </main>
      </div>
    </AuthenticatedShell>
  );
}
