import React from 'react';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Header } from '../../components/Header.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from '../../components/native.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { ActiveChurch, ChurchMembership, UserProfile } from '../../types/auth.js';
import { NextStepAction, PersonUnderCare, VisitorRecord } from '../../types/pastoral.js';
import { formatDate } from '../../utils/dateFormatter.js';

export interface LeaderHomeScreenProps {
  user: UserProfile;
  activeChurch: ActiveChurch | null;
  churches?: ChurchMembership[];
  onSwitchChurch?: (churchId: string) => Promise<void>;
  people: PersonUnderCare[];
  pendingActions: NextStepAction[];
  visitors: VisitorRecord[];
  onToggleRoleView: () => void;
  onNavigateToPeople: () => void;
  onNavigateToActions: () => void;
  onNavigateToCreateAction?: () => void;
  onNavigateToVisitors: () => void;
  onSelectAction: (actionId: string) => void;
  testID?: string;
}

export const LeaderHomeScreen: React.FC<LeaderHomeScreenProps> = ({
  user,
  activeChurch,
  churches = [],
  onSwitchChurch,
  people,
  pendingActions,
  visitors,
  onToggleRoleView,
  onNavigateToPeople,
  onNavigateToActions,
  onNavigateToCreateAction,
  onNavigateToVisitors,
  onSelectAction,
  testID = 'screen_leader_home',
}) => {
  const overdueCount = pendingActions.filter(
    (a) => a.dueDate && new Date(a.dueDate).getTime() < Date.now()
  ).length;

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Painel da Liderança',
      subtitle: activeChurch ? activeChurch.name : 'Central Pastoral',
      churches,
      activeChurchId: activeChurch?.id,
      onSwitchChurch,
      currentView: 'leader',
      canSwitchRole: true,
      onToggleRoleView,
      testID: 'leader_header',
    }),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },
      // 1. KPI Cards Row
      React.createElement(
        View,
        { style: styles.kpiRow },
        React.createElement(
          TouchableOpacity,
          {
            testID: 'kpi_people',
            style: styles.kpiCard,
            onPress: onNavigateToPeople,
            activeOpacity: 0.8,
          },
          React.createElement(Text, { style: styles.kpiValue }, String(people.length)),
          React.createElement(Text, { style: styles.kpiLabel }, 'Pessoas sob Cuidado')
        ),
        React.createElement(
          TouchableOpacity,
          {
            testID: 'kpi_actions',
            style: [styles.kpiCard, overdueCount > 0 ? styles.kpiCardWarning : null],
            onPress: onNavigateToActions,
            activeOpacity: 0.8,
          },
          React.createElement(Text, { style: styles.kpiValue }, String(pendingActions.length)),
          React.createElement(Text, { style: styles.kpiLabel }, 'Próximos Passos'),
          overdueCount > 0 &&
            React.createElement(
              View,
              { style: styles.overduePill },
              React.createElement(Text, { style: styles.overdueText }, `${overdueCount} em atraso`)
            )
        ),
        React.createElement(
          TouchableOpacity,
          {
            testID: 'kpi_visitors',
            style: styles.kpiCard,
            onPress: onNavigateToVisitors,
            activeOpacity: 0.8,
          },
          React.createElement(Text, { style: styles.kpiValue }, String(visitors.length)),
          React.createElement(Text, { style: styles.kpiLabel }, 'Visitantes')
        )
      ),

      // 2. Urgent Actions Section
      React.createElement(
        View,
        { style: styles.sectionContainer },
        React.createElement(
          View,
          { style: styles.sectionHeader },
          React.createElement(Text, { style: styles.sectionTitle }, 'Ações Prioritárias'),
          onNavigateToCreateAction
            ? React.createElement(
                TouchableOpacity,
                { onPress: onNavigateToCreateAction, testID: 'btn_leader_quick_new_action' },
                React.createElement(Text, { style: styles.seeAllLink }, '+ Novo Passo')
              )
            : pendingActions.length > 3 &&
              React.createElement(
                TouchableOpacity,
                { onPress: onNavigateToActions },
                React.createElement(Text, { style: styles.seeAllLink }, 'Ver Todas')
              )
        ),
        pendingActions.length > 0
          ? pendingActions.slice(0, 3).map((act) =>
              React.createElement(
                Card,
                {
                  key: act.id,
                  variant: 'elevated',
                  padding: 'md',
                  onPress: () => onSelectAction(act.id),
                  testID: `urgent_action_${act.id}`,
                },
                React.createElement(
                  View,
                  { style: styles.actionHeader },
                  React.createElement(Text, { style: styles.actionPerson }, act.personName),
                  React.createElement(Badge, {
                    label: act.category.toUpperCase(),
                    variant: 'info',
                    size: 'sm',
                  })
                ),
                React.createElement(Text, { style: styles.actionTitle }, act.title),
                act.dueDate &&
                  React.createElement(
                    Text,
                    { style: styles.actionDue },
                    `Prazo: ${formatDate(act.dueDate)}`
                  )
              )
            )
          : React.createElement(Text, { style: styles.emptyText }, 'Nenhuma ação pendente no momento.')
      ),

      // 3. Quick People Section
      React.createElement(
        View,
        { style: styles.sectionContainer },
        React.createElement(
          View,
          { style: styles.sectionHeader },
          React.createElement(Text, { style: styles.sectionTitle }, 'Acompanhamento Recente'),
          people.length > 3 &&
            React.createElement(
              TouchableOpacity,
              { onPress: onNavigateToPeople },
              React.createElement(Text, { style: styles.seeAllLink }, 'Ver Todos')
            )
        ),
        people.length > 0
          ? people.slice(0, 3).map((p) =>
              React.createElement(
                Card,
                {
                  key: p.id,
                  variant: 'default',
                  padding: 'md',
                  onPress: onNavigateToPeople,
                  testID: `recent_person_${p.id}`,
                },
                React.createElement(
                  View,
                  { style: styles.actionHeader },
                  React.createElement(Text, { style: styles.actionPerson }, p.fullName),
                  React.createElement(Badge, {
                    label: p.currentMilestoneTitle || 'Integração',
                    variant: 'gold',
                    size: 'sm',
                  })
                ),
                React.createElement(
                  Text,
                  { style: styles.actionDue },
                  `Jornada: ${p.journeyProgress}% concluída`
                )
              )
            )
          : React.createElement(Text, { style: styles.emptyText }, 'Nenhuma pessoa atribuída ainda.')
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
  kpiRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.xl,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    marginHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiCardWarning: {
    borderColor: COLORS.warning,
  },
  kpiValue: {
    fontSize: TYPOGRAPHY.sizes.xl,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  kpiLabel: {
    fontSize: 10,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 2,
  },
  overduePill: {
    backgroundColor: COLORS.dangerLight,
    paddingHorizontal: 4,
    borderRadius: RADII.sm,
    marginTop: 4,
  },
  overdueText: {
    fontSize: 9,
    color: COLORS.danger,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  sectionContainer: {
    marginBottom: SPACING.xl,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  seeAllLink: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.goldDark,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  actionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  actionPerson: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  actionTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    marginBottom: 4,
  },
  actionDue: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
  },
  emptyText: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textMuted,
    fontStyle: 'italic',
  },
});
