import React from 'react';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens.js';
import { Button } from './Button.js';
import { Icon } from './Icon.js';
import { StyleSheet, Text, View } from './native.js';

export interface EmptyStateProps {
  title: string;
  description: string;
  iconName?: string;
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  iconName = 'information-circle-outline',
  actionLabel,
  onAction,
  testID,
}) => {
  return React.createElement(
    View,
    {
      testID,
      style: styles.container,
    },
    React.createElement(
      View,
      { style: styles.iconWrapper },
      React.createElement(Icon, {
        name: iconName,
        size: 32,
        color: COLORS.navy,
      })
    ),
    React.createElement(Text, { style: styles.title }, title),
    React.createElement(Text, { style: styles.description }, description),
    actionLabel && onAction
      ? React.createElement(
          View,
          { style: styles.actionWrapper },
          React.createElement(Button, {
            label: actionLabel,
            onPress: onAction,
            variant: 'outline',
            size: 'sm',
          })
        )
      : null
  );
};

const styles = StyleSheet.create({
  container: {
    padding: SPACING.xl,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surfaceCardMuted,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.borderLight,
    marginVertical: SPACING.md,
  },
  iconWrapper: {
    width: 56,
    height: 56,
    borderRadius: RADII.full,
    backgroundColor: COLORS.surfaceCard,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  title: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    textAlign: 'center',
    marginBottom: SPACING.xs,
  },
  description: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 280,
  },
  actionWrapper: {
    marginTop: SPACING.md,
  },
});
