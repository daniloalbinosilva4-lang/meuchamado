import React from 'react';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens.js';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity } from './native.js';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  icon?: string;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityRole?: string;
}

export const Button: React.FC<ButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  testID,
  accessibilityLabel,
  accessibilityRole = 'button',
}) => {
  const isInteractive = !disabled && !loading;

  return React.createElement(
    TouchableOpacity,
    {
      testID,
      accessibilityLabel: accessibilityLabel || label,
      accessibilityRole: accessibilityRole as any,
      accessibilityState: { disabled: !isInteractive, busy: loading },
      hitSlop: size === 'sm' ? { top: 8, bottom: 8, left: 8, right: 8 } : undefined,
      disabled: !isInteractive,
      onPress: isInteractive ? onPress : undefined,
      style: [styles.base, styles[variant], styles[size], disabled && styles.disabled],
    },
    loading
      ? React.createElement(ActivityIndicator, {
          color: variant === 'secondary' ? COLORS.navyDark : COLORS.surfaceCard,
          size: 'small',
        })
      : React.createElement(
          Text,
          {
            numberOfLines: 1,
            ellipsizeMode: 'tail',
            style: [styles.text, textStyles[variant], disabled && styles.textDisabled],
          },
          label
        )
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: {
    backgroundColor: COLORS.navy,
  },
  secondary: {
    backgroundColor: COLORS.gold,
  },
  outline: {
    backgroundColor: COLORS.surfaceCard,
    borderColor: COLORS.navy,
    borderWidth: 1.5,
  },
  ghost: {
    backgroundColor: 'transparent',
  },
  danger: {
    backgroundColor: COLORS.danger,
  },
  sm: {
    minHeight: 40,
    paddingVertical: SPACING.sm + 2,
    paddingHorizontal: SPACING.md + 2,
  },
  md: {
    minHeight: 46,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
  },
  lg: {
    minHeight: 52,
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.xxl,
  },
  disabled: {
    opacity: 0.5,
    backgroundColor: COLORS.borderLight,
    borderColor: 'transparent',
  },
  text: {
    fontWeight: TYPOGRAPHY.weights.semibold,
    textAlign: 'center',
    fontSize: TYPOGRAPHY.sizes.md,
  },
  textDisabled: {
    color: COLORS.textMuted,
  },
});

const textStyles = StyleSheet.create({
  primary: {
    color: COLORS.surfaceCard,
  },
  secondary: {
    color: COLORS.navyDark,
  },
  outline: {
    color: COLORS.navy,
  },
  ghost: {
    color: COLORS.textSecondary,
  },
  danger: {
    color: COLORS.surfaceCard,
  },
});
