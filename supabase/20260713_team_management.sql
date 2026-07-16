begin;

-- ============================================================
-- MEU CHAMADO
-- MIGRAÇÃO 010: GESTÃO DE EQUIPE E CONVITES
-- ============================================================


create table if not exists
  public.church_team_audit_logs (
    id uuid primary key
      default gen_random_uuid(),

    church_id uuid not null
      references public.churches(id)
      on delete cascade,

    actor_auth_user_id uuid not null,

    target_membership_id uuid
      references public.church_memberships(id)
      on delete set null,

    action text not null,

    previous_data jsonb not null
      default '{}'::jsonb,

    new_data jsonb not null
      default '{}'::jsonb,

    created_at timestamptz not null
      default now()
  );


create index if not exists
  church_team_audit_logs_church_created_idx
on public.church_team_audit_logs(
  church_id,
  created_at desc
);


create index if not exists
  church_memberships_church_status_role_idx
on public.church_memberships(
  church_id,
  status,
  role
);


alter table
  public.church_team_audit_logs
enable row level security;


drop policy if exists
  church_team_audit_logs_select
on public.church_team_audit_logs;


create policy
  church_team_audit_logs_select
on public.church_team_audit_logs
for select
to authenticated
using (
  public.has_church_role(
    church_id,
    array[
      'owner',
      'administrator'
    ]
  )
);


revoke all
on public.church_team_audit_logs
from anon;


revoke insert, update, delete
on public.church_team_audit_logs
from authenticated;


grant select
on public.church_team_audit_logs
to authenticated;


create or replace function
  public.lookup_auth_user_id_by_email(
    target_email text
  )
returns uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select auth_user.id
  from auth.users auth_user
  where lower(trim(auth_user.email)) =
    lower(trim(target_email))
  order by auth_user.created_at
  limit 1;
$function$;


revoke all
on function
  public.lookup_auth_user_id_by_email(text)
from public;


grant execute
on function
  public.lookup_auth_user_id_by_email(text)
to service_role;


create or replace function
  public.mark_team_invitation_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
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
      status = 'active',
      accepted_at =
        coalesce(
          accepted_at,
          now()
        ),
      suspended_at = null,
      updated_at = now()
    where auth_user_id = new.id;

    update public.user_profiles
    set
      status = 'active',
      updated_at = now()
    where auth_user_id = new.id;
  end if;

  return new;
end;
$function$;


drop trigger if exists
  after_auth_user_confirms_team_invitation
on auth.users;


create trigger
  after_auth_user_confirms_team_invitation
after update of email_confirmed_at
on auth.users
for each row
execute function
  public.mark_team_invitation_accepted();


commit;


select
  exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name =
        'church_team_audit_logs'
  ) as tabela_auditoria_criada,

  has_function_privilege(
    'service_role',
    'public.lookup_auth_user_id_by_email(text)',
    'EXECUTE'
  ) as busca_email_liberada_ao_servidor;
