-- ==============================================================================
-- PACOTE 75.22 — CONCLUSÃO AUTOMÁTICA E EXCLUSIVA DO MARCO TESTE DE DONS
-- Arquivo: supabase/proposed_rpc/202610270004_auto_complete_gifts_milestone_on_finish.sql
-- Objetivo: Garantir que a conclusão do marco spiritual_gifts_test aconteça
--           EXCLUSIVAMENTE a partir da finalização comprovada do Teste de Dons,
--           exigindo questionário oficial integralmente respondido (90 respostas válidas),
--           identidade autenticada autorizada, resultado calculado (18 pontuações),
--           participante registrado com completed_at, vinculando o resultado real
--           sem aceitar dados simulados e registrando auditoria imutável.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION "public"."sync_spiritual_gifts_journey_milestone"(
  "target_person_id" "uuid",
  "target_church_id" "uuid",
  "target_result_id" "uuid" DEFAULT NULL::"uuid"
)
RETURNS TABLE(
  "success" boolean,
  "milestone_id" "uuid",
  "status" "text",
  "progress_percent" numeric,
  "message" "text"
)
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  is_trusted_service boolean := false;

  active_journey_id uuid;
  active_journey_model_id uuid;
  active_current_milestone_id uuid;
  gifts_milestone_rec record;
  first_gifts_milestone_id uuid;
  completed_gifts_ids uuid[] := array[]::uuid[];
  gifts_milestone_state_id uuid;
  current_state_status text;

  verified_result_id uuid;
  verified_completed_at timestamptz;
  resolved_event_type_id uuid;
  resolved_next_milestone_id uuid;

  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
  resolved_journey_completed boolean := false;
begin
  -- 1. Identidade autenticada ou execução confiável via service_role (fluxo oficial /api/public-test/finish)
  current_auth_user_id := auth.uid();
  is_trusted_service := (
    coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    or current_user in ('service_role', 'postgres', 'supabase_admin')
  );

  if current_auth_user_id is null and not is_trusted_service then
    raise exception 'É necessário estar autenticado para sincronizar o marco de dons.';
  end if;

  if not is_trusted_service and not (
    exists (
      select 1
      from public.church_memberships cm
      where cm.auth_user_id = current_auth_user_id
        and cm.church_id = target_church_id
        and cm.person_id = target_person_id
        and cm.status = 'active'
    )
    or public.has_church_role(
      target_church_id,
      array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
    )
  ) then
    raise exception 'Você não possui permissão para sincronizar o marco de dons desta pessoa.';
  end if;

  -- 2. Validar que existe questionário oficial integralmente concluído com evidência real
  -- Exige: participante com completed_at, 90 respostas válidas (0-3), 18 scores válidos (0-100) e 18 top_gifts
  if target_result_id is not null then
    select r.id, coalesce(part.completed_at, r.created_at)
    into verified_result_id, verified_completed_at
    from public.results r
    join public.participants part on part.id = r.participant_id
    where r.id = target_result_id
      and r.person_id = target_person_id
      and r.church_id = target_church_id
      and part.person_id = target_person_id
      and part.church_id = target_church_id
      and part.completed_at is not null
      and r.answers is not null
      and jsonb_typeof(r.answers) = 'object'
      and (select count(*) from jsonb_object_keys(r.answers)) = 90
      and not exists (select 1 from jsonb_each_text(r.answers) where value !~ '^[0-3]$')
      and r.scores is not null
      and jsonb_typeof(r.scores) = 'object'
      and (select count(*) from jsonb_object_keys(r.scores)) = 18
      and not exists (select 1 from jsonb_each_text(r.scores) where value !~ '^(100|[0-9]{1,2})$')
      and r.top_gifts is not null
      and jsonb_typeof(r.top_gifts) = 'array'
      and jsonb_array_length(r.top_gifts) = 18;
  else
    select r.id, coalesce(part.completed_at, r.created_at)
    into verified_result_id, verified_completed_at
    from public.results r
    join public.participants part on part.id = r.participant_id
    where r.person_id = target_person_id
      and r.church_id = target_church_id
      and part.person_id = target_person_id
      and part.church_id = target_church_id
      and part.completed_at is not null
      and r.answers is not null
      and jsonb_typeof(r.answers) = 'object'
      and (select count(*) from jsonb_object_keys(r.answers)) = 90
      and not exists (select 1 from jsonb_each_text(r.answers) where value !~ '^[0-3]$')
      and r.scores is not null
      and jsonb_typeof(r.scores) = 'object'
      and (select count(*) from jsonb_object_keys(r.scores)) = 18
      and not exists (select 1 from jsonb_each_text(r.scores) where value !~ '^(100|[0-9]{1,2})$')
      and r.top_gifts is not null
      and jsonb_typeof(r.top_gifts) = 'array'
      and jsonb_array_length(r.top_gifts) = 18
    order by r.created_at desc
    limit 1;
  end if;

  if verified_result_id is null then
    return query
    select false, null::uuid, 'not_found'::text, 0::numeric, 'Nenhum resultado legítimo com questionário oficial integralmente respondido (90 respostas válidas) foi localizado para esta pessoa.'::text;
    return;
  end if;

  -- 3. Localizar e travar a Jornada da pessoa
  select
    pj.id,
    pj.journey_model_id,
    pj.current_milestone_id
  into
    active_journey_id,
    active_journey_model_id,
    active_current_milestone_id
  from public.person_journeys pj
  where pj.person_id = target_person_id
    and pj.church_id = target_church_id
    and pj.status in ('not_started', 'active', 'paused')
  order by
    case when pj.status = 'active' then 0 else 1 end,
    pj.updated_at desc
  limit 1
  for update;

  if active_journey_id is null then
    return query
    select true, null::uuid, 'saved_without_journey'::text, 0::numeric, 'Resultado validado e comprovado. A pessoa ainda não possui jornada iniciada.'::text;
    return;
  end if;

  -- 4 & 5. Localizar e concluir todos os marcos vinculados ao Teste de Dons / Descoberta do Chamado
  for gifts_milestone_rec in
    select jm.id, jm.display_name
    from public.journey_milestones jm
    where jm.journey_model_id = active_journey_model_id
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and (
        lower(replace(replace(coalesce(jm.internal_key, ''), '-', '_'), ' ', '_')) in (
          'spiritual_gifts_test',
          'spiritual_gifts',
          'gifts_test',
          'descobrir_dons',
          'descoberta_de_dons',
          'descoberta_dons',
          'teste_de_dons',
          'teste_dons',
          'dons',
          'dons_espirituais',
          'dons_ministeriais',
          'calling_discovery',
          'descoberta_do_chamado',
          'descoberta_chamado',
          'descobrir_chamado',
          'chamado'
        )
        or lower(coalesce(jm.completion_type, 'manual')) in ('spiritual_gifts_test', 'gifts_test')
        or translate(lower(coalesce(jm.display_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
          ~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)'
      )
    order by jm.position asc
  loop
    if first_gifts_milestone_id is null then
      first_gifts_milestone_id := gifts_milestone_rec.id;
    end if;
    completed_gifts_ids := array_append(completed_gifts_ids, gifts_milestone_rec.id);

    gifts_milestone_state_id := null;
    current_state_status := null;

    -- Nota: completion_source = 'module' respeita a check constraint person_journey_milestones_completion_source_check
    select pjm.id, pjm.status
    into gifts_milestone_state_id, current_state_status
    from public.person_journey_milestones pjm
    where pjm.person_journey_id = active_journey_id
      and pjm.milestone_id = gifts_milestone_rec.id
    for update of pjm;

    if gifts_milestone_state_id is null then
      insert into public.person_journey_milestones (
        person_journey_id,
        milestone_id,
        status,
        started_at,
        completed_at,
        completion_source,
        notes,
        metadata
      )
      values (
        active_journey_id,
        gifts_milestone_rec.id,
        'completed',
        coalesce(verified_completed_at, now()),
        coalesce(verified_completed_at, now()),
        'module',
        'Concluído automaticamente pelo fluxo oficial do Teste de Dons Espirituais.',
        jsonb_build_object(
          'source', 'sync_spiritual_gifts_journey_milestone',
          'auto_completed', true,
          'result_id', verified_result_id,
          'completed_at', verified_completed_at
        )
      )
      returning person_journey_milestones.id, person_journey_milestones.status into gifts_milestone_state_id, current_state_status;
    else
      update public.person_journey_milestones
      set
        status = 'completed',
        started_at = coalesce(started_at, verified_completed_at, now()),
        completed_at = coalesce(completed_at, verified_completed_at, now()),
        completion_source = 'module',
        notes = case
          when notes is null or notes = '' then 'Concluído automaticamente pelo Teste de Dons Espirituais.'
          when position('Teste de Dons' in notes) > 0 then notes
          else notes || ' [Concluído automaticamente pelo Teste de Dons Espirituais]'
        end,
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'auto_completed', true,
          'result_id', verified_result_id,
          'completed_at', verified_completed_at
        ),
        updated_at = now()
      where id = gifts_milestone_state_id;
    end if;
  end loop;

  if first_gifts_milestone_id is null then
    return query
    select true, null::uuid, 'no_gifts_milestone_in_model'::text, 0::numeric, 'O modelo desta igreja não inclui a etapa de Teste de Dons.'::text;
    return;
  end if;

  -- 6. Recalcular total e progresso fidedigno (apenas marcos ativos, não arquivados e obrigatórios)
  select count(*)
  into total_milestones_count
  from public.journey_milestones jm
  where jm.journey_model_id = active_journey_model_id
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
    where pjm.person_journey_id = active_journey_id
      and pjm.status = 'completed'
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and coalesce(jm.is_required, true) = true;

    resolved_progress_percent := least(100, round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2));
    resolved_journey_completed := completed_milestones_count >= total_milestones_count;
  end if;

  resolved_next_milestone_id := active_current_milestone_id;
  if resolved_journey_completed then
    resolved_next_milestone_id := null;
  elsif resolved_next_milestone_id is null or resolved_next_milestone_id = any(completed_gifts_ids) then
    select jm.id
    into resolved_next_milestone_id
    from public.journey_milestones jm
    left join public.person_journey_milestones pjm
      on pjm.person_journey_id = active_journey_id
     and pjm.milestone_id = jm.id
    where jm.journey_model_id = active_journey_model_id
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and coalesce(pjm.status, 'pending') <> 'completed'
      and not (
        lower(replace(replace(coalesce(jm.internal_key, ''), '-', '_'), ' ', '_')) in (
          'spiritual_gifts_test',
          'spiritual_gifts',
          'gifts_test',
          'descobrir_dons',
          'descoberta_de_dons',
          'descoberta_dons',
          'teste_de_dons',
          'teste_dons',
          'dons',
          'dons_espirituais',
          'dons_ministeriais',
          'calling_discovery',
          'descoberta_do_chamado',
          'descoberta_chamado',
          'descobrir_chamado',
          'chamado'
        )
        or lower(coalesce(jm.completion_type, 'manual')) in ('spiritual_gifts_test', 'gifts_test')
        or translate(lower(coalesce(jm.display_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
          ~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)'
      )
    order by case when pjm.status = 'in_progress' then 0 else 1 end, jm.position asc
    limit 1;
  end if;

  update public.person_journeys
  set
    status = case when resolved_journey_completed then 'completed' else 'active' end,
    started_at = coalesce(started_at, verified_completed_at, now()),
    completed_at = case when resolved_journey_completed then now() else null end,
    current_milestone_id = resolved_next_milestone_id,
    progress_percent = resolved_progress_percent,
    last_progress_at = now(),
    updated_at = now()
  where id = active_journey_id;

  -- 7. Registrar evento de timeline imutável
  select jet.id
  into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_milestone_completed'
    and (jet.church_id is null or jet.church_id = target_church_id)
  order by case when jet.church_id = target_church_id then 0 else 1 end, jet.created_at
  limit 1;

  if resolved_event_type_id is null then
    select jet.id into resolved_event_type_id
    from public.journey_event_types jet
    where jet.is_active = true
    limit 1;
  end if;

  if resolved_event_type_id is not null then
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
      target_church_id,
      target_person_id,
      active_journey_id,
      resolved_event_type_id,
      'Teste de Dons concluído',
      'Conclusão comprovada pelo questionário oficial (90 respostas persistidas).',
      coalesce(verified_completed_at, now()),
      'assessments',
      'results',
      verified_result_id::text,
      'person',
      'valid',
      jsonb_build_object(
        'assessment', 'spiritual_gifts',
        'result_id', verified_result_id,
        'milestone_id', first_gifts_milestone_id,
        'completed_milestone_ids', to_jsonb(completed_gifts_ids),
        'completion_source', 'module'
      )
    )
    on conflict (source_table, source_record_id)
    do update set
      metadata = excluded.metadata,
      updated_at = now();
  end if;

  -- 8. Concluir automaticamente ações pastorais abertas de realização de teste de dons
  update public.next_steps ns
  set
    status = 'completed',
    completed_at = now(),
    metadata = coalesce(ns.metadata, '{}'::jsonb) || jsonb_build_object('auto_completed_by', 'spiritual_gifts_test', 'result_id', verified_result_id)
  where ns.person_id = target_person_id
    and ns.church_id = target_church_id
    and (
      ns.action_key in ('spiritual_gifts_test', 'spiritual_gifts', 'descobrir_dons', 'calling_discovery', 'descoberta_do_chamado')
      or ns.milestone_id = any(completed_gifts_ids)
    )
    and ns.status in ('pending', 'in_progress');

  return query
  select true, first_gifts_milestone_id, 'completed'::text, resolved_progress_percent, 'Marco Teste de Dons / Descoberta do Chamado concluído com sucesso a partir do teste legítimo.'::text;
end;
$$;

REVOKE ALL ON FUNCTION "public"."sync_spiritual_gifts_journey_milestone"("uuid", "uuid", "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."sync_spiritual_gifts_journey_milestone"("uuid", "uuid", "uuid") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."sync_spiritual_gifts_journey_milestone"("uuid", "uuid", "uuid") TO authenticated, service_role;

COMMIT;