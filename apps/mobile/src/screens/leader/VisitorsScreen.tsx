import React from 'react';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { EmptyState } from '../../components/EmptyState.js';
import { Header } from '../../components/Header.js';
import { Input } from '../../components/Input.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from '../../components/native.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { VisitorRecord } from '../../types/pastoral.js';
import { formatDate } from '../../utils/dateFormatter.js';
import { safeUseState } from '../../utils/state.js';

export interface VisitorsScreenProps {
  visitors: VisitorRecord[];
  onConvertVisitor: (visitorId: string) => Promise<void>;
  onRegisterContact?: (
    visitorId: string,
    params: {
      channel: 'whatsapp' | 'phone_call' | 'in_person';
      outcome: 'contacted' | 'message_sent' | 'no_answer';
      notes?: string;
    },
  ) => Promise<void>;
  onBack?: () => void;
  testID?: string;
}

export const VisitorsScreen: React.FC<VisitorsScreenProps> = ({
  visitors,
  onConvertVisitor,
  onRegisterContact,
  onBack,
  testID = 'screen_visitors',
}) => {
  const [convertingId, setConvertingId] = safeUseState<string | null>(null);
  const [filterMode, setFilterMode] = safeUseState<'all' | 'pending' | 'contacted'>('all');
  const [contactTargetId, setContactTargetId] = safeUseState<string | null>(null);
  const [contactChannel, setContactChannel] = safeUseState<'whatsapp' | 'phone_call' | 'in_person'>('whatsapp');
  const [contactOutcome, setContactOutcome] = safeUseState<'contacted' | 'message_sent' | 'no_answer'>('contacted');
  const [contactNotes, setContactNotes] = safeUseState('');
  const [savingContact, setSavingContact] = safeUseState(false);
  const [feedback, setFeedback] = safeUseState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleConvert = async (id: string) => {
    setConvertingId(id);
    setFeedback(null);
    try {
      await onConvertVisitor(id);
      setFeedback({ type: 'success', text: 'Visitante integrado como membro com sucesso!' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Falha ao converter visitante.' });
    } finally {
      setConvertingId(null);
    }
  };

  const handleSaveContact = async (visitorId: string) => {
    if (!onRegisterContact) return;
    setSavingContact(true);
    setFeedback(null);
    try {
      await onRegisterContact(visitorId, {
        channel: contactChannel,
        outcome: contactOutcome,
        notes: contactNotes.trim() || undefined,
      });
      setContactTargetId(null);
      setContactNotes('');
      setFeedback({ type: 'success', text: 'Tentativa de acolhimento registrada!' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Não foi possível registrar o contato.' });
    } finally {
      setSavingContact(false);
    }
  };

  const filteredVisitors = visitors.filter((v) => {
    if (filterMode === 'pending') return v.status === 'visited' && v.wantsContact;
    if (filterMode === 'contacted') return v.status === 'contacted' || v.status === 'integrated';
    return true;
  });

  const statusBadges = {
    visited: { label: 'Aguardando Acolhimento', variant: 'info' as const },
    contacted: { label: 'Contatado', variant: 'warning' as const },
    integrated: { label: 'Integrando', variant: 'gold' as const },
    converted: { label: 'Membro', variant: 'success' as const },
  };

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Visitantes Recentes',
      subtitle: `${visitors.length} visitantes cadastrados`,
      showBackButton: Boolean(onBack),
      onBack,
      testID: 'visitors_header',
    }),
    visitors.length > 0 &&
      React.createElement(
        View,
        { style: styles.filterRow, testID: 'visitors_filter_bar' },
        [
          { key: 'all' as const, label: `Todos (${visitors.length})` },
          {
            key: 'pending' as const,
            label: `Aguardando (${visitors.filter((v) => v.status === 'visited' && v.wantsContact).length})`,
          },
          {
            key: 'contacted' as const,
            label: `Contatados (${visitors.filter((v) => v.status === 'contacted').length})`,
          },
        ].map((f) =>
          React.createElement(
            TouchableOpacity,
            {
              key: f.key,
              testID: `filter_visitors_${f.key}`,
              onPress: () => setFilterMode(f.key),
              style: [styles.filterPill, filterMode === f.key ? styles.filterPillActive : null],
            },
            React.createElement(
              Text,
              { style: [styles.filterPillText, filterMode === f.key ? styles.filterPillTextActive : null] },
              f.label
            )
          )
        )
      ),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },
      feedback &&
        React.createElement(
          View,
          { style: feedback.type === 'success' ? styles.feedbackSuccess : styles.feedbackError },
          React.createElement(
            Text,
            { style: feedback.type === 'success' ? styles.feedbackSuccessText : styles.feedbackErrorText },
            feedback.text
          )
        ),
      filteredVisitors.length > 0
        ? filteredVisitors.map((v) =>
            React.createElement(
              Card,
              {
                key: v.id,
                variant: v.status === 'visited' && v.wantsContact ? 'goldBordered' : 'default',
                padding: 'md',
                testID: `visitor_card_${v.id}`,
              },
              React.createElement(
                View,
                { style: styles.visitorHeader },
                React.createElement(Text, { style: styles.visitorName }, v.fullName),
                React.createElement(
                  Badge,
                  statusBadges[v.status] || statusBadges.visited
                )
              ),
              React.createElement(
                View,
                { style: styles.metaBadgesRow },
                React.createElement(Badge, {
                  label: v.wantsContact ? 'LGPD: Contato autorizado' : 'LGPD: Sem contato',
                  variant: v.wantsContact ? 'success' : 'default',
                  size: 'sm',
                }),
                v.howDidYouHear &&
                  React.createElement(Badge, {
                    label: v.howDidYouHear,
                    variant: 'info',
                    size: 'sm',
                  })
              ),
              React.createElement(
                Text,
                { style: styles.metaLine },
                `Visita em: ${formatDate(v.visitDate)}`
              ),
              v.phone &&
                React.createElement(Text, { style: styles.metaLine }, `Telefone/WhatsApp: ${v.phone}`),
              v.notes &&
                React.createElement(Text, { style: styles.notesLine }, `Último registro: ${v.notes}`),
              v.status !== 'converted' &&
                React.createElement(
                  View,
                  { style: styles.actionsRow },
                  onRegisterContact &&
                    v.wantsContact &&
                    React.createElement(Button, {
                      label: contactTargetId === v.id ? 'Fechar' : 'Registrar Contato',
                      onPress: () => setContactTargetId((prev) => (prev === v.id ? null : v.id)),
                      variant: 'primary',
                      size: 'sm',
                      testID: `btn_contact_visitor_${v.id}`,
                    }),
                  React.createElement(Button, {
                    label: 'Converter em Membro',
                    onPress: () => handleConvert(v.id),
                    variant: 'outline',
                    size: 'sm',
                    loading: convertingId === v.id,
                    testID: `btn_convert_visitor_${v.id}`,
                  })
                ),
              contactTargetId === v.id &&
                onRegisterContact &&
                React.createElement(
                  View,
                  { style: styles.contactFormBox, testID: `visitor_contact_form_${v.id}` },
                  React.createElement(Text, { style: styles.contactFormTitle }, 'Registrar Tentativa de Acolhimento'),
                  React.createElement(
                    View,
                    { style: styles.chipsRow },
                    [
                      { key: 'whatsapp' as const, label: 'WhatsApp' },
                      { key: 'phone_call' as const, label: 'Ligação' },
                      { key: 'in_person' as const, label: 'Presencial' },
                    ].map((ch) =>
                      React.createElement(
                        TouchableOpacity,
                        {
                          key: ch.key,
                          onPress: () => setContactChannel(ch.key),
                          style: [styles.chip, contactChannel === ch.key ? styles.chipActive : null],
                        },
                        React.createElement(
                          Text,
                          { style: [styles.chipText, contactChannel === ch.key ? styles.chipTextActive : null] },
                          ch.label
                        )
                      )
                    )
                  ),
                  React.createElement(
                    View,
                    { style: styles.chipsRow },
                    [
                      { key: 'contacted' as const, label: 'Conversou' },
                      { key: 'message_sent' as const, label: 'Mensagem enviada' },
                      { key: 'no_answer' as const, label: 'Sem resposta' },
                    ].map((oc) =>
                      React.createElement(
                        TouchableOpacity,
                        {
                          key: oc.key,
                          onPress: () => setContactOutcome(oc.key),
                          style: [styles.chip, contactOutcome === oc.key ? styles.chipActive : null],
                        },
                        React.createElement(
                          Text,
                          { style: [styles.chipText, contactOutcome === oc.key ? styles.chipTextActive : null] },
                          oc.label
                        )
                      )
                    )
                  ),
                  React.createElement(Input, {
                    label: 'Observação do contato',
                    placeholder: 'Ex: Convidado para o Life de quarta',
                    value: contactNotes,
                    onChangeText: setContactNotes,
                    testID: `input_visitor_contact_notes_${v.id}`,
                  }),
                  React.createElement(Button, {
                    label: 'Salvar Contato',
                    onPress: () => handleSaveContact(v.id),
                    variant: 'secondary',
                    size: 'sm',
                    loading: savingContact,
                    testID: `btn_save_visitor_contact_${v.id}`,
                  })
                )
            )
          )
        : React.createElement(EmptyState, {
            title: 'Nenhum visitante encontrado',
            description: 'Novos visitantes recebidos nos cultos aparecerão aqui.',
            iconName: 'user-plus',
            testID: 'empty_visitors',
          })
    )
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundLight,
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  filterPill: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADII.full,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  filterPillActive: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.navy,
  },
  filterPillText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  filterPillTextActive: {
    color: COLORS.surfaceCard,
  },
  scrollContent: {
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  visitorHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: SPACING.sm,
  },
  visitorName: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    flex: 1,
  },
  metaBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  metaLine: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginBottom: 2,
  },
  notesLine: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    fontStyle: 'italic',
    marginTop: 4,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  contactFormBox: {
    marginTop: SPACING.md,
    padding: SPACING.md,
    backgroundColor: COLORS.backgroundLight,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: SPACING.sm,
  },
  contactFormTitle: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    textTransform: 'uppercase',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  chip: {
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.full,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  chipActive: {
    backgroundColor: COLORS.gold,
    borderColor: COLORS.goldDark,
  },
  chipText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  chipTextActive: {
    color: COLORS.navyDark,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  feedbackSuccess: {
    backgroundColor: COLORS.successLight,
    borderColor: COLORS.success,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
  },
  feedbackSuccessText: {
    color: COLORS.success,
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  feedbackError: {
    backgroundColor: COLORS.dangerLight,
    borderColor: COLORS.danger,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
  },
  feedbackErrorText: {
    color: COLORS.danger,
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
});
