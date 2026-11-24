import { Course, CourseModule } from '../types/courses.js';
import { ChurchEvent } from '../types/events.js';
import { PersonJourney } from '../types/journey.js';
import {
  LifeAttendanceRecord,
  LifeAttendanceValidationStatus,
  LifeGroup,
  LifeMeeting,
  LifeMember,
  LifeWorshipSong,
} from '../types/lifes.js';
import { Ministry, MinistryEligibility, MinistryJourneyCriteria } from '../types/ministries.js';
import { ScaleAssignment, ScaleStatus } from '../types/scales.js';
import { getMobileSupabaseClient } from './supabase.js';

const MILESTONE_KEY_ALIASES: Record<string, { canonical: string; label: string }> = {
  first_contact: { canonical: 'primeiro_contato', label: 'Primeiro Contato' },
  primeiro_contato: { canonical: 'primeiro_contato', label: 'Primeiro Contato' },
  integration: { canonical: 'integracao', label: 'Integração' },
  integracao: { canonical: 'integracao', label: 'Integração' },
  community_life: { canonical: 'life', label: 'Vida em Comunidade (Life)' },
  life: { canonical: 'life', label: 'Vida em Comunidade (Life)' },
  baptism: { canonical: 'batismo', label: 'Batismo' },
  batismo: { canonical: 'batismo', label: 'Batismo' },
  growth: { canonical: 'crescimento', label: 'Crescimento' },
  crescimento: { canonical: 'crescimento', label: 'Crescimento' },
  spiritual_gifts_test: { canonical: 'teste_dons', label: 'Teste de Dons concluído' },
  spiritual_gifts: { canonical: 'teste_dons', label: 'Teste de Dons concluído' },
  teste_dons: { canonical: 'teste_dons', label: 'Teste de Dons concluído' },
  calling_discovery: { canonical: 'descoberta_chamado', label: 'Descoberta do Chamado' },
  descoberta_chamado: { canonical: 'descoberta_chamado', label: 'Descoberta do Chamado' },
  service: { canonical: 'servico', label: 'Serviço Ministerial' },
  servico: { canonical: 'servico', label: 'Serviço Ministerial' },
  leadership: { canonical: 'lideranca', label: 'Liderança' },
  lideranca: { canonical: 'lideranca', label: 'Liderança' },
  multiplication: { canonical: 'multiplicacao', label: 'Multiplicação' },
  multiplicacao: { canonical: 'multiplicacao', label: 'Multiplicação' },
};

export function normalizeMinistryCriteria(raw: any): MinistryJourneyCriteria {
  if (!raw || typeof raw !== 'object') return {};
  return {
    requireGiftsTest: Boolean(raw.require_gifts_test ?? raw.requireGiftsTest),
    requiredMilestoneKeys: Array.isArray(raw.required_milestone_keys ?? raw.requiredMilestoneKeys)
      ? (raw.required_milestone_keys ?? raw.requiredMilestoneKeys).map((k: any) => String(k))
      : [],
    minProgressPercent:
      typeof (raw.min_progress_percent ?? raw.minProgressPercent) === 'number'
        ? Number(raw.min_progress_percent ?? raw.minProgressPercent)
        : undefined,
  };
}

export function evaluateMinistryCriteria(
  criteria: MinistryJourneyCriteria | undefined | null,
  journey: PersonJourney | null | undefined,
  hasGiftsTest: boolean,
): MinistryEligibility {
  const c = criteria || {};
  const requiredKeys = c.requiredMilestoneKeys || [];
  const requireGifts = Boolean(c.requireGiftsTest);
  const minProgress = typeof c.minProgressPercent === 'number' && c.minProgressPercent > 0 ? c.minProgressPercent : 0;

  if (!requireGifts && requiredKeys.length === 0 && minProgress === 0) {
    return {
      eligible: true,
      completedLabels: [],
      missingLabels: [],
      hasCriteria: false,
    };
  }

  const completedLabels: string[] = [];
  const missingLabels: string[] = [];
  const completedMilestoneCodes = new Set<string>(
    (journey?.milestones || [])
      .filter((m) => m.status === 'completed')
      .map((m) => MILESTONE_KEY_ALIASES[m.code]?.canonical || String(m.code))
  );

  if (requireGifts) {
    const giftsCompleted = hasGiftsTest || completedMilestoneCodes.has('teste_dons');
    if (giftsCompleted) {
      completedLabels.push('Teste de Dons concluído');
    } else {
      missingLabels.push('Teste de Dons concluído');
    }
  }

  for (const key of requiredKeys) {
    const mapped = MILESTONE_KEY_ALIASES[key];
    const canonical = mapped?.canonical || key;
    if (canonical === 'teste_dons' && requireGifts) continue;
    const label = mapped?.label || key;
    if (completedMilestoneCodes.has(canonical) || (canonical === 'teste_dons' && hasGiftsTest)) {
      completedLabels.push(`Marco: ${label}`);
    } else {
      missingLabels.push(`Marco: ${label}`);
    }
  }

  if (minProgress > 0) {
    const pct = journey?.progressPercentage || 0;
    if (pct >= minProgress) {
      completedLabels.push(`Progresso >= ${minProgress}%`);
    } else {
      missingLabels.push(`Progresso mínimo de ${minProgress}% na Jornada`);
    }
  }

  return {
    eligible: missingLabels.length === 0,
    completedLabels,
    missingLabels,
    hasCriteria: true,
  };
}

const PT_TO_WEEKDAY: Record<string, LifeGroup['weekday']> = {
  domingo: 'sunday',
  segunda: 'monday',
  terca: 'tuesday',
  quarta: 'wednesday',
  quinta: 'thursday',
  sexta: 'friday',
  sabado: 'saturday',
};

export class CommunityService {
  private static instance: CommunityService;

  private constructor() {}

  public static getInstance(): CommunityService {
    if (!CommunityService.instance) {
      CommunityService.instance = new CommunityService();
    }
    return CommunityService.instance;
  }

  // --- LIFES (public.lifes + public.life_members) ---
  async getMyLife(
    personId: string,
    churchId: string,
    client?: any,
  ): Promise<LifeGroup | null> {
    const supabase = client ?? getMobileSupabaseClient();
    let l: any = null;
    const { data, error } = await supabase
      .from('life_members')
      .select(
        'life_id, lifes(id, church_id, name, leader_person_id, co_leader_person_id, neighborhood, address, meeting_day, meeting_time, is_active, parent_life_id, multiplied_at)',
      )
      .eq('person_id', personId);

    if (!error && data) {
      const list = Array.isArray(data) ? data : [data];
      const match = list.find((row: any) => row?.lifes?.church_id === churchId && row.lifes?.is_active !== false);
      if (match?.lifes) l = match.lifes;
    }

    // Fallback: se a pessoa for líder ou co-líder direto do grupo sem registro em life_members
    if (!l) {
      try {
        const directQuery = supabase
          .from('lifes')
          .select('id, church_id, name, leader_person_id, co_leader_person_id, neighborhood, address, meeting_day, meeting_time, is_active, parent_life_id, multiplied_at')
          .eq('church_id', churchId);
        if (typeof directQuery?.or === 'function') {
          const { data: leaderLife } = await directQuery
            .eq('is_active', true)
            .or(`leader_person_id.eq.${personId},co_leader_person_id.eq.${personId}`)
            .limit(1)
            .maybeSingle();
          if (leaderLife) l = leaderLife;
        }
      } catch {
        // Ignora se mock não implementa .or()
      }
    }

    if (!l) return null;
    let leaderName = 'Líder de Life';
    if (l.leader_person_id) {
      const { data: leaderData } = await supabase
        .from('people')
        .select('full_name')
        .eq('id', l.leader_person_id)
        .eq('church_id', churchId)
        .maybeSingle();
      if (leaderData?.full_name) {
        leaderName = leaderData.full_name;
      }
    }

    const weekdayKey = String(l.meeting_day || 'quarta').toLowerCase();
    return {
      id: l.id,
      churchId: l.church_id,
      name: l.name,
      leaderId: l.leader_person_id || '',
      leaderName,
      weekday: PT_TO_WEEKDAY[weekdayKey] || 'wednesday',
      meetingTime: l.meeting_time || '20:00',
      address: l.address ?? null,
      neighborhood: l.neighborhood ?? null,
      membersCount: 1,
      parentLifeId: l.parent_life_id ?? null,
      multipliedAt: l.multiplied_at ?? null,
      status: l.is_active === false ? 'inactive' : 'active',
    };
  }

  // --- LIFE MEETINGS & ATTENDANCE (public.life_meetings + RPC) ---
  async getLifeMeetings(
    lifeId: string,
    churchId: string,
    client?: any,
  ): Promise<LifeMeeting[]> {
    if (!lifeId || !churchId) return [];
    const supabase = client ?? getMobileSupabaseClient();
    try {
      const { data, error } = await supabase
        .from('life_meetings')
        .select('id, church_id, life_id, meeting_date, topic, notes, visitors_count')
        .eq('church_id', churchId)
        .eq('life_id', lifeId)
        .order('meeting_date', { ascending: false });

      if (error || !data) return [];

      const meetingIds = data.map((m: any) => m.id);
      const countByMeeting = new Map<string, number>();
      const pendingByMeeting = new Map<string, number>();
      const attendancesByMeeting = new Map<string, LifeAttendanceRecord[]>();

      if (meetingIds.length > 0) {
        try {
          let attRows: any[] | null = null;
          const fullRes = await supabase
            .from('life_meeting_attendances')
            .select('id, meeting_id, person_id, present, attendance_status, validated_at, notes')
            .eq('church_id', churchId)
            .in('meeting_id', meetingIds);

          if (!fullRes.error) {
            attRows = fullRes.data || [];
          } else {
            // Fallback para schema anterior sem coluna attendance_status
            const legacyRes = await supabase
              .from('life_meeting_attendances')
              .select('id, meeting_id, person_id, present, notes')
              .eq('church_id', churchId)
              .in('meeting_id', meetingIds);
            attRows = legacyRes.data || [];
          }

          const personIds = Array.from(
            new Set((attRows || []).map((a: any) => a.person_id).filter(Boolean))
          );
          const peopleMap = new Map<string, string>();
          if (personIds.length > 0) {
            try {
              const { data: peopleRows } = await supabase
                .from('people')
                .select('id, full_name')
                .eq('church_id', churchId)
                .in('id', personIds);
              for (const p of peopleRows || []) {
                if (p.id && p.full_name) peopleMap.set(p.id, p.full_name);
              }
            } catch {
              // Best-effort
            }
          }

          for (const a of attRows || []) {
            const attStatus = (a.attendance_status || 'validated') as LifeAttendanceValidationStatus;
            const list = attendancesByMeeting.get(a.meeting_id) || [];
            list.push({
              id: a.id,
              meetingId: a.meeting_id,
              personId: a.person_id,
              personName: peopleMap.get(a.person_id) || 'Participante',
              present: a.present !== false,
              attendanceStatus: attStatus,
              validatedAt: a.validated_at ?? null,
              notes: a.notes ?? null,
            });
            attendancesByMeeting.set(a.meeting_id, list);

            if (attStatus === 'pending_validation') {
              pendingByMeeting.set(a.meeting_id, (pendingByMeeting.get(a.meeting_id) || 0) + 1);
            } else if (a.present !== false && attStatus === 'validated') {
              countByMeeting.set(a.meeting_id, (countByMeeting.get(a.meeting_id) || 0) + 1);
            }
          }
        } catch {
          // Attendance count is best-effort
        }
      }

      return data.map((m: any) => ({
        id: m.id,
        lifeId: m.life_id,
        date: m.meeting_date,
        topic: m.topic,
        attendeesCount: countByMeeting.get(m.id) || 0,
        pendingValidationCount: pendingByMeeting.get(m.id) || 0,
        visitorsCount: Number(m.visitors_count ?? 0),
        notes: m.notes ?? undefined,
        attendances: attendancesByMeeting.get(m.id) || [],
      }));
    } catch {
      return [];
    }
  }

  async getLifeMembers(
    lifeId: string,
    churchId: string,
    client?: any,
  ): Promise<LifeMember[]> {
    if (!lifeId || !churchId) return [];
    const supabase = client ?? getMobileSupabaseClient();
    try {
      // Nota: public.life_members não possui coluna church_id; validar escopo pela tabela public.lifes
      const { data: lifeCheck } = await supabase
        .from('lifes')
        .select('id')
        .eq('id', lifeId)
        .eq('church_id', churchId)
        .maybeSingle();
      if (!lifeCheck) return [];

      const { data, error } = await supabase
        .from('life_members')
        .select('id, life_id, person_id, role, joined_at, people(full_name)')
        .eq('life_id', lifeId);

      if (error || !data) return [];

      return data.map((row: any) => {
        const personInfo = Array.isArray(row.people) ? row.people[0] : row.people;
        return {
          id: row.id,
          lifeId: row.life_id,
          personId: row.person_id,
          personName: personInfo?.full_name || 'Participante',
          role: (row.role || 'member') as LifeMember['role'],
          joinedAt: row.joined_at || new Date().toISOString(),
        };
      });
    } catch {
      return [];
    }
  }

  async recordLifeMeetingWithAttendance(
    params: {
      lifeId: string;
      meetingDate: string;
      topic: string;
      notes?: string | null;
      visitorsCount?: number;
      attendances: { person_id: string; present: boolean; notes?: string }[];
    },
    client?: any,
  ): Promise<any> {
    const cleanTopic = (params.topic || '').trim();
    if (!cleanTopic) {
      throw new Error('Informe o tema do encontro.');
    }

    const supabase = client ?? getMobileSupabaseClient();
    const { data, error } = await supabase.rpc('record_life_meeting_with_attendance', {
      p_life_id: params.lifeId,
      p_meeting_date: params.meetingDate,
      p_topic: cleanTopic,
      p_notes: params.notes || null,
      p_visitors_count: Math.max(0, Number(params.visitorsCount ?? 0)),
      p_attendances: params.attendances || [],
    });

    if (error) {
      throw new Error(error.message || 'Falha ao registrar encontro e presença.');
    }

    return data;
  }

  async markSelfLifeAttendance(
    meetingId: string,
    churchId: string,
    personId: string,
    present: boolean,
    notes?: string,
    client?: any,
  ): Promise<void> {
    const supabase = client ?? getMobileSupabaseClient();
    const rpcRes = await supabase.rpc('mark_life_meeting_attendance', {
      p_meeting_id: meetingId,
      p_present: present,
      p_notes: (notes || '').trim() || null,
    });

    if (!rpcRes?.error) return;

    const msg = String(rpcRes.error.message || '').toLowerCase();
    const code = String(rpcRes.error.code || '');
    const isMissingRpc =
      code === '42883' ||
      code === 'PGRST202' ||
      msg.includes('could not find the function') ||
      msg.includes('does not exist');

    if (!isMissingRpc) {
      throw new Error(rpcRes.error.message || 'Falha ao marcar presença.');
    }

    // Fallback seguro quando RPC ainda não foi aplicada
    const { error } = await supabase.from('life_meeting_attendances').upsert(
      {
        church_id: churchId,
        meeting_id: meetingId,
        person_id: personId,
        present,
        notes: (notes || '').trim() || null,
        attendance_status: 'pending_validation',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'meeting_id,person_id' },
    );

    if (error) {
      throw new Error(error.message || 'Não foi possível registrar sua marcação de presença.');
    }
  }

  async validateLifeAttendances(
    meetingId: string,
    churchId: string,
    personIds?: string[],
    status: 'validated' | 'rejected' = 'validated',
    client?: any,
  ): Promise<void> {
    const supabase = client ?? getMobileSupabaseClient();
    const rpcRes = await supabase.rpc('validate_life_meeting_attendances', {
      p_meeting_id: meetingId,
      p_person_ids: personIds && personIds.length > 0 ? personIds : null,
      p_status: status,
    });

    if (!rpcRes?.error) return;

    const msg = String(rpcRes.error.message || '').toLowerCase();
    const code = String(rpcRes.error.code || '');
    const isMissingRpc =
      code === '42883' ||
      code === 'PGRST202' ||
      msg.includes('could not find the function') ||
      msg.includes('does not exist');

    if (!isMissingRpc) {
      throw new Error(rpcRes.error.message || 'Falha ao validar presenças.');
    }

    let query: any = supabase
      .from('life_meeting_attendances')
      .update({
        attendance_status: status,
        validated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('church_id', churchId)
      .eq('meeting_id', meetingId);

    if (personIds && personIds.length > 0 && typeof query?.in === 'function') {
      query = query.in('person_id', personIds);
    }

    const res = await query;
    if (res?.error) {
      throw new Error(res.error.message || 'Não foi possível confirmar a presença selecionada.');
    }
  }

  // --- WORSHIP SONGS IN LIFE (public.life_worship_songs + Storage life-worship-assets) ---
  async getLifeWorshipSongs(
    lifeId: string,
    churchId: string,
    client?: any,
  ): Promise<LifeWorshipSong[]> {
    if (!lifeId || !churchId) return [];
    const supabase = client ?? getMobileSupabaseClient();
    try {
      const { data, error } = await supabase
        .from('life_worship_songs')
        .select('id, church_id, life_id, meeting_id, title, artist, musical_key, external_link, notes, attachment_path, attachment_name, attachment_mime_type, suggested_by_person_id, created_at')
        .eq('church_id', churchId)
        .eq('life_id', lifeId)
        .order('created_at', { ascending: false });

      if (error || !data) return [];

      const songs: LifeWorshipSong[] = [];
      for (const row of data) {
        let attachmentUrl: string | null = null;
        if (row.attachment_path && supabase.storage?.from) {
          try {
            const { data: signed } = await supabase.storage
              .from('life-worship-assets')
              .createSignedUrl(row.attachment_path, 3600);
            attachmentUrl = signed?.signedUrl || null;
          } catch {
            attachmentUrl = null;
          }
        }
        songs.push({
          id: row.id,
          churchId: row.church_id,
          lifeId: row.life_id,
          meetingId: row.meeting_id ?? null,
          title: row.title,
          artist: row.artist ?? null,
          musicalKey: row.musical_key ?? null,
          externalLink: row.external_link ?? null,
          notes: row.notes ?? null,
          attachmentPath: row.attachment_path ?? null,
          attachmentName: row.attachment_name ?? null,
          attachmentUrl,
          attachmentMimeType: row.attachment_mime_type ?? null,
          suggestedByPersonId: row.suggested_by_person_id ?? null,
          createdAt: row.created_at,
        });
      }
      return songs;
    } catch {
      return [];
    }
  }

  async pickWorshipAttachment(): Promise<{ uri: string; name: string; mimeType: string } | null> {
    const ImagePicker = await import('expo-image-picker');
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      throw new Error('Permissão de acesso aos arquivos de imagem foi negada.');
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.85,
    });
    if (result.canceled || !result.assets || result.assets.length === 0) {
      return null;
    }
    const asset = result.assets[0];
    const fallbackName = `cifra_${Date.now()}.jpg`;
    return {
      uri: asset.uri,
      name: asset.fileName || fallbackName,
      mimeType: asset.mimeType || 'image/jpeg',
    };
  }

  async suggestLifeWorshipSong(
    params: {
      churchId: string;
      lifeId: string;
      meetingId?: string | null;
      suggestedByPersonId?: string | null;
      title: string;
      artist?: string;
      musicalKey?: string;
      externalLink?: string;
      notes?: string;
      attachmentUri?: string;
      attachmentName?: string;
      attachmentMimeType?: string;
    },
    client?: any,
  ): Promise<LifeWorshipSong> {
    const cleanTitle = (params.title || '').trim();
    if (!cleanTitle) {
      throw new Error('Informe o título do louvor.');
    }

    const supabase = client ?? getMobileSupabaseClient();
    let attachmentPath: string | null = null;
    let attachmentName: string | null = params.attachmentName || null;
    let attachmentMimeType: string | null = params.attachmentMimeType || null;

    if (params.attachmentUri) {
      const safeFileName = (attachmentName || `louvor_${Date.now()}.bin`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const targetPath = `${params.churchId}/${params.lifeId}/${Date.now()}_${safeFileName}`;
      if (supabase.storage?.from) {
        try {
          let payload: any = params.attachmentUri;
          if (typeof fetch === 'function') {
            try {
              const resp = await fetch(params.attachmentUri);
              if (resp && typeof resp.arrayBuffer === 'function') {
                payload = await resp.arrayBuffer();
              }
            } catch {
              // Preserva URI/payload fallback em runtime headless (ex.: Node sem fetch file://)
            }
          }
          const { error: uploadError } = await supabase.storage
            .from('life-worship-assets')
            .upload(targetPath, payload, {
              contentType: attachmentMimeType || 'application/octet-stream',
              upsert: false,
            });
          if (!uploadError) {
            attachmentPath = targetPath;
          }
        } catch {
          // Storage fallback mantém metadados quando bucket ainda não foi criado
          attachmentPath = targetPath;
        }
      } else {
        attachmentPath = targetPath;
      }
    }

    const { data, error } = await supabase
      .from('life_worship_songs')
      .insert({
        church_id: params.churchId,
        life_id: params.lifeId,
        meeting_id: params.meetingId || null,
        title: cleanTitle,
        artist: (params.artist || '').trim() || null,
        musical_key: (params.musicalKey || '').trim() || null,
        external_link: (params.externalLink || '').trim() || null,
        notes: (params.notes || '').trim() || null,
        attachment_path: attachmentPath,
        attachment_name: attachmentName,
        attachment_mime_type: attachmentMimeType,
        suggested_by_person_id: params.suggestedByPersonId || null,
      })
      .select()
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Não foi possível salvar a sugestão de louvor.');
    }

    return {
      id: data.id,
      churchId: data.church_id,
      lifeId: data.life_id,
      meetingId: data.meeting_id ?? null,
      title: data.title,
      artist: data.artist ?? null,
      musicalKey: data.musical_key ?? null,
      externalLink: data.external_link ?? null,
      notes: data.notes ?? null,
      attachmentPath: data.attachment_path ?? null,
      attachmentName: data.attachment_name ?? null,
      attachmentMimeType: data.attachment_mime_type ?? null,
      suggestedByPersonId: data.suggested_by_person_id ?? null,
      createdAt: data.created_at,
    };
  }

  // --- MINISTRIES (public.ministry_memberships + public.ministries + Jornada 360° criteria) ---
  async getMyMinistries(
    personId: string,
    churchId: string,
    client?: any,
    options?: { journey?: PersonJourney | null; hasGiftsTest?: boolean },
  ): Promise<Ministry[]> {
    const supabase = client ?? getMobileSupabaseClient();
    let res = await supabase
      .from('ministry_memberships')
      .select('ministry_id, role, status, ministries(id, church_id, name, description, is_active, journey_criteria)')
      .eq('church_id', churchId)
      .eq('person_id', personId)
      .eq('status', 'active');

    if (res.error) {
      // Fallback caso coluna journey_criteria ainda não exista no banco
      res = await supabase
        .from('ministry_memberships')
        .select('ministry_id, role, status, ministries(id, church_id, name, description, is_active)')
        .eq('church_id', churchId)
        .eq('person_id', personId)
        .eq('status', 'active');
    }

    const { data, error } = res;
    if (error || !data) return [];

    return data
      .filter((d: any) => d.ministries && d.ministries.church_id === churchId && d.ministries.is_active !== false)
      .map((d: any) => {
        const m = d.ministries;
        const criteria = normalizeMinistryCriteria(m.journey_criteria);
        return {
          id: m.id,
          churchId: m.church_id,
          name: m.name,
          description: m.description,
          leaderId: '',
          leaderName: 'Liderança Ministerial',
          membersCount: 0,
          isEnrolled: true,
          membershipRole: d.role || 'member',
          journeyCriteria: criteria,
          eligibility: evaluateMinistryCriteria(
            criteria,
            options?.journey,
            Boolean(options?.hasGiftsTest)
          ),
          status: m.is_active === false ? 'inactive' : 'active',
        };
      });
  }

  async getChurchMinistriesWithCriteria(
    churchId: string,
    personId?: string,
    options?: { journey?: PersonJourney | null; hasGiftsTest?: boolean },
    client?: any,
  ): Promise<Ministry[]> {
    if (!churchId) return [];
    const supabase = client ?? getMobileSupabaseClient();
    let res = await supabase
      .from('ministries')
      .select('id, church_id, name, description, is_active, journey_criteria')
      .eq('church_id', churchId)
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (res.error) {
      res = await supabase
        .from('ministries')
        .select('id, church_id, name, description, is_active')
        .eq('church_id', churchId)
        .eq('is_active', true)
        .order('name', { ascending: true });
    }

    if (res.error || !res.data) return [];

    const membershipRoleMap = new Map<string, string>();
    if (personId) {
      try {
        const { data: mmRows } = await supabase
          .from('ministry_memberships')
          .select('ministry_id, role')
          .eq('church_id', churchId)
          .eq('person_id', personId)
          .eq('status', 'active');
        for (const mm of mmRows || []) {
          if (mm.ministry_id) membershipRoleMap.set(mm.ministry_id, mm.role || 'member');
        }
      } catch {
        // Best-effort
      }
    }

    return res.data.map((m: any) => {
      const criteria = normalizeMinistryCriteria(m.journey_criteria);
      const role = membershipRoleMap.get(m.id) || null;
      return {
        id: m.id,
        churchId: m.church_id,
        name: m.name,
        description: m.description,
        leaderId: '',
        leaderName: 'Liderança Ministerial',
        membersCount: 0,
        isEnrolled: Boolean(role),
        membershipRole: role,
        journeyCriteria: criteria,
        eligibility: evaluateMinistryCriteria(
          criteria,
          options?.journey,
          Boolean(options?.hasGiftsTest)
        ),
        status: m.is_active === false ? 'inactive' : 'active',
      };
    });
  }

  // --- SCALES (public.scale_assignments + public.ministry_scales) ---
  async getMyScales(
    personId: string,
    churchId: string,
    client?: any,
  ): Promise<ScaleAssignment[]> {
    const supabase = client ?? getMobileSupabaseClient();
    const { data, error } = await supabase
      .from('scale_assignments')
      .select(
        'id, scale_id, role_name, status, confirmation_status, substituted_by_person_id, confirmed_at, ministry_scales(id, church_id, ministry_id, event_name, event_date, start_time, end_time, status, ministries(name))',
      )
      .eq('person_id', personId);

    if (error || !data) return [];

    return data
      .filter((item: any) => item.ministry_scales?.church_id === churchId && item.ministry_scales?.status !== 'cancelled')
      .map((item: any) => {
        const s = item.ministry_scales;
        const effectiveStatus = (item.confirmation_status || item.status || 'pending') as ScaleStatus;
        return {
          id: item.id,
          scaleId: item.scale_id,
          churchId: s.church_id,
          ministryId: s.ministry_id,
          ministryName: s.ministries?.name || 'Ministério',
          personId,
          personName: 'Você',
          role: item.role_name || 'Voluntário',
          eventTitle: s.event_name || 'Culto de Celebração',
          date: s.event_date || new Date().toISOString().slice(0, 10),
          startTime: s.start_time || '19:00',
          endTime: s.end_time || '21:00',
          status: effectiveStatus,
          confirmationStatus: effectiveStatus,
          substitutedByPersonId: item.substituted_by_person_id ?? null,
          confirmedAt: item.confirmed_at ?? null,
        };
      });
  }

  async respondToScale(
    assignmentId: string,
    response: 'confirmed' | 'declined' | 'substituted',
    client?: any,
    options?: { churchId?: string; personId?: string },
  ): Promise<void> {
    const supabase = client ?? getMobileSupabaseClient();
    let query: any = supabase
      .from('scale_assignments')
      .update({
        status: response,
        confirmation_status: response,
        confirmed_at: response === 'confirmed' ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', assignmentId);

    if (options?.churchId && typeof query?.eq === 'function') {
      query = query.eq('church_id', options.churchId);
    }
    if (options?.personId && typeof query?.eq === 'function') {
      query = query.eq('person_id', options.personId);
    }

    const res = await query;
    if (res?.error) {
      throw new Error(res.error.message || 'Não foi possível atualizar a escala.');
    }
  }

  // --- EVENTS (public.events + public.event_registrations) ---
  async getEvents(
    churchId: string,
    personId?: string,
    client?: any,
  ): Promise<ChurchEvent[]> {
    const supabase = client ?? getMobileSupabaseClient();
    const { data, error } = await supabase
      .from('events')
      .select('id, church_id, title, description, event_date, start_time, end_time, location, max_capacity, event_type, requires_registration, is_published')
      .eq('church_id', churchId)
      .eq('is_published', true)
      .order('event_date', { ascending: true });

    if (error || !data) return [];

    const registrationByEvent = new Map<string, any>();
    if (personId && data.length > 0) {
      const eventIds = data.map((e: any) => e.id);
      const { data: regs } = await supabase
        .from('event_registrations')
        .select('id, event_id, status, checked_in_at')
        .eq('person_id', personId)
        .in('event_id', eventIds)
        .neq('status', 'cancelled');
      for (const r of regs ?? []) {
        registrationByEvent.set(r.event_id, r);
      }
    }

    return data.map((e: any) => {
      const reg = registrationByEvent.get(e.id);
      return {
        id: e.id,
        churchId: e.church_id,
        title: e.title,
        description: e.description,
        startDate: e.event_date,
        startTime: e.start_time ?? null,
        endDate: e.event_date,
        location: e.location,
        eventType: e.event_type ?? 'general',
        category: e.event_type === 'kids' ? 'kids' : 'service',
        requiresRegistration: Boolean(e.requires_registration),
        maxAttendees: e.max_capacity ?? null,
        isRegistered: Boolean(reg),
        registrationId: reg?.id ?? null,
        registrationStatus: reg?.status ?? null,
        checkedInAt: reg?.checked_in_at ?? null,
      };
    });
  }

  async registerForEvent(
    eventId: string,
    personId: string,
    fullName?: string,
    client?: any,
  ): Promise<void> {
    const supabase = client ?? getMobileSupabaseClient();
    let resolvedName = (fullName ?? '').trim();
    if (!resolvedName) {
      const { data: p } = await supabase
        .from('people')
        .select('full_name')
        .eq('id', personId)
        .maybeSingle();
      resolvedName = p?.full_name || 'Participante';
    }
    const { error } = await supabase.from('event_registrations').insert({
      event_id: eventId,
      person_id: personId,
      full_name: resolvedName,
      status: 'confirmed',
    });
    if (error && !String(error.message || '').toLowerCase().includes('duplicate')) {
      throw new Error(error.message || 'Não foi possível concluir inscrição no evento.');
    }
  }

  // --- COURSES (public.courses + public.course_modules + public.course_enrollments) ---
  async getCourses(
    churchId: string,
    personId?: string,
    client?: any,
  ): Promise<Course[]> {
    const supabase = client ?? getMobileSupabaseClient();
    const { data, error } = await supabase
      .from('courses')
      .select('id, church_id, title, description, workload_hours, target_role, is_active')
      .eq('church_id', churchId)
      .eq('is_active', true);

    if (error || !data) return [];

    const courseIds = data.map((c: any) => c.id);
    const modulesByCourse = new Map<string, any[]>();
    if (courseIds.length > 0) {
      try {
        const { data: modRows } = await supabase
          .from('course_modules')
          .select('id, course_id, title, order_index, description')
          .in('course_id', courseIds)
          .order('order_index', { ascending: true });
        for (const m of modRows ?? []) {
          const list = modulesByCourse.get(m.course_id) || [];
          list.push(m);
          modulesByCourse.set(m.course_id, list);
        }
      } catch {
        // Fallback when course_modules table is empty/absent
      }
    }

    const enrollmentByCourse = new Map<string, any>();
    if (personId && courseIds.length > 0) {
      const { data: enrollments } = await supabase
        .from('course_enrollments')
        .select('course_id, status, progress_percent, completed_module_ids')
        .eq('person_id', personId)
        .in('course_id', courseIds);
      for (const e of enrollments ?? []) {
        enrollmentByCourse.set(e.course_id, e);
      }
    }

    return data.map((c: any) => {
      const enr = enrollmentByCourse.get(c.id);
      const rawModules = modulesByCourse.get(c.id) || [];
      const completedIds: string[] = Array.isArray(enr?.completed_module_ids)
        ? enr.completed_module_ids
        : [];
      const modules: CourseModule[] = rawModules.map((m: any) => ({
        id: m.id,
        courseId: m.course_id,
        title: m.title,
        orderIndex: Number(m.order_index ?? 1),
        description: m.description ?? null,
        completed: completedIds.includes(m.id),
      }));
      const totalLessons = modules.length > 0 ? modules.length : Number(c.workload_hours ?? 4);
      const completedLessons = completedIds.length;
      const computedPercent =
        enr?.progress_percent !== undefined && enr?.progress_percent !== null
          ? Number(enr.progress_percent)
          : modules.length > 0
            ? Math.round((completedLessons / modules.length) * 100)
            : 0;

      return {
        id: c.id,
        churchId: c.church_id,
        title: c.title,
        description: c.description,
        workloadHours: Number(c.workload_hours ?? 4),
        targetRole: c.target_role ?? 'leader',
        totalLessons,
        completedLessons,
        progressPercent: computedPercent,
        completedModuleIds: completedIds,
        modules,
        status: (enr?.status === 'completed' || computedPercent >= 100
          ? 'completed'
          : enr
            ? computedPercent > 0
              ? 'in_progress'
              : 'enrolled'
            : 'available') as Course['status'],
      };
    });
  }

  async enrollCourse(
    courseId: string,
    personId: string,
    client?: any,
  ): Promise<void> {
    const supabase = client ?? getMobileSupabaseClient();
    const { error } = await supabase.from('course_enrollments').insert({
      course_id: courseId,
      person_id: personId,
      status: 'enrolled',
      progress_percent: 0,
    });
    if (error && !String(error.message || '').toLowerCase().includes('duplicate')) {
      throw new Error(error.message || 'Não foi possível realizar matrícula no curso.');
    }
  }

  async completeCourseModule(
    courseId: string,
    personId: string,
    moduleId: string,
    totalModules: number,
    currentCompletedIds: string[] = [],
    client?: any,
  ): Promise<{ completedModuleIds: string[]; progressPercent: number }> {
    const nextIds = Array.from(new Set([...currentCompletedIds, moduleId]));
    const denom = Math.max(1, totalModules);
    const progressPercent = Math.min(100, Math.round((nextIds.length / denom) * 100));
    const status = progressPercent >= 100 ? 'completed' : 'enrolled';

    const supabase = client ?? getMobileSupabaseClient();
    const { error } = await supabase
      .from('course_enrollments')
      .update({
        completed_module_ids: nextIds,
        progress_percent: progressPercent,
        status,
        completed_at: progressPercent >= 100 ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('course_id', courseId)
      .eq('person_id', personId);

    if (error) {
      throw new Error(error.message || 'Falha ao atualizar progresso do curso.');
    }

    return { completedModuleIds: nextIds, progressPercent };
  }
}

export const communityService = CommunityService.getInstance();
