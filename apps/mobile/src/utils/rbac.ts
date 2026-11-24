import { ChurchRole, ViewMode } from '../types/auth.js';

const LEADER_ROLES: ReadonlySet<ChurchRole> = new Set([
  'owner',
  'administrator',
  'pastor',
  'leader',
  'cell_leader',
  'discipler',
]);

const PASTORAL_CARE_ROLES: ReadonlySet<ChurchRole> = new Set([
  'owner',
  'administrator',
  'pastor',
  'leader',
  'cell_leader',
  'discipler',
]);

const ADMINISTRATIVE_ROLES: ReadonlySet<ChurchRole> = new Set([
  'owner',
  'administrator',
  'pastor',
]);

export function isLeaderRole(role?: ChurchRole | null): boolean {
  if (!role) return false;
  return LEADER_ROLES.has(role);
}

export function canSwitchToLeaderView(role?: ChurchRole | null): boolean {
  return isLeaderRole(role);
}

export function canManageJourney(role?: ChurchRole | null): boolean {
  if (!role) return false;
  return PASTORAL_CARE_ROLES.has(role);
}

export function canManageNextSteps(role?: ChurchRole | null): boolean {
  if (!role) return false;
  return PASTORAL_CARE_ROLES.has(role);
}

export function canViewVisitors(role?: ChurchRole | null): boolean {
  if (!role) return false;
  return PASTORAL_CARE_ROLES.has(role);
}

export function canManageChurchSettings(role?: ChurchRole | null): boolean {
  if (!role) return false;
  return ADMINISTRATIVE_ROLES.has(role);
}

export function resolveAllowedViewMode(requestedMode: ViewMode, role?: ChurchRole | null): ViewMode {
  if (requestedMode === 'leader' && !canSwitchToLeaderView(role)) {
    return 'member';
  }
  return requestedMode;
}
