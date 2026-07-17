do $test$
begin
  if has_table_privilege('anon', 'public.admins', 'select') then
    raise exception 'anon still has SELECT on public.admins';
  end if;

  if has_function_privilege(
    'anon', 'public.lookup_auth_user_id_by_email(text)', 'execute'
  ) or has_function_privilege(
    'authenticated', 'public.lookup_auth_user_id_by_email(text)', 'execute'
  ) then
    raise exception 'browser-facing roles still execute lookup';
  end if;

  if not has_function_privilege(
    'service_role', 'public.lookup_auth_user_id_by_email(text)', 'execute'
  ) then
    raise exception 'service_role lost lookup access';
  end if;

  if has_function_privilege(
    'anon',
    'public.create_manual_next_step(uuid,text,uuid,text,text,text,timestamptz,uuid)',
    'execute'
  ) or not has_function_privilege(
    'authenticated',
    'public.create_manual_next_step(uuid,text,uuid,text,text,text,timestamptz,uuid)',
    'execute'
  ) then
    raise exception 'pastoral RPC grants are inconsistent';
  end if;
end;
$test$;
