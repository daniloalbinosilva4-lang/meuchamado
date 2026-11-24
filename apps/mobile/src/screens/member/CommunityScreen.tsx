import React from 'react';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { EmptyState } from '../../components/EmptyState.js';
import { Header } from '../../components/Header.js';
import { Input } from '../../components/Input.js';
import { ProgressBar } from '../../components/ProgressBar.js';
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from '../../components/native.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { ChurchMembership } from '../../types/auth.js';
import { Course } from '../../types/courses.js';
import { ChurchEvent } from '../../types/events.js';
import { LifeGroup, LifeMeeting, LifeMember, LifeWorshipSong } from '../../types/lifes.js';
import { Ministry } from '../../types/ministries.js';
import { ScaleAssignment } from '../../types/scales.js';
import { formatDate } from '../../utils/dateFormatter.js';
import { safeUseState } from '../../utils/state.js';

export interface CommunityScreenProps {
  myLife: LifeGroup | null;
  lifeMeetings?: LifeMeeting[];
  lifeMembers?: LifeMember[];
  lifeWorshipSongs?: LifeWorshipSong[];
  currentPersonId?: string | null;
  canRecordLifeMeeting?: boolean;
  myMinistries: Ministry[];
  churchMinistries?: Ministry[];
  myScales: ScaleAssignment[];
  events: ChurchEvent[];
  courses: Course[];
  churches?: ChurchMembership[];
  activeChurchId?: string | null;
  onSwitchChurch?: (churchId: string) => Promise<void>;
  hasGiftsTest?: boolean;
  isMinistriesError?: boolean;
  onRetryMinistries?: () => void;
  onNavigateToGifts?: () => void;
  onRecordLifeMeeting?: (params: {
    lifeId: string;
    meetingDate: string;
    topic: string;
    notes?: string;
    visitorsCount?: number;
    attendances: { person_id: string; present: boolean }[];
  }) => Promise<void>;
  onMarkSelfLifeAttendance?: (meetingId: string, present: boolean) => Promise<void>;
  onValidateLifeAttendances?: (meetingId: string, personIds?: string[]) => Promise<void>;
  onPickWorshipAttachment?: () => Promise<{ uri: string; name: string; mimeType: string } | null>;
  onSuggestWorshipSong?: (params: {
    lifeId: string;
    title: string;
    artist?: string;
    musicalKey?: string;
    externalLink?: string;
    notes?: string;
    attachmentUri?: string;
    attachmentName?: string;
    attachmentMimeType?: string;
  }) => Promise<void>;
  onConfirmScale: (assignmentId: string) => Promise<void>;
  onDeclineScale: (assignmentId: string) => Promise<void>;
  onSubstituteScale?: (assignmentId: string) => Promise<void>;
  onRegisterEvent: (eventId: string) => Promise<void>;
  onEnrollCourse: (courseId: string) => Promise<void>;
  onCompleteCourseModule?: (
    courseId: string,
    moduleId: string,
    totalModules: number,
    completedIds: string[],
  ) => Promise<void>;
  testID?: string;
}

export type CommunityTab = 'life' | 'ministries' | 'scales' | 'events_courses';

export const CommunityScreen: React.FC<CommunityScreenProps> = ({
  myLife,
  lifeMeetings = [],
  lifeMembers = [],
  lifeWorshipSongs = [],
  currentPersonId = null,
  canRecordLifeMeeting = false,
  myMinistries,
  churchMinistries = [],
  myScales,
  events,
  courses,
  churches = [],
  activeChurchId,
  onSwitchChurch,
  hasGiftsTest = false,
  isMinistriesError = false,
  onRetryMinistries,
  onNavigateToGifts,
  onRecordLifeMeeting,
  onMarkSelfLifeAttendance,
  onValidateLifeAttendances,
  onPickWorshipAttachment,
  onSuggestWorshipSong,
  onConfirmScale,
  onDeclineScale,
  onSubstituteScale,
  onRegisterEvent,
  onEnrollCourse,
  onCompleteCourseModule,
  testID = 'screen_community',
}) => {
  const [activeTab, setActiveTab] = safeUseState<CommunityTab>('life');
  const [showMeetingForm, setShowMeetingForm] = safeUseState(false);
  const [meetingTopic, setMeetingTopic] = safeUseState('');
  const [meetingDate, setMeetingDate] = safeUseState(() => new Date().toISOString().slice(0, 10));
  const [meetingVisitors, setMeetingVisitors] = safeUseState('0');
  const [meetingNotes, setMeetingNotes] = safeUseState('');
  const [attendanceMap, setAttendanceMap] = safeUseState<Record<string, boolean>>({});
  const [submittingMeeting, setSubmittingMeeting] = safeUseState(false);
  const [showWorshipForm, setShowWorshipForm] = safeUseState(false);
  const [songTitle, setSongTitle] = safeUseState('');
  const [songArtist, setSongArtist] = safeUseState('');
  const [songKey, setSongKey] = safeUseState('');
  const [songLink, setSongLink] = safeUseState('');
  const [songNotes, setSongNotes] = safeUseState('');
  const [songAttachment, setSongAttachment] = safeUseState<{ uri: string; name: string; mimeType: string } | null>(null);
  const [submittingSong, setSubmittingSong] = safeUseState(false);
  const [communityFeedback, setCommunityFeedback] = safeUseState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [receiptEventId, setReceiptEventId] = safeUseState<string | null>(null);
  const [busyActionId, setBusyActionId] = safeUseState<string | null>(null);

  const handleOpenExternalUrl = (url: string) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rn = require('react-native');
      if (rn?.Linking?.openURL) {
        rn.Linking.openURL(url).catch(() => {});
      }
    } catch {
      // Headless fallback
    }
  };

  const handlePickSongAttachment = async () => {
    if (!onPickWorshipAttachment) return;
    setCommunityFeedback(null);
    try {
      const picked = await onPickWorshipAttachment();
      if (picked) setSongAttachment(picked);
    } catch (err: any) {
      setCommunityFeedback({ type: 'error', text: err?.message || 'Não foi possível selecionar o arquivo.' });
    }
  };

  const handleSubmitWorshipSong = async () => {
    if (!myLife || !onSuggestWorshipSong) return;
    if (!songTitle.trim()) {
      setCommunityFeedback({ type: 'error', text: 'Informe o título do louvor.' });
      return;
    }
    setSubmittingSong(true);
    setCommunityFeedback(null);
    try {
      await onSuggestWorshipSong({
        lifeId: myLife.id,
        title: songTitle.trim(),
        artist: songArtist.trim() || undefined,
        musicalKey: songKey.trim() || undefined,
        externalLink: songLink.trim() || undefined,
        notes: songNotes.trim() || undefined,
        attachmentUri: songAttachment?.uri,
        attachmentName: songAttachment?.name,
        attachmentMimeType: songAttachment?.mimeType,
      });
      setSongTitle('');
      setSongArtist('');
      setSongKey('');
      setSongLink('');
      setSongNotes('');
      setSongAttachment(null);
      setShowWorshipForm(false);
      setCommunityFeedback({ type: 'success', text: 'Louvor adicionado ao repertório do Life!' });
    } catch (err: any) {
      setCommunityFeedback({ type: 'error', text: err?.message || 'Falha ao salvar louvor.' });
    } finally {
      setSubmittingSong(false);
    }
  };

  const toggleMemberAttendance = (personId: string) => {
    setAttendanceMap((prev) => ({
      ...prev,
      [personId]: prev[personId] === undefined ? false : !prev[personId],
    }));
  };

  const handleSaveLifeMeeting = async () => {
    if (!myLife || !onRecordLifeMeeting) return;
    if (!meetingTopic.trim()) {
      setCommunityFeedback({ type: 'error', text: 'Informe o tema do encontro.' });
      return;
    }
    setSubmittingMeeting(true);
    setCommunityFeedback(null);
    try {
      const attendances = lifeMembers.map((m) => ({
        person_id: m.personId,
        present: attendanceMap[m.personId] !== false,
      }));
      await onRecordLifeMeeting({
        lifeId: myLife.id,
        meetingDate: meetingDate.trim() || new Date().toISOString().slice(0, 10),
        topic: meetingTopic.trim(),
        notes: meetingNotes.trim() || undefined,
        visitorsCount: Math.max(0, Number.parseInt(meetingVisitors || '0', 10) || 0),
        attendances,
      });
      setMeetingTopic('');
      setMeetingNotes('');
      setMeetingVisitors('0');
      setShowMeetingForm(false);
      setCommunityFeedback({ type: 'success', text: 'Encontro e presença registrados com sucesso!' });
    } catch (err: any) {
      setCommunityFeedback({ type: 'error', text: err?.message || 'Falha ao registrar encontro.' });
    } finally {
      setSubmittingMeeting(false);
    }
  };

  const runBusyAction = async (key: string, fn: () => Promise<void>, successText?: string) => {
    setBusyActionId(key);
    setCommunityFeedback(null);
    try {
      await fn();
      if (successText) {
        setCommunityFeedback({ type: 'success', text: successText });
      }
    } catch (err: any) {
      setCommunityFeedback({ type: 'error', text: err?.message || 'Não foi possível concluir a ação.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const upcomingScales = myScales.filter((s) => !s.date || s.date >= todayIso);
  const pastScales = myScales.filter((s) => Boolean(s.date) && s.date < todayIso);

  const tabs: { key: CommunityTab; label: string; count: number }[] = [
    { key: 'life', label: 'Meu Life', count: myLife ? 1 : 0 },
    { key: 'ministries', label: 'Ministérios', count: myMinistries.length },
    { key: 'scales', label: 'Escalas', count: myScales.length },
    { key: 'events_courses', label: 'Eventos & Cursos', count: events.length + courses.length },
  ];

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Vida na Igreja',
      subtitle: 'Comunhão, serviço e capacitação',
      churches,
      activeChurchId,
      onSwitchChurch,
      testID: 'community_header',
    }),
    // Segmented horizontal pill tab bar (sem corte lateral e sem maxHeight rígido)
    React.createElement(
      View,
      { style: styles.tabBarContainer, testID: 'community_tabs_bar' },
      React.createElement(
        ScrollView,
        {
          horizontal: true,
          showsHorizontalScrollIndicator: false,
          contentContainerStyle: styles.tabBarContent,
        },
        tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return React.createElement(
            TouchableOpacity,
            {
              key: tab.key,
              testID: `tab_community_${tab.key}`,
              onPress: () => setActiveTab(tab.key),
              style: [styles.tabButton, isActive ? styles.tabButtonActive : null],
              activeOpacity: 0.85,
            },
            React.createElement(
              Text,
              {
                numberOfLines: 1,
                style: [styles.tabButtonText, isActive ? styles.tabButtonTextActive : null],
              },
              `${tab.label}${tab.count > 0 ? ` (${tab.count})` : ''}`
            )
          );
        })
      )
    ),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },
      communityFeedback &&
        React.createElement(
          View,
          {
            testID: 'community_feedback_banner',
            style: communityFeedback.type === 'success' ? styles.feedbackSuccess : styles.feedbackError,
          },
          React.createElement(
            Text,
            { style: communityFeedback.type === 'success' ? styles.feedbackSuccessText : styles.feedbackErrorText },
            communityFeedback.text
          )
        ),
      // Tab 1: Life
      activeTab === 'life' &&
        (myLife
          ? React.createElement(
              View,
              { style: { gap: SPACING.md } },
              React.createElement(
                Card,
                { variant: 'goldBordered', padding: 'lg', testID: 'card_my_life' },
                React.createElement(
                  View,
                  { style: styles.itemHeader },
                  React.createElement(Text, { style: styles.itemName }, myLife.name),
                  React.createElement(Badge, { label: 'Membro Ativo', variant: 'success', size: 'sm' })
                ),
                myLife.description &&
                  React.createElement(Text, { style: styles.itemDesc }, myLife.description),
                React.createElement(Text, { style: styles.metaLine }, `Líder: ${myLife.leaderName}`),
                React.createElement(
                  Text,
                  { style: styles.metaLine },
                  `Horário: Toda ${myLife.weekday} às ${myLife.meetingTime}`
                ),
                React.createElement(
                  Text,
                  { style: styles.metaLine },
                  `Local: ${myLife.address || 'Local a confirmar'}`
                ),
                canRecordLifeMeeting &&
                  onRecordLifeMeeting &&
                  React.createElement(
                    View,
                    { style: { marginTop: SPACING.md } },
                    React.createElement(Button, {
                      label: showMeetingForm ? 'Cancelar Registro' : 'Registrar Encontro e Presença',
                      onPress: () => setShowMeetingForm((prev) => !prev),
                      variant: showMeetingForm ? 'outline' : 'primary',
                      size: 'sm',
                      testID: 'btn_open_record_meeting',
                    })
                  )
              ),
              showMeetingForm &&
                canRecordLifeMeeting &&
                onRecordLifeMeeting &&
                React.createElement(
                  Card,
                  { variant: 'elevated', padding: 'md', testID: 'card_record_life_meeting' },
                  React.createElement(Text, { style: styles.subSectionHeadingInline }, 'Novo Encontro do Life'),
                  React.createElement(Input, {
                    label: 'Tema do Encontro',
                    placeholder: 'Ex: Comunhão e Estudo da Palavra',
                    value: meetingTopic,
                    onChangeText: setMeetingTopic,
                    testID: 'input_meeting_topic',
                  }),
                  React.createElement(Input, {
                    label: 'Data (AAAA-MM-DD)',
                    placeholder: '2026-11-22',
                    value: meetingDate,
                    onChangeText: setMeetingDate,
                    testID: 'input_meeting_date',
                  }),
                  React.createElement(Input, {
                    label: 'Visitantes Presentes',
                    placeholder: '0',
                    value: meetingVisitors,
                    onChangeText: setMeetingVisitors,
                    keyboardType: 'numeric',
                    testID: 'input_meeting_visitors',
                  }),
                  lifeMembers.length > 0 &&
                    React.createElement(
                      View,
                      { style: { marginTop: SPACING.xs, marginBottom: SPACING.sm } },
                      React.createElement(Text, { style: styles.metaLabelBold }, 'Lista de Presença'),
                      lifeMembers.map((mem) => {
                        const isPresent = attendanceMap[mem.personId] !== false;
                        return React.createElement(
                          TouchableOpacity,
                          {
                            key: mem.personId,
                            testID: `toggle_attendance_${mem.personId}`,
                            onPress: () => toggleMemberAttendance(mem.personId),
                            style: styles.attendanceRow,
                          },
                          React.createElement(Text, { style: styles.attendanceName }, mem.personName),
                          React.createElement(Badge, {
                            label: isPresent ? 'Presente ✓' : 'Ausente',
                            variant: isPresent ? 'success' : 'default',
                            size: 'sm',
                          })
                        );
                      })
                    ),
                  React.createElement(Button, {
                    label: 'Salvar Encontro',
                    onPress: handleSaveLifeMeeting,
                    variant: 'primary',
                    loading: submittingMeeting,
                    disabled: submittingMeeting,
                    testID: 'btn_submit_life_meeting',
                  })
                ),
              lifeMeetings.length > 0 &&
                React.createElement(
                  View,
                  { testID: 'life_meetings_list', style: { gap: SPACING.sm } },
                  React.createElement(Text, { style: styles.subSectionHeading }, 'Encontros & Presenças'),
                  lifeMeetings.map((mt) => {
                    const pendingAttendances = (mt.attendances || []).filter(
                      (a) => a.attendanceStatus === 'pending_validation'
                    );
                    const myAttendance = currentPersonId
                      ? (mt.attendances || []).find((a) => a.personId === currentPersonId)
                      : undefined;

                    return React.createElement(
                      Card,
                      { key: mt.id, variant: 'default', padding: 'md', testID: `life_meeting_${mt.id}` },
                      React.createElement(
                        View,
                        { style: styles.itemHeader },
                        React.createElement(Text, { style: styles.itemName }, mt.topic || 'Encontro de Life'),
                        React.createElement(Badge, { label: formatDate(mt.date), variant: 'info', size: 'sm' })
                      ),
                      React.createElement(
                        Text,
                        { style: styles.metaLine },
                        `Confirmadas: ${mt.attendeesCount}${
                          pendingAttendances.length > 0 ? ` • Aguardando validação: ${pendingAttendances.length}` : ''
                        } • Visitantes: ${mt.visitorsCount}`
                      ),
                      mt.notes && React.createElement(Text, { style: styles.itemDesc }, mt.notes),

                      // Papel do Membro: marcar presença/ausência (pendente de validação do líder)
                      onMarkSelfLifeAttendance &&
                        React.createElement(
                          View,
                          { style: styles.selfAttendanceBox },
                          myAttendance &&
                            React.createElement(Badge, {
                              label:
                                myAttendance.attendanceStatus === 'validated'
                                  ? myAttendance.present
                                    ? 'Presença validada ✓'
                                    : 'Ausência validada'
                                  : myAttendance.present
                                    ? 'Presença marcada (aguardando validação do líder)'
                                    : 'Ausência informada (aguardando validação)',
                              variant: myAttendance.attendanceStatus === 'validated' ? 'success' : 'warning',
                              size: 'sm',
                            }),
                          (!myAttendance || myAttendance.attendanceStatus !== 'validated') &&
                            React.createElement(
                              View,
                              { style: styles.wrapActionsRow },
                              React.createElement(
                                View,
                                { style: styles.flexActionItem },
                                React.createElement(Button, {
                                  label: 'Marcar Presença',
                                  onPress: () =>
                                    runBusyAction(
                                      `self_yes_${mt.id}`,
                                      () => onMarkSelfLifeAttendance(mt.id, true),
                                      'Presença marcada! Aguardando validação do líder.'
                                    ),
                                  variant: 'primary',
                                  size: 'sm',
                                  loading: busyActionId === `self_yes_${mt.id}`,
                                  disabled: busyActionId !== null,
                                  testID: `btn_self_checkin_${mt.id}`,
                                })
                              ),
                              React.createElement(
                                View,
                                { style: styles.flexActionItem },
                                React.createElement(Button, {
                                  label: 'Não Irei',
                                  onPress: () =>
                                    runBusyAction(
                                      `self_no_${mt.id}`,
                                      () => onMarkSelfLifeAttendance(mt.id, false),
                                      'Ausência registrada para validação do líder.'
                                    ),
                                  variant: 'outline',
                                  size: 'sm',
                                  loading: busyActionId === `self_no_${mt.id}`,
                                  disabled: busyActionId !== null,
                                  testID: `btn_self_absent_${mt.id}`,
                                })
                              )
                            )
                        ),

                      // Papel do Líder: validar presenças marcadas pelos membros
                      canRecordLifeMeeting &&
                        onValidateLifeAttendances &&
                        pendingAttendances.length > 0 &&
                        React.createElement(
                          View,
                          { style: styles.leaderValidationBox, testID: `leader_validation_box_${mt.id}` },
                          React.createElement(
                            View,
                            { style: styles.itemHeader },
                            React.createElement(
                              Text,
                              { style: styles.metaLabelBold },
                              `Validação do Líder (${pendingAttendances.length} pendente(s))`
                            ),
                            React.createElement(Button, {
                              label: 'Validar Todos',
                              onPress: () =>
                                runBusyAction(
                                  `val_all_${mt.id}`,
                                  () =>
                                    onValidateLifeAttendances(
                                      mt.id,
                                      pendingAttendances.map((a) => a.personId)
                                    ),
                                  'Presenças pendentes validadas com sucesso!'
                                ),
                              variant: 'secondary',
                              size: 'sm',
                              loading: busyActionId === `val_all_${mt.id}`,
                              disabled: busyActionId !== null,
                              testID: `btn_validate_all_${mt.id}`,
                            })
                          ),
                          pendingAttendances.map((att) =>
                            React.createElement(
                              View,
                              { key: att.personId, style: styles.attendanceRow },
                              React.createElement(
                                View,
                                { style: { flex: 1, marginRight: SPACING.sm } },
                                React.createElement(Text, { style: styles.attendanceName }, att.personName),
                                React.createElement(
                                  Text,
                                  { style: styles.metaLine },
                                  att.present ? 'Marcou presente' : 'Informou ausência'
                                )
                              ),
                              React.createElement(Button, {
                                label: 'Validar',
                                onPress: () =>
                                  runBusyAction(
                                    `val_${mt.id}_${att.personId}`,
                                    () => onValidateLifeAttendances(mt.id, [att.personId]),
                                    `Presença de ${att.personName} validada!`
                                  ),
                                variant: 'primary',
                                size: 'sm',
                                loading: busyActionId === `val_${mt.id}_${att.personId}`,
                                disabled: busyActionId !== null,
                                testID: `btn_validate_attendance_${mt.id}_${att.personId}`,
                              })
                            )
                          )
                        )
                    );
                  })
                ),

              // Louvores no Life (Sugestão + Upload de cifra/anexo)
              React.createElement(
                Card,
                { variant: 'default', padding: 'md', testID: 'card_life_worship' },
                React.createElement(
                  View,
                  { style: styles.itemHeader },
                  React.createElement(Text, { style: styles.itemName }, 'Louvores & Cifras do Life'),
                  React.createElement(Badge, {
                    label: `${lifeWorshipSongs.length} ${lifeWorshipSongs.length === 1 ? 'música' : 'músicas'}`,
                    variant: 'gold',
                    size: 'sm',
                  })
                ),
                lifeWorshipSongs.length > 0
                  ? lifeWorshipSongs.map((song) =>
                      React.createElement(
                        View,
                        { key: song.id, style: styles.worshipItem, testID: `worship_song_${song.id}` },
                        React.createElement(
                          View,
                          { style: styles.itemHeader },
                          React.createElement(Text, { style: styles.worshipTitle }, song.title),
                          song.musicalKey &&
                            React.createElement(Badge, { label: `Tom: ${song.musicalKey}`, variant: 'info', size: 'sm' })
                        ),
                        (song.artist || song.notes) &&
                          React.createElement(
                            Text,
                            { style: styles.metaLine },
                            [song.artist, song.notes].filter(Boolean).join(' • ')
                          ),
                        React.createElement(
                          View,
                          { style: styles.wrapActionsRow },
                          song.externalLink &&
                            React.createElement(Button, {
                              label: 'Abrir Link',
                              onPress: () => handleOpenExternalUrl(song.externalLink!),
                              variant: 'outline',
                              size: 'sm',
                              testID: `btn_worship_link_${song.id}`,
                            }),
                          (song.attachmentUrl || song.attachmentName) &&
                            React.createElement(Button, {
                              label: song.attachmentName ? `Anexo: ${song.attachmentName}` : 'Abrir Cifra/Anexo',
                              onPress: () => song.attachmentUrl && handleOpenExternalUrl(song.attachmentUrl),
                              variant: 'outline',
                              size: 'sm',
                              disabled: !song.attachmentUrl,
                              testID: `btn_worship_attachment_${song.id}`,
                            })
                        )
                      )
                    )
                  : React.createElement(
                      Text,
                      { style: styles.metaLine },
                      'Nenhum louvor sugerido para os próximos encontros do Life.'
                    ),
                onSuggestWorshipSong &&
                  React.createElement(
                    View,
                    { style: { marginTop: SPACING.sm } },
                    React.createElement(Button, {
                      label: showWorshipForm ? 'Fechar Formulário de Louvor' : 'Sugerir Louvor / Anexar Cifra',
                      onPress: () => setShowWorshipForm((prev) => !prev),
                      variant: showWorshipForm ? 'outline' : 'secondary',
                      size: 'sm',
                      testID: 'btn_open_suggest_song',
                    })
                  ),
                showWorshipForm &&
                  onSuggestWorshipSong &&
                  React.createElement(
                    View,
                    { style: styles.worshipFormBox, testID: 'form_life_worship' },
                    React.createElement(Input, {
                      label: 'Título do Louvor',
                      placeholder: 'Ex: Bondade de Deus',
                      value: songTitle,
                      onChangeText: setSongTitle,
                      testID: 'input_worship_title',
                    }),
                    React.createElement(Input, {
                      label: 'Artista / Ministério',
                      placeholder: 'Ex: Isaías Saad',
                      value: songArtist,
                      onChangeText: setSongArtist,
                      testID: 'input_worship_artist',
                    }),
                    React.createElement(Input, {
                      label: 'Tom (opcional)',
                      placeholder: 'Ex: G, C, D...',
                      value: songKey,
                      onChangeText: setSongKey,
                      testID: 'input_worship_key',
                    }),
                    React.createElement(Input, {
                      label: 'Link (YouTube, Spotify ou Cifra Club)',
                      placeholder: 'https://...',
                      value: songLink,
                      onChangeText: setSongLink,
                      autoCapitalize: 'none',
                      testID: 'input_worship_link',
                    }),
                    React.createElement(Input, {
                      label: 'Observações',
                      placeholder: 'Ex: Ministrar após o compartilhamento da Palavra',
                      value: songNotes,
                      onChangeText: setSongNotes,
                      testID: 'input_worship_notes',
                    }),
                    onPickWorshipAttachment &&
                      React.createElement(Button, {
                        label: songAttachment
                          ? `Arquivo anexado: ${songAttachment.name}`
                          : 'Anexar Cifra / Imagem',
                        onPress: handlePickSongAttachment,
                        variant: 'outline',
                        size: 'sm',
                        testID: 'btn_pick_worship_attachment',
                      }),
                    React.createElement(Button, {
                      label: 'Salvar Louvor no Life',
                      onPress: handleSubmitWorshipSong,
                      variant: 'primary',
                      size: 'sm',
                      loading: submittingSong,
                      disabled: submittingSong,
                      testID: 'btn_submit_worship_song',
                    })
                  )
              )
            )
          : React.createElement(EmptyState, {
              title: 'Você ainda não está em um Life',
              description: 'Procure a liderança para se conectar a um pequeno grupo de comunhão semanal.',
              iconName: 'users',
              testID: 'empty_life',
            })),

      // Tab 2: Ministries (Vínculos + Critérios Jornada 360°)
      activeTab === 'ministries' &&
        (isMinistriesError
          ? React.createElement(
              View,
              { style: { gap: SPACING.md }, testID: 'error_ministries_container' },
              React.createElement(EmptyState, {
                title: 'Falha ao carregar ministérios',
                description: 'Não foi possível carregar seus ministérios. Verifique sua conexão com a internet e tente novamente.',
                iconName: 'alert-circle',
                testID: 'error_ministries',
              }),
              onRetryMinistries &&
                React.createElement(Button, {
                  label: 'Tentar novamente',
                  onPress: onRetryMinistries,
                  variant: 'outline',
                  size: 'sm',
                  testID: 'btn_retry_ministries',
                })
            )
          : React.createElement(
              View,
              { style: { gap: SPACING.md } },
              myMinistries.length > 0
                ? myMinistries.map((m) =>
                    React.createElement(
                      Card,
                      { key: m.id, variant: 'goldBordered', padding: 'md', testID: `ministry_${m.id}` },
                      React.createElement(
                        View,
                        { style: styles.itemHeader },
                        React.createElement(Text, { style: styles.itemName }, m.name),
                        React.createElement(Badge, {
                          label: m.membershipRole === 'leader' ? 'Líder' : 'Voluntário',
                          variant: 'gold',
                          size: 'sm',
                        })
                      ),
                      m.description && React.createElement(Text, { style: styles.itemDesc }, m.description),
                      m.eligibility?.hasCriteria &&
                        React.createElement(
                          View,
                          { style: styles.criteriaBox, testID: `ministry_criteria_${m.id}` },
                          React.createElement(
                            View,
                            { style: styles.itemHeader },
                            React.createElement(Text, { style: styles.metaLabelBold }, 'Critérios Jornada 360°'),
                            React.createElement(Badge, {
                              label: m.eligibility.eligible ? 'Apto ✓' : 'Em formação',
                              variant: m.eligibility.eligible ? 'success' : 'warning',
                              size: 'sm',
                            })
                          ),
                          m.eligibility.completedLabels.map((lbl, i) =>
                            React.createElement(Text, { key: `ok_${i}`, style: styles.criteriaMet }, `✓ ${lbl}`)
                          ),
                          m.eligibility.missingLabels.map((lbl, i) =>
                            React.createElement(Text, { key: `miss_${i}`, style: styles.criteriaMissing }, `• Pendente: ${lbl}`)
                          )
                        )
                    )
                  )
                : React.createElement(
                    View,
                    { style: { gap: SPACING.md }, testID: 'empty_ministries_container' },
                    React.createElement(EmptyState, {
                      title: 'Nenhum ministério vinculado',
                      description: hasGiftsTest
                        ? 'Você já realizou o seu Teste de Dons! Veja abaixo os ministérios e os critérios da Jornada 360°.'
                        : 'Realize o Teste de Dons para descobrir onde atuar e servir.',
                      iconName: 'heart-handshake',
                      testID: 'empty_ministries',
                    }),
                    onNavigateToGifts &&
                      React.createElement(Button, {
                        label: hasGiftsTest ? 'Ver Meus Dons' : 'Fazer Teste de Dons',
                        onPress: onNavigateToGifts,
                        variant: hasGiftsTest ? 'outline' : 'primary',
                        size: 'sm',
                        testID: 'btn_ministries_gifts_action',
                      })
                  ),
              churchMinistries.length > 0 &&
                React.createElement(
                  View,
                  { testID: 'church_ministries_criteria_section', style: { gap: SPACING.sm } },
                  React.createElement(
                    Text,
                    { style: styles.subSectionHeading },
                    'Ministérios da Igreja & Critérios Jornada 360°'
                  ),
                  churchMinistries.map((cm) => {
                    const el = cm.eligibility;
                    const needsGiftsRedirect =
                      !hasGiftsTest &&
                      onNavigateToGifts &&
                      Boolean(el?.missingLabels.some((lbl) => lbl.toLowerCase().includes('teste de dons')));

                    return React.createElement(
                      Card,
                      {
                        key: cm.id,
                        variant: cm.isEnrolled ? 'goldBordered' : 'default',
                        padding: 'md',
                        testID: `church_ministry_${cm.id}`,
                      },
                      React.createElement(
                        View,
                        { style: styles.itemHeader },
                        React.createElement(Text, { style: styles.itemName }, cm.name),
                        React.createElement(Badge, {
                          label: el
                            ? el.eligible
                              ? 'Apto (Jornada 360°)'
                              : 'Critérios Pendentes'
                            : cm.isEnrolled
                              ? 'Ativo'
                              : 'Aberto',
                          variant: el?.eligible ? 'success' : el ? 'warning' : 'default',
                          size: 'sm',
                        })
                      ),
                      cm.description && React.createElement(Text, { style: styles.itemDesc }, cm.description),
                      el?.hasCriteria
                        ? React.createElement(
                            View,
                            { style: styles.criteriaBox },
                            el.completedLabels.map((lbl, i) =>
                              React.createElement(Text, { key: `cm_ok_${i}`, style: styles.criteriaMet }, `✓ ${lbl}`)
                            ),
                            el.missingLabels.map((lbl, i) =>
                              React.createElement(Text, { key: `cm_miss_${i}`, style: styles.criteriaMissing }, `• Pendente: ${lbl}`)
                            )
                          )
                        : React.createElement(
                            Text,
                            { style: styles.metaLine },
                            'Sem pré-requisitos específicos na Jornada 360°.'
                          ),
                      needsGiftsRedirect &&
                        React.createElement(
                          View,
                          { style: { marginTop: SPACING.sm } },
                          React.createElement(Button, {
                            label: 'Realizar Teste de Dons',
                            onPress: onNavigateToGifts!,
                            variant: 'primary',
                            size: 'sm',
                            testID: `btn_ministry_gifts_${cm.id}`,
                          })
                        )
                    );
                  })
                )
            )),

      // Tab 3: Scales
      activeTab === 'scales' &&
        (myScales.length > 0
          ? React.createElement(
              View,
              { style: { gap: SPACING.sm } },
              upcomingScales.length > 0 &&
                React.createElement(Text, { style: styles.subSectionHeadingInline }, `Próximas Escalas (${upcomingScales.length})`),
              [...upcomingScales, ...pastScales].map((s, idx) =>
                React.createElement(
                  View,
                  { key: s.id },
                  idx === upcomingScales.length &&
                    pastScales.length > 0 &&
                    React.createElement(Text, { style: styles.subSectionHeading }, `Histórico de Escalas (${pastScales.length})`),
                  React.createElement(
                    Card,
                    {
                      variant: s.status === 'pending' ? 'goldBordered' : 'default',
                      padding: 'md',
                      testID: `scale_${s.id}`,
                    },
                    React.createElement(
                      View,
                      { style: styles.itemHeader },
                      React.createElement(Text, { style: styles.itemName }, s.eventTitle),
                      React.createElement(Badge, {
                        label:
                          s.status === 'confirmed'
                            ? 'Confirmado'
                            : s.status === 'declined'
                            ? 'Indisponível'
                            : s.status === 'substituted'
                            ? 'Substituído'
                            : 'Pendente',
                        variant:
                          s.status === 'confirmed'
                            ? 'success'
                            : s.status === 'declined' || s.status === 'substituted'
                            ? 'danger'
                            : 'warning',
                        size: 'sm',
                      })
                    ),
                    React.createElement(
                      Text,
                      { style: styles.metaLine },
                      `Ministério: ${s.ministryName} • Função: ${s.role}`
                    ),
                    React.createElement(
                      Text,
                      { style: styles.metaLine },
                      `Data: ${formatDate(s.date)} • ${s.startTime} às ${s.endTime}`
                    ),
                    s.status === 'pending' &&
                      React.createElement(
                        View,
                        { style: styles.scaleActions, testID: `scale_actions_${s.id}` },
                        React.createElement(
                          View,
                          { style: styles.scaleActionBtnWrapper },
                          React.createElement(Button, {
                            label: 'Confirmar Presença',
                            onPress: () => runBusyAction(`confirm_${s.id}`, () => onConfirmScale(s.id), 'Presença na escala confirmada!'),
                            variant: 'primary',
                            size: 'sm',
                            loading: busyActionId === `confirm_${s.id}`,
                            disabled: busyActionId !== null,
                            testID: `btn_confirm_scale_${s.id}`,
                          })
                        ),
                        onSubstituteScale
                          ? React.createElement(
                              View,
                              { style: styles.scaleActionBtnWrapper },
                              React.createElement(Button, {
                                label: 'Solicitar Substituição',
                                onPress: () => runBusyAction(`sub_${s.id}`, () => onSubstituteScale(s.id), 'Solicitação de substituição registrada.'),
                                variant: 'outline',
                                size: 'sm',
                                loading: busyActionId === `sub_${s.id}`,
                                disabled: busyActionId !== null,
                                testID: `btn_substitute_scale_${s.id}`,
                              })
                            )
                          : React.createElement(
                              View,
                              { style: styles.scaleActionBtnWrapper },
                              React.createElement(Button, {
                                label: 'Não Poderei',
                                onPress: () => runBusyAction(`decline_${s.id}`, () => onDeclineScale(s.id), 'Disponibilidade atualizada.'),
                                variant: 'outline',
                                size: 'sm',
                                loading: busyActionId === `decline_${s.id}`,
                                disabled: busyActionId !== null,
                                testID: `btn_decline_scale_${s.id}`,
                              })
                            )
                      )
                  )
                )
              )
            )
          : React.createElement(EmptyState, {
              title: 'Nenhuma escala futura',
              description: 'Você não possui escalas de serviço agendadas no momento.',
              iconName: 'calendar',
              testID: 'empty_scales',
            })),

      // Tab 4: Events & Courses
      activeTab === 'events_courses' &&
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: styles.subSectionHeading }, 'Próximos Eventos'),
          events.length > 0
            ? events.map((e) =>
                React.createElement(
                  Card,
                  { key: e.id, variant: e.isRegistered ? 'goldBordered' : 'default', padding: 'md', testID: `event_${e.id}` },
                  React.createElement(
                    View,
                    { style: styles.itemHeader },
                    React.createElement(Text, { style: styles.itemName }, e.title),
                    React.createElement(Badge, {
                      label: e.checkedInAt ? 'Check-in ✓' : e.isRegistered ? 'Inscrito ✓' : formatDate(e.startDate),
                      variant: e.isRegistered ? 'success' : 'info',
                      size: 'sm',
                    })
                  ),
                  e.description &&
                    React.createElement(Text, { style: styles.itemDesc }, e.description),
                  React.createElement(
                    Text,
                    { style: styles.metaLine },
                    `Data: ${formatDate(e.startDate)}${e.startTime ? ` • ${e.startTime}` : ''}${e.location ? ` • ${e.location}` : ''}`
                  ),
                  e.isRegistered
                    ? React.createElement(
                        View,
                        { style: { marginTop: SPACING.sm } },
                        React.createElement(Button, {
                          label: receiptEventId === e.id ? 'Ocultar QR / Comprovante' : 'Ver QR de Check-in',
                          onPress: () => setReceiptEventId((prev) => (prev === e.id ? null : e.id)),
                          variant: 'outline',
                          size: 'sm',
                          testID: `btn_event_receipt_${e.id}`,
                        }),
                        receiptEventId === e.id &&
                          React.createElement(
                            View,
                            { style: styles.qrReceiptBox, testID: `modal_event_receipt_${e.id}` },
                            React.createElement(Text, { style: styles.qrCodeBanner }, '▄▄█▄▄  [QR CHECK-IN]  ▄▄█▄▄'),
                            React.createElement(
                              Text,
                              { style: styles.qrCodeText },
                              `Código: MC-${(e.registrationId || e.id).slice(0, 8).toUpperCase()}`
                            ),
                            React.createElement(
                              Text,
                              { style: styles.metaLine },
                              `Status: ${e.checkedInAt ? 'Presença confirmada no local' : 'Inscrição confirmada'}`
                            )
                          )
                      )
                    : e.requiresRegistration &&
                      React.createElement(
                        View,
                        { style: { marginTop: SPACING.sm } },
                        React.createElement(Button, {
                          label: 'Inscrever-se',
                          onPress: () => runBusyAction(`reg_${e.id}`, () => onRegisterEvent(e.id), 'Inscrição no evento confirmada!'),
                          variant: 'secondary',
                          size: 'sm',
                          loading: busyActionId === `reg_${e.id}`,
                          disabled: busyActionId !== null,
                          testID: `btn_reg_event_${e.id}`,
                        })
                      )
                )
              )
            : React.createElement(Text, { style: styles.emptyText }, 'Nenhum evento futuro cadastrado.'),

          React.createElement(Text, { style: styles.subSectionHeading }, 'Cursos Disponíveis'),
          courses.length > 0
            ? courses.map((c) => {
                const isEnrolled = c.status !== 'available';
                const pct = c.progressPercent ?? 0;
                const modules = c.modules || [];
                const completedIds = c.completedModuleIds || [];
                return React.createElement(
                  Card,
                  { key: c.id, variant: c.status === 'completed' ? 'goldBordered' : 'default', padding: 'md', testID: `course_${c.id}` },
                  React.createElement(
                    View,
                    { style: styles.itemHeader },
                    React.createElement(Text, { style: styles.itemName }, c.title),
                    React.createElement(Badge, {
                      label:
                        c.status === 'completed'
                          ? 'Concluído ✓'
                          : isEnrolled
                            ? `${pct}% • ${c.completedLessons || 0}/${c.totalLessons}`
                            : `${c.totalLessons} módulos`,
                      variant: c.status === 'completed' ? 'success' : 'gold',
                      size: 'sm',
                    })
                  ),
                  c.description &&
                    React.createElement(Text, { style: styles.itemDesc }, c.description),
                  isEnrolled &&
                    React.createElement(
                      View,
                      { style: { marginVertical: SPACING.xs } },
                      React.createElement(ProgressBar, { percentage: pct, showLabel: true })
                    ),
                  isEnrolled &&
                    modules.length > 0 &&
                    onCompleteCourseModule &&
                    React.createElement(
                      View,
                      { style: { marginTop: SPACING.xs, gap: 4 } },
                      modules.map((mod) =>
                        React.createElement(
                          TouchableOpacity,
                          {
                            key: mod.id,
                            testID: `btn_course_module_${mod.id}`,
                            disabled: mod.completed || busyActionId !== null,
                            onPress: () =>
                              runBusyAction(
                                `mod_${mod.id}`,
                                () => onCompleteCourseModule(c.id, mod.id, modules.length, completedIds),
                                `Módulo "${mod.title}" concluído!`
                              ),
                            style: styles.moduleRow,
                          },
                          React.createElement(
                            Text,
                            { style: mod.completed ? styles.moduleTitleDone : styles.moduleTitle },
                            `${mod.completed ? '✓' : '○'} ${mod.orderIndex}. ${mod.title}`
                          )
                        )
                      )
                    ),
                  !isEnrolled &&
                    React.createElement(
                      View,
                      { style: { marginTop: SPACING.sm } },
                      React.createElement(Button, {
                        label: 'Começar Curso',
                        onPress: () => runBusyAction(`course_${c.id}`, () => onEnrollCourse(c.id), 'Matrícula no curso realizada!'),
                        variant: 'outline',
                        size: 'sm',
                        loading: busyActionId === `course_${c.id}`,
                        disabled: busyActionId !== null,
                        testID: `btn_enroll_course_${c.id}`,
                      })
                    )
                );
              })
            : React.createElement(Text, { style: styles.emptyText }, 'Nenhum curso aberto no momento.')
        )
    )
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundLight,
  },
  tabBarContainer: {
    backgroundColor: COLORS.surfaceCard,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    paddingVertical: SPACING.sm + 2,
    flexGrow: 0,
  },
  tabBarContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    gap: SPACING.sm,
    flexGrow: 1,
  },
  tabButton: {
    paddingHorizontal: SPACING.md + 4,
    paddingVertical: SPACING.sm,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.full,
    backgroundColor: COLORS.surfaceCardMuted,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  tabButtonActive: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.navy,
  },
  tabButtonText: {
    fontSize: TYPOGRAPHY.sizes.xs + 1,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  tabButtonTextActive: {
    color: COLORS.surfaceCard,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  scrollContent: {
    padding: SPACING.lg,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    gap: SPACING.sm,
  },
  itemName: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    flex: 1,
  },
  itemDesc: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textSecondary,
    marginBottom: 6,
  },
  metaLine: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginBottom: 2,
  },
  scaleActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  scaleActionBtnWrapper: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 135,
  },
  subSectionHeading: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  emptyText: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textMuted,
    fontStyle: 'italic',
    marginBottom: SPACING.md,
  },
  subSectionHeadingInline: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.xs,
  },
  feedbackSuccess: {
    backgroundColor: COLORS.successLight,
    borderColor: COLORS.success,
    borderWidth: 1,
    borderRadius: RADII.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.md,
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
    borderRadius: RADII.sm,
    padding: SPACING.sm,
    marginBottom: SPACING.md,
  },
  feedbackErrorText: {
    color: COLORS.danger,
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  metaLabelBold: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.xs,
  },
  attendanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  attendanceName: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
  },
  qrReceiptBox: {
    marginTop: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceCardMuted,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    alignItems: 'center',
    gap: 4,
  },
  qrCodeBanner: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    letterSpacing: 1,
  },
  qrCodeText: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.goldDark,
  },
  moduleRow: {
    paddingVertical: 4,
    paddingHorizontal: SPACING.xs,
  },
  moduleTitle: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.navy,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  moduleTitleDone: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.success,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  selfAttendanceBox: {
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    gap: SPACING.xs,
  },
  leaderValidationBox: {
    marginTop: SPACING.sm,
    padding: SPACING.sm,
    backgroundColor: COLORS.backgroundLight,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: SPACING.xs,
  },
  wrapActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  flexActionItem: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 125,
  },
  worshipItem: {
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    marginTop: SPACING.xs,
    gap: 4,
  },
  worshipTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
    flex: 1,
  },
  worshipFormBox: {
    marginTop: SPACING.md,
    padding: SPACING.md,
    backgroundColor: COLORS.backgroundLight,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: SPACING.sm,
  },
  criteriaBox: {
    marginTop: SPACING.sm,
    padding: SPACING.sm,
    backgroundColor: COLORS.backgroundLight,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 4,
  },
  criteriaMet: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.success,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  criteriaMissing: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
});
