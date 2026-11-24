import React from 'react';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { EmptyState } from '../../components/EmptyState.js';
import { Header } from '../../components/Header.js';
import { Input } from '../../components/Input.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from '../../components/native.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { ActionCategory, ActionPriority, NextStepAction, PersonUnderCare } from '../../types/pastoral.js';
import { STANDARD_NEXT_STEP_OPTIONS, StandardNextStepOption, getEligibleNextStepOptions } from '../../constants/pastoralTemplates.js';
import { JourneyMilestone, PersonJourney } from '../../types/journey.js';
import { journeyService } from '../../services/journeyService.js';
import { formatDate } from '../../utils/dateFormatter.js';
import { safeUseEffect, safeUseMemo, safeUseState } from '../../utils/state.js';

export interface ActionsScreenProps {
  actions: NextStepAction[];
  people?: PersonUnderCare[];
  initialPersonId?: string | null;
  initialIsCreating?: boolean;
  initialDropdownOpen?: boolean;
  journey?: PersonJourney | null;
  onCompleteAction: (actionId: string, notes?: string) => Promise<void>;
  onCreateAction: (action: Omit<NextStepAction, 'id' | 'createdAt' | 'status'>) => Promise<void>;
  onBack?: () => void;
  testID?: string;
}

export const PRIORITY_OPTIONS: { key: ActionPriority; label: string }[] = [
  { key: 'low', label: 'Baixa' },
  { key: 'medium', label: 'Média' },
  { key: 'high', label: 'Alta' },
  { key: 'urgent', label: 'Urgente' },
];

export const ActionsScreen: React.FC<ActionsScreenProps> = ({
  actions,
  people = [],
  initialPersonId = null,
  initialIsCreating,
  initialDropdownOpen = false,
  journey = null,
  onCompleteAction,
  onCreateAction,
  onBack,
  testID = 'screen_actions',
}) => {
  const [selectedAction, setSelectedAction] = safeUseState<NextStepAction | null>(null);
  const [notes, setNotes] = safeUseState('');
  const [isCompleting, setIsCompleting] = safeUseState(false);
  const [isCreating, setIsCreating] = safeUseState(initialIsCreating ?? Boolean(initialPersonId));
  const [isSubmitting, setIsSubmitting] = safeUseState(false);
  const [formError, setFormError] = safeUseState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = safeUseState<{ type: 'success' | 'error'; text: string } | null>(null);

  // New action form state
  const initialPerson = initialPersonId ? people.find((p) => p.id === initialPersonId) : null;
  const [currentJourney, setCurrentJourney] = safeUseState<PersonJourney | null>(journey);
  const [newPersonName, setNewPersonName] = safeUseState(initialPerson?.fullName || '');
  const [newPersonId, setNewPersonId] = safeUseState(initialPersonId || '');
  const [newChurchId, setNewChurchId] = safeUseState(initialPerson?.churchId || '');

  // Calculate eligible options dynamically based on current person journey milestones
  const eligibleOptions = safeUseMemo(() => {
    return getEligibleNextStepOptions(STANDARD_NEXT_STEP_OPTIONS, currentJourney?.milestones);
  }, [currentJourney?.milestones]);

  const defaultOption = eligibleOptions[0] || STANDARD_NEXT_STEP_OPTIONS[0];
  const [selectedTemplateId, setSelectedTemplateId] = safeUseState<string>(defaultOption.id);
  const [isDropdownOpen, setIsDropdownOpen] = safeUseState<boolean>(Boolean(initialDropdownOpen));
  const [newTitle, setNewTitle] = safeUseState(defaultOption.title);
  const [newCategory, setNewCategory] = safeUseState<ActionCategory>((defaultOption.category as ActionCategory) || 'integracao');
  const [newDueDate, setNewDueDate] = safeUseState('');
  const [newDescription, setNewDescription] = safeUseState(defaultOption.description);
  const [newPriority, setNewPriority] = safeUseState<ActionPriority>('medium');
  const [searchQuery, setSearchQuery] = safeUseState('');

  // Reconcile journey when prop changes or newPersonId changes
  safeUseEffect(() => {
    if (journey && (!newPersonId || journey.personId === newPersonId)) {
      setCurrentJourney(journey);
    } else if (newPersonId && newChurchId) {
      let isMounted = true;
      journeyService
        .getMyJourney(newPersonId, newChurchId)
        .then((j) => {
          if (isMounted) setCurrentJourney(j);
        })
        .catch(() => {
          // Keep current state on error
        });
      return () => {
        isMounted = false;
      };
    }
  }, [journey, newPersonId, newChurchId]);

  // If currently selected option is filtered out by new milestone state, adjust to first eligible
  safeUseEffect(() => {
    if (selectedTemplateId !== 'custom_action') {
      const stillEligible = eligibleOptions.some((o) => o.id === selectedTemplateId);
      if (!stillEligible && eligibleOptions.length > 0) {
        const fallback = eligibleOptions[0];
        setSelectedTemplateId(fallback.id);
        setNewTitle(fallback.title);
        setNewDescription(fallback.description);
        setNewCategory(fallback.category as ActionCategory);
      }
    }
  }, [eligibleOptions]);

  // Reconcile initialPersonId when passed from 360 view
  safeUseEffect(() => {
    if (initialPersonId) {
      setIsCreating(true);
      setNewPersonId(initialPersonId);
      const found = people.find((p) => p.id === initialPersonId);
      if (found) {
        setNewPersonName(found.fullName);
        setNewChurchId(found.churchId);
      }
    }
  }, [initialPersonId, people]);

  const pendingActions = actions.filter((a) => a.status === 'pending' || a.status === 'in_progress');
  const completedActions = actions.filter((a) => a.status === 'completed');

  const handleConfirmComplete = async () => {
    if (!selectedAction) return;
    setIsCompleting(true);
    setFeedbackMsg(null);
    try {
      await onCompleteAction(selectedAction.id, notes);
      setFeedbackMsg({ type: 'success', text: `Ação "${selectedAction.title}" concluída com sucesso!` });
      setSelectedAction(null);
      setNotes('');
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err?.message || 'Falha ao concluir a ação.' });
    } finally {
      setIsCompleting(false);
    }
  };

  const handleCreateSubmit = async () => {
    setFormError(null);
    setFeedbackMsg(null);

    const trimmedTitle = newTitle.trim();
    if (selectedTemplateId === 'custom_action') {
      if (!trimmedTitle || trimmedTitle.length < 3) {
        setFormError('Por favor, informe o título personalizado da ação (mínimo de 3 caracteres).');
        return;
      }
    } else {
      if (!trimmedTitle) {
        setFormError('Por favor, selecione uma ação pastoral da lista.');
        return;
      }
    }

    if (!newPersonId) {
      setFormError('Por favor, selecione uma pessoa acompanhada da igreja.');
      return;
    }

    let formattedDueDate: string | null = null;
    if (newDueDate.trim()) {
      const rawDate = newDueDate.trim();
      let isoString: string | null = null;
      const brMatch = rawDate.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})$/);
      if (brMatch) {
        const [, day, month, year] = brMatch;
        isoString = `${year}-${month}-${day}`;
      } else if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
        isoString = rawDate.split('T')[0];
      }

      const parsed = isoString ? new Date(`${isoString}T23:59:59.000Z`) : new Date(rawDate);
      if (isNaN(parsed.getTime())) {
        setFormError('Data de vencimento inválida. Utilize o formato DD/MM/AAAA ou AAAA-MM-DD.');
        return;
      }
      if (parsed.getTime() < Date.now() - 86400000) {
        setFormError('O prazo não pode estar no passado.');
        return;
      }
      formattedDueDate = parsed.toISOString();
    }

    // Resolução explícita de milestoneId e actionKey:
    // Garante que a ação utilize seu vínculo explícito com o marco correto da jornada
    // e NÃO herde cegamente o marco atual da pessoa quando isso resultar em associação incorreta.
    const template =
      eligibleOptions.find((o) => o.id === selectedTemplateId) ||
      STANDARD_NEXT_STEP_OPTIONS.find((o) => o.id === selectedTemplateId) ||
      STANDARD_NEXT_STEP_OPTIONS[0];

    let targetMilestoneId: string | null = null;
    let targetActionKey: string | null = template.id;

    if (template.relatedMilestoneKey && currentJourney?.milestones) {
      const matched = currentJourney.milestones.find(
        (m) => m.code === template.relatedMilestoneKey
      );
      if (matched) {
        targetMilestoneId = matched.milestoneId || matched.id || null;
      }
    }

    setIsSubmitting(true);
    try {
      await onCreateAction({
        churchId: newChurchId || (people.length > 0 ? people[0].churchId : 'current_church'),
        personId: newPersonId,
        personName: newPersonName.trim() || 'Membro',
        title: trimmedTitle,
        description: newDescription.trim() || null,
        category: newCategory,
        priority: newPriority,
        dueDate: formattedDueDate,
        milestoneId: targetMilestoneId,
        actionKey: targetActionKey,
      });

      setFeedbackMsg({ type: 'success', text: 'Próximo passo cadastrado com sucesso!' });
      setIsCreating(false);
      setIsDropdownOpen(false);
      const fallback = eligibleOptions[0] || STANDARD_NEXT_STEP_OPTIONS[0];
      setSelectedTemplateId(fallback.id);
      setNewTitle(fallback.title);
      setNewDescription(fallback.description);
      setNewCategory((fallback.category as ActionCategory) || 'integracao');
      setNewPriority('medium');
      setNewDueDate('');
      if (!initialPersonId) {
        setNewPersonName('');
        setNewPersonId('');
      }
      setSearchQuery('');
    } catch (err: any) {
      setFormError(err?.message || 'Falha ao cadastrar o próximo passo.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredPeople = people.filter((p) => {
    if (!searchQuery.trim()) return true;
    const term = searchQuery.toLowerCase().trim();
    return (
      p.fullName.toLowerCase().includes(term) ||
      (p.email && p.email.toLowerCase().includes(term)) ||
      (p.phone && p.phone.includes(term))
    );
  });

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Próximos Passos',
      subtitle: `${pendingActions.length} ações pendentes`,
      showBackButton: Boolean(onBack),
      onBack,
      testID: 'actions_header',
    }),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },
      // Feedback Banner (Topo)
      feedbackMsg &&
        React.createElement(
          View,
          { style: { marginBottom: SPACING.md } },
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
                  styles.feedbackBannerText,
                  { color: feedbackMsg.type === 'success' ? COLORS.navy : COLORS.danger },
                ],
              },
              feedbackMsg.text
            )
          )
        ),

      // Top Controls
      React.createElement(
        View,
        { style: styles.topControls },
        React.createElement(Button, {
          label: isCreating ? 'Fechar Formulário' : '+ Novo Próximo Passo',
          onPress: () => {
            setIsCreating((prev) => !prev);
            setFormError(null);
          },
          variant: isCreating ? 'outline' : 'secondary',
          size: 'sm',
          testID: 'btn_toggle_create_action',
        })
      ),

      // Create Form (if open)
      isCreating &&
        React.createElement(
          Card,
          { variant: 'goldBordered', padding: 'lg', testID: 'card_create_action_form' },
          React.createElement(Text, { style: styles.formHeading }, 'Novo Próximo Passo Pastoral'),

          // Person Selection (Seletor ou Pessoa Pré-selecionada)
          newPersonId
            ? React.createElement(
                View,
                { style: styles.selectedPersonContainer },
                React.createElement(Text, { style: styles.fieldLabel }, 'Pessoa Acompanhada'),
                React.createElement(
                  View,
                  { style: styles.selectedPersonBox, testID: 'box_selected_person' },
                  React.createElement(
                    View,
                    { style: { flex: 1, marginRight: SPACING.sm } },
                    React.createElement(Text, { style: styles.selectedPersonName }, newPersonName),
                    React.createElement(
                      Text,
                      { style: styles.selectedPersonContext },
                      initialPersonId
                        ? '✓ Vinculado ao Perfil 360°'
                        : people.find((p) => p.id === newPersonId)?.email ||
                          people.find((p) => p.id === newPersonId)?.phone ||
                          'Membro da igreja ativa'
                    )
                  ),
                  !initialPersonId &&
                    React.createElement(Button, {
                      label: 'Trocar',
                      onPress: () => {
                        setNewPersonId('');
                        setNewPersonName('');
                      },
                      variant: 'outline',
                      size: 'sm',
                      testID: 'btn_change_person',
                    })
                )
              )
            : React.createElement(
                View,
                { style: styles.personSearchContainer },
                React.createElement(Text, { style: styles.fieldLabel }, 'Pessoa Acompanhada *'),
                React.createElement(Input, {
                  placeholder: 'Buscar pessoa da igreja por nome...',
                  value: searchQuery,
                  onChangeText: setSearchQuery,
                  testID: 'input_search_person',
                }),
                React.createElement(
                  View,
                  { style: styles.peopleResultsList, testID: 'list_people_results' },
                  filteredPeople.slice(0, 20).map((p) =>
                    React.createElement(
                      View,
                      {
                        key: p.id,
                        style: styles.personCandidateRow,
                      },
                      React.createElement(
                        View,
                        { style: { flex: 1, marginRight: SPACING.sm } },
                        React.createElement(Text, { style: styles.candidateName }, p.fullName),
                        React.createElement(
                          Text,
                          { style: styles.candidateDetails },
                          `${p.email || p.phone || 'Sem contato'} • ${p.currentMilestoneTitle || 'Jornada'}`
                        )
                      ),
                      React.createElement(Button, {
                        label: 'Selecionar',
                        onPress: () => {
                          setNewPersonId(p.id);
                          setNewPersonName(p.fullName);
                          setNewChurchId(p.churchId);
                          setSearchQuery('');
                          setFormError(null);
                        },
                        variant: 'outline',
                        size: 'sm',
                        testID: `btn_select_person_${p.id}`,
                      })
                    )
                  ),
                  filteredPeople.length === 0 &&
                    React.createElement(
                      Text,
                      { style: styles.noPeopleFoundText },
                      'Nenhuma pessoa autorizada encontrada com esse termo.'
                    )
                )
              ),

          // Seletor de Ações Padronizadas (Lista suspensa compacta nativa e acessível)
          React.createElement(
            View,
            { style: styles.dropdownContainer, testID: 'select_action_template' },
            React.createElement(
              Text,
              { style: styles.fieldLabel },
              'Ação Pastoral (Lista Padronizada) *'
            ),
            React.createElement(
              TouchableOpacity,
              {
                style: [
                  styles.dropdownTrigger,
                  isDropdownOpen && styles.dropdownTriggerOpen,
                ],
                onPress: () => setIsDropdownOpen((prev) => !prev),
                accessible: true,
                accessibilityRole: 'combobox',
                accessibilityLabel: 'Seletor de Ação Pastoral',
                accessibilityHint: 'Toque para abrir a lista suspensa de modelos pastorais',
                accessibilityState: { expanded: isDropdownOpen },
                testID: 'dropdown_action_template',
              },
              React.createElement(
                View,
                { style: styles.dropdownTriggerContent },
                React.createElement(
                  Text,
                  {
                    style: styles.dropdownTriggerText,
                    numberOfLines: 1,
                    testID: 'dropdown_selected_value',
                  },
                  eligibleOptions.find((o) => o.id === selectedTemplateId)?.title ||
                    STANDARD_NEXT_STEP_OPTIONS.find((o) => o.id === selectedTemplateId)?.title ||
                    newTitle ||
                    'Selecione uma ação pastoral...'
                ),
                React.createElement(
                  Text,
                  { style: styles.dropdownChevron, testID: 'dropdown_chevron' },
                  isDropdownOpen ? '▲' : '▼'
                )
              )
            ),
            isDropdownOpen &&
              React.createElement(
                View,
                {
                  style: styles.dropdownMenu,
                  testID: 'list_template_options',
                },
                React.createElement(
                  ScrollView,
                  {
                    style: styles.dropdownScroll,
                    nestedScrollEnabled: true,
                  },
                  eligibleOptions.map((opt, index) => {
                    const isSelected = selectedTemplateId === opt.id;
                    const isLast = index === eligibleOptions.length - 1;
                    return React.createElement(
                      TouchableOpacity,
                      {
                        key: opt.id,
                        style: [
                          styles.dropdownOption,
                          isSelected && styles.dropdownOptionSelected,
                          isLast && styles.dropdownOptionLast,
                        ],
                        onPress: () => {
                          setSelectedTemplateId(opt.id);
                          setIsDropdownOpen(false);
                          if (formError) setFormError(null);
                          if (opt.id === 'custom_action') {
                            setNewTitle('');
                            setNewDescription('');
                            setNewCategory('outro');
                          } else {
                            setNewTitle(opt.title);
                            setNewDescription(opt.description);
                            setNewCategory(opt.category as ActionCategory);
                          }
                        },
                        accessible: true,
                        accessibilityRole: 'button',
                        accessibilityLabel: opt.title,
                        accessibilityState: { selected: isSelected },
                        testID: `option_template_${opt.id}`,
                      },
                      React.createElement(
                        View,
                        { style: styles.dropdownOptionTextWrapper },
                        React.createElement(
                          Text,
                          {
                            style: [
                              styles.dropdownOptionTitle,
                              isSelected && styles.dropdownOptionTitleSelected,
                            ],
                          },
                          opt.title
                        ),
                        React.createElement(
                          Text,
                          { style: styles.dropdownOptionSubtitle },
                          opt.id === 'custom_action'
                            ? 'Personalizado'
                            : opt.categoryLabel || `Modelo padrão • ${opt.category}`
                        )
                      ),
                      isSelected &&
                        React.createElement(
                          Text,
                          { style: styles.dropdownOptionCheckmark },
                          '✓'
                        )
                    );
                  })
                )
              )
          ),

          // Campo de título personalizado (exibido apenas para a opção Outro)
          (selectedTemplateId === 'custom_action' || (Boolean(newTitle) && !eligibleOptions.some((o) => o.id !== 'custom_action' && o.title === newTitle))) &&
            React.createElement(Input, {
              label: 'Título Personalizado da Ação *',
              placeholder: 'Ex.: Visita de acolhimento',
              value: newTitle,
              onChangeText: (t) => {
                setNewTitle(t);
                if (formError) setFormError(null);
              },
              testID: 'input_action_title',
            }),
          React.createElement(Input, {
            label: 'Descrição / Orientações (editável)',
            placeholder: 'Detalhes importantes para o líder...',
            value: newDescription,
            onChangeText: setNewDescription,
            testID: 'input_action_desc',
          }),
          React.createElement(Input, {
            label: 'Prazo / Data de Vencimento (opcional, DD/MM/AAAA ou AAAA-MM-DD)',
            placeholder: 'Ex.: 31/12/2026 ou 2026-12-31',
            value: newDueDate,
            onChangeText: (d) => {
              setNewDueDate(d);
              if (formError) setFormError(null);
            },
            testID: 'input_action_due_date',
          }),

          // Seletor de Prioridade
          React.createElement(
            View,
            { style: styles.priorityContainer, testID: 'container_action_priority' },
            React.createElement(Text, { style: styles.fieldLabel }, 'Prioridade'),
            React.createElement(
              View,
              { style: styles.priorityRow },
              PRIORITY_OPTIONS.map((opt) => {
                const isSelected = newPriority === opt.key;
                return React.createElement(
                  TouchableOpacity,
                  {
                    key: opt.key,
                    style: [
                      styles.priorityChip,
                      isSelected && styles.priorityChipSelected,
                      isSelected && opt.key === 'urgent' && styles.priorityChipUrgentSelected,
                      isSelected && opt.key === 'high' && styles.priorityChipHighSelected,
                    ],
                    onPress: () => setNewPriority(opt.key),
                    accessible: true,
                    accessibilityRole: 'button',
                    accessibilityLabel: `Prioridade ${opt.label}`,
                    accessibilityState: { selected: isSelected },
                    testID: `btn_priority_${opt.key}`,
                  },
                  React.createElement(
                    Text,
                    {
                      style: [
                        styles.priorityChipText,
                        isSelected && styles.priorityChipTextSelected,
                      ],
                    },
                    opt.label
                  )
                );
              })
            )
          ),

          formError &&
            React.createElement(
              Text,
              { style: styles.formErrorText, testID: 'text_form_error' },
              formError
            ),

          React.createElement(
            View,
            { style: { marginTop: SPACING.sm } },
            React.createElement(Button, {
              label: 'Salvar Próximo Passo',
              onPress: handleCreateSubmit,
              variant: 'primary',
              loading: isSubmitting,
              disabled: isSubmitting || !newTitle.trim() || !newPersonId,
              testID: 'btn_submit_create_action',
            })
          )
        ),

      // Completion Modal / Box (if an action is selected to complete)
      selectedAction &&
        React.createElement(
          Card,
          { variant: 'goldBordered', padding: 'lg', testID: 'card_complete_action_modal' },
          React.createElement(
            Text,
            { style: styles.formHeading },
            `Concluir: ${selectedAction.title}`
          ),
          React.createElement(
            Text,
            { style: styles.modalSub },
            `Pessoa: ${selectedAction.personName}`
          ),
          React.createElement(Input, {
            label: 'Anotação Pastoral (confidencial / opcional)',
            placeholder: 'Descreva como foi o contato ou orientações...',
            value: notes,
            onChangeText: setNotes,
            testID: 'input_completion_notes',
          }),
          React.createElement(
            View,
            { style: styles.modalActions },
            React.createElement(Button, {
              label: 'Confirmar Conclusão',
              onPress: handleConfirmComplete,
              variant: 'primary',
              loading: isCompleting,
              testID: 'btn_confirm_complete',
            }),
            React.createElement(
              View,
              { style: { marginTop: SPACING.xs } },
              React.createElement(Button, {
                label: 'Cancelar',
                onPress: () => setSelectedAction(null),
                variant: 'ghost',
                size: 'sm',
                testID: 'btn_cancel_complete',
              })
            )
          )
        ),

      // Pending Actions Section
      React.createElement(Text, { style: styles.sectionTitle }, 'Ações em Aberto'),
      pendingActions.length > 0
        ? pendingActions.map((act) =>
            React.createElement(
              Card,
              {
                key: act.id,
                variant: 'elevated',
                padding: 'md',
                testID: `pending_action_${act.id}`,
              },
              React.createElement(
                View,
                { style: styles.actionHeader },
                React.createElement(Text, { style: styles.actionPerson }, act.personName),
                React.createElement(
                  View,
                  { style: styles.badgesContainer },
                  act.milestoneId
                    ? React.createElement(Badge, {
                        label: 'Marco',
                        variant: 'gold',
                        size: 'sm',
                      })
                    : React.createElement(Badge, {
                        label: 'Geral',
                        variant: 'default',
                        size: 'sm',
                      }),
                  React.createElement(Badge, {
                    label: act.category.toUpperCase(),
                    variant: 'info',
                    size: 'sm',
                  }),
                  React.createElement(Badge, {
                    label:
                      act.priority === 'urgent'
                        ? 'Urgente'
                        : act.priority === 'high'
                        ? 'Alta'
                        : act.priority === 'low'
                        ? 'Baixa'
                        : 'Média',
                    variant:
                      act.priority === 'urgent'
                        ? 'danger'
                        : act.priority === 'high'
                        ? 'warning'
                        : act.priority === 'low'
                        ? 'default'
                        : 'gold',
                    size: 'sm',
                    testID: `badge_priority_${act.id}`,
                  })
                )
              ),
              React.createElement(Text, { style: styles.actionTitle }, act.title),
              act.description &&
                React.createElement(Text, { style: styles.actionDesc }, act.description),
              act.dueDate &&
                React.createElement(
                  Text,
                  { style: styles.actionDue },
                  `Prazo: ${formatDate(act.dueDate)}`
                ),
              React.createElement(
                View,
                { style: styles.completeButtonWrapper },
                React.createElement(Button, {
                  label: 'Concluir Ação',
                  onPress: () => setSelectedAction(act),
                  variant: 'primary',
                  size: 'sm',
                  testID: `btn_open_complete_${act.id}`,
                })
              )
            )
          )
        : React.createElement(EmptyState, {
            title: 'Tudo em dia!',
            description: 'Você não possui próximos passos pastorais pendentes.',
            iconName: 'check-circle',
            testID: 'empty_pending_actions',
          }),

      // Completed Actions Section
      completedActions.length > 0 &&
        React.createElement(
          View,
          { style: { marginTop: SPACING.xl } },
          React.createElement(Text, { style: styles.sectionTitle }, 'Concluídas Recentemente'),
          completedActions.map((act) =>
            React.createElement(
              Card,
              { key: act.id, variant: 'default', padding: 'md' },
              React.createElement(
                View,
                { style: styles.actionHeader },
                React.createElement(Text, { style: styles.actionPerson }, act.personName),
                React.createElement(
                  View,
                  { style: styles.badgesContainer },
                  act.milestoneId
                    ? React.createElement(Badge, {
                        label: 'Marco',
                        variant: 'gold',
                        size: 'sm',
                      })
                    : React.createElement(Badge, {
                        label: 'Geral',
                        variant: 'default',
                        size: 'sm',
                      }),
                  React.createElement(Badge, { label: 'Concluído', variant: 'success', size: 'sm' })
                )
              ),
              React.createElement(Text, { style: styles.actionTitle }, act.title),
              act.completedNotes &&
                React.createElement(
                  Text,
                  { style: styles.completedNotesText },
                  `Nota: "${act.completedNotes}"`
                )
            )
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
  topControls: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: SPACING.md,
  },
  formHeading: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.sm,
  },
  modalSub: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginBottom: SPACING.md,
  },
  modalActions: {
    marginTop: SPACING.sm,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.sm,
  },
  actionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    gap: SPACING.xs,
  },
  badgesContainer: {
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
  },
  actionPerson: {
    flex: 1,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    flexWrap: 'wrap',
  },
  actionTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    marginBottom: 2,
    flexWrap: 'wrap',
  },
  actionDesc: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    marginBottom: 4,
    lineHeight: 18,
    flexWrap: 'wrap',
  },
  actionDue: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
  },
  completeButtonWrapper: {
    marginTop: SPACING.sm,
    alignItems: 'flex-start',
  },
  completedNotesText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    fontStyle: 'italic',
    marginTop: 4,
  },
  feedbackBannerText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.semibold,
    textAlign: 'center',
  },
  fieldLabel: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  selectedPersonContainer: {
    marginBottom: SPACING.sm,
  },
  selectedPersonBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.sm,
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  selectedPersonName: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  selectedPersonContext: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  personSearchContainer: {
    marginBottom: SPACING.sm,
  },
  peopleResultsList: {
    marginTop: 4,
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: SPACING.xs,
    maxHeight: 180,
  },
  personCandidateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  candidateName: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  candidateDetails: {
    fontSize: TYPOGRAPHY.sizes.xs - 2,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  noPeopleFoundText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    fontStyle: 'italic',
    padding: SPACING.sm,
    textAlign: 'center',
  },
  formErrorText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.danger,
    fontWeight: TYPOGRAPHY.weights.medium,
    marginTop: SPACING.xs,
    marginBottom: 4,
  },
  dropdownContainer: {
    marginBottom: SPACING.md,
  },
  dropdownTrigger: {
    minHeight: 48,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  dropdownTriggerOpen: {
    borderColor: COLORS.gold,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  dropdownTriggerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownTriggerText: {
    flex: 1,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
    marginRight: SPACING.xs,
  },
  dropdownChevron: {
    fontSize: 12,
    color: COLORS.navy,
  },
  dropdownMenu: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: COLORS.gold,
    borderBottomLeftRadius: RADII.md,
    borderBottomRightRadius: RADII.md,
    maxHeight: 250,
    overflow: 'hidden',
  },
  dropdownScroll: {
    maxHeight: 250,
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  dropdownOptionSelected: {
    backgroundColor: '#F8FAFC',
  },
  dropdownOptionLast: {
    borderBottomWidth: 0,
  },
  dropdownOptionTextWrapper: {
    flex: 1,
    marginRight: SPACING.sm,
  },
  dropdownOptionTitle: {
    fontSize: TYPOGRAPHY.sizes.xs + 1,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: COLORS.navy,
  },
  dropdownOptionTitleSelected: {
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  dropdownOptionSubtitle: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  dropdownOptionCheckmark: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.gold,
  },
  priorityContainer: {
    marginBottom: SPACING.md,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
    marginTop: 4,
  },
  priorityChip: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surfaceCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priorityChipSelected: {
    borderColor: COLORS.navy,
    backgroundColor: COLORS.navy,
  },
  priorityChipUrgentSelected: {
    borderColor: COLORS.danger,
    backgroundColor: COLORS.danger,
  },
  priorityChipHighSelected: {
    borderColor: '#D97706',
    backgroundColor: '#D97706',
  },
  priorityChipText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: COLORS.textSecondary,
  },
  priorityChipTextSelected: {
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
});
