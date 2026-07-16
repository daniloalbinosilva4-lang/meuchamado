begin;

-- ============================================================
-- MEU CHAMADO
-- BASELINE VERSIONADO DOS RPCs LEGADOS DO TESTE DE DONS
--
-- Origem:
-- definição SQL exportada do Supabase atual, sem dados,
-- chaves ou segredos.
--
-- IMPORTANTE:
-- Este arquivo reproduz o estado atual dos RPCs e dos grants.
-- Ele NÃO realiza o corte definitivo para a sessão pública
-- segura. A remoção do acesso direto de anon/authenticated
-- deverá ocorrer em uma migração de cutover separada, somente
-- após a ativação coordenada da nova API.
-- ============================================================


-- ============================================================
-- 1. INICIAR TESTE DE DONS
-- ============================================================

CREATE OR REPLACE FUNCTION public.start_spiritual_gifts_assessment(target_church_id uuid, submitted_name text, submitted_phone text, submitted_email text, submitted_church_name text DEFAULT NULL::text, submitted_city text DEFAULT NULL::text) RETURNS TABLE(participant_id uuid, person_id uuid, access_token uuid, reused_existing_person boolean, identity_review_required boolean) LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$declare  clean_name text;  clean_email text;  clean_phone text;  normalized_email text;  normalized_phone text;  both_candidate_id uuid;  email_candidate_id uuid;  phone_candidate_id uuid;  candidate_email text;  candidate_phone text;  selected_person_id uuid;  created_participant_id uuid;  generated_access_token uuid;  default_model_id uuid;  first_milestone_id uuid;  selected_journey_id uuid;  reused_person boolean := false;  review_required boolean := false;begin  clean_name := trim(coalesce(submitted_name, ''));  clean_email := lower(trim(coalesce(submitted_email, '')));  clean_phone := trim(coalesce(submitted_phone, ''));  normalized_email :=    public.normalize_identity_email(clean_email);  normalized_phone :=    public.normalize_identity_phone(clean_phone);  if clean_name = '' or length(clean_name) < 2 then    raise exception 'Nome inválido.';  end if;  if length(clean_name) > 150 then    raise exception 'O nome informado é muito longo.';  end if;  if normalized_email is null     or normalized_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then    raise exception 'E-mail inválido.';  end if;  if normalized_phone is null     or length(normalized_phone) not between 10 and 11 then    raise exception 'Telefone inválido.';  end if;  if not exists (    select 1    from public.churches c    where c.id = target_church_id      and c.status in ('active', 'trial')  ) then    raise exception 'Igreja inválida ou inativa.';  end if;  select p.id  into both_candidate_id  from public.people p  where p.church_id = target_church_id    and p.situation <> 'archived'    and p.email_normalized = normalized_email    and p.phone_normalized = normalized_phone  order by    (      select count(*)      from public.results r      where r.person_id = p.id    ) desc,    (      select count(*)      from public.journey_events je      where je.person_id = p.id        and je.status = 'valid'    ) desc,    (      case when p.email is not null then 1 else 0 end      +      case when p.phone is not null then 1 else 0 end      +      case when p.city is not null then 1 else 0 end    ) desc,    p.created_at asc  limit 1;  if both_candidate_id is not null then    selected_person_id := both_candidate_id;    reused_person := true;  else    select p.id    into email_candidate_id    from public.people p    where p.church_id = target_church_id      and p.situation <> 'archived'      and p.email_normalized = normalized_email    order by      (        select count(*)        from public.results r        where r.person_id = p.id      ) desc,      (        select count(*)        from public.journey_events je        where je.person_id = p.id          and je.status = 'valid'      ) desc,      p.created_at asc    limit 1;    select p.id    into phone_candidate_id    from public.people p    where p.church_id = target_church_id      and p.situation <> 'archived'      and p.phone_normalized = normalized_phone    order by      (        select count(*)        from public.results r        where r.person_id = p.id      ) desc,      (        select count(*)        from public.journey_events je        where je.person_id = p.id          and je.status = 'valid'      ) desc,      p.created_at asc    limit 1;    if email_candidate_id is not null       and phone_candidate_id is not null       and email_candidate_id = phone_candidate_id then      selected_person_id := email_candidate_id;      reused_person := true;    elsif email_candidate_id is not null          and phone_candidate_id is null then      select p.phone_normalized      into candidate_phone      from public.people p      where p.id = email_candidate_id;      if candidate_phone is null then        selected_person_id := email_candidate_id;        reused_person := true;      else        review_required := true;      end if;    elsif phone_candidate_id is not null          and email_candidate_id is null then      select p.email_normalized      into candidate_email      from public.people p      where p.id = phone_candidate_id;      if candidate_email is null then        selected_person_id := phone_candidate_id;        reused_person := true;      else        review_required := true;      end if;    elsif email_candidate_id is not null          or phone_candidate_id is not null then      review_required := true;    end if;  end if;  if selected_person_id is null then    insert into public.people (      church_id,      full_name,      email,      phone,      city,      origin,      situation,      metadata    )    values (      target_church_id,      clean_name,      clean_email,      clean_phone,      nullif(trim(coalesce(submitted_city, '')), ''),      'public_spiritual_gifts_test',      'visitor',      jsonb_strip_nulls(        jsonb_build_object(          'created_by',          'public_spiritual_gifts_test',          'identity_review_required',          review_required,          'submitted_church_name',          nullif(            trim(coalesce(submitted_church_name, '')),            ''          ),          'possible_email_candidate_id',          email_candidate_id,          'possible_phone_candidate_id',          phone_candidate_id        )      )    )    returning id    into selected_person_id;  else    update public.people    set      email = case        when email is null or trim(email) = ''        then clean_email        else email      end,      phone = case        when phone is null or trim(phone) = ''        then clean_phone        else phone      end,      city = case        when city is null or trim(city) = ''        then nullif(          trim(coalesce(submitted_city, '')),          ''        )        else city      end,      metadata = coalesce(metadata, '{}'::jsonb)        || jsonb_build_object(          'last_public_test_started_at',          now()        ),      updated_at = now()    where id = selected_person_id;  end if;  select jm.id  into default_model_id  from public.journey_models jm  where jm.church_id = target_church_id    and jm.is_default = true    and jm.status = 'active'  order by jm.created_at  limit 1;  if default_model_id is not null then    select jmi.id    into first_milestone_id    from public.journey_milestones jmi    where jmi.journey_model_id = default_model_id      and jmi.is_active = true    order by jmi.position    limit 1;    select pj.id    into selected_journey_id    from public.person_journeys pj    where pj.person_id = selected_person_id      and pj.journey_model_id = default_model_id    order by pj.created_at    limit 1;    if selected_journey_id is null then      insert into public.person_journeys (        church_id,        person_id,        journey_model_id,        current_milestone_id,        status,        started_at,        last_progress_at,        progress_percent,        metadata      )      values (        target_church_id,        selected_person_id,        default_model_id,        first_milestone_id,        'active',        now(),        now(),        0,        jsonb_build_object(          'created_by',          'public_spiritual_gifts_test'        )      )      returning id      into selected_journey_id;    end if;    insert into public.person_journey_milestones (      person_journey_id,      milestone_id,      status,      started_at,      completion_source,      metadata    )    select      selected_journey_id,      milestone.id,      case        when milestone.id = first_milestone_id        then 'in_progress'        else 'pending'      end,      case        when milestone.id = first_milestone_id        then now()        else null      end,      case        when milestone.id = first_milestone_id        then 'module'        else null      end,      jsonb_build_object(        'created_by',        'public_spiritual_gifts_test'      )    from public.journey_milestones milestone    where milestone.journey_model_id = default_model_id      and milestone.is_active = true    on conflict (      person_journey_id,      milestone_id    )    do nothing;  end if;  generated_access_token := gen_random_uuid();  insert into public.participants (    id,    person_id,    church_id,    name,    whatsapp,    email,    church,    city,    public_access_token  )  values (    gen_random_uuid(),    selected_person_id,    target_church_id,    clean_name,    clean_phone,    clean_email,    nullif(      trim(coalesce(submitted_church_name, '')),      ''    ),    nullif(      trim(coalesce(submitted_city, '')),      ''    ),    generated_access_token  )  returning id  into created_participant_id;  return query  select    created_participant_id,    selected_person_id,    generated_access_token,    reused_person,    review_required;end;$function$;


revoke all
on function public.start_spiritual_gifts_assessment(uuid, text, text, text, text, text)
from public;


grant execute
on function public.start_spiritual_gifts_assessment(uuid, text, text, text, text, text)
to anon, authenticated, service_role;


-- ============================================================
-- 2. CONCLUIR TESTE DE DONS
-- ============================================================

CREATE OR REPLACE FUNCTION public.complete_spiritual_gifts_assessment(target_participant_id uuid, target_access_token uuid, submitted_answers jsonb, submitted_scores jsonb, submitted_top_gifts jsonb) RETURNS TABLE(result_id uuid, person_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$declare  linked_person_id uuid;  linked_church_id uuid;  active_journey_id uuid;  gifts_event_type_id uuid;  saved_result_id uuid;  answers_count integer;  scores_count integer;begin  select    p.person_id,    p.church_id  into    linked_person_id,    linked_church_id  from public.participants p  where p.id = target_participant_id    and p.public_access_token = target_access_token  for update;  if not found then    raise exception      'Tentativa inválida ou token de acesso incorreto.';  end if;  if jsonb_typeof(submitted_answers) <> 'object' then    raise exception 'Formato inválido das respostas.';  end if;  if jsonb_typeof(submitted_scores) <> 'object' then    raise exception 'Formato inválido das pontuações.';  end if;  if jsonb_typeof(submitted_top_gifts) <> 'array' then    raise exception 'Formato inválido dos dons ordenados.';  end if;  select count(*)  into answers_count  from jsonb_object_keys(submitted_answers);  if answers_count <> 90 then    raise exception      'Quantidade inválida de respostas. Esperado: 90. Encontrado: %',      answers_count;  end if;  if exists (    select 1    from jsonb_each_text(submitted_answers)    where value !~ '^[0-3]$'  ) then    raise exception      'As respostas devem possuir valores entre 0 e 3.';  end if;  select count(*)  into scores_count  from jsonb_object_keys(submitted_scores);  if scores_count <> 18 then    raise exception      'Quantidade inválida de pontuações. Esperado: 18. Encontrado: %',      scores_count;  end if;  if exists (    select 1    from jsonb_each_text(submitted_scores)    where value !~ '^(100|[0-9]{1,2})$'  ) then    raise exception      'As porcentagens devem estar entre 0 e 100.';  end if;  if jsonb_array_length(submitted_top_gifts) <> 18 then    raise exception      'A lista ordenada deve possuir os 18 dons.';  end if;  insert into public.results (    participant_id,    person_id,    church_id,    answers,    scores,    top_gifts  )  values (    target_participant_id,    linked_person_id,    linked_church_id,    submitted_answers,    submitted_scores,    submitted_top_gifts  )  on conflict (participant_id)  do update set    person_id = excluded.person_id,    church_id = excluded.church_id,    answers = excluded.answers,    scores = excluded.scores,    top_gifts = excluded.top_gifts  returning id  into saved_result_id;  update public.participants  set completed_at = coalesce(completed_at, now())  where id = target_participant_id;  select jet.id  into gifts_event_type_id  from public.journey_event_types jet  where jet.church_id is null    and jet.internal_key =      'spiritual_gifts_test_completed'    and jet.is_active = true  order by jet.created_at  limit 1;  if gifts_event_type_id is null then    raise exception      'O tipo de evento do Teste de Dons não foi encontrado.';  end if;  select pj.id  into active_journey_id  from public.person_journeys pj  where pj.person_id = linked_person_id    and pj.status in (      'not_started',      'active',      'paused'    )  order by    case when pj.status = 'active' then 0 else 1 end,    pj.created_at desc  limit 1;  insert into public.journey_events (    church_id,    person_id,    person_journey_id,    event_type_id,    title,    description,    occurred_at,    origin,    source_table,    source_record_id,    visibility,    status,    metadata  )  values (    linked_church_id,    linked_person_id,    active_journey_id,    gifts_event_type_id,    'Teste de Dons concluído',    'A pessoa concluiu o Teste de Dons Espirituais.',    now(),    'assessments',    'results',    saved_result_id::text,    'person',    'valid',    jsonb_build_object(      'assessment',      'spiritual_gifts',      'scores',      submitted_scores,      'top_gifts',      submitted_top_gifts    )  )  on conflict (    source_table,    source_record_id  )  do update set    metadata = excluded.metadata,    updated_at = now();  return query  select    saved_result_id,    linked_person_id;end;$function$;


revoke all
on function public.complete_spiritual_gifts_assessment(uuid, uuid, jsonb, jsonb, jsonb)
from public;


grant execute
on function public.complete_spiritual_gifts_assessment(uuid, uuid, jsonb, jsonb, jsonb)
to anon, authenticated, service_role;


commit;


-- ============================================================
-- VALIDAÇÃO LOCAL
-- ============================================================

select
  p.proname as function_name,
  pg_get_userbyid(p.proowner) as owner_name,
  p.prosecdef as security_definer,
  coalesce(
    array_to_string(p.proconfig, ','),
    ''
  ) as function_settings,

  has_function_privilege(
    'anon',
    p.oid,
    'EXECUTE'
  ) as anon_can_execute,

  has_function_privilege(
    'authenticated',
    p.oid,
    'EXECUTE'
  ) as authenticated_can_execute,

  has_function_privilege(
    'service_role',
    p.oid,
    'EXECUTE'
  ) as service_role_can_execute

from pg_proc p
join pg_namespace n
  on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'start_spiritual_gifts_assessment',
    'complete_spiritual_gifts_assessment'
  )
order by p.proname;
