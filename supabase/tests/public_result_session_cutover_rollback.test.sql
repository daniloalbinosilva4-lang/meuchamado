begin;

select plan(8);

select is(
  has_function_privilege(
    'anon',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  ),
  true,
  'rollback restores legacy start to anon'
);

select is(
  has_function_privilege(
    'anon',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  true,
  'rollback restores legacy finish to anon'
);

select is(
  has_function_privilege(
    'authenticated',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  ),
  true,
  'rollback restores legacy start to authenticated'
);

select is(
  has_function_privilege(
    'authenticated',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  true,
  'rollback restores legacy finish to authenticated'
);

select is(
  has_function_privilege(
    'service_role',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  ),
  true,
  'rollback keeps legacy start available to service_role'
);

select is(
  has_function_privilege(
    'service_role',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  true,
  'rollback keeps legacy finish available to service_role'
);

select ok(
  not exists (
    select 1
    from pg_proc as procedure_data
    cross join lateral aclexplode(
      coalesce(
        procedure_data.proacl,
        acldefault('f', procedure_data.proowner)
      )
    ) as function_acl
    where procedure_data.oid in (
      'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)'::regprocedure,
      'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure
    )
      and function_acl.grantee = 0
      and function_acl.privilege_type = 'EXECUTE'
  ),
  'rollback does not reopen legacy RPCs to PUBLIC'
);

select ok(
  has_function_privilege(
    'service_role',
    'public.ensure_public_result_session(bytea,timestamptz,timestamptz)',
    'execute'
  )
  and has_function_privilege(
    'service_role',
    'public.start_spiritual_gifts_assessment_with_session(bytea,uuid,text,text,text,text,text)',
    'execute'
  )
  and has_function_privilege(
    'service_role',
    'public.complete_spiritual_gifts_assessment_with_session(bytea,uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ),
  'rollback leaves secure wrapper grants unchanged'
);

select * from finish();

rollback;
