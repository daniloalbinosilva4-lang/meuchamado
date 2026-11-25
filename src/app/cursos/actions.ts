"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  enforceActionWriteBillingGuard,
  type BillingAccessStateRow,
} from "@/lib/billing/guard";
import { calculateStudentProgress } from "@/types/course";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CourseActionDeps = {
  supabaseClient?: any;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
};

const COURSE_MANAGERS = ["owner", "administrator", "pastor", "leader"];

function revalidateCourses(deps?: CourseActionDeps) {
  for (const p of ["/cursos", "/painel", "/pessoas"]) {
    if (deps?.revalidate) deps.revalidate(p);
    else {
      try {
        revalidatePath(p);
      } catch {
        // outside Next runtime
      }
    }
  }
}

export async function createCourseAction(
  input: {
    title: string;
    description?: string;
    workloadHours?: number;
    instructorPersonId?: string | null;
    targetRole?: string;
    moduleTitles?: string[];
  },
  deps?: CourseActionDeps,
) {
  const title = (input.title ?? "").trim();
  if (title.length < 2) {
    return { error: "Informe o título do curso ou trilha de formação." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const ctxRes = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase));
  if (!ctxRes.ok) {
    return { error: "Sessão inválida ou acesso negado." };
  }
  const { context } = ctxRes;
  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }
  if (!COURSE_MANAGERS.includes(context.role)) {
    return { error: "Permissão insuficiente para criar cursos." };
  }

  const instructorId =
    input.instructorPersonId && UUID_REGEX.test(input.instructorPersonId.trim())
      ? input.instructorPersonId.trim()
      : null;

  const { data: course, error } = await supabase
    .from("courses")
    .insert({
      church_id: context.churchId,
      title: title.slice(0, 140),
      description: (input.description ?? "").trim().slice(0, 1000) || null,
      workload_hours: Math.max(1, Math.min(500, Math.floor(Number(input.workloadHours) || 4))),
      instructor_person_id: instructorId,
      target_role: (input.targetRole ?? "leader").trim() || "leader",
      is_active: true,
    })
    .select("id")
    .single();

  if (error || !course?.id) {
    return { error: error?.message || "Não foi possível criar o curso." };
  }

  const modules = (input.moduleTitles ?? [])
    .map((m) => m.trim())
    .filter(Boolean);

  if (modules.length > 0) {
    await supabase.from("course_modules").insert(
      modules.map((modTitle, index) => ({
        course_id: course.id,
        title: modTitle.slice(0, 140),
        order_index: index + 1,
      })),
    );
  }

  revalidateCourses(deps);
  return { success: true, courseId: course.id as string };
}

export async function enrollInCourseAction(
  input: {
    courseId: string;
    personId: string;
    notes?: string;
  },
  deps?: CourseActionDeps,
) {
  if (!UUID_REGEX.test((input.courseId ?? "").trim())) {
    return { error: "Curso inválido." };
  }
  if (!UUID_REGEX.test((input.personId ?? "").trim())) {
    return { error: "Selecione uma pessoa válida." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const ctxRes = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase));
  if (!ctxRes.ok) {
    return { error: "Sessão inválida ou acesso negado." };
  }
  const { context } = ctxRes;
  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }
  if (!COURSE_MANAGERS.includes(context.role)) {
    return { error: "Permissão insuficiente para matricular alunos." };
  }

  const { data: course } = await supabase
    .from("courses")
    .select("id")
    .eq("id", input.courseId.trim())
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (!course) {
    return { error: "Curso não encontrado nesta igreja." };
  }

  const { data: person } = await supabase
    .from("people")
    .select("id")
    .eq("id", input.personId.trim())
    .eq("church_id", context.churchId)
    .neq("situation", "archived")
    .maybeSingle();

  if (!person) {
    return { error: "Pessoa não encontrada nesta igreja." };
  }

  const { error } = await supabase.from("course_enrollments").insert({
    course_id: course.id,
    person_id: person.id,
    status: "enrolled",
    completed_module_ids: [],
    progress_percent: 0,
    notes: (input.notes ?? "").trim().slice(0, 300) || null,
  });

  if (error) {
    if (error.code === "23505") {
      return { error: "Esta pessoa já está matriculada neste curso." };
    }
    return { error: error.message || "Erro ao matricular participante." };
  }

  revalidateCourses(deps);
  return { success: true };
}

export async function updateCourseProgressAction(
  input: {
    enrollmentId: string;
    completedModuleIds?: string[];
    markCompleted?: boolean;
  },
  deps?: CourseActionDeps,
) {
  if (!UUID_REGEX.test((input.enrollmentId ?? "").trim())) {
    return { error: "Matrícula inválida." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const ctxRes = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase));
  if (!ctxRes.ok) {
    return { error: "Sessão inválida ou acesso negado." };
  }
  const { context } = ctxRes;
  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }
  if (!COURSE_MANAGERS.includes(context.role)) {
    return { error: "Permissão insuficiente para atualizar progresso de curso." };
  }

  const { data: enrollment } = await supabase
    .from("course_enrollments")
    .select("id, course_id")
    .eq("id", input.enrollmentId.trim())
    .maybeSingle();

  if (!enrollment) {
    return { error: "Matrícula não encontrada." };
  }

  const { data: course } = await supabase
    .from("courses")
    .select("id")
    .eq("id", enrollment.course_id)
    .eq("church_id", context.churchId)
    .maybeSingle();

  if (!course) {
    return { error: "Curso não pertence à igreja ativa." };
  }

  const { data: modules } = await supabase
    .from("course_modules")
    .select("id")
    .eq("course_id", course.id);

  const validModuleIds = new Set((modules ?? []).map((m: any) => m.id as string));
  const completedIds = input.markCompleted
    ? Array.from(validModuleIds)
    : (input.completedModuleIds ?? []).filter((id) => validModuleIds.has(id));

  const progress =
    input.markCompleted
      ? 100
      : validModuleIds.size > 0
        ? calculateStudentProgress(completedIds.length, validModuleIds.size)
        : 0;

  const isCompleted = input.markCompleted || (validModuleIds.size > 0 && progress >= 100);
  const nextStatus = isCompleted
    ? "completed"
    : completedIds.length > 0
      ? "in_progress"
      : "enrolled";

  const { error } = await supabase
    .from("course_enrollments")
    .update({
      completed_module_ids: completedIds,
      progress_percent: progress,
      status: nextStatus,
      completed_at: isCompleted ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", enrollment.id);

  if (error) {
    return { error: error.message || "Erro ao registrar conclusão no curso." };
  }

  revalidateCourses(deps);
  return { success: true, progressPercent: progress, status: nextStatus };
}
