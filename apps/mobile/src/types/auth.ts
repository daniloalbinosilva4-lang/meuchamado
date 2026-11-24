export type ChurchRole =
  | 'owner'
  | 'administrator'
  | 'pastor'
  | 'leader'
  | 'cell_leader'
  | 'discipler'
  | 'volunteer'
  | 'member';

export type ViewMode = 'member' | 'leader';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  birthDate?: string | null;
  baptismDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChurchMembership {
  id: string;
  userId: string;
  churchId: string;
  personId?: string | null;
  role: ChurchRole;
  status: 'active' | 'pending' | 'suspended';
  churchName: string;
  churchSlug: string;
  joinedAt: string;
}

export interface ActiveChurch {
  id: string;
  name: string;
  slug: string;
  personId?: string | null;
  logoUrl?: string | null;
  role: ChurchRole;
}

export interface AuthSession {
  token: string;
  refreshToken?: string;
  user: UserProfile;
  churches: ChurchMembership[];
  activeChurch: ActiveChurch | null;
  expiresAt: number;
}
