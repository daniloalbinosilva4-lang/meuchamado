import React from 'react';
import { COLORS, RADII, TYPOGRAPHY } from '../theme/tokens.js';
import { Image, StyleSheet, Text, TouchableOpacity, View } from './native.js';
import { Icon } from './Icon.js';

export interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: number;
  editable?: boolean;
  onPress?: () => void;
  testID?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  avatarUrl,
  size = 44,
  editable = false,
  onPress,
  testID,
}) => {
  const getInitials = (n: string): string => {
    if (!n) return '?';
    const parts = n.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const fontSize = Math.round(size * 0.4);
  const badgeSize = Math.max(18, Math.round(size * 0.32));

  const content = React.createElement(
    View,
    {
      testID,
      style: [
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: RADII.full,
        },
      ],
    },
    avatarUrl
      ? React.createElement(Image, {
          source: { uri: avatarUrl },
          style: {
            width: size,
            height: size,
            borderRadius: RADII.full,
          },
          resizeMode: 'cover',
        })
      : React.createElement(
          Text,
          {
            style: [styles.initials, { fontSize }],
          },
          getInitials(name)
        ),
    editable &&
      React.createElement(
        View,
        {
          style: [
            styles.editBadge,
            {
              width: badgeSize,
              height: badgeSize,
              borderRadius: badgeSize / 2,
            },
          ],
          testID: `${testID || 'avatar'}_edit_badge`,
        },
        React.createElement(Icon, {
          name: 'camera',
          size: Math.round(badgeSize * 0.6),
          color: COLORS.surfaceCard,
        })
      )
  );

  if (onPress) {
    return React.createElement(
      TouchableOpacity,
      {
        onPress,
        activeOpacity: 0.8,
        testID: `${testID || 'avatar'}_touchable`,
      },
      content
    );
  }

  return content;
};

const styles = StyleSheet.create({
  avatar: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.gold,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  initials: {
    color: COLORS.surfaceCard,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  editBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: COLORS.gold,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.surfaceCard,
  },
});
