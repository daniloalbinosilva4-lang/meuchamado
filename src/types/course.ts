/**
 * Contratos tipados para o módulo de Cursos e Formação de Líderes.
 * Meu Chamado - Desenvolvimento Ministerial
 */

export type CourseEnrollmentStatus =
  | "enrolled"
  | "in_progress"
  | "completed"
  | "dropped";

export interface Course {
  id: string;
  church_id: string;
  title: string;
  description?: string | null;
  instructor_person_id?: string | null;
  instructor_name?: string | null;
  workload_hours: number;
  category?: string | null;
  target_role?: string | null;
  is_active: boolean;
  modules_count?: number;
  created_at: string;
  updated_at?: string;
}

export interface CourseModule {
  id: string;
  course_id: string;
  title: string;
  order_index: number;
  description?: string | null;
  created_at: string;
}

export interface CourseEnrollment {
  id: string;
  course_id: string;
  person_id: string;
  person_name?: string;
  status: CourseEnrollmentStatus;
  completed_module_ids?: string[];
  progress_percent?: number;
  completed_at?: string | null;
  grade?: number | null;
  notes?: string | null;
  created_at: string;
}

export interface CourseWithEnrollments extends Course {
  modules?: CourseModule[];
  enrollments: CourseEnrollment[];
}

/**
 * Calcula o percentual de conclusão do aluno em um curso baseado no número de módulos.
 */
export function calculateStudentProgress(
  completedModulesCount: number,
  totalModulesCount: number
): number {
  if (totalModulesCount <= 0) return 0;
  const clamped = Math.max(0, Math.min(completedModulesCount, totalModulesCount));
  return Math.round((clamped / totalModulesCount) * 100);
}
