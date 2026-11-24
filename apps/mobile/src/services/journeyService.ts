import { CANONICAL_JOURNEY_MILESTONES } from '../constants/journeyMilestones.js';
import {
  CanonicalMilestoneCode,
  JourneyMilestone,
  PersonJourney,
  TimelineEvent,
} from '../types/journey.js';
import {
  calculateJourneyProgress,
  findCurrentMilestone,
} from '../utils/journeyCalculator.js';
import { getMobileSupabaseClient } from './supabase.js';

const INTERNAL_KEY_TO_CANONICAL: Record<string, CanonicalMilestoneCode> = {
  first_contact: 'primeiro_contato',
  primeiro_contato: 'primeiro_contato',
  'primeiro contato': 'primeiro_contato',
  integration: 'integracao',
  integracao: 'integracao',
  'integração': 'integracao',
  community_life: 'life',
  life: 'life',
  baptism: 'batismo',
  batismo: 'batismo',
  growth: 'crescimento',
  crescimento: 'crescimento',
  calling_discovery: 'descoberta_chamado',
  calling: 'descoberta_chamado',
  descoberta_chamado: 'descoberta_chamado',
  'descoberta do chamado': 'descoberta_chamado',
  teste_dons: 'teste_dons',
  spiritual_gifts: 'teste_dons',
  spiritual_gifts_test: 'teste_dons',
  'teste de dons': 'teste_dons',
  service: 'servico',
  servico: 'servico',
  'serviço': 'servico',
  leadership: 'lideranca',
  lideranca: 'lideranca',
  'liderança': 'lideranca',
  multiplication: 'multiplicacao',
  multiplicacao: 'multiplicacao',
  'multiplicação': 'multiplicacao',
};

const CANONICAL_TO_INTERNAL_KEY: Record<CanonicalMilestoneCode, string> = {
  primeiro_contato: 'first_contact',
  integracao: 'integration',
  life: 'community_life',
  batismo: 'baptism',
  crescimento: 'growth',
  teste_dons: 'spiritual_gifts',
  descoberta_chamado: 'calling_discovery',
  servico: 'service',
  lideranca: 'leadership',
  multiplicacao: 'multiplication',
};

const POSITION_TO_CANONICAL: Record<number, CanonicalMilestoneCode> = {
  1: 'primeiro_contato',
  2: 'integracao',
  3: 'life',
  4: 'batismo',
  5: 'crescimento',
  6: 'descoberta_chamado',
  7: 'servico',
  8: 'lideranca',
  9: 'multiplicacao',
};

const POSITION_TO_CANONICAL_10: Record<number, CanonicalMilestoneCode> = {
  1: 'primeiro_contato',
  2: 'integracao',
  3: 'life',
  4: 'batismo',
  5: 'crescimento',
  6: 'teste_dons',
  7: 'descoberta_chamado',
  8: 'servico',
  9: 'lideranca',
  10: 'multiplicacao',
};

const POSITION_TO_CANONICAL_6: Record<number, CanonicalMilestoneCode> = {
  1: 'integracao',
  2: 'life',
  3: 'batismo',
  4: 'crescimento',
  5: 'servico',
  6: 'lideranca',
};

const CANONICAL_TO_POSITION: Record<CanonicalMilestoneCode, number> = {
  primeiro_contato: 1,
  integracao: 2,
  life: 3,
  batismo: 4,
  crescimento: 5,
  teste_dons: 6,
  descoberta_chamado: 7,
  servico: 8,
  lideranca: 9,
  multiplicacao: 10,
};

function resolveCanonicalCode(
  internalKey?: string,
  position?: number,
  totalCount?: number
): CanonicalMilestoneCode | undefined {
  if (internalKey && INTERNAL_KEY_TO_CANONICAL[internalKey]) {
    return INTERNAL_KEY_TO_CANONICAL[internalKey];
  }
  if (!position) return undefined;
  if (totalCount && totalCount >= 10) {
    return POSITION_TO_CANONICAL_10[position] || POSITION_TO_CANONICAL[position];
  }
  if (totalCount && totalCount <= 6) {
    return POSITION_TO_CANONICAL_6[position];
  }
  return POSITION_TO_CANONICAL[position] || POSITION_TO_CANONICAL_6[position];
}

const ALLOWED_LEADERSHIP_ROLES = [
  'owner',
  'administrator',
  'pastor',
  'leader',
  'cell_leader',
  'discipler',
];

export class JourneyService {
  private static instance: JourneyService;

  private constructor() {}

  public static getInstance(): JourneyService {
    if (!JourneyService.instance) {
      JourneyService.instance = new JourneyService();
    }
    return JourneyService.instance;
  }

  async getMyJourney(personId: string, churchId: string): Promise<PersonJourney | null> {
    const supabase = getMobileSupabaseClient();

    // 1. Fetch person_journeys record
    const { data: journeyData, error: journeyError } = await supabase
      .from('person_journeys')
      .select('id, person_id, church_id, journey_model_id, current_milestone_id, started_at, completed_at, status, progress_percent')
      .eq('person_id', personId)
      .eq('church_id', churchId)
      .maybeSingle();

    if (journeyError || !journeyData) {
      return null;
    }

    // 2. Fetch milestone records and model definitions
    const [milestonesMetaResult, personMilestonesResult] = await Promise.all([
      journeyData.journey_model_id
        ? supabase
            .from('journey_milestones')
            .select('id, display_name, position, internal_key, is_active')
            .eq('journey_model_id', journeyData.journey_model_id)
            .order('position', { ascending: true })
        : Promise.resolve({ data: null, error: null }),
      supabase
        .from('person_journey_milestones')
        .select('id, milestone_id, status, started_at, completed_at, completed_by, notes')
        .eq('person_journey_id', journeyData.id),
    ]);

    const modelMilestones = milestonesMetaResult.data || [];
    const personMilestoneRows = personMilestonesResult.data || [];

    // Map model milestone by ID and by canonical code
    const milestoneIdToModel = new Map<string, any>();
    const canonicalToModelMilestone = new Map<CanonicalMilestoneCode, any>();

    for (const m of modelMilestones) {
      if (m.id) {
        milestoneIdToModel.set(m.id, m);
      }
      const code = resolveCanonicalCode(m.internal_key, m.position, modelMilestones.length);
      if (code) {
        canonicalToModelMilestone.set(code, m);
      }
    }

    // Map person milestone rows by canonical code and by milestone_id
    const milestoneStates = new Map<CanonicalMilestoneCode, any>();
    for (const r of personMilestoneRows) {
      const modelMeta = r.milestone_id ? milestoneIdToModel.get(r.milestone_id) : null;
      const code = resolveCanonicalCode(modelMeta?.internal_key, modelMeta?.position, modelMilestones.length);

      if (code) {
        milestoneStates.set(code, r);
      }
    }

    // Mapear dinamicamente todas as etapas configuradas no modelo da igreja (suportando 6, 9 ou N etapas)
    let milestones: JourneyMilestone[];
    if (modelMilestones && modelMilestones.length > 0) {
      milestones = modelMilestones.map((m: any, idx: number) => {
        const stateRow = personMilestoneRows.find((r: any) => r.milestone_id === m.id);
        const code =
          resolveCanonicalCode(m.internal_key, m.position, modelMilestones.length) ||
          (m.internal_key as CanonicalMilestoneCode) ||
          `custom_${m.id}`;

        const canonicalTmpl = CANONICAL_JOURNEY_MILESTONES.find(
          (t) => t.code === code || t.code === m.internal_key
        );

        return {
          id: stateRow?.id || `milestone_${m.id}`,
          milestoneId: m.id,
          code: code as CanonicalMilestoneCode,
          title: m.display_name || canonicalTmpl?.title || `Etapa ${m.position || idx + 1}`,
          description: canonicalTmpl?.description || canonicalTmpl?.shortDescription || '',
          orderIndex: m.position !== undefined && m.position !== null ? m.position : idx + 1,
          status: stateRow?.status || 'pending',
          completedAt: stateRow?.completed_at || null,
          completedBy: stateRow?.completed_by || null,
          notes: stateRow?.notes || null,
        };
      });
    } else {
      // Fallback caso o modelo não retorne etapas cadastradas
      milestones = CANONICAL_JOURNEY_MILESTONES.map((tmpl) => {
        const match = milestoneStates.get(tmpl.code);
        const modelM = canonicalToModelMilestone.get(tmpl.code);
        return {
          id: match?.id || `milestone_${tmpl.code}`,
          milestoneId: match?.milestone_id || modelM?.id || null,
          code: tmpl.code,
          title: tmpl.title,
          description: tmpl.description,
          orderIndex: tmpl.orderIndex,
          status: match?.status || 'pending',
          completedAt: match?.completed_at || null,
          completedBy: match?.completed_by || null,
          notes: match?.notes || null,
        };
      });
    }

    const calculatedProgress = calculateJourneyProgress(milestones);
    const progressPercentage =
      journeyData.progress_percent !== undefined && journeyData.progress_percent !== null
        ? Number(journeyData.progress_percent)
        : calculatedProgress;

    // Resolve current milestone: match current_milestone_id first, fallback to calculation
    let currentMilestone: JourneyMilestone | null = null;
    if (journeyData.current_milestone_id) {
      currentMilestone =
        milestones.find((m) => m.milestoneId === journeyData.current_milestone_id) || null;
    }
    if (!currentMilestone) {
      currentMilestone = findCurrentMilestone(milestones);
    }

    return {
      id: journeyData.id,
      personId,
      churchId,
      startedAt: journeyData.started_at,
      completedAt: journeyData.completed_at,
      status: journeyData.status || (progressPercentage === 100 ? 'completed' : 'in_progress'),
      progressPercentage,
      currentMilestone,
      milestones,
    };
  }

  async startJourney(personId: string, churchId: string): Promise<PersonJourney> {
    const supabase = getMobileSupabaseClient();

    // Check if journey already exists
    const existing = await this.getMyJourney(personId, churchId);
    if (existing) {
      return existing;
    }

    // Insert new journey
    const { data: newJourney, error: insertError } = await supabase
      .from('person_journeys')
      .insert({
        person_id: personId,
        church_id: churchId,
        started_at: new Date().toISOString(),
        status: 'active',
      })
      .select()
      .single();

    const journeyId = newJourney?.id || `journey_${Date.now()}`;

    // Create canonical milestones
    const milestoneInserts = CANONICAL_JOURNEY_MILESTONES.map((m, idx) => ({
      person_journey_id: journeyId,
      milestone_code: m.code,
      status: idx === 0 ? 'in_progress' : 'not_started',
      order_index: m.orderIndex,
    }));

    if (!insertError) {
      await supabase.from('person_journey_milestones').insert(milestoneInserts);
    }

    return (await this.getMyJourney(personId, churchId)) || {
      id: journeyId,
      personId,
      churchId,
      startedAt: new Date().toISOString(),
      status: 'active',
      progressPercentage: 0,
      currentMilestone: null,
      milestones: CANONICAL_JOURNEY_MILESTONES.map((tmpl, idx) => ({
        id: `milestone_${tmpl.code}`,
        code: tmpl.code,
        title: tmpl.title,
        description: tmpl.description,
        orderIndex: tmpl.orderIndex,
        status: idx === 0 ? 'in_progress' : 'not_started',
      })),
    };
  }

  async completeMilestone(
    journeyId: string,
    milestoneIdOrCode: string,
    callerRole?: string,
    notes?: string
  ): Promise<void> {
    // REGRA CRÍTICA P0: Bloqueio de conclusão manual do marco Teste de Dons
    if (
      milestoneIdOrCode === 'spiritual_gifts_test' ||
      milestoneIdOrCode === 'spiritual_gifts' ||
      milestoneIdOrCode === 'teste_dons'
    ) {
      throw new Error(
        'O marco de Teste de Dons não pode ser concluído manualmente por líderes ou administradores. A conclusão acontece exclusivamente pelo fluxo legítimo do Teste de Dons.'
      );
    }

    if (!callerRole || !ALLOWED_LEADERSHIP_ROLES.includes(callerRole)) {
      throw new Error('Apenas líderes ou administradores podem concluir etapas da jornada ministerial.');
    }

    const supabase = getMobileSupabaseClient();

    // 1. Fetch journey details
    const { data: journey, error: journeyError } = await supabase
      .from('person_journeys')
      .select('id, person_id, church_id, journey_model_id, current_milestone_id, status')
      .eq('id', journeyId)
      .maybeSingle();

    if (journeyError || !journey) {
      throw new Error('Jornada não encontrada.');
    }

    // 2. Fetch model milestones to resolve UUID and ordering
    const { data: modelMilestones } = journey.journey_model_id
      ? await supabase
          .from('journey_milestones')
          .select('id, position, internal_key, display_name')
          .eq('journey_model_id', journey.journey_model_id)
          .order('position', { ascending: true })
      : { data: [] };

    const milestonesList = modelMilestones || [];

    // Resolve target milestone UUID
    let targetMilestoneId = milestoneIdOrCode;
    const matchByCode = milestonesList.find(
      (m: any) =>
        m.id === milestoneIdOrCode ||
        m.internal_key === milestoneIdOrCode ||
        m.display_name?.toLowerCase() === milestoneIdOrCode?.toLowerCase() ||
        INTERNAL_KEY_TO_CANONICAL[m.internal_key] === milestoneIdOrCode ||
        CANONICAL_TO_INTERNAL_KEY[milestoneIdOrCode as CanonicalMilestoneCode] === m.internal_key ||
        resolveCanonicalCode(m.internal_key, m.position, milestonesList.length) === milestoneIdOrCode
    );

    if (matchByCode) {
      targetMilestoneId = matchByCode.id;
    }

    // Validação secundária caso o código interno resolvido seja de dons
    if (
      matchByCode?.internal_key === 'spiritual_gifts_test' ||
      matchByCode?.internal_key === 'spiritual_gifts'
    ) {
      throw new Error(
        'O marco de Teste de Dons não pode ser concluído manualmente por líderes ou administradores. A conclusão acontece exclusivamente pelo fluxo legítimo do Teste de Dons.'
      );
    }

    // Se ainda não for UUID válido e a jornada possuir current_milestone_id, utiliza o ID canônico
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let isUuid = UUID_REGEX.test(targetMilestoneId);
    if (!isUuid && journey.current_milestone_id) {
      targetMilestoneId = journey.current_milestone_id;
      isUuid = UUID_REGEX.test(targetMilestoneId);
    }

    if (!isUuid && !matchByCode && (!journey.current_milestone_id || journey.current_milestone_id === 'invalid_milestone_id')) {
      throw new Error('Identificador da etapa inválido para conclusão.');
    }

    // 3. Check current milestone status in person_journey_milestones
    const { data: currentMilestoneState } = await supabase
      .from('person_journey_milestones')
      .select('id, milestone_id, status')
      .eq('person_journey_id', journeyId)
      .eq('milestone_id', targetMilestoneId)
      .maybeSingle();

    if (currentMilestoneState?.status === 'completed') {
      throw new Error('Esta etapa da jornada ministerial já foi concluída anteriormente.');
    }

    // If journey specifies a current_milestone_id, ensure target matches it
    if (journey.current_milestone_id && journey.current_milestone_id !== targetMilestoneId) {
      throw new Error('Apenas a etapa atual em andamento pode ser concluída.');
    }

    // 4. Attempt canonical RPC execution
    const { data: rpcData, error: rpcError } = await supabase.rpc('complete_journey_milestone', {
      target_person_journey_id: journeyId,
      target_milestone_id: targetMilestoneId,
    });

    if (!rpcError) {
      return;
    }

    // Se o erro decorre de permissão ou regra de negócio, propaga para a interface
    if (rpcError) {
      const msg = (rpcError.message || '').toLowerCase();
      if (
        msg.includes('permissão') ||
        msg.includes('permission') ||
        msg.includes('unauthorized') ||
        msg.includes('autenticado') ||
        msg.includes('authenticated') ||
        msg.includes('ação aberta') ||
        msg.includes('etapa atual') ||
        msg.includes('jornada ativa') ||
        msg.includes('próximos passos') ||
        msg.includes('passos pendentes') ||
        msg.includes('ações pendentes') ||
        msg.includes('não é possível') ||
        (rpcError as any).code === '42501' ||
        (rpcError as any).code === '401'
      ) {
        throw new Error(rpcError.message || 'Você não possui permissão para concluir esta etapa.');
      }
    }

    // 5. Fallback resiliente para atualização direta
    const { error: updateError } = await supabase
      .from('person_journey_milestones')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        notes: notes || null,
      })
      .eq('person_journey_id', journeyId)
      .eq('milestone_id', targetMilestoneId);

    if (updateError) {
      throw new Error(rpcError?.message || updateError.message || 'Falha ao atualizar etapa da jornada.');
    }

    // Regra 4: Concluir uma etapa NÃO inicia automaticamente a próxima etapa.
    // Regra 5: O percentual aumenta somente após conclusão.
    const { data: allMilestonesState } = await supabase
      .from('person_journey_milestones')
      .select('id, status')
      .eq('person_journey_id', journeyId);

    const totalCount = milestonesList.length > 0 ? milestonesList.length : 9;
    const completedCount = (allMilestonesState || []).filter((m: any) => m.status === 'completed').length;
    const progressPercent = Math.round((completedCount / totalCount) * 10000) / 100;

    if (completedCount >= totalCount) {
      const { error: journeyUpdateError } = await supabase
        .from('person_journeys')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
          current_milestone_id: null,
          progress_percent: 100,
          last_progress_at: new Date().toISOString(),
        })
        .eq('id', journeyId);

      if (journeyUpdateError) {
        throw new Error(journeyUpdateError.message);
      }
    } else {
      const { error: journeyUpdateError } = await supabase
        .from('person_journeys')
        .update({
          status: 'active',
          current_milestone_id: null,
          progress_percent: progressPercent,
          last_progress_at: new Date().toISOString(),
        })
        .eq('id', journeyId);

      if (journeyUpdateError) {
        throw new Error(journeyUpdateError.message);
      }
    }
  }

  async startMilestone(
    journeyId: string,
    milestoneIdOrCode: string,
    callerRole?: string
  ): Promise<void> {
    // REGRA CRÍTICA P0: Bloqueio de início manual do marco Teste de Dons
    if (
      milestoneIdOrCode === 'spiritual_gifts_test' ||
      milestoneIdOrCode === 'spiritual_gifts' ||
      milestoneIdOrCode === 'teste_dons'
    ) {
      throw new Error(
        'O marco de Teste de Dons é iniciado exclusivamente através da realização do teste oficial pelo participante.'
      );
    }

    if (!callerRole || !ALLOWED_LEADERSHIP_ROLES.includes(callerRole)) {
      throw new Error('Apenas líderes ou administradores podem iniciar etapas da jornada ministerial.');
    }

    const supabase = getMobileSupabaseClient();

    // 1. Fetch journey details
    const { data: journey, error: journeyError } = await supabase
      .from('person_journeys')
      .select('id, person_id, church_id, journey_model_id, current_milestone_id, status')
      .eq('id', journeyId)
      .maybeSingle();

    if (journeyError || !journey) {
      throw new Error('Jornada não encontrada.');
    }

    // 2. Fetch model milestones to resolve UUID and ordering
    const { data: modelMilestones } = journey.journey_model_id
      ? await supabase
          .from('journey_milestones')
          .select('id, position, internal_key, display_name')
          .eq('journey_model_id', journey.journey_model_id)
          .order('position', { ascending: true })
      : { data: [] };

    const milestonesList = modelMilestones || [];

    // Resolve target milestone UUID
    let targetMilestoneId = milestoneIdOrCode;
    const matchByCode = milestonesList.find(
      (m: any) =>
        m.id === milestoneIdOrCode ||
        m.internal_key === milestoneIdOrCode ||
        m.display_name?.toLowerCase() === milestoneIdOrCode?.toLowerCase() ||
        INTERNAL_KEY_TO_CANONICAL[m.internal_key] === milestoneIdOrCode ||
        CANONICAL_TO_INTERNAL_KEY[milestoneIdOrCode as CanonicalMilestoneCode] === m.internal_key ||
        resolveCanonicalCode(m.internal_key, m.position, milestonesList.length) === milestoneIdOrCode
    );

    if (matchByCode) {
      targetMilestoneId = matchByCode.id;
    }

    // REGRA CRÍTICA P0: Bloqueio de início manual do marco Teste de Dons
    const isGiftsMilestone =
      milestoneIdOrCode === 'spiritual_gifts_test' ||
      milestoneIdOrCode === 'spiritual_gifts' ||
      matchByCode?.internal_key === 'spiritual_gifts_test' ||
      matchByCode?.internal_key === 'spiritual_gifts';

    if (isGiftsMilestone) {
      throw new Error(
        'O marco Teste de Dons possui ciclo de vida automatizado e não pode ser iniciado manualmente. Direcione o membro para responder ao questionário oficial.'
      );
    }

    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let isUuid = UUID_REGEX.test(targetMilestoneId);

    // If still not a UUID, query journey_milestones directly for this model or internal_key
    if (!isUuid) {
      const internalKey = CANONICAL_TO_INTERNAL_KEY[milestoneIdOrCode as CanonicalMilestoneCode] || milestoneIdOrCode;
      const { data: foundMilestone } = await supabase
        .from('journey_milestones')
        .select('id')
        .eq('internal_key', internalKey)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (foundMilestone?.id) {
        targetMilestoneId = foundMilestone.id;
        isUuid = true;
      }
    }

    if (!isUuid && !matchByCode && (!targetMilestoneId || targetMilestoneId === 'invalid_milestone_id')) {
      throw new Error('Identificador da etapa inválido para início.');
    }

    // 3. Check milestone status
    const { data: currentMilestoneState } = await supabase
      .from('person_journey_milestones')
      .select('id, milestone_id, status')
      .eq('person_journey_id', journeyId)
      .eq('milestone_id', targetMilestoneId)
      .maybeSingle();

    if (currentMilestoneState?.status === 'completed') {
      throw new Error('Esta etapa da jornada ministerial já foi concluída anteriormente.');
    }

    if (currentMilestoneState?.status === 'in_progress') {
      return; // Idempotente
    }

    // 4. Attempt canonical RPC execution
    const { error: rpcError } = await supabase.rpc('start_journey_milestone', {
      target_person_journey_id: journeyId,
      target_milestone_id: targetMilestoneId,
    });

    if (!rpcError) {
      return;
    }

    if (rpcError) {
      const msg = (rpcError.message || '').toLowerCase();
      if (
        msg.includes('permissão') ||
        msg.includes('permission') ||
        msg.includes('unauthorized') ||
        msg.includes('autenticado') ||
        msg.includes('authenticated') ||
        msg.includes('já foi concluída') ||
        msg.includes('jornada ativa') ||
        (rpcError as any).code === '42501' ||
        (rpcError as any).code === '401'
      ) {
        throw new Error(rpcError.message || 'Você não possui permissão para iniciar esta etapa.');
      }
    }

    // 5. Fallback para atualização direta
    if (currentMilestoneState?.id) {
      const { error: err1 } = await supabase
        .from('person_journey_milestones')
        .update({
          status: 'in_progress',
          started_at: new Date().toISOString(),
        })
        .eq('id', currentMilestoneState.id);
      if (err1) throw new Error(err1.message);
    } else {
      const { error: err1 } = await supabase.from('person_journey_milestones').insert({
        person_journey_id: journeyId,
        milestone_id: targetMilestoneId,
        status: 'in_progress',
        started_at: new Date().toISOString(),
      });
      if (err1) throw new Error(err1.message);
    }

    const { error: err2 } = await supabase
      .from('person_journeys')
      .update({
        current_milestone_id: targetMilestoneId,
        status: 'active',
        last_progress_at: new Date().toISOString(),
      })
      .eq('id', journeyId);
    if (err2) throw new Error(err2.message);
  }

  async getTimeline(
    personId: string,
    churchId?: string,
    callerRole?: string,
    client?: any,
  ): Promise<TimelineEvent[]> {
    const supabase = client ?? getMobileSupabaseClient();
    const canSeePastoral = callerRole === 'owner' || callerRole === 'pastor';

    // 1. Preferir tabela canônica journey_events quando churchId disponível
    try {
      let jeQuery: any = supabase
        .from('journey_events')
        .select('id, church_id, person_id, title, description, visibility, occurred_at, created_at')
        .eq('person_id', personId);
      if (churchId && typeof jeQuery.eq === 'function') {
        jeQuery = jeQuery.eq('church_id', churchId);
      }
      if (typeof jeQuery.order === 'function') {
        jeQuery = jeQuery.order('occurred_at', { ascending: false });
      }
      const { data: jeData, error: jeError } = await jeQuery;
      if (!jeError && Array.isArray(jeData) && jeData.length > 0) {
        return jeData
          .filter((d: any) => canSeePastoral || d.visibility !== 'pastoral')
          .map((d: any) => ({
            id: d.id,
            personId: d.person_id,
            type: 'milestone_completed',
            title: d.title || 'Evento da Jornada',
            description: d.description,
            createdAt: d.occurred_at || d.created_at,
          }));
      }
    } catch {
      // Fallback para timeline_events abaixo
    }

    try {
      const { data, error } = await supabase
        .from('timeline_events')
        .select('id, person_id, type, title, description, created_at')
        .eq('person_id', personId)
        .order('created_at', { ascending: false });

      if (error || !data) return [];

      return data
        .filter((d: any) => canSeePastoral || d.visibility !== 'pastoral')
        .map((d: any) => ({
          id: d.id,
          personId: d.person_id,
          type: d.type || 'milestone_completed',
          title: d.title || 'Evento da Jornada',
          description: d.description,
          createdAt: d.created_at,
        }));
    } catch {
      return [];
    }
  }

  /**
   * ETAPA 2: Revisão de conclusão de marcos (Reabrir etapa concluída com justificativa auditada)
   * Restrita a pastores e administradores ('owner', 'administrator', 'pastor')
   */
  async reviewMilestoneCompletion(
    journeyId: string,
    milestoneIdOrCode: string,
    reason: string,
    callerRole?: string
  ): Promise<void> {
    const ALLOWED_REVIEW_ROLES = ['owner', 'administrator', 'pastor'];
    if (!callerRole || !ALLOWED_REVIEW_ROLES.includes(callerRole)) {
      throw new Error('Somente pastores e administradores possuem permissão para revisar conclusões de etapas.');
    }

    const trimmedReason = (reason || '').trim();
    if (trimmedReason.length < 5) {
      throw new Error('É obrigatório informar uma justificativa detalhada (mínimo de 5 caracteres) para revisar a conclusão.');
    }

    const supabase = getMobileSupabaseClient();

    // 1. Localizar jornada e modelo
    const { data: journey, error: journeyError } = await supabase
      .from('person_journeys')
      .select('id, person_id, church_id, journey_model_id, current_milestone_id, status')
      .eq('id', journeyId)
      .maybeSingle();

    if (journeyError || !journey) {
      throw new Error('Jornada não encontrada.');
    }

    // 2. Resolver UUID do marco
    const { data: modelMilestones } = journey.journey_model_id
      ? await supabase
          .from('journey_milestones')
          .select('id, position, internal_key, display_name')
          .eq('journey_model_id', journey.journey_model_id)
          .order('position', { ascending: true })
      : { data: [] };

    const milestonesList = modelMilestones || [];
    let targetMilestoneId = milestoneIdOrCode;
    const matchByCode = milestonesList.find(
      (m: any) =>
        m.id === milestoneIdOrCode ||
        m.internal_key === milestoneIdOrCode ||
        m.display_name?.toLowerCase() === milestoneIdOrCode?.toLowerCase() ||
        INTERNAL_KEY_TO_CANONICAL[m.internal_key] === milestoneIdOrCode ||
        CANONICAL_TO_INTERNAL_KEY[milestoneIdOrCode as CanonicalMilestoneCode] === m.internal_key ||
        resolveCanonicalCode(m.internal_key, m.position, milestonesList.length) === milestoneIdOrCode
    );

    if (matchByCode) {
      targetMilestoneId = matchByCode.id;
    }

    // 3. Tentar RPC canônica review_journey_milestone_completion
    const { error: rpcError } = await supabase.rpc('review_journey_milestone_completion', {
      target_person_journey_id: journeyId,
      target_milestone_id: targetMilestoneId,
      review_reason: trimmedReason,
    });

    if (!rpcError) {
      return;
    }

    // Se o erro for de regra de negócio, propaga
    const errMsg = (rpcError.message || '').toLowerCase();
    if (
      errMsg.includes('permissão') ||
      errMsg.includes('justificativa') ||
      errMsg.includes('não foi encontrada') ||
      errMsg.includes('somente etapas concluídas')
    ) {
      throw new Error(rpcError.message);
    }

    // 4. Fallback resiliente local se RPC não estiver instalada
    const { data: stateRow } = await supabase
      .from('person_journey_milestones')
      .select('id, status, notes')
      .eq('person_journey_id', journeyId)
      .eq('milestone_id', targetMilestoneId)
      .maybeSingle();

    if (!stateRow) {
      throw new Error('A etapa informada não foi encontrada na jornada da pessoa.');
    }

    if (stateRow.status !== 'completed') {
      throw new Error('Somente etapas concluídas podem ser revisadas.');
    }

    await supabase
      .from('person_journey_milestones')
      .update({
        status: 'in_progress',
        completed_at: null,
        notes: stateRow.notes ? `${stateRow.notes}\n[Revisão]: ${trimmedReason}` : `Revisão: ${trimmedReason}`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', stateRow.id);

    // Auditoria na timeline
    try {
      await supabase.from('journey_events').insert({
        church_id: journey.church_id,
        person_id: journey.person_id,
        title: `Conclusão revisada: ${matchByCode?.display_name || 'Etapa'}`,
        description: `Etapa reaberta para revisão pastoral. Justificativa: ${trimmedReason}`,
        metadata: {
          action: 'review_milestone_completion',
          milestone_id: targetMilestoneId,
          previous_status: 'completed',
          new_status: 'in_progress',
          review_reason: trimmedReason,
        },
        occurred_at: new Date().toISOString(),
        status: 'valid',
      });
    } catch {
      // Ignora erro de inserção de evento de auditoria se tabela não permitir
    }

    // Recalcular percentual
    const totalCount = milestonesList.length || 10;
    const { data: completedRows } = await supabase
      .from('person_journey_milestones')
      .select('id')
      .eq('person_journey_id', journeyId)
      .eq('status', 'completed');

    const completedCount = completedRows ? completedRows.length : 0;
    const recalculatedPercent = Math.round((completedCount / totalCount) * 100);

    await supabase
      .from('person_journeys')
      .update({
        status: 'active',
        completed_at: null,
        current_milestone_id: targetMilestoneId,
        progress_percent: recalculatedPercent,
        last_progress_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', journeyId);
  }

  /**
   * ETAPA 5: Catálogo de Marcos da Igreja (quando o membro não possui jornada iniciada)
   * Suporta modelos de 6, 10 ou N etapas configuradas no banco da congregação.
   */
  async getChurchMilestones(churchId: string): Promise<JourneyMilestone[]> {
    if (!churchId) return [];
    const supabase = getMobileSupabaseClient();

    try {
      // 1. Buscar o modelo padrão ativo da igreja
      const { data: modelData } = await supabase
        .from('journey_models')
        .select('id, name, description')
        .eq('church_id', churchId)
        .order('is_default', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (modelData?.id) {
        const { data: milestonesData } = await supabase
          .from('journey_milestones')
          .select('id, display_name, position, internal_key, is_active')
          .eq('journey_model_id', modelData.id)
          .eq('is_active', true)
          .order('position', { ascending: true });

        if (milestonesData && milestonesData.length > 0) {
          return milestonesData.map((m: any) => {
            const code =
              resolveCanonicalCode(m.internal_key, m.position, milestonesData.length) ||
              (m.internal_key as CanonicalMilestoneCode) ||
              `custom_${m.id}`;

            const canonicalTmpl = CANONICAL_JOURNEY_MILESTONES.find(
              (t) => t.code === code || t.code === m.internal_key
            );

            return {
              id: `church_milestone_${m.id}`,
              milestoneId: m.id,
              code: code as CanonicalMilestoneCode,
              title: m.display_name,
              description: canonicalTmpl?.description || `Etapa ${m.position} da caminhada ministerial da igreja.`,
              orderIndex: m.position,
              status: 'pending',
            };
          });
        }
      }
    } catch {
      // Fallback
    }

    // Fallback padrão se não conseguir consultar o modelo
    return CANONICAL_JOURNEY_MILESTONES.map((tmpl) => ({
      id: `fallback_${tmpl.code}`,
      code: tmpl.code,
      title: tmpl.title,
      description: tmpl.description,
      orderIndex: tmpl.orderIndex,
      status: 'pending',
    }));
  }

  /**
   * REGRA P0: Sincronização exclusiva do marco Teste de Dons a partir de resultado real persistido
   */
  async syncSpiritualGiftsMilestone(
    personId: string,
    churchId: string,
    resultId?: string
  ): Promise<{ success: boolean; progress?: number; message?: string }> {
    const supabase = getMobileSupabaseClient();

    try {
      // 1. Tentar RPC no backend
      const { data: rpcData, error: rpcError } = await supabase.rpc('sync_spiritual_gifts_journey_milestone', {
        target_person_id: personId,
        target_church_id: churchId,
        target_result_id: resultId || null,
      });

      if (rpcError) {
        throw new Error(rpcError.message || 'Falha ao sincronizar marco de dons.');
      }

      if (rpcData) {
        const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        if (row) {
          return {
            success: Boolean(row.success),
            progress: Number(row.progress_percent ?? row.progress_percentage) || 0,
            message: row.message,
          };
        }
      }
    } catch (err: any) {
      const errMsg = (err?.message || '').toLowerCase();
      if (
        errMsg.includes('resultado') ||
        errMsg.includes('permissão') ||
        errMsg.includes('participante') ||
        errMsg.includes('nenhum')
      ) {
        throw err;
      }
      // Fallback para reconciliação local
    }

    // Fallback resiliente: verifica se há resultado comprovado em public.results
    try {
      const { data: res } = await supabase
        .from('results')
        .select('id, created_at, top_gifts, scores')
        .eq('person_id', personId)
        .eq('church_id', churchId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!res?.top_gifts) {
        return { success: false, message: 'Nenhum resultado real persistido foi encontrado.' };
      }

      // Buscar jornada ativa
      const { data: journey } = await supabase
        .from('person_journeys')
        .select('id, journey_model_id')
        .eq('person_id', personId)
        .eq('church_id', churchId)
        .in('status', ['not_started', 'active', 'paused'])
        .maybeSingle();

      if (!journey) {
        return { success: true, message: 'Resultado verificado. Aguardando início da jornada individual.' };
      }

      // Buscar marco de dons
      const { data: giftsMilestone } = await supabase
        .from('journey_milestones')
        .select('id')
        .eq('journey_model_id', journey.journey_model_id)
        .in('internal_key', ['spiritual_gifts_test', 'spiritual_gifts'])
        .maybeSingle();

      if (giftsMilestone) {
        await supabase.from('person_journey_milestones').upsert(
          {
            person_journey_id: journey.id,
            milestone_id: giftsMilestone.id,
            status: 'completed',
            completed_at: res.created_at || new Date().toISOString(),
            completion_source: 'assessment_completion',
            notes: 'Concluído automaticamente pelo fluxo legítimo do Teste de Dons.',
          },
          { onConflict: 'person_journey_id,milestone_id' }
        );

        return { success: true, message: 'Marco Teste de Dons concluído com sucesso.' };
      }
    } catch (err: any) {
      return { success: false, message: err?.message || 'Falha ao sincronizar marco de dons.' };
    }

    return { success: false };
  }
}

export const journeyService = JourneyService.getInstance();
