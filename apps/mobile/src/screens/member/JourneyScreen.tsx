import React from 'react';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { EmptyState } from '../../components/EmptyState.js';
import { Header } from '../../components/Header.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from '../../components/native.js';
import { ProgressBar } from '../../components/ProgressBar.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { JourneyMilestone, PersonJourney, TimelineEvent } from '../../types/journey.js';
import { NextStepAction } from '../../types/pastoral.js';
import { formatDate } from '../../utils/dateFormatter.js';
import { safeUseState } from '../../utils/state.js';

export interface JourneyScreenProps {
  journey: PersonJourney | null;
  timeline: TimelineEvent[];
  churchMilestones?: JourneyMilestone[];
  myNextSteps?: NextStepAction[];
  onCompleteNextStep?: (actionId: string) => Promise<void>;
  hasGiftsResult?: boolean;
  onNavigateToGifts?: () => void;
  isLoading?: boolean;
  onRefresh?: () => void;
  onBack?: () => void;
  testID?: string;
}

export const JourneyScreen: React.FC<JourneyScreenProps> = ({
  journey,
  timeline,
  churchMilestones = [],
  myNextSteps = [],
  onCompleteNextStep,
  hasGiftsResult = false,
  onNavigateToGifts,
  isLoading = false,
  onRefresh,
  onBack,
  testID = 'screen_journey',
}) => {
  const [completingActionId, setCompletingActionId] = safeUseState<string | null>(null);

  const handleCompleteStep = async (actionId: string) => {
    if (!onCompleteNextStep) return;
    setCompletingActionId(actionId);
    try {
      await onCompleteNextStep(actionId);
    } finally {
      setCompletingActionId(null);
    }
  };
  if (!journey) {
    return React.createElement(
      SafeAreaView,
      { testID, style: styles.container },
      React.createElement(Header, {
        title: 'Marcos da Igreja',
        subtitle:
          churchMilestones.length > 0
            ? `${churchMilestones.length} etapas no modelo ministerial`
            : 'Caminho de desenvolvimento espiritual',
        showBackButton: Boolean(onBack),
        onBack,
      }),
      React.createElement(
        ScrollView,
        { contentContainerStyle: styles.scrollContent },
        React.createElement(
          View,
          { style: { marginBottom: SPACING.lg } },
          React.createElement(
            Card,
            { variant: 'goldBordered', padding: 'lg' },
            React.createElement(Text, { style: styles.progressCardTitle }, 'Trilha Ministerial da Igreja'),
            React.createElement(
              Text,
              { style: styles.catalogDesc },
              'Sua caminhada individual ainda não foi iniciada pela liderança pastoral, mas você pode conhecer as etapas da igreja abaixo. Você também pode realizar antecipadamente o Teste de Dons oficial.'
            )
          )
        ),
        churchMilestones.length > 0
          ? React.createElement(
              View,
              null,
              React.createElement(
                Text,
                { style: styles.sectionTitle },
                `Etapas da Igreja (${churchMilestones.length} marcos)`
              ),
              churchMilestones.map((m: JourneyMilestone) => {
                const isGifts =
                  (m.code as string) === 'spiritual_gifts_test' ||
                  (m.code as string) === 'spiritual_gifts' ||
                  (m.code as string) === 'teste_dons';
                const hasGiftsAvailable = isGifts && hasGiftsResult;

                return React.createElement(
                  View,
                  { key: m.code, style: { marginBottom: SPACING.sm } },
                  React.createElement(
                    Card,
                    {
                      testID: `catalog_milestone_${m.code}`,
                      variant: hasGiftsAvailable ? 'goldBordered' : 'default',
                      padding: 'md',
                    },
                    React.createElement(
                      View,
                      { style: styles.milestoneHeader },
                      React.createElement(
                        Text,
                        { style: styles.milestoneTitle },
                        `${m.orderIndex}. ${m.title}`
                      ),
                      React.createElement(Badge, {
                        label: hasGiftsAvailable ? 'Resultado disponível' : 'Aguardando Início',
                        variant: hasGiftsAvailable ? 'gold' : 'default',
                        size: 'sm',
                      })
                    ),
                    React.createElement(Text, { style: styles.milestoneDesc }, m.description),
                    isGifts &&
                      onNavigateToGifts &&
                      React.createElement(
                        View,
                        { style: { marginTop: SPACING.md } },
                        React.createElement(Button, {
                          label: hasGiftsAvailable ? 'Ver Meus Dons' : 'Realizar Teste de Dons',
                          onPress: onNavigateToGifts,
                          variant: hasGiftsAvailable ? 'outline' : 'primary',
                          size: 'sm',
                          testID: 'btn_catalog_gifts_test',
                        })
                      )
                  )
                );
              })
            )
          : React.createElement(
              View,
              { style: styles.emptyWrapper },
              React.createElement(EmptyState, {
                title: 'Jornada Ministerial',
                description: 'Sua jornada ministerial ainda não foi iniciada pela liderança da sua igreja.',
                iconName: 'compass',
              })
            )
      )
    );
  }

  const badgeVariants = {
    completed: 'success',
    in_progress: 'gold',
    not_started: 'default',
    pending: 'default',
    skipped: 'warning',
  } as const;

  const statusLabels: Record<string, string> = {
    completed: 'Concluído',
    in_progress: 'Em Andamento',
    not_started: 'Pendente',
    pending: 'Pendente',
    skipped: 'Dispensado',
  };

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Minha Jornada',
      subtitle: `${journey.progressPercentage}% concluído`,
      showBackButton: Boolean(onBack),
      onBack,
    }),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },
      // Overview Progress Card
      React.createElement(
        Card,
        { variant: 'goldBordered', padding: 'lg' },
        React.createElement(Text, { style: styles.progressCardTitle }, 'Progresso da Sua Caminhada'),
        React.createElement(ProgressBar, {
          percentage: journey.progressPercentage,
          showLabel: true,
        })
      ),

      // Milestones Heading
      React.createElement(
        Text,
        { style: styles.sectionTitle },
        `Marcos da Jornada (${journey.milestones.length} etapas)`
      ),

      // Milestones List with semantic status styling (green=completed, amber=in_progress, gray=pending)
      journey.milestones.map((m: JourneyMilestone) =>
        React.createElement(
          Card,
          {
            key: m.code,
            testID: `milestone_${m.code}`,
            variant: m.status === 'in_progress' ? 'goldBordered' : 'default',
            padding: 'md',
            style:
              m.status === 'completed'
                ? styles.milestoneCompletedCard
                : m.status === 'in_progress'
                  ? styles.milestoneInProgressCard
                  : styles.milestonePendingCard,
          },
          React.createElement(
            View,
            { style: styles.milestoneHeader },
            React.createElement(
              Text,
              { style: styles.milestoneTitle },
              `${m.orderIndex}. ${m.title}`
            ),
            React.createElement(Badge, {
              label: statusLabels[m.status] || m.status,
              variant: badgeVariants[m.status] || 'default',
              size: 'sm',
            })
          ),
          React.createElement(Text, { style: styles.milestoneDesc }, m.description),
          m.completedAt &&
            React.createElement(
              Text,
              { style: styles.completedDate },
              `Concluído em ${formatDate(m.completedAt)}`
            ),
          m.notes &&
            React.createElement(
              View,
              { style: styles.notesBox },
              React.createElement(Text, { style: styles.notesText }, m.notes)
            ),
          ((m.code as string) === 'spiritual_gifts_test' ||
            (m.code as string) === 'spiritual_gifts' ||
            (m.code as string) === 'teste_dons') &&
            (m.status === 'completed'
              ? React.createElement(
                  View,
                  { style: { marginTop: SPACING.sm } },
                  React.createElement(
                    Text,
                    { style: styles.completedGiftsNotice },
                    '✓ Teste de Dons oficialmente validado e marco concluído na jornada.'
                  ),
                  onNavigateToGifts &&
                    React.createElement(
                      View,
                      { style: { marginTop: SPACING.xs } },
                      React.createElement(Button, {
                        label: 'Ver Meus Dons',
                        onPress: onNavigateToGifts,
                        variant: 'outline',
                        size: 'sm',
                        testID: 'btn_member_view_gifts',
                      })
                    )
                )
              : hasGiftsResult
              ? React.createElement(
                  View,
                  { style: { marginTop: SPACING.sm } },
                  React.createElement(
                    Text,
                    { style: styles.completedGiftsNotice },
                    'Resultado disponível para consulta no seu perfil. O marco oficial da jornada será validado pela liderança pastoral.'
                  ),
                  onNavigateToGifts &&
                    React.createElement(
                      View,
                      { style: { marginTop: SPACING.xs } },
                      React.createElement(Button, {
                        label: 'Ver Meus Dons',
                        onPress: onNavigateToGifts,
                        variant: 'outline',
                        size: 'sm',
                        testID: 'btn_member_milestone_gifts_test',
                      })
                    )
                )
              : onNavigateToGifts &&
                React.createElement(
                  View,
                  { style: { marginTop: SPACING.sm } },
                  React.createElement(Button, {
                    label: 'Realizar Teste de Dons',
                    onPress: onNavigateToGifts,
                    variant: 'primary',
                    size: 'sm',
                    testID: 'btn_member_milestone_gifts_test',
                  })
                ))
        )
      ),

      // Meus Próximos Passos Abertos
      myNextSteps &&
        myNextSteps.length > 0 &&
        React.createElement(
          View,
          { style: styles.nextStepsContainer, testID: 'journey_next_steps_section' },
          React.createElement(
            Text,
            { style: styles.sectionTitle },
            `Meus Próximos Passos (${myNextSteps.length})`
          ),
          myNextSteps.map((step) =>
            React.createElement(
              Card,
              {
                key: step.id,
                variant: 'elevated',
                padding: 'md',
                testID: `journey_next_step_${step.id}`,
                style: { marginBottom: SPACING.sm },
              },
              React.createElement(
                View,
                { style: styles.milestoneHeader },
                React.createElement(Text, { style: styles.milestoneTitle }, step.title),
                React.createElement(Badge, {
                  label: step.status === 'in_progress' ? 'Em Andamento' : 'Aberto',
                  variant: step.status === 'in_progress' ? 'gold' : 'info',
                  size: 'sm',
                })
              ),
              step.description &&
                React.createElement(Text, { style: styles.milestoneDesc }, step.description),
              step.dueDate &&
                React.createElement(
                  Text,
                  { style: styles.timelineDate },
                  `Prazo: ${formatDate(step.dueDate)}`
                ),
              onCompleteNextStep &&
                React.createElement(
                  View,
                  { style: { marginTop: SPACING.sm } },
                  React.createElement(Button, {
                    label: 'Concluir Passo',
                    onPress: () => handleCompleteStep(step.id),
                    variant: 'secondary',
                    size: 'sm',
                    loading: completingActionId === step.id,
                    disabled: completingActionId !== null,
                    testID: `btn_complete_journey_step_${step.id}`,
                  })
                )
            )
          )
        ),

      // Timeline Section
      timeline && timeline.length > 0 &&
        React.createElement(
          View,
          { style: styles.timelineContainer },
          React.createElement(Text, { style: styles.sectionTitle }, 'Linha do Tempo'),
          timeline.map((evt) =>
            React.createElement(
              View,
              { key: evt.id, style: styles.timelineItem },
              React.createElement(Text, { style: styles.timelineTitle }, evt.title),
              evt.description &&
                React.createElement(Text, { style: styles.timelineDesc }, evt.description),
              React.createElement(Text, { style: styles.timelineDate }, formatDate(evt.createdAt))
            )
          )
        )
    )
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundLight,
  },
  scrollContent: {
    padding: SPACING.lg,
  },
  emptyWrapper: {
    padding: SPACING.lg,
  },
  progressCardTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.xs,
  },
  catalogDesc: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  completedGiftsNotice: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.success,
    fontWeight: TYPOGRAPHY.weights.medium,
    marginTop: SPACING.xs,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.sizes.lg,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginTop: SPACING.xl,
    marginBottom: SPACING.sm,
  },
  milestoneHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  milestoneTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
  },
  milestoneDesc: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  completedDate: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.success,
    fontWeight: TYPOGRAPHY.weights.medium,
    marginTop: 6,
  },
  notesBox: {
    backgroundColor: COLORS.surfaceCardMuted,
    padding: SPACING.sm,
    borderRadius: RADII.sm,
    marginTop: 6,
  },
  notesText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    fontStyle: 'italic',
  },
  timelineContainer: {
    marginTop: SPACING.xl,
  },
  timelineItem: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.gold,
    paddingLeft: SPACING.md,
    marginBottom: SPACING.md,
  },
  timelineTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
  },
  timelineDesc: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  timelineDate: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  milestoneCompletedCard: {
    borderWidth: 1,
    borderColor: COLORS.success,
    backgroundColor: '#F0FDF4',
    marginBottom: SPACING.sm,
  },
  milestoneInProgressCard: {
    backgroundColor: '#FFFBEB',
    marginBottom: SPACING.sm,
  },
  milestonePendingCard: {
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    marginBottom: SPACING.sm,
  },
  nextStepsContainer: {
    marginTop: SPACING.lg,
  },
});
