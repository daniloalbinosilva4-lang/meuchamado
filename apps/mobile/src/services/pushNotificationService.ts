import { Platform } from '../components/native.js';
import { APP_CONFIG } from '../constants/config.js';
import { getGlobalStorageAdapter } from './storage.js';
import { getMobileSupabaseClient } from './supabase.js';

export type PushRegistrationStatus =
  | 'registered'
  | 'permission_denied'
  | 'emulator_unsupported'
  | 'unavailable'
  | 'error';

export interface PushRegistrationResult {
  status: PushRegistrationStatus;
  token?: string | null;
  platform?: 'ios' | 'android';
  message?: string;
}

export interface RegisterPushOptions {
  notificationsModule?: any;
  deviceModule?: any;
  constantsModule?: any;
  platformOS?: string;
  client?: any;
}

function loadExpoDevice(): any {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-device');
    return mod?.default || mod;
  } catch {
    return null;
  }
}

function loadExpoNotifications(): any {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-notifications');
    return mod?.default || mod;
  } catch {
    return null;
  }
}

function loadExpoConstants(): any {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-constants');
    return mod?.default || mod;
  } catch {
    return null;
  }
}

export class PushNotificationService {
  private static instance: PushNotificationService;

  private constructor() {}

  public static getInstance(): PushNotificationService {
    if (!PushNotificationService.instance) {
      PushNotificationService.instance = new PushNotificationService();
    }
    return PushNotificationService.instance;
  }

  async registerDevicePushToken(
    userId: string,
    churchId: string,
    options?: RegisterPushOptions,
  ): Promise<PushRegistrationResult> {
    if (!userId || !churchId) {
      return { status: 'unavailable', message: 'Usuário ou igreja ativa ausentes.' };
    }

    const effectiveOS = options?.platformOS ?? Platform.OS;
    if (effectiveOS !== 'ios' && effectiveOS !== 'android') {
      return {
        status: 'unavailable',
        message: 'Notificações push nativas disponíveis apenas em Android e iOS.',
      };
    }

    const platform: 'ios' | 'android' = effectiveOS === 'ios' ? 'ios' : 'android';
    const Device = options?.deviceModule !== undefined ? options.deviceModule : loadExpoDevice();
    const Notifications =
      options?.notificationsModule !== undefined
        ? options.notificationsModule
        : loadExpoNotifications();
    const Constants =
      options?.constantsModule !== undefined ? options.constantsModule : loadExpoConstants();

    if (Device && Device.isDevice === false) {
      return {
        status: 'emulator_unsupported',
        platform,
        message: 'Emuladores/simuladores não emitem token Push nativo. Fallback seguro ativado.',
      };
    }

    if (!Notifications || typeof Notifications.getExpoPushTokenAsync !== 'function') {
      return {
        status: 'unavailable',
        platform,
        message: 'Módulo nativo de notificações indisponível neste runtime.',
      };
    }

    try {
      if (platform === 'android' && typeof Notifications.setNotificationChannelAsync === 'function') {
        await Notifications.setNotificationChannelAsync('meu-chamado-default', {
          name: 'Avisos e Escalas — Meu Chamado',
          importance: Notifications.AndroidImportance?.DEFAULT ?? 3,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#C4A35A',
        });
      }

      if (typeof Notifications.getPermissionsAsync === 'function') {
        const current = await Notifications.getPermissionsAsync();
        let finalStatus = current?.status;
        if (finalStatus !== 'granted' && typeof Notifications.requestPermissionsAsync === 'function') {
          const requested = await Notifications.requestPermissionsAsync();
          finalStatus = requested?.status;
        }
        if (finalStatus !== 'granted') {
          return {
            status: 'permission_denied',
            platform,
            message: 'Permissão de notificações não concedida pelo usuário.',
          };
        }
      }

      const projectId =
        Constants?.expoConfig?.extra?.eas?.projectId ||
        Constants?.easConfig?.projectId ||
        'c549f3ad-9f97-48d5-81c8-5830a8c90688';

      const tokenResponse = await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined,
      );
      const expoPushToken = typeof tokenResponse === 'string' ? tokenResponse : tokenResponse?.data;

      if (!expoPushToken) {
        return {
          status: 'unavailable',
          platform,
          message: 'Token Push não retornado pelo dispositivo.',
        };
      }

      const deviceName = Device?.deviceName || Device?.modelName || `${platform.toUpperCase()} Device`;
      const nowIso = new Date().toISOString();
      const supabase = options?.client ?? getMobileSupabaseClient();

      const { error } = await supabase.from('device_push_tokens').upsert(
        {
          church_id: churchId,
          auth_user_id: userId,
          expo_push_token: expoPushToken,
          platform,
          device_name: deviceName,
          is_active: true,
          last_seen_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'auth_user_id,expo_push_token' },
      );

      if (error) {
        return {
          status: 'error',
          platform,
          token: expoPushToken,
          message: error.message || 'Falha ao salvar token Push.',
        };
      }

      try {
        const storage = getGlobalStorageAdapter();
        await storage.setItem(APP_CONFIG.storageKeys.pushToken, expoPushToken);
      } catch {
        // Persistência local do token é best-effort
      }

      return {
        status: 'registered',
        token: expoPushToken,
        platform,
      };
    } catch (err: any) {
      return {
        status: 'error',
        platform,
        message: err?.message || 'Não foi possível registrar o dispositivo para notificações.',
      };
    }
  }

  async deactivateCurrentDeviceToken(
    userId: string,
    client?: any,
  ): Promise<void> {
    if (!userId) return;
    try {
      const storage = getGlobalStorageAdapter();
      const cachedToken = await storage.getItem(APP_CONFIG.storageKeys.pushToken);
      if (!cachedToken) return;

      const supabase = client ?? getMobileSupabaseClient();
      await supabase
        .from('device_push_tokens')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('auth_user_id', userId)
        .eq('expo_push_token', cachedToken);

      await storage.removeItem(APP_CONFIG.storageKeys.pushToken);
    } catch {
      // Desativação de push no logout é best-effort
    }
  }
}

export const pushNotificationService = PushNotificationService.getInstance();
