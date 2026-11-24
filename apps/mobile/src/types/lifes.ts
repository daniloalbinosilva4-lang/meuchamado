export interface LifeGroup {
  id: string;
  churchId: string;
  name: string;
  description?: string | null;
  leaderId: string;
  leaderName: string;
  coLeaderName?: string | null;
  weekday: 'sunday' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday';
  meetingTime: string;
  address?: string | null;
  neighborhood?: string | null;
  membersCount: number;
  parentLifeId?: string | null;
  multipliedAt?: string | null;
  status: 'active' | 'inactive';
}

export interface LifeMember {
  id: string;
  lifeId: string;
  personId: string;
  personName: string;
  role: 'leader' | 'co_leader' | 'host' | 'member' | 'visitor';
  joinedAt: string;
}

export type LifeAttendanceValidationStatus = 'pending_validation' | 'validated' | 'rejected';

export interface LifeAttendanceRecord {
  id?: string;
  meetingId: string;
  personId: string;
  personName: string;
  present: boolean;
  attendanceStatus: LifeAttendanceValidationStatus;
  validatedAt?: string | null;
  notes?: string | null;
}

export interface LifeMeeting {
  id: string;
  lifeId: string;
  date: string;
  topic?: string;
  attendeesCount: number;
  pendingValidationCount?: number;
  visitorsCount: number;
  notes?: string;
  attendances?: LifeAttendanceRecord[];
}

export interface LifeWorshipSong {
  id: string;
  churchId: string;
  lifeId: string;
  meetingId?: string | null;
  title: string;
  artist?: string | null;
  musicalKey?: string | null;
  externalLink?: string | null;
  notes?: string | null;
  attachmentPath?: string | null;
  attachmentName?: string | null;
  attachmentUrl?: string | null;
  attachmentMimeType?: string | null;
  suggestedByPersonId?: string | null;
  suggestedByName?: string | null;
  createdAt: string;
}
