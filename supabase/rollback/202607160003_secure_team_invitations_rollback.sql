-- ATENÇÃO: rollback emergencial. A restauração do trigger legado reabre o
-- risco de um único e-mail confirmado aceitar associações de várias igrejas.
-- Associações já aceitas, usuários, pessoas e auditorias não são apagados.

begin;

drop function if exists public.prepare_team_invitation(
  uuid, uuid, text, uuid, text, text, bytea, timestamptz, boolean
);
drop function if exists public.create_or_replace_team_invitation(
  uuid, text, uuid, bytea, timestamptz, uuid, boolean
);
drop function if exists public.validate_team_invitation(bytea, uuid);
drop function if exists public.get_team_invitation_state(bytea, uuid);
drop function if exists public.accept_team_invitation(bytea, uuid, text);
drop function if exists public.revoke_team_invitation(uuid, uuid);

create or replace function public.mark_team_invitation_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.email_confirmed_at is not null
    and (
      old.email_confirmed_at is null
      or old.email_confirmed_at is distinct from new.email_confirmed_at
    )
  then
    update public.church_memberships
    set
      accepted_at = coalesce(accepted_at, now()),
      updated_at = now()
    where auth_user_id = new.id
      and status = 'active'
      and accepted_at is null;

    update public.user_profiles
    set status = 'active', updated_at = now()
    where auth_user_id = new.id;
  end if;

  return new;
end;
$function$;

alter function public.mark_team_invitation_accepted() owner to postgres;
revoke all on function public.mark_team_invitation_accepted()
from public, anon, authenticated;
grant execute on function public.mark_team_invitation_accepted()
to service_role;

drop trigger if exists after_auth_user_confirms_team_invitation on auth.users;
create trigger after_auth_user_confirms_team_invitation
after update of email_confirmed_at on auth.users
for each row execute function public.mark_team_invitation_accepted();

do $safe_cleanup$
begin
  if to_regclass('public.church_team_invitations') is not null
    and not exists (select 1 from public.church_team_invitations)
  then
    drop table public.church_team_invitations;
    drop function if exists public.touch_church_team_invitation_updated_at();
  else
    revoke all on table public.church_team_invitations
    from public, anon, authenticated;
    grant all on table public.church_team_invitations to service_role;
  end if;
end;
$safe_cleanup$;

commit;
