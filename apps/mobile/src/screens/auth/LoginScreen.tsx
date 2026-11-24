import React from 'react';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Input } from '../../components/Input.js';
import { BrandLogo } from '../../components/BrandLogo.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from '../../components/native.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { safeUseState } from '../../utils/state.js';

export interface LoginScreenProps {
  onLogin: (email: string, password: string) => Promise<void>;
  isLoading?: boolean;
  errorMessage?: string | null;
  testID?: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLogin,
  isLoading = false,
  errorMessage = null,
  testID = 'screen_login',
}) => {
  const [email, setEmail] = safeUseState('');
  const [password, setPassword] = safeUseState('');
  const [validationError, setValidationError] = safeUseState<string | null>(null);
  const [localError, setLocalError] = safeUseState<string | null>(null);
  const [localLoading, setLocalLoading] = safeUseState(false);

  const effectiveLoading = isLoading || localLoading;
  const displayedError = validationError || localError || errorMessage;

  const handleSubmit = async () => {
    if (effectiveLoading) return;
    setValidationError(null);
    setLocalError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setValidationError('Por favor, informe seu e-mail.');
      return;
    }
    if (!password) {
      setValidationError('Por favor, informe sua senha.');
      return;
    }

    setLocalLoading(true);
    try {
      await onLogin(trimmedEmail, password);
    } catch (err: any) {
      setLocalError(err?.message || 'Falha na autenticação. Verifique suas credenciais.');
    } finally {
      setLocalLoading(false);
    }
  };

  const handleEmailChange = (text: string) => {
    setEmail(text);
    if (validationError || localError) {
      setValidationError(null);
      setLocalError(null);
    }
  };

  const handlePasswordChange = (text: string) => {
    setPassword(text);
    if (validationError || localError) {
      setValidationError(null);
      setLocalError(null);
    }
  };

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(
      ScrollView,
      {
        contentContainerStyle: styles.scrollContent,
        keyboardShouldPersistTaps: 'handled',
      },
      React.createElement(
        View,
        { style: styles.brandContainer },
        React.createElement(BrandLogo, {
          size: 'xl',
          showText: true,
          showTagline: true,
          theme: 'light',
          testID: 'login_brand_logo',
        })
      ),
      React.createElement(
        Card,
        { variant: 'goldBordered', padding: 'xl' },
        displayedError &&
          React.createElement(
            View,
            { style: styles.errorBanner, testID: 'login_error_banner' },
            React.createElement(Text, { style: styles.errorText }, displayedError)
          ),
        React.createElement(Input, {
          label: 'E-mail',
          placeholder: 'seu@email.com',
          value: email,
          onChangeText: handleEmailChange,
          keyboardType: 'email-address',
          autoCapitalize: 'none',
          autoCorrect: false,
          autoComplete: 'email',
          textContentType: 'emailAddress',
          testID: 'input_email',
        }),
        React.createElement(Input, {
          label: 'Senha',
          placeholder: '••••••••',
          value: password,
          onChangeText: handlePasswordChange,
          secureTextEntry: true,
          autoCapitalize: 'none',
          autoCorrect: false,
          autoComplete: 'password',
          textContentType: 'password',
          testID: 'input_password',
        }),
        React.createElement(
          View,
          { style: styles.submitWrapper },
          React.createElement(Button, {
            label: 'Entrar na Plataforma',
            onPress: handleSubmit,
            variant: 'primary',
            loading: effectiveLoading,
            disabled: effectiveLoading,
            testID: 'btn_login_submit',
          })
        )
      )
    )
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundLight,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.xxxl,
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: SPACING.xxl,
  },
  title: {
    fontSize: TYPOGRAPHY.sizes.hero,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    letterSpacing: 1.5,
  },
  tagline: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.goldDark,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  errorBanner: {
    backgroundColor: COLORS.dangerLight,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    marginBottom: SPACING.md,
  },
  errorText: {
    color: COLORS.danger,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  submitWrapper: {
    marginTop: SPACING.sm,
  },
});
