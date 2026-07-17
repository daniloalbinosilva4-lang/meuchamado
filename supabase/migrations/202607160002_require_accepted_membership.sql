begin;

create or replace function public.has_active_church_membership(
  target_church_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.church_memberships cm
    where cm.auth_user_id = (select auth.uid())
      and cm.church_id = target_church_id
      and cm.status = 'active'
      and cm.accepted_at is not null
      and exists (
        select 1
        from public.user_profiles up
        where up.auth_user_id = cm.auth_user_id
          and up.status = 'active'
      )
  );
$$;

create or replace function public.has_church_role(
  target_church_id uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.church_memberships cm
    where cm.auth_user_id = (select auth.uid())
      and cm.church_id = target_church_id
      and cm.status = 'active'
      and cm.accepted_at is not null
      and cm.role = any(allowed_roles)
      and exists (
        select 1
        from public.user_profiles up
        where up.auth_user_id = cm.auth_user_id
          and up.status = 'active'
      )
  );
$$;

alter function public.has_active_church_membership(uuid) owner to postgres;
alter function public.has_church_role(uuid, text[]) owner to postgres;

revoke execute
on function public.has_active_church_membership(uuid),
  public.has_church_role(uuid, text[])
from public, anon;

grant execute
on function public.has_active_church_membership(uuid),
  public.has_church_role(uuid, text[])
to authenticated, service_role;

do $validation$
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
      raise exception 'invalid accepted-membership helper definition: %',
        function_record.identity;
    end if;
  end loop;

  if has_function_privilege(
    'anon',
    'public.has_active_church_membership(uuid)',
    'execute'
  ) or has_function_privilege(
    'anon',
    'public.has_church_role(uuid,text[])',
    'execute'
  ) then
    raise exception 'anon must not execute church authorization helpers';
  end if;

  if not has_function_privilege(
    'authenticated',
    'public.has_active_church_membership(uuid)',
    'execute'
  ) or not has_function_privilege(
    'authenticated',
    'public.has_church_role(uuid,text[])',
    'execute'
  ) then
    raise exception 'authenticated lost church authorization helpers';
  end if;
end;
$validation$;

commit;
