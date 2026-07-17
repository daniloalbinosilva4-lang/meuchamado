-- SANITIZED SCHEMA-ONLY BASELINE. NOT A PRODUCTION MIGRATION.
-- Source: remote public schema exported 2026-07-16; no data included.
-- Internal owners and role-level default privileges were intentionally removed.




SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";




COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "public"."assign_journey_responsible"("target_person_journey_id" "uuid", "target_membership_id" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("person_journey_id" "uuid", "person_id" "uuid", "church_id" "uuid", "previous_responsible_person_id" "uuid", "responsible_person_id" "uuid", "responsible_name" "text", "assignment_cleared" boolean)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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
    raise exception
      'É necessário estar autenticado para definir o responsável.';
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
    raise exception
      'A jornada informada não foi encontrada.';
  end if;


  if not public.has_church_role(
    resolved_church_id,
    array[
      'owner',
      'administrator',
      'pastor'
    ]
  ) then
    raise exception
      'Você não possui permissão para definir o responsável.';
  end if;


  if resolved_journey_status not in (
    'not_started',
    'active',
    'paused'
  ) then
    raise exception
      'Não é possível alterar o responsável de uma jornada encerrada.';
  end if;


  if resolved_previous_person_id is not null then
    select previous_person.full_name
    into resolved_previous_name
    from public.people previous_person
    where previous_person.id =
      resolved_previous_person_id;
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
      and cm.role in (
        'owner',
        'administrator',
        'pastor',
        'leader',
        'discipler',
        'cell_leader'
      )
      and responsible.church_id =
        resolved_church_id
      and responsible.situation <> 'archived'
    limit 1;


    if resolved_new_person_id is null then
      raise exception
        'O líder selecionado não está disponível para esta igreja.';
    end if;
  else
    resolved_new_person_id := null;
    resolved_new_name := null;
    resolved_membership_role := null;
  end if;


  -- Requisições repetidas não criam novos eventos.
  if resolved_previous_person_id is not distinct from
     resolved_new_person_id then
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
    responsible_person_id =
      resolved_new_person_id,

    metadata =
      coalesce(pj_update.metadata, '{}'::jsonb)
      ||
      jsonb_build_object(
        'responsible_changed_at',
        now(),
        'responsible_changed_by_auth_user_id',
        current_auth_user_id,
        'responsible_membership_id',
        target_membership_id,
        'responsible_membership_role',
        resolved_membership_role
      ),

    updated_at = now()

  where pj_update.id =
    target_person_journey_id;


  select jet.id
  into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key =
      'journey_responsible_changed'
    and jet.is_active = true
    and (
      jet.church_id is null
      or jet.church_id = resolved_church_id
    )
  order by
    case
      when jet.church_id = resolved_church_id
      then 0
      else 1
    end,
    jet.created_at
  limit 1;


  if resolved_event_type_id is null then
    raise exception
      'O tipo de evento de responsável não está configurado.';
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
      when resolved_new_person_id is null then
        'Responsável removido da jornada'

      when resolved_previous_person_id is null then
        'Líder responsável definido'

      else
        'Líder responsável alterado'
    end,

    case
      when resolved_new_person_id is null then
        format(
          'O responsável %s foi removido da jornada.',
          coalesce(
            resolved_previous_name,
            'anterior'
          )
        )

      when resolved_previous_person_id is null then
        format(
          '%s foi definido como líder responsável pela jornada.',
          resolved_new_name
        )

      else
        format(
          'O responsável pela jornada foi alterado de %s para %s.',
          coalesce(
            resolved_previous_name,
            'Não definido'
          ),
          resolved_new_name
        )
    end,

    now(),
    'manual',
    'person_journeys',
    target_person_journey_id::text,
    'leaders',
    'valid',

    jsonb_build_object(
      'previous_responsible_person_id',
      resolved_previous_person_id,

      'previous_responsible_name',
      resolved_previous_name,

      'responsible_person_id',
      resolved_new_person_id,

      'responsible_name',
      resolved_new_name,

      'responsible_membership_id',
      target_membership_id,

      'responsible_membership_role',
      resolved_membership_role,

      'changed_by_auth_user_id',
      current_auth_user_id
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
$$;




CREATE OR REPLACE FUNCTION "public"."change_next_step_status"("target_next_step_id" "uuid", "target_status" "text", "cancel_reason" "text" DEFAULT NULL::"text") RETURNS TABLE("next_step_id" "uuid", "person_id" "uuid", "church_id" "uuid", "previous_status" "text", "new_status" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  current_auth_user_id uuid;

  resolved_person_id uuid;
  resolved_church_id uuid;
  current_status text;

  clean_cancel_reason text;
begin
  current_auth_user_id := auth.uid();

  if current_auth_user_id is null then
    raise exception
      'É necessário estar autenticado para alterar um próximo passo.';
  end if;


  select
    ns.person_id,
    ns.church_id,
    ns.status
  into
    resolved_person_id,
    resolved_church_id,
    current_status
  from public.next_steps ns
  where ns.id = target_next_step_id
  for update;


  if not found then
    raise exception
      'O próximo passo não foi encontrado.';
  end if;


  if not public.has_church_role(
    resolved_church_id,
    array[
      'owner',
      'administrator',
      'pastor'
    ]
  ) then
    raise exception
      'Você não possui permissão para alterar esta ação.';
  end if;


  if target_status not in (
    'in_progress',
    'completed',
    'cancelled'
  ) then
    raise exception
      'Situação de destino inválida.';
  end if;


  -- Requisições repetidas não criam erro nem nova alteração.
  if current_status = target_status then
    return query
    select
      target_next_step_id,
      resolved_person_id,
      resolved_church_id,
      current_status,
      current_status;

    return;
  end if;


  if current_status in (
    'completed',
    'cancelled'
  ) then
    raise exception
      'Uma ação concluída ou cancelada não pode ser alterada.';
  end if;


  if current_status = 'pending'
     and target_status not in (
       'in_progress',
       'completed',
       'cancelled'
     ) then
    raise exception
      'Transição de situação não permitida.';
  end if;


  if current_status = 'in_progress'
     and target_status not in (
       'completed',
       'cancelled'
     ) then
    raise exception
      'Transição de situação não permitida.';
  end if;


  clean_cancel_reason :=
    nullif(
      trim(coalesce(cancel_reason, '')),
      ''
    );


  if target_status = 'cancelled' then
    if clean_cancel_reason is null
       or length(clean_cancel_reason) < 5 then
      raise exception
        'Informe uma justificativa para o cancelamento.';
    end if;

    if length(clean_cancel_reason) > 1000 then
      raise exception
        'A justificativa deve possuir no máximo 1000 caracteres.';
    end if;
  end if;


  update public.next_steps
  set
    status = target_status,

    cancellation_reason = case
      when target_status = 'cancelled'
      then clean_cancel_reason
      else cancellation_reason
    end,

    updated_by_auth_user_id =
      current_auth_user_id

  where id = target_next_step_id;


  return query
  select
    target_next_step_id,
    resolved_person_id,
    resolved_church_id,
    current_status,
    target_status;
end;
$$;




CREATE OR REPLACE FUNCTION "public"."complete_journey_milestone"("target_person_journey_id" "uuid", "target_milestone_id" "uuid") RETURNS TABLE("person_journey_id" "uuid", "person_id" "uuid", "church_id" "uuid", "completed_milestone_id" "uuid", "completed_milestone_name" "text", "next_milestone_id" "uuid", "next_milestone_name" "text", "progress_percent" numeric, "journey_completed" boolean)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  current_auth_user_id uuid;

  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_model_id uuid;
  resolved_current_milestone_id uuid;
  resolved_journey_status text;

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;
  current_milestone_position integer;

  resolved_next_milestone_id uuid;
  resolved_next_milestone_name text;

  resolved_event_type_id uuid;
  created_event_id uuid;

  open_next_steps_count integer;
  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
  resolved_journey_completed boolean;
begin
  current_auth_user_id := auth.uid();

  if current_auth_user_id is null then
    raise exception
      'É necessário estar autenticado para concluir uma etapa.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id,
    pj.current_milestone_id,
    pj.status
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id,
    resolved_current_milestone_id,
    resolved_journey_status
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception
      'A jornada informada não foi encontrada.';
  end if;

  if not public.has_church_role(
    resolved_church_id,
    array[
      'owner',
      'administrator',
      'pastor'
    ]
  ) then
    raise exception
      'Você não possui permissão para concluir esta etapa.';
  end if;

  if resolved_journey_status <> 'active' then
    raise exception
      'Somente uma jornada ativa pode avançar de etapa.';
  end if;

  if resolved_current_milestone_id is distinct from target_milestone_id then
    raise exception
      'A etapa informada não é a etapa atual da jornada.';
  end if;

  select
    pjm.id,
    pjm.status,
    jm.display_name,
    jm.position
  into
    current_milestone_state_id,
    current_milestone_status,
    current_milestone_name,
    current_milestone_position
  from public.person_journey_milestones pjm
  join public.journey_milestones jm
    on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
    and jm.journey_model_id = resolved_journey_model_id
    and jm.is_active = true
  for update of pjm;

  if not found then
    raise exception
      'A etapa atual não foi encontrada na jornada da pessoa.';
  end if;

  if current_milestone_status <> 'in_progress' then
    raise exception
      'Somente uma etapa em andamento pode ser concluída.';
  end if;

  select count(*)
  into open_next_steps_count
  from public.next_steps ns
  where ns.person_id = resolved_person_id
    and ns.status in (
      'pending',
      'in_progress'
    );

  if open_next_steps_count > 0 then
    raise exception
      'Conclua ou cancele a ação aberta antes de concluir a etapa.';
  end if;

  update public.person_journey_milestones
  set
    status = 'completed',
    completed_at = now(),
    completion_source = 'manual',
    updated_at = now()
  where id = current_milestone_state_id;

  select
    jm.id,
    jm.display_name
  into
    resolved_next_milestone_id,
    resolved_next_milestone_name
  from public.journey_milestones jm
  where jm.journey_model_id = resolved_journey_model_id
    and jm.is_active = true
    and jm.position > current_milestone_position
  order by jm.position
  limit 1;

  if resolved_next_milestone_id is not null then
    update public.person_journey_milestones as next_state
    set
      status = 'in_progress',
      started_at = coalesce(next_state.started_at, now()),
      completed_at = null,
      updated_at = now()
    where next_state.person_journey_id = target_person_journey_id
      and next_state.milestone_id = resolved_next_milestone_id;

    if not found then
      insert into public.person_journey_milestones (
        person_journey_id,
        milestone_id,
        status,
        started_at
      )
      values (
        target_person_journey_id,
        resolved_next_milestone_id,
        'in_progress',
        now()
      );
    end if;
  end if;

  select count(*)
  into total_milestones_count
  from public.journey_milestones jm
  where jm.journey_model_id = resolved_journey_model_id
    and jm.is_active = true;

  select count(*)
  into completed_milestones_count
  from public.person_journey_milestones pjm
  join public.journey_milestones jm
    on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.status = 'completed'
    and jm.journey_model_id = resolved_journey_model_id
    and jm.is_active = true;

  resolved_journey_completed :=
    resolved_next_milestone_id is null;

  resolved_progress_percent := case
    when resolved_journey_completed then 100
    when total_milestones_count = 0 then 0
    else round(
      (
        completed_milestones_count::numeric /
        total_milestones_count::numeric
      ) * 100,
      2
    )
  end;

  update public.person_journeys
  set
    current_milestone_id = resolved_next_milestone_id,
    status = case
      when resolved_journey_completed then 'completed'
      else 'active'
    end,
    progress_percent = resolved_progress_percent,
    last_progress_at = now(),
    completed_at = case
      when resolved_journey_completed then now()
      else null
    end,
    updated_at = now()
  where id = target_person_journey_id;

  select jet.id
  into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_milestone_completed'
    and jet.is_active = true
    and (
      jet.church_id is null
      or jet.church_id = resolved_church_id
    )
  order by
    case
      when jet.church_id = resolved_church_id then 0
      else 1
    end,
    jet.created_at
  limit 1;

  if resolved_event_type_id is null then
    raise exception
      'O tipo de evento de conclusão de etapa não está configurado.';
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
    format(
      'Etapa concluída: %s',
      current_milestone_name
    ),
    case
      when resolved_journey_completed then
        format(
          'A etapa “%s” foi concluída e a jornada foi finalizada.',
          current_milestone_name
        )
      else
        format(
          'A etapa “%s” foi concluída e a etapa “%s” foi iniciada.',
          current_milestone_name,
          resolved_next_milestone_name
        )
    end,
    now(),
    'manual',
    'person_journey_milestones',
    current_milestone_state_id::text,
    'leaders',
    'valid',
    jsonb_build_object(
      'completed_milestone_id', target_milestone_id,
      'completed_milestone_name', current_milestone_name,
      'next_milestone_id', resolved_next_milestone_id,
      'next_milestone_name', resolved_next_milestone_name,
      'progress_percent', resolved_progress_percent,
      'journey_completed', resolved_journey_completed,
      'completed_by_auth_user_id', current_auth_user_id
    )
  )
  returning id into created_event_id;

  update public.person_journey_milestones
  set
    completion_event_id = created_event_id,
    updated_at = now()
  where id = current_milestone_state_id;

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




CREATE OR REPLACE FUNCTION "public"."complete_spiritual_gifts_assessment"("target_participant_id" "uuid", "target_access_token" "uuid", "submitted_answers" "jsonb", "submitted_scores" "jsonb", "submitted_top_gifts" "jsonb") RETURNS TABLE("result_id" "uuid", "person_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  linked_person_id uuid;
  linked_church_id uuid;
  active_journey_id uuid;
  gifts_event_type_id uuid;
  saved_result_id uuid;

  answers_count integer;
  scores_count integer;
begin
  select
    p.person_id,
    p.church_id
  into
    linked_person_id,
    linked_church_id
  from public.participants p
  where p.id = target_participant_id
    and p.public_access_token = target_access_token
  for update;


  if not found then
    raise exception
      'Tentativa inválida ou token de acesso incorreto.';
  end if;


  if jsonb_typeof(submitted_answers) <> 'object' then
    raise exception 'Formato inválido das respostas.';
  end if;

  if jsonb_typeof(submitted_scores) <> 'object' then
    raise exception 'Formato inválido das pontuações.';
  end if;

  if jsonb_typeof(submitted_top_gifts) <> 'array' then
    raise exception 'Formato inválido dos dons ordenados.';
  end if;


  select count(*)
  into answers_count
  from jsonb_object_keys(submitted_answers);

  if answers_count <> 90 then
    raise exception
      'Quantidade inválida de respostas. Esperado: 90. Encontrado: %',
      answers_count;
  end if;


  if exists (
    select 1
    from jsonb_each_text(submitted_answers)
    where value !~ '^[0-3]$'
  ) then
    raise exception
      'As respostas devem possuir valores entre 0 e 3.';
  end if;


  select count(*)
  into scores_count
  from jsonb_object_keys(submitted_scores);

  if scores_count <> 18 then
    raise exception
      'Quantidade inválida de pontuações. Esperado: 18. Encontrado: %',
      scores_count;
  end if;


  if exists (
    select 1
    from jsonb_each_text(submitted_scores)
    where value !~ '^(100|[0-9]{1,2})$'
  ) then
    raise exception
      'As porcentagens devem estar entre 0 e 100.';
  end if;


  if jsonb_array_length(submitted_top_gifts) <> 18 then
    raise exception
      'A lista ordenada deve possuir os 18 dons.';
  end if;


  insert into public.results (
    participant_id,
    person_id,
    church_id,
    answers,
    scores,
    top_gifts
  )
  values (
    target_participant_id,
    linked_person_id,
    linked_church_id,
    submitted_answers,
    submitted_scores,
    submitted_top_gifts
  )
  on conflict (participant_id)
  do update set
    person_id = excluded.person_id,
    church_id = excluded.church_id,
    answers = excluded.answers,
    scores = excluded.scores,
    top_gifts = excluded.top_gifts
  returning id
  into saved_result_id;


  update public.participants
  set completed_at = coalesce(completed_at, now())
  where id = target_participant_id;


  select jet.id
  into gifts_event_type_id
  from public.journey_event_types jet
  where jet.church_id is null
    and jet.internal_key =
      'spiritual_gifts_test_completed'
    and jet.is_active = true
  order by jet.created_at
  limit 1;


  if gifts_event_type_id is null then
    raise exception
      'O tipo de evento do Teste de Dons não foi encontrado.';
  end if;


  select pj.id
  into active_journey_id
  from public.person_journeys pj
  where pj.person_id = linked_person_id
    and pj.status in (
      'not_started',
      'active',
      'paused'
    )
  order by
    case when pj.status = 'active' then 0 else 1 end,
    pj.created_at desc
  limit 1;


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
    linked_church_id,
    linked_person_id,
    active_journey_id,
    gifts_event_type_id,
    'Teste de Dons concluído',
    'A pessoa concluiu o Teste de Dons Espirituais.',
    now(),
    'assessments',
    'results',
    saved_result_id::text,
    'person',
    'valid',
    jsonb_build_object(
      'assessment',
      'spiritual_gifts',
      'scores',
      submitted_scores,
      'top_gifts',
      submitted_top_gifts
    )
  )
  on conflict (
    source_table,
    source_record_id
  )
  do update set
    metadata = excluded.metadata,
    updated_at = now();


  return query
  select
    saved_result_id,
    linked_person_id;
end;
$_$;




CREATE OR REPLACE FUNCTION "public"."create_manual_next_step"("target_person_id" "uuid", "step_title" "text", "client_request_id" "uuid", "step_description" "text" DEFAULT NULL::"text", "step_reason" "text" DEFAULT NULL::"text", "step_priority" "text" DEFAULT 'medium'::"text", "step_due_at" timestamp with time zone DEFAULT NULL::timestamp with time zone, "target_responsible_person_id" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("next_step_id" "uuid", "person_id" "uuid", "church_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  current_auth_user_id uuid;

  resolved_church_id uuid;
  resolved_journey_id uuid;
  resolved_milestone_id uuid;

  existing_step_id uuid;
  created_step_id uuid;

  clean_title text;
  clean_description text;
  clean_reason text;
begin
  current_auth_user_id := auth.uid();

  if current_auth_user_id is null then
    raise exception
      'É necessário estar autenticado para criar um próximo passo.';
  end if;

  if client_request_id is null then
    raise exception
      'Identificador da solicitação não informado.';
  end if;


  -- ----------------------------------------------------------
  -- Evitar duplicidade causada por clique duplo ou nova
  -- tentativa da mesma requisição.
  -- ----------------------------------------------------------

  select ns.id
  into existing_step_id
  from public.next_steps ns
  where ns.created_by_auth_user_id =
      current_auth_user_id
    and ns.client_request_id =
      create_manual_next_step.client_request_id
  limit 1;

  if existing_step_id is not null then
    select ns.church_id
    into resolved_church_id
    from public.next_steps ns
    where ns.id = existing_step_id;

    return query
    select
      existing_step_id,
      target_person_id,
      resolved_church_id;

    return;
  end if;


  -- ----------------------------------------------------------
  -- Validar pessoa e igreja.
  -- ----------------------------------------------------------

  select p.church_id
  into resolved_church_id
  from public.people p
  where p.id = target_person_id
    and p.situation <> 'archived';

  if resolved_church_id is null then
    raise exception
      'A pessoa não foi encontrada ou está arquivada.';
  end if;


  if not public.has_church_role(
    resolved_church_id,
    array[
      'owner',
      'administrator',
      'pastor'
    ]
  ) then
    raise exception
      'Você não possui permissão para criar ações nesta igreja.';
  end if;


  -- ----------------------------------------------------------
  -- Validar conteúdo.
  -- ----------------------------------------------------------

  clean_title :=
    trim(coalesce(step_title, ''));

  clean_description :=
    nullif(
      trim(coalesce(step_description, '')),
      ''
    );

  clean_reason :=
    nullif(
      trim(coalesce(step_reason, '')),
      ''
    );


  if length(clean_title) < 3 then
    raise exception
      'O título deve possuir pelo menos 3 caracteres.';
  end if;

  if length(clean_title) > 180 then
    raise exception
      'O título deve possuir no máximo 180 caracteres.';
  end if;

  if clean_description is not null
     and length(clean_description) > 2000 then
    raise exception
      'A descrição deve possuir no máximo 2000 caracteres.';
  end if;

  if clean_reason is not null
     and length(clean_reason) > 1500 then
    raise exception
      'O motivo deve possuir no máximo 1500 caracteres.';
  end if;

  if step_priority not in (
    'low',
    'medium',
    'high',
    'urgent'
  ) then
    raise exception
      'Prioridade inválida.';
  end if;

  if step_due_at is not null
     and step_due_at < now() then
    raise exception
      'O prazo não pode estar no passado.';
  end if;


  -- ----------------------------------------------------------
  -- Validar o responsável, quando informado.
  -- ----------------------------------------------------------

  if target_responsible_person_id is not null
     and not exists (
       select 1
       from public.people responsible
       where responsible.id =
         target_responsible_person_id
         and responsible.church_id =
           resolved_church_id
         and responsible.situation <>
           'archived'
     ) then
    raise exception
      'O responsável não pertence à mesma igreja.';
  end if;


  -- ----------------------------------------------------------
  -- Localizar a Jornada ativa da pessoa.
  -- ----------------------------------------------------------

  select
    pj.id,
    pj.current_milestone_id
  into
    resolved_journey_id,
    resolved_milestone_id
  from public.person_journeys pj
  where pj.person_id = target_person_id
    and pj.church_id = resolved_church_id
    and pj.status in (
      'not_started',
      'active',
      'paused'
    )
  order by
    case
      when pj.status = 'active' then 0
      else 1
    end,
    pj.updated_at desc
  limit 1;


  -- ----------------------------------------------------------
  -- Criar a ação.
  -- ----------------------------------------------------------

  insert into public.next_steps (
    church_id,
    person_id,
    person_journey_id,
    milestone_id,

    title,
    description,
    reason,

    priority,
    origin,
    status,

    responsible_person_id,

    due_at,
    visibility,

    created_by_auth_user_id,
    updated_by_auth_user_id,
    client_request_id,

    metadata
  )
  values (
    resolved_church_id,
    target_person_id,
    resolved_journey_id,
    resolved_milestone_id,

    clean_title,
    clean_description,
    clean_reason,

    step_priority,
    'manual',
    'pending',

    target_responsible_person_id,

    step_due_at,
    'leaders',

    current_auth_user_id,
    current_auth_user_id,
    create_manual_next_step.client_request_id,

    jsonb_build_object(
      'created_via',
      'platform',
      'created_by_auth_user_id',
      current_auth_user_id
    )
  )
  returning id
  into created_step_id;


  return query
  select
    created_step_id,
    target_person_id,
    resolved_church_id;
end;
$$;




CREATE OR REPLACE FUNCTION "public"."handle_new_auth_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  insert into public.user_profiles (
    auth_user_id,
    display_name,
    status
  )
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Usuário'
    ),
    'active'
  )
  on conflict (auth_user_id)
  do nothing;

  return new;
end;
$$;




CREATE OR REPLACE FUNCTION "public"."has_active_church_membership"("target_church_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1
    from public.church_memberships cm
    where cm.auth_user_id = (select auth.uid())
      and cm.church_id = target_church_id
      and cm.status = 'active'
  );
$$;




CREATE OR REPLACE FUNCTION "public"."has_church_role"("target_church_id" "uuid", "allowed_roles" "text"[]) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1
    from public.church_memberships cm
    where cm.auth_user_id = (select auth.uid())
      and cm.church_id = target_church_id
      and cm.status = 'active'
      and cm.role = any(allowed_roles)
  );
$$;




CREATE OR REPLACE FUNCTION "public"."lookup_auth_user_id_by_email"("target_email" "text") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select auth_user.id
  from auth.users auth_user
  where lower(trim(auth_user.email)) =
    lower(trim(target_email))
  order by auth_user.created_at
  limit 1;
$$;




CREATE OR REPLACE FUNCTION "public"."mark_team_invitation_accepted"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if
    new.email_confirmed_at is not null
    and (
      old.email_confirmed_at is null
      or old.email_confirmed_at
        is distinct from
        new.email_confirmed_at
    )
  then
    update public.church_memberships
    set
      accepted_at =
        coalesce(
          accepted_at,
          now()
        ),
      updated_at = now()
    where auth_user_id = new.id
      and status = 'active'
      and accepted_at is null;

    update public.user_profiles
    set
      status = 'active',
      updated_at = now()
    where auth_user_id = new.id;
  end if;

  return new;
end;
$$;




CREATE OR REPLACE FUNCTION "public"."normalize_identity_email"("input_email" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  select nullif(
    lower(trim(coalesce(input_email, ''))),
    ''
  );
$$;




CREATE OR REPLACE FUNCTION "public"."normalize_identity_phone"("input_phone" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  with normalized as (
    select regexp_replace(
      coalesce(input_phone, ''),
      '\D',
      '',
      'g'
    ) as digits
  )
  select nullif(
    case
      when digits like '55%'
        and length(digits) in (12, 13)
      then substring(digits from 3)
      else digits
    end,
    ''
  )
  from normalized;
$$;




CREATE OR REPLACE FUNCTION "public"."start_spiritual_gifts_assessment"("target_church_id" "uuid", "submitted_name" "text", "submitted_phone" "text", "submitted_email" "text", "submitted_church_name" "text" DEFAULT NULL::"text", "submitted_city" "text" DEFAULT NULL::"text") RETURNS TABLE("participant_id" "uuid", "person_id" "uuid", "access_token" "uuid", "reused_existing_person" boolean, "identity_review_required" boolean)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  clean_name text;
  clean_email text;
  clean_phone text;
  normalized_email text;
  normalized_phone text;

  both_candidate_id uuid;
  email_candidate_id uuid;
  phone_candidate_id uuid;

  candidate_email text;
  candidate_phone text;

  selected_person_id uuid;
  created_participant_id uuid;
  generated_access_token uuid;

  default_model_id uuid;
  first_milestone_id uuid;
  selected_journey_id uuid;

  reused_person boolean := false;
  review_required boolean := false;
begin
  clean_name := trim(coalesce(submitted_name, ''));
  clean_email := lower(trim(coalesce(submitted_email, '')));
  clean_phone := trim(coalesce(submitted_phone, ''));

  normalized_email :=
    public.normalize_identity_email(clean_email);

  normalized_phone :=
    public.normalize_identity_phone(clean_phone);

  if clean_name = '' or length(clean_name) < 2 then
    raise exception 'Nome inválido.';
  end if;

  if length(clean_name) > 150 then
    raise exception 'O nome informado é muito longo.';
  end if;

  if normalized_email is null
     or normalized_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail inválido.';
  end if;

  if normalized_phone is null
     or length(normalized_phone) not between 10 and 11 then
    raise exception 'Telefone inválido.';
  end if;

  if not exists (
    select 1
    from public.churches c
    where c.id = target_church_id
      and c.status in ('active', 'trial')
  ) then
    raise exception 'Igreja inválida ou inativa.';
  end if;


  -- ----------------------------------------------------------
  -- Primeiro: procurar uma pessoa com e-mail E telefone iguais.
  -- Havendo registros antigos duplicados, escolhe o perfil
  -- mais rico e mais antigo como perfil canônico.
  -- ----------------------------------------------------------

  select p.id
  into both_candidate_id
  from public.people p
  where p.church_id = target_church_id
    and p.situation <> 'archived'
    and p.email_normalized = normalized_email
    and p.phone_normalized = normalized_phone
  order by
    (
      select count(*)
      from public.results r
      where r.person_id = p.id
    ) desc,
    (
      select count(*)
      from public.journey_events je
      where je.person_id = p.id
        and je.status = 'valid'
    ) desc,
    (
      case when p.email is not null then 1 else 0 end
      +
      case when p.phone is not null then 1 else 0 end
      +
      case when p.city is not null then 1 else 0 end
    ) desc,
    p.created_at asc
  limit 1;


  if both_candidate_id is not null then
    selected_person_id := both_candidate_id;
    reused_person := true;
  else
    -- Procurar isoladamente para detectar possíveis conflitos.

    select p.id
    into email_candidate_id
    from public.people p
    where p.church_id = target_church_id
      and p.situation <> 'archived'
      and p.email_normalized = normalized_email
    order by
      (
        select count(*)
        from public.results r
        where r.person_id = p.id
      ) desc,
      (
        select count(*)
        from public.journey_events je
        where je.person_id = p.id
          and je.status = 'valid'
      ) desc,
      p.created_at asc
    limit 1;


    select p.id
    into phone_candidate_id
    from public.people p
    where p.church_id = target_church_id
      and p.situation <> 'archived'
      and p.phone_normalized = normalized_phone
    order by
      (
        select count(*)
        from public.results r
        where r.person_id = p.id
      ) desc,
      (
        select count(*)
        from public.journey_events je
        where je.person_id = p.id
          and je.status = 'valid'
      ) desc,
      p.created_at asc
    limit 1;


    if email_candidate_id is not null
       and phone_candidate_id is not null
       and email_candidate_id = phone_candidate_id then
      selected_person_id := email_candidate_id;
      reused_person := true;

    elsif email_candidate_id is not null
          and phone_candidate_id is null then

      select p.phone_normalized
      into candidate_phone
      from public.people p
      where p.id = email_candidate_id;

      if candidate_phone is null then
        selected_person_id := email_candidate_id;
        reused_person := true;
      else
        review_required := true;
      end if;

    elsif phone_candidate_id is not null
          and email_candidate_id is null then

      select p.email_normalized
      into candidate_email
      from public.people p
      where p.id = phone_candidate_id;

      if candidate_email is null then
        selected_person_id := phone_candidate_id;
        reused_person := true;
      else
        review_required := true;
      end if;

    elsif email_candidate_id is not null
          or phone_candidate_id is not null then
      review_required := true;
    end if;
  end if;


  -- ----------------------------------------------------------
  -- Criar uma nova pessoa apenas quando não houver uma
  -- identidade segura para reutilizar.
  -- ----------------------------------------------------------

  if selected_person_id is null then
    insert into public.people (
      church_id,
      full_name,
      email,
      phone,
      city,
      origin,
      situation,
      metadata
    )
    values (
      target_church_id,
      clean_name,
      clean_email,
      clean_phone,
      nullif(trim(coalesce(submitted_city, '')), ''),
      'public_spiritual_gifts_test',
      'visitor',
      jsonb_strip_nulls(
        jsonb_build_object(
          'created_by',
          'public_spiritual_gifts_test',
          'identity_review_required',
          review_required,
          'submitted_church_name',
          nullif(
            trim(coalesce(submitted_church_name, '')),
            ''
          ),
          'possible_email_candidate_id',
          email_candidate_id,
          'possible_phone_candidate_id',
          phone_candidate_id
        )
      )
    )
    returning id
    into selected_person_id;

  else
    -- Somente completa campos que ainda estejam vazios.
    update public.people
    set
      email = case
        when email is null or trim(email) = ''
        then clean_email
        else email
      end,

      phone = case
        when phone is null or trim(phone) = ''
        then clean_phone
        else phone
      end,

      city = case
        when city is null or trim(city) = ''
        then nullif(
          trim(coalesce(submitted_city, '')),
          ''
        )
        else city
      end,

      metadata = coalesce(metadata, '{}'::jsonb)
        || jsonb_build_object(
          'last_public_test_started_at',
          now()
        ),

      updated_at = now()

    where id = selected_person_id;
  end if;


  -- ----------------------------------------------------------
  -- Garantir a Jornada principal para novas pessoas.
  -- ----------------------------------------------------------

  select jm.id
  into default_model_id
  from public.journey_models jm
  where jm.church_id = target_church_id
    and jm.is_default = true
    and jm.status = 'active'
  order by jm.created_at
  limit 1;


  if default_model_id is not null then
    select jmi.id
    into first_milestone_id
    from public.journey_milestones jmi
    where jmi.journey_model_id = default_model_id
      and jmi.is_active = true
    order by jmi.position
    limit 1;


    select pj.id
    into selected_journey_id
    from public.person_journeys pj
    where pj.person_id = selected_person_id
      and pj.journey_model_id = default_model_id
    order by pj.created_at
    limit 1;


    if selected_journey_id is null then
      insert into public.person_journeys (
        church_id,
        person_id,
        journey_model_id,
        current_milestone_id,
        status,
        started_at,
        last_progress_at,
        progress_percent,
        metadata
      )
      values (
        target_church_id,
        selected_person_id,
        default_model_id,
        first_milestone_id,
        'active',
        now(),
        now(),
        0,
        jsonb_build_object(
          'created_by',
          'public_spiritual_gifts_test'
        )
      )
      returning id
      into selected_journey_id;
    end if;


    insert into public.person_journey_milestones (
      person_journey_id,
      milestone_id,
      status,
      started_at,
      completion_source,
      metadata
    )
    select
      selected_journey_id,
      milestone.id,

      case
        when milestone.id = first_milestone_id
        then 'in_progress'
        else 'pending'
      end,

      case
        when milestone.id = first_milestone_id
        then now()
        else null
      end,

      case
        when milestone.id = first_milestone_id
        then 'module'
        else null
      end,

      jsonb_build_object(
        'created_by',
        'public_spiritual_gifts_test'
      )

    from public.journey_milestones milestone
    where milestone.journey_model_id = default_model_id
      and milestone.is_active = true

    on conflict (
      person_journey_id,
      milestone_id
    )
    do nothing;
  end if;


  -- ----------------------------------------------------------
  -- Cada realização cria uma nova tentativa em participants,
  -- mas reutiliza a mesma pessoa em people.
  -- ----------------------------------------------------------

  generated_access_token := gen_random_uuid();

  insert into public.participants (
    id,
    person_id,
    church_id,
    name,
    whatsapp,
    email,
    church,
    city,
    public_access_token
  )
  values (
    gen_random_uuid(),
    selected_person_id,
    target_church_id,
    clean_name,
    clean_phone,
    clean_email,
    nullif(
      trim(coalesce(submitted_church_name, '')),
      ''
    ),
    nullif(
      trim(coalesce(submitted_city, '')),
      ''
    ),
    generated_access_token
  )
  returning id
  into created_participant_id;


  return query
  select
    created_participant_id,
    selected_person_id,
    generated_access_token,
    reused_person,
    review_required;
end;
$_$;




CREATE OR REPLACE FUNCTION "public"."sync_next_step_audit_fields"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  current_auth_user_id uuid;
begin
  current_auth_user_id := auth.uid();

  if tg_op = 'INSERT' then
    new.created_by_auth_user_id :=
      coalesce(
        new.created_by_auth_user_id,
        current_auth_user_id
      );

    new.updated_by_auth_user_id :=
      coalesce(
        new.updated_by_auth_user_id,
        current_auth_user_id
      );

    new.created_at :=
      coalesce(new.created_at, now());

    new.status_updated_at :=
      coalesce(new.status_updated_at, now());

  else
    new.updated_by_auth_user_id :=
      coalesce(
        current_auth_user_id,
        new.updated_by_auth_user_id
      );

    if new.status is distinct from old.status then
      new.status_updated_at := now();
    end if;
  end if;


  new.updated_at := now();


  if new.status = 'in_progress'
     and new.started_at is null then
    new.started_at := now();

    new.started_by_auth_user_id :=
      coalesce(
        new.started_by_auth_user_id,
        current_auth_user_id
      );
  end if;


  if new.status = 'completed'
     and new.completed_at is null then
    new.completed_at := now();

    new.completed_by_auth_user_id :=
      coalesce(
        new.completed_by_auth_user_id,
        current_auth_user_id
      );
  end if;


  if new.status = 'cancelled'
     and new.cancelled_at is null then
    new.cancelled_at := now();

    new.cancelled_by_auth_user_id :=
      coalesce(
        new.cancelled_by_auth_user_id,
        current_auth_user_id
      );
  end if;


  return new;
end;
$$;




CREATE OR REPLACE FUNCTION "public"."validate_next_step_responsible_membership"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if new.responsible_person_id is null then
    return new;
  end if;

  if not exists (
    select 1
    from public.church_memberships cm
    where cm.church_id = new.church_id
      and cm.person_id =
        new.responsible_person_id
      and cm.status = 'active'
      and cm.role in (
        'owner',
        'administrator',
        'pastor',
        'leader',
        'discipler',
        'cell_leader'
      )
  ) then
    raise exception
      'O responsável selecionado não é um usuário interno ativo desta igreja.';
  end if;

  return new;
end;
$$;



SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."admins" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "email" "text" NOT NULL,
    "role" "text" DEFAULT 'admin'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);




CREATE TABLE IF NOT EXISTS "public"."church_memberships" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "church_id" "uuid" NOT NULL,
    "auth_user_id" "uuid" NOT NULL,
    "person_id" "uuid",
    "role" "text" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "is_primary" boolean DEFAULT false NOT NULL,
    "invited_at" timestamp with time zone,
    "accepted_at" timestamp with time zone,
    "suspended_at" timestamp with time zone,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "church_memberships_role_check" CHECK (("role" = ANY (ARRAY['owner'::"text", 'administrator'::"text", 'pastor'::"text", 'leader'::"text", 'discipler'::"text", 'ministry_leader'::"text", 'viewer'::"text"]))),
    CONSTRAINT "church_memberships_status_check" CHECK (("status" = ANY (ARRAY['invited'::"text", 'active'::"text", 'suspended'::"text", 'revoked'::"text"])))
);




COMMENT ON TABLE "public"."church_memberships" IS 'Vínculos, funções e permissões dos usuários dentro de cada igreja.';



COMMENT ON COLUMN "public"."church_memberships"."person_id" IS 'Vínculo opcional entre o usuário da plataforma e seu cadastro em people.';



COMMENT ON COLUMN "public"."church_memberships"."is_primary" IS 'Indica a igreja principal do usuário quando ele participa de mais de uma.';



CREATE TABLE IF NOT EXISTS "public"."church_team_audit_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "church_id" "uuid" NOT NULL,
    "actor_auth_user_id" "uuid" NOT NULL,
    "target_membership_id" "uuid",
    "action" "text" NOT NULL,
    "previous_data" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "new_data" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);




CREATE TABLE IF NOT EXISTS "public"."churches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "short_name" "text",
    "city" "text",
    "state" "text",
    "small_group_term" "text" DEFAULT 'Pequeno Grupo'::"text" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "settings" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "churches_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'inactive'::"text", 'trial'::"text"])))
);




COMMENT ON TABLE "public"."churches" IS 'Igrejas clientes da plataforma Meu Chamado.';



COMMENT ON COLUMN "public"."churches"."small_group_term" IS 'Nome usado pela igreja para Life, célula, PG, Clã ou equivalente.';



CREATE TABLE IF NOT EXISTS "public"."journey_event_types" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "church_id" "uuid",
    "internal_key" "text" NOT NULL,
    "display_name" "text" NOT NULL,
    "description" "text",
    "category" "text" DEFAULT 'journey'::"text" NOT NULL,
    "icon_name" "text",
    "color_hex" "text",
    "affects_journey" boolean DEFAULT false NOT NULL,
    "is_system" boolean DEFAULT false NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "settings" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "journey_event_types_category_check" CHECK (("category" = ANY (ARRAY['journey'::"text", 'development'::"text", 'relationship'::"text", 'service'::"text", 'leadership'::"text", 'care'::"text", 'communication'::"text", 'administrative'::"text"]))),
    CONSTRAINT "journey_event_types_color_format" CHECK ((("color_hex" IS NULL) OR ("color_hex" ~ '^#[0-9A-Fa-f]{6}$'::"text")))
);




COMMENT ON TABLE "public"."journey_event_types" IS 'Catálogo de tipos de eventos que podem alimentar a timeline da pessoa.';



COMMENT ON COLUMN "public"."journey_event_types"."affects_journey" IS 'Indica se o tipo poderá ser usado futuramente por regras de progressão.';



COMMENT ON COLUMN "public"."journey_event_types"."is_system" IS 'Tipos oficiais do Meu Chamado não podem ser excluídos pelas igrejas.';



CREATE TABLE IF NOT EXISTS "public"."journey_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "church_id" "uuid" NOT NULL,
    "person_id" "uuid" NOT NULL,
    "person_journey_id" "uuid",
    "event_type_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "occurred_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "origin" "text" DEFAULT 'manual'::"text" NOT NULL,
    "source_table" "text",
    "source_record_id" "text",
    "created_by_person_id" "uuid",
    "visibility" "text" DEFAULT 'leaders'::"text" NOT NULL,
    "status" "text" DEFAULT 'valid'::"text" NOT NULL,
    "corrected_event_id" "uuid",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "journey_events_origin_check" CHECK (("origin" = ANY (ARRAY['manual'::"text", 'visitors'::"text", 'small_groups'::"text", 'discipleship'::"text", 'courses'::"text", 'assessments'::"text", 'ministries'::"text", 'schedules'::"text", 'events'::"text", 'pastoral_care'::"text", 'communication'::"text", 'mobile_app'::"text", 'external_integration'::"text", 'artificial_intelligence'::"text", 'migration'::"text"]))),
    CONSTRAINT "journey_events_status_check" CHECK (("status" = ANY (ARRAY['valid'::"text", 'corrected'::"text", 'cancelled'::"text"]))),
    CONSTRAINT "journey_events_visibility_check" CHECK (("visibility" = ANY (ARRAY['person'::"text", 'leaders'::"text", 'pastoral'::"text", 'administrative'::"text"])))
);




COMMENT ON TABLE "public"."journey_events" IS 'Timeline imutável de acontecimentos relevantes da jornada da pessoa.';



COMMENT ON COLUMN "public"."journey_events"."source_record_id" IS 'Identificador do registro que originou o evento, usado para evitar duplicidade.';



COMMENT ON COLUMN "public"."journey_events"."visibility" IS 'Nível mínimo de acesso necessário para visualizar o evento.';



COMMENT ON COLUMN "public"."journey_events"."corrected_event_id" IS 'Quando houver correção, aponta para o evento original preservado.';



CREATE TABLE IF NOT EXISTS "public"."journey_milestones" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "journey_model_id" "uuid" NOT NULL,
    "internal_key" "text" NOT NULL,
    "display_name" "text" NOT NULL,
    "description" "text",
    "position" integer NOT NULL,
    "icon_name" "text",
    "color_hex" "text",
    "is_required" boolean DEFAULT true NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "completion_criteria" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "suggested_actions" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "journey_milestones_color_format" CHECK ((("color_hex" IS NULL) OR ("color_hex" ~ '^#[0-9A-Fa-f]{6}$'::"text"))),
    CONSTRAINT "journey_milestones_position_check" CHECK (("position" > 0))
);




COMMENT ON TABLE "public"."journey_milestones" IS 'Marcos configuráveis que compõem cada modelo de jornada.';



COMMENT ON COLUMN "public"."journey_milestones"."internal_key" IS 'Identificador técnico estável, independente do nome exibido pela igreja.';



COMMENT ON COLUMN "public"."journey_milestones"."display_name" IS 'Nome que será apresentado aos usuários da igreja.';



COMMENT ON COLUMN "public"."journey_milestones"."completion_criteria" IS 'Critérios estruturados que futuramente poderão concluir o marco.';



CREATE TABLE IF NOT EXISTS "public"."journey_models" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "church_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "is_default" boolean DEFAULT false NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "version" integer DEFAULT 1 NOT NULL,
    "settings" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "journey_models_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'active'::"text", 'inactive'::"text", 'archived'::"text"]))),
    CONSTRAINT "journey_models_version_check" CHECK (("version" > 0))
);




COMMENT ON TABLE "public"."journey_models" IS 'Modelos de jornada configuráveis de cada igreja.';



COMMENT ON COLUMN "public"."journey_models"."is_default" IS 'Indica o modelo principal aplicado às novas pessoas da igreja.';



CREATE TABLE IF NOT EXISTS "public"."next_steps" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "church_id" "uuid" NOT NULL,
    "person_id" "uuid" NOT NULL,
    "person_journey_id" "uuid",
    "milestone_id" "uuid",
    "source_event_id" "uuid",
    "title" "text" NOT NULL,
    "description" "text",
    "reason" "text",
    "action_key" "text",
    "priority" "text" DEFAULT 'medium'::"text" NOT NULL,
    "origin" "text" DEFAULT 'manual'::"text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "responsible_person_id" "uuid",
    "created_by_person_id" "uuid",
    "completed_by_person_id" "uuid",
    "due_at" timestamp with time zone,
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "cancelled_at" timestamp with time zone,
    "visibility" "text" DEFAULT 'leaders'::"text" NOT NULL,
    "completion_notes" "text",
    "cancellation_reason" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by_auth_user_id" "uuid",
    "updated_by_auth_user_id" "uuid",
    "completed_by_auth_user_id" "uuid",
    "client_request_id" "uuid",
    "started_by_auth_user_id" "uuid",
    "cancelled_by_auth_user_id" "uuid",
    "status_updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "next_steps_cancelled_consistency" CHECK ((("status" <> 'cancelled'::"text") OR ("cancelled_at" IS NOT NULL))),
    CONSTRAINT "next_steps_completed_consistency" CHECK ((("status" <> 'completed'::"text") OR ("completed_at" IS NOT NULL))),
    CONSTRAINT "next_steps_origin_check" CHECK (("origin" = ANY (ARRAY['manual'::"text", 'rule'::"text", 'module'::"text", 'artificial_intelligence'::"text", 'migration'::"text"]))),
    CONSTRAINT "next_steps_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text", 'urgent'::"text"]))),
    CONSTRAINT "next_steps_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'in_progress'::"text", 'completed'::"text", 'cancelled'::"text", 'expired'::"text"]))),
    CONSTRAINT "next_steps_visibility_check" CHECK (("visibility" = ANY (ARRAY['person'::"text", 'leaders'::"text", 'pastoral'::"text", 'administrative'::"text"])))
);




COMMENT ON TABLE "public"."next_steps" IS 'Ações recomendadas ou planejadas para ajudar uma pessoa a avançar em sua jornada.';



COMMENT ON COLUMN "public"."next_steps"."reason" IS 'Motivo que explica por que a ação foi criada ou recomendada.';



COMMENT ON COLUMN "public"."next_steps"."action_key" IS 'Identificador técnico estável, como start_discipleship ou invite_to_ministry.';



COMMENT ON COLUMN "public"."next_steps"."origin" IS 'Origem da ação: manual, regra, módulo, IA ou migração.';



COMMENT ON COLUMN "public"."next_steps"."visibility" IS 'Nível mínimo de acesso necessário para visualizar a ação.';



COMMENT ON COLUMN "public"."next_steps"."cancellation_reason" IS 'Justificativa obrigatória para o cancelamento.';



COMMENT ON COLUMN "public"."next_steps"."created_by_auth_user_id" IS 'Usuário autenticado que criou o próximo passo.';



COMMENT ON COLUMN "public"."next_steps"."updated_by_auth_user_id" IS 'Último usuário autenticado que alterou o próximo passo.';



COMMENT ON COLUMN "public"."next_steps"."completed_by_auth_user_id" IS 'Usuário autenticado que concluiu o próximo passo.';



COMMENT ON COLUMN "public"."next_steps"."client_request_id" IS 'Identificador enviado pela interface para impedir criação duplicada.';



COMMENT ON COLUMN "public"."next_steps"."started_by_auth_user_id" IS 'Usuário autenticado que iniciou a execução da ação.';



COMMENT ON COLUMN "public"."next_steps"."cancelled_by_auth_user_id" IS 'Usuário autenticado que cancelou a ação.';



COMMENT ON COLUMN "public"."next_steps"."status_updated_at" IS 'Data da última mudança de situação da ação.';



CREATE TABLE IF NOT EXISTS "public"."participants" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "whatsapp" "text" NOT NULL,
    "email" "text" NOT NULL,
    "church" "text",
    "city" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "person_id" "uuid" NOT NULL,
    "church_id" "uuid" NOT NULL,
    "public_access_token" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "completed_at" timestamp with time zone
);




CREATE TABLE IF NOT EXISTS "public"."people" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "church_id" "uuid" NOT NULL,
    "full_name" "text" NOT NULL,
    "preferred_name" "text",
    "email" "text",
    "phone" "text",
    "birth_date" "date",
    "city" "text",
    "state" "text",
    "photo_url" "text",
    "origin" "text" DEFAULT 'legacy_participant'::"text" NOT NULL,
    "situation" "text" DEFAULT 'active'::"text" NOT NULL,
    "primary_leader_id" "uuid",
    "legacy_participant_id" "uuid",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "email_normalized" "text" GENERATED ALWAYS AS ("public"."normalize_identity_email"("email")) STORED,
    "phone_normalized" "text" GENERATED ALWAYS AS ("public"."normalize_identity_phone"("phone")) STORED,
    CONSTRAINT "people_situation_check" CHECK (("situation" = ANY (ARRAY['active'::"text", 'visitor'::"text", 'member'::"text", 'inactive'::"text", 'archived'::"text"])))
);




COMMENT ON TABLE "public"."people" IS 'Cadastro central de pessoas do Meu Chamado.';



COMMENT ON COLUMN "public"."people"."legacy_participant_id" IS 'Vínculo temporário com participants durante a migração do teste de dons.';



CREATE TABLE IF NOT EXISTS "public"."person_journey_milestones" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "person_journey_id" "uuid" NOT NULL,
    "milestone_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "completed_by" "uuid",
    "completion_source" "text",
    "completion_event_id" "uuid",
    "notes" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "person_journey_milestones_completion_source_check" CHECK ((("completion_source" IS NULL) OR ("completion_source" = ANY (ARRAY['manual'::"text", 'rule'::"text", 'module'::"text", 'migration'::"text"])))),
    CONSTRAINT "person_journey_milestones_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'in_progress'::"text", 'completed'::"text", 'skipped'::"text", 'blocked'::"text"])))
);




COMMENT ON TABLE "public"."person_journey_milestones" IS 'Situação de cada marco dentro da jornada individual da pessoa.';



COMMENT ON COLUMN "public"."person_journey_milestones"."completion_event_id" IS 'Será vinculado futuramente a journey_events.';



CREATE TABLE IF NOT EXISTS "public"."person_journeys" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "church_id" "uuid" NOT NULL,
    "person_id" "uuid" NOT NULL,
    "journey_model_id" "uuid" NOT NULL,
    "current_milestone_id" "uuid",
    "responsible_person_id" "uuid",
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "last_progress_at" timestamp with time zone,
    "next_review_at" timestamp with time zone,
    "progress_percent" numeric(5,2) DEFAULT 0 NOT NULL,
    "notes" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "person_journeys_progress_percent_check" CHECK ((("progress_percent" >= (0)::numeric) AND ("progress_percent" <= (100)::numeric))),
    CONSTRAINT "person_journeys_status_check" CHECK (("status" = ANY (ARRAY['not_started'::"text", 'active'::"text", 'paused'::"text", 'completed'::"text", 'cancelled'::"text", 'archived'::"text"])))
);




COMMENT ON TABLE "public"."person_journeys" IS 'Jornada aplicada individualmente a cada pessoa.';



COMMENT ON COLUMN "public"."person_journeys"."current_milestone_id" IS 'Marco atual da pessoa dentro da jornada.';



COMMENT ON COLUMN "public"."person_journeys"."progress_percent" IS 'Indicador visual orientativo. Não representa uma nota espiritual.';



CREATE TABLE IF NOT EXISTS "public"."results" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "participant_id" "uuid" NOT NULL,
    "answers" "jsonb" NOT NULL,
    "scores" "jsonb" NOT NULL,
    "top_gifts" "jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "person_id" "uuid" NOT NULL,
    "church_id" "uuid" NOT NULL
);




CREATE TABLE IF NOT EXISTS "public"."user_profiles" (
    "auth_user_id" "uuid" NOT NULL,
    "display_name" "text" NOT NULL,
    "avatar_url" "text",
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "preferences" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "user_profiles_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'inactive'::"text", 'blocked'::"text"])))
);




COMMENT ON TABLE "public"."user_profiles" IS 'Perfil público do usuário autenticado no Meu Chamado.';



COMMENT ON COLUMN "public"."user_profiles"."auth_user_id" IS 'Identificador correspondente ao usuário do Supabase Auth.';



ALTER TABLE ONLY "public"."admins"
    ADD CONSTRAINT "admins_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."admins"
    ADD CONSTRAINT "admins_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."church_memberships"
    ADD CONSTRAINT "church_memberships_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."church_memberships"
    ADD CONSTRAINT "church_memberships_user_church_unique" UNIQUE ("church_id", "auth_user_id");



ALTER TABLE ONLY "public"."church_team_audit_logs"
    ADD CONSTRAINT "church_team_audit_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."churches"
    ADD CONSTRAINT "churches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."journey_event_types"
    ADD CONSTRAINT "journey_event_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."journey_events"
    ADD CONSTRAINT "journey_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."journey_events"
    ADD CONSTRAINT "journey_events_source_identity_unique" UNIQUE ("source_table", "source_record_id");



ALTER TABLE ONLY "public"."journey_milestones"
    ADD CONSTRAINT "journey_milestones_key_unique" UNIQUE ("journey_model_id", "internal_key");



ALTER TABLE ONLY "public"."journey_milestones"
    ADD CONSTRAINT "journey_milestones_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."journey_milestones"
    ADD CONSTRAINT "journey_milestones_position_unique" UNIQUE ("journey_model_id", "position");



ALTER TABLE ONLY "public"."journey_models"
    ADD CONSTRAINT "journey_models_church_name_unique" UNIQUE ("church_id", "name");



ALTER TABLE ONLY "public"."journey_models"
    ADD CONSTRAINT "journey_models_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."participants"
    ADD CONSTRAINT "participants_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."people"
    ADD CONSTRAINT "people_legacy_participant_id_key" UNIQUE ("legacy_participant_id");



ALTER TABLE ONLY "public"."people"
    ADD CONSTRAINT "people_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."person_journey_milestones"
    ADD CONSTRAINT "person_journey_milestones_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."person_journey_milestones"
    ADD CONSTRAINT "person_journey_milestones_unique" UNIQUE ("person_journey_id", "milestone_id");



ALTER TABLE ONLY "public"."person_journeys"
    ADD CONSTRAINT "person_journeys_person_model_unique" UNIQUE ("person_id", "journey_model_id");



ALTER TABLE ONLY "public"."person_journeys"
    ADD CONSTRAINT "person_journeys_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."results"
    ADD CONSTRAINT "results_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_profiles"
    ADD CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("auth_user_id");



CREATE INDEX "church_memberships_active_church_role_idx" ON "public"."church_memberships" USING "btree" ("church_id", "status", "role");



CREATE INDEX "church_memberships_active_person_role_idx" ON "public"."church_memberships" USING "btree" ("church_id", "person_id", "status", "role");



CREATE INDEX "church_memberships_auth_user_idx" ON "public"."church_memberships" USING "btree" ("auth_user_id");



CREATE INDEX "church_memberships_church_idx" ON "public"."church_memberships" USING "btree" ("church_id");



CREATE INDEX "church_memberships_church_status_role_idx" ON "public"."church_memberships" USING "btree" ("church_id", "status", "role");



CREATE UNIQUE INDEX "church_memberships_one_primary_per_user_idx" ON "public"."church_memberships" USING "btree" ("auth_user_id") WHERE (("is_primary" = true) AND ("status" = 'active'::"text"));



CREATE INDEX "church_memberships_person_id_idx" ON "public"."church_memberships" USING "btree" ("person_id");



CREATE INDEX "church_memberships_person_idx" ON "public"."church_memberships" USING "btree" ("person_id");



CREATE INDEX "church_memberships_role_idx" ON "public"."church_memberships" USING "btree" ("role");



CREATE INDEX "church_memberships_status_idx" ON "public"."church_memberships" USING "btree" ("status");



CREATE INDEX "church_team_audit_logs_church_created_idx" ON "public"."church_team_audit_logs" USING "btree" ("church_id", "created_at" DESC);



CREATE INDEX "journey_event_types_active_idx" ON "public"."journey_event_types" USING "btree" ("is_active");



CREATE INDEX "journey_event_types_category_idx" ON "public"."journey_event_types" USING "btree" ("category");



CREATE INDEX "journey_event_types_church_idx" ON "public"."journey_event_types" USING "btree" ("church_id");



CREATE UNIQUE INDEX "journey_event_types_church_key_unique_idx" ON "public"."journey_event_types" USING "btree" ("church_id", "internal_key") WHERE ("church_id" IS NOT NULL);



CREATE UNIQUE INDEX "journey_event_types_system_key_unique_idx" ON "public"."journey_event_types" USING "btree" ("internal_key") WHERE ("church_id" IS NULL);



CREATE INDEX "journey_events_church_idx" ON "public"."journey_events" USING "btree" ("church_id");



CREATE INDEX "journey_events_journey_idx" ON "public"."journey_events" USING "btree" ("person_journey_id");



CREATE INDEX "journey_events_origin_idx" ON "public"."journey_events" USING "btree" ("origin");



CREATE INDEX "journey_events_person_idx" ON "public"."journey_events" USING "btree" ("person_id");



CREATE INDEX "journey_events_person_occurred_idx" ON "public"."journey_events" USING "btree" ("person_id", "occurred_at" DESC);



CREATE INDEX "journey_events_status_idx" ON "public"."journey_events" USING "btree" ("status");



CREATE INDEX "journey_events_type_idx" ON "public"."journey_events" USING "btree" ("event_type_id");



CREATE INDEX "journey_events_visibility_idx" ON "public"."journey_events" USING "btree" ("visibility");



CREATE INDEX "journey_milestones_active_idx" ON "public"."journey_milestones" USING "btree" ("is_active");



CREATE INDEX "journey_milestones_model_idx" ON "public"."journey_milestones" USING "btree" ("journey_model_id");



CREATE INDEX "journey_milestones_model_position_idx" ON "public"."journey_milestones" USING "btree" ("journey_model_id", "position");



CREATE INDEX "journey_models_church_id_idx" ON "public"."journey_models" USING "btree" ("church_id");



CREATE UNIQUE INDEX "journey_models_one_default_per_church_idx" ON "public"."journey_models" USING "btree" ("church_id") WHERE (("is_default" = true) AND ("status" = 'active'::"text"));



CREATE INDEX "journey_models_status_idx" ON "public"."journey_models" USING "btree" ("status");



CREATE INDEX "next_steps_cancelled_by_auth_user_idx" ON "public"."next_steps" USING "btree" ("cancelled_by_auth_user_id");



CREATE INDEX "next_steps_church_idx" ON "public"."next_steps" USING "btree" ("church_id");



CREATE INDEX "next_steps_created_by_auth_user_idx" ON "public"."next_steps" USING "btree" ("created_by_auth_user_id");



CREATE UNIQUE INDEX "next_steps_creator_request_unique_idx" ON "public"."next_steps" USING "btree" ("created_by_auth_user_id", "client_request_id") WHERE (("created_by_auth_user_id" IS NOT NULL) AND ("client_request_id" IS NOT NULL));



CREATE INDEX "next_steps_due_at_idx" ON "public"."next_steps" USING "btree" ("due_at");



CREATE INDEX "next_steps_journey_idx" ON "public"."next_steps" USING "btree" ("person_journey_id");



CREATE UNIQUE INDEX "next_steps_open_action_unique_idx" ON "public"."next_steps" USING "btree" ("person_id", "action_key", "source_event_id") WHERE (("action_key" IS NOT NULL) AND ("source_event_id" IS NOT NULL) AND ("status" = ANY (ARRAY['pending'::"text", 'in_progress'::"text"])));



CREATE INDEX "next_steps_origin_idx" ON "public"."next_steps" USING "btree" ("origin");



CREATE INDEX "next_steps_person_idx" ON "public"."next_steps" USING "btree" ("person_id");



CREATE INDEX "next_steps_person_status_idx" ON "public"."next_steps" USING "btree" ("person_id", "status");



CREATE INDEX "next_steps_priority_idx" ON "public"."next_steps" USING "btree" ("priority");



CREATE INDEX "next_steps_responsible_idx" ON "public"."next_steps" USING "btree" ("responsible_person_id");



CREATE INDEX "next_steps_source_event_idx" ON "public"."next_steps" USING "btree" ("source_event_id");



CREATE INDEX "next_steps_started_by_auth_user_idx" ON "public"."next_steps" USING "btree" ("started_by_auth_user_id");



CREATE INDEX "next_steps_status_idx" ON "public"."next_steps" USING "btree" ("status");



CREATE INDEX "next_steps_status_updated_at_idx" ON "public"."next_steps" USING "btree" ("status_updated_at" DESC);



CREATE INDEX "next_steps_updated_by_auth_user_idx" ON "public"."next_steps" USING "btree" ("updated_by_auth_user_id");



CREATE INDEX "participants_church_id_idx" ON "public"."participants" USING "btree" ("church_id");



CREATE INDEX "participants_person_id_idx" ON "public"."participants" USING "btree" ("person_id");



CREATE INDEX "people_church_id_idx" ON "public"."people" USING "btree" ("church_id");



CREATE INDEX "people_email_idx" ON "public"."people" USING "btree" ("email");



CREATE INDEX "people_full_name_idx" ON "public"."people" USING "btree" ("full_name");



CREATE INDEX "people_identity_email_idx" ON "public"."people" USING "btree" ("church_id", "email_normalized") WHERE ("email_normalized" IS NOT NULL);



CREATE INDEX "people_identity_phone_idx" ON "public"."people" USING "btree" ("church_id", "phone_normalized") WHERE ("phone_normalized" IS NOT NULL);



CREATE INDEX "people_legacy_participant_id_idx" ON "public"."people" USING "btree" ("legacy_participant_id");



CREATE INDEX "people_phone_idx" ON "public"."people" USING "btree" ("phone");



CREATE INDEX "person_journey_milestones_journey_idx" ON "public"."person_journey_milestones" USING "btree" ("person_journey_id");



CREATE INDEX "person_journey_milestones_milestone_idx" ON "public"."person_journey_milestones" USING "btree" ("milestone_id");



CREATE INDEX "person_journey_milestones_status_idx" ON "public"."person_journey_milestones" USING "btree" ("status");



CREATE INDEX "person_journeys_church_idx" ON "public"."person_journeys" USING "btree" ("church_id");



CREATE INDEX "person_journeys_current_milestone_idx" ON "public"."person_journeys" USING "btree" ("current_milestone_id");



CREATE INDEX "person_journeys_model_idx" ON "public"."person_journeys" USING "btree" ("journey_model_id");



CREATE UNIQUE INDEX "person_journeys_one_active_per_person_idx" ON "public"."person_journeys" USING "btree" ("person_id") WHERE ("status" = ANY (ARRAY['not_started'::"text", 'active'::"text", 'paused'::"text"]));



CREATE INDEX "person_journeys_person_idx" ON "public"."person_journeys" USING "btree" ("person_id");



CREATE INDEX "person_journeys_status_idx" ON "public"."person_journeys" USING "btree" ("status");



CREATE INDEX "results_church_id_idx" ON "public"."results" USING "btree" ("church_id");



CREATE UNIQUE INDEX "results_participant_id_unique_idx" ON "public"."results" USING "btree" ("participant_id");



CREATE INDEX "results_person_id_idx" ON "public"."results" USING "btree" ("person_id");



CREATE OR REPLACE TRIGGER "before_next_steps_sync_audit" BEFORE INSERT OR UPDATE ON "public"."next_steps" FOR EACH ROW EXECUTE FUNCTION "public"."sync_next_step_audit_fields"();



CREATE OR REPLACE TRIGGER "before_next_steps_validate_responsible" BEFORE INSERT OR UPDATE OF "responsible_person_id", "church_id" ON "public"."next_steps" FOR EACH ROW EXECUTE FUNCTION "public"."validate_next_step_responsible_membership"();



ALTER TABLE ONLY "public"."church_memberships"
    ADD CONSTRAINT "church_memberships_auth_user_id_fkey" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id") ON UPDATE CASCADE ON DELETE CASCADE;



ALTER TABLE ONLY "public"."church_memberships"
    ADD CONSTRAINT "church_memberships_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."church_memberships"
    ADD CONSTRAINT "church_memberships_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."church_team_audit_logs"
    ADD CONSTRAINT "church_team_audit_logs_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."church_team_audit_logs"
    ADD CONSTRAINT "church_team_audit_logs_target_membership_id_fkey" FOREIGN KEY ("target_membership_id") REFERENCES "public"."church_memberships"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."journey_event_types"
    ADD CONSTRAINT "journey_event_types_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE CASCADE;



ALTER TABLE ONLY "public"."journey_events"
    ADD CONSTRAINT "journey_events_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journey_events"
    ADD CONSTRAINT "journey_events_corrected_event_id_fkey" FOREIGN KEY ("corrected_event_id") REFERENCES "public"."journey_events"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."journey_events"
    ADD CONSTRAINT "journey_events_created_by_person_id_fkey" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."journey_events"
    ADD CONSTRAINT "journey_events_event_type_id_fkey" FOREIGN KEY ("event_type_id") REFERENCES "public"."journey_event_types"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journey_events"
    ADD CONSTRAINT "journey_events_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journey_events"
    ADD CONSTRAINT "journey_events_person_journey_id_fkey" FOREIGN KEY ("person_journey_id") REFERENCES "public"."person_journeys"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."journey_milestones"
    ADD CONSTRAINT "journey_milestones_journey_model_id_fkey" FOREIGN KEY ("journey_model_id") REFERENCES "public"."journey_models"("id") ON UPDATE CASCADE ON DELETE CASCADE;



ALTER TABLE ONLY "public"."journey_models"
    ADD CONSTRAINT "journey_models_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_cancelled_by_auth_user_id_fkey" FOREIGN KEY ("cancelled_by_auth_user_id") REFERENCES "auth"."users"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_completed_by_auth_user_id_fkey" FOREIGN KEY ("completed_by_auth_user_id") REFERENCES "auth"."users"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_completed_by_person_id_fkey" FOREIGN KEY ("completed_by_person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_created_by_auth_user_id_fkey" FOREIGN KEY ("created_by_auth_user_id") REFERENCES "auth"."users"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_created_by_person_id_fkey" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_milestone_id_fkey" FOREIGN KEY ("milestone_id") REFERENCES "public"."journey_milestones"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_person_journey_id_fkey" FOREIGN KEY ("person_journey_id") REFERENCES "public"."person_journeys"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_responsible_person_id_fkey" FOREIGN KEY ("responsible_person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_source_event_id_fkey" FOREIGN KEY ("source_event_id") REFERENCES "public"."journey_events"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_started_by_auth_user_id_fkey" FOREIGN KEY ("started_by_auth_user_id") REFERENCES "auth"."users"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."next_steps"
    ADD CONSTRAINT "next_steps_updated_by_auth_user_id_fkey" FOREIGN KEY ("updated_by_auth_user_id") REFERENCES "auth"."users"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."participants"
    ADD CONSTRAINT "participants_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."participants"
    ADD CONSTRAINT "participants_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."people"
    ADD CONSTRAINT "people_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."people"
    ADD CONSTRAINT "people_legacy_participant_id_fkey" FOREIGN KEY ("legacy_participant_id") REFERENCES "public"."participants"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."people"
    ADD CONSTRAINT "people_primary_leader_id_fkey" FOREIGN KEY ("primary_leader_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."person_journey_milestones"
    ADD CONSTRAINT "person_journey_milestones_completed_by_fkey" FOREIGN KEY ("completed_by") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."person_journey_milestones"
    ADD CONSTRAINT "person_journey_milestones_milestone_id_fkey" FOREIGN KEY ("milestone_id") REFERENCES "public"."journey_milestones"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."person_journey_milestones"
    ADD CONSTRAINT "person_journey_milestones_person_journey_id_fkey" FOREIGN KEY ("person_journey_id") REFERENCES "public"."person_journeys"("id") ON UPDATE CASCADE ON DELETE CASCADE;



ALTER TABLE ONLY "public"."person_journeys"
    ADD CONSTRAINT "person_journeys_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."person_journeys"
    ADD CONSTRAINT "person_journeys_current_milestone_id_fkey" FOREIGN KEY ("current_milestone_id") REFERENCES "public"."journey_milestones"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."person_journeys"
    ADD CONSTRAINT "person_journeys_journey_model_id_fkey" FOREIGN KEY ("journey_model_id") REFERENCES "public"."journey_models"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."person_journeys"
    ADD CONSTRAINT "person_journeys_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."person_journeys"
    ADD CONSTRAINT "person_journeys_responsible_person_id_fkey" FOREIGN KEY ("responsible_person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."results"
    ADD CONSTRAINT "results_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "public"."churches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."results"
    ADD CONSTRAINT "results_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."results"
    ADD CONSTRAINT "results_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."user_profiles"
    ADD CONSTRAINT "user_profiles_auth_user_id_fkey" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id") ON UPDATE CASCADE ON DELETE CASCADE;



CREATE POLICY "Acesso completo aos administradores para admins autenticados" ON "public"."admins" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."admins" "admins_1"
  WHERE ("admins_1"."email" = ("auth"."jwt"() ->> 'email'::"text")))));



CREATE POLICY "Acesso completo aos participantes para admins autenticados" ON "public"."participants" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."admins"
  WHERE ("admins"."email" = ("auth"."jwt"() ->> 'email'::"text")))));



CREATE POLICY "Acesso completo aos resultados para admins autenticados" ON "public"."results" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."admins"
  WHERE ("admins"."email" = ("auth"."jwt"() ->> 'email'::"text")))));



CREATE POLICY "Permitir inserções públicas de participantes" ON "public"."participants" FOR INSERT WITH CHECK (true);



CREATE POLICY "Permitir inserções públicas de resultados" ON "public"."results" FOR INSERT WITH CHECK (true);



CREATE POLICY "Permitir leitura pública de administradores" ON "public"."admins" FOR SELECT USING (true);



ALTER TABLE "public"."admins" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."church_memberships" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "church_memberships_select_own" ON "public"."church_memberships" FOR SELECT TO "authenticated" USING (("auth_user_id" = ( SELECT "auth"."uid"() AS "uid")));



ALTER TABLE "public"."church_team_audit_logs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "church_team_audit_logs_select" ON "public"."church_team_audit_logs" FOR SELECT TO "authenticated" USING ("public"."has_church_role"("church_id", ARRAY['owner'::"text", 'administrator'::"text"]));



ALTER TABLE "public"."churches" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "churches_select_active_members" ON "public"."churches" FOR SELECT TO "authenticated" USING (( SELECT "public"."has_active_church_membership"("churches"."id") AS "has_active_church_membership"));



ALTER TABLE "public"."journey_event_types" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "journey_event_types_select_available" ON "public"."journey_event_types" FOR SELECT TO "authenticated" USING ((("church_id" IS NULL) OR ( SELECT "public"."has_active_church_membership"("journey_event_types"."church_id") AS "has_active_church_membership")));



ALTER TABLE "public"."journey_events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "journey_events_select_full_access_roles" ON "public"."journey_events" FOR SELECT TO "authenticated" USING (( SELECT "public"."has_church_role"("journey_events"."church_id", ARRAY['owner'::"text", 'administrator'::"text", 'pastor'::"text"]) AS "has_church_role"));



ALTER TABLE "public"."journey_milestones" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "journey_milestones_select_full_access_roles" ON "public"."journey_milestones" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."journey_models" "jm"
  WHERE (("jm"."id" = "journey_milestones"."journey_model_id") AND ( SELECT "public"."has_church_role"("jm"."church_id", ARRAY['owner'::"text", 'administrator'::"text", 'pastor'::"text"]) AS "has_church_role")))));



ALTER TABLE "public"."journey_models" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "journey_models_select_full_access_roles" ON "public"."journey_models" FOR SELECT TO "authenticated" USING (( SELECT "public"."has_church_role"("journey_models"."church_id", ARRAY['owner'::"text", 'administrator'::"text", 'pastor'::"text"]) AS "has_church_role"));



ALTER TABLE "public"."next_steps" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "next_steps_select_full_access_roles" ON "public"."next_steps" FOR SELECT TO "authenticated" USING (( SELECT "public"."has_church_role"("next_steps"."church_id", ARRAY['owner'::"text", 'administrator'::"text", 'pastor'::"text"]) AS "has_church_role"));



ALTER TABLE "public"."participants" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."people" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "people_select_full_access_roles" ON "public"."people" FOR SELECT TO "authenticated" USING (( SELECT "public"."has_church_role"("people"."church_id", ARRAY['owner'::"text", 'administrator'::"text", 'pastor'::"text"]) AS "has_church_role"));



ALTER TABLE "public"."person_journey_milestones" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "person_journey_milestones_select_full_access_roles" ON "public"."person_journey_milestones" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."person_journeys" "pj"
  WHERE (("pj"."id" = "person_journey_milestones"."person_journey_id") AND ( SELECT "public"."has_church_role"("pj"."church_id", ARRAY['owner'::"text", 'administrator'::"text", 'pastor'::"text"]) AS "has_church_role")))));



ALTER TABLE "public"."person_journeys" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "person_journeys_select_full_access_roles" ON "public"."person_journeys" FOR SELECT TO "authenticated" USING (( SELECT "public"."has_church_role"("person_journeys"."church_id", ARRAY['owner'::"text", 'administrator'::"text", 'pastor'::"text"]) AS "has_church_role"));



ALTER TABLE "public"."results" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_profiles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "user_profiles_select_own" ON "public"."user_profiles" FOR SELECT TO "authenticated" USING (("auth_user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "user_profiles_update_own" ON "public"."user_profiles" FOR UPDATE TO "authenticated" USING (("auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("auth_user_id" = ( SELECT "auth"."uid"() AS "uid")));



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."assign_journey_responsible"("target_person_journey_id" "uuid", "target_membership_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."assign_journey_responsible"("target_person_journey_id" "uuid", "target_membership_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."assign_journey_responsible"("target_person_journey_id" "uuid", "target_membership_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."assign_journey_responsible"("target_person_journey_id" "uuid", "target_membership_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."change_next_step_status"("target_next_step_id" "uuid", "target_status" "text", "cancel_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."change_next_step_status"("target_next_step_id" "uuid", "target_status" "text", "cancel_reason" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."change_next_step_status"("target_next_step_id" "uuid", "target_status" "text", "cancel_reason" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."change_next_step_status"("target_next_step_id" "uuid", "target_status" "text", "cancel_reason" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."complete_journey_milestone"("target_person_journey_id" "uuid", "target_milestone_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."complete_journey_milestone"("target_person_journey_id" "uuid", "target_milestone_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."complete_journey_milestone"("target_person_journey_id" "uuid", "target_milestone_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."complete_journey_milestone"("target_person_journey_id" "uuid", "target_milestone_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."complete_spiritual_gifts_assessment"("target_participant_id" "uuid", "target_access_token" "uuid", "submitted_answers" "jsonb", "submitted_scores" "jsonb", "submitted_top_gifts" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."complete_spiritual_gifts_assessment"("target_participant_id" "uuid", "target_access_token" "uuid", "submitted_answers" "jsonb", "submitted_scores" "jsonb", "submitted_top_gifts" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."complete_spiritual_gifts_assessment"("target_participant_id" "uuid", "target_access_token" "uuid", "submitted_answers" "jsonb", "submitted_scores" "jsonb", "submitted_top_gifts" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."complete_spiritual_gifts_assessment"("target_participant_id" "uuid", "target_access_token" "uuid", "submitted_answers" "jsonb", "submitted_scores" "jsonb", "submitted_top_gifts" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_manual_next_step"("target_person_id" "uuid", "step_title" "text", "client_request_id" "uuid", "step_description" "text", "step_reason" "text", "step_priority" "text", "step_due_at" timestamp with time zone, "target_responsible_person_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_manual_next_step"("target_person_id" "uuid", "step_title" "text", "client_request_id" "uuid", "step_description" "text", "step_reason" "text", "step_priority" "text", "step_due_at" timestamp with time zone, "target_responsible_person_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."create_manual_next_step"("target_person_id" "uuid", "step_title" "text", "client_request_id" "uuid", "step_description" "text", "step_reason" "text", "step_priority" "text", "step_due_at" timestamp with time zone, "target_responsible_person_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_manual_next_step"("target_person_id" "uuid", "step_title" "text", "client_request_id" "uuid", "step_description" "text", "step_reason" "text", "step_priority" "text", "step_due_at" timestamp with time zone, "target_responsible_person_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."handle_new_auth_user"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_auth_user"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_auth_user"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_active_church_membership"("target_church_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_active_church_membership"("target_church_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."has_active_church_membership"("target_church_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_active_church_membership"("target_church_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_church_role"("target_church_id" "uuid", "allowed_roles" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_church_role"("target_church_id" "uuid", "allowed_roles" "text"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."has_church_role"("target_church_id" "uuid", "allowed_roles" "text"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_church_role"("target_church_id" "uuid", "allowed_roles" "text"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."lookup_auth_user_id_by_email"("target_email" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."lookup_auth_user_id_by_email"("target_email" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."lookup_auth_user_id_by_email"("target_email" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."lookup_auth_user_id_by_email"("target_email" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."mark_team_invitation_accepted"() TO "anon";
GRANT ALL ON FUNCTION "public"."mark_team_invitation_accepted"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_team_invitation_accepted"() TO "service_role";



GRANT ALL ON FUNCTION "public"."normalize_identity_email"("input_email" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."normalize_identity_email"("input_email" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."normalize_identity_email"("input_email" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."normalize_identity_phone"("input_phone" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."normalize_identity_phone"("input_phone" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."normalize_identity_phone"("input_phone" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."start_spiritual_gifts_assessment"("target_church_id" "uuid", "submitted_name" "text", "submitted_phone" "text", "submitted_email" "text", "submitted_church_name" "text", "submitted_city" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."start_spiritual_gifts_assessment"("target_church_id" "uuid", "submitted_name" "text", "submitted_phone" "text", "submitted_email" "text", "submitted_church_name" "text", "submitted_city" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."start_spiritual_gifts_assessment"("target_church_id" "uuid", "submitted_name" "text", "submitted_phone" "text", "submitted_email" "text", "submitted_church_name" "text", "submitted_city" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."start_spiritual_gifts_assessment"("target_church_id" "uuid", "submitted_name" "text", "submitted_phone" "text", "submitted_email" "text", "submitted_church_name" "text", "submitted_city" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."sync_next_step_audit_fields"() TO "anon";
GRANT ALL ON FUNCTION "public"."sync_next_step_audit_fields"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."sync_next_step_audit_fields"() TO "service_role";



GRANT ALL ON FUNCTION "public"."validate_next_step_responsible_membership"() TO "anon";
GRANT ALL ON FUNCTION "public"."validate_next_step_responsible_membership"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."validate_next_step_responsible_membership"() TO "service_role";



GRANT ALL ON TABLE "public"."admins" TO "anon";
GRANT ALL ON TABLE "public"."admins" TO "authenticated";
GRANT ALL ON TABLE "public"."admins" TO "service_role";



GRANT ALL ON TABLE "public"."church_memberships" TO "anon";
GRANT ALL ON TABLE "public"."church_memberships" TO "authenticated";
GRANT ALL ON TABLE "public"."church_memberships" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."church_team_audit_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."church_team_audit_logs" TO "service_role";



GRANT ALL ON TABLE "public"."churches" TO "anon";
GRANT ALL ON TABLE "public"."churches" TO "authenticated";
GRANT ALL ON TABLE "public"."churches" TO "service_role";



GRANT ALL ON TABLE "public"."journey_event_types" TO "anon";
GRANT ALL ON TABLE "public"."journey_event_types" TO "authenticated";
GRANT ALL ON TABLE "public"."journey_event_types" TO "service_role";



GRANT ALL ON TABLE "public"."journey_events" TO "anon";
GRANT ALL ON TABLE "public"."journey_events" TO "authenticated";
GRANT ALL ON TABLE "public"."journey_events" TO "service_role";



GRANT ALL ON TABLE "public"."journey_milestones" TO "anon";
GRANT ALL ON TABLE "public"."journey_milestones" TO "authenticated";
GRANT ALL ON TABLE "public"."journey_milestones" TO "service_role";



GRANT ALL ON TABLE "public"."journey_models" TO "anon";
GRANT ALL ON TABLE "public"."journey_models" TO "authenticated";
GRANT ALL ON TABLE "public"."journey_models" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."next_steps" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."next_steps" TO "authenticated";
GRANT ALL ON TABLE "public"."next_steps" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."participants" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."participants" TO "authenticated";
GRANT ALL ON TABLE "public"."participants" TO "service_role";



GRANT ALL ON TABLE "public"."people" TO "anon";
GRANT ALL ON TABLE "public"."people" TO "authenticated";
GRANT ALL ON TABLE "public"."people" TO "service_role";



GRANT ALL ON TABLE "public"."person_journey_milestones" TO "anon";
GRANT ALL ON TABLE "public"."person_journey_milestones" TO "authenticated";
GRANT ALL ON TABLE "public"."person_journey_milestones" TO "service_role";



GRANT ALL ON TABLE "public"."person_journeys" TO "anon";
GRANT ALL ON TABLE "public"."person_journeys" TO "authenticated";
GRANT ALL ON TABLE "public"."person_journeys" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."results" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."results" TO "authenticated";
GRANT ALL ON TABLE "public"."results" TO "service_role";



GRANT ALL ON TABLE "public"."user_profiles" TO "anon";
GRANT ALL ON TABLE "public"."user_profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."user_profiles" TO "service_role";























-- Application trigger attached to the Supabase-managed auth.users table.
DROP TRIGGER IF EXISTS "after_auth_user_confirms_team_invitation" ON "auth"."users";
CREATE TRIGGER "after_auth_user_confirms_team_invitation" AFTER UPDATE OF "email_confirmed_at" ON "auth"."users" FOR EACH ROW EXECUTE FUNCTION "public"."mark_team_invitation_accepted"();
DROP TRIGGER IF EXISTS "on_auth_user_created_create_profile" ON "auth"."users";
CREATE TRIGGER "on_auth_user_created_create_profile" AFTER INSERT ON "auth"."users" FOR EACH ROW EXECUTE FUNCTION "public"."handle_new_auth_user"();
