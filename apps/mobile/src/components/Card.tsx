import React from 'react';
import { COLORS, RADII, SPACING } from '../theme/tokens.js';
import { StyleSheet, TouchableOpacity, View } from './native.js';

export interface CardProps {
  children?: React.ReactNode;
  variant?: 'default' | 'elevated' | 'goldBordered' | 'navy';
  padding?: keyof typeof SPACING;
  onPress?: () => void;
  style?: any;
  testID?: string;
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = 'default',
  padding = 'lg',
  onPress,
  style,
  testID,
}) => {
  const cardStyle = [
    styles.base,
    styles[variant],
    { padding: SPACING[padding] },
    style,
  ];

  if (onPress) {
    return React.createElement(
      TouchableOpacity,
      {
        testID,
        onPress,
        activeOpacity: 0.85,
        style: cardStyle,
      },
      children
    );
  }

  return React.createElement(
    View,
    {
      testID,
      style: cardStyle,
    },
    children
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: RADII.lg,
    marginVertical: SPACING.xs,
  },
  default: {
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  elevated: {
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    shadowColor: '#0F172A',
    shadowOpacity: 0.07,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  goldBordered: {
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  navy: {
    backgroundColor: COLORS.navy,
  },
});
