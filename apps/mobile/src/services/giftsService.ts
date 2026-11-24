import { APP_CONFIG } from '../constants/config.js';
import { GIFTS, QUESTIONS } from '../constants/giftsData.js';
import {
  GiftAnswer,
  GiftQuestion,
  GiftScoreItem,
  SpiritualGiftDefinition,
  SpiritualGiftsTestResult,
} from '../types/gifts.js';
import { calculateSpiritualGifts } from '../utils/giftsCalculator.js';
import { getGlobalStorageAdapter } from './storage.js';
import { getMobileSupabaseClient } from './supabase.js';

export interface GiftsSyncResult {
  savedLocally: boolean;
  synchronized: boolean;
  status: 'synced' | 'pending_link' | 'sync_failed';
  message: string;
}

export interface SaveGiftsOptions {
  userProfileId?: string;
  isPersonLinked?: boolean;
  personName?: string;
  personEmail?: string;
  personPhone?: string;
}

export class GiftsService {
  private static instance: GiftsService;

  private constructor() {}

  public static getInstance(): GiftsService {
    if (!GiftsService.instance) {
      GiftsService.instance = new GiftsService();
    }
    return GiftsService.instance;
  }

  getQuestions(): GiftQuestion[] {
    return QUESTIONS;
  }

  getGiftsDefinitions(): SpiritualGiftDefinition[] {
    return GIFTS;
  }

  calculate(
    answers: GiftAnswer[],
    personId: string,
    churchId: string
  ): SpiritualGiftsTestResult {
    return calculateSpiritualGifts(answers, personId, churchId);
  }

  async saveDraft(answers: GiftAnswer[]): Promise<void> {
    const storage = getGlobalStorageAdapter();
    await storage.setItem(APP_CONFIG.storageKeys.giftsDraft, JSON.stringify(answers));
  }

  async loadDraft(): Promise<GiftAnswer[] | null> {
    const storage = getGlobalStorageAdapter();
    const raw = await storage.getItem(APP_CONFIG.storageKeys.giftsDraft);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as GiftAnswer[];
    } catch {
      return null;
    }
  }

  async clearDraft(): Promise<void> {
    const storage = getGlobalStorageAdapter();
    await storage.removeItem(APP_CONFIG.storageKeys.giftsDraft);
  }

  /**
   * Salva o resultado do teste de dons com persistência multi-nível:
   * 1. Armazenamento Local Imediato (garante que nada seja perdido)
   * 2. Perfil do Usuário no Supabase (user_profiles.preferences.spiritual_gifts)
   * 3. Tabelas Relacionais (participants e results) quando person_id estiver vinculado
   */
  async saveResult(
    result: SpiritualGiftsTestResult,
    options?: SaveGiftsOptions
  ): Promise<GiftsSyncResult> {
    const supabase = getMobileSupabaseClient();
    const storage = getGlobalStorageAdapter();

    const isLinked = options?.isPersonLinked ?? Boolean(result.personId && result.personId !== options?.userProfileId);
    let syncStatus: 'synced' | 'pending_link' | 'sync_failed' = isLinked ? 'sync_failed' : 'pending_link';
    let message = isLinked
      ? 'Resultado salvo no aparelho. Tentando sincronização com a igreja...'
      : 'Resultado salvo no seu aparelho. Aguardando vínculo pastoral para sincronizar com a liderança.';

    // 1. Persistência no user_profiles.preferences do Supabase (restauração entre aparelhos)
    if (options?.userProfileId) {
      try {
        const { data: profile } = await supabase
          .from('user_profiles')
          .select('preferences')
          .eq('auth_user_id', options.userProfileId)
          .maybeSingle();

        const currentPrefs = (profile?.preferences || {}) as Record<string, any>;
        await supabase
          .from('user_profiles')
          .update({
            preferences: {
              ...currentPrefs,
              spiritual_gifts: {
                completedAt: result.completedAt || new Date().toISOString(),
                topGifts: result.topGifts,
                scores: result.scores,
                recommendedMinistries: result.recommendedMinistries,
                rawAnswers: result.rawAnswers,
                churchId: result.churchId,
                syncStatus: isLinked ? 'synced' : 'pending_link',
              },
            },
            updated_at: new Date().toISOString(),
          })
          .eq('auth_user_id', options.userProfileId);
      } catch {
        // Fallback resiliente
      }
    }

    // 2. Persistência Relacional em public.participants e public.results quando person_id existir
    if (isLinked && result.personId && result.churchId) {
      try {
        let participantId: string | null = null;

        // Idempotência: busca participante existente na igreja
        const { data: existingPart } = await supabase
          .from('participants')
          .select('id')
          .eq('person_id', result.personId)
          .eq('church_id', result.churchId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (existingPart?.id) {
          participantId = existingPart.id;
        } else {
          const { data: newPart, error: partError } = await supabase
            .from('participants')
            .insert({
              person_id: result.personId,
              church_id: result.churchId,
              name: options?.personName || 'Membro',
              whatsapp: options?.personPhone || '11999999999',
              email: options?.personEmail || 'membro@meuchamado.app',
              completed_at: result.completedAt || new Date().toISOString(),
            })
            .select('id')
            .single();

          if (!partError && newPart?.id) {
            participantId = newPart.id;
          }
        }

        if (participantId) {
          // Proteção contra substituição de resultado remoto mais recente
          let shouldUpsert = true;
          try {
            const { data: existingRemoteResult } = await supabase
              .from('results')
              .select('created_at')
              .eq('participant_id', participantId)
              .maybeSingle();

            if (existingRemoteResult?.created_at && result.completedAt) {
              const remoteTime = new Date(existingRemoteResult.created_at).getTime();
              const localTime = new Date(result.completedAt).getTime();
              if (remoteTime > localTime) {
                shouldUpsert = false;
                syncStatus = 'synced';
                message = 'Resultado remoto mais recente preservado.';
              }
            }
          } catch {
            // Em caso de falha de consulta, prossegue com o upsert idempotente
          }

          if (shouldUpsert) {
            // Idempotência: grava ou atualiza em public.results
            const { error: resError } = await supabase.from('results').upsert(
              {
                participant_id: participantId,
                person_id: result.personId,
                church_id: result.churchId,
                created_at: result.completedAt || new Date().toISOString(),
                top_gifts: result.topGifts.map((g) => g.id),
                scores: Object.fromEntries(result.scores.map((s) => [s.id, s.percentage])),
                answers: result.rawAnswers || {},
              },
              { onConflict: 'participant_id' }
            );

            if (!resError) {
              syncStatus = 'synced';
              message = 'Resultado salvo e sincronizado com a igreja.';
            } else {
              syncStatus = 'sync_failed';
              message = 'Resultado salvo no seu aparelho. Falha na gravação remota.';
            }
          }
        } else {
          syncStatus = 'sync_failed';
          message = 'Resultado salvo no seu aparelho. Falha ao registrar participante.';
        }
      } catch (err: any) {
        syncStatus = 'sync_failed';
        message = 'Resultado salvo no seu aparelho. Falha de conexão.';
      }
    }

    // 3. Persistência em cache local seguro com status de sincronização gravado
    const finalResult: SpiritualGiftsTestResult = {
      ...result,
      syncStatus,
      lastSyncError: syncStatus === 'sync_failed' ? message : undefined,
    };

    try {
      await storage.setItem(
        `@meuchamado:gifts_result_${result.personId}`,
        JSON.stringify(finalResult)
      );
      if (result.churchId) {
        await storage.setItem(
          `@meuchamado:gifts_result_${result.personId}_${result.churchId}`,
          JSON.stringify(finalResult)
        );
      }
    } catch {
      // Local storage best effort
    }

    await this.clearDraft();

    return {
      savedLocally: true,
      synchronized: syncStatus === 'synced',
      status: syncStatus,
      message,
    };
  }

  /**
   * Sincroniza resultados que estavam salvos localmente e pendentes de vínculo pastoral
   */
  async syncPendingResult(
    personId: string,
    churchId: string,
    options?: SaveGiftsOptions
  ): Promise<GiftsSyncResult | null> {
    const storage = getGlobalStorageAdapter();
    let raw =
      (await storage.getItem(`@meuchamado:gifts_result_${personId}_${churchId}`)) ||
      (await storage.getItem(`@meuchamado:gifts_result_${personId}`));

    // Se não encontrou pelo personId atual, busca por chaves salvas antes do vínculo (com auth_user_id)
    if (!raw && options?.userProfileId) {
      raw =
        (await storage.getItem(`@meuchamado:gifts_result_${options.userProfileId}_${churchId}`)) ||
        (await storage.getItem(`@meuchamado:gifts_result_${options.userProfileId}`));
    }

    // Busca em chaves legadas e pendentes
    if (!raw) {
      raw =
        (await storage.getItem('@meuchamado:gifts_result_pending')) ||
        (await storage.getItem('@meuchamado:gifts_last_result')) ||
        (await storage.getItem('@gifts_last_result'));
    }

    if (!raw) return null;

    try {
      const result = JSON.parse(raw) as SpiritualGiftsTestResult;

      // Isolamento multi-tenant: se pertencer a outra igreja, não sincroniza
      if (churchId && result.churchId && result.churchId !== churchId) {
        return null;
      }

      // Migra a identidade local para o person_id atualizado
      result.personId = personId;
      result.churchId = churchId;

      if (result.syncStatus === 'synced') {
        return {
          savedLocally: true,
          synchronized: true,
          status: 'synced',
          message: 'Resultado já sincronizado com a igreja.',
        };
      }
      return this.saveResult(result, options);
    } catch {
      return null;
    }
  }

  /**
   * Busca o último resultado de Dons de uma pessoa:
   * 1. Consulta em public.results (canônico)
   * 2. Consulta em public.journey_events (timeline)
   * 3. Consulta em user_profiles.preferences (restauração de perfil pessoal)
   * 4. Consulta no armazenamento local do dispositivo
   */
  async getLastResult(
    personId: string,
    churchId: string,
    options?: { userProfileId?: string; isSelf?: boolean }
  ): Promise<SpiritualGiftsTestResult | null> {
    const supabase = getMobileSupabaseClient();
    const storage = getGlobalStorageAdapter();

    // 1. Tentar public.results (canônico)
    try {
      let { data: resultsData, error: resultsError } = await supabase
        .from('results')
        .select('id, person_id, church_id, created_at, top_gifts, scores, answers')
        .eq('person_id', personId)
        .eq('church_id', churchId)
        .order('created_at', { ascending: false })
        .maybeSingle();

      // Fallback 1.1: Buscar via participants vinculado à pessoa caso o vínculo em results ainda não tenha person_id
      if (!resultsData && !resultsError) {
        const { data: partData } = await supabase
          .from('participants')
          .select('id')
          .eq('person_id', personId)
          .eq('church_id', churchId);

        if (partData && partData.length > 0) {
          const partIds = partData.map((p: { id: string }) => p.id);
          const { data: partResults } = await supabase
            .from('results')
            .select('id, person_id, church_id, created_at, top_gifts, scores, answers')
            .in('participant_id', partIds)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (partResults) {
            resultsData = partResults;
          }
        }
      }

      if (!resultsError && resultsData) {
        const topGiftCodes = (resultsData.top_gifts || []) as string[];
        const scoresObj = (resultsData.scores || {}) as Record<string, any>;
        const scoreItems: GiftScoreItem[] = GIFTS.map((g) => {
          const pct = scoresObj[g.id] ?? 0;
          return {
            id: g.id,
            name: g.name,
            score: typeof pct === 'number' ? Math.round((pct / 100) * 15) : 0,
            maxScore: 15,
            percentage: Number(pct) || 0,
            ministrySuggestions: g.churchMinistries || g.ministrySuggestions || [],
          };
        });

        const topGifts = scoreItems
          .filter((s) => topGiftCodes.includes(s.id))
          .sort((a, b) => b.percentage - a.percentage);

        return {
          id: resultsData.id,
          personId: resultsData.person_id,
          churchId: resultsData.church_id,
          completedAt: resultsData.created_at,
          scores: scoreItems,
          topGifts: topGifts.length > 0 ? topGifts : scoreItems.slice(0, 3),
          recommendedMinistries: Array.from(new Set(topGifts.flatMap((g) => g.ministrySuggestions || []))),
          rawAnswers: (resultsData.answers || {}) as Record<string, number>,
          syncStatus: 'synced',
        };
      }
    } catch {
      // Fallback
    }

    // 2. Tentar public.journey_events (linha do tempo de dons)
    try {
      const { data: eventsData, error: eventsError } = await supabase
        .from('journey_events')
        .select('id, person_id, church_id, occurred_at, metadata, title')
        .eq('person_id', personId)
        .eq('church_id', churchId)
        .eq('status', 'valid')
        .order('occurred_at', { ascending: false });

      if (!eventsError && eventsData && eventsData.length > 0) {
        const giftsEvent = eventsData.find(
          (e: any) =>
            e.metadata?.assessment === 'spiritual_gifts' ||
            e.metadata?.top_gifts ||
            (e.title && e.title.toLowerCase().includes('dons'))
        );

        if (giftsEvent && giftsEvent.metadata) {
          const topGiftCodes = (giftsEvent.metadata.top_gifts || []) as string[];
          const scoresObj = (giftsEvent.metadata.scores || {}) as Record<string, any>;
          const scoreItems: GiftScoreItem[] = Object.entries(scoresObj).map(([giftId, pct]) => {
            const def = GIFTS.find((g) => g.id === giftId);
            return {
              id: giftId as any,
              name: def?.name || giftId,
              score: typeof pct === 'number' ? Math.round((pct / 100) * 15) : 0,
              maxScore: 15,
              percentage: Number(pct) || 0,
              ministrySuggestions: def?.churchMinistries || def?.ministrySuggestions || [],
            };
          });

          const topGifts = scoreItems.filter((s) => topGiftCodes.includes(s.id));

          return {
            id: giftsEvent.id,
            personId,
            churchId,
            completedAt: giftsEvent.occurred_at,
            scores: scoreItems,
            topGifts: topGifts.length > 0 ? topGifts : scoreItems.slice(0, 3),
            recommendedMinistries: Array.from(new Set(topGifts.flatMap((g) => g.ministrySuggestions || []))),
            syncStatus: 'synced',
          };
        }
      }
    } catch {
      // Fallback
    }

    // REGRA DE SEGURANÇA E ISOLAMENTO PASTORAL:
    // Se a consulta for de um líder acompanhando OUTRA pessoa (isSelf === false),
    // NUNCA utilizar chaves globais deste aparelho (@meuchamado:gifts_last_result) nem preferências do usuário logado.
    // Permite apenas cache estritamente qualificado por personId e churchId.
    if (options?.isSelf === false) {
      try {
        const rawPersonScoped = await storage.getItem(`@meuchamado:gifts_result_${personId}_${churchId}`);
        if (rawPersonScoped) {
          const parsed = JSON.parse(rawPersonScoped) as SpiritualGiftsTestResult;
          if (parsed.churchId === churchId && parsed.personId === personId) {
            return parsed;
          }
        }
      } catch {
        // Fallback
      }
      return null;
    }

    // 3. Tentar recuperar de user_profiles.preferences (restauração de perfil em novo aparelho)
    if (options?.userProfileId) {
      try {
        const { data: profile } = await supabase
          .from('user_profiles')
          .select('preferences')
          .eq('auth_user_id', options.userProfileId)
          .maybeSingle();

        const storedGifts = profile?.preferences?.spiritual_gifts;
        if (storedGifts && (!churchId || storedGifts.churchId === churchId)) {
          return {
            id: 'profile_gifts_cache',
            personId,
            churchId: storedGifts.churchId || churchId,
            completedAt: storedGifts.completedAt || new Date().toISOString(),
            scores: storedGifts.scores || [],
            topGifts: storedGifts.topGifts || [],
            recommendedMinistries: storedGifts.recommendedMinistries || [],
            rawAnswers: storedGifts.rawAnswers || undefined,
            syncStatus: storedGifts.syncStatus || 'pending_link',
          };
        }
      } catch {
        // Fallback
      }
    }

    // 4. Fallback no cache local seguro (validando estritamente churchId e migrando chaves pré-vínculo)
    try {
      let rawResult: string | null = null;

      // 4.1. Chaves pelo personId atual
      rawResult =
        (await storage.getItem(`@meuchamado:gifts_result_${personId}_${churchId}`)) ||
        (await storage.getItem(`@meuchamado:gifts_result_${personId}`));

      // 4.2. Chaves pelo auth_user_id (quando o teste foi feito antes do vínculo pastoral)
      if (!rawResult && options?.userProfileId) {
        rawResult =
          (await storage.getItem(`@meuchamado:gifts_result_${options.userProfileId}_${churchId}`)) ||
          (await storage.getItem(`@meuchamado:gifts_result_${options.userProfileId}`));
      }

      // 4.3. Chaves legadas / pendentes
      if (!rawResult) {
        rawResult =
          (await storage.getItem('@meuchamado:gifts_result_pending')) ||
          (await storage.getItem('@meuchamado:gifts_last_result')) ||
          (await storage.getItem('@gifts_last_result'));
      }

      if (rawResult) {
        const parsed = JSON.parse(rawResult) as SpiritualGiftsTestResult;
        if (!churchId || !parsed.churchId || parsed.churchId === churchId) {
          // Se a chave recuperada pertencia ao auth_user_id pré-vínculo, migra para o person_id
          if (parsed.personId !== personId && personId) {
            parsed.personId = personId;
            parsed.churchId = churchId || parsed.churchId;
            // Salva na chave atualizada e tenta persistir remotamente em background
            await storage.setItem(
              `@meuchamado:gifts_result_${personId}_${churchId}`,
              JSON.stringify(parsed)
            );
            this.saveResult(parsed, options).catch(() => {});
          }
          return parsed;
        }
      }

      // 4.4. Recuperação a partir de rascunho completo de 90 questões
      const draftAnswers = await this.loadDraft();
      if (draftAnswers && draftAnswers.length === 90 && personId && churchId) {
        const calculated = this.calculate(draftAnswers, personId, churchId);
        this.saveResult(calculated, options).catch(() => {});
        return calculated;
      }
    } catch {
      // Storage fallback failed
    }

    return null;
  }
}

export const giftsService = GiftsService.getInstance();
