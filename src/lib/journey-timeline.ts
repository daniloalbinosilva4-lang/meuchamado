export type JourneyTimelineMilestone = {
  id: string;
  displayName: string;
  internalKey: string;
  isActive: boolean;
  position: number;
  isProjected?: boolean;
};

/**
 * Adds the Baptism milestone from the church's current model to the visual
 * trail of a legacy journey only. It deliberately does not create a
 * person_journey_milestones row or affect the journey's progress.
 */
export function projectBaptismMilestone(
  journeyMilestones: JourneyTimelineMilestone[],
  baptismMilestone: JourneyTimelineMilestone | null,
): JourneyTimelineMilestone[] {
  if (
    !baptismMilestone ||
    !baptismMilestone.isActive ||
    journeyMilestones.some(
      (milestone) => milestone.internalKey === "baptism",
    )
  ) {
    return journeyMilestones;
  }

  const lifeIndex = journeyMilestones.findIndex(
    (milestone) => milestone.internalKey === "community_life",
  );

  if (lifeIndex === -1) {
    return journeyMilestones;
  }

  return [
    ...journeyMilestones.slice(0, lifeIndex + 1),
    { ...baptismMilestone, isProjected: true },
    ...journeyMilestones.slice(lifeIndex + 1),
  ];
}
