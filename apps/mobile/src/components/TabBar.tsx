import React from 'react';
import { ViewMode } from '../types/auth.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens.js';
import { Icon } from './Icon.js';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from './native.js';

export interface TabItem {
  key: string;
  label: string;
  iconName: string;
  activeIconName?: string;
  badgeCount?: number;
}

export const MEMBER_TABS: TabItem[] = [
  { key: 'member_home', label: 'Início', iconName: 'home-outline', activeIconName: 'home' },
  { key: 'member_journey', label: 'Jornada', iconName: 'compass-outline', activeIconName: 'compass' },
  { key: 'member_gifts', label: 'Dons', iconName: 'sparkles-outline', activeIconName: 'sparkles' },
  { key: 'member_community', label: 'Comunidade', iconName: 'people-outline', activeIconName: 'people' },
  { key: 'profile', label: 'Perfil', iconName: 'person-outline', activeIconName: 'person' },
];

export const LEADER_TABS: TabItem[] = [
  { key: 'leader_home', label: 'Painel', iconName: 'grid-outline', activeIconName: 'grid' },
  { key: 'leader_people', label: 'Pessoas', iconName: 'people-outline', activeIconName: 'people' },
  { key: 'leader_actions', label: 'Ações', iconName: 'checkbox-outline', activeIconName: 'checkbox' },
  { key: 'leader_visitors', label: 'Visitantes', iconName: 'person-add-outline', activeIconName: 'person-add' },
  { key: 'profile', label: 'Perfil', iconName: 'person-outline', activeIconName: 'person' },
];

export interface TabBarProps {
  currentView: ViewMode;
  activeTabKey: string;
  onSelectTab: (tabKey: string) => void;
  pendingActionsBadge?: number;
  testID?: string;
}

export const TabBar: React.FC<TabBarProps> = ({
  currentView,
  activeTabKey,
  onSelectTab,
  pendingActionsBadge = 0,
  testID,
}) => {
  const tabs = currentView === 'leader' ? LEADER_TABS : MEMBER_TABS;

  return React.createElement(
    View,
    {
      testID,
      style: styles.container,
    },
    tabs.map((tab) => {
      const isActive = activeTabKey === tab.key;
      const badge = tab.key === 'leader_actions' && pendingActionsBadge > 0 ? pendingActionsBadge : null;
      const resolvedIcon = isActive ? (tab.activeIconName || tab.iconName) : tab.iconName;

      return React.createElement(
        TouchableOpacity,
        {
          key: tab.key,
          testID: `tab_${tab.key}`,
          onPress: () => onSelectTab(tab.key),
          activeOpacity: 0.7,
          style: styles.tabButton,
        },
        React.createElement(
          View,
          { style: styles.tabIconContainer },
          React.createElement(Icon, {
            name: resolvedIcon,
            size: 22,
            color: isActive ? COLORS.navy : COLORS.textMuted,
            testID: `icon_tab_${tab.key}`,
          }),
          badge &&
            React.createElement(
              View,
              { style: styles.badge },
              React.createElement(Text, { style: styles.badgeText }, String(badge))
            )
        ),
        React.createElement(
          Text,
          {
            style: [styles.tabLabel, isActive ? styles.tabLabelActive : styles.tabLabelInactive],
          },
          tab.label
        )
      );
    })
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceCard,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    paddingTop: SPACING.sm,
    paddingBottom: Platform.OS === 'android' ? SPACING.md : SPACING.lg,
    justifyContent: 'space-around',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  tabIconContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIcon: {
    fontSize: TYPOGRAPHY.sizes.lg,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  tabIconActive: {
    color: COLORS.navy,
  },
  tabIconInactive: {
    color: COLORS.textMuted,
  },
  tabLabel: {
    fontSize: TYPOGRAPHY.sizes.xs,
    marginTop: 2,
  },
  tabLabelActive: {
    color: COLORS.navy,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  tabLabelInactive: {
    color: COLORS.textMuted,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    backgroundColor: COLORS.danger,
    borderRadius: RADII.full,
    paddingHorizontal: 4,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: COLORS.surfaceCard,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
});
