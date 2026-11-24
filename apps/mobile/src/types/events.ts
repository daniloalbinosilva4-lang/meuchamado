export interface ChurchEvent {
  id: string;
  churchId: string;
  title: string;
  description?: string | null;
  startDate: string;
  startTime?: string | null;
  endDate?: string | null;
  location?: string | null;
  eventType?: string | null;
  category: 'service' | 'conference' | 'retreat' | 'workshop' | 'fellowship' | 'kids';
  requiresRegistration: boolean;
  maxAttendees?: number | null;
  isRegistered?: boolean;
  registrationId?: string | null;
  registrationStatus?: EventRegistration['status'] | null;
  checkedInAt?: string | null;
}

export interface EventRegistration {
  id: string;
  eventId: string;
  personId: string;
  fullName?: string;
  isVisitor?: boolean;
  isChild?: boolean;
  guardianName?: string | null;
  checkedInAt?: string | null;
  registeredAt: string;
  status: 'confirmed' | 'waitlist' | 'checked_in' | 'cancelled';
}
