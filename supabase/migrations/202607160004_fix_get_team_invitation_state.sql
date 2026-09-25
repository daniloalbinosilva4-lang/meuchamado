-- 202607160004_fix_get_team_invitation_state.sql

-- Substitui a assinatura de get_team_invitation_state para receber apenas o digest do token.
-- A versão antiga (bytea, uuid) é removida definitivamente para manter um contrato único e seguro.

drop function if exists public.get_team_invitation_state(bytea, uuid);

create or replace function public.get_team_invitation_state(
  input_token_digest bytea
)
returns table (
  church_name text,
  invited_role text,
  requires_password boolean,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    church.name,
    membership.role,
    invitation.requires_password,
    invitation.expires_at
  from public.church_team_invitations invitation
  join public.church_memberships membership
    on membership.id = invitation.membership_id
    and membership.church_id = invitation.church_id
  join public.churches church on church.id = invitation.church_id
  where invitation.token_digest = input_token_digest
    and invitation.consumed_at is null
    and invitation.revoked_at is null
    and invitation.expires_at > now()
    and membership.status in ('active', 'invited')
    and membership.accepted_at is null;
$function$;

do $functions$
begin
  execute format('alter function public.get_team_invitation_state(bytea) owner to postgres');
  execute format('revoke all on function public.get_team_invitation_state(bytea) from public, anon, authenticated');
  execute format('grant execute on function public.get_team_invitation_state(bytea) to service_role');
end;
$functions$;
