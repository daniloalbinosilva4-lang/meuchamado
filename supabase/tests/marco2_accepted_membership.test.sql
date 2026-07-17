do $test$
declare
  test_user uuid;
  expected_role text;
  helper_allowed boolean;
  role_allowed boolean;
begin
  perform set_config(
    'request.jwt.claim.sub',
    '11000000-0000-4000-8000-000000000001',
    true
  );

  set local role authenticated;
  select public.has_active_church_membership(
    '21000000-0000-4000-8000-000000000001'
  ) into helper_allowed;
  select public.has_church_role(
    '21000000-0000-4000-8000-000000000001',
    array['owner']::text[]
  ) into role_allowed;
  reset role;

  if not helper_allowed or not role_allowed then
    raise exception 'accepted active owner lost expected access';
  end if;

  for test_user, expected_role in
    select * from (values
      ('11000000-0000-4000-8000-000000000005'::uuid, 'pastor'::text),
      ('11000000-0000-4000-8000-000000000006'::uuid, 'pastor'::text),
      ('11000000-0000-4000-8000-000000000007'::uuid, 'owner'::text),
      ('11000000-0000-4000-8000-000000000008'::uuid, 'administrator'::text),
      ('11000000-0000-4000-8000-000000000009'::uuid, 'pastor'::text)
    ) denied(auth_user_id, membership_role)
  loop
    perform set_config('request.jwt.claim.sub', test_user::text, true);
    set local role authenticated;
    select public.has_active_church_membership(
      '21000000-0000-4000-8000-000000000002'
    ) into helper_allowed;
    select public.has_church_role(
      '21000000-0000-4000-8000-000000000002',
      array[expected_role]::text[]
    ) into role_allowed;
    reset role;

    if helper_allowed or role_allowed then
      raise exception 'authorization helper accepted ineligible user: %', test_user;
    end if;
  end loop;
end;
$test$;

do $catalog$
declare
  function_record record;
begin
  for function_record in
    select
      p.oid::regprocedure::text as identity,
      r.rolname as owner_name,
      p.prosecdef,
      p.provolatile,
      p.proconfig,
      pg_get_functiondef(p.oid) as definition
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_roles r on r.oid = p.proowner
    where n.nspname = 'public'
      and p.oid in (
        'public.has_active_church_membership(uuid)'::regprocedure,
        'public.has_church_role(uuid,text[])'::regprocedure
      )
  loop
    if function_record.owner_name <> 'postgres'
      or not function_record.prosecdef
      or function_record.provolatile <> 's'
      or not ('search_path=""' = any(coalesce(function_record.proconfig, '{}')))
      or position(
        'accepted_at is not null' in lower(function_record.definition)
      ) = 0
      or position('user_profiles' in lower(function_record.definition)) = 0
    then
      raise exception 'authorization helper catalog mismatch: %',
        function_record.identity;
    end if;
  end loop;

  if has_function_privilege(
    'anon', 'public.has_active_church_membership(uuid)', 'execute'
  ) or has_function_privilege(
    'anon', 'public.has_church_role(uuid,text[])', 'execute'
  ) or not has_function_privilege(
    'authenticated', 'public.has_active_church_membership(uuid)', 'execute'
  ) or not has_function_privilege(
    'service_role', 'public.has_church_role(uuid,text[])', 'execute'
  ) then
    raise exception 'authorization helper grants mismatch';
  end if;
end;
$catalog$;
