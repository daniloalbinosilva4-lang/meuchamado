begin;

do $constraint$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'church_memberships_id_church_unique'
      and conrelid = 'public.church_memberships'::regclass
  ) then
    alter table public.church_memberships
      add constraint church_memberships_id_church_unique
      unique (id, church_id);
  end if;
end;
$constraint$;

create table public.church_team_invitations (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete restrict,
  membership_id uuid not null,
  invited_email text not null,
  invited_email_normalized text not null,
  invited_auth_user_id uuid references auth.users(id) on delete restrict,
  token_digest bytea not null unique,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  revoked_at timestamptz,
  invited_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  accepted_by_auth_user_id uuid references auth.users(id) on delete restrict,
  requires_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint church_team_invitations_membership_church_fkey
    foreign key (membership_id, church_id)
    references public.church_memberships(id, church_id)
    on delete restrict,
  constraint church_team_invitations_token_digest_length
    check (octet_length(token_digest) = 32),
  constraint church_team_invitations_email_normalized
    check (
      invited_email_normalized = lower(trim(invited_email))
      and invited_email_normalized <> ''
    ),
  constraint church_team_invitations_lifecycle
    check (consumed_at is null or revoked_at is null),
  constraint church_team_invitations_acceptor
    check (
      (consumed_at is null and accepted_by_auth_user_id is null)
      or (consumed_at is not null and accepted_by_auth_user_id is not null)
    )
);

create unique index church_team_invitations_one_open_per_membership_idx
on public.church_team_invitations(membership_id)
where consumed_at is null and revoked_at is null;

create index church_team_invitations_church_created_idx
on public.church_team_invitations(church_id, created_at desc);

create index church_team_invitations_auth_open_idx
on public.church_team_invitations(invited_auth_user_id, expires_at)
where consumed_at is null and revoked_at is null;

alter table public.church_team_invitations enable row level security;
alter table public.church_team_invitations force row level security;
alter table public.church_team_invitations owner to postgres;

revoke all on table public.church_team_invitations
from public, anon, authenticated;
grant all on table public.church_team_invitations to service_role;

create or replace function public.touch_church_team_invitation_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

alter function public.touch_church_team_invitation_updated_at() owner to postgres;
revoke all on function public.touch_church_team_invitation_updated_at()
from public, anon, authenticated;
grant execute on function public.touch_church_team_invitation_updated_at()
to service_role;

create trigger before_church_team_invitation_updated_at
before update on public.church_team_invitations
for each row execute function public.touch_church_team_invitation_updated_at();

create or replace function public.create_or_replace_team_invitation(
  input_membership_id uuid,
  input_invited_email text,
  input_invited_auth_user_id uuid,
  input_token_digest bytea,
  input_expires_at timestamptz,
  input_actor_auth_user_id uuid,
  input_requires_password boolean default false
)
returns table (
  invitation_id uuid,
  church_id uuid,
  membership_id uuid,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_membership public.church_memberships%rowtype;
  actor_role text;
  normalized_email text;
  auth_email text;
  created_invitation public.church_team_invitations%rowtype;
begin
  normalized_email := lower(trim(coalesce(input_invited_email, '')));

  if normalized_email = ''
    or octet_length(input_token_digest) <> 32
    or input_expires_at <= now()
    or input_expires_at > now() + interval '7 days'
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select membership.*
  into target_membership
  from public.church_memberships membership
  where membership.id = input_membership_id
  for update;

  if not found
    or target_membership.status not in ('active', 'invited')
    or target_membership.accepted_at is not null
    or target_membership.auth_user_id is distinct from input_invited_auth_user_id
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select membership.role
  into actor_role
  from public.church_memberships membership
  join public.user_profiles profile
    on profile.auth_user_id = membership.auth_user_id
  where membership.auth_user_id = input_actor_auth_user_id
    and membership.church_id = target_membership.church_id
    and membership.status = 'active'
    and membership.accepted_at is not null
    and profile.status = 'active'
    and membership.role in ('owner', 'administrator');

  if actor_role is null
    or (
      target_membership.role = 'administrator'
      and actor_role <> 'owner'
    )
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select lower(trim(auth_user.email))
  into auth_email
  from auth.users auth_user
  where auth_user.id = input_invited_auth_user_id;

  if auth_email is distinct from normalized_email then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  update public.church_team_invitations invitation
  set revoked_at = now()
  where invitation.membership_id = target_membership.id
    and invitation.consumed_at is null
    and invitation.revoked_at is null;

  insert into public.church_team_invitations (
    church_id,
    membership_id,
    invited_email,
    invited_email_normalized,
    invited_auth_user_id,
    token_digest,
    expires_at,
    invited_by_auth_user_id,
    requires_password
  ) values (
    target_membership.church_id,
    target_membership.id,
    trim(input_invited_email),
    normalized_email,
    input_invited_auth_user_id,
    input_token_digest,
    input_expires_at,
    input_actor_auth_user_id,
    input_requires_password
  )
  returning * into created_invitation;

  update public.church_memberships membership
  set
    invited_at = now(),
    accepted_at = null,
    updated_at = now()
  where membership.id = target_membership.id
    and membership.church_id = target_membership.church_id;

  insert into public.church_team_audit_logs (
    church_id,
    actor_auth_user_id,
    target_membership_id,
    action,
    previous_data,
    new_data
  ) values (
    target_membership.church_id,
    input_actor_auth_user_id,
    target_membership.id,
    'team_invitation_created',
    jsonb_build_object('accepted', target_membership.accepted_at is not null),
    jsonb_build_object(
      'invitation_id', created_invitation.id,
      'expires_at', created_invitation.expires_at,
      'requires_password', created_invitation.requires_password
    )
  );

  return query select
    created_invitation.id,
    created_invitation.church_id,
    created_invitation.membership_id,
    created_invitation.expires_at;
end;
$function$;

create or replace function public.validate_team_invitation(
  input_token_digest bytea,
  input_auth_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.church_team_invitations invitation
    join public.church_memberships membership
      on membership.id = invitation.membership_id
      and membership.church_id = invitation.church_id
    join auth.users auth_user
      on auth_user.id = input_auth_user_id
    where invitation.token_digest = input_token_digest
      and invitation.consumed_at is null
      and invitation.revoked_at is null
      and invitation.expires_at > now()
      and membership.status in ('active', 'invited')
      and membership.accepted_at is null
      and membership.auth_user_id = input_auth_user_id
      and invitation.invited_auth_user_id = input_auth_user_id
      and invitation.invited_email_normalized = lower(trim(auth_user.email))
  );
$function$;

create or replace function public.prepare_team_invitation(
  input_actor_membership_id uuid,
  input_actor_auth_user_id uuid,
  input_invited_email text,
  input_invited_auth_user_id uuid,
  input_display_name text,
  input_role text,
  input_token_digest bytea,
  input_expires_at timestamptz,
  input_requires_password boolean default false
)
returns table (
  invitation_id uuid,
  church_id uuid,
  membership_id uuid,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_membership public.church_memberships%rowtype;
  target_membership public.church_memberships%rowtype;
  target_person_id uuid;
  eligible_person_count integer;
  normalized_email text;
  normalized_name text;
  auth_email text;
begin
  normalized_email := pg_catalog.lower(pg_catalog.btrim(coalesce(input_invited_email, '')));
  normalized_name := pg_catalog.btrim(coalesce(input_display_name, ''));

  if normalized_email = ''
    or pg_catalog.length(normalized_name) < 3
    or pg_catalog.length(normalized_name) > 140
    or input_role not in (
      'administrator', 'pastor', 'leader', 'discipler', 'ministry_leader'
    )
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select membership.*
  into actor_membership
  from public.church_memberships membership
  join public.user_profiles profile
    on profile.auth_user_id = membership.auth_user_id
  where membership.id = input_actor_membership_id
    and membership.auth_user_id = input_actor_auth_user_id
    and membership.status = 'active'
    and membership.accepted_at is not null
    and profile.status = 'active'
    and membership.role in ('owner', 'administrator')
  for update of membership;

  if not found
    or (input_role = 'administrator' and actor_membership.role <> 'owner')
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select pg_catalog.lower(pg_catalog.btrim(auth_user.email))
  into auth_email
  from auth.users auth_user
  where auth_user.id = input_invited_auth_user_id;

  if auth_email is distinct from normalized_email then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      actor_membership.church_id::text || ':' || normalized_email,
      0
    )
  );

  select count(*)
  into eligible_person_count
  from public.people person
  where person.church_id = actor_membership.church_id
    and person.email_normalized = normalized_email
    and person.situation in ('active', 'visitor', 'member');

  if eligible_person_count > 1 then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  if eligible_person_count = 1 then
    select person.id
    into target_person_id
    from public.people person
    where person.church_id = actor_membership.church_id
      and person.email_normalized = normalized_email
      and person.situation in ('active', 'visitor', 'member')
    for update;
  end if;

  if target_person_id is null then
    insert into public.people (
      church_id,
      full_name,
      email,
      origin,
      situation,
      metadata
    ) values (
      actor_membership.church_id,
      normalized_name,
      normalized_email,
      'team_invite',
      'active',
      pg_catalog.jsonb_build_object('created_from', 'team_management')
    )
    returning id into target_person_id;
  end if;

  select membership.*
  into target_membership
  from public.church_memberships membership
  where membership.church_id = actor_membership.church_id
    and membership.auth_user_id = input_invited_auth_user_id
  for update;

  if found then
    if target_membership.role = 'owner'
      or target_membership.accepted_at is not null
      or target_membership.status in ('suspended', 'revoked')
    then
      raise exception using errcode = 'P0001', message = 'invalid invitation';
    end if;

    update public.church_memberships membership
    set
      person_id = target_person_id,
      role = input_role,
      invited_at = coalesce(membership.invited_at, pg_catalog.now()),
      accepted_at = null,
      metadata = pg_catalog.jsonb_build_object(
        'invited_name', normalized_name,
        'invited_by_auth_user_id', input_actor_auth_user_id,
        'invitation_source', 'team_management'
      ),
      updated_at = pg_catalog.now()
    where membership.id = target_membership.id
    returning membership.* into target_membership;
  else
    insert into public.church_memberships (
      church_id,
      auth_user_id,
      person_id,
      role,
      status,
      is_primary,
      invited_at,
      accepted_at,
      metadata
    ) values (
      actor_membership.church_id,
      input_invited_auth_user_id,
      target_person_id,
      input_role,
      'active',
      false,
      pg_catalog.now(),
      null,
      pg_catalog.jsonb_build_object(
        'invited_name', normalized_name,
        'invited_by_auth_user_id', input_actor_auth_user_id,
        'invitation_source', 'team_management'
      )
    )
    returning * into target_membership;
  end if;

  return query
  select created.invitation_id, created.church_id,
    created.membership_id, created.expires_at
  from public.create_or_replace_team_invitation(
    target_membership.id,
    normalized_email,
    input_invited_auth_user_id,
    input_token_digest,
    input_expires_at,
    input_actor_auth_user_id,
    input_requires_password
  ) created;
end;
$function$;

create or replace function public.get_team_invitation_state(
  input_token_digest bytea,
  input_auth_user_id uuid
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
  join auth.users auth_user on auth_user.id = input_auth_user_id
  where invitation.token_digest = input_token_digest
    and invitation.consumed_at is null
    and invitation.revoked_at is null
    and invitation.expires_at > now()
    and membership.status in ('active', 'invited')
    and membership.accepted_at is null
    and membership.auth_user_id = input_auth_user_id
    and invitation.invited_auth_user_id = input_auth_user_id
    and invitation.invited_email_normalized = lower(trim(auth_user.email));
$function$;

create or replace function public.accept_team_invitation(
  input_token_digest bytea,
  input_auth_user_id uuid,
  input_display_name text
)
returns table (
  accepted_church_id uuid,
  accepted_membership_id uuid
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_invitation public.church_team_invitations%rowtype;
  target_membership public.church_memberships%rowtype;
  auth_email text;
  profile_status text;
  normalized_name text;
  target_person_id uuid;
  eligible_person_count integer;
  person_was_created boolean := false;
  affected_rows integer;
begin
  normalized_name := trim(coalesce(input_display_name, ''));

  if length(normalized_name) < 3 or length(normalized_name) > 140 then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select invitation.*
  into target_invitation
  from public.church_team_invitations invitation
  where invitation.token_digest = input_token_digest
  for update;

  if not found
    or target_invitation.expires_at <= now()
    or target_invitation.consumed_at is not null
    or target_invitation.revoked_at is not null
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select lower(trim(auth_user.email))
  into auth_email
  from auth.users auth_user
  where auth_user.id = input_auth_user_id;

  if auth_email is null
    or auth_email is distinct from target_invitation.invited_email_normalized
    or target_invitation.invited_auth_user_id is distinct from input_auth_user_id
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select membership.*
  into target_membership
  from public.church_memberships membership
  where membership.id = target_invitation.membership_id
    and membership.church_id = target_invitation.church_id
  for update;

  if not found
    or target_membership.auth_user_id is distinct from input_auth_user_id
    or target_membership.status not in ('active', 'invited')
    or target_membership.accepted_at is not null
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select profile.status
  into profile_status
  from public.user_profiles profile
  where profile.auth_user_id = input_auth_user_id
  for update;

  if found and profile_status <> 'active' then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      target_membership.church_id::text || ':' ||
        target_invitation.invited_email_normalized,
      0
    )
  );

  select count(*)
  into eligible_person_count
  from public.people person
  where person.church_id = target_membership.church_id
    and person.email_normalized = target_invitation.invited_email_normalized
    and person.situation in ('active', 'visitor', 'member');

  if eligible_person_count > 1 then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  if eligible_person_count = 1 then
    select person.id
    into target_person_id
    from public.people person
    where person.church_id = target_membership.church_id
      and person.email_normalized = target_invitation.invited_email_normalized
      and person.situation in ('active', 'visitor', 'member')
    for update;
  else
    insert into public.people (
      church_id,
      full_name,
      email,
      origin,
      situation,
      metadata
    ) values (
      target_membership.church_id,
      normalized_name,
      target_invitation.invited_email,
      'team_invite',
      'active',
      pg_catalog.jsonb_build_object('created_from', 'team_invitation_acceptance')
    )
    returning id into target_person_id;

    person_was_created := true;
  end if;

  insert into public.user_profiles (
    auth_user_id,
    display_name,
    status,
    preferences
  ) values (
    input_auth_user_id,
    normalized_name,
    'active',
    '{}'::jsonb
  )
  on conflict (auth_user_id) do update
  set
    display_name = excluded.display_name,
    updated_at = now()
  where public.user_profiles.status = 'active';

  update public.people person
  set
    full_name = normalized_name,
    updated_at = now()
  where person.id = target_person_id
    and person.church_id = target_membership.church_id
    and person.situation in ('active', 'visitor', 'member');

  get diagnostics affected_rows = row_count;

  if affected_rows <> 1 then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  update public.church_memberships membership
  set
    person_id = target_person_id,
    status = 'active',
    accepted_at = now(),
    suspended_at = null,
    updated_at = now()
  where membership.id = target_membership.id
    and membership.church_id = target_membership.church_id
    and membership.auth_user_id = input_auth_user_id
    and membership.accepted_at is null
    and membership.status in ('active', 'invited');

  get diagnostics affected_rows = row_count;

  if affected_rows <> 1 then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  update public.church_team_invitations invitation
  set
    consumed_at = now(),
    accepted_by_auth_user_id = input_auth_user_id
  where invitation.id = target_invitation.id
    and invitation.membership_id = target_membership.id
    and invitation.consumed_at is null
    and invitation.revoked_at is null;

  get diagnostics affected_rows = row_count;

  if affected_rows <> 1 then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  insert into public.church_team_audit_logs (
    church_id,
    actor_auth_user_id,
    target_membership_id,
    action,
    previous_data,
    new_data
  ) values (
    target_membership.church_id,
    input_auth_user_id,
    target_membership.id,
    'team_invitation_accepted',
    jsonb_build_object('accepted', false),
    jsonb_build_object(
      'invitation_id', target_invitation.id,
      'accepted', true,
      'person_resolution', case
        when person_was_created then 'created'
        else 'reused'
      end
    )
  );

  return query select target_membership.church_id, target_membership.id;
end;
$function$;

create or replace function public.revoke_team_invitation(
  input_invitation_id uuid,
  input_actor_auth_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_invitation public.church_team_invitations%rowtype;
  actor_role text;
begin
  select invitation.*
  into target_invitation
  from public.church_team_invitations invitation
  where invitation.id = input_invitation_id
  for update;

  if not found
    or target_invitation.consumed_at is not null
    or target_invitation.revoked_at is not null
  then
    return false;
  end if;

  select membership.role
  into actor_role
  from public.church_memberships membership
  join public.user_profiles profile
    on profile.auth_user_id = membership.auth_user_id
  where membership.auth_user_id = input_actor_auth_user_id
    and membership.church_id = target_invitation.church_id
    and membership.status = 'active'
    and membership.accepted_at is not null
    and profile.status = 'active'
    and membership.role in ('owner', 'administrator');

  if actor_role is null then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  if exists (
    select 1
    from public.church_memberships membership
    where membership.id = target_invitation.membership_id
      and membership.role = 'administrator'
  ) and actor_role <> 'owner' then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  update public.church_team_invitations invitation
  set revoked_at = now()
  where invitation.id = target_invitation.id;

  insert into public.church_team_audit_logs (
    church_id,
    actor_auth_user_id,
    target_membership_id,
    action,
    new_data
  ) values (
    target_invitation.church_id,
    input_actor_auth_user_id,
    target_invitation.membership_id,
    'team_invitation_revoked',
    jsonb_build_object('invitation_id', target_invitation.id)
  );

  return true;
end;
$function$;

drop trigger if exists after_auth_user_confirms_team_invitation on auth.users;
drop function if exists public.mark_team_invitation_accepted();

do $functions$
declare
  function_identity text;
begin
  foreach function_identity in array array[
    'public.create_or_replace_team_invitation(uuid,text,uuid,bytea,timestamptz,uuid,boolean)',
    'public.prepare_team_invitation(uuid,uuid,text,uuid,text,text,bytea,timestamptz,boolean)',
    'public.validate_team_invitation(bytea,uuid)',
    'public.get_team_invitation_state(bytea,uuid)',
    'public.accept_team_invitation(bytea,uuid,text)',
    'public.revoke_team_invitation(uuid,uuid)'
  ] loop
    execute format('alter function %s owner to postgres', function_identity);
    execute format(
      'revoke all on function %s from public, anon, authenticated',
      function_identity
    );
    execute format('grant execute on function %s to service_role', function_identity);
  end loop;
end;
$functions$;

do $validation$
declare
  function_count integer;
begin
  select count(*) into function_count
  from pg_proc procedure_data
  join pg_namespace namespace_data
    on namespace_data.oid = procedure_data.pronamespace
  join pg_roles owner_data on owner_data.oid = procedure_data.proowner
  where namespace_data.nspname = 'public'
    and procedure_data.proname in (
      'create_or_replace_team_invitation',
      'prepare_team_invitation',
      'validate_team_invitation',
      'get_team_invitation_state',
      'accept_team_invitation',
      'revoke_team_invitation'
    )
    and procedure_data.prosecdef
    and owner_data.rolname = 'postgres'
    and 'search_path=""' = any(coalesce(procedure_data.proconfig, '{}'));

  if function_count <> 6 then
    raise exception 'secure invitation function catalog mismatch';
  end if;

  if not (
    select relrowsecurity and relforcerowsecurity
    from pg_class
    where oid = 'public.church_team_invitations'::regclass
  ) then
    raise exception 'secure invitation RLS is not forced';
  end if;

  if has_table_privilege('anon', 'public.church_team_invitations', 'select')
    or has_table_privilege('authenticated', 'public.church_team_invitations', 'select')
    or has_function_privilege(
      'authenticated',
      'public.accept_team_invitation(bytea,uuid,text)',
      'execute'
    )
  then
    raise exception 'browser-facing role retained secure invitation access';
  end if;

  if exists (
    select 1 from pg_trigger
    where tgrelid = 'auth.users'::regclass
      and tgname = 'after_auth_user_confirms_team_invitation'
      and not tgisinternal
  ) then
    raise exception 'legacy global invitation trigger still exists';
  end if;
end;
$validation$;

commit;
