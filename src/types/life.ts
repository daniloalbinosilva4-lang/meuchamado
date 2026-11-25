/**
 * Contratos tipados propostos para o futuro módulo de Lifes / Células.
 * 
 * NOTA DE HOMOLOGAÇÃO:
 * Este módulo não possui persistência no banco remoto atualmente.
 * Conforme as regras do projeto, nenhuma migração SQL deve ser executada sem aprovação humana.
 * Estes contratos e componentes representam a arquitetura local pronta para integração
 * assim que a tabela 'lifes' for criada no banco de dados.
 */

export type Weekday =
  | "domingo"
  | "segunda"
  | "terca"
  | "quarta"
  | "quinta"
  | "sexta"
  | "sabado";

export type LifeRole = "leader" | "co_leader" | "host" | "member";

export interface LifeGroup {
  id: string;
  church_id: string;
  name: string;
  leader_person_id: string;
  secondary_leader_person_id?: string | null;
  co_leader_person_id?: string | null;
  host_person_id?: string | null;
  address?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  weekday: Weekday;
  meeting_time?: string | null;
  is_active: boolean;
  max_capacity?: number | null;
  created_at: string;
  updated_at?: string;
}

export interface LifeMember {
  id: string;
  life_id: string;
  person_id: string;
  role: LifeRole;
  status: "active" | "inactive";
  joined_at: string;
  ended_at?: string | null;
  person?: {
    full_name: string;
    phone?: string | null;
    photo_url?: string | null;
  };
}

export interface LifeWithSummary extends LifeGroup {
  leader_name: string;
  secondary_leader_name?: string | null;
  participants_count: number;
}

export interface LifeMeetingAttendanceItem {
  id: string;
  church_id: string;
  meeting_id: string;
  person_id: string;
  present: boolean;
  notes?: string | null;
  person_name?: string;
}

export interface LifeMeetingRecord {
  id: string;
  church_id: string;
  life_id: string;
  meeting_date: string;
  topic: string;
  notes?: string | null;
  visitors_count: number;
  created_at: string;
  present_count: number;
  absent_count: number;
  attendances: LifeMeetingAttendanceItem[];
}
