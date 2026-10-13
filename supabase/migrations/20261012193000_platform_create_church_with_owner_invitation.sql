begin;

-- ============================================================================
-- Tabela de idempotencia e rastreamento do onboarding inicial de igrejas
-- Escopo: (operator_auth_user_id, idempotency_key)
-- Nota de contrato para o futuro backend:
--   O campo requires_password reflete a decisao original do onboarding
--   (se a conta Auth foi criada para este convite e exige definicao de senha).
--   Em caso de retry/replay, o backend DEVE reenviar o mesmo requires_password
--   original da operacao e NUNCA recalcula-lo apenas pela existencia atual
--   do usuario em auth.users.
-- ============================================================================
create table if not exists public.platform_church_onboardings (
  id uuid primary key default gen_random_uuid(),
  operator_auth_user_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key text not null,
  church_name_normalized text not null,
  invited_email_normalized text not null,
  invited_auth_user_id uuid not null references auth.users(id) on delete restrict,
  display_name_normalized text not null,
  requires_password boolean not null,
  church_id uuid not null unique references public.churches(id) on delete restrict,
  membership_id uuid not null unique,
  initial_invitation_id uuid not null unique references public.church_team_invitations(id) on delete restrict,
  initial_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint platform_church_onboardings_membership_church_fkey
    foreign key (membership_id, church_id)
    references public.church_memberships(id, church_id)
    on delete restrict,
  constraint platform_church_onboardings_operator_key_unique
    unique (operator_auth_user_id, idempotency_key),
  constraint platform_church_onboardings_idempotency_key_check
    check (
      idempotency_key = pg_catalog.btrim(idempotency_key)
      and pg_catalog.char_length(idempotency_key) between 16 and 128
    )
);

alter table public.platform_church_onboardings enable row level security;
alter table public.platform_church_onboardings force row level security;
alter table public.platform_church_onboardings owner to postgres;

revoke all on table public.platform_church_onboardings
from public, anon, authenticated, service_role;

-- ============================================================================
-- 1. Criacao idempotente de igreja com convite do primeiro owner
-- ============================================================================
create or replace function public.platform_create_church_with_owner_invitation(
  input_operator_auth_user_id uuid,
  input_idempotency_key text,
  input_church_name text,
  input_invited_email text,
  input_invited_auth_user_id uuid,
  input_display_name text,
  input_token_digest bytea,
  input_expires_at timestamptz,
  input_requires_password boolean default false
)
returns table (
  invitation_id uuid,
  church_id uuid,
  membership_id uuid,
  expires_at timestamptz,
  requires_password boolean,
  idempotent_replay boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  active_operator_id uuid;
  normalized_idempotency_key text;
  normalized_church_name text;
  normalized_email text;
  normalized_name text;
  effective_requires_password boolean := coalesce(input_requires_password, false);
  existing_onboarding public.platform_church_onboardings%rowtype;
  auth_email text;
  existing_profile_status text;
  target_church public.churches%rowtype;
  target_membership public.church_memberships%rowtype;
  created_invitation public.church_team_invitations%rowtype;
begin
  normalized_idempotency_key := pg_catalog.btrim(coalesce(input_idempotency_key, ''));
  normalized_church_name := pg_catalog.btrim(coalesce(input_church_name, ''));
  normalized_email := pg_catalog.lower(pg_catalog.btrim(coalesce(input_invited_email, '')));
  normalized_name := pg_catalog.btrim(coalesce(input_display_name, ''));

  if input_operator_auth_user_id is null
    or input_invited_auth_user_id is null
    or pg_catalog.char_length(normalized_idempotency_key) < 16
    or pg_catalog.char_length(normalized_idempotency_key) > 128
    or pg_catalog.length(normalized_church_name) < 3
    or pg_catalog.length(normalized_church_name) > 140
    or normalized_email = ''
    or normalized_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    or pg_catalog.length(normalized_name) < 3
    or pg_catalog.length(normalized_name) > 140
    or input_token_digest is null
    or pg_catalog.octet_length(input_token_digest) <> 32
    or input_expires_at is null
    or input_expires_at <= pg_catalog.now()
    or input_expires_at > pg_catalog.now() + interval '7 days'
  then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  select operator_row.id
  into active_operator_id
  from public.platform_operators operator_row
  where operator_row.auth_user_id = input_operator_auth_user_id
    and operator_row.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Lock Nivel 1: serializar por (operator_auth_user_id, idempotency_key)
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform_onboarding_key:' ||
      input_operator_auth_user_id::text || ':' ||
      normalized_idempotency_key,
      0
    )
  );

  select onboarding.*
  into existing_onboarding
  from public.platform_church_onboardings onboarding
  where onboarding.operator_auth_user_id = input_operator_auth_user_id
    and onboarding.idempotency_key = normalized_idempotency_key
  for update;

  if found then
    if existing_onboarding.church_name_normalized is distinct from normalized_church_name
      or existing_onboarding.invited_email_normalized is distinct from normalized_email
      or existing_onboarding.invited_auth_user_id is distinct from input_invited_auth_user_id
      or existing_onboarding.display_name_normalized is distinct from normalized_name
      or existing_onboarding.requires_password is distinct from effective_requires_password
    then
      raise exception using errcode = 'P0001', message = 'idempotency key payload mismatch';
    end if;

    return query select
      existing_onboarding.initial_invitation_id,
      existing_onboarding.church_id,
      existing_onboarding.membership_id,
      existing_onboarding.initial_expires_at,
      existing_onboarding.requires_password,
      true;
    return;
  end if;

  -- Lock Nivel 2: lock compartilhado de serializacao por usuario ANTES de qualquer
  -- lock de convite/membership para impedir inversao de ordem e corrida com aceite.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || input_invited_auth_user_id::text,
      0
    )
  );

  select pg_catalog.lower(pg_catalog.btrim(auth_user.email))
  into auth_email
  from auth.users auth_user
  where auth_user.id = input_invited_auth_user_id;

  if auth_email is null or auth_email is distinct from normalized_email then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  select profile.status
  into existing_profile_status
  from public.user_profiles profile
  where profile.auth_user_id = input_invited_auth_user_id
  for share;

  if found and existing_profile_status <> 'active' then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  perform 1
  from public.church_memberships membership
  where membership.auth_user_id = input_invited_auth_user_id
  for update;

  -- Bloquear se o usuario ja possui vinculo ativo e aceito em qualquer igreja,
  -- ou se possui membership pendente com convite ABERTO e NAO EXPIRADO.
  -- Convites expirados ou revogados nao geram bloqueio permanente.
  if exists (
    select 1
    from public.church_memberships membership
    where membership.auth_user_id = input_invited_auth_user_id
      and membership.status = 'active'
      and membership.accepted_at is not null
  ) or exists (
    select 1
    from public.church_memberships membership
    join public.church_team_invitations invitation
      on invitation.membership_id = membership.id
     and invitation.church_id = membership.church_id
    where membership.auth_user_id = input_invited_auth_user_id
      and membership.accepted_at is null
      and membership.status in ('active', 'invited')
      and invitation.consumed_at is null
      and invitation.revoked_at is null
      and invitation.expires_at > pg_catalog.now()
  ) then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  insert into public.churches (
    name,
    status
  ) values (
    normalized_church_name,
    'active'
  )
  returning * into target_church;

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
    target_church.id,
    input_invited_auth_user_id,
    null,
    'owner',
    'invited',
    true,
    pg_catalog.now(),
    null,
    pg_catalog.jsonb_build_object(
      'invited_name', normalized_name,
      'invited_by_auth_user_id', input_operator_auth_user_id,
      'invitation_source', 'platform_operator'
    )
  )
  returning * into target_membership;

  insert into public.church_team_invitations (
    church_id,
    membership_id,
    invited_email,
    invited_email_normalized,
    invited_auth_user_id,
    token_digest,
    expires_at,
    invited_by_auth_user_id,
    requires_password,
    metadata
  ) values (
    target_church.id,
    target_membership.id,
    normalized_email,
    normalized_email,
    input_invited_auth_user_id,
    input_token_digest,
    input_expires_at,
    input_operator_auth_user_id,
    effective_requires_password,
    pg_catalog.jsonb_build_object(
      'invitation_source', 'platform_operator',
      'invited_role', 'owner'
    )
  )
  returning * into created_invitation;

  insert into public.platform_church_onboardings (
    operator_auth_user_id,
    idempotency_key,
    church_name_normalized,
    invited_email_normalized,
    invited_auth_user_id,
    display_name_normalized,
    requires_password,
    church_id,
    membership_id,
    initial_invitation_id,
    initial_expires_at
  ) values (
    input_operator_auth_user_id,
    normalized_idempotency_key,
    normalized_church_name,
    normalized_email,
    input_invited_auth_user_id,
    normalized_name,
    effective_requires_password,
    target_church.id,
    target_membership.id,
    created_invitation.id,
    created_invitation.expires_at
  );

  insert into public.church_team_audit_logs (
    church_id,
    actor_auth_user_id,
    target_membership_id,
    action,
    previous_data,
    new_data
  ) values (
    target_church.id,
    input_operator_auth_user_id,
    target_membership.id,
    'platform_church_created_with_owner_invitation',
    pg_catalog.jsonb_build_object('accepted', false),
    pg_catalog.jsonb_build_object(
      'invitation_id', created_invitation.id,
      'expires_at', created_invitation.expires_at,
      'requires_password', created_invitation.requires_password,
      'role', 'owner'
    )
  );

  return query select
    created_invitation.id,
    created_invitation.church_id,
    created_invitation.membership_id,
    created_invitation.expires_at,
    created_invitation.requires_password,
    false;
end;
$function$;

-- ============================================================================
-- 2. Reenvio explicito e separado do convite do owner por church_id/membership_id
-- ============================================================================
create or replace function public.platform_replace_church_owner_invitation(
  input_operator_auth_user_id uuid,
  input_church_id uuid,
  input_membership_id uuid,
  input_token_digest bytea,
  input_expires_at timestamptz
)
returns table (
  invitation_id uuid,
  church_id uuid,
  membership_id uuid,
  expires_at timestamptz,
  requires_password boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  active_operator_id uuid;
  target_auth_user_id uuid;
  target_membership public.church_memberships%rowtype;
  target_church public.churches%rowtype;
  target_onboarding public.platform_church_onboardings%rowtype;
  auth_email text;
  existing_profile_status text;
  created_invitation public.church_team_invitations%rowtype;
begin
  if input_operator_auth_user_id is null
    or input_church_id is null
    or input_membership_id is null
    or input_token_digest is null
    or pg_catalog.octet_length(input_token_digest) <> 32
    or input_expires_at is null
    or input_expires_at <= pg_catalog.now()
    or input_expires_at > pg_catalog.now() + interval '7 days'
  then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  select operator_row.id
  into active_operator_id
  from public.platform_operators operator_row
  where operator_row.auth_user_id = input_operator_auth_user_id
    and operator_row.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Identificar o auth_user_id alvo antes de tomar locks de linha para respeitar
  -- a ordem canonica: lock por usuario -> locks de membership/invitation.
  select membership.auth_user_id
  into target_auth_user_id
  from public.church_memberships membership
  where membership.id = input_membership_id
    and membership.church_id = input_church_id;

  if not found or target_auth_user_id is null then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Lock Nivel 2: lock compartilhado por usuario ANTES dos locks de membership/convite
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || target_auth_user_id::text,
      0
    )
  );

  perform 1
  from public.church_memberships membership
  where membership.auth_user_id = target_auth_user_id
  for update;

  select membership.*
  into target_membership
  from public.church_memberships membership
  where membership.id = input_membership_id
    and membership.church_id = input_church_id
  for update;

  if not found
    or target_membership.auth_user_id is distinct from target_auth_user_id
    or target_membership.role <> 'owner'
    or target_membership.status not in ('invited', 'active')
    or target_membership.accepted_at is not null
  then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  select church.*
  into target_church
  from public.churches church
  where church.id = input_church_id
    and church.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  select onboarding.*
  into target_onboarding
  from public.platform_church_onboardings onboarding
  where onboarding.church_id = input_church_id
    and onboarding.membership_id = input_membership_id
  for share;

  if not found
    or target_onboarding.invited_auth_user_id is distinct from target_auth_user_id
  then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  select pg_catalog.lower(pg_catalog.btrim(auth_user.email))
  into auth_email
  from auth.users auth_user
  where auth_user.id = target_auth_user_id;

  if auth_email is null or auth_email is distinct from target_onboarding.invited_email_normalized then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  select profile.status
  into existing_profile_status
  from public.user_profiles profile
  where profile.auth_user_id = target_auth_user_id
  for share;

  if found and existing_profile_status <> 'active' then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Garantir que o usuario nao aceitou vinculo em outra igreja nem possui convite
  -- aberto e valido em outra congregacao.
  if exists (
    select 1
    from public.church_memberships membership
    where membership.auth_user_id = target_auth_user_id
      and membership.status = 'active'
      and membership.accepted_at is not null
  ) or exists (
    select 1
    from public.church_memberships membership
    join public.church_team_invitations invitation
      on invitation.membership_id = membership.id
     and invitation.church_id = membership.church_id
    where membership.auth_user_id = target_auth_user_id
      and membership.id <> target_membership.id
      and membership.accepted_at is null
      and membership.status in ('active', 'invited')
      and invitation.consumed_at is null
      and invitation.revoked_at is null
      and invitation.expires_at > pg_catalog.now()
  ) then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  update public.church_team_invitations invitation
  set revoked_at = pg_catalog.now()
  where invitation.membership_id = target_membership.id
    and invitation.consumed_at is null
    and invitation.revoked_at is null;

  update public.church_memberships membership
  set
    invited_at = pg_catalog.now(),
    accepted_at = null,
    updated_at = pg_catalog.now()
  where membership.id = target_membership.id
    and membership.church_id = target_church.id;

  insert into public.church_team_invitations (
    church_id,
    membership_id,
    invited_email,
    invited_email_normalized,
    invited_auth_user_id,
    token_digest,
    expires_at,
    invited_by_auth_user_id,
    requires_password,
    metadata
  ) values (
    target_church.id,
    target_membership.id,
    target_onboarding.invited_email_normalized,
    target_onboarding.invited_email_normalized,
    target_auth_user_id,
    input_token_digest,
    input_expires_at,
    input_operator_auth_user_id,
    target_onboarding.requires_password,
    pg_catalog.jsonb_build_object(
      'invitation_source', 'platform_operator',
      'invited_role', 'owner'
    )
  )
  returning * into created_invitation;

  insert into public.church_team_audit_logs (
    church_id,
    actor_auth_user_id,
    target_membership_id,
    action,
    previous_data,
    new_data
  ) values (
    target_church.id,
    input_operator_auth_user_id,
    target_membership.id,
    'platform_owner_invitation_replaced',
    pg_catalog.jsonb_build_object('accepted', false),
    pg_catalog.jsonb_build_object(
      'invitation_id', created_invitation.id,
      'expires_at', created_invitation.expires_at,
      'requires_password', created_invitation.requires_password,
      'role', 'owner'
    )
  );

  return query select
    created_invitation.id,
    created_invitation.church_id,
    created_invitation.membership_id,
    created_invitation.expires_at,
    created_invitation.requires_password;
end;
$function$;

-- ============================================================================
-- 3. Atualizacao de create_or_replace_team_invitation, prepare_team_invitation
--    e accept_team_invitation (preservando assinaturas e contratos publicos)
--    para impor a mesma ordem de lock por usuario ANTES de locks de convite/
--    membership e garantir exclusividade de igreja no aceite.
-- ============================================================================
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

  if input_invited_auth_user_id is null
    or normalized_email = ''
    or octet_length(input_token_digest) <> 32
    or input_expires_at <= now()
    or input_expires_at > now() + interval '7 days'
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  -- Lock compartilhado por usuario ANTES do lock em church_memberships/invitations
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || input_invited_auth_user_id::text,
      0
    )
  );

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

  if input_invited_auth_user_id is null
    or normalized_email = ''
    or pg_catalog.length(normalized_name) < 3
    or pg_catalog.length(normalized_name) > 140
    or input_role not in (
      'administrator', 'pastor', 'leader', 'discipler', 'ministry_leader'
    )
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  -- Lock compartilhado por usuario convidado ANTES dos locks de membership/people/convite
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || input_invited_auth_user_id::text,
      0
    )
  );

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
  for share of membership;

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

  if input_auth_user_id is null
    or length(normalized_name) < 3
    or length(normalized_name) > 140
  then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  -- Lock Nivel 2: lock compartilhado por usuario ANTES de qualquer lock em
  -- church_team_invitations ou church_memberships para impedir deadlock e
  -- serializar aceites concorrentes do mesmo usuario.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || input_auth_user_id::text,
      0
    )
  );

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

  perform 1
  from public.church_memberships membership
  where membership.auth_user_id = input_auth_user_id
  for update;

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

  -- Garantir exclusividade de igreja no aceite sem modificar vinculos legados:
  -- um usuario que ja possui vinculo ativo e aceito em outra igreja nao pode
  -- aceitar um segundo vinculo.
  if exists (
    select 1
    from public.church_memberships existing_membership
    where existing_membership.auth_user_id = input_auth_user_id
      and existing_membership.id <> target_membership.id
      and existing_membership.status = 'active'
      and existing_membership.accepted_at is not null
  ) then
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

do $functions$
declare
  function_identity text;
begin
  foreach function_identity in array array[
    'public.platform_create_church_with_owner_invitation(uuid,text,text,text,uuid,text,bytea,timestamptz,boolean)',
    'public.platform_replace_church_owner_invitation(uuid,uuid,uuid,bytea,timestamptz)',
    'public.create_or_replace_team_invitation(uuid,text,uuid,bytea,timestamptz,uuid,boolean)',
    'public.prepare_team_invitation(uuid,uuid,text,uuid,text,text,bytea,timestamptz,boolean)',
    'public.accept_team_invitation(bytea,uuid,text)'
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
  fn_identity text;
  fn_oid oid;
  fn_owner text;
  fn_secdef boolean;
  fn_config text[];
begin
  if not (
    select relrowsecurity and relforcerowsecurity
    from pg_class
    where oid = 'public.platform_church_onboardings'::regclass
  ) then
    raise exception 'platform_church_onboardings RLS validation failed';
  end if;

  if has_table_privilege('anon', 'public.platform_church_onboardings', 'select')
    or has_table_privilege('authenticated', 'public.platform_church_onboardings', 'select')
    or has_table_privilege('service_role', 'public.platform_church_onboardings', 'select')
  then
    raise exception 'platform_church_onboardings table privilege validation failed';
  end if;

  foreach fn_identity in array array[
    'public.platform_create_church_with_owner_invitation(uuid,text,text,text,uuid,text,bytea,timestamptz,boolean)',
    'public.platform_replace_church_owner_invitation(uuid,uuid,uuid,bytea,timestamptz)',
    'public.create_or_replace_team_invitation(uuid,text,uuid,bytea,timestamptz,uuid,boolean)',
    'public.prepare_team_invitation(uuid,uuid,text,uuid,text,text,bytea,timestamptz,boolean)',
    'public.accept_team_invitation(bytea,uuid,text)'
  ] loop
    select
      p.oid,
      r.rolname,
      p.prosecdef,
      coalesce(p.proconfig, '{}')
    into
      fn_oid,
      fn_owner,
      fn_secdef,
      fn_config
    from pg_proc p
    join pg_roles r on r.oid = p.proowner
    where p.oid = fn_identity::regprocedure;

    if fn_oid is null
      or fn_owner <> 'postgres'
      or not fn_secdef
      or not ('search_path=""' = any(fn_config))
    then
      raise exception 'function catalog validation failed for %', fn_identity;
    end if;

    if has_function_privilege('anon', fn_identity, 'execute')
      or has_function_privilege('authenticated', fn_identity, 'execute')
      or not has_function_privilege('service_role', fn_identity, 'execute')
    then
      raise exception 'function ACL validation failed for %', fn_identity;
    end if;
  end loop;
end;
$validation$;

commit;
