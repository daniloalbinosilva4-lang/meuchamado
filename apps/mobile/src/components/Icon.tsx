import React from 'react';
import { Text, View } from './native.js';

const GLYPH_MAP: Record<string, string> = {
  // Navigation & Core
  home: '⌂',
  'home-outline': '⌂',
  compass: '🧭',
  'compass-outline': '🧭',
  sparkles: '✦',
  'sparkles-outline': '✧',
  people: '👥',
  'people-outline': '👥',
  person: '👤',
  'person-outline': '👤',
  grid: '⊞',
  'grid-outline': '⊞',
  checkbox: '☑',
  'checkbox-outline': '☐',
  'person-add': '＋',
  'person-add-outline': '＋',
  'chevron-back': '‹',
  'repeat-outline': '⇄',
  'user-check': '✓',
  users: '👥',
  droplet: '💧',
  'book-open': '📖',
  'heart-handshake': '🤝',
  award: '🎖',
  calendar: '📅',
  star: '★',
  'star-outline': '☆',
  crown: '👑',
  chatbubble: '💬',
  settings: '⚙',
  logout: '⎋',
  camera: '📷',
  'camera-outline': '📷',
  trash: '🗑',
};

export interface IconProps {
  name: string;
  size?: number;
  color?: string;
  testID?: string;
}

export const Icon: React.FC<IconProps> = ({
  name,
  size = 22,
  color = '#1E293B',
  testID,
}) => {
  const resolvedTestID = testID || `icon_${name}`;
  const baseName = name.endsWith('-outline') ? name.replace(/-outline$/, '') : name;
  const glyph = GLYPH_MAP[name] || GLYPH_MAP[baseName] || (name.length === 1 ? name : '✦');

  return React.createElement(
    View,
    {
      testID: resolvedTestID,
      style: {
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
      },
    },
    React.createElement(
      Text,
      {
        style: {
          color,
          fontSize: Math.round(size * 0.82),
          lineHeight: size,
          textAlign: 'center',
        },
      },
      glyph
    )
  );
};
