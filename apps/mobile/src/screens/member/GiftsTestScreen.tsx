import React from 'react';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Header } from '../../components/Header.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from '../../components/native.js';
import { ProgressBar } from '../../components/ProgressBar.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { GiftAnswer, GiftQuestion, LikertScore } from '../../types/gifts.js';
import { safeUseState } from '../../utils/state.js';

export interface GiftsTestScreenProps {
  questions: GiftQuestion[];
  initialAnswers?: GiftAnswer[];
  onComplete: (answers: GiftAnswer[]) => Promise<void>;
  onSaveDraft?: (answers: GiftAnswer[]) => Promise<void>;
  onBack?: () => void;
  testID?: string;
}

export const GiftsTestScreen: React.FC<GiftsTestScreenProps> = ({
  questions,
  initialAnswers = [],
  onComplete,
  onSaveDraft,
  onBack,
  testID = 'screen_gifts_test',
}) => {
  const [answersMap, setAnswersMap] = safeUseState<Map<number, LikertScore>>(
    new Map(initialAnswers.map((a) => [a.questionId, a.score]))
  );
  const [currentIndex, setCurrentIndex] = safeUseState(0);
  const [isFinishing, setIsFinishing] = safeUseState(false);

  const currentQuestion = questions[currentIndex] || questions[0];
  const totalQuestions = questions.length;
  const answeredCount = answersMap.size;
  const progressPercent = Math.round((answeredCount / totalQuestions) * 100);
  const selectedScore = answersMap.get(currentQuestion.id);

  const handleSelectScore = (score: LikertScore) => {
    const updated = new Map(answersMap);
    updated.set(currentQuestion.id, score);
    setAnswersMap(updated);

    const answersList: GiftAnswer[] = Array.from(updated.entries()).map(([qId, s]) => ({
      questionId: qId,
      score: s,
    }));

    if (onSaveDraft) {
      onSaveDraft(answersList).catch(() => {});
    }

    if (currentIndex < totalQuestions - 1) {
      setCurrentIndex((prev) => prev + 1);
    }
  };

  const handleFinish = async () => {
    setIsFinishing(true);
    try {
      const answersList: GiftAnswer[] = Array.from(answersMap.entries()).map(([qId, s]) => ({
        questionId: qId,
        score: s,
      }));
      await onComplete(answersList);
    } finally {
      setIsFinishing(false);
    }
  };

  const likertLabels = [
    { score: 3 as LikertScore, label: '3 - Muito (Identifica-me perfeitamente / Frequente)' },
    { score: 2 as LikertScore, label: '2 - Algum (Aplica-se em parte / Ocasional)' },
    { score: 1 as LikertScore, label: '1 - Pouco (Aplica-se raramente / Mínimo)' },
    { score: 0 as LikertScore, label: '0 - Nada (Não se aplica / Nunca)' },
  ];

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Teste de Dons',
      subtitle: `Questão ${currentIndex + 1} de ${totalQuestions}`,
      showBackButton: Boolean(onBack),
      onBack,
      testID: 'gifts_test_header',
    }),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },
      // Progress Bar
      React.createElement(
        View,
        { style: styles.progressWrapper },
        React.createElement(ProgressBar, {
          percentage: progressPercent,
          showLabel: true,
          testID: 'gifts_progress_bar',
        })
      ),

      // Question Card
      React.createElement(
        Card,
        { variant: 'goldBordered', padding: 'lg', testID: 'question_card' },
        React.createElement(
          Text,
          { style: styles.questionNumber },
          `Pergunta ${currentIndex + 1} de ${totalQuestions}`
        ),
        React.createElement(Text, { style: styles.questionText }, currentQuestion.text),
        React.createElement(
          View,
          { style: styles.optionsContainer },
          likertLabels.map((item) => {
            const isSelected = selectedScore === item.score;
            return React.createElement(
              TouchableOpacity,
              {
                key: item.score,
                testID: `option_score_${item.score}`,
                onPress: () => handleSelectScore(item.score),
                style: [styles.optionButton, isSelected ? styles.optionButtonActive : null],
                activeOpacity: 0.7,
              },
              React.createElement(
                Text,
                {
                  style: [styles.optionText, isSelected ? styles.optionTextActive : null],
                },
                item.label
              )
            );
          })
        )
      ),

      // Navigation Buttons
      React.createElement(
        View,
        { style: styles.navControls },
        React.createElement(Button, {
          label: 'Anterior',
          onPress: () => setCurrentIndex((prev) => Math.max(0, prev - 1)),
          variant: 'outline',
          disabled: currentIndex === 0,
          testID: 'btn_prev_question',
        }),
        currentIndex === totalQuestions - 1
          ? React.createElement(Button, {
              label: 'Concluir Teste',
              onPress: handleFinish,
              variant: 'secondary',
              loading: isFinishing,
              disabled: selectedScore === undefined,
              testID: 'btn_finish_gifts',
            })
          : React.createElement(Button, {
              label: 'Próxima',
              onPress: () => setCurrentIndex((prev) => Math.min(totalQuestions - 1, prev + 1)),
              variant: 'primary',
              disabled: selectedScore === undefined,
              testID: 'btn_next_question',
            })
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
  progressWrapper: {
    marginBottom: SPACING.lg,
  },
  questionNumber: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.goldDark,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  questionText: {
    fontSize: TYPOGRAPHY.sizes.lg,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
    marginBottom: SPACING.xl,
    lineHeight: 26,
  },
  optionsContainer: {
    gap: SPACING.sm,
  },
  optionButton: {
    borderWidth: 1.5,
    borderColor: COLORS.borderLight,
    borderRadius: RADII.md,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    backgroundColor: COLORS.surfaceCard,
    marginBottom: SPACING.xs,
  },
  optionButtonActive: {
    borderColor: COLORS.gold,
    backgroundColor: COLORS.goldLight,
  },
  optionText: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  optionTextActive: {
    color: COLORS.navyDark,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  navControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SPACING.xl,
  },
});
