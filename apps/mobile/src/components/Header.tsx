import React from 'react';
import { ChurchMembership, ViewMode } from '../types/auth.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens.js';
import { safeUseState } from '../utils/state.js';
import { Icon } from './Icon.js';
import { BrandLogo } from './BrandLogo.js';
import { StyleSheet, Text, TouchableOpacity, View } from './native.js';

export interface HeaderProps {
  title: string;
  subtitle?: string | null;
  churchName?: string | null;
  churches?: ChurchMembership[];
  activeChurchId?: string | null;
  onSwitchChurch?: (churchId: string) => Promise<void> | void;
  currentView?: ViewMode;
  canSwitchRole?: boolean;
  onToggleRoleView?: () => void;
  showBackButton?: boolean;
  onBack?: () => void;
  testID?: string;
}

export const Header: React.FC<HeaderProps> = ({
  title,
  subtitle,
  churchName,
  churches = [],
  activeChurchId,
  onSwitchChurch,
  currentView = 'member',
  canSwitchRole = false,
  onToggleRoleView,
  showBackButton = false,
  onBack,
  testID,
}) => {
  const [showChurchPicker, setShowChurchPicker] = safeUseState(false);
  const [switchingId, setSwitchingId] = safeUseState<string | null>(null);
  const canSwitchChurch = Boolean(onSwitchChurch && churches.length > 1);

  const handleSelectChurch = async (churchId: string) => {
    if (!onSwitchChurch || churchId === activeChurchId) {
      setShowChurchPicker(false);
      return;
    }
    setSwitchingId(churchId);
    try {
      await onSwitchChurch(churchId);
    } finally {
      setSwitchingId(null);
      setShowChurchPicker(false);
    }
  };

  return React.createElement(
    View,
    { style: styles.wrapper },
    React.createElement(
      View,
      {
        testID,
        style: styles.container,
      },
      React.createElement(
        View,
        { style: styles.leftSection },
        showBackButton ?
          React.createElement(
            TouchableOpacity,
            {
              onPress: onBack,
              style: styles.backButton,
              testID: 'btn_header_back',
              activeOpacity: 0.7,
            },
            React.createElement(Icon, {
              name: 'chevron-back',
              size: 24,
              color: COLORS.surfaceCard,
            })
          ) :
          React.createElement(BrandLogo, {
            size: 'sm',
            showText: false,
            theme: 'dark',
            testID: 'header_brand_logo',
          }),
        React.createElement(
          View,
          { style: styles.titleContainer },
          React.createElement(
            Text,
            { style: styles.title, numberOfLines: 1, ellipsizeMode: 'tail' },
            title
          ),
          subtitle &&
            (canSwitchChurch
              ? React.createElement(
                  TouchableOpacity,
                  {
                    onPress: () => setShowChurchPicker((prev) => !prev),
                    activeOpacity: 0.75,
                    style: styles.churchSelectorTrigger,
                    testID: 'btn_header_church_selector',
                  },
                  React.createElement(
                    Text,
                    { style: styles.subtitle, numberOfLines: 1, ellipsizeMode: 'tail' },
                    `${subtitle} ▾`
                  )
                )
              : React.createElement(
                  Text,
                  { style: styles.subtitle, numberOfLines: 1, ellipsizeMode: 'tail' },
                  subtitle
                ))
        )
      ),
      canSwitchRole && onToggleRoleView &&
        React.createElement(
          TouchableOpacity,
          {
            onPress: onToggleRoleView,
            activeOpacity: 0.8,
            style: [
              styles.rolePill,
              currentView === 'leader' ? styles.rolePillLeader : styles.rolePillMember,
            ],
            testID: 'btn_toggle_role_view',
          },
          React.createElement(Icon, {
            name: 'repeat-outline',
            size: 13,
            color: currentView === 'leader' ? COLORS.navyDark : COLORS.surfaceCard,
          }),
          React.createElement(
            Text,
            {
              style: [
                styles.roleText,
                currentView === 'leader' ? styles.roleTextLeader : styles.roleTextMember,
              ],
            },
            currentView === 'leader' ? 'Visão: Líder' : 'Visão: Membro'
          )
        )
    ),
    canSwitchChurch &&
      showChurchPicker &&
      React.createElement(
        View,
        { style: styles.churchDropdown, testID: 'header_church_dropdown' },
        React.createElement(Text, { style: styles.dropdownHeading }, 'Selecionar Congregação'),
        churches.map((c) => {
          const isSelected = c.churchId === activeChurchId;
          return React.createElement(
            TouchableOpacity,
            {
              key: c.churchId,
              testID: `header_church_option_${c.churchId}`,
              onPress: () => handleSelectChurch(c.churchId),
              disabled: switchingId !== null,
              style: [
                styles.dropdownItem,
                isSelected ? styles.dropdownItemActive : null,
              ],
            },
            React.createElement(
              Text,
              { style: [styles.dropdownItemText, isSelected ? styles.dropdownItemTextActive : null] },
              c.churchName
            ),
            React.createElement(
              Text,
              { style: styles.dropdownItemMeta },
              switchingId === c.churchId
                ? 'Carregando...'
                : isSelected
                  ? '✓ Ativa'
                  : 'Selecionar'
            )
          );
        })
      )
  );
};

const styles = StyleSheet.create({
  wrapper: {
    zIndex: 20,
  },
  container: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 2,
    borderBottomColor: COLORS.gold,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 64,
  },
  leftSection: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: SPACING.sm,
  },
  backButton: {
    marginRight: SPACING.sm,
    padding: SPACING.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  titleContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: TYPOGRAPHY.sizes.lg,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.surfaceCard,
  },
  subtitle: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.goldLight,
    marginTop: 2,
  },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADII.full,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.xs,
    marginLeft: SPACING.xs,
    gap: 4,
  },
  rolePillMember: {
    backgroundColor: COLORS.navySurface,
    borderColor: COLORS.gold,
    borderWidth: 1,
  },
  rolePillLeader: {
    backgroundColor: COLORS.gold,
  },
  roleText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    marginLeft: 3,
  },
  roleTextMember: {
    color: COLORS.surfaceCard,
  },
  roleTextLeader: {
    color: COLORS.navyDark,
  },
  churchSelectorTrigger: {
    alignSelf: 'flex-start',
    paddingVertical: 1,
  },
  churchDropdown: {
    backgroundColor: COLORS.navySurface,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.gold,
    gap: 6,
  },
  dropdownHeading: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.goldLight,
    fontWeight: TYPOGRAPHY.weights.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  dropdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs + 2,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.navy,
  },
  dropdownItemActive: {
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  dropdownItemText: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.surfaceCard,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  dropdownItemTextActive: {
    color: COLORS.goldLight,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  dropdownItemMeta: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.gold,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
});
