import React from 'react';
import { Avatar } from '../../components/Avatar.js';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Header } from '../../components/Header.js';
import { Input } from '../../components/Input.js';
import { Platform, SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from '../../components/native.js';
import { APP_CONFIG } from '../../constants/config.js';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens.js';
import { ActiveChurch, ChurchMembership, UserProfile, ViewMode } from '../../types/auth.js';
import { formatDate, formatDateForInput, parseAndValidateBirthDate } from '../../utils/dateFormatter.js';
import { formatPhone, formatRole } from '../../utils/roleFormatter.js';
import { safeUseState } from '../../utils/state.js';
import { photoService } from '../../services/photoService.js';

export interface MemberProfileScreenProps {
  user: UserProfile;
  activeChurch: ActiveChurch | null;
  churches: ChurchMembership[];
  currentView: ViewMode;
  canSwitchToLeader?: boolean;
  onToggleRoleView?: () => void;
  onSwitchChurch?: (churchId: string) => Promise<void>;
  onRequestAccountDeletion?: () => Promise<void>;
  onUpdateProfile?: (updates: {
    fullName: string;
    phone?: string | null;
    birthDate?: string | null;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  testID?: string;
}

export const MemberProfileScreen: React.FC<MemberProfileScreenProps> = ({
  user,
  activeChurch,
  churches,
  currentView,
  canSwitchToLeader = false,
  onToggleRoleView,
  onSwitchChurch,
  onRequestAccountDeletion,
  onUpdateProfile,
  onLogout,
  testID = 'screen_member_profile',
}) => {
  const [isEditing, setIsEditing] = safeUseState(false);
  const [editName, setEditName] = safeUseState(user.fullName);
  const [editPhone, setEditPhone] = safeUseState(user.phone || '');
  const [editBirthDate, setEditBirthDate] = safeUseState(user.birthDate || '');
  const [isSubmitting, setIsSubmitting] = safeUseState(false);
  const [errorMsg, setErrorMsg] = safeUseState<string | null>(null);
  const [successMsg, setSuccessMsg] = safeUseState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = safeUseState(false);
  const [confirmLogout, setConfirmLogout] = safeUseState(false);
  const [switchingChurchId, setSwitchingChurchId] = safeUseState<string | null>(null);
  const [legalDocOpen, setLegalDocOpen] = safeUseState<'privacy' | 'terms' | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = safeUseState(false);
  const [requestingDeletion, setRequestingDeletion] = safeUseState(false);
  const [showPhotoModal, setShowPhotoModal] = safeUseState(false);
  const [photoUrlInput, setPhotoUrlInput] = safeUseState(user.avatarUrl || '');
  const [isSavingPhoto, setIsSavingPhoto] = safeUseState(false);
  const [currentAvatarUrl, setCurrentAvatarUrl] = safeUseState<string | null>(user.avatarUrl || null);

  const handleSwitchChurchPress = async (churchId: string) => {
    if (!onSwitchChurch || churchId === activeChurch?.id) return;
    setSwitchingChurchId(churchId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onSwitchChurch(churchId);
      const selected = churches.find((c) => c.churchId === churchId);
      setSuccessMsg(`Igreja ativa alterada para ${selected?.churchName || 'nova congregação'}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível trocar de igreja.');
    } finally {
      setSwitchingChurchId(null);
    }
  };

  const handleOpenExternalLegal = (path: '/privacidade' | '/termos') => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rn = require('react-native');
      const url = `https://www.meuchamado.org${path}`;
      if (rn?.Linking?.openURL) {
        rn.Linking.openURL(url).catch(() => {});
      }
    } catch {
      // Inline summary remains visible in non-RN/headless environments
    }
  };

  const handleConfirmAccountDeletion = async () => {
    setRequestingDeletion(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (onRequestAccountDeletion) {
        await onRequestAccountDeletion();
      }
      setConfirmDeleteAccount(false);
      setSuccessMsg(
        'Solicitação de exclusão de conta (LGPD) registrada. Nossa equipe e a secretaria da igreja processarão seu pedido em até 15 dias úteis.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível registrar a solicitação de exclusão.');
    } finally {
      setRequestingDeletion(false);
    }
  };

  const handlePickFromGallery = async () => {
    setErrorMsg(null);
    try {
      const picked = await photoService.pickImageFromGallery();
      if (picked) {
        setPhotoUrlInput(picked.uri);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Falha ao acessar galeria.');
    }
  };

  const handleTakePhoto = async () => {
    setErrorMsg(null);
    try {
      const taken = await photoService.takePhotoWithCamera();
      if (taken) {
        setPhotoUrlInput(taken.uri);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Falha ao abrir câmera.');
    }
  };

  const handleSavePhoto = async () => {
    if (!activeChurch?.personId || !activeChurch?.id) {
      setErrorMsg('Não foi possível identificar o membro ativo nesta igreja.');
      return;
    }
    setIsSavingPhoto(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await photoService.updatePersonPhoto(
        activeChurch.personId,
        activeChurch.id,
        photoUrlInput.trim() || null
      );
      if (res.success) {
        setCurrentAvatarUrl(res.photoUrl || null);
        user.avatarUrl = res.photoUrl || null;
        setSuccessMsg(res.message || 'Foto atualizada com sucesso.');
        setShowPhotoModal(false);
      } else {
        setErrorMsg(res.error || 'Falha ao atualizar foto.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao processar foto.');
    } finally {
      setIsSavingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!activeChurch?.personId || !activeChurch?.id) return;
    setIsSavingPhoto(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await photoService.removePhoto(
        activeChurch.personId,
        activeChurch.id,
        currentAvatarUrl || user?.avatarUrl
      );
      if (res.success) {
        setCurrentAvatarUrl(null);
        setPhotoUrlInput('');
        user.avatarUrl = null;
        setSuccessMsg('Foto removida com sucesso.');
        setShowPhotoModal(false);
      } else {
        setErrorMsg(res.error || 'Falha ao remover foto.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao remover foto.');
    } finally {
      setIsSavingPhoto(false);
    }
  };

  const handleStartEdit = () => {
    setEditName(user.fullName);
    setEditPhone(user.phone || '');
    setEditBirthDate(formatDateForInput(user.birthDate));
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setErrorMsg(null);
    setIsEditing(false);
  };

  const handleSaveEdit = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedName = editName.trim();
    if (!trimmedName) {
      setErrorMsg('Por favor, informe seu nome completo.');
      return;
    }

    const trimmedPhone = editPhone.trim();
    if (trimmedPhone && trimmedPhone.length > 30) {
      setErrorMsg('O telefone não pode exceder 30 caracteres.');
      return;
    }

    let isoBirthDate: string | null = null;
    const trimmedBirth = editBirthDate.trim();
    if (trimmedBirth) {
      const birthValidation = parseAndValidateBirthDate(trimmedBirth);
      if (!birthValidation.isValid) {
        setErrorMsg(birthValidation.error || 'Data de nascimento inválida.');
        return;
      }
      isoBirthDate = birthValidation.isoDate || null;
    }

    setIsSubmitting(true);
    try {
      if (onUpdateProfile) {
        await onUpdateProfile({
          fullName: trimmedName,
          phone: trimmedPhone || null,
          birthDate: isoBirthDate,
        });
      }
      setSuccessMsg('Dados pessoais atualizados com sucesso!');
      setIsEditing(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Falha ao atualizar dados. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  let expoConstants: any = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-constants');
    expoConstants = mod?.default || mod;
  } catch {
    expoConstants = null;
  }

  const appVersion = expoConstants?.expoConfig?.version || APP_CONFIG.appVersion || '1.0.0';
  const buildNumber = expoConstants?.expoConfig?.android?.versionCode || APP_CONFIG.buildNumber || 5;
  const platformName = Platform.OS === 'android' ? 'Android' : Platform.OS === 'ios' ? 'iOS' : 'Web';
  const supabaseUrl = expoConstants?.expoConfig?.extra?.supabaseUrl || APP_CONFIG.defaultSupabaseUrl;
  const isStaging = supabaseUrl.includes('shdtswqrwrqyzrcvwcgu');
  const isProd = supabaseUrl.includes('tzhtvtgzxlfdmeupcgpg');
  const environmentName = isProd ? 'Produção' : isStaging ? 'Homologação (Staging)' : 'Desenvolvimento Local';

  return React.createElement(
    SafeAreaView,
    {
      testID,
      style: styles.container,
    },
    React.createElement(Header, {
      title: 'Meu Perfil',
      subtitle: 'Dados Pessoais & Acesso',
      currentView,
      canSwitchRole: canSwitchToLeader,
      onToggleRoleView,
      testID: 'profile_header',
    }),
    React.createElement(
      ScrollView,
      { contentContainerStyle: styles.scrollContent },

      // Feedback messages
      successMsg &&
        React.createElement(
          View,
          { style: styles.successBanner, testID: 'profile_success_banner' },
          React.createElement(Text, { style: styles.successText }, `✓ ${successMsg}`)
        ),
      errorMsg &&
        React.createElement(
          View,
          { style: styles.errorBanner, testID: 'profile_error_banner' },
          React.createElement(Text, { style: styles.errorText }, `! ${errorMsg}`)
        ),

      // 1. Personal Data Card
      React.createElement(
        Card,
        { variant: 'goldBordered', padding: 'lg', testID: 'card_user_info' },
        React.createElement(
          View,
          { style: styles.avatarHeader },
          React.createElement(Avatar, {
            name: user.fullName,
            avatarUrl: currentAvatarUrl,
            size: 64,
            editable: true,
            onPress: () => setShowPhotoModal(!showPhotoModal),
            testID: 'profile_avatar',
          }),
          React.createElement(
            View,
            { style: styles.avatarHeaderText },
            React.createElement(Text, { style: styles.userName }, user.fullName),
            React.createElement(
              View,
              { style: styles.emailTagRow },
              React.createElement(Text, { style: styles.userEmail }, user.email),
              React.createElement(Badge, { label: 'Acesso', variant: 'default', size: 'sm' })
            )
          )
        ),
        showPhotoModal &&
          React.createElement(
            View,
            { style: styles.photoModalBox, testID: 'photo_modal_box' },
            React.createElement(Text, { style: styles.formTitle }, 'Alterar Foto de Perfil'),
            React.createElement(
              View,
              { style: styles.editButtonsRow },
              React.createElement(Button, {
                label: 'Galeria',
                onPress: handlePickFromGallery,
                variant: 'secondary',
                size: 'sm',
                disabled: isSavingPhoto,
                testID: 'btn_pick_gallery',
              }),
              React.createElement(Button, {
                label: 'Câmera',
                onPress: handleTakePhoto,
                variant: 'secondary',
                size: 'sm',
                disabled: isSavingPhoto,
                testID: 'btn_take_camera',
              })
            ),
            React.createElement(Input, {
              label: 'URL da Foto ou Caminho Selecionado',
              placeholder: 'https://exemplo.com/sua-foto.jpg',
              value: photoUrlInput,
              onChangeText: setPhotoUrlInput,
              autoCapitalize: 'none',
              autoCorrect: false,
              testID: 'input_photo_url',
            }),
            React.createElement(
              View,
              { style: styles.editButtonsRow },
              React.createElement(Button, {
                label: 'Salvar Foto',
                onPress: handleSavePhoto,
                variant: 'primary',
                loading: isSavingPhoto,
                disabled: isSavingPhoto,
                testID: 'btn_save_photo',
              }),
              currentAvatarUrl &&
                React.createElement(Button, {
                  label: 'Remover',
                  onPress: handleRemovePhoto,
                  variant: 'outline',
                  loading: isSavingPhoto,
                  disabled: isSavingPhoto,
                  testID: 'btn_remove_photo',
                }),
              React.createElement(Button, {
                label: 'Cancelar',
                onPress: () => setShowPhotoModal(false),
                variant: 'outline',
                disabled: isSavingPhoto,
                testID: 'btn_cancel_photo',
              })
            )
          ),

        React.createElement(View, { style: styles.divider }),

        isEditing
          ? React.createElement(
              View,
              { style: styles.editForm, testID: 'profile_edit_form' },
              React.createElement(Text, { style: styles.formTitle }, 'Editar Informações'),
              React.createElement(Input, {
                label: 'Nome Completo',
                placeholder: 'Seu nome completo',
                value: editName,
                onChangeText: setEditName,
                autoCapitalize: 'words',
                testID: 'input_profile_name',
              }),
              React.createElement(Input, {
                label: 'Telefone',
                placeholder: '(11) 99999-9999',
                value: editPhone,
                onChangeText: setEditPhone,
                keyboardType: 'phone-pad',
                autoCapitalize: 'none',
                testID: 'input_profile_phone',
              }),
              React.createElement(Input, {
                label: 'Data de Nascimento',
                placeholder: 'DD/MM/AAAA (ex: 20/05/1990)',
                value: editBirthDate,
                onChangeText: setEditBirthDate,
                keyboardType: 'default',
                autoCapitalize: 'none',
                helperText: 'Informe no formato DD/MM/AAAA ou AAAA-MM-DD.',
                testID: 'input_profile_birth_date',
              }),
              React.createElement(
                View,
                { style: styles.editButtonsRow },
                React.createElement(
                  View,
                  { style: { flex: 1 } },
                  React.createElement(Button, {
                    label: 'Salvar',
                    onPress: handleSaveEdit,
                    variant: 'primary',
                    loading: isSubmitting,
                    disabled: isSubmitting,
                    testID: 'btn_save_profile',
                  })
                ),
                React.createElement(
                  View,
                  { style: { flex: 1 } },
                  React.createElement(Button, {
                    label: 'Cancelar',
                    onPress: handleCancelEdit,
                    variant: 'outline',
                    disabled: isSubmitting,
                    testID: 'btn_cancel_profile',
                  })
                )
              )
            )
          : React.createElement(
              View,
              { testID: 'profile_view_mode' },
              React.createElement(
                View,
                { style: styles.infoRow },
                React.createElement(Text, { style: styles.infoLabel }, 'Telefone'),
                React.createElement(
                  Text,
                  { style: styles.infoValue, testID: 'profile_phone_value' },
                  formatPhone(user.phone)
                )
              ),
              React.createElement(
                View,
                { style: styles.infoRow },
                React.createElement(Text, { style: styles.infoLabel }, 'Nascimento'),
                React.createElement(
                  Text,
                  { style: styles.infoValue, testID: 'profile_birth_value' },
                  user.birthDate ? formatDate(user.birthDate) : 'Não informado'
                )
              ),
              React.createElement(
                View,
                { style: styles.infoRow },
                React.createElement(Text, { style: styles.infoLabel }, 'Batismo'),
                React.createElement(
                  Text,
                  { style: styles.infoValue },
                  user.baptismDate ? formatDate(user.baptismDate) : 'A confirmar com a igreja'
                )
              ),
              React.createElement(
                View,
                { style: { marginTop: SPACING.md } },
                React.createElement(Button, {
                  label: 'Editar Dados Pessoais',
                  onPress: handleStartEdit,
                  variant: 'primary',
                  size: 'sm',
                  testID: 'btn_edit_profile',
                })
              )
            )
      ),

      // 2. Church & Role Card (with Multi-Church Switcher when >1 active membership)
      React.createElement(
        Card,
        { variant: 'default', padding: 'lg', testID: 'card_church_info' },
        React.createElement(Text, { style: styles.sectionTitle }, 'Igreja Conectada'),
        React.createElement(
          View,
          { style: styles.churchHeader },
          React.createElement(
            View,
            { style: { flex: 1, marginRight: SPACING.sm } },
            React.createElement(
              Text,
              { style: styles.churchName },
              activeChurch ? activeChurch.name : 'Nenhuma igreja selecionada'
            ),
            React.createElement(
              Text,
              { style: styles.churchMeta },
              churches.length > 1
                ? `${churches.length} vínculos ativos cadastrados`
                : 'Vínculo ministerial ativo'
            )
          ),
          React.createElement(Badge, {
            label: formatRole(activeChurch?.role),
            variant: activeChurch?.role === 'owner' ? 'gold' : 'default',
            size: 'md',
            testID: 'badge_church_role',
          })
        ),
        churches.length > 1 &&
          onSwitchChurch &&
          React.createElement(
            View,
            { style: styles.churchSwitcherList, testID: 'church_selector_list' },
            React.createElement(Text, { style: styles.churchSwitcherHeading }, 'Alternar Congregação'),
            churches.map((c) => {
              const isCurrent = c.churchId === activeChurch?.id;
              return React.createElement(
                TouchableOpacity,
                {
                  key: c.churchId,
                  testID: `btn_switch_church_${c.churchId}`,
                  onPress: () => handleSwitchChurchPress(c.churchId),
                  disabled: switchingChurchId !== null,
                  style: [
                    styles.churchOptionButton,
                    isCurrent ? styles.churchOptionButtonActive : null,
                  ],
                },
                React.createElement(
                  View,
                  { style: { flex: 1, marginRight: SPACING.sm } },
                  React.createElement(
                    Text,
                    { style: [styles.churchOptionName, isCurrent ? styles.churchOptionNameActive : null] },
                    c.churchName
                  ),
                  React.createElement(Text, { style: styles.churchOptionRole }, formatRole(c.role))
                ),
                React.createElement(Badge, {
                  label:
                    switchingChurchId === c.churchId
                      ? 'Trocando...'
                      : isCurrent
                        ? 'Ativa ✓'
                        : 'Selecionar',
                  variant: isCurrent ? 'gold' : 'default',
                  size: 'sm',
                })
              );
            })
          )
      ),

      // 3. Switch Profile View (if authorized leader)
      canSwitchToLeader &&
        React.createElement(
          Card,
          { variant: 'default', padding: 'md', testID: 'card_switch_mode' },
          React.createElement(Text, { style: styles.sectionTitle }, 'Visão da Plataforma'),
          React.createElement(
            Text,
            { style: styles.modeDesc },
            currentView === 'leader'
              ? 'Você está na Visão de Líder (Acompanhamento Pastoral).'
              : 'Você está na Visão de Membro (Jornada Pessoal).'
          ),
          React.createElement(
            View,
            { style: { marginTop: SPACING.sm } },
            React.createElement(Button, {
              label:
                currentView === 'leader'
                  ? 'Alternar para Visão de Membro'
                  : 'Alternar para Visão de Líder',
              onPress: onToggleRoleView || (() => {}),
              variant: 'secondary',
              size: 'sm',
              testID: 'btn_toggle_role_profile',
            })
          )
        ),

      // 4. Logout Section (discrete secondary styling with confirmation)
      React.createElement(
        View,
        { style: styles.logoutWrapper },
        confirmLogout
          ? React.createElement(
              Card,
              { variant: 'default', padding: 'md', testID: 'card_confirm_logout' },
              React.createElement(
                Text,
                { style: styles.confirmLogoutTitle },
                'Deseja realmente encerrar a sessão?'
              ),
              React.createElement(
                View,
                { style: styles.confirmButtonsRow },
                React.createElement(
                  View,
                  { style: { flex: 1 } },
                  React.createElement(Button, {
                    label: 'Sim, Sair',
                    onPress: handleLogout,
                    variant: 'danger',
                    size: 'sm',
                    loading: isLoggingOut,
                    testID: 'btn_confirm_logout',
                  })
                ),
                React.createElement(
                  View,
                  { style: { flex: 1 } },
                  React.createElement(Button, {
                    label: 'Cancelar',
                    onPress: () => setConfirmLogout(false),
                    variant: 'outline',
                    size: 'sm',
                    disabled: isLoggingOut,
                    testID: 'btn_cancel_logout',
                  })
                )
              )
            )
          : React.createElement(Button, {
              label: 'Encerrar Sessão',
              onPress: () => setConfirmLogout(true),
              variant: 'outline',
              size: 'sm',
              testID: 'btn_logout',
            })
      ),

      // 5. Sobre o Meu Chamado (Identificação de Versão e Compilação)
      React.createElement(
        Card,
        { variant: 'default', padding: 'lg', testID: 'card_about_app' },
        React.createElement(
          View,
          { style: styles.aboutHeaderRow },
          React.createElement(Text, { style: styles.sectionTitle }, 'Sobre o Meu Chamado'),
          React.createElement(Badge, {
            label: isStaging ? 'Homologação' : isProd ? 'Oficial' : 'Dev',
            variant: isStaging ? 'gold' : 'default',
            size: 'sm',
            testID: 'badge_app_env',
          })
        ),
        React.createElement(
          View,
          { style: styles.infoRow },
          React.createElement(Text, { style: styles.infoLabel }, 'Versão Comercial'),
          React.createElement(Text, { style: styles.infoValue, testID: 'text_app_version' }, `v${appVersion}`)
        ),
        React.createElement(
          View,
          { style: styles.infoRow },
          React.createElement(Text, { style: styles.infoLabel }, 'Número de Compilação (Build)'),
          React.createElement(Text, { style: styles.infoValue, testID: 'text_build_number' }, `${buildNumber}`)
        ),
        React.createElement(
          View,
          { style: styles.infoRow },
          React.createElement(Text, { style: styles.infoLabel }, 'Plataforma'),
          React.createElement(Text, { style: styles.infoValue, testID: 'text_platform' }, platformName)
        ),
        React.createElement(
          View,
          { style: styles.infoRow },
          React.createElement(Text, { style: styles.infoLabel }, 'Ambiente'),
          React.createElement(
            Text,
            {
              style: [styles.infoValue, { color: isStaging ? COLORS.goldDark : COLORS.navy, fontWeight: TYPOGRAPHY.weights.semibold }],
              testID: 'text_environment',
            },
            environmentName
          )
        ),
        React.createElement(
          View,
          { style: styles.infoRow },
          React.createElement(Text, { style: styles.infoLabel }, 'Identificador'),
          React.createElement(Text, { style: styles.infoValue }, 'org.meuchamado.app')
        )
      ),

      // 6. Privacidade, Termos e Conta (Conformidade LGPD & Lojas Android/iOS)
      React.createElement(
        Card,
        { variant: 'default', padding: 'lg', testID: 'card_compliance_legal' },
        React.createElement(Text, { style: styles.sectionTitle }, 'Privacidade, Termos e Conta (LGPD)'),
        React.createElement(
          Text,
          { style: styles.modeDesc },
          'Seus dados ministeriais são isolados por igreja conforme a LGPD. Anotações pastorais confidenciais nunca são compartilhadas sem autorização.'
        ),
        React.createElement(
          View,
          { style: styles.legalActionsCol },
          React.createElement(Button, {
            label: legalDocOpen === 'privacy' ? 'Fechar Política de Privacidade' : 'Política de Privacidade (LGPD)',
            onPress: () => {
              setLegalDocOpen((prev) => (prev === 'privacy' ? null : 'privacy'));
              handleOpenExternalLegal('/privacidade');
            },
            variant: 'outline',
            size: 'sm',
            testID: 'btn_open_privacy_policy',
          }),
          legalDocOpen === 'privacy' &&
            React.createElement(
              View,
              { style: styles.legalBox, testID: 'panel_legal_privacy' },
              React.createElement(
                Text,
                { style: styles.legalText },
                'Política de Privacidade (meuchamado.org/privacidade): Coletamos apenas dados necessários ao cuidado pastoral, frequência em Life, escalas, eventos e Teste de Dons. Você pode solicitar correção, portabilidade ou exclusão a qualquer momento.'
              )
            ),
          React.createElement(Button, {
            label: legalDocOpen === 'terms' ? 'Fechar Termos de Uso' : 'Termos de Uso',
            onPress: () => {
              setLegalDocOpen((prev) => (prev === 'terms' ? null : 'terms'));
              handleOpenExternalLegal('/termos');
            },
            variant: 'outline',
            size: 'sm',
            testID: 'btn_open_terms',
          }),
          legalDocOpen === 'terms' &&
            React.createElement(
              View,
              { style: styles.legalBox, testID: 'panel_legal_terms' },
              React.createElement(
                Text,
                { style: styles.legalText },
                'Termos de Uso (meuchamado.org/termos): O Meu Chamado é uma plataforma de apoio ao discipulado e gestão ministerial. O uso respeita o código de conduta e sigilo pastoral de cada igreja.'
              )
            ),
          !confirmDeleteAccount
            ? React.createElement(Button, {
                label: 'Solicitar Exclusão de Conta',
                onPress: () => setConfirmDeleteAccount(true),
                variant: 'danger',
                size: 'sm',
                testID: 'btn_request_account_deletion',
              })
            : React.createElement(
                View,
                { style: styles.legalDeleteBox, testID: 'card_confirm_account_deletion' },
                React.createElement(
                  Text,
                  { style: styles.confirmLogoutTitle },
                  'Confirmar solicitação de exclusão de conta (LGPD)?'
                ),
                React.createElement(
                  Text,
                  { style: styles.legalText },
                  'Sua solicitação será encaminhada com protocolo LGPD para remoção/anonimização definitiva dos dados pessoais.'
                ),
                React.createElement(
                  View,
                  { style: styles.confirmButtonsRow },
                  React.createElement(
                    View,
                    { style: { flex: 1 } },
                    React.createElement(Button, {
                      label: 'Confirmar Solicitação',
                      onPress: handleConfirmAccountDeletion,
                      variant: 'danger',
                      size: 'sm',
                      loading: requestingDeletion,
                      testID: 'btn_confirm_account_deletion',
                    })
                  ),
                  React.createElement(
                    View,
                    { style: { flex: 1 } },
                    React.createElement(Button, {
                      label: 'Cancelar',
                      onPress: () => setConfirmDeleteAccount(false),
                      variant: 'outline',
                      size: 'sm',
                      disabled: requestingDeletion,
                      testID: 'btn_cancel_account_deletion',
                    })
                  )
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
    gap: SPACING.md,
  },
  successBanner: {
    backgroundColor: COLORS.successLight,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.success,
  },
  successText: {
    color: COLORS.success,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  errorBanner: {
    backgroundColor: COLORS.dangerLight,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.danger,
  },
  errorText: {
    color: COLORS.danger,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  avatarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  avatarHeaderText: {
    flex: 1,
  },
  userName: {
    fontSize: TYPOGRAPHY.sizes.lg,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  emailTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: 2,
    flexWrap: 'wrap',
  },
  userEmail: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.borderLight,
    marginVertical: SPACING.md,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  infoLabel: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textMuted,
  },
  infoValue: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.textPrimary,
  },
  formTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  editForm: {
    gap: SPACING.xs,
  },
  editButtonsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.sizes.md,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
    marginBottom: SPACING.xs,
  },
  churchHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SPACING.xs,
  },
  aboutHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  churchName: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.navy,
  },
  churchMeta: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  modeDesc: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  logoutWrapper: {
    marginTop: SPACING.sm,
    marginBottom: SPACING.md,
  },
  confirmLogoutTitle: {
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.navy,
    fontWeight: TYPOGRAPHY.weights.semibold,
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },
  confirmButtonsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  churchSwitcherList: {
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    gap: SPACING.sm,
  },
  churchSwitcherHeading: {
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  churchOptionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.backgroundLight,
  },
  churchOptionButtonActive: {
    borderColor: COLORS.gold,
    backgroundColor: '#FFFBEB',
  },
  churchOptionName: {
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.navy,
  },
  churchOptionNameActive: {
    color: COLORS.goldDark,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  churchOptionRole: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  legalActionsCol: {
    marginTop: SPACING.md,
    gap: SPACING.md,
  },
  legalBox: {
    backgroundColor: COLORS.backgroundLight,
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  legalText: {
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  legalDeleteBox: {
    backgroundColor: COLORS.dangerLight,
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.danger,
    gap: SPACING.md,
  },
});
