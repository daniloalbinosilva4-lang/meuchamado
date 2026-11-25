-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611240001_journey_nomenclature_and_independent_lifecycle.sql
-- Objetivo:
--   1. Garantir coluna churches.small_group_term (DEFAULT 'Pequeno Grupo') de forma idempotente.
--   2. Corrigir public.start_journey_milestone e public.complete_journey_milestone:
--      - Eliminar o bloqueio linear "A etapa informada não é a etapa atual da jornada."
--        permitindo concluir qualquer etapa ativa em andamento (status = 'in_progress')
--        ou apontada em current_milestone_id, e inserir person_journey_milestones se ausente.
--      - Bloquear estritamente início e conclusão manuais para marcos de Teste de Dons
--        ('spiritual_gifts_test', 'spiritual_gifts', 'descobrir_dons', completion_type = 'spiritual_gifts_test').
--      - Pular marcos de Teste de Dons ao definir next_milestone_id / auto-início.
--      - Resolver v_event_type_id NOT NULL antes de inserir em journey_events.
--      - Resolver completed_by válido em public.people antes de gravar FK.
--   3. Atualizar public.apply_journey_model_template para usar churches.small_group_term
--      no Padrão Nacional e restringir "Life" exclusivamente ao modelo Paz Church.
-- ==============================================================================

BEGIN;

ALTER TABLE public.churches
  ADD COLUMN IF NOT EXISTS small_group_term TEXT NOT NULL DEFAULT 'Pequeno Grupo';

CREATE OR REPLACE FUNCTION public.start_journey_milestone(
  target_person_journey_id uuid,
  target_milestone_id uuid
)
RETURNS TABLE(
  person_journey_id uuid,
  person_id uuid,
  church_id uuid,
  started_milestone_id uuid,
  started_milestone_name text,
  milestone_status text,
  progress_percent numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_model_id uuid;
  resolved_journey_status text;

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;
  current_milestone_key text;
  current_completion_type text;

  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para iniciar uma etapa.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id,
    pj.status
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id,
    resolved_journey_status
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para iniciar esta etapa.';
  end if;

  if resolved_journey_status not in ('active', 'not_started', 'in_progress') then
    raise exception 'Somente uma jornada ativa pode ter etapas iniciadas.';
  end if;

  select
    jm.display_name,
    jm.internal_key,
    jm.completion_type
  into
    current_milestone_name,
    current_milestone_key,
    current_completion_type
  from public.journey_milestones jm
  where jm.id = target_milestone_id
    and (resolved_journey_model_id is null or jm.journey_model_id = resolved_journey_model_id)
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  if lower(replace(replace(coalesce(current_milestone_key, ''), '-', '_'), ' ', '_')) in (
       'spiritual_gifts_test', 'spiritual_gifts', 'gifts_test',
       'descobrir_dons', 'descoberta_de_dons', 'descoberta_dons',
       'teste_de_dons', 'teste_dons', 'dons', 'dons_espirituais', 'dons_ministeriais',
       'calling_discovery', 'descoberta_do_chamado', 'descoberta_chamado', 'descobrir_chamado', 'chamado'
     )
     or lower(coalesce(current_completion_type, 'manual')) in ('spiritual_gifts_test', 'gifts_test')
     or translate(lower(coalesce(current_milestone_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
        ~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)' then
    raise exception 'Esta etapa é concluída automaticamente quando o membro finaliza o Teste de Dons Espirituais e não pode ser iniciada manualmente. Direcione o membro para responder ao questionário oficial.';
  end if;

  select pjm.id, pjm.status
  into current_milestone_state_id, current_milestone_status
  from public.person_journey_milestones pjm
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update;

  if found then
    if current_milestone_status = 'completed' then
      raise exception 'Esta etapa já foi concluída anteriormente.';
    end if;

    update public.person_journey_milestones
    set
      status = 'in_progress',
      started_at = coalesce(started_at, now()),
      updated_at = now()
    where id = current_milestone_state_id;
  else
    insert into public.person_journey_milestones (
      person_journey_id,
      milestone_id,
      status,
      started_at,
      updated_at
    ) values (
      target_person_journey_id,
      target_milestone_id,
      'in_progress',
      now(),
      now()
    );
  end if;

  update public.person_journeys
  set
    status = 'active',
    current_milestone_id = target_milestone_id,
    updated_at = now()
  where id = target_person_journey_id;

  select count(*) into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and coalesce(jm.is_required, true) = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    total_milestones_count := 1;
  end if;

  select count(*) into completed_milestones_count
  from public.person_journey_milestones pjm
  join public.journey_milestones jm on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.status = 'completed'
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and coalesce(jm.is_required, true) = true;

  resolved_progress_percent := least(100, round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2));

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    current_milestone_name,
    'in_progress'::text,
    resolved_progress_percent;
end;
$$;

CREATE OR REPLACE FUNCTION public.complete_journey_milestone(
  target_person_journey_id uuid,
  target_milestone_id uuid
)
RETURNS TABLE(
  person_journey_id uuid,
  person_id uuid,
  church_id uuid,
  completed_milestone_id uuid,
  completed_milestone_name text,
  next_milestone_id uuid,
  next_milestone_name text,
  progress_percent numeric,
  journey_completed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_model_id uuid;
  resolved_journey_status text;
  resolved_current_milestone_id uuid;

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;
  current_milestone_key text;
  current_completion_type text;
  current_milestone_position integer;

  resolved_next_milestone_id uuid;
  resolved_next_milestone_name text;
  resolved_actor_person_id uuid;
  resolved_event_type_id uuid;

  open_next_steps_count integer;
  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
  resolved_journey_completed boolean := false;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para concluir uma etapa.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id,
    pj.status,
    pj.current_milestone_id
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id,
    resolved_journey_status,
    resolved_current_milestone_id
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para concluir esta etapa.';
  end if;

  if resolved_journey_status not in ('active', 'not_started', 'in_progress') then
    raise exception 'Somente uma jornada ativa pode avançar de etapa.';
  end if;

  select
    jm.display_name,
    jm.position,
    jm.internal_key,
    jm.completion_type
  into
    current_milestone_name,
    current_milestone_position,
    current_milestone_key,
    current_completion_type
  from public.journey_milestones jm
  where jm.id = target_milestone_id
    and (resolved_journey_model_id is null or jm.journey_model_id = resolved_journey_model_id)
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  -- REGRA P0: Bloqueio estrito no servidor para conclusão manual do Teste de Dons / Descoberta do Chamado
  if lower(replace(replace(coalesce(current_milestone_key, ''), '-', '_'), ' ', '_')) in (
       'spiritual_gifts_test', 'spiritual_gifts', 'gifts_test',
       'descobrir_dons', 'descoberta_de_dons', 'descoberta_dons',
       'teste_de_dons', 'teste_dons', 'dons', 'dons_espirituais', 'dons_ministeriais',
       'calling_discovery', 'descoberta_do_chamado', 'descoberta_chamado', 'descobrir_chamado', 'chamado'
     )
     or lower(coalesce(current_completion_type, 'manual')) in ('spiritual_gifts_test', 'gifts_test')
     or translate(lower(coalesce(current_milestone_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
        ~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)' then
    raise exception 'Esta etapa é concluída automaticamente quando o membro finaliza o Teste de Dons Espirituais. O marco Teste de Dons NÃO pode ser concluído manualmente.';
  end if;

  select pjm.id, pjm.status
  into current_milestone_state_id, current_milestone_status
  from public.person_journey_milestones pjm
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update;

  if found and current_milestone_status = 'completed' then
    raise exception 'Esta etapa já foi concluída anteriormente.';
  end if;

  if coalesce(current_milestone_status, 'pending') <> 'in_progress'
     and resolved_current_milestone_id is distinct from target_milestone_id then
    raise exception 'Somente uma etapa em andamento pode ser concluída.';
  end if;

  -- Valida apenas ações abertas vinculadas especificamente a esta etapa
  select count(*)
  into open_next_steps_count
  from public.next_steps ns
  where ns.church_id = resolved_church_id
    and ns.person_id = resolved_person_id
    and (
      ns.milestone_id = target_milestone_id
      or (ns.milestone_id is null and ns.action_key = current_milestone_key)
    )
    and ns.status in ('pending', 'in_progress');

  if open_next_steps_count > 0 then
    raise exception 'Conclua ou cancele a ação aberta antes de concluir a etapa.';
  end if;

  select p.id
  into resolved_actor_person_id
  from public.church_memberships cm
  join public.people p on p.id = cm.person_id and p.church_id = resolved_church_id
  where cm.auth_user_id = current_auth_user_id
    and cm.church_id = resolved_church_id
    and cm.status = 'active'
  limit 1;

  if current_milestone_state_id is not null then
    update public.person_journey_milestones
    set
      status = 'completed',
      started_at = coalesce(started_at, now()),
      completed_at = now(),
      completion_source = 'manual',
      completed_by = resolved_actor_person_id,
      updated_at = now()
    where id = current_milestone_state_id;
  else
    insert into public.person_journey_milestones (
      person_journey_id,
      milestone_id,
      status,
      started_at,
      completed_at,
      completion_source,
      completed_by,
      updated_at
    ) values (
      target_person_journey_id,
      target_milestone_id,
      'completed',
      now(),
      now(),
      'manual',
      resolved_actor_person_id,
      now()
    );
  end if;

  -- Preserva outra etapa manual que já esteja in_progress ou seleciona a próxima etapa manual pendente (pulando Teste de Dons)
  select jm.id, jm.display_name
  into resolved_next_milestone_id, resolved_next_milestone_name
  from public.person_journey_milestones pjm
  join public.journey_milestones jm on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.status = 'in_progress'
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and lower(replace(replace(coalesce(jm.internal_key, ''), '-', '_'), ' ', '_')) not in (
      'spiritual_gifts_test', 'spiritual_gifts', 'gifts_test',
      'descobrir_dons', 'descoberta_de_dons', 'descoberta_dons',
      'teste_de_dons', 'teste_dons', 'dons', 'dons_espirituais', 'dons_ministeriais',
      'calling_discovery', 'descoberta_do_chamado', 'descoberta_chamado', 'descobrir_chamado', 'chamado'
    )
    and lower(coalesce(jm.completion_type, 'manual')) not in ('spiritual_gifts_test', 'gifts_test')
    and translate(lower(coalesce(jm.display_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
        !~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)'
  order by jm.position asc
  limit 1;

  if resolved_next_milestone_id is null then
    select jm.id, jm.display_name
    into resolved_next_milestone_id, resolved_next_milestone_name
    from public.journey_milestones jm
    left join public.person_journey_milestones pjm
      on pjm.person_journey_id = target_person_journey_id
     and pjm.milestone_id = jm.id
    where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and coalesce(pjm.status, 'pending') <> 'completed'
      and jm.internal_key not in ('spiritual_gifts_test', 'spiritual_gifts', 'descobrir_dons')
      and coalesce(jm.completion_type, 'manual') not in ('spiritual_gifts_test', 'gifts_test')
    order by (jm.position > coalesce(current_milestone_position, 0)) desc, jm.position asc
    limit 1;

    if resolved_next_milestone_id is not null then
      update public.person_journey_milestones
      set
        status = 'in_progress',
        started_at = coalesce(started_at, now()),
        updated_at = now()
      where public.person_journey_milestones.person_journey_id = target_person_journey_id
        and public.person_journey_milestones.milestone_id = resolved_next_milestone_id
        and status = 'pending';

      if not found and not exists (
        select 1 from public.person_journey_milestones
        where public.person_journey_milestones.person_journey_id = target_person_journey_id
          and public.person_journey_milestones.milestone_id = resolved_next_milestone_id
      ) then
        insert into public.person_journey_milestones (
          person_journey_id,
          milestone_id,
          status,
          started_at,
          updated_at
        ) values (
          target_person_journey_id,
          resolved_next_milestone_id,
          'in_progress',
          now(),
          now()
        );
      end if;
    end if;
  end if;

  select count(*)
  into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and coalesce(jm.is_required, true) = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    resolved_progress_percent := 0;
  else
    select count(*)
    into completed_milestones_count
    from public.person_journey_milestones pjm
    join public.journey_milestones jm on jm.id = pjm.milestone_id
    where pjm.person_journey_id = target_person_journey_id
      and pjm.status = 'completed'
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and coalesce(jm.is_required, true) = true;

    resolved_progress_percent := least(100, round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2));
    resolved_journey_completed := completed_milestones_count >= total_milestones_count;
  end if;

  if resolved_journey_completed then
    resolved_next_milestone_id := null;
    resolved_next_milestone_name := null;
    update public.person_journeys
    set
      status = 'completed',
      completed_at = now(),
      current_milestone_id = null,
      progress_percent = 100,
      last_progress_at = now(),
      updated_at = now()
    where id = target_person_journey_id;
  else
    update public.person_journeys
    set
      status = 'active',
      completed_at = null,
      current_milestone_id = resolved_next_milestone_id,
      progress_percent = resolved_progress_percent,
      last_progress_at = now(),
      updated_at = now()
    where id = target_person_journey_id;
  end if;

  select jet.id into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_milestone_completed'
    and jet.is_active = true
    and (jet.church_id is null or jet.church_id = resolved_church_id)
  order by jet.church_id nulls first
  limit 1;

  if resolved_event_type_id is null then
    insert into public.journey_event_types (
      church_id,
      internal_key,
      display_name,
      description,
      category,
      is_system,
      is_active
    ) values (
      null,
      'journey_milestone_completed',
      'Etapa da Jornada Concluída',
      'Etapa ministerial concluída pela liderança.',
      'journey',
      true,
      true
    )
    returning id into resolved_event_type_id;
  end if;

  if resolved_event_type_id is not null then
    insert into public.journey_events (
      church_id,
      person_id,
      person_journey_id,
      event_type_id,
      title,
      description,
      created_by_person_id,
      metadata,
      occurred_at,
      origin,
      visibility,
      status
    ) values (
      resolved_church_id,
      resolved_person_id,
      target_person_journey_id,
      resolved_event_type_id,
      'Etapa concluída: ' || current_milestone_name,
      'Etapa ministerial concluída pela liderança.',
      resolved_actor_person_id,
      jsonb_build_object(
        'completed_milestone_id', target_milestone_id,
        'completed_milestone_name', current_milestone_name,
        'next_milestone_id', resolved_next_milestone_id,
        'next_milestone_name', resolved_next_milestone_name,
        'progress_percent', resolved_progress_percent,
        'journey_completed', resolved_journey_completed,
        'completed_by_auth_user_id', current_auth_user_id
      ),
      now(),
      'manual',
      'person',
      'valid'
    );
  end if;

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    current_milestone_name,
    resolved_next_milestone_id,
    resolved_next_milestone_name,
    resolved_progress_percent,
    resolved_journey_completed;
end;
$$;

CREATE OR REPLACE FUNCTION public.apply_journey_model_template(
  p_church_id UUID,
  p_template_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
  v_term TEXT;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator']) THEN
    RAISE EXCEPTION 'Apenas Proprietários e Administradores podem aplicar templates à jornada da igreja.' USING ERRCODE = 'MC403';
  END IF;

  IF p_template_key NOT IN ('padrao_nacional', 'paz_church', 'quadrangular') THEN
    RAISE EXCEPTION 'Template inválido: "%". Opções: padrao_nacional, paz_church, quadrangular.', p_template_key USING ERRCODE = 'MC400';
  END IF;

  SELECT coalesce(nullif(trim(small_group_term), ''), 'Pequeno Grupo')
  INTO v_term
  FROM public.churches
  WHERE id = p_church_id;

  IF p_template_key = 'padrao_nacional' AND lower(coalesce(v_term, '')) = 'life' THEN
    v_term := 'Pequeno Grupo';
  END IF;

  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id AND status = 'active'
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF v_model_id IS NOT NULL THEN
      UPDATE public.journey_models
      SET is_default = true,
          status = 'active',
          updated_at = now()
      WHERE id = v_model_id;
    END IF;
  END IF;

  IF v_model_id IS NULL THEN
    INSERT INTO public.journey_models (
      church_id,
      name,
      description,
      is_default,
      status,
      version
    ) VALUES (
      p_church_id,
      'Jornada Meu Chamado',
      'Modelo oficial de desenvolvimento ministerial da igreja.',
      true,
      'active',
      1
    )
    RETURNING id, version INTO v_model_id, v_model_version;
  END IF;

  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  IF p_template_key = 'padrao_nacional' THEN
    UPDATE public.churches SET small_group_term = v_term WHERE id = p_church_id;
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'primeira_visita', 'Primeira Visita', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'novo_convertido', 'Decisão por Jesus', 2, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'integrado_life', 'Integração em ' || v_term, 3, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'discipulado', 'Discipulado Inicial', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'batismo', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'membro_oficial', 'Membro Oficial', 6, true, 'award', '#7C3AED', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descoberta de Dons', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'voluntario', 'Voluntariado Ministerial', 8, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'escola_lideres', 'Escola de Líderes', 9, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lider_life', 'Liderança de ' || v_term, 10, false, 'crown', '#EA580C', 'manual');

    UPDATE public.journey_models SET name = 'Jornada Meu Chamado', version = version + 1, updated_at = now() WHERE id = v_model_id;

  ELSIF p_template_key = 'paz_church' THEN
    UPDATE public.churches SET small_group_term = 'Life' WHERE id = p_church_id;
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante_culto', 'Visitante no Culto', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'participante_life', 'Participante de Life', 2, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'decisao_cristo', 'Decisão por Cristo', 3, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'encontro_com_deus', 'Encontro com Deus', 4, true, 'sun', '#EA580C', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'escola_vida', 'Escola da Vida', 6, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'descobrir_dons', 'Teste de Dons Ministeriais', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'lider_treinamento', 'Líder em Treinamento', 8, true, 'shield-check', '#7C3AED', 'manual'),
      (v_model_id, 'lider_life_ativo', 'Líder de Life Ativo', 9, false, 'crown', '#059669', 'manual');

    UPDATE public.journey_models SET name = 'Jornada Paz Church', version = version + 1, updated_at = now() WHERE id = v_model_id;

  ELSIF p_template_key = 'quadrangular' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante', 'Visitante', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'salvacao', 'Jesus Salva (Decisão)', 2, true, 'cross', '#DC2626', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 3, true, 'droplet', '#2563EB', 'manual'),
      (v_model_id, 'discipulado_crescimento', 'Discipulado de Crescimento', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'comunhao_pg', 'Comunhão no Grupo Missionário', 5, true, 'users', '#0D9488', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descobrir Dons Espirituais', 6, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'servico_cristao', 'Serviço Cristão', 7, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'instituto_teologico', 'ITQ / Formação de Líderes', 8, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lideranca_ativa', 'Liderança de Grupo / Departamento', 9, false, 'crown', '#EA580C', 'manual');

    UPDATE public.journey_models SET name = 'Jornada Quadrangular', version = version + 1, updated_at = now() WHERE id = v_model_id;
  END IF;

  IF to_regprocedure('public.recalculate_church_journeys_progress(uuid,uuid)') IS NOT NULL THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'template_applied', p_template_key,
    'model_id', v_model_id,
    'new_version', v_model_version + 1
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_church_journey_milestone(
  p_church_id UUID,
  p_display_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT true,
  p_position INTEGER DEFAULT NULL,
  p_internal_key TEXT DEFAULT NULL,
  p_icon_name TEXT DEFAULT 'check-circle',
  p_color_hex TEXT DEFAULT '#0D9488',
  p_completion_type TEXT DEFAULT 'manual',
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
  v_clean_name TEXT;
  v_completion_type TEXT;
  v_final_key TEXT;
  v_max_position INTEGER;
  v_final_position INTEGER;
  v_offset INTEGER;
  v_new_milestone_id UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para adicionar etapas nesta igreja.' USING ERRCODE = 'MC403';
  END IF;

  v_clean_name := trim(p_display_name);
  IF v_clean_name IS NULL OR length(v_clean_name) < 2 OR length(v_clean_name) > 100 THEN
    RAISE EXCEPTION 'O nome da etapa deve ter entre 2 e 100 caracteres.' USING ERRCODE = 'MC400';
  END IF;

  v_completion_type := CASE
    WHEN lower(trim(coalesce(p_completion_type, 'manual'))) IN ('gifts_test', 'spiritual_gifts_test')
      THEN 'spiritual_gifts_test'
    ELSE lower(trim(coalesce(p_completion_type, 'manual')))
  END;

  IF v_completion_type NOT IN ('manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance') THEN
    RAISE EXCEPTION 'Tipo de conclusão inválido: "%".', p_completion_type USING ERRCODE = 'MC400';
  END IF;

  -- Localizar ou provisionar automaticamente o modelo ativo da igreja (FOR UPDATE)
  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id AND status = 'active'
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF v_model_id IS NOT NULL THEN
      UPDATE public.journey_models
      SET is_default = true,
          status = 'active',
          updated_at = now()
      WHERE id = v_model_id;
    END IF;
  END IF;

  IF v_model_id IS NULL THEN
    INSERT INTO public.journey_models (
      church_id,
      name,
      description,
      is_default,
      status,
      version
    ) VALUES (
      p_church_id,
      'Jornada Meu Chamado',
      'Modelo oficial de desenvolvimento ministerial da igreja.',
      true,
      'active',
      1
    )
    RETURNING id, version INTO v_model_id, v_model_version;
  END IF;

  -- Gerar ou validar internal_key
  IF p_internal_key IS NOT NULL AND trim(p_internal_key) <> '' THEN
    v_final_key := lower(regexp_replace(trim(p_internal_key), '[^a-zA-Z0-9_]', '_', 'g'));
  ELSE
    v_final_key := lower(regexp_replace(v_clean_name, '[^a-zA-Z0-9_]', '_', 'g'));
    v_final_key := regexp_replace(v_final_key, '_+', '_', 'g');
    v_final_key := trim(BOTH '_' FROM v_final_key);
    IF length(v_final_key) < 2 THEN
      v_final_key := 'etapa_' || substr(gen_random_uuid()::text, 1, 8);
    END IF;
  END IF;

  -- Validar unicidade de internal_key entre etapas ativas
  IF EXISTS (
    SELECT 1 FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND internal_key = v_final_key
      AND coalesce(is_archived, false) = false
  ) THEN
    IF p_internal_key IS NOT NULL AND trim(p_internal_key) <> '' THEN
      RAISE EXCEPTION 'Já existe uma etapa ativa com a chave identificadora "%".', v_final_key USING ERRCODE = 'MC409';
    ELSE
      v_final_key := v_final_key || '_' || substr(gen_random_uuid()::text, 1, 6);
    END IF;
  END IF;

  -- REGRA P0: Impedir duplicidade de etapa de Teste de Dons ativa
  IF v_completion_type = 'spiritual_gifts_test' OR v_final_key IN ('spiritual_gifts_test', 'spiritual_gifts') THEN
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND (
          completion_type = 'spiritual_gifts_test'
          OR internal_key IN ('spiritual_gifts_test', 'spiritual_gifts')
        )
        AND coalesce(is_archived, false) = false
    ) THEN
      RAISE EXCEPTION 'A jornada já possui uma etapa ativa vinculada ao Teste de Dons.' USING ERRCODE = 'MC400';
    END IF;
  END IF;

  -- Definir posição ordinal segura
  SELECT coalesce(max(position), 0) INTO v_max_position
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND coalesce(is_archived, false) = false;

  IF p_position IS NULL OR p_position > (v_max_position + 1) THEN
    v_final_position := v_max_position + 1;
  ELSIF p_position < 1 THEN
    v_final_position := 1;
  ELSE
    v_final_position := p_position;
  END IF;

  IF v_final_position <= v_max_position THEN
    SELECT coalesce(max(position), 0) + 10000 INTO v_offset
    FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND coalesce(is_archived, false) = false;

    UPDATE public.journey_milestones
    SET position = position + v_offset
    WHERE journey_model_id = v_model_id
      AND coalesce(is_archived, false) = false;

    WITH ordered AS (
      SELECT id,
             CASE
               WHEN (position - v_offset) < v_final_position THEN (position - v_offset)
               ELSE (position - v_offset) + 1
             END AS new_pos
      FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND coalesce(is_archived, false) = false
    )
    UPDATE public.journey_milestones jm
    SET position = o.new_pos,
        updated_at = now()
    FROM ordered o
    WHERE jm.id = o.id;
  END IF;

  INSERT INTO public.journey_milestones (
    journey_model_id,
    internal_key,
    display_name,
    description,
    position,
    is_required,
    is_active,
    is_archived,
    is_custom,
    completion_type,
    estimated_days,
    icon_name,
    color_hex,
    created_at,
    updated_at
  ) VALUES (
    v_model_id,
    v_final_key,
    v_clean_name,
    trim(p_description),
    v_final_position,
    coalesce(p_is_required, true),
    true,
    false,
    (v_completion_type <> 'spiritual_gifts_test'),
    v_completion_type,
    p_estimated_days,
    coalesce(p_icon_name, 'check-circle'),
    coalesce(p_color_hex, '#0D9488'),
    now(),
    now()
  )
  RETURNING id INTO v_new_milestone_id;

  -- Recompactação atômica inline 1..N (sem depender de RPC externa)
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND coalesce(is_archived, false) = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = v_model_id
    AND coalesce(is_archived, false) = false;

  WITH ordered AS (
    SELECT id, row_number() OVER (ORDER BY position ASC, created_at ASC) AS new_pos
    FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND coalesce(is_archived, false) = false
  )
  UPDATE public.journey_milestones jm
  SET position = o.new_pos,
      updated_at = now()
  FROM ordered o
  WHERE jm.id = o.id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  IF coalesce(p_is_required, true)
     AND to_regprocedure('public.recalculate_church_journeys_progress(uuid,uuid)') IS NOT NULL THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', v_new_milestone_id,
    'model_id', v_model_id,
    'internal_key', v_final_key,
    'position', v_final_position,
    'version', v_model_version + 1
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_journey_milestone(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.start_journey_milestone(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.start_journey_milestone(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.complete_journey_milestone(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.complete_journey_milestone(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.complete_journey_milestone(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.apply_journey_model_template(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_journey_model_template(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.apply_journey_model_template(UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_next_step_with_optional_milestone(
  target_next_step_id uuid,
  target_person_journey_id uuid DEFAULT NULL,
  target_milestone_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_ns_result record;
  v_mj_result record;
  v_final_result jsonb;
  v_next_step record;
  v_person_journey record;
  v_milestone_state record;
BEGIN
  IF (target_person_journey_id IS NOT NULL AND target_milestone_id IS NULL) OR
     (target_person_journey_id IS NULL AND target_milestone_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Parâmetros de jornada incompletos. Forneça ambos person_journey_id e milestone_id, ou nenhum deles.';
  END IF;

  IF target_person_journey_id IS NOT NULL AND target_milestone_id IS NOT NULL THEN
    SELECT * INTO v_next_step FROM public.next_steps WHERE id = target_next_step_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Próximo passo não encontrado ou acesso negado.';
    END IF;

    IF v_next_step.person_journey_id IS NOT NULL AND v_next_step.person_journey_id <> target_person_journey_id THEN
      RAISE EXCEPTION 'Próximo passo vinculado a outra jornada.';
    END IF;

    IF v_next_step.milestone_id IS NOT NULL AND v_next_step.milestone_id <> target_milestone_id THEN
      RAISE EXCEPTION 'Próximo passo vinculado a outra etapa.';
    END IF;

    SELECT * INTO v_person_journey FROM public.person_journeys WHERE id = target_person_journey_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Jornada não encontrada ou acesso negado.';
    END IF;

    IF v_next_step.person_id <> v_person_journey.person_id THEN
      RAISE EXCEPTION 'O próximo passo pertence a uma pessoa diferente da jornada.';
    END IF;

    IF v_next_step.church_id <> v_person_journey.church_id THEN
      RAISE EXCEPTION 'O próximo passo pertence a uma igreja diferente da jornada.';
    END IF;

    SELECT * INTO v_milestone_state
    FROM public.person_journey_milestones
    WHERE person_journey_id = target_person_journey_id AND milestone_id = target_milestone_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Estado da etapa não encontrado para esta jornada.';
    END IF;

    IF coalesce(v_milestone_state.status, 'pending') <> 'in_progress'
       AND v_person_journey.current_milestone_id IS DISTINCT FROM target_milestone_id THEN
      RAISE EXCEPTION 'A etapa precisa estar em andamento (in_progress) para ser concluída simultaneamente com a ação.';
    END IF;
  END IF;

  SELECT * INTO v_ns_result
  FROM public.change_next_step_status(
    target_next_step_id,
    'completed',
    NULL
  );

  v_final_result := pg_catalog.jsonb_build_object(
    'next_step_id', v_ns_result.next_step_id,
    'person_id', v_ns_result.person_id,
    'previous_status', v_ns_result.previous_status,
    'new_status', v_ns_result.new_status
  );

  IF target_person_journey_id IS NOT NULL AND target_milestone_id IS NOT NULL THEN
    SELECT * INTO v_mj_result
    FROM public.complete_journey_milestone(
      target_person_journey_id,
      target_milestone_id
    );

    v_final_result := v_final_result || pg_catalog.jsonb_build_object(
      'person_journey_id', v_mj_result.person_journey_id,
      'completed_milestone_id', v_mj_result.completed_milestone_id,
      'completed_milestone_name', v_mj_result.completed_milestone_name,
      'next_milestone_id', v_mj_result.next_milestone_id,
      'next_milestone_name', v_mj_result.next_milestone_name,
      'progress_percent', v_mj_result.progress_percent,
      'journey_completed', v_mj_result.journey_completed
    );
  END IF;

  RETURN v_final_result;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
