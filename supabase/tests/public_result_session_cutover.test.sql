create extension if not exists pgtap with schema extensions;

begin;

select plan(35);

select is(
  has_function_privilege(
    'anon',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  ),
  false,
  'anon cannot execute legacy start after cutover'
);

select is(
  has_function_privilege(
    'anon',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  false,
  'anon cannot execute legacy finish after cutover'
);

select is(
  has_function_privilege(
    'authenticated',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  ),
  false,
  'authenticated cannot execute legacy start after cutover'
);

select is(
  has_function_privilege(
    'authenticated',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  false,
  'authenticated cannot execute legacy finish after cutover'
);

select is(
  (
    select count(*)
    from pg_proc as procedure_data
    cross join lateral aclexplode(
      coalesce(
        procedure_data.proacl,
        acldefault('f', procedure_data.proowner)
      )
    ) as function_acl
    where procedure_data.oid =
      'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)'::regprocedure
      and function_acl.grantee = 0
      and function_acl.privilege_type = 'EXECUTE'
  ),
  0::bigint,
  'PUBLIC has no legacy start grant after cutover'
);

select is(
  (
    select count(*)
    from pg_proc as procedure_data
    cross join lateral aclexplode(
      coalesce(
        procedure_data.proacl,
        acldefault('f', procedure_data.proowner)
      )
    ) as function_acl
    where procedure_data.oid =
      'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure
      and function_acl.grantee = 0
      and function_acl.privilege_type = 'EXECUTE'
  ),
  0::bigint,
  'PUBLIC has no legacy finish grant after cutover'
);

select is(
  has_function_privilege(
    'service_role',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  ),
  true,
  'service_role retains legacy start after cutover'
);

select is(
  has_function_privilege(
    'service_role',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  true,
  'service_role retains legacy finish after cutover'
);

select is(
  has_function_privilege(
    'service_role',
    'public.ensure_public_result_session(bytea,timestamptz,timestamptz)',
    'execute'
  ),
  true,
  'service_role can still ensure secure sessions'
);

select is(
  has_function_privilege(
    'service_role',
    'public.start_spiritual_gifts_assessment_with_session(bytea,uuid,text,text,text,text,text)',
    'execute'
  ),
  true,
  'service_role can still execute secure start'
);

select is(
  has_function_privilege(
    'service_role',
    'public.complete_spiritual_gifts_assessment_with_session(bytea,uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  true,
  'service_role can still execute secure finish'
);

select is(
  has_function_privilege(
    'service_role',
    'public.get_latest_public_spiritual_gifts_result(bytea)',
    'execute'
  ),
  true,
  'service_role can still read secure results'
);

select lives_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('a1', 32), 'hex'),
    now() + interval '30 days',
    now() + interval '90 days'
  )$$,
  'secure session can be created after cutover'
);

select lives_ok(
  $$select * from public.start_spiritual_gifts_assessment_with_session(
    decode(repeat('a1', 32), 'hex'),
    '10000000-0000-4000-8000-000000000001',
    'Cutover A', '11555555555', 'cutover-a@example.test', 'Local', 'Local'
  )$$,
  'secure start works after cutover'
);

select is(
  (select count(*) from public.people where email = 'cutover-a@example.test'),
  1::bigint,
  'secure start creates one person after cutover'
);

select is(
  (select count(*) from public.participants where email = 'cutover-a@example.test'),
  1::bigint,
  'secure start creates one participant after cutover'
);

select is(
  (
    select count(*)
    from private.public_result_session_assessments as assessment
    join public.participants as participant
      on participant.id = assessment.participant_id
    where participant.email = 'cutover-a@example.test'
  ),
  1::bigint,
  'secure start creates one session assessment link after cutover'
);

create temporary table cutover_payload as
with gift_ids as (
  select gift_id, position
  from unnest(array[
    'pastoreio', 'ensino', 'sabedoria', 'conhecimento', 'exortacao',
    'discernimento', 'contribuicao', 'socorro_ajuda', 'misericordia',
    'missionario_apostolado', 'evangelismo', 'hospitalidade', 'fe',
    'lideranca', 'administracao', 'cura', 'intercessao', 'servico_pratico'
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
    decode(repeat('a1', 32), 'hex'),
    (select id from public.participants where email = 'cutover-a@example.test'),
    (select public_access_token from public.participants where email = 'cutover-a@example.test'),
    (select answers from cutover_payload),
    (select scores from cutover_payload),
    (select top_gifts from cutover_payload)
  )$$,
  'secure finish works after cutover'
);

select is(
  (
    select count(*)
    from public.results as result_data
    join public.participants as participant
      on participant.id = result_data.participant_id
    where participant.email = 'cutover-a@example.test'
  ),
  1::bigint,
  'secure finish creates one result after cutover'
);

select is(
  (
    select count(*)
    from public.journey_events as event_data
    join public.results as result_data
      on event_data.source_table = 'results'
      and event_data.source_record_id = result_data.id::text
    join public.participants as participant
      on participant.id = result_data.participant_id
    where participant.email = 'cutover-a@example.test'
  ),
  1::bigint,
  'secure finish creates one journey event after cutover'
);

select results_eq(
  $$select scores, top_gifts
    from public.get_latest_public_spiritual_gifts_result(
      decode(repeat('a1', 32), 'hex')
    )$$,
  $$select scores, top_gifts from cutover_payload$$,
  'secure result reading works after cutover'
);

select lives_ok(
  $$select * from public.complete_spiritual_gifts_assessment_with_session(
    decode(repeat('a1', 32), 'hex'),
    (select id from public.participants where email = 'cutover-a@example.test'),
    (select public_access_token from public.participants where email = 'cutover-a@example.test'),
    (select answers from cutover_payload),
    (select scores from cutover_payload),
    (select top_gifts from cutover_payload)
  )$$,
  'secure finish remains idempotent after cutover'
);

select is(
  (
    select count(*)
    from public.results as result_data
    join public.participants as participant
      on participant.id = result_data.participant_id
    where participant.email = 'cutover-a@example.test'
  ),
  1::bigint,
  'idempotent secure finish keeps one result after cutover'
);

select lives_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('b2', 32), 'hex'),
    now() + interval '30 days',
    now() + interval '90 days'
  )$$,
  'second isolated session can be created after cutover'
);

select lives_ok(
  $$select * from public.start_spiritual_gifts_assessment_with_session(
    decode(repeat('b2', 32), 'hex'),
    '10000000-0000-4000-8000-000000000001',
    'Cutover B', '11444444444', 'cutover-b@example.test', 'Local', 'Local'
  )$$,
  'second isolated assessment can start after cutover'
);

select throws_ok(
  $$select * from public.complete_spiritual_gifts_assessment_with_session(
    decode(repeat('b2', 32), 'hex'),
    (select id from public.participants where email = 'cutover-a@example.test'),
    (select public_access_token from public.participants where email = 'cutover-a@example.test'),
    (select answers from cutover_payload),
    (select scores from cutover_payload),
    (select top_gifts from cutover_payload)
  )$$,
  '28000',
  'Public result session is not authorized.',
  'one secure session cannot finish another person assessment'
);

select lives_ok(
  $$select public.revoke_public_result_session(
    decode(repeat('a1', 32), 'hex')
  )$$,
  'secure session revocation still works after cutover'
);

select is(
  private.require_active_public_result_session(
    decode(repeat('a1', 32), 'hex')
  ),
  null::uuid,
  'revoked secure session remains blocked after cutover'
);

select lives_ok(
  $$select public.ensure_public_result_session(
    decode(repeat('c3', 32), 'hex'),
    now() + interval '1 day',
    now() + interval '2 days'
  )$$,
  'expiry test session can be created after cutover'
);

update private.public_result_sessions
set created_at = now() - interval '2 days',
    last_seen_at = now() - interval '2 days',
    idle_expires_at = now() - interval '1 second'
where token_digest = decode(repeat('c3', 32), 'hex');

select is(
  private.require_active_public_result_session(
    decode(repeat('c3', 32), 'hex')
  ),
  null::uuid,
  'expired secure session is blocked after cutover'
);

select is(
  (
    select status
    from private.public_result_sessions
    where token_digest = decode(repeat('c3', 32), 'hex')
  ),
  'expired',
  'secure session expiration remains persisted after cutover'
);

select is(
  (
    select count(*)
    from public.ensure_public_result_session(
      decode(repeat('c3', 32), 'hex'),
      now() + interval '1 day',
      now() + interval '2 days'
    )
  ),
  0::bigint,
  'expired secure session cannot be renewed after cutover'
);

select ok(
  (
    select bool_and(relrowsecurity and relforcerowsecurity)
    from pg_class
    where oid in (
      'private.public_result_sessions'::regclass,
      'private.public_result_session_assessments'::regclass
    )
  ),
  'private session tables retain forced RLS after cutover'
);

select ok(
  (
    select bool_and(
      procedure_data.prosecdef
      and procedure_data.proowner = 'postgres'::regrole
      and 'search_path=""' = any(coalesce(procedure_data.proconfig, '{}'))
    )
    from pg_proc as procedure_data
    join pg_namespace as namespace_data
      on namespace_data.oid = procedure_data.pronamespace
    where namespace_data.nspname = 'public'
      and procedure_data.proname in (
        'ensure_public_result_session',
        'start_spiritual_gifts_assessment_with_session',
        'complete_spiritual_gifts_assessment_with_session',
        'get_latest_public_spiritual_gifts_result',
        'revoke_public_result_session'
      )
  ),
  'secure wrappers retain owner, SECURITY DEFINER and empty search_path'
);

select ok(
  (
    select count(*) = 2
      and bool_and(
        procedure_data.prosecdef
        and procedure_data.proowner = 'postgres'::regrole
        and 'search_path=""' = any(coalesce(procedure_data.proconfig, '{}'))
      )
    from pg_proc as procedure_data
    join pg_namespace as namespace_data
      on namespace_data.oid = procedure_data.pronamespace
    where namespace_data.nspname = 'public'
      and procedure_data.proname in (
        'start_spiritual_gifts_assessment',
        'complete_spiritual_gifts_assessment'
      )
  ),
  'cutover does not change legacy RPC definitions'
);

select * from finish();

rollback;
