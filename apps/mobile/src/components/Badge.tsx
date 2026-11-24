import React from 'react';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens.js';
import { StyleSheet, Text, View } from './native.js';

export interface BadgeProps {
  label: string;
  variant?: 'default' | 'success' | 'warning' | 'danger' | 'gold' | 'info';
  size?: 'sm' | 'md';
  testID?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  label,
  variant = 'default',
  size = 'md',
  testID,
}) => {
  return React.createElement(
    View,
    {
      testID,
      style: [styles.base, styles[variant], size === 'sm' ? styles.sm : styles.md],
    },
    React.createElement(
      Text,
      {
        style: [styles.text, textStyles[variant], size === 'sm' ? styles.textSm : styles.textMd],
      },
      label
    )
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: RADII.full,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sm: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
  },
  md: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  default: {
    backgroundColor: COLORS.borderLight,
  },
  success: {
    backgroundColor: COLORS.successLight,
  },
  warning: {
    backgroundColor: COLORS.warningLight,
  },
  danger: {
    backgroundColor: COLORS.dangerLight,
  },
  gold: {
    backgroundColor: COLORS.goldLight,
  },
  info: {
    backgroundColor: COLORS.infoLight,
  },
  text: {
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  textSm: {
    fontSize: TYPOGRAPHY.sizes.xs,
  },
  textMd: {
    fontSize: TYPOGRAPHY.sizes.sm,
  },
});

const textStyles = StyleSheet.create({
  default: {
    color: COLORS.textSecondary,
  },
  success: {
    color: COLORS.success,
  },
  warning: {
    color: COLORS.warning,
  },
  danger: {
    color: COLORS.danger,
  },
  gold: {
    color: COLORS.goldDark,
  },
  info: {
    color: COLORS.info,
  },
});
