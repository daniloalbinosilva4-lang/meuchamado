import React from 'react';
import { Avatar } from '../../components/Avatar.js';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { EmptyState } from '../../components/EmptyState.js';
import { Header } from '../../components/Header.js';
import { Input } from '../../components/Input.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from '../../components/native.js';
import { ProgressBar } from '../../components/ProgressBar.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { PersonUnderCare } from '../../types/pastoral.js';
import { formatPeopleCount, formatRole } from '../../utils/roleFormatter.js';
import { safeUseState } from '../../utils/state.js';

export interface PeopleUnderCareScreenProps {
  people: PersonUnderCare[];
  onSelectPerson: (personId: string) => void;
  onCreateActionForPerson?: (personId: string) => void;
  onBack?: () => void;
  testID?: string;
}

export const PeopleUnderCareScreen: React.FC<PeopleUnderCareScreenProps> = ({
  people,
  onSelectPerson,
  onCreateActionForPerson,
  onBack,
  testID = 'screen_people_under_care',
}) => {
  const [searchTerm, setSearchTerm] = safeUseState('');
  const [filterMode, setFilterMode] = safeUseState<'all' | 'pending' | 'overdue'>('all');

  const filteredPeople = people.filter((p) => {
    if (filterMode === 'pending' && p.pendingActionsCount === 0) return false;
    if (filterMode === 'overdue' && !p.hasOverdueAction) return false;
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      p.fullName.toLowerCase().includes(term) ||
      (p.email && p.email.toLowerCase().includes(term))
    );
  });

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Pessoas sob Cuidado',
      subtitle: formatPeopleCount(filteredPeople.length, 'acompanhada'),
      showBackButton: Boolean(onBack),
      onBack,
      testID: 'people_header',
    }),
    React.createElement(
      View,
      { style: styles.searchWrapper },
      React.createElement(Input, {
        placeholder: 'Buscar por nome ou e-mail...',
        value: searchTerm,
        onChangeText: setSearchTerm,
        testID: 'input_search_people',
      }),
      people.length > 0 &&
        React.createElement(
          View,
          { style: styles.filterRow, testID: 'people_filter_bar' },
          [
            { key: 'all' as const, label: `Todos (${people.length})` },
            {
              key: 'pending' as const,
              label: `Com passos (${people.filter((p) => p.pendingActionsCount > 0).length})`,
            },
            {
              key: 'overdue' as const,
              label: `Em atraso (${people.filter((p) => p.hasOverdueAction).length})`,
            },
          ].map((f) =>
            React.createElement(
              TouchableOpacity,
              {
                key: f.key,
                testID: `filter_people_${f.key}`,
                onPress: () => setFilterMode(f.key),
                style: [styles.filterPill, filterMode === f.key ? styles.filterPillActive : null],
              },
              React.createElement(
                Text,
                { style: [styles.filterPillText, filterMode === f.key ? styles.filterPillTextActive : null] },
                f.label
              )
            )
          )
        )
    ),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },
      filteredPeople.length > 0
        ? filteredPeople.map((person) =>
            React.createElement(
              Card,
              {
                key: person.id,
                variant: person.hasOverdueAction ? 'goldBordered' : 'default',
                padding: 'md',
                onPress: () => onSelectPerson(person.id),
                testID: `person_card_${person.id}`,
              },
              React.createElement(
                View,
                { style: styles.personCardContent },
                React.createElement(Avatar, {
                  name: person.fullName,
                  avatarUrl: person.avatarUrl,
                  size: 48,
                }),
                React.createElement(
                  View,
                  { style: styles.personInfo },
                  React.createElement(
                    View,
                    { style: styles.personTopRow },
                    React.createElement(Text, { style: styles.personName }, person.fullName),
                    React.createElement(Badge, {
                      label: person.currentMilestoneTitle || 'Integração',
                      variant: 'gold',
                      size: 'sm',
                    })
                  ),
                  React.createElement(Text, { style: styles.personRole }, `Perfil: ${formatRole(person.role)}`),
                  React.createElement(
                    View,
                    { style: styles.progressWrapper },
                    React.createElement(ProgressBar, {
                      percentage: person.journeyProgress,
                      height: 6,
                    })
                  ),
                  React.createElement(
                    View,
                    { style: styles.personFooterRow },
                    person.pendingActionsCount > 0 &&
                      React.createElement(Badge, {
                        label: `${person.pendingActionsCount} ${
                          person.hasOverdueAction ? 'em atraso' : 'pendente(s)'
                        }`,
                        variant: person.hasOverdueAction ? 'danger' : 'warning',
                        size: 'sm',
                      }),
                    onCreateActionForPerson &&
                      React.createElement(Button, {
                        label: '+ Passo',
                        onPress: () => onCreateActionForPerson(person.id),
                        variant: 'outline',
                        size: 'sm',
                        testID: `btn_quick_action_${person.id}`,
                      })
                  )
                )
              )
            )
          )
        : React.createElement(EmptyState, {
            title: 'Nenhuma pessoa encontrada',
            description: 'Tente outros filtros ou termos de busca.',
            iconName: 'user-x',
            testID: 'empty_people_search',
          })
    )
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundLight,
  },
  searchWrapper: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
  },
  filterRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
    flexWrap: 'wrap',
    marginTop: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  filterPill: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADII.full,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  filterPillActive: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.navy,
  },
  filterPillText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  filterPillTextActive: {
    color: COLORS.surfaceCard,
  },
  scrollContent: {
    padding: SPACING.lg,
  },
  personCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  personInfo: {
    flex: 1,
    marginLeft: SPACING.md,
  },
  personTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  personName: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    flex: 1,
  },
  personRole: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  progressWrapper: {
    marginTop: 6,
  },
  personFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SPACING.sm,
    gap: SPACING.sm,
  },
});
