import React from 'react';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens.js';
import { StyleSheet, Text, TextInput, View } from './native.js';

export interface InputProps {
  label?: string;
  placeholder?: string;
  value: string;
  onChangeText: (text: string) => void;
  secureTextEntry?: boolean;
  error?: string | null;
  helperText?: string | null;
  keyboardType?: 'default' | 'email-address' | 'numeric' | 'phone-pad';
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoCorrect?: boolean;
  autoComplete?: string;
  textContentType?: string;
  disabled?: boolean;
  testID?: string;
}

export const Input: React.FC<InputProps> = ({
  label,
  placeholder,
  value,
  onChangeText,
  secureTextEntry = false,
  error,
  helperText,
  keyboardType = 'default',
  autoCapitalize = 'none',
  autoCorrect = false,
  autoComplete,
  textContentType,
  disabled = false,
  testID,
}) => {
  return React.createElement(
    View,
    { style: styles.container },
    label && React.createElement(Text, { style: styles.label }, label),
    React.createElement(TextInput, {
      testID,
      placeholder,
      placeholderTextColor: COLORS.textMuted,
      value,
      onChangeText,
      secureTextEntry,
      keyboardType,
      autoCapitalize,
      autoCorrect,
      autoComplete,
      textContentType,
      editable: !disabled,
      style: [
        styles.input,
        error ? styles.inputError : null,
        disabled ? styles.inputDisabled : null,
      ],
    }),
    error
      ? React.createElement(Text, { style: styles.errorText }, error)
      : helperText
      ? React.createElement(Text, { style: styles.helperText }, helperText)
      : null
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: SPACING.md,
    width: '100%',
  },
  label: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: COLORS.textPrimary,
    marginBottom: SPACING.xs,
  },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.borderLight,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    fontSize: TYPOGRAPHY.sizes.md,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surfaceCard,
  },
  inputError: {
    borderColor: COLORS.danger,
  },
  inputDisabled: {
    backgroundColor: COLORS.surfaceCardMuted,
    color: COLORS.textMuted,
  },
  errorText: {
    color: COLORS.danger,
    fontSize: TYPOGRAPHY.sizes.xs,
    marginTop: 4,
  },
  helperText: {
    color: COLORS.textMuted,
    fontSize: TYPOGRAPHY.sizes.xs,
    marginTop: 4,
  },
});
