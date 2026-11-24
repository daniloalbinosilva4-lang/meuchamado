import { JourneyMilestone } from '../types/journey.js';

export function calculateJourneyProgress(milestones?: JourneyMilestone[] | null): number {
  if (!milestones || !Array.isArray(milestones) || milestones.length === 0) {
    return 0;
  }

  const total = milestones.length;
  const completed = milestones.filter((m) => m.status === 'completed').length;

  if (total === 0) return 0;

  const rawPercent = (completed / total) * 100;
  return Math.round(rawPercent * 100) / 100;
}

export function findCurrentMilestone(milestones?: JourneyMilestone[] | null): JourneyMilestone | null {
  if (!milestones || milestones.length === 0) {
    return null;
  }

  const inProgress = milestones.find((m) => m.status === 'in_progress');
  if (inProgress) return inProgress;

  const firstNotStarted = milestones.find((m) => m.status === 'not_started' || m.status === 'pending');
  if (firstNotStarted) return firstNotStarted;

  // If all are completed, the current milestone is the last one
  return milestones[milestones.length - 1] || null;
}

export function isJourneyComplete(milestones?: JourneyMilestone[] | null): boolean {
  if (!milestones || milestones.length === 0) {
    return false;
  }
  return milestones.every((m) => m.status === 'completed');
}
