import React from 'react';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Header } from '../../components/Header.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from '../../components/native.js';
import { ProgressBar } from '../../components/ProgressBar.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { ActiveChurch, ChurchMembership, UserProfile } from '../../types/auth.js';
import { JourneyMilestone, PersonJourney } from '../../types/journey.js';
import { NextStepAction } from '../../types/pastoral.js';
import { formatDate } from '../../utils/dateFormatter.js';
import { formatRole } from '../../utils/roleFormatter.js';
import { safeUseState } from '../../utils/state.js';

export interface MemberHomeScreenProps {
  user: UserProfile;
  activeChurch: ActiveChurch | null;
  churches?: ChurchMembership[];
  onSwitchChurch?: (churchId: string) => Promise<void>;
  journey: PersonJourney | null;
  churchMilestones?: JourneyMilestone[];
  nextStep: NextStepAction | null;
  onCompleteNextStep?: (actionId: string) => Promise<void>;
  canSwitchToLeader?: boolean;
  onToggleRoleView?: () => void;
  onNavigateToJourney: () => void;
  onNavigateToGifts: () => void;
  onNavigateToCommunity: () => void;
  onNavigateToProfile: () => void;
  testID?: string;
}

export const MemberHomeScreen: React.FC<MemberHomeScreenProps> = ({
  user,
  activeChurch,
  churches = [],
  onSwitchChurch,
  journey,
  churchMilestones,
  nextStep,
  onCompleteNextStep,
  canSwitchToLeader = false,
  onToggleRoleView,
  onNavigateToJourney,
  onNavigateToGifts,
  onNavigateToCommunity,
  onNavigateToProfile,
  testID = 'screen_member_home',
}) => {
  const [completingStep, setCompletingStep] = safeUseState(false);
  const firstName = user.fullName ? user.fullName.split(' ')[0] : 'Membro';
  const progress = journey?.progressPercentage || 0;
  const currentMilestoneTitle = journey?.currentMilestone?.title || 'Integração';

  const handleCompleteNextStep = async () => {
    if (!nextStep || !onCompleteNextStep) return;
    setCompletingStep(true);
    try {
      await onCompleteNextStep(nextStep.id);
    } finally {
      setCompletingStep(false);
    }
  };

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: `Olá, ${firstName}!`,
      subtitle: activeChurch ? activeChurch.name : 'Minha Igreja',
      churches,
      activeChurchId: activeChurch?.id,
      onSwitchChurch,
      currentView: 'member',
      canSwitchRole: canSwitchToLeader,
      onToggleRoleView,
      testID: 'member_header',
    }),
    React.createElement(
      ScrollView,
      {
        contentContainerStyle: styles.scrollContent,
      },
      // 1. Minha Jornada Card / Estado de Conta Não Vinculada
      !activeChurch?.personId ? (
        React.createElement(
          Card,
          { variant: 'goldBordered', padding: 'lg', testID: 'card_unlinked_member' },
          React.createElement(
            View,
            { style: styles.cardHeader },
            React.createElement(Text, { style: styles.cardTitle }, 'Perfil de Acesso à Igreja'),
            React.createElement(Badge, {
              label: (activeChurch?.role || 'Líder').toUpperCase(),
              variant: 'gold',
              size: 'sm',
            })
          ),
          React.createElement(
            Text,
            { style: styles.unlinkedDesc },
            `Você está conectado como ${formatRole(activeChurch?.role)} em ${activeChurch?.name || 'sua igreja'}. Para acompanhar uma jornada ministerial pessoal, vincule uma ficha de membro no painel web ou gerencie a comunidade pelo Painel da Liderança.`
          ),
          canSwitchToLeader && onToggleRoleView &&
            React.createElement(
              View,
              { style: styles.actionWrapper },
              React.createElement(Button, {
                label: 'Acessar Painel da Liderança',
                onPress: onToggleRoleView,
                variant: 'primary',
                testID: 'btn_switch_leader_unlinked',
              })
            )
        )
      ) : !journey ? (
        React.createElement(
          Card,
          { variant: 'goldBordered', padding: 'lg', testID: 'card_journey_not_started' },
          React.createElement(
            View,
            { style: styles.cardHeader },
            React.createElement(Text, { style: styles.cardTitle }, 'Minha Jornada Ministerial'),
            React.createElement(Badge, {
              label: 'Não Iniciada',
              variant: 'default',
              size: 'sm',
            })
          ),
          React.createElement(
            Text,
            { style: styles.unlinkedDesc },
            'Sua caminhada ministerial ainda não possui etapas abertas pela liderança da igreja. Fale com seu discipulador ou líder para iniciar.'
          ),
          React.createElement(
            View,
            { style: styles.actionWrapper },
            React.createElement(Button, {
              label:
                churchMilestones && churchMilestones.length > 0
                  ? `Ver os ${churchMilestones.length} Marcos da Igreja`
                  : 'Conhecer os Marcos da Igreja',
              onPress: onNavigateToJourney,
              variant: 'secondary',
              testID: 'btn_view_journey_milestones',
            })
          )
        )
      ) : (
        React.createElement(
          Card,
          { variant: 'goldBordered', padding: 'lg', testID: 'card_my_journey' },
          React.createElement(
            View,
            { style: styles.cardHeader },
            React.createElement(Text, { style: styles.cardTitle }, 'Minha Jornada Ministerial'),
            React.createElement(Badge, {
              label: `Marco: ${currentMilestoneTitle}`,
              variant: 'gold',
              size: 'sm',
            })
          ),
          React.createElement(ProgressBar, {
            percentage: progress,
            showLabel: true,
            testID: 'journey_progress_bar',
          }),
          React.createElement(
            View,
            { style: styles.actionWrapper },
            React.createElement(Button, {
              label: 'Ver Minha Jornada Completa',
              onPress: onNavigateToJourney,
              variant: 'primary',
              testID: 'btn_view_journey',
            })
          )
        )
      ),

      // 2. Próximo Passo Card (se houver)
      nextStep &&
        React.createElement(
          Card,
          { variant: 'elevated', padding: 'lg', testID: 'card_next_step' },
          React.createElement(
            View,
            { style: styles.cardHeader },
            React.createElement(Text, { style: styles.cardTitle }, 'Próximo Passo Recomendado'),
            React.createElement(Badge, {
              label: nextStep.category.toUpperCase(),
              variant: 'info',
              size: 'sm',
            })
          ),
          React.createElement(Text, { style: styles.stepTitle }, nextStep.title),
          nextStep.description &&
            React.createElement(Text, { style: styles.stepDesc }, nextStep.description),
          nextStep.dueDate &&
            React.createElement(
              Text,
              { style: styles.stepDue },
              `Prazo: ${formatDate(nextStep.dueDate)}`
            ),
          onCompleteNextStep &&
            React.createElement(
              View,
              { style: styles.actionWrapper },
              React.createElement(Button, {
                label: 'Marcar Passo como Concluído',
                onPress: handleCompleteNextStep,
                variant: 'secondary',
                size: 'sm',
                loading: completingStep,
                disabled: completingStep,
                testID: 'btn_complete_next_step',
              })
            )
        ),

      // 3. Atalhos Rápidos
      React.createElement(Text, { style: styles.sectionHeading }, 'Acesso Rápido'),
      React.createElement(
        View,
        { style: styles.shortcutsGrid },
        React.createElement(
          TouchableOpacity,
          {
            testID: 'shortcut_gifts',
            style: styles.shortcutCard,
            onPress: onNavigateToGifts,
            activeOpacity: 0.8,
          },
          React.createElement(Text, { style: styles.shortcutIcon }, '✦'),
          React.createElement(Text, { style: styles.shortcutTitle }, 'Teste de Dons'),
          React.createElement(Text, { style: styles.shortcutDesc }, '90 perguntas bíblicas')
        ),
        React.createElement(
          TouchableOpacity,
          {
            testID: 'shortcut_community',
            style: styles.shortcutCard,
            onPress: onNavigateToCommunity,
            activeOpacity: 0.8,
          },
          React.createElement(Text, { style: styles.shortcutIcon }, '👥'),
          React.createElement(Text, { style: styles.shortcutTitle }, 'Meu Life & Ministérios'),
          React.createElement(Text, { style: styles.shortcutDesc }, 'Grupos e escalas')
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
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  cardTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  actionWrapper: {
    marginTop: SPACING.md,
  },
  unlinkedDesc: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textSecondary,
    lineHeight: 20,
    marginTop: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  stepTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.textPrimary,
    marginBottom: 4,
  },
  stepDesc: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textSecondary,
    marginBottom: 8,
  },
  stepDue: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.goldDark,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  sectionHeading: {
    fontSize: TYPOGRAPHY.sizes.lg,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginTop: SPACING.xl,
    marginBottom: SPACING.md,
  },
  shortcutsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  shortcutCard: {
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: RADII.lg,
    padding: SPACING.lg,
    flex: 1,
    marginHorizontal: 4,
  },
  shortcutIcon: {
    fontSize: 24,
    marginBottom: SPACING.sm,
  },
  shortcutTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: 2,
  },
  shortcutDesc: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
  },
});
