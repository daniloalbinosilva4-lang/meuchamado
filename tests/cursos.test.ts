import test from "node:test";
import assert from "node:assert";
import {
  calculateStudentProgress,
  type Course,
  type CourseEnrollment,
} from "../src/types/course";

test("Cursos: 1. Calcula progresso do aluno com base nos módulos concluídos", () => {
  assert.strictEqual(calculateStudentProgress(0, 4), 0);
  assert.strictEqual(calculateStudentProgress(2, 4), 50);
  assert.strictEqual(calculateStudentProgress(4, 4), 100);
});

test("Cursos: 2. Trata casos limite de divisão por zero ou contagem negativa", () => {
  assert.strictEqual(calculateStudentProgress(0, 0), 0);
  assert.strictEqual(calculateStudentProgress(-1, 5), 0);
  assert.strictEqual(calculateStudentProgress(10, 5), 100);
});

test("Cursos: 3. Suporta status de matrícula e notas de conclusão", () => {
  const enrollment: CourseEnrollment = {
    id: "enr-1",
    course_id: "course-1",
    person_id: "person-1",
    person_name: "Daniela Ramos",
    status: "completed",
    completed_at: "2026-10-15T20:00:00Z",
    grade: 9.5,
    created_at: "2026-09-01T00:00:00Z",
  };

  assert.strictEqual(enrollment.status, "completed");
  assert.strictEqual(enrollment.grade, 9.5);
  assert.ok(enrollment.completed_at);
});

test("Cursos: 4. Valida carga horária e instrutor do curso", () => {
  const course: Course = {
    id: "c-1",
    church_id: "church-1",
    title: "Fundamentos da Fé e Batismo",
    instructor_name: "Pr. Marcos",
    workload_hours: 8,
    is_active: true,
    created_at: "2026-10-01",
  };

  assert.strictEqual(course.workload_hours, 8);
  assert.strictEqual(course.is_active, true);
  assert.strictEqual(course.instructor_name, "Pr. Marcos");
});

test("Cursos: 5. createCourseAction e updateCourseProgressAction calculam progresso de formação", async () => {
  const { createCourseAction, updateCourseProgressAction } = await import(
    "../src/app/cursos/actions"
  );

  const courseId = "11111111-1111-4111-8111-111111111111";
  const enrollmentId = "22222222-2222-4222-8222-222222222222";
  const mod1 = "33333333-3333-4333-8333-333333333331";
  const mod2 = "33333333-3333-4333-8333-333333333332";

  const mockSupabase: any = {
    from: (table: string) => ({
      select: () => mockSupabase.from(table),
      eq: () => {
        if (table === "course_modules") {
          return Promise.resolve({ data: [{ id: mod1 }, { id: mod2 }], error: null });
        }
        return mockSupabase.from(table);
      },
      maybeSingle: async () => {
        if (table === "course_enrollments") return { data: { id: enrollmentId, course_id: courseId }, error: null };
        return { data: { id: courseId }, error: null };
      },
      insert: (payload: any) =>
        Array.isArray(payload)
          ? Promise.resolve({ error: null })
          : { select: () => ({ single: async () => ({ data: { id: courseId }, error: null }) }) },
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  };

  const deps: any = {
    supabaseClient: mockSupabase,
    contextResult: {
      ok: true,
      context: { churchId: "church-1", userId: "u-1", role: "pastor", displayName: "Pastor" },
    },
    revalidate: () => {},
  };

  const resCourse = await createCourseAction(
    { title: "Formação de Cuidadores", workloadHours: 6, moduleTitles: ["Aula 1", "Aula 2"] },
    deps,
  );
  assert.strictEqual(resCourse.success, true);

  const resHalf = await updateCourseProgressAction(
    { enrollmentId, completedModuleIds: [mod1] },
    deps,
  );
  assert.strictEqual(resHalf.success, true);
  assert.strictEqual(resHalf.progressPercent, 50);
  assert.strictEqual(resHalf.status, "in_progress");

  const resDone = await updateCourseProgressAction(
    { enrollmentId, markCompleted: true },
    deps,
  );
  assert.strictEqual(resDone.progressPercent, 100);
  assert.strictEqual(resDone.status, "completed");
});
