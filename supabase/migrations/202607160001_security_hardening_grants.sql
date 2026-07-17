begin;

-- Marco 2: least-privilege hardening prepared from the sanitized remote
-- baseline. This migration is local-only until an explicit production gate.

drop policy if exists
  "Permitir leitura pública de administradores"
on public.admins;

revoke select
on table public.admins
from anon;

revoke execute
on function public.lookup_auth_user_id_by_email(text)
from public, anon, authenticated;

grant execute
on function public.lookup_auth_user_id_by_email(text)
to service_role;

-- Authenticated application RPCs: callable by signed-in users, with the
-- final church and role checks performed inside each SECURITY DEFINER body.
revoke execute
on function public.assign_journey_responsible(uuid, uuid),
  public.change_next_step_status(uuid, text, text),
  public.complete_journey_milestone(uuid, uuid),
  public.create_manual_next_step(
    uuid,
    text,
    uuid,
    text,
    text,
    text,
    timestamptz,
    uuid
  )
from public, anon;

grant execute
on function public.assign_journey_responsible(uuid, uuid),
  public.change_next_step_status(uuid, text, text),
  public.complete_journey_milestone(uuid, uuid),
  public.create_manual_next_step(
    uuid,
    text,
    uuid,
    text,
    text,
    text,
    timestamptz,
    uuid
  )
to authenticated, service_role;

-- RLS helpers remain available to authenticated policies but are not public
-- RPC entry points.
revoke execute
on function public.has_active_church_membership(uuid),
  public.has_church_role(uuid, text[])
from public, anon;

grant execute
on function public.has_active_church_membership(uuid),
  public.has_church_role(uuid, text[])
to authenticated, service_role;

-- Trigger functions are executed by PostgreSQL through their triggers and do
-- not need to be directly callable by browser-facing roles.
revoke execute
on function public.handle_new_auth_user(),
  public.mark_team_invitation_accepted(),
  public.sync_next_step_audit_fields(),
  public.validate_next_step_responsible_membership()
from public, anon, authenticated;

grant execute
on function public.handle_new_auth_user(),
  public.mark_team_invitation_accepted(),
  public.sync_next_step_audit_fields(),
  public.validate_next_step_responsible_membership()
to service_role;

-- Intentionally untouched here:
-- start_spiritual_gifts_assessment and complete_spiritual_gifts_assessment.
-- Their public grants belong to the public-test cutover and are revoked by
-- 202607150002_public_result_session_cutover.sql. The secure session wrappers
-- created by Phase 2B/2C are also intentionally untouched.

do $validation$
begin
  if has_table_privilege('anon', 'public.admins', 'select') then
    raise exception 'anon still has SELECT on public.admins';
  end if;

  if has_function_privilege(
    'anon',
    'public.lookup_auth_user_id_by_email(text)',
    'execute'
  ) then
    raise exception 'anon still executes lookup_auth_user_id_by_email';
  end if;

  if has_function_privilege(
    'authenticated',
    'public.lookup_auth_user_id_by_email(text)',
    'execute'
  ) then
    raise exception 'authenticated still executes lookup_auth_user_id_by_email';
  end if;

  if not has_function_privilege(
    'service_role',
    'public.lookup_auth_user_id_by_email(text)',
    'execute'
  ) then
    raise exception 'service_role lost lookup_auth_user_id_by_email';
  end if;

  if has_function_privilege(
    'anon',
    'public.create_manual_next_step(uuid,text,uuid,text,text,text,timestamptz,uuid)',
    'execute'
  ) then
    raise exception 'anon still executes authenticated pastoral RPCs';
  end if;

  if not has_function_privilege(
    'authenticated',
    'public.create_manual_next_step(uuid,text,uuid,text,text,text,timestamptz,uuid)',
    'execute'
  ) then
    raise exception 'authenticated lost create_manual_next_step';
  end if;

  if not has_function_privilege(
    'service_role',
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)',
    'execute'
  ) or not has_function_privilege(
    'service_role',
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)',
    'execute'
  ) then
    raise exception 'the existing public-test server flow lost RPC access';
  end if;
end;
$validation$;

commit;
