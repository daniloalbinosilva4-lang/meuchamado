import React from 'react';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Header } from '../../components/Header.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from '../../components/native.js';
import { ProgressBar } from '../../components/ProgressBar.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { SpiritualGiftsTestResult } from '../../types/gifts.js';
import { safeUseState } from '../../utils/state.js';

export interface GiftsResultScreenProps {
  result: SpiritualGiftsTestResult;
  onRetake: () => void;
  onGoHome: () => void;
  onRetrySync?: () => Promise<void>;
  testID?: string;
}

export const GiftsResultScreen: React.FC<GiftsResultScreenProps> = ({
  result,
  onRetake,
  onGoHome,
  onRetrySync,
  testID = 'screen_gifts_result',
}) => {
  const [isRetrying, setIsRetrying] = safeUseState(false);

  const handleRetry = async () => {
    if (!onRetrySync) return;
    setIsRetrying(true);
    try {
      await onRetrySync();
    } finally {
      setIsRetrying(false);
    }
  };

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Seu Perfil de Dons',
      subtitle: 'Seus principais dons e chamado ministerial',
      testID: 'gifts_result_header',
    }),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },

      // Status Real de Sincronização
      result.syncStatus === 'synced' &&
        React.createElement(
          View,
          { style: styles.syncBannerSuccess, testID: 'banner_sync_success' },
          React.createElement(
            Text,
            { style: styles.syncTextSuccess },
            '✓ Resultado salvo e sincronizado com a igreja.'
          )
        ),

      result.syncStatus === 'pending_link' &&
        React.createElement(
          View,
          { style: styles.syncBannerPending, testID: 'banner_sync_pending' },
          React.createElement(
            Text,
            { style: styles.syncTextPending },
            '⏳ Salvo no seu dispositivo. Aguardando vínculo pastoral para sincronizar com a liderança.'
          )
        ),

      result.syncStatus === 'sync_failed' &&
        React.createElement(
          View,
          { style: styles.syncBannerFailed, testID: 'banner_sync_failed' },
          React.createElement(
            Text,
            { style: styles.syncTextFailed },
            '⚠️ Salvo no seu dispositivo. Falha na sincronização remota.'
          ),
          onRetrySync &&
            React.createElement(
              View,
              { style: { marginTop: SPACING.xs } },
              React.createElement(Button, {
                label: 'Tentar sincronizar novamente',
                onPress: handleRetry,
                variant: 'outline',
                size: 'sm',
                loading: isRetrying,
                testID: 'btn_retry_sync',
              })
            )
        ),

      // Top 3 Section Heading
      React.createElement(Text, { style: styles.sectionTitle }, 'Seus Principais Dons Espirituais'),

      // Top 3 Cards
      result.topGifts.map((gift, idx) =>
        React.createElement(
          Card,
          {
            key: gift.id,
            variant: idx === 0 ? 'goldBordered' : 'default',
            padding: 'md',
          },
          React.createElement(
            View,
            { style: styles.giftHeader },
            React.createElement(
              Text,
              { style: styles.giftRank },
              `#${idx + 1} ${gift.name}`
            ),
            React.createElement(Badge, {
              label: `${gift.percentage}% afinidade`,
              variant: idx === 0 ? 'gold' : 'info',
              size: 'sm',
            })
          ),
          React.createElement(ProgressBar, {
            percentage: gift.percentage,
            height: 8,
          }),
          gift.ministrySuggestions && gift.ministrySuggestions.length > 0 &&
            React.createElement(
              Text,
              { style: styles.ministrySuggestionText },
              `Áreas sugeridas: ${gift.ministrySuggestions.slice(0, 2).join(', ')}`
            )
        )
      ),

      // Recommended Ministries Card
      result.recommendedMinistries && result.recommendedMinistries.length > 0 &&
        React.createElement(
          Card,
          { variant: 'goldBordered', padding: 'lg' },
          React.createElement(
            Text,
            { style: styles.cardTitle },
            'Ministérios Recomendados para Você'
          ),
          React.createElement(
            View,
            { style: styles.tagsContainer },
            result.recommendedMinistries.map((ministry, i) =>
              React.createElement(
                View,
                { key: i, style: styles.tag },
                React.createElement(Text, { style: styles.tagText }, ministry)
              )
            )
          )
        ),

      // All 18 gifts breakdown
      React.createElement(Text, { style: styles.sectionTitle }, 'Todos os 18 Dons Avaliados'),
      React.createElement(
        Card,
        { variant: 'default', padding: 'md' },
        result.scores.map((s) =>
          React.createElement(
            View,
            { key: s.id, style: styles.allScoreItem },
            React.createElement(
              View,
              { style: styles.allScoreHeader },
              React.createElement(Text, { style: styles.allScoreName }, s.name),
              React.createElement(Text, { style: styles.allScoreValue }, `${s.percentage}%`)
            ),
            React.createElement(ProgressBar, {
              percentage: s.percentage,
              height: 4,
            })
          )
        )
      ),

      // Action Buttons
      React.createElement(
        View,
        { style: styles.actionsContainer },
        React.createElement(Button, {
          label: 'Voltar ao Início',
          onPress: onGoHome,
          variant: 'primary',
          testID: 'btn_result_go_home',
        }),
        React.createElement(
          View,
          { style: styles.retakeWrapper },
          React.createElement(Button, {
            label: 'Refazer Teste',
            onPress: onRetake,
            variant: 'outline',
            testID: 'btn_result_retake',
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
    padding: SPACING.lg,
  },
  syncBannerSuccess: {
    backgroundColor: COLORS.successLight,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.success,
    marginBottom: SPACING.md,
  },
  syncTextSuccess: {
    color: '#065F46',
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  syncBannerPending: {
    backgroundColor: COLORS.surfaceCardMuted,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    marginBottom: SPACING.md,
  },
  syncTextPending: {
    color: COLORS.navy,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  syncBannerFailed: {
    backgroundColor: COLORS.dangerLight,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.danger,
    marginBottom: SPACING.md,
  },
  syncTextFailed: {
    color: COLORS.danger,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.sizes.lg,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  giftHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  giftRank: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  ministrySuggestionText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    marginTop: SPACING.xs,
  },
  cardTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.sm,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tag: {
    backgroundColor: COLORS.surfaceCardMuted,
    borderWidth: 1,
    borderColor: COLORS.goldLight,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
  },
  tagText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.navyDark,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  allScoreItem: {
    marginBottom: SPACING.sm,
  },
  allScoreHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  allScoreName: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textPrimary,
  },
  allScoreValue: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.textSecondary,
  },
  actionsContainer: {
    marginTop: SPACING.xl,
    marginBottom: SPACING.xxl,
  },
  retakeWrapper: {
    marginTop: SPACING.sm,
  },
});
