import React from 'react';
import { Avatar } from '../../components/Avatar.js';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Header } from '../../components/Header.js';
import { Input } from '../../components/Input.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from '../../components/native.js';
import { ProgressBar } from '../../components/ProgressBar.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { CanonicalMilestoneCode, JourneyMilestone, PersonJourney } from '../../types/journey.js';
import { NextStepAction, PersonUnderCare } from '../../types/pastoral.js';
import { SpiritualGiftsTestResult } from '../../types/gifts.js';
import { formatDate } from '../../utils/dateFormatter.js';
import { formatRole } from '../../utils/roleFormatter.js';
import { safeUseState } from '../../utils/state.js';
import { photoService } from '../../services/photoService.js';

export interface PersonDetailScreenProps {
  person: PersonUnderCare;
  journey: PersonJourney | null;
  actions: NextStepAction[];
  gifts?: SpiritualGiftsTestResult | null;
  callerRole?: string;
  onStartJourney: (personId: string) => Promise<void>;
  onStartMilestone?: (journeyId: string, milestoneCodeOrId: string) => Promise<void>;
  onCompleteMilestone: (journeyId: string, milestoneCode: CanonicalMilestoneCode) => Promise<void>;
  onReviewMilestone?: (journeyId: string, milestoneCodeOrId: string, reason: string) => Promise<void>;
  onCreateAction: (personId: string) => void;
  onSelectAction: (actionId: string) => void;
  onBack: () => void;
  onUpdatePhoto?: (personId: string, photoUrl: string | null) => Promise<void>;
  testID?: string;
}

export const PersonDetailScreen: React.FC<PersonDetailScreenProps> = ({
  person,
  journey,
  actions,
  gifts = null,
  callerRole,
  onStartJourney,
  onStartMilestone,
  onCompleteMilestone,
  onReviewMilestone,
  onCreateAction,
  onSelectAction,
  onBack,
  onUpdatePhoto,
  testID = 'screen_person_detail',
}) => {
  const [startingJourney, setStartingJourney] = safeUseState(false);
  const [actionLoadingCode, setActionLoadingCode] = safeUseState<string | null>(null);
  const [milestoneActionError, setMilestoneActionError] = safeUseState<{ code: string; message: string } | null>(null);
  const [reviewTargetMilestone, setReviewTargetMilestone] = safeUseState<JourneyMilestone | null>(null);
  const [reviewReason, setReviewReason] = safeUseState('');
  const [isReviewing, setIsReviewing] = safeUseState(false);
  const [reviewError, setReviewError] = safeUseState<string | null>(null);
  const [showAllGifts, setShowAllGifts] = safeUseState(false);
  const [feedbackMsg, setFeedbackMsg] = safeUseState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showPhotoModal, setShowPhotoModal] = safeUseState(false);
  const [photoUrlInput, setPhotoUrlInput] = safeUseState(person.avatarUrl || '');
  const [isSavingPhoto, setIsSavingPhoto] = safeUseState(false);
  const [currentAvatarUrl, setCurrentAvatarUrl] = safeUseState<string | null>(person.avatarUrl || null);

  const handlePickFromGallery = async () => {
    setFeedbackMsg(null);
    try {
      const picked = await photoService.pickImageFromGallery();
      if (picked) {
        setPhotoUrlInput(picked.uri);
      }
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err?.message || 'Falha ao acessar galeria.' });
    }
  };

  const handleTakePhoto = async () => {
    setFeedbackMsg(null);
    try {
      const taken = await photoService.takePhotoWithCamera();
      if (taken) {
        setPhotoUrlInput(taken.uri);
      }
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err?.message || 'Falha ao abrir câmera.' });
    }
  };

  const handleSavePhoto = async () => {
    if (!onUpdatePhoto) return;
    setIsSavingPhoto(true);
    setFeedbackMsg(null);
    try {
      await onUpdatePhoto(person.id, photoUrlInput.trim() || null);
      setCurrentAvatarUrl(photoUrlInput.trim() || null);
      person.avatarUrl = photoUrlInput.trim() || null;
      setFeedbackMsg({ type: 'success', text: 'Foto atualizada com sucesso!' });
      setShowPhotoModal(false);
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err?.message || 'Falha ao atualizar foto.' });
    } finally {
      setIsSavingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!onUpdatePhoto) return;
    setIsSavingPhoto(true);
    setFeedbackMsg(null);
    try {
      await onUpdatePhoto(person.id, null);
      setCurrentAvatarUrl(null);
      setPhotoUrlInput('');
      person.avatarUrl = null;
      setFeedbackMsg({ type: 'success', text: 'Foto removida com sucesso!' });
      setShowPhotoModal(false);
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err?.message || 'Falha ao remover foto.' });
    } finally {
      setIsSavingPhoto(false);
    }
  };

  const handleStartJourney = async () => {
    setStartingJourney(true);
    setFeedbackMsg(null);
    try {
      await onStartJourney(person.id);
      setFeedbackMsg({ type: 'success', text: 'Jornada Ministerial iniciada com sucesso!' });
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err?.message || 'Falha ao iniciar jornada.' });
    } finally {
      setStartingJourney(false);
    }
  };

  const handleStartMilestone = async (code: CanonicalMilestoneCode, milestoneId?: string | null) => {
    if (!journey || actionLoadingCode) return;
    const targetKey = milestoneId || code;
    setActionLoadingCode(targetKey);
    setMilestoneActionError(null);
    setFeedbackMsg(null);
    try {
      if (onStartMilestone) {
        await onStartMilestone(journey.id, targetKey);
      }
      setFeedbackMsg({ type: 'success', text: 'Etapa iniciada com sucesso! Jornada atualizada.' });
    } catch (err: any) {
      const errorText = err?.message || 'Falha ao iniciar etapa da jornada.';
      setMilestoneActionError({ code: targetKey, message: errorText });
      setFeedbackMsg({ type: 'error', text: errorText });
    } finally {
      setActionLoadingCode(null);
    }
  };

  const handleCompleteMilestone = async (code: CanonicalMilestoneCode, milestoneId?: string | null) => {
    if (!journey || actionLoadingCode) return;
    const targetKey = milestoneId || code;
    setActionLoadingCode(targetKey);
    setMilestoneActionError(null);
    setFeedbackMsg(null);
    try {
      await onCompleteMilestone(journey.id, (milestoneId || code) as any);
      setFeedbackMsg({ type: 'success', text: 'Etapa concluída com sucesso! Jornada atualizada.' });
    } catch (err: any) {
      const errorText = err?.message || 'Falha ao concluir etapa da jornada.';
      setMilestoneActionError({ code: targetKey, message: errorText });
      setFeedbackMsg({ type: 'error', text: errorText });
    } finally {
      setActionLoadingCode(null);
    }
  };

  const handleConfirmReview = async () => {
    if (!journey || !reviewTargetMilestone || !onReviewMilestone) return;
    const trimmed = reviewReason.trim();
    if (trimmed.length < 5) {
      setReviewError('Por favor, informe uma justificativa de pelo menos 5 caracteres.');
      return;
    }
    setIsReviewing(true);
    setReviewError(null);
    try {
      await onReviewMilestone(journey.id, reviewTargetMilestone.milestoneId || reviewTargetMilestone.code, trimmed);
      setFeedbackMsg({ type: 'success', text: `Conclusão da etapa "${reviewTargetMilestone.title}" revisada com sucesso!` });
      setReviewTargetMilestone(null);
      setReviewReason('');
    } catch (err: any) {
      setReviewError(err?.message || 'Falha ao revisar conclusão.');
    } finally {
      setIsReviewing(false);
    }
  };

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: person.fullName,
      subtitle: 'Perfil 360° Pastoral',
      showBackButton: true,
      onBack,
      testID: 'person_detail_header',
    }),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },
      // 1. Basic Profile Header
      React.createElement(
        Card,
        { variant: 'default', padding: 'md', testID: 'card_person_header' },
        React.createElement(
          View,
          { style: styles.profileRow },
          React.createElement(Avatar, {
            name: person.fullName,
            avatarUrl: currentAvatarUrl || person.avatarUrl,
            size: 56,
            editable: Boolean(onUpdatePhoto),
            onPress: onUpdatePhoto ? () => setShowPhotoModal(!showPhotoModal) : undefined,
            testID: 'avatar_person_detail',
          }),
          React.createElement(
            View,
            { style: styles.profileText },
            React.createElement(Text, { style: styles.personName }, person.fullName),
            React.createElement(Text, { style: styles.personMeta }, `Papel: ${formatRole(person.role)}`),
            React.createElement(
              Text,
              { style: styles.personMeta },
              `Contato: ${person.phone || person.email || 'Não informado'}`
            )
          )
        ),
        showPhotoModal &&
          React.createElement(
            View,
            { style: styles.photoModalBox, testID: 'modal_edit_photo' },
            React.createElement(Text, { style: styles.photoModalTitle }, 'Atualizar Foto do Membro'),
            React.createElement(
              View,
              { style: styles.photoButtonsRow },
              React.createElement(Button, {
                label: 'Galeria',
                onPress: handlePickFromGallery,
                variant: 'secondary',
                size: 'sm',
                disabled: isSavingPhoto,
                testID: 'btn_person_pick_gallery',
              }),
              React.createElement(Button, {
                label: 'Câmera',
                onPress: handleTakePhoto,
                variant: 'secondary',
                size: 'sm',
                disabled: isSavingPhoto,
                testID: 'btn_person_take_camera',
              })
            ),
            React.createElement(Input, {
              label: 'URL da Imagem ou Caminho Selecionado',
              placeholder: 'https://exemplo.com/foto.jpg',
              value: photoUrlInput,
              onChangeText: setPhotoUrlInput,
              autoCapitalize: 'none',
              testID: 'input_person_photo_url',
            }),
            React.createElement(
              View,
              { style: styles.photoButtonsRow },
              React.createElement(Button, {
                label: 'Salvar Foto',
                onPress: handleSavePhoto,
                variant: 'primary',
                size: 'sm',
                loading: isSavingPhoto,
                disabled: isSavingPhoto,
                testID: 'btn_save_person_photo',
              }),
              currentAvatarUrl &&
                React.createElement(Button, {
                  label: 'Remover',
                  onPress: handleRemovePhoto,
                  variant: 'outline',
                  size: 'sm',
                  loading: isSavingPhoto,
                  disabled: isSavingPhoto,
                  testID: 'btn_remove_person_photo',
                }),
              React.createElement(Button, {
                label: 'Fechar',
                onPress: () => setShowPhotoModal(false),
                variant: 'outline',
                size: 'sm',
                disabled: isSavingPhoto,
                testID: 'btn_close_person_photo',
              })
            )
          )
      ),

      // Feedback Banner (Sucesso ou Erro)
      feedbackMsg &&
        React.createElement(
          Card,
          {
            variant: 'goldBordered',
            padding: 'sm',
            testID: `banner_feedback_${feedbackMsg.type}`,
          },
          React.createElement(
            Text,
            {
              style: [
                styles.feedbackText,
                { color: feedbackMsg.type === 'success' ? COLORS.navy : COLORS.danger },
              ],
            },
            feedbackMsg.text
          )
        ),

      // Modal / Card de Revisão de Conclusão (Etapa 2)
      reviewTargetMilestone &&
        React.createElement(
          Card,
          {
            variant: 'goldBordered',
            padding: 'md',
            testID: 'card_review_milestone_modal',
          },
          React.createElement(Text, { style: styles.reviewModalTitle }, 'Revisar Conclusão da Etapa'),
          React.createElement(
            Text,
            { style: styles.reviewModalSubtitle },
            `Reabrir a etapa "${reviewTargetMilestone.title}" para o estado "Em Andamento". O progresso da pessoa será recalculado automaticamente e um registro de auditoria imutável será gravado na timeline.`
          ),
          React.createElement(Input, {
            label: 'Justificativa da Revisão Pastoral * (mínimo 5 caracteres)',
            placeholder: 'Ex.: Necessidade de reforço no discipulado...',
            value: reviewReason,
            onChangeText: (t) => {
              setReviewReason(t);
              if (reviewError) setReviewError(null);
            },
            testID: 'input_review_milestone_reason',
          }),
          reviewError &&
            React.createElement(
              Text,
              { style: { color: COLORS.danger, fontSize: 11, fontWeight: 'bold' } },
              `⚠️ ${reviewError}`
            ),
          React.createElement(
            View,
            { style: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.xs } },
            React.createElement(Button, {
              label: 'Confirmar Revisão',
              onPress: handleConfirmReview,
              variant: 'primary',
              size: 'sm',
              loading: isReviewing,
              disabled: isReviewing || reviewReason.trim().length < 5,
              testID: 'btn_confirm_review_milestone',
            }),
            React.createElement(Button, {
              label: 'Cancelar',
              onPress: () => {
                setReviewTargetMilestone(null);
                setReviewReason('');
                setReviewError(null);
              },
              variant: 'outline',
              size: 'sm',
              disabled: isReviewing,
              testID: 'btn_cancel_review_milestone',
            })
          )
        ),

      // 2. Journey Section
      React.createElement(
        Card,
        { variant: 'goldBordered', padding: 'lg', testID: 'card_person_journey' },
        React.createElement(Text, { style: styles.sectionTitle }, 'Jornada Ministerial'),
        journey
          ? React.createElement(
              View,
              null,
              React.createElement(ProgressBar, {
                percentage: journey.progressPercentage,
                showLabel: true,
              }),
              React.createElement(
                View,
                { style: styles.milestonesList },
                journey.milestones.map((m) => {
                  const isCompleted = m.status === 'completed' || Boolean((m as any).isCompleted);
                  const isInProgress = m.status === 'in_progress' || Boolean((m as any).isInProgress);
                  const isGiftsMilestone =
                    (m.code as string) === 'spiritual_gifts_test' ||
                    (m.code as string) === 'spiritual_gifts' ||
                    (m.code as string) === 'teste_dons' ||
                    m.milestoneId === 'deb9d116-4547-4588-bb14-7aff09589c66';
                  const hasGiftsResult = Boolean(gifts && gifts.topGifts && gifts.topGifts.length > 0);

                  const blockingActions = actions.filter(
                    (a) =>
                      (a.milestoneId === m.milestoneId || a.milestoneId === m.id || a.actionKey === m.code) &&
                      (a.status === 'pending' || a.status === 'in_progress')
                  );

                  const statusLabel = isCompleted
                    ? '✓ Concluído'
                    : isInProgress
                    ? '● Em Andamento'
                    : isGiftsMilestone
                    ? hasGiftsResult
                      ? '✓ Teste Respondido'
                      : '○ Teste Pendente'
                    : '○ Pendente';
                  const badgeVariant = isCompleted ? 'success' : isInProgress ? 'gold' : 'default';

                  const canReview =
                    isCompleted &&
                    Boolean(onReviewMilestone) &&
                    (!callerRole || ['owner', 'administrator', 'pastor'].includes(callerRole));

                  return React.createElement(
                    View,
                    { key: m.code, style: styles.milestoneRow },
                    React.createElement(
                      View,
                      { style: styles.milestoneInfo },
                      React.createElement(
                        View,
                        { style: styles.milestoneHeaderRow },
                        React.createElement(
                          Text,
                          { style: styles.milestoneTitle },
                          `${m.orderIndex}. ${m.title}`
                        ),
                        !isCompleted &&
                          React.createElement(Badge, {
                            label: statusLabel,
                            variant: badgeVariant,
                            size: 'sm',
                          })
                      ),

                      // ETAPA 3: Ações Bloqueadoras específicas deste marco
                      isInProgress && blockingActions.length > 0 &&
                        React.createElement(
                          View,
                          { style: styles.blockingActionsBox, testID: `blocking_actions_${m.code}` },
                          React.createElement(
                            Text,
                            { style: styles.blockingActionsTitle },
                            `⚠️ ${blockingActions.length} ação(ões) aberta(s) vinculada(s) a esta etapa:`
                          ),
                          blockingActions.map((act) =>
                            React.createElement(
                              View,
                              { key: act.id, style: styles.blockingActionRow },
                              React.createElement(
                                View,
                                { style: { flex: 1, marginRight: SPACING.xs } },
                                React.createElement(Text, { style: styles.blockingActionName }, act.title),
                                React.createElement(
                                  Text,
                                  { style: styles.blockingActionMeta },
                                  `${act.dueDate ? `Prazo: ${formatDate(act.dueDate)}` : 'Sem prazo definido'} • Obrigatória da etapa`
                                )
                              ),
                              React.createElement(Button, {
                                label: 'Resolver',
                                size: 'sm',
                                variant: 'outline',
                                onPress: () => onSelectAction(act.id),
                                testID: `btn_resolve_blocking_action_${act.id}`,
                              })
                            )
                          )
                        ),

                      milestoneActionError &&
                        (milestoneActionError.code === m.code || milestoneActionError.code === m.milestoneId) &&
                        React.createElement(
                          Text,
                          {
                            style: styles.milestoneInlineError,
                            testID: `text_milestone_error_${m.code}`,
                          },
                          `⚠️ ${milestoneActionError.message}`
                        )
                    ),

                    // Coluna de Ações à Direita
                    isCompleted &&
                      React.createElement(
                        View,
                        { style: styles.milestoneRightCol, testID: `milestone_completed_col_${m.code}` },
                        React.createElement(Badge, {
                          label: '✓ Concluído',
                          variant: 'success',
                          size: 'sm',
                        }),
                        m.completedAt &&
                          React.createElement(
                            Text,
                            { style: styles.milestoneCompletedDateRight },
                            `Concluído em ${formatDate(m.completedAt)}`
                          ),
                        canReview &&
                          React.createElement(Button, {
                            label: 'Revisar conclusão',
                            accessibilityLabel: `Revisar conclusão da etapa ${m.title}`,
                            onPress: () => {
                              setReviewTargetMilestone(m);
                              setReviewReason('');
                              setReviewError(null);
                            },
                            variant: 'ghost',
                            size: 'sm',
                            testID: `btn_review_milestone_${m.code}`,
                          })
                      ),

                    // REGRA CRÍTICA P0: Teste de Dons não possui botão genérico de conclusão ou início manual
                    !isCompleted && isGiftsMilestone &&
                      React.createElement(
                        View,
                        { style: styles.milestoneRightCol },
                        hasGiftsResult
                          ? React.createElement(Badge, {
                              label: '✓ Teste Realizado',
                              variant: 'success',
                              size: 'sm',
                            })
                          : React.createElement(Button, {
                              label: 'Convidar p/ Teste',
                              accessibilityLabel: 'Criar próximo passo para realização do Teste de Dons',
                              onPress: () => onCreateAction(person.id),
                              variant: 'secondary',
                              size: 'sm',
                              testID: `btn_invite_gifts_${m.code}`,
                            })
                      ),

                    // Botões Padrão para os demais marcos
                    !isCompleted && !isGiftsMilestone && isInProgress &&
                      React.createElement(Button, {
                        label: 'Concluir etapa',
                        accessibilityLabel: `Concluir etapa ${m.title}`,
                        onPress: () => handleCompleteMilestone(m.code, m.milestoneId),
                        variant: 'outline',
                        size: 'sm',
                        loading: actionLoadingCode === (m.milestoneId || m.code),
                        disabled: Boolean(actionLoadingCode),
                        testID: `btn_complete_milestone_${m.code}`,
                      }),

                    !isCompleted && !isGiftsMilestone && !isInProgress &&
                      React.createElement(Button, {
                        label: 'Iniciar etapa',
                        accessibilityLabel: `Iniciar etapa ${m.title}`,
                        onPress: () => handleStartMilestone(m.code, m.milestoneId),
                        variant: 'secondary',
                        size: 'sm',
                        loading: actionLoadingCode === (m.milestoneId || m.code),
                        disabled: Boolean(actionLoadingCode),
                        testID: `btn_start_milestone_${m.code}`,
                      })
                  );
                })
              )
            )
          : React.createElement(
              View,
              { style: styles.startJourneyBox },
              React.createElement(
                Text,
                { style: styles.startJourneyText },
                'Esta pessoa ainda não possui uma Jornada configurada.'
              ),
              React.createElement(Button, {
                label: 'Iniciar Jornada Ministerial',
                onPress: handleStartJourney,
                variant: 'primary',
                loading: startingJourney,
                testID: 'btn_start_journey',
              })
            )
      ),

      // 3. Spiritual Gifts & Calling Section
      React.createElement(
        Card,
        { variant: 'goldBordered', padding: 'lg', testID: 'card_person_gifts' },
        React.createElement(
          View,
          { style: styles.giftsHeaderRow },
          React.createElement(Text, { style: styles.sectionTitle }, 'Dons e Chamado'),
          gifts && gifts.completedAt &&
            React.createElement(Badge, {
              label: `Concluído em ${formatDate(gifts.completedAt)}`,
              variant: 'gold',
              size: 'sm',
            })
        ),
        gifts && gifts.topGifts.length > 0
          ? React.createElement(
              View,
              { style: styles.giftsContent },
              React.createElement(
                Text,
                { style: styles.giftsSubtitle },
                'Principais Dons Espirituais Identificados'
              ),
              React.createElement(
                View,
                { style: styles.topGiftsList },
                gifts.topGifts.slice(0, 3).map((gift, idx) =>
                  React.createElement(
                    View,
                    { key: gift.id, style: styles.topGiftRow, testID: `leader_top_gift_${gift.id}` },
                    React.createElement(
                      View,
                      { style: styles.topGiftRankBadge },
                      React.createElement(Text, { style: styles.topGiftRankText }, `${idx + 1}º`)
                    ),
                    React.createElement(
                      View,
                      { style: styles.topGiftInfo },
                      React.createElement(Text, { style: styles.topGiftName }, gift.name),
                      React.createElement(
                        Text,
                        { style: styles.topGiftMinistry },
                        gift.ministrySuggestions?.[0] ? `Área: ${gift.ministrySuggestions[0]}` : 'Ministério da Igreja'
                      )
                    ),
                    React.createElement(
                      View,
                      { style: styles.topGiftScoreBox },
                      React.createElement(Text, { style: styles.topGiftScorePct }, `${gift.percentage}%`)
                    )
                  )
                )
              ),
              gifts.recommendedMinistries.length > 0 &&
                React.createElement(
                  View,
                  { style: styles.recommendedMinistriesBox },
                  React.createElement(Text, { style: styles.recommendedLabel }, 'Ministérios Recomendados:'),
                  React.createElement(
                    View,
                    { style: styles.ministryTagsWrap },
                    gifts.recommendedMinistries.slice(0, 4).map((m) =>
                      React.createElement(
                        View,
                        { key: m, style: styles.ministryTag },
                        React.createElement(Text, { style: styles.ministryTagText }, m)
                      )
                    )
                  )
                ),
              React.createElement(
                View,
                { style: { marginTop: SPACING.md } },
                React.createElement(Button, {
                  label: showAllGifts ? 'Ocultar Detalhes dos 18 Dons' : 'Ver Todos os 18 Dons',
                  onPress: () => setShowAllGifts(!showAllGifts),
                  variant: 'outline',
                  size: 'sm',
                  testID: 'btn_toggle_all_gifts',
                })
              ),
              showAllGifts &&
                React.createElement(
                  View,
                  { style: styles.allGiftsBreakdown, testID: 'leader_all_gifts_breakdown' },
                  gifts.scores.map((s) =>
                    React.createElement(
                      View,
                      { key: s.id, style: styles.giftBreakdownRow },
                      React.createElement(Text, { style: styles.breakdownName }, s.name),
                      React.createElement(Text, { style: styles.breakdownScore }, `${s.percentage}%`)
                    )
                  )
                )
            )
          : React.createElement(
              View,
              { style: styles.emptyGiftsBox, testID: 'empty_gifts_box' },
              React.createElement(
                Text,
                { style: styles.startJourneyText },
                'Esta pessoa ainda não realizou o Teste de Dons Espirituais.'
              ),
              React.createElement(
                Text,
                { style: styles.giftsEmptyHint },
                'O resultado dos Dons e ministérios recomendados aparecerá aqui assim que o teste for concluído.'
              )
            )
      ),

      // 4. Next Steps Section
      React.createElement(
        View,
        { style: styles.actionsSectionHeader },
        React.createElement(Text, { style: styles.sectionTitle }, 'Acompanhamento Pastoral'),
        React.createElement(Button, {
          label: '+ Novo Próximo Passo',
          onPress: () => onCreateAction(person.id),
          variant: 'secondary',
          size: 'sm',
          testID: 'btn_add_action',
        })
      ),
      actions.length > 0
        ? actions.map((act) =>
            React.createElement(
              Card,
              {
                key: act.id,
                variant: act.status === 'completed' ? 'default' : 'elevated',
                padding: 'md',
                onPress: () => onSelectAction(act.id),
                testID: `action_card_${act.id}`,
              },
              React.createElement(
                View,
                { style: styles.actionCardHeader },
                React.createElement(Text, { style: styles.actionTitle }, act.title),
                React.createElement(Badge, {
                  label: act.status === 'completed' ? 'Concluído' : 'Pendente',
                  variant: act.status === 'completed' ? 'success' : 'warning',
                  size: 'sm',
                })
              ),
              act.description &&
                React.createElement(Text, { style: styles.actionDesc }, act.description),
              act.dueDate &&
                React.createElement(
                  Text,
                  { style: styles.actionDue },
                  `Prazo: ${formatDate(act.dueDate)}`
                )
            )
          )
        : React.createElement(
            Text,
            { style: styles.emptyText },
            'Nenhuma ação pastoral registrada para esta pessoa.'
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
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileText: {
    marginLeft: SPACING.md,
    flex: 1,
  },
  personName: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  personMeta: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.xs,
  },
  milestonesList: {
    marginTop: SPACING.md,
  },
  milestoneRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  milestoneInfo: {
    flex: 1,
    marginRight: SPACING.sm,
  },
  milestoneHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  milestoneCompletedDate: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  milestoneRightCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginLeft: SPACING.sm,
  },
  milestoneCompletedDateRight: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 2,
    textAlign: 'right',
  },
  milestoneTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
  },
  startJourneyBox: {
    marginTop: SPACING.sm,
  },
  startJourneyText: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textSecondary,
    marginBottom: SPACING.md,
  },
  actionsSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.xl,
    marginBottom: SPACING.sm,
  },
  actionCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  actionTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
  },
  actionDesc: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  actionDue: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
  },
  emptyText: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textMuted,
    fontStyle: 'italic',
    marginTop: SPACING.xs,
  },
  giftsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  giftsContent: {
    marginTop: SPACING.xs,
  },
  giftsSubtitle: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: SPACING.sm,
  },
  topGiftsList: {
    gap: SPACING.sm,
  },
  topGiftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceCardMuted,
    borderRadius: RADII.sm,
    padding: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  topGiftRankBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.sm,
  },
  topGiftRankText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navyDark,
  },
  topGiftInfo: {
    flex: 1,
  },
  topGiftName: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  topGiftMinistry: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.goldDark,
    marginTop: 1,
  },
  topGiftScoreBox: {
    backgroundColor: COLORS.surfaceCard,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
  },
  topGiftScorePct: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  recommendedMinistriesBox: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.surfaceCardMuted,
    padding: SPACING.sm,
    borderRadius: RADII.sm,
  },
  recommendedLabel: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xs,
  },
  ministryTagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  ministryTag: {
    backgroundColor: COLORS.surfaceCard,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  ministryTagText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.navy,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  allGiftsBreakdown: {
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    gap: SPACING.xs,
  },
  giftBreakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  breakdownName: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textPrimary,
  },
  breakdownScore: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
  },
  emptyGiftsBox: {
    marginTop: SPACING.xs,
  },
  giftsEmptyHint: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    lineHeight: 18,
  },
  feedbackText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.semibold,
    textAlign: 'center',
  },
  photoModalBox: {
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    gap: SPACING.sm,
  },
  photoModalTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
  },
  photoButtonsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    flexWrap: 'wrap',
    marginTop: SPACING.xs,
  },
  milestoneInlineError: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.danger,
    marginTop: 4,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  blockingActionsBox: {
    marginTop: SPACING.xs,
    padding: SPACING.sm,
    backgroundColor: '#FFFBEB',
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: '#FDE68A',
    gap: SPACING.xs,
  },
  blockingActionsTitle: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#92400E',
  },
  blockingActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: '#FEF3C7',
  },
  blockingActionName: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
  },
  blockingActionMeta: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 1,
  },
  reviewModalBox: {
    marginTop: SPACING.md,
    padding: SPACING.md,
    backgroundColor: COLORS.surfaceCardMuted,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    gap: SPACING.sm,
  },
  reviewModalTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  reviewModalSubtitle: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
  },
});
