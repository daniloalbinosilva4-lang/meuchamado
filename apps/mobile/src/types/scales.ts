export type ScaleStatus = 'pending' | 'confirmed' | 'declined' | 'substituted' | 'completed';

export interface ScaleAssignment {
  id: string;
  scaleId: string;
  churchId?: string;
  ministryId: string;
  ministryName: string;
  personId: string;
  personName: string;
  role: string;
  eventTitle: string;
  date: string;
  startTime: string;
  endTime: string;
  status: ScaleStatus;
  confirmationStatus?: ScaleStatus;
  substitutedByPersonId?: string | null;
  confirmedAt?: string | null;
  notes?: string | null;
}
