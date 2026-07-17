do $test$
begin
  if not has_table_privilege('anon', 'public.admins', 'select') then
    raise exception 'expected legacy anon SELECT on public.admins';
  end if;

  if not has_function_privilege(
    'anon', 'public.lookup_auth_user_id_by_email(text)', 'execute'
  ) or not has_function_privilege(
    'authenticated', 'public.lookup_auth_user_id_by_email(text)', 'execute'
  ) then
    raise exception 'expected legacy lookup grants';
  end if;

  if not has_function_privilege(
    'anon',
    'public.create_manual_next_step(uuid,text,uuid,text,text,text,timestamptz,uuid)',
    'execute'
  ) then
    raise exception 'expected legacy anon pastoral RPC grant';
  end if;
end;
$test$;
