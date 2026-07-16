begin;

create extension if not exists pgtap with schema extensions;

select plan(60);

select is(
  octet_length(decode(repeat('ab', 32), 'hex')),
  32,
  'hex digest decodes to exactly 32 bytes'
);

select is(
  encode(('\x' || repeat('ab', 32))::bytea, 'hex'),
  repeat('ab', 32),
  'PostgreSQL bytea accepts the Node hexadecimal transport format'
);

select throws_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('ab', 31), 'hex'),
    now() + interval '1 day',
    now() + interval '2 days'
  )$$,
  '28000',
  'Public result session is not authorized.',
  '31-byte digests are rejected'
);

select lives_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('01', 32), 'hex'),
    now() + interval '30 days',
    now() + interval '90 days'
  )$$,
  'valid session can be created'
);

select is(
  (select count(*) from private.public_result_sessions
   where token_digest = decode(repeat('01', 32), 'hex')),
  1::bigint,
  'one session is stored for its digest'
);

select is(
  (select status from private.public_result_sessions
   where token_digest = decode(repeat('01', 32), 'hex')),
  'active',
  'new session starts active'
);

select ok(
  (select created_at <= last_seen_at
     and idle_expires_at > created_at
     and absolute_expires_at > idle_expires_at
   from private.public_result_sessions
   where token_digest = decode(repeat('01', 32), 'hex')),
  'session timestamps have the expected initial ordering'
);

select lives_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('01', 32), 'hex'),
    now() + interval '29 days',
    now() + interval '89 days'
  )$$,
  'sequential ensure is idempotent'
);

select is(
  (select count(*) from private.public_result_sessions
   where token_digest = decode(repeat('01', 32), 'hex')),
  1::bigint,
  'sequential ensure does not duplicate the session'
);

select throws_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('02', 32), 'hex'),
    now() - interval '1 second',
    now() + interval '1 day'
  )$$,
  '28000',
  'Public result session is not authorized.',
  'past idle expiry is rejected'
);

select lives_ok(
  $$select * from public.start_spiritual_gifts_assessment_with_session(
    decode(repeat('01', 32), 'hex'),
    '10000000-0000-4000-8000-000000000001',
    'Person A', '11999999999', 'a@example.test', 'Local', 'Local'
  )$$,
  'assessment can start with an active session'
);

select is(
  (select count(*) from private.public_result_session_assessments),
  1::bigint,
  'start binds one participant attempt to the session'
);

select ok(
  (select count(*) = 1 from public.people
   where email = 'a@example.test')
  and
  (select count(*) = 1 from public.person_journeys pj
   join public.people p on p.id = pj.person_id
   where p.email = 'a@example.test')
  and
  (select count(*) = 2
   from public.person_journey_milestones pjm
   join public.person_journeys pj
     on pj.id = pjm.person_journey_id
   join public.people p on p.id = pj.person_id
   where p.email = 'a@example.test'),
  'real legacy start creates the person and default journey state'
);

select is(
  (select participant_id
   from public.start_spiritual_gifts_assessment_with_session(
     decode(repeat('01', 32), 'hex'),
     '10000000-0000-4000-8000-000000000001',
     'Person A', '11999999999', 'a@example.test', 'Local', 'Local'
   )),
  (select participant_id
   from private.public_result_session_assessments limit 1),
  'sequential equivalent start returns the open participant attempt'
);

select ok(
  (select count(*) = 1
     and bool_and(
       started_at is not null
       and completed_at is null
       and result_id is null
       and person_id is not null
       and assessment_access_token is not null
     )
   from private.public_result_session_assessments),
  'sequential start keeps one complete open assessment link'
);

create temporary table phase2b_a as
select
  p.id as participant_id,
  p.person_id,
  p.public_access_token as access_token
from public.participants p
where p.email = 'a@example.test'
order by p.created_at
limit 1;

create temporary table phase2b_payload as
with gift_ids as (
  select gift_id, position
  from unnest(array[
    'pastoreio',
    'ensino',
    'sabedoria',
    'conhecimento',
    'exortacao',
    'discernimento',
    'contribuicao',
    'socorro_ajuda',
    'misericordia',
    'missionario_apostolado',
    'evangelismo',
    'hospitalidade',
    'fe',
    'lideranca',
    'administracao',
    'cura',
    'intercessao',
    'servico_pratico'
  ]::text[]) with ordinality as gifts(gift_id, position)
)
select
  (
    select jsonb_object_agg(
      'q' || question_number,
      (question_number - 1) % 4
    )
    from generate_series(1, 90) as questions(question_number)
  ) as answers,
  jsonb_object_agg(gift_id, 50 order by position) as scores,
  jsonb_agg(gift_id order by position) as top_gifts
from gift_ids;

select lives_ok(
  $$select * from public.complete_spiritual_gifts_assessment_with_session(
    decode(repeat('01', 32), 'hex'),
    (select participant_id from phase2b_a),
    (select access_token from phase2b_a),
    (select answers from phase2b_payload),
    (select scores from phase2b_payload),
    (select top_gifts from phase2b_payload)
  )$$,
  'finish accepts the participant and assessment token bound to the session'
);

select ok(
  (select a.result_id is not null and a.completed_at is not null
   from private.public_result_session_assessments a
   where a.participant_id = (select participant_id from phase2b_a)),
  'finish associates a result and completion timestamp'
);

select ok(
  (select r.participant_id = a.participant_id
      and r.person_id = (select person_id from phase2b_a)
   from private.public_result_session_assessments a
   join public.results r on r.id = a.result_id
   where a.participant_id = (select participant_id from phase2b_a)),
  'result identity matches the bound participant and person'
);

select ok(
  (select completed_at is not null
   from public.participants
   where id = (select participant_id from phase2b_a))
  and
  (select count(*) = 1
   from public.journey_events
   where source_table = 'results'
     and source_record_id = (
       select result_id::text
       from private.public_result_session_assessments
       where participant_id = (
         select participant_id from phase2b_a
       )
     )),
  'real legacy finish completes the participant and records one journey event'
);

select lives_ok(
  $$select * from public.complete_spiritual_gifts_assessment_with_session(
    decode(repeat('01', 32), 'hex'),
    (select participant_id from phase2b_a),
    (select access_token from phase2b_a),
    '{"changed":3}'::jsonb,
    '{"changed":99}'::jsonb,
    '["changed"]'::jsonb
  )$$,
  'second finish call is idempotent'
);

select is(
  (select count(*) from public.results
   where participant_id = (select participant_id from phase2b_a)),
  1::bigint,
  'second finish does not create another result'
);

select results_eq(
  $$select scores, top_gifts
    from public.get_latest_public_spiritual_gifts_result(
      decode(repeat('01', 32), 'hex')
    )$$,
  $$select scores, top_gifts from phase2b_payload$$,
  'valid token digest returns only its completed result'
);

select throws_ok(
  $$select *
    from public.get_latest_public_spiritual_gifts_result(
      decode(repeat('03', 32), 'hex')
    )$$,
  '28000',
  'Public result session is not authorized.',
  'unknown digest cannot enumerate results'
);

select lives_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('04', 32), 'hex'),
    now() + interval '30 days',
    now() + interval '90 days'
  )$$,
  'second identity session can be created'
);

select lives_ok(
  $$select * from public.start_spiritual_gifts_assessment_with_session(
    decode(repeat('04', 32), 'hex'),
    '10000000-0000-4000-8000-000000000001',
    'Person B', '11888888888', 'b@example.test', 'Local', 'Local'
  )$$,
  'second identity can start an assessment'
);

create temporary table phase2b_b as
select
  p.id as participant_id,
  p.person_id,
  p.public_access_token as access_token
from public.participants p
where p.email = 'b@example.test'
limit 1;

select throws_ok(
  $$select * from public.complete_spiritual_gifts_assessment_with_session(
    decode(repeat('01', 32), 'hex'),
    (select participant_id from phase2b_b),
    (select access_token from phase2b_b),
    '{}'::jsonb, '{}'::jsonb, '[]'::jsonb
  )$$,
  '28000',
  'Public result session is not authorized.',
  'session A cannot finish participant B assessment'
);

select throws_ok(
  $$update private.public_result_session_assessments
    set result_id = (
      select result_id from private.public_result_session_assessments
      where participant_id = (select participant_id from phase2b_a)
    ), completed_at = now()
    where participant_id = (select participant_id from phase2b_b)$$,
  '23514',
  'Public result assessment link is invalid.',
  'a result cannot be attached to another participant assessment'
);

select throws_ok(
  $$select private.require_active_public_result_session(
    decode(repeat('05', 32), 'hex')
  )$$,
  '28000',
  'Public result session is not authorized.',
  'altered or invalid digest is rejected'
);

select lives_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('06', 32), 'hex'),
    now() + interval '1 day',
    now() + interval '2 days'
  )$$,
  'session for inactivity test is created'
);

update private.public_result_sessions
set created_at = now() - interval '2 days',
    last_seen_at = now() - interval '2 days',
    idle_expires_at = now() - interval '1 second'
where token_digest = decode(repeat('06', 32), 'hex');

select is(
  private.require_active_public_result_session(
    decode(repeat('06', 32), 'hex')
  ),
  null::uuid,
  'idle-expired session is rejected'
);

select is(
  (select status from private.public_result_sessions
   where token_digest = decode(repeat('06', 32), 'hex')),
  'expired',
  'idle expiration is persisted'
);

select is(
  (select count(*) from public.ensure_public_result_session(
    decode(repeat('06', 32), 'hex'),
    now() + interval '1 day',
    now() + interval '2 days'
  )),
  0::bigint,
  'idle-expired session cannot be renewed'
);

select is(
  private.require_active_public_result_session(
    decode(repeat('06', 32), 'hex')
  ),
  null::uuid,
  'later access to idle-expired session stays blocked'
);

select lives_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('07', 32), 'hex'),
    now() + interval '1 day',
    now() + interval '2 days'
  )$$,
  'session for absolute expiry test is created'
);

update private.public_result_sessions
set created_at = now() - interval '3 days',
    last_seen_at = now() - interval '3 days',
    idle_expires_at = now() - interval '2 seconds',
    absolute_expires_at = now() - interval '1 second'
where token_digest = decode(repeat('07', 32), 'hex');

select is(
  private.require_active_public_result_session(
    decode(repeat('07', 32), 'hex')
  ),
  null::uuid,
  'absolute-expired session is rejected'
);

select ok(
  (select status = 'expired' and absolute_expires_at < now()
   from private.public_result_sessions
   where token_digest = decode(repeat('07', 32), 'hex')),
  'absolute expiration is persisted without extending its limit'
);

select is(
  (select count(*) from public.ensure_public_result_session(
    decode(repeat('07', 32), 'hex'),
    now() + interval '1 day',
    now() + interval '2 days'
  )),
  0::bigint,
  'absolute-expired session cannot be renewed'
);

select is(
  private.require_active_public_result_session(
    decode(repeat('07', 32), 'hex')
  ),
  null::uuid,
  'later access to absolute-expired session stays blocked'
);

select lives_ok(
  $$select public.revoke_public_result_session(
    decode(repeat('04', 32), 'hex')
  )$$,
  'active session can be revoked'
);

select is(
  (select status from private.public_result_sessions
   where token_digest = decode(repeat('04', 32), 'hex')),
  'revoked',
  'revocation stores revoked state'
);

select is(
  private.require_active_public_result_session(
    decode(repeat('04', 32), 'hex')
  ),
  null::uuid,
  'revoked session cannot be used again'
);

select ok(
  (select relrowsecurity and relforcerowsecurity
   from pg_class where oid = 'private.public_result_sessions'::regclass),
  'sessions table has RLS enabled and forced'
);

select ok(
  (select relrowsecurity and relforcerowsecurity
   from pg_class where oid = 'private.public_result_session_assessments'::regclass),
  'assessment links table has RLS enabled and forced'
);

select is(
  (select count(*) from pg_policies where schemaname = 'private'),
  0::bigint,
  'private tables intentionally have no direct-access policies'
);

select ok(
  (select rolbypassrls from pg_roles where rolname = 'postgres'),
  'trusted postgres owner has BYPASSRLS'
);

select ok(
  (select bool_and(p.prosecdef)
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'private' and p.proname in (
     'validate_public_result_assessment_link',
     'require_active_public_result_session'
   )) or (n.nspname = 'public' and p.proname in (
     'ensure_public_result_session',
     'start_spiritual_gifts_assessment_with_session',
     'complete_spiritual_gifts_assessment_with_session',
     'get_latest_public_spiritual_gifts_result',
     'revoke_public_result_session'
   ))),
  'all Phase 2B functions are SECURITY DEFINER'
);

select ok(
  (select bool_and(p.proowner = 'postgres'::regrole)
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'private' and p.proname in (
     'validate_public_result_assessment_link',
     'require_active_public_result_session'
   )) or (n.nspname = 'public' and p.proname in (
     'ensure_public_result_session',
     'start_spiritual_gifts_assessment_with_session',
     'complete_spiritual_gifts_assessment_with_session',
     'get_latest_public_spiritual_gifts_result',
     'revoke_public_result_session'
   ))),
  'all Phase 2B functions are owned by postgres'
);

select ok(
  (select bool_and('search_path=""' = any(coalesce(p.proconfig, '{}')))
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'private' and p.proname in (
     'validate_public_result_assessment_link',
     'require_active_public_result_session'
   )) or (n.nspname = 'public' and p.proname in (
     'ensure_public_result_session',
     'start_spiritual_gifts_assessment_with_session',
     'complete_spiritual_gifts_assessment_with_session',
     'get_latest_public_spiritual_gifts_result',
     'revoke_public_result_session'
   ))),
  'all Phase 2B functions pin an empty search_path'
);

select is(
  has_schema_privilege('anon', 'private', 'usage'),
  false,
  'anon has no private schema usage'
);

select is(
  has_schema_privilege('authenticated', 'private', 'usage'),
  false,
  'authenticated has no private schema usage'
);

select is(
  has_table_privilege('anon', 'private.public_result_sessions', 'select,insert,update,delete'),
  false,
  'anon has no private table DML privileges'
);

select is(
  has_table_privilege('authenticated', 'private.public_result_sessions', 'select,insert,update,delete'),
  false,
  'authenticated has no private table DML privileges'
);

select is(
  has_function_privilege(
    'anon',
    'public.ensure_public_result_session(bytea,timestamptz,timestamptz)',
    'execute'
  ),
  false,
  'anon cannot execute ensure'
);

select is(
  has_function_privilege(
    'authenticated',
    'public.ensure_public_result_session(bytea,timestamptz,timestamptz)',
    'execute'
  ),
  false,
  'authenticated cannot execute ensure'
);

select is(
  has_function_privilege(
    'service_role',
    'public.ensure_public_result_session(bytea,timestamptz,timestamptz)',
    'execute'
  ),
  true,
  'service_role can execute ensure'
);

select ok(
  (select count(*) = 2
     and bool_and(p.prosecdef)
     and bool_and(p.proowner = 'postgres'::regrole)
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'start_spiritual_gifts_assessment',
       'complete_spiritual_gifts_assessment'
     )),
  'real legacy RPCs are SECURITY DEFINER and owned by postgres'
);

select ok(
  (select count(*) = 2
     and bool_and('search_path=""' = any(coalesce(p.proconfig, '{}')))
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'start_spiritual_gifts_assessment',
       'complete_spiritual_gifts_assessment'
     )),
  'real legacy RPCs pin an empty search_path'
);

select ok(
  has_function_privilege(
    'anon',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  )
  and has_function_privilege(
    'authenticated',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  )
  and has_function_privilege(
    'service_role',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  )
  and has_function_privilege(
    'anon',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  )
  and has_function_privilege(
    'authenticated',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  )
  and has_function_privilege(
    'service_role',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  'real legacy RPC grants match the exported pre-cutover baseline'
);

select ok(
  not exists (
    select 1
    from information_schema.columns
    where table_schema = 'private'
      and table_name = 'public_result_sessions'
      and column_name ilike '%token%'
      and column_name <> 'token_digest'
  ),
  'session table has no plaintext token column'
);

select is(
  (select octet_length(token_digest)
   from private.public_result_sessions
   where token_digest = decode(repeat('01', 32), 'hex')),
  32,
  'stored session digest is exactly 32 bytes'
);

select * from finish();

rollback;
