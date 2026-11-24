import { redirect } from "next/navigation";
import { BookOpen } from "lucide-react";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { CoursesClient } from "@/components/courses/CoursesClient";
import type { CourseModule, CourseWithEnrollments } from "@/types/course";

export const dynamic = "force-dynamic";

export default async function CursosPage() {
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
      .select("id, full_name")
      .eq("church_id", context.churchId)
      .neq("situation", "archived")
      .order("full_name", { ascending: true }),
  ]);
  const peopleData = peopleRes.data;
  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";

  const people = (peopleData ?? []) as Array<{ id: string; full_name: string }>;
  const personMap = new Map(people.map((p) => [p.id, p.full_name]));

  let courses: CourseWithEnrollments[] = [];
  let isPersisted = false;

  try {
    const { data, error } = await supabase
      .from("courses")
      .select("id, church_id, title, description, instructor_person_id, workload_hours, category, target_role, is_active, created_at")
      .eq("church_id", context.churchId)
      .order("title", { ascending: true });

    if (!error && Array.isArray(data)) {
      isPersisted = true;
      const courseIds = data.map((c: any) => c.id);

      const [modulesRes, enrollmentsRes] =
        courseIds.length > 0
          ? await Promise.all([
              supabase
                .from("course_modules")
                .select("id, course_id, title, order_index, description, created_at")
                .in("course_id", courseIds)
                .order("order_index", { ascending: true }),
              supabase
                .from("course_enrollments")
                .select("id, course_id, person_id, status, completed_module_ids, progress_percent, completed_at, grade, notes, created_at")
                .in("course_id", courseIds),
            ])
          : [{ data: [] }, { data: [] }];

      const modulesByCourse = new Map<string, CourseModule[]>();
      for (const m of (modulesRes.data ?? []) as CourseModule[]) {
        const list = modulesByCourse.get(m.course_id) ?? [];
        list.push(m);
        modulesByCourse.set(m.course_id, list);
      }

      const enrollmentsByCourse = new Map<string, any[]>();
      for (const e of enrollmentsRes.data ?? []) {
        const list = enrollmentsByCourse.get(e.course_id) ?? [];
        list.push({
          ...e,
          person_name: personMap.get(e.person_id) ?? "Participante",
        });
        enrollmentsByCourse.set(e.course_id, list);
      }

      courses = data.map((c: any) => ({
        ...c,
        instructor_name: c.instructor_person_id ? personMap.get(c.instructor_person_id) ?? null : null,
        modules: modulesByCourse.get(c.id) ?? [],
        enrollments: enrollmentsByCourse.get(c.id) ?? [],
      }));
    }
  } catch {
    courses = [];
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
          title="Cursos e Formação"
          subtitle="Trilhas formativas, módulos e acompanhamento de alunos."
          icon={<BookOpen className="h-5 w-5" />}
          churchName={currentChurchName}
          role={context.role}
          badge="Formação"
        />

        <main className="w-full px-4 py-6 lg:px-6">
          <CoursesClient
            courses={courses}
            people={people}
            isPersisted={isPersisted}
          />
        </main>
      </div>
    </AuthenticatedShell>
  );
}
