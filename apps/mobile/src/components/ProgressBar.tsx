import React from 'react';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens.js';
import { StyleSheet, Text, View } from './native.js';

export interface ProgressBarProps {
  percentage: number;
  height?: number;
  color?: string;
  trackColor?: string;
  showLabel?: boolean;
  testID?: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  percentage,
  height = 8,
  color = COLORS.gold,
  trackColor = COLORS.borderLight,
  showLabel = false,
  testID,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(percentage * 100) / 100));

  return React.createElement(
    View,
    {
      testID,
      style: styles.container,
    },
    showLabel &&
      React.createElement(
        View,
        { style: styles.labelContainer },
        React.createElement(Text, { style: styles.labelText }, `${clamped}% concluído`)
      ),
    React.createElement(
      View,
      {
        style: [styles.track, { height, backgroundColor: trackColor }],
      },
      React.createElement(View, {
        style: [
          styles.fill,
          {
            width: `${clamped}%`,
            height,
            backgroundColor: color,
          },
        ],
      })
    )
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    marginVertical: SPACING.xs,
  },
  labelContainer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 4,
  },
  labelText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  track: {
    borderRadius: RADII.full,
    overflow: 'hidden',
    width: '100%',
  },
  fill: {
    borderRadius: RADII.full,
  },
});
