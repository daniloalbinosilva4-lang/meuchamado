import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, HeartHandshake } from "lucide-react";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { CaregiversClient } from "./CaregiversClient";
import type {
  CareAssignmentItem,
  CaregiverPersonOption,
  CaregiverProfileItem,
  CaregiverProfileStatus,
} from "@/types/caregiver";

export const dynamic = "force-dynamic";

interface CaregiverProfileDbRow {
  id: string;
  church_id: string;
  person_id: string;
  status: string;
  supervisor_person_id: string | null;
  training_notes: string | null;
  max_care_load: number;
  approved_at: string | null;
}

interface CareAssignmentDbRow {
  id: string;
  person_id: string;
  caregiver_profile_id: string;
  supervisor_person_id: string | null;
  status: string;
  started_at: string;
  handoff_notes: string | null;
}

interface PersonOperationalRow {
  id: string;
  full_name: string;
  preferred_name: string | null;
  phone: string | null;
  email: string | null;
  situation: string;
}

interface OperationalStepRow {
  person_id: string;
  title: string;
  due_at: string | null;
}

export default async function CuidadosPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado");
  }

  const { context } = contextResult;
  const isLeadership = ["owner", "administrator", "pastor", "leader"].includes(context.role);

  let profilesRows: CaregiverProfileDbRow[] = [];
  let assignmentRows: CareAssignmentDbRow[] = [];

  try {
    const [profilesRes, assignmentsRes] = await Promise.all([
      supabase
        .from("caregiver_profiles")
        .select("id, church_id, person_id, status, supervisor_person_id, training_notes, max_care_load, approved_at")
        .eq("church_id", context.churchId)
        .order("created_at", { ascending: false }),
      supabase
        .from("person_caregiver_assignments")
        .select("id, person_id, caregiver_profile_id, supervisor_person_id, status, started_at, handoff_notes")
        .eq("church_id", context.churchId)
        .eq("status", "active")
        .order("started_at", { ascending: false }),
    ]);

    profilesRows = (profilesRes.data ?? []) as unknown as CaregiverProfileDbRow[];
    assignmentRows = (assignmentsRes.data ?? []) as unknown as CareAssignmentDbRow[];
  } catch {
    profilesRows = [];
    assignmentRows = [];
  }

  const ownCaregiverProfile = context.personId
    ? profilesRows.find((p) => p.person_id === context.personId && p.status === "approved") ?? null
    : null;

  if (!isLeadership && !ownCaregiverProfile) {
    redirect("/acesso-negado");
  }

  // Isolamento estrito: se não é liderança, filtra exclusivamente vínculos ativos do próprio cuidador
  const scopedAssignments = isLeadership
    ? assignmentRows
    : assignmentRows.filter((a) => a.caregiver_profile_id === ownCaregiverProfile?.id);

  const myAssignmentRows = ownCaregiverProfile
    ? assignmentRows.filter((a) => a.caregiver_profile_id === ownCaregiverProfile.id)
    : [];

  // Coleta apenas os IDs de pessoas necessários (nunca notas confidenciais)
  const relevantPersonIds = new Set<string>();
  for (const a of scopedAssignments) {
    relevantPersonIds.add(a.person_id);
    if (a.supervisor_person_id) relevantPersonIds.add(a.supervisor_person_id);
  }
  for (const p of profilesRows) {
    relevantPersonIds.add(p.person_id);
    if (p.supervisor_person_id) relevantPersonIds.add(p.supervisor_person_id);
  }

  let peopleData: PersonOperationalRow[] = [];
  if (isLeadership) {
    const { data } = await supabase
      .from("people")
      .select("id, full_name, preferred_name, phone, email, situation")
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .order("full_name", { ascending: true });
    peopleData = (data ?? []) as unknown as PersonOperationalRow[];
  } else if (relevantPersonIds.size > 0) {
    const { data } = await supabase
      .from("people")
      .select("id, full_name, preferred_name, phone, email, situation")
      .eq("church_id", context.churchId)
      .in("id", [...relevantPersonIds]);
    peopleData = (data ?? []) as unknown as PersonOperationalRow[];
  }

  const peopleById = new Map<string, PersonOperationalRow>();
  for (const p of peopleData) {
    peopleById.set(p.id, p);
  }

  // Consulta apenas next_steps com visibilidade operacional ('person', 'leaders'), excluindo notas pastorais sigilosas
  const assignedPersonIds = [...new Set(scopedAssignments.map((a) => a.person_id))];
  const nextOpStepByPerson = new Map<string, OperationalStepRow>();

  if (assignedPersonIds.length > 0) {
    const { data: opSteps } = await supabase
      .from("next_steps")
      .select("person_id, title, due_at")
      .eq("church_id", context.churchId)
      .in("person_id", assignedPersonIds)
      .in("status", ["pending", "in_progress"])
      .in("visibility", ["person", "leaders"])
      .order("due_at", { ascending: true });

    for (const st of (opSteps ?? []) as unknown as OperationalStepRow[]) {
      if (!nextOpStepByPerson.has(st.person_id)) {
        nextOpStepByPerson.set(st.person_id, st);
      }
    }
  }

  const profileById = new Map<string, CaregiverProfileDbRow>();
  for (const cp of profilesRows) {
    profileById.set(cp.id, cp);
  }

  const activeLoadByProfileId = new Map<string, number>();
  for (const a of assignmentRows) {
    activeLoadByProfileId.set(
      a.caregiver_profile_id,
      (activeLoadByProfileId.get(a.caregiver_profile_id) ?? 0) + 1,
    );
  }

  function mapAssignment(row: CareAssignmentDbRow): CareAssignmentItem {
    const person = peopleById.get(row.person_id);
    const cp = profileById.get(row.caregiver_profile_id);
    const caregiverPerson = cp ? peopleById.get(cp.person_id) : undefined;
    const supervisorPerson = row.supervisor_person_id
      ? peopleById.get(row.supervisor_person_id)
      : undefined;
    const opStep = nextOpStepByPerson.get(row.person_id);

    return {
      assignmentId: row.id,
      personId: row.person_id,
      personName: person?.full_name ?? "Pessoa vinculada",
      preferredName: person?.preferred_name ?? null,
      phone: person?.phone ?? null,
      email: person?.email ?? null,
      situation: person?.situation ?? "visitor",
      caregiverProfileId: row.caregiver_profile_id,
      caregiverName: caregiverPerson?.full_name ?? "Cuidador",
      supervisorPersonId: row.supervisor_person_id,
      supervisorName: supervisorPerson?.full_name ?? null,
      startedAt: row.started_at,
      handoffNotes: row.handoff_notes,
      nextOperationalContactAt: opStep?.due_at ?? null,
      nextOperationalStepTitle: opStep?.title ?? null,
    };
  }

  const myAssignments = myAssignmentRows.map(mapAssignment);
  const allAssignments = isLeadership ? scopedAssignments.map(mapAssignment) : [];

  const caregiverProfiles: CaregiverProfileItem[] = isLeadership
    ? profilesRows.map((cp) => ({
        id: cp.id,
        churchId: cp.church_id,
        personId: cp.person_id,
        personName: peopleById.get(cp.person_id)?.full_name ?? "Pessoa",
        status: cp.status as CaregiverProfileStatus,
        supervisorPersonId: cp.supervisor_person_id,
        supervisorName: cp.supervisor_person_id
          ? peopleById.get(cp.supervisor_person_id)?.full_name ?? null
          : null,
        trainingNotes: cp.training_notes,
        maxCareLoad: cp.max_care_load,
        activeLoad: activeLoadByProfileId.get(cp.id) ?? 0,
        approvedAt: cp.approved_at,
      }))
    : [];

  const churchPeopleOptions: CaregiverPersonOption[] = isLeadership
    ? peopleData.map((p) => ({
        personId: p.id,
        fullName: p.full_name,
        situation: p.situation,
      }))
    : [];

  return (
    <AuthenticatedShell role={context.role} userName={context.displayName}>
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div>
            <Link
              href="/painel"
              className="flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              <ArrowLeft className="h-4 w-4" />
              Painel
            </Link>
            <h1 className="mt-1 flex items-center gap-2.5 text-xl font-black text-[#0B1D36]">
              <HeartHandshake className="h-6 w-6 text-[#9B7C39]" />
              Meus Cuidados e Cuidadores
            </h1>
          </div>
          <Link
            href="/central-pastoral"
            className="rounded-xl border border-[#122B4A]/15 bg-white px-3.5 py-2 text-xs font-bold text-[#122B4A] hover:bg-[#122B4A]/5 transition"
          >
            Central Pastoral
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <CaregiversClient
          isLeadership={isLeadership}
          hasCaregiverProfile={Boolean(ownCaregiverProfile)}
          myAssignments={myAssignments}
          allAssignments={allAssignments}
          caregiverProfiles={caregiverProfiles}
          churchPeopleOptions={churchPeopleOptions}
        />
      </div>
    </main>
    </AuthenticatedShell>
  );
}
