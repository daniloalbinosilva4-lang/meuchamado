import React from 'react';
import { Image, StyleSheet, Text, View } from './native.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens.js';

export interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showText?: boolean;
  showTagline?: boolean;
  theme?: 'light' | 'dark';
  testID?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showText = true,
  showTagline = false,
  theme = 'light',
  testID = 'brand_logo',
}) => {
  const isDark = theme === 'dark';

  const dimensions = {
    sm: { icon: 28, text: TYPOGRAPHY.sizes.sm, tagline: 9 },
    md: { icon: 38, text: TYPOGRAPHY.sizes.lg, tagline: 10 },
    lg: { icon: 56, text: TYPOGRAPHY.sizes.xl, tagline: 11 },
    xl: { icon: 72, text: TYPOGRAPHY.sizes.hero, tagline: 12 },
  }[size];

  // Referência estática compatível com Expo e React Native packager
  const logoSource = require('../../assets/icon.png');

  return React.createElement(
    View,
    {
      testID,
      style: styles.container,
    },
    React.createElement(
      View,
      {
        style: [
          styles.iconWrapper,
          {
            width: dimensions.icon,
            height: dimensions.icon,
            borderRadius: dimensions.icon * 0.25,
          },
        ],
      },
      React.createElement(Image, {
        source: logoSource,
        style: {
          width: dimensions.icon,
          height: dimensions.icon,
          borderRadius: dimensions.icon * 0.25,
        },
        resizeMode: 'contain',
        accessibilityLabel: 'Logotipo Meu Chamado',
      })
    ),
    showText &&
      React.createElement(
        View,
        { style: styles.textContainer },
        React.createElement(
          Text,
          {
            style: [
              styles.brandName,
              {
                fontSize: dimensions.text,
                color: isDark ? COLORS.surfaceCard : COLORS.textPrimary,
              },
            ],
          },
          'Meu Chamado'
        ),
        showTagline &&
          React.createElement(
            Text,
            {
              style: [
                styles.tagline,
                {
                  fontSize: dimensions.tagline,
                  color: isDark ? COLORS.goldLight : COLORS.goldDark,
                },
              ],
            },
            'DO ENCONTRO À MULTIPLICAÇÃO'
          )
      )
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  iconWrapper: {
    overflow: 'hidden',
    backgroundColor: COLORS.navy,
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 55, 0.4)',
  },
  textContainer: {
    justifyContent: 'center',
  },
  brandName: {
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  tagline: {
    fontWeight: '700',
    letterSpacing: 1.2,
    marginTop: 2,
  },
});
