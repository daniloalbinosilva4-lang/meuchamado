/**
 * Contratos tipados propostos para o futuro módulo de Escalas Ministeriais.
 * 
 * NOTA DE HOMOLOGAÇÃO:
 * Este módulo não possui persistência no banco remoto atualmente.
 * Conforme as regras do projeto, nenhuma migração SQL deve ser executada sem aprovação humana.
 * Estes contratos, algoritmos de conflito e componentes representam a arquitetura local
 * pronta para integração assim que a tabela 'ministry_scales' for criada.
 */

export type ScaleStatus = "draft" | "published" | "cancelled";
export type AssignmentStatus = "confirmed" | "declined" | "pending" | "substituted";

export interface MinistryScale {
  id: string;
  church_id: string;
  ministry_id: string;
  ministry_name?: string;
  title: string;
  date: string; // YYYY-MM-DD
  start_time: string; // HH:mm
  end_time?: string | null;
  status: ScaleStatus;
  notes?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface ScaleAssignment {
  id: string;
  scale_id: string;
  person_id: string;
  person_name?: string;
  role: string;
  status: AssignmentStatus;
  confirmation_status?: AssignmentStatus;
  substituted_by_person_id?: string | null;
  substituted_by_name?: string | null;
  confirmed_at?: string | null;
  declined_reason?: string | null;
  notified_at?: string | null;
}

export interface ScaleWithAssignments extends MinistryScale {
  assignments: ScaleAssignment[];
}

export interface ScheduleConflict {
  person_id: string;
  person_name: string;
  date: string;
  scales: Array<{
    scale_id: string;
    ministry_name: string;
    start_time: string;
    end_time?: string | null;
  }>;
}

/**
 * Detecta se uma pessoa está escalada em mais de um ministério no mesmo horário ou data.
 */
export function detectScheduleConflicts(scales: ScaleWithAssignments[]): ScheduleConflict[] {
  const assignmentsByPersonDate = new Map<
    string,
    Array<{
      scale: MinistryScale;
      assignment: ScaleAssignment;
    }>
  >();

  for (const scale of scales) {
    if (scale.status === "cancelled") continue;

    for (const assignment of scale.assignments) {
      const effectiveStatus = assignment.confirmation_status ?? assignment.status;
      if (effectiveStatus === "declined" || effectiveStatus === "substituted") continue;

      const key = `${assignment.person_id}_${scale.date}`;
      const existing = assignmentsByPersonDate.get(key) ?? [];
      existing.push({ scale, assignment });
      assignmentsByPersonDate.set(key, existing);
    }
  }

  const conflicts: ScheduleConflict[] = [];

  for (const [key, list] of assignmentsByPersonDate.entries()) {
    if (list.length > 1) {
      const [personId, date] = key.split("_");
      const personName = list[0]?.assignment.person_name ?? "Voluntário";

      conflicts.push({
        person_id: personId!,
        person_name: personName,
        date: date!,
        scales: list.map((item) => ({
          scale_id: item.scale.id,
          ministry_name: item.scale.ministry_name ?? "Ministério",
          start_time: item.scale.start_time,
          end_time: item.scale.end_time,
        })),
      });
    }
  }

  return conflicts;
}
