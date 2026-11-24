-- ==============================================================================
-- MIGRAÇÃO: 202611210003_discipleship_meetings_and_visibility.sql
-- PACOTE: MÓDULO DE DISCIPULADO FUNCIONAL SOBRE O MOTOR CANÔNICO (FASE 1)
-- Objetivo:
--   1. Garantir o journey_event_type canônico 'discipleship_meeting' (category = 'relationship').
--   2. Criar RPC SECURITY DEFINER public.record_discipleship_meeting(...) gravando em
--      public.journey_events (origin = 'discipleship', visibility = 'leaders' | 'pastoral'),
--      atualizando person_journeys.last_progress_at e opcionalmente criando next_steps.
--   3. Permitir que 'leader' também atribua discipulador em assign_journey_responsible
--      além de owner/administrator/pastor (sem alterar contratos de retorno).
--   4. Zero tabelas paralelas criadas (reaproveita person_journeys, journey_events e next_steps).
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. TIPO DE EVENTO CANÔNICO: discipleship_meeting
-- -----------------------------------------------------------------------------
INSERT INTO public.journey_event_types (
    id,
    church_id,
    internal_key,
    display_name,
    description,
    category,
    icon_name,
    color_hex,
    affects_journey,
    is_system,
    is_active,
    settings,
    created_at,
    updated_at
)
VALUES (
    '40000000-0000-4000-8000-000000000002',
    NULL,
    'discipleship_meeting',
    'Encontro de Discipulado',
    'Registro de encontro e acompanhamento espiritual no discipulado.',
    'relationship',
    'HeartHandshake',
    '#9B7C39',
    false,
    true,
    true,
    '{}'::jsonb,
    now(),
    now()
)
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
    display_name = EXCLUDED.display_name,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    icon_name = EXCLUDED.icon_name,
    color_hex = EXCLUDED.color_hex,
    is_system = true,
    is_active = true,
    updated_at = now();

-- -----------------------------------------------------------------------------
-- 2. ATUALIZAÇÃO DE PERMISSÃO EM assign_journey_responsible (+ 'leader')
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_journey_responsible(
    target_person_journey_id UUID,
    target_membership_id UUID DEFAULT NULL::UUID
)
RETURNS TABLE(
    person_journey_id UUID,
    person_id UUID,
    church_id UUID,
    previous_responsible_person_id UUID,
    responsible_person_id UUID,
    responsible_name TEXT,
    assignment_cleared BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_status text;
  resolved_previous_person_id uuid;
  resolved_previous_name text;
  resolved_new_person_id uuid;
  resolved_new_name text;
  resolved_membership_role text;
  resolved_event_type_id uuid;
begin
  current_auth_user_id := auth.uid();

  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para definir o responsável.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.status,
    pj.responsible_person_id
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_status,
    resolved_previous_person_id
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  -- Agora inclui 'leader' além de 'owner', 'administrator', 'pastor'
  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader']
  ) then
    raise exception 'Você não possui permissão para definir o responsável.';
  end if;

  if resolved_journey_status not in ('not_started', 'active', 'paused') then
    raise exception 'Não é possível alterar o responsável de uma jornada encerrada.';
  end if;

  if resolved_previous_person_id is not null then
    select previous_person.full_name
    into resolved_previous_name
    from public.people previous_person
    where previous_person.id = resolved_previous_person_id;
  end if;

  if target_membership_id is not null then
    select
      cm.person_id,
      cm.role,
      responsible.full_name
    into
      resolved_new_person_id,
      resolved_membership_role,
      resolved_new_name
    from public.church_memberships cm
    join public.people responsible
      on responsible.id = cm.person_id
    where cm.id = target_membership_id
      and cm.church_id = resolved_church_id
      and cm.status = 'active'
      and cm.person_id is not null
      and cm.role in ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
      and responsible.church_id = resolved_church_id
      and responsible.situation <> 'archived'
    limit 1;

    if resolved_new_person_id is null then
      raise exception 'O líder selecionado não está disponível para esta igreja.';
    end if;
  else
    resolved_new_person_id := null;
    resolved_new_name := null;
    resolved_membership_role := null;
  end if;

  if resolved_previous_person_id is not distinct from resolved_new_person_id then
    return query
    select
      target_person_journey_id,
      resolved_person_id,
      resolved_church_id,
      resolved_previous_person_id,
      resolved_new_person_id,
      resolved_new_name,
      resolved_new_person_id is null;
    return;
  end if;

  update public.person_journeys pj_update
  set
    responsible_person_id = resolved_new_person_id,
    metadata = coalesce(pj_update.metadata, '{}'::jsonb) || jsonb_build_object(
      'responsible_changed_at', now(),
      'responsible_changed_by_auth_user_id', current_auth_user_id,
      'responsible_membership_id', target_membership_id,
      'responsible_membership_role', resolved_membership_role
    ),
    updated_at = now()
  where pj_update.id = target_person_journey_id;

  select jet.id
  into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_responsible_changed'
    and jet.is_active = true
    and (jet.church_id is null or jet.church_id = resolved_church_id)
  order by
    case when jet.church_id = resolved_church_id then 0 else 1 end,
    jet.created_at
  limit 1;

  if resolved_event_type_id is null then
    raise exception 'O tipo de evento de responsável não está configurado.';
  end if;

  insert into public.journey_events (
    church_id,
    person_id,
    person_journey_id,
    event_type_id,
    title,
    description,
    occurred_at,
    origin,
    source_table,
    source_record_id,
    visibility,
    status,
    metadata
  )
  values (
    resolved_church_id,
    resolved_person_id,
    target_person_journey_id,
    resolved_event_type_id,
    case
      when resolved_new_person_id is null then 'Responsável removido da jornada'
      when resolved_previous_person_id is null then 'Líder responsável definido'
      else 'Líder responsável alterado'
    end,
    case
      when resolved_new_person_id is null then format('O responsável %s foi removido da jornada.', coalesce(resolved_previous_name, 'anterior'))
      when resolved_previous_person_id is null then format('%s foi definido como líder responsável pela jornada.', resolved_new_name)
      else format('O responsável pela jornada foi alterado de %s para %s.', coalesce(resolved_previous_name, 'Não definido'), resolved_new_name)
    end,
    now(),
    'manual',
    'person_journeys',
    target_person_journey_id::text,
    'leaders',
    'valid',
    jsonb_build_object(
      'previous_responsible_person_id', resolved_previous_person_id,
      'previous_responsible_name', resolved_previous_name,
      'responsible_person_id', resolved_new_person_id,
      'responsible_name', resolved_new_name,
      'responsible_membership_id', target_membership_id,
      'responsible_membership_role', resolved_membership_role,
      'changed_by_auth_user_id', current_auth_user_id
    )
  );

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    resolved_previous_person_id,
    resolved_new_person_id,
    resolved_new_name,
    resolved_new_person_id is null;
end;
$function$;

-- -----------------------------------------------------------------------------
-- 3. RPC ATÔMICA: record_discipleship_meeting
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_discipleship_meeting(
    p_church_id UUID,
    p_person_id UUID,
    p_person_journey_id UUID DEFAULT NULL,
    p_title TEXT DEFAULT 'Encontro de Discipulado',
    p_summary TEXT DEFAULT NULL,
    p_pastoral_note TEXT DEFAULT NULL,
    p_occurred_at TIMESTAMPTZ DEFAULT now(),
    p_create_next_step BOOLEAN DEFAULT false,
    p_next_step_title TEXT DEFAULT NULL,
    p_next_step_due_at TIMESTAMPTZ DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_membership RECORD;
    v_journey RECORD;
    v_event_type_id UUID;
    v_clean_title TEXT;
    v_clean_summary TEXT;
    v_clean_pastoral_note TEXT;
    v_occurred TIMESTAMPTZ;
    v_meeting_event_id UUID;
    v_pastoral_event_id UUID := NULL;
    v_next_step_id UUID := NULL;
    v_step_responsible_id UUID := NULL;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja e discípulo são obrigatórios.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_title := coalesce(nullif(trim(coalesce(p_title, '')), ''), 'Encontro de Discipulado');
    v_clean_summary := nullif(trim(coalesce(p_summary, '')), '');
    v_clean_pastoral_note := nullif(trim(coalesce(p_pastoral_note, '')), '');
    v_occurred := coalesce(p_occurred_at, now());

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role, cm.person_id INTO v_membership
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_membership.role IS NULL OR v_membership.role NOT IN ('owner', 'administrator', 'pastor', 'leader', 'discipler') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para registrar encontro de discipulado.' USING ERRCODE = 'MC403';
    END IF;

    IF p_person_journey_id IS NOT NULL THEN
        SELECT pj.id, pj.responsible_person_id, pj.status
        INTO v_journey
        FROM public.person_journeys pj
        WHERE pj.id = p_person_journey_id
          AND pj.church_id = p_church_id
          AND pj.person_id = p_person_id
        FOR UPDATE;
    ELSE
        SELECT pj.id, pj.responsible_person_id, pj.status
        INTO v_journey
        FROM public.person_journeys pj
        WHERE pj.church_id = p_church_id
          AND pj.person_id = p_person_id
          AND pj.status IN ('not_started', 'active', 'paused')
        ORDER BY pj.updated_at DESC
        LIMIT 1
        FOR UPDATE;
    END IF;

    IF v_membership.role = 'discipler' THEN
        IF v_journey.id IS NULL OR v_journey.responsible_person_id IS DISTINCT FROM v_membership.person_id THEN
            RAISE EXCEPTION 'Acesso negado: discipulador só pode registrar encontros para seus próprios discípulos.' USING ERRCODE = 'MC403';
        END IF;
    END IF;

    SELECT jet.id INTO v_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.internal_key = 'discipleship_meeting'
      AND jet.is_active = true
      AND (jet.church_id IS NULL OR jet.church_id = p_church_id)
    ORDER BY CASE WHEN jet.church_id = p_church_id THEN 0 ELSE 1 END
    LIMIT 1;

    IF v_event_type_id IS NULL THEN
        RAISE EXCEPTION 'Tipo de evento discipleship_meeting não configurado.' USING ERRCODE = 'MC500';
    END IF;

    -- 1. Registrar evento operacional do encontro (visível para discipulador/liderança)
    INSERT INTO public.journey_events (
        church_id,
        person_id,
        person_journey_id,
        event_type_id,
        title,
        description,
        occurred_at,
        origin,
        source_table,
        source_record_id,
        created_by_person_id,
        visibility,
        status,
        metadata
    ) VALUES (
        p_church_id,
        p_person_id,
        v_journey.id,
        v_event_type_id,
        v_clean_title,
        v_clean_summary,
        v_occurred,
        'discipleship',
        'person_journeys',
        coalesce(v_journey.id::text, p_person_id::text),
        v_membership.person_id,
        'leaders',
        'valid',
        jsonb_build_object(
            'module', 'discipleship',
            'recorded_by_role', v_membership.role,
            'has_pastoral_note', (v_clean_pastoral_note IS NOT NULL)
        )
    )
    RETURNING id INTO v_meeting_event_id;

    -- 2. Se houver nota confidencial pastoral, gravar separadamente com visibility = 'pastoral'
    IF v_clean_pastoral_note IS NOT NULL THEN
        INSERT INTO public.journey_events (
            church_id,
            person_id,
            person_journey_id,
            event_type_id,
            title,
            description,
            occurred_at,
            origin,
            source_table,
            source_record_id,
            created_by_person_id,
            visibility,
            status,
            metadata
        ) VALUES (
            p_church_id,
            p_person_id,
            v_journey.id,
            v_event_type_id,
            'Nota Confidencial de Discipulado',
            v_clean_pastoral_note,
            v_occurred,
            'discipleship',
            'journey_events',
            v_meeting_event_id::text,
            v_membership.person_id,
            'pastoral',
            'valid',
            jsonb_build_object(
                'module', 'discipleship',
                'confidential', true,
                'parent_meeting_event_id', v_meeting_event_id
            )
        )
        RETURNING id INTO v_pastoral_event_id;
    END IF;

    -- 3. Atualizar último progresso da jornada
    IF v_journey.id IS NOT NULL THEN
        UPDATE public.person_journeys
        SET last_progress_at = greatest(coalesce(last_progress_at, v_occurred), v_occurred),
            updated_at = now()
        WHERE id = v_journey.id;
    END IF;

    -- 4. Opcionalmente criar próximo passo vinculado
    IF p_create_next_step THEN
        SELECT cm.person_id INTO v_step_responsible_id
        FROM public.church_memberships cm
        WHERE cm.church_id = p_church_id
          AND cm.person_id = coalesce(v_journey.responsible_person_id, v_membership.person_id)
          AND cm.status = 'active'
          AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
        LIMIT 1;

        INSERT INTO public.next_steps (
            church_id,
            person_id,
            person_journey_id,
            source_event_id,
            action_key,
            title,
            description,
            reason,
            priority,
            origin,
            status,
            visibility,
            responsible_person_id,
            due_at,
            created_by_auth_user_id,
            metadata
        ) VALUES (
            p_church_id,
            p_person_id,
            v_journey.id,
            v_meeting_event_id,
            'start_discipleship',
            coalesce(nullif(trim(coalesce(p_next_step_title, '')), ''), 'Acompanhamento pós-encontro de discipulado'),
            coalesce(v_clean_summary, 'Próximo passo combinado durante encontro de discipulado.'),
            'Continuidade combinada no encontro de discipulado.',
            'medium',
            'module',
            'pending',
            'leaders',
            v_step_responsible_id,
            p_next_step_due_at,
            v_executor_id,
            jsonb_build_object(
                'module', 'discipleship',
                'meeting_event_id', v_meeting_event_id
            )
        )
        RETURNING id INTO v_next_step_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'meeting_event_id', v_meeting_event_id,
        'pastoral_event_id', v_pastoral_event_id,
        'next_step_id', v_next_step_id
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PRIVILÉGIOS MÍNIMOS
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.assign_journey_responsible(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assign_journey_responsible(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.assign_journey_responsible(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_discipleship_meeting(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, TEXT, TIMESTAMPTZ, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_discipleship_meeting(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, TEXT, TIMESTAMPTZ, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_discipleship_meeting(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, TEXT, TIMESTAMPTZ, UUID
) TO authenticated, service_role;

COMMIT;
