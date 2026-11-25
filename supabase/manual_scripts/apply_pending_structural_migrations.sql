-- ==============================================================================
-- MEU CHAMADO — PACOTE CONSOLIDADO DE MIGRATIONS ESTRUTURAIS PENDENTES (37/37)
-- Gerado em ordem exata de dependências a partir de Bloco A + Bloco B + RPCs estruturais + 202611240001 + 202611250001.
-- NÃO contém seeds fictícias, scripts específicos de uma única igreja nem dados de demonstração de Staging.
-- Todos os ALTER/GRANT/REVOKE de assinatura anterior ausente são protegidos/idempotentes.
-- Idempotente e transacional. Ao final, força reload do schema cache do PostgREST.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- ===== [1/36] supabase/migrations/20261012180000_platform_operators.sql =====
-- ==============================================================================
create table if not exists public.platform_operators (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete restrict,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint platform_operators_status_check check (status in ('active', 'suspended'))
);

create index if not exists platform_operators_status_idx
  on public.platform_operators(status);

alter table public.platform_operators enable row level security;
alter table public.platform_operators force row level security;

-- Revogar explicitamente quaisquer privilégios antes de conceder o acesso mínimo
revoke all on table public.platform_operators from public, anon, authenticated, service_role;

-- Conceder exclusivamente SELECT ao service_role nesta etapa
grant select on table public.platform_operators to service_role;

-- ==============================================================================
-- ===== [2/36] supabase/migrations/20261012193000_platform_create_church_with_owner_invitation.sql =====
-- ==============================================================================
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

-- ==============================================================================
-- ===== [3/36] supabase/migrations/20261012213000_platform_onboarding_auth_intents.sql =====
-- ==============================================================================
-- ============================================================================
-- Rastreabilidade pre-Auth e reconciliacao de intencoes de provisionamento
-- para o onboarding de igrejas da plataforma (Fase 2J.3 - Etapa 1).
--
-- Regras de seguranca e procedencia:
-- 1. Acesso a tabela somente via RPCs administrativas SECURITY DEFINER,
--    restritas a service_role e condicionadas a operador ativo em
--    public.platform_operators.
-- 2. Conta preexistente em auth.users (com ou sem senha) mantem seu metodo
--    de acesso e recebe requires_password = false.
-- 3. Intencao + igualdade de e-mail NAO comprova procedencia. A reconciliacao
--    automatica de conta criada para o onboarding exige correspondencia exata
--    de raw_app_meta_data ->> 'platform_onboarding_intent_id' com o id da
--    intencao persistida. raw_user_meta_data nunca e usado como autoridade.
-- 4. Nenhuma escrita direta em auth.users e realizada pelas RPCs.
-- ============================================================================

create table if not exists public.platform_onboarding_auth_intents (
  id uuid primary key default gen_random_uuid(),
  operator_auth_user_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key text not null,
  church_name_normalized text not null,
  invited_email_normalized text not null,
  display_name_normalized text not null,
  status text not null,
  account_origin text null,
  invited_auth_user_id uuid null references auth.users(id) on delete restrict,
  requires_password boolean null,
  conflict_reason text null,
  last_failure_code text null,
  reconciled_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_onboarding_auth_intents_operator_key_unique
    unique (operator_auth_user_id, idempotency_key),
  constraint platform_onboarding_auth_intents_idempotency_key_check
    check (
      idempotency_key = pg_catalog.btrim(idempotency_key)
      and pg_catalog.char_length(idempotency_key) between 16 and 128
    ),
  constraint platform_onboarding_auth_intents_church_name_check
    check (
      church_name_normalized = pg_catalog.btrim(church_name_normalized)
      and pg_catalog.length(church_name_normalized) between 3 and 140
    ),
  constraint platform_onboarding_auth_intents_display_name_check
    check (
      display_name_normalized = pg_catalog.btrim(display_name_normalized)
      and pg_catalog.length(display_name_normalized) between 3 and 140
    ),
  constraint platform_onboarding_auth_intents_email_check
    check (
      invited_email_normalized = pg_catalog.lower(pg_catalog.btrim(invited_email_normalized))
      and pg_catalog.char_length(invited_email_normalized) between 3 and 320
      and invited_email_normalized ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    ),
  constraint platform_onboarding_auth_intents_status_check
    check (
      status in (
        'pending_auth_creation',
        'auth_outcome_uncertain',
        'reconciled_onboarding_account',
        'resolved_preexisting',
        'completed',
        'conflict_unverified_auth_user',
        'conflict_concurrent_intent'
      )
    ),
  constraint platform_onboarding_auth_intents_account_origin_check
    check (
      account_origin is null
      or account_origin in ('preexisting', 'onboarding_created')
    ),
  constraint platform_onboarding_auth_intents_conflict_reason_check
    check (
      conflict_reason is null
      or conflict_reason in (
        'concurrent_unmarked_account',
        'mismatched_intent_marker',
        'active_intent_for_email'
      )
    ),
  constraint platform_onboarding_auth_intents_failure_code_check
    check (
      last_failure_code is null
      or last_failure_code ~ '^[a-z0-9_:-]{1,64}$'
    ),
  constraint platform_onboarding_auth_intents_state_consistency_check
    check (
      (
        (
          status in ('pending_auth_creation', 'auth_outcome_uncertain')
          and invited_auth_user_id is null
          and account_origin = 'onboarding_created'
          and requires_password = true
          and conflict_reason is null
        )
        or (
          status = 'reconciled_onboarding_account'
          and invited_auth_user_id is not null
          and account_origin = 'onboarding_created'
          and requires_password = true
          and conflict_reason is null
        )
        or (
          status = 'resolved_preexisting'
          and invited_auth_user_id is not null
          and account_origin = 'preexisting'
          and requires_password = false
          and conflict_reason is null
        )
        or (
          status = 'completed'
          and invited_auth_user_id is not null
          and account_origin in ('preexisting', 'onboarding_created')
          and requires_password is not null
          and conflict_reason is null
        )
        or (
          status in ('conflict_unverified_auth_user', 'conflict_concurrent_intent')
          and invited_auth_user_id is null
          and account_origin is null
          and requires_password is null
          and conflict_reason is not null
        )
      ) is true
    )
);

create index if not exists platform_onboarding_auth_intents_email_status_idx
  on public.platform_onboarding_auth_intents(invited_email_normalized, status);

create index if not exists platform_onboarding_auth_intents_auth_user_idx
  on public.platform_onboarding_auth_intents(invited_auth_user_id)
  where invited_auth_user_id is not null;

create unique index if not exists platform_onboarding_auth_intents_active_email_uidx
  on public.platform_onboarding_auth_intents(invited_email_normalized)
  where status in ('pending_auth_creation', 'auth_outcome_uncertain', 'reconciled_onboarding_account');

alter table public.platform_onboarding_auth_intents enable row level security;
alter table public.platform_onboarding_auth_intents force row level security;
alter table public.platform_onboarding_auth_intents owner to postgres;

revoke all on table public.platform_onboarding_auth_intents
from public, anon, authenticated, service_role;

-- ============================================================================
-- 1. Iniciar (ou recuperar em replay) intencao pre-Auth do onboarding
-- ============================================================================
create or replace function public.platform_begin_owner_onboarding_auth_intent(
  input_operator_auth_user_id uuid,
  input_idempotency_key text,
  input_church_name text,
  input_invited_email text,
  input_display_name text
)
returns table (
  intent_id uuid,
  intent_status text,
  account_origin text,
  invited_auth_user_id uuid,
  requires_password boolean,
  conflict_reason text,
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
  existing_onboarding public.platform_church_onboardings%rowtype;
  existing_intent public.platform_onboarding_auth_intents%rowtype;
  active_other_intent public.platform_onboarding_auth_intents%rowtype;
  auth_user_row record;
  v_marker_intent_id text;
  existing_profile_status text;
  persisted_intent public.platform_onboarding_auth_intents%rowtype;
begin
  normalized_idempotency_key := pg_catalog.btrim(coalesce(input_idempotency_key, ''));
  normalized_church_name := pg_catalog.btrim(coalesce(input_church_name, ''));
  normalized_email := pg_catalog.lower(pg_catalog.btrim(coalesce(input_invited_email, '')));
  normalized_name := pg_catalog.btrim(coalesce(input_display_name, ''));

  if input_operator_auth_user_id is null
    or pg_catalog.char_length(normalized_idempotency_key) < 16
    or pg_catalog.char_length(normalized_idempotency_key) > 128
    or pg_catalog.length(normalized_church_name) < 3
    or pg_catalog.length(normalized_church_name) > 140
    or normalized_email = ''
    or pg_catalog.char_length(normalized_email) > 320
    or normalized_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    or pg_catalog.length(normalized_name) < 3
    or pg_catalog.length(normalized_name) > 140
  then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  select operator_row.id
  into active_operator_id
  from public.platform_operators operator_row
  where operator_row.auth_user_id = input_operator_auth_user_id
    and operator_row.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  -- Lock Nivel 1: serializar por (operator_auth_user_id, idempotency_key) e por e-mail normalizado
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform_onboarding_key:' ||
      input_operator_auth_user_id::text || ':' ||
      normalized_idempotency_key,
      0
    )
  );

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform_onboarding_email:' || normalized_email,
      0
    )
  );

  -- Preservar requires_password original para operacoes ja concluidas em platform_church_onboardings
  select onboarding.*
  into existing_onboarding
  from public.platform_church_onboardings onboarding
  where onboarding.operator_auth_user_id = input_operator_auth_user_id
    and onboarding.idempotency_key = normalized_idempotency_key
  for share;

  if found then
    if existing_onboarding.church_name_normalized is distinct from normalized_church_name
      or existing_onboarding.invited_email_normalized is distinct from normalized_email
      or existing_onboarding.display_name_normalized is distinct from normalized_name
    then
      raise exception using errcode = 'P0001', message = 'idempotency key payload mismatch';
    end if;

    insert into public.platform_onboarding_auth_intents (
      operator_auth_user_id,
      idempotency_key,
      church_name_normalized,
      invited_email_normalized,
      display_name_normalized,
      status,
      account_origin,
      invited_auth_user_id,
      requires_password,
      conflict_reason,
      reconciled_at,
      updated_at
    ) values (
      input_operator_auth_user_id,
      normalized_idempotency_key,
      normalized_church_name,
      normalized_email,
      normalized_name,
      'completed',
      case when existing_onboarding.requires_password then 'onboarding_created' else 'preexisting' end,
      existing_onboarding.invited_auth_user_id,
      existing_onboarding.requires_password,
      null,
      pg_catalog.now(),
      pg_catalog.now()
    )
    on conflict (operator_auth_user_id, idempotency_key) do update
    set
      status = 'completed',
      account_origin = case when existing_onboarding.requires_password then 'onboarding_created' else 'preexisting' end,
      invited_auth_user_id = existing_onboarding.invited_auth_user_id,
      requires_password = existing_onboarding.requires_password,
      conflict_reason = null,
      reconciled_at = coalesce(public.platform_onboarding_auth_intents.reconciled_at, pg_catalog.now()),
      updated_at = pg_catalog.now()
    returning * into persisted_intent;

    return query select
      persisted_intent.id,
      persisted_intent.status,
      persisted_intent.account_origin,
      persisted_intent.invited_auth_user_id,
      persisted_intent.requires_password,
      persisted_intent.conflict_reason,
      true;
    return;
  end if;

  -- Verificar se ja existe intencao para (operator_auth_user_id, idempotency_key)
  select intent.*
  into existing_intent
  from public.platform_onboarding_auth_intents intent
  where intent.operator_auth_user_id = input_operator_auth_user_id
    and intent.idempotency_key = normalized_idempotency_key
  for update;

  if found then
    if existing_intent.church_name_normalized is distinct from normalized_church_name
      or existing_intent.invited_email_normalized is distinct from normalized_email
      or existing_intent.display_name_normalized is distinct from normalized_name
    then
      raise exception using errcode = 'P0001', message = 'idempotency key payload mismatch';
    end if;

    -- Se a intencao estava aguardando criacao ou com resultado incerto, tentar reconciliar
    if existing_intent.status in ('pending_auth_creation', 'auth_outcome_uncertain') then
      select
        auth_user.id,
        auth_user.raw_app_meta_data
      into auth_user_row
      from auth.users auth_user
      where pg_catalog.lower(pg_catalog.btrim(auth_user.email)) = normalized_email;

      if found then
        v_marker_intent_id := case
          when pg_catalog.jsonb_typeof(auth_user_row.raw_app_meta_data) = 'object'
            then nullif(pg_catalog.btrim(auth_user_row.raw_app_meta_data ->> 'platform_onboarding_intent_id'), '')
          else null
        end;

        if v_marker_intent_id = existing_intent.id::text then
          perform pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(
              'church_member_user_lock:' || auth_user_row.id::text,
              0
            )
          );

          select profile.status
          into existing_profile_status
          from public.user_profiles profile
          where profile.auth_user_id = auth_user_row.id
          for share;

          if found and existing_profile_status <> 'active' then
            raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
          end if;

          perform 1
          from public.church_memberships membership
          where membership.auth_user_id = auth_user_row.id
          for update;

          if exists (
            select 1
            from public.church_memberships membership
            where membership.auth_user_id = auth_user_row.id
              and membership.status = 'active'
              and membership.accepted_at is not null
          ) or exists (
            select 1
            from public.church_memberships membership
            join public.church_team_invitations invitation
              on invitation.membership_id = membership.id
             and invitation.church_id = membership.church_id
            where membership.auth_user_id = auth_user_row.id
              and membership.accepted_at is null
              and membership.status in ('active', 'invited')
              and invitation.consumed_at is null
              and invitation.revoked_at is null
              and invitation.expires_at > pg_catalog.now()
          ) then
            raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
          end if;

          update public.platform_onboarding_auth_intents intent
          set
            status = 'reconciled_onboarding_account',
            account_origin = 'onboarding_created',
            invited_auth_user_id = auth_user_row.id,
            requires_password = true,
            conflict_reason = null,
            reconciled_at = coalesce(intent.reconciled_at, pg_catalog.now()),
            updated_at = pg_catalog.now()
          where intent.id = existing_intent.id
          returning * into existing_intent;
        else
          update public.platform_onboarding_auth_intents intent
          set
            status = 'conflict_unverified_auth_user',
            account_origin = null,
            invited_auth_user_id = null,
            requires_password = null,
            conflict_reason = case
              when v_marker_intent_id is null then 'concurrent_unmarked_account'
              else 'mismatched_intent_marker'
            end,
            updated_at = pg_catalog.now()
          where intent.id = existing_intent.id
          returning * into existing_intent;
        end if;
      end if;
    end if;

    return query select
      existing_intent.id,
      existing_intent.status,
      existing_intent.account_origin,
      existing_intent.invited_auth_user_id,
      existing_intent.requires_password,
      existing_intent.conflict_reason,
      true;
    return;
  end if;

  -- Verificar se outra intencao para o mesmo e-mail esta em andamento por este ou outro operador
  select intent.*
  into active_other_intent
  from public.platform_onboarding_auth_intents intent
  where intent.invited_email_normalized = normalized_email
    and intent.status in ('pending_auth_creation', 'auth_outcome_uncertain', 'reconciled_onboarding_account')
  for update;

  if found then
    -- Se a outra intencao ja tiver concluido o onboarding na tabela principal, sincroniza-la
    if exists (
      select 1
      from public.platform_church_onboardings onboarding
      where onboarding.operator_auth_user_id = active_other_intent.operator_auth_user_id
        and onboarding.idempotency_key = active_other_intent.idempotency_key
    ) then
      select onboarding.*
      into existing_onboarding
      from public.platform_church_onboardings onboarding
      where onboarding.operator_auth_user_id = active_other_intent.operator_auth_user_id
        and onboarding.idempotency_key = active_other_intent.idempotency_key
      for share;

      update public.platform_onboarding_auth_intents intent
      set
        status = 'completed',
        account_origin = case when existing_onboarding.requires_password then 'onboarding_created' else 'preexisting' end,
        invited_auth_user_id = existing_onboarding.invited_auth_user_id,
        requires_password = existing_onboarding.requires_password,
        conflict_reason = null,
        reconciled_at = coalesce(intent.reconciled_at, pg_catalog.now()),
        updated_at = pg_catalog.now()
      where intent.id = active_other_intent.id;
    else
      insert into public.platform_onboarding_auth_intents (
        operator_auth_user_id,
        idempotency_key,
        church_name_normalized,
        invited_email_normalized,
        display_name_normalized,
        status,
        account_origin,
        invited_auth_user_id,
        requires_password,
        conflict_reason
      ) values (
        input_operator_auth_user_id,
        normalized_idempotency_key,
        normalized_church_name,
        normalized_email,
        normalized_name,
        'conflict_concurrent_intent',
        null,
        null,
        null,
        'active_intent_for_email'
      )
      returning * into persisted_intent;

      return query select
        persisted_intent.id,
        persisted_intent.status,
        persisted_intent.account_origin,
        persisted_intent.invited_auth_user_id,
        persisted_intent.requires_password,
        persisted_intent.conflict_reason,
        false;
      return;
    end if;
  end if;

  -- Consultar se ja existe conta em auth.users para o e-mail normalizado
  select
    auth_user.id,
    auth_user.raw_app_meta_data
  into auth_user_row
  from auth.users auth_user
  where pg_catalog.lower(pg_catalog.btrim(auth_user.email)) = normalized_email;

  if found then
    -- Extrair marcador exclusivamente de raw_app_meta_data (nunca raw_user_meta_data)
    v_marker_intent_id := case
      when pg_catalog.jsonb_typeof(auth_user_row.raw_app_meta_data) = 'object'
        then nullif(pg_catalog.btrim(auth_user_row.raw_app_meta_data ->> 'platform_onboarding_intent_id'), '')
      else null
    end;

    -- Se a conta carrega marcador de outra intencao de onboarding e nao foi concluida,
    -- tratar como conflito controlado sem alterar senha, metadados ou excluir conta
    if v_marker_intent_id is not null then
      insert into public.platform_onboarding_auth_intents (
        operator_auth_user_id,
        idempotency_key,
        church_name_normalized,
        invited_email_normalized,
        display_name_normalized,
        status,
        account_origin,
        invited_auth_user_id,
        requires_password,
        conflict_reason
      ) values (
        input_operator_auth_user_id,
        normalized_idempotency_key,
        normalized_church_name,
        normalized_email,
        normalized_name,
        'conflict_unverified_auth_user',
        null,
        null,
        null,
        'mismatched_intent_marker'
      )
      returning * into persisted_intent;

      return query select
        persisted_intent.id,
        persisted_intent.status,
        persisted_intent.account_origin,
        persisted_intent.invited_auth_user_id,
        persisted_intent.requires_password,
        persisted_intent.conflict_reason,
        false;
      return;
    end if;

    -- Conta preexistente (com ou sem senha): validar elegibilidade e preservar requires_password = false
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(
        'church_member_user_lock:' || auth_user_row.id::text,
        0
      )
    );

    select profile.status
    into existing_profile_status
    from public.user_profiles profile
    where profile.auth_user_id = auth_user_row.id
    for share;

    if found and existing_profile_status <> 'active' then
      raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
    end if;

    perform 1
    from public.church_memberships membership
    where membership.auth_user_id = auth_user_row.id
    for update;

    if exists (
      select 1
      from public.church_memberships membership
      where membership.auth_user_id = auth_user_row.id
        and membership.status = 'active'
        and membership.accepted_at is not null
    ) or exists (
      select 1
      from public.church_memberships membership
      join public.church_team_invitations invitation
        on invitation.membership_id = membership.id
       and invitation.church_id = membership.church_id
      where membership.auth_user_id = auth_user_row.id
        and membership.accepted_at is null
        and membership.status in ('active', 'invited')
        and invitation.consumed_at is null
        and invitation.revoked_at is null
        and invitation.expires_at > pg_catalog.now()
    ) then
      raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
    end if;

    insert into public.platform_onboarding_auth_intents (
      operator_auth_user_id,
      idempotency_key,
      church_name_normalized,
      invited_email_normalized,
      display_name_normalized,
      status,
      account_origin,
      invited_auth_user_id,
      requires_password,
      conflict_reason,
      reconciled_at
    ) values (
      input_operator_auth_user_id,
      normalized_idempotency_key,
      normalized_church_name,
      normalized_email,
      normalized_name,
      'resolved_preexisting',
      'preexisting',
      auth_user_row.id,
      false,
      null,
      pg_catalog.now()
    )
    returning * into persisted_intent;

    return query select
      persisted_intent.id,
      persisted_intent.status,
      persisted_intent.account_origin,
      persisted_intent.invited_auth_user_id,
      persisted_intent.requires_password,
      persisted_intent.conflict_reason,
      false;
    return;
  end if;

  -- Nenhuma conta em auth.users: registrar intencao antes da chamada Auth Admin
  insert into public.platform_onboarding_auth_intents (
    operator_auth_user_id,
    idempotency_key,
    church_name_normalized,
    invited_email_normalized,
    display_name_normalized,
    status,
    account_origin,
    invited_auth_user_id,
    requires_password,
    conflict_reason
  ) values (
    input_operator_auth_user_id,
    normalized_idempotency_key,
    normalized_church_name,
    normalized_email,
    normalized_name,
    'pending_auth_creation',
    'onboarding_created',
    null,
    true,
    null
  )
  returning * into persisted_intent;

  return query select
    persisted_intent.id,
    persisted_intent.status,
    persisted_intent.account_origin,
    persisted_intent.invited_auth_user_id,
    persisted_intent.requires_password,
    persisted_intent.conflict_reason,
    false;
end;
$function$;

-- ============================================================================
-- 2. Reconciliar intencao pre-Auth (pos-createUser ou apos resultado incerto)
-- ============================================================================
create or replace function public.platform_reconcile_owner_onboarding_auth_intent(
  input_operator_auth_user_id uuid,
  input_intent_id uuid,
  input_auth_outcome_uncertain boolean default false,
  input_failure_code text default null
)
returns table (
  intent_id uuid,
  intent_status text,
  account_origin text,
  invited_auth_user_id uuid,
  requires_password boolean,
  conflict_reason text,
  idempotent_replay boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  active_operator_id uuid;
  sanitized_failure_code text;
  v_intent_operator_id uuid;
  v_intent_key text;
  v_intent_email text;
  target_intent public.platform_onboarding_auth_intents%rowtype;
  existing_onboarding public.platform_church_onboardings%rowtype;
  auth_user_row record;
  v_marker_intent_id text;
  existing_profile_status text;
begin
  sanitized_failure_code := nullif(pg_catalog.btrim(coalesce(input_failure_code, '')), '');

  if input_operator_auth_user_id is null
    or input_intent_id is null
    or (
      sanitized_failure_code is not null
      and sanitized_failure_code !~ '^[a-z0-9_:-]{1,64}$'
    )
  then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  select operator_row.id
  into active_operator_id
  from public.platform_operators operator_row
  where operator_row.auth_user_id = input_operator_auth_user_id
    and operator_row.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  -- Leitura inicial sem lock de linha para descobrir identificadores
  select
    intent.operator_auth_user_id,
    intent.idempotency_key,
    intent.invited_email_normalized
  into
    v_intent_operator_id,
    v_intent_key,
    v_intent_email
  from public.platform_onboarding_auth_intents intent
  where intent.id = input_intent_id;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  -- Advisory locks na MESMA ordem canonica de begin (chave -> email)
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform_onboarding_key:' ||
      v_intent_operator_id::text || ':' ||
      v_intent_key,
      0
    )
  );

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform_onboarding_email:' || v_intent_email,
      0
    )
  );

  -- Releitura e lock de linha FOR UPDATE, revalidando identificadores
  select intent.*
  into target_intent
  from public.platform_onboarding_auth_intents intent
  where intent.id = input_intent_id
  for update;

  if not found
    or target_intent.operator_auth_user_id is distinct from v_intent_operator_id
    or target_intent.idempotency_key is distinct from v_intent_key
    or target_intent.invited_email_normalized is distinct from v_intent_email
  then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  -- Se o onboarding ja foi concluido, preservar requires_password original
  select onboarding.*
  into existing_onboarding
  from public.platform_church_onboardings onboarding
  where onboarding.operator_auth_user_id = target_intent.operator_auth_user_id
    and onboarding.idempotency_key = target_intent.idempotency_key
  for share;

  if found then
    if target_intent.status <> 'completed'
      or target_intent.invited_auth_user_id is distinct from existing_onboarding.invited_auth_user_id
      or target_intent.requires_password is distinct from existing_onboarding.requires_password
    then
      update public.platform_onboarding_auth_intents intent
      set
        status = 'completed',
        account_origin = case when existing_onboarding.requires_password then 'onboarding_created' else 'preexisting' end,
        invited_auth_user_id = existing_onboarding.invited_auth_user_id,
        requires_password = existing_onboarding.requires_password,
        conflict_reason = null,
        reconciled_at = coalesce(intent.reconciled_at, pg_catalog.now()),
        updated_at = pg_catalog.now()
      where intent.id = target_intent.id
      returning * into target_intent;
    end if;

    return query select
      target_intent.id,
      target_intent.status,
      target_intent.account_origin,
      target_intent.invited_auth_user_id,
      target_intent.requires_password,
      target_intent.conflict_reason,
      true;
    return;
  end if;

  -- Estados ja resolvidos ou em conflito permanecem imutaveis no replay
  if target_intent.status in (
    'resolved_preexisting',
    'reconciled_onboarding_account',
    'conflict_unverified_auth_user',
    'conflict_concurrent_intent',
    'completed'
  ) then
    return query select
      target_intent.id,
      target_intent.status,
      target_intent.account_origin,
      target_intent.invited_auth_user_id,
      target_intent.requires_password,
      target_intent.conflict_reason,
      true;
    return;
  end if;

  -- Estado pending_auth_creation ou auth_outcome_uncertain: verificar auth.users
  select
    auth_user.id,
    auth_user.raw_app_meta_data
  into auth_user_row
  from auth.users auth_user
  where pg_catalog.lower(pg_catalog.btrim(auth_user.email)) = target_intent.invited_email_normalized;

  if not found then
    if coalesce(input_auth_outcome_uncertain, false) or target_intent.status = 'auth_outcome_uncertain' then
      update public.platform_onboarding_auth_intents intent
      set
        status = 'auth_outcome_uncertain',
        last_failure_code = coalesce(sanitized_failure_code, intent.last_failure_code),
        updated_at = pg_catalog.now()
      where intent.id = target_intent.id
      returning * into target_intent;
    elsif sanitized_failure_code is not null then
      update public.platform_onboarding_auth_intents intent
      set
        last_failure_code = sanitized_failure_code,
        updated_at = pg_catalog.now()
      where intent.id = target_intent.id
      returning * into target_intent;
    end if;

    return query select
      target_intent.id,
      target_intent.status,
      target_intent.account_origin,
      target_intent.invited_auth_user_id,
      target_intent.requires_password,
      target_intent.conflict_reason,
      false;
    return;
  end if;

  -- Conta encontrada em auth.users: validar marcador administrativo em raw_app_meta_data
  v_marker_intent_id := case
    when pg_catalog.jsonb_typeof(auth_user_row.raw_app_meta_data) = 'object'
      then nullif(pg_catalog.btrim(auth_user_row.raw_app_meta_data ->> 'platform_onboarding_intent_id'), '')
    else null
  end;

  if v_marker_intent_id is distinct from target_intent.id::text then
    update public.platform_onboarding_auth_intents intent
    set
      status = 'conflict_unverified_auth_user',
      account_origin = null,
      invited_auth_user_id = null,
      requires_password = null,
      conflict_reason = case
        when v_marker_intent_id is null then 'concurrent_unmarked_account'
        else 'mismatched_intent_marker'
      end,
      last_failure_code = coalesce(sanitized_failure_code, intent.last_failure_code),
      updated_at = pg_catalog.now()
    where intent.id = target_intent.id
    returning * into target_intent;

    return query select
      target_intent.id,
      target_intent.status,
      target_intent.account_origin,
      target_intent.invited_auth_user_id,
      target_intent.requires_password,
      target_intent.conflict_reason,
      false;
    return;
  end if;

  -- Marcador administrativo corresponde exatamente a target_intent.id
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || auth_user_row.id::text,
      0
    )
  );

  select profile.status
  into existing_profile_status
  from public.user_profiles profile
  where profile.auth_user_id = auth_user_row.id
  for share;

  if found and existing_profile_status <> 'active' then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  perform 1
  from public.church_memberships membership
  where membership.auth_user_id = auth_user_row.id
  for update;

  if exists (
    select 1
    from public.church_memberships membership
    where membership.auth_user_id = auth_user_row.id
      and membership.status = 'active'
      and membership.accepted_at is not null
  ) or exists (
    select 1
    from public.church_memberships membership
    join public.church_team_invitations invitation
      on invitation.membership_id = membership.id
     and invitation.church_id = membership.church_id
    where membership.auth_user_id = auth_user_row.id
      and membership.accepted_at is null
      and membership.status in ('active', 'invited')
      and invitation.consumed_at is null
      and invitation.revoked_at is null
      and invitation.expires_at > pg_catalog.now()
  ) then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  update public.platform_onboarding_auth_intents intent
  set
    status = 'reconciled_onboarding_account',
    account_origin = 'onboarding_created',
    invited_auth_user_id = auth_user_row.id,
    requires_password = true,
    conflict_reason = null,
    last_failure_code = coalesce(sanitized_failure_code, intent.last_failure_code),
    reconciled_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where intent.id = target_intent.id
  returning * into target_intent;

  return query select
    target_intent.id,
    target_intent.status,
    target_intent.account_origin,
    target_intent.invited_auth_user_id,
    target_intent.requires_password,
    target_intent.conflict_reason,
    false;
end;
$function$;

-- ============================================================================
-- 3. Consultar intencao pre-Auth por intent_id ou idempotency_key
-- ============================================================================
create or replace function public.platform_get_owner_onboarding_auth_intent(
  input_operator_auth_user_id uuid,
  input_intent_id uuid default null,
  input_idempotency_key text default null
)
returns table (
  intent_id uuid,
  operator_auth_user_id uuid,
  idempotency_key text,
  church_name_normalized text,
  invited_email_normalized text,
  display_name_normalized text,
  intent_status text,
  account_origin text,
  invited_auth_user_id uuid,
  requires_password boolean,
  conflict_reason text,
  last_failure_code text,
  reconciled_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  active_operator_id uuid;
  normalized_idempotency_key text;
  target_intent public.platform_onboarding_auth_intents%rowtype;
  existing_onboarding public.platform_church_onboardings%rowtype;
begin
  normalized_idempotency_key := nullif(pg_catalog.btrim(coalesce(input_idempotency_key, '')), '');

  if input_operator_auth_user_id is null
    or (input_intent_id is null and normalized_idempotency_key is null)
  then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  select operator_row.id
  into active_operator_id
  from public.platform_operators operator_row
  where operator_row.auth_user_id = input_operator_auth_user_id
    and operator_row.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform onboarding auth intent';
  end if;

  select intent.*
  into target_intent
  from public.platform_onboarding_auth_intents intent
  where (input_intent_id is null or intent.id = input_intent_id)
    and (
      normalized_idempotency_key is null
      or (
        intent.operator_auth_user_id = input_operator_auth_user_id
        and intent.idempotency_key = normalized_idempotency_key
      )
    )
  for share;

  if not found then
    return;
  end if;

  select onboarding.*
  into existing_onboarding
  from public.platform_church_onboardings onboarding
  where onboarding.operator_auth_user_id = target_intent.operator_auth_user_id
    and onboarding.idempotency_key = target_intent.idempotency_key
  for share;

  if found then
    return query select
      target_intent.id,
      target_intent.operator_auth_user_id,
      target_intent.idempotency_key,
      target_intent.church_name_normalized,
      target_intent.invited_email_normalized,
      target_intent.display_name_normalized,
      'completed'::text,
      case when existing_onboarding.requires_password then 'onboarding_created'::text else 'preexisting'::text end,
      existing_onboarding.invited_auth_user_id,
      existing_onboarding.requires_password,
      null::text,
      target_intent.last_failure_code,
      coalesce(target_intent.reconciled_at, existing_onboarding.created_at),
      target_intent.created_at,
      target_intent.updated_at;
    return;
  end if;

  return query select
    target_intent.id,
    target_intent.operator_auth_user_id,
    target_intent.idempotency_key,
    target_intent.church_name_normalized,
    target_intent.invited_email_normalized,
    target_intent.display_name_normalized,
    target_intent.status,
    target_intent.account_origin,
    target_intent.invited_auth_user_id,
    target_intent.requires_password,
    target_intent.conflict_reason,
    target_intent.last_failure_code,
    target_intent.reconciled_at,
    target_intent.created_at,
    target_intent.updated_at;
end;
$function$;

do $functions$
declare
  fn_signature text;
begin
  foreach fn_signature in array array[
    'public.platform_begin_owner_onboarding_auth_intent(uuid, text, text, text, text)',
    'public.platform_reconcile_owner_onboarding_auth_intent(uuid, uuid, boolean, text)',
    'public.platform_get_owner_onboarding_auth_intent(uuid, uuid, text)'
  ]
  loop
    execute format('alter function %s owner to postgres', fn_signature);
    execute format('revoke all on function %s from public, anon, authenticated', fn_signature);
    execute format('grant execute on function %s to service_role', fn_signature);
  end loop;
end;
$functions$;

-- ==============================================================================
-- ===== [4/36] supabase/migrations/20261012220000_platform_create_church_with_auth_intents.sql =====
-- ==============================================================================
-- ============================================================================
-- Integracao da intencao pre-Auth ao onboarding de igrejas da plataforma
-- (Fase 2J.3 - Etapa 2).
--
-- Regras de integracao:
-- 1. Exige intencao pre-Auth elegivel (resolved_preexisting ou
--    reconciled_onboarding_account) para criacao de nova igreja.
-- 2. Deriva e valida auth_user_id e requires_password a partir da intencao.
-- 3. Transicao atomica da intencao para 'completed' na mesma transacao
--    PostgreSQL da criacao da igreja, membership, convite e onboarding.
-- 4. Ordem de locks canonica preservada:
--    chave de idempotencia -> e-mail -> usuario -> locks de linhas.
-- 5. Replay idempotente preservado, inclusive para onboardings legados
--    anteriores a introducao das intencoes pre-Auth.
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
  input_requires_password boolean default null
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
  existing_onboarding public.platform_church_onboardings%rowtype;
  target_intent public.platform_onboarding_auth_intents%rowtype;
  effective_invited_auth_user_id uuid;
  effective_requires_password boolean;
  auth_email text;
  v_auth_app_meta jsonb;
  v_marker_intent_id text;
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
    or pg_catalog.char_length(normalized_idempotency_key) < 16
    or pg_catalog.char_length(normalized_idempotency_key) > 128
    or pg_catalog.length(normalized_church_name) < 3
    or pg_catalog.length(normalized_church_name) > 140
    or normalized_email = ''
    or pg_catalog.char_length(normalized_email) > 320
    or normalized_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    or pg_catalog.length(normalized_name) < 3
    or pg_catalog.length(normalized_name) > 140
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

  -- Lock Nivel 1A: serializar por (operator_auth_user_id, idempotency_key)
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform_onboarding_key:' ||
      input_operator_auth_user_id::text || ':' ||
      normalized_idempotency_key,
      0
    )
  );

  -- Lock Nivel 1B: serializar por e-mail normalizado
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform_onboarding_email:' || normalized_email,
      0
    )
  );

  -- Replay idempotente de onboarding ja concluido (preserva registros anteriores a auth intents)
  select onboarding.*
  into existing_onboarding
  from public.platform_church_onboardings onboarding
  where onboarding.operator_auth_user_id = input_operator_auth_user_id
    and onboarding.idempotency_key = normalized_idempotency_key
  for update;

  if found then
    if existing_onboarding.church_name_normalized is distinct from normalized_church_name
      or existing_onboarding.invited_email_normalized is distinct from normalized_email
      or (input_invited_auth_user_id is not null and existing_onboarding.invited_auth_user_id is distinct from input_invited_auth_user_id)
      or existing_onboarding.display_name_normalized is distinct from normalized_name
      or (input_requires_password is not null and existing_onboarding.requires_password is distinct from input_requires_password)
    then
      raise exception using errcode = 'P0001', message = 'idempotency key payload mismatch';
    end if;

    -- Se houver intencao pre-Auth persistida para a mesma chave, sincroniza-la para completed
    update public.platform_onboarding_auth_intents intent
    set
      status = 'completed',
      account_origin = case when existing_onboarding.requires_password then 'onboarding_created' else 'preexisting' end,
      invited_auth_user_id = existing_onboarding.invited_auth_user_id,
      requires_password = existing_onboarding.requires_password,
      conflict_reason = null,
      reconciled_at = coalesce(intent.reconciled_at, pg_catalog.now()),
      updated_at = pg_catalog.now()
    where intent.operator_auth_user_id = input_operator_auth_user_id
      and intent.idempotency_key = normalized_idempotency_key
      and intent.status <> 'completed';

    return query select
      existing_onboarding.initial_invitation_id,
      existing_onboarding.church_id,
      existing_onboarding.membership_id,
      existing_onboarding.initial_expires_at,
      existing_onboarding.requires_password,
      true;
    return;
  end if;

  -- Nao e replay: validar digest e expiracao obrigatorios para novo convite
  if input_token_digest is null
    or pg_catalog.octet_length(input_token_digest) <> 32
    or input_expires_at is null
    or input_expires_at <= pg_catalog.now()
    or input_expires_at > pg_catalog.now() + interval '7 days'
  then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Nao e replay: exigir intencao pre-Auth elegivel
  select intent.*
  into target_intent
  from public.platform_onboarding_auth_intents intent
  where intent.operator_auth_user_id = input_operator_auth_user_id
    and intent.idempotency_key = normalized_idempotency_key
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Aceitar somente estados elegiveis (nao pendente, nao incerto, nao conflito)
  if target_intent.status not in ('resolved_preexisting', 'reconciled_onboarding_account') then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Validar correspondencia do payload normalizado com a intencao
  if target_intent.church_name_normalized is distinct from normalized_church_name
    or target_intent.invited_email_normalized is distinct from normalized_email
    or target_intent.display_name_normalized is distinct from normalized_name
  then
    raise exception using errcode = 'P0001', message = 'idempotency key payload mismatch';
  end if;

  -- Derivar e validar auth_user_id e requires_password com a intencao persistida
  if (input_invited_auth_user_id is not null and input_invited_auth_user_id is distinct from target_intent.invited_auth_user_id)
    or (input_requires_password is not null and input_requires_password is distinct from target_intent.requires_password)
  then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  effective_invited_auth_user_id := target_intent.invited_auth_user_id;
  effective_requires_password := target_intent.requires_password;

  if effective_invited_auth_user_id is null or effective_requires_password is null then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Lock Nivel 2: serializar por usuario ANTES dos locks de membership/convite
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || effective_invited_auth_user_id::text,
      0
    )
  );

  select
    pg_catalog.lower(pg_catalog.btrim(auth_user.email)),
    auth_user.raw_app_meta_data
  into
    auth_email,
    v_auth_app_meta
  from auth.users auth_user
  where auth_user.id = effective_invited_auth_user_id;

  if auth_email is null or auth_email is distinct from normalized_email then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Se a intencao era reconciled_onboarding_account, validar marcador administrativo em raw_app_meta_data
  if target_intent.status = 'reconciled_onboarding_account' then
    v_marker_intent_id := case
      when pg_catalog.jsonb_typeof(v_auth_app_meta) = 'object'
        then nullif(pg_catalog.btrim(v_auth_app_meta ->> 'platform_onboarding_intent_id'), '')
      else null
    end;

    if v_marker_intent_id is distinct from target_intent.id::text then
      raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
    end if;
  end if;

  select profile.status
  into existing_profile_status
  from public.user_profiles profile
  where profile.auth_user_id = effective_invited_auth_user_id
  for share;

  if found and existing_profile_status <> 'active' then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  perform 1
  from public.church_memberships membership
  where membership.auth_user_id = effective_invited_auth_user_id
  for update;

  if exists (
    select 1
    from public.church_memberships membership
    where membership.auth_user_id = effective_invited_auth_user_id
      and membership.status = 'active'
      and membership.accepted_at is not null
  ) or exists (
    select 1
    from public.church_memberships membership
    join public.church_team_invitations invitation
      on invitation.membership_id = membership.id
     and invitation.church_id = membership.church_id
    where membership.auth_user_id = effective_invited_auth_user_id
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
    effective_invited_auth_user_id,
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
    effective_invited_auth_user_id,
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
    effective_invited_auth_user_id,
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

  -- Atualizacao atomica da intencao para completed na mesma transacao
  update public.platform_onboarding_auth_intents intent
  set
    status = 'completed',
    account_origin = target_intent.account_origin,
    invited_auth_user_id = effective_invited_auth_user_id,
    requires_password = effective_requires_password,
    conflict_reason = null,
    reconciled_at = coalesce(intent.reconciled_at, pg_catalog.now()),
    updated_at = pg_catalog.now()
  where intent.id = target_intent.id;

  return query select
    created_invitation.id,
    created_invitation.church_id,
    created_invitation.membership_id,
    created_invitation.expires_at,
    created_invitation.requires_password,
    false;
end;
$function$;

do $grant$
begin
  alter function public.platform_create_church_with_owner_invitation(uuid, text, text, text, uuid, text, bytea, timestamptz, boolean) owner to postgres;
  revoke all on function public.platform_create_church_with_owner_invitation(uuid, text, text, text, uuid, text, bytea, timestamptz, boolean) from public, anon, authenticated;
  grant execute on function public.platform_create_church_with_owner_invitation(uuid, text, text, text, uuid, text, bytea, timestamptz, boolean) to service_role;
end;
$grant$;

-- ==============================================================================
-- ===== [5/36] supabase/migrations/20261013200000_platform_owner_invitation_dispatch_coordination.sql =====
-- ==============================================================================
-- ============================================================================
-- 20261013200000_platform_owner_invitation_dispatch_coordination.sql
--
-- Coordenacao Persistente de Despacho e Reenvio do Convite do Owner
--
-- 1. Tabela platform_church_owner_invitation_dispatches (1:1 por membership).
-- 2. platform_acquire_initial_owner_invitation_dispatch (envio inicial).
-- 3. platform_replace_church_owner_invitation_with_dispatch (reenvio atomico).
-- 4. platform_mark_owner_invitation_dispatch_in_flight (marca inicio do envio externo).
-- 5. platform_finalize_owner_invitation_dispatch (finalizacao condicionada).
-- ============================================================================


-- ============================================================================
-- 1. Tabela de Coordenacao por Membership
-- ============================================================================
create table if not exists public.platform_church_owner_invitation_dispatches (
  membership_id uuid primary key,
  church_id uuid not null references public.churches(id) on delete restrict,
  active_invitation_id uuid not null references public.church_team_invitations(id) on delete restrict,
  current_attempt_id uuid not null,
  dispatch_status text not null,
  lease_expires_at timestamptz,
  cooldown_until timestamptz,
  cooldown_seconds integer not null default 15,
  last_attempt_at timestamptz not null default pg_catalog.clock_timestamp(),
  provider_message_id text,
  failure_reason text,
  constraint platform_owner_dispatch_membership_church_fkey
    foreign key (membership_id, church_id)
    references public.church_memberships(id, church_id)
    on delete restrict,
  constraint platform_owner_dispatch_status_check
    check (dispatch_status in (
      'prepared',
      'dispatch_in_flight',
      'accepted_by_provider',
      'confirmed_failure',
      'rate_limited',
      'unknown_outcome',
      'interrupted_pre_send'
    )),
  constraint platform_owner_dispatch_cooldown_seconds_check
    check (cooldown_seconds >= 10 and cooldown_seconds <= 300),
  constraint platform_owner_dispatch_lease_check
    check (
      lease_expires_at is null
      or lease_expires_at > last_attempt_at
    ),
  constraint platform_owner_dispatch_provider_message_id_check
    check (
      provider_message_id is null
      or (
        pg_catalog.octet_length(provider_message_id) >= 1
        and pg_catalog.octet_length(provider_message_id) <= 255
      )
    ),
  constraint platform_owner_dispatch_failure_reason_check
    check (
      failure_reason is null
      or failure_reason in (
        'bad_request',
        'unauthorized',
        'forbidden',
        'unprocessable_entity',
        'rate_limited',
        'gateway_timeout',
        'network_timeout',
        'connection_error',
        'service_unavailable',
        'internal_provider_error',
        'unknown_provider_error',
        'client_aborted'
      )
    ),
  constraint platform_owner_dispatch_payload_consistency_check
    check (
      (dispatch_status = 'accepted_by_provider' and provider_message_id is not null and failure_reason is null)
      or (dispatch_status in ('confirmed_failure', 'rate_limited', 'unknown_outcome') and provider_message_id is null and failure_reason is not null)
      or (dispatch_status = 'interrupted_pre_send' and provider_message_id is null)
      or (dispatch_status in ('prepared', 'dispatch_in_flight') and provider_message_id is null and failure_reason is null)
    )
);

create index if not exists platform_owner_dispatches_church_idx
  on public.platform_church_owner_invitation_dispatches (church_id);

create index if not exists platform_owner_dispatches_active_invitation_idx
  on public.platform_church_owner_invitation_dispatches (active_invitation_id);

alter table public.platform_church_owner_invitation_dispatches enable row level security;
alter table public.platform_church_owner_invitation_dispatches force row level security;

revoke all on table public.platform_church_owner_invitation_dispatches from public, anon, authenticated, service_role;

-- ============================================================================
-- 2. RPC: Aquisicao do Envio Inicial
-- ============================================================================
create or replace function public.platform_acquire_initial_owner_invitation_dispatch(
  input_operator_auth_user_id uuid,
  input_membership_id uuid,
  input_invitation_id uuid,
  input_lease_seconds integer,
  input_cooldown_seconds integer
)
returns table (
  attempt_id uuid,
  acquired boolean,
  rejection_reason text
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
  target_invitation public.church_team_invitations%rowtype;
  target_coordination public.platform_church_owner_invitation_dispatches%rowtype;
  v_new_attempt_id uuid;
  v_lease_interval interval;
  v_cooldown_interval interval;
begin
  if input_operator_auth_user_id is null
    or input_membership_id is null
    or input_invitation_id is null
    or input_lease_seconds is null
    or input_lease_seconds < 15
    or input_lease_seconds > 120
    or input_cooldown_seconds is null
    or input_cooldown_seconds < 10
    or input_cooldown_seconds > 300
  then
    raise exception using errcode = 'P0001', message = 'invalid dispatch parameters';
  end if;

  select operator_row.id
  into active_operator_id
  from public.platform_operators operator_row
  where operator_row.auth_user_id = input_operator_auth_user_id
    and operator_row.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform operator';
  end if;

  -- 1. Identificar usuario antes dos locks de linha
  select membership.auth_user_id
  into target_auth_user_id
  from public.church_memberships membership
  where membership.id = input_membership_id;

  if not found or target_auth_user_id is null then
    raise exception using errcode = 'P0001', message = 'membership not found';
  end if;

  -- 2. Lock Nivel 2: lock advisory de usuario antes de qualquer lock de tabela
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || target_auth_user_id::text,
      0
    )
  );

  -- 3. Lock Nivel 3: linha de coordenacao para serializacao
  select coordination.*
  into target_coordination
  from public.platform_church_owner_invitation_dispatches coordination
  where coordination.membership_id = input_membership_id
  for update;

  if found then
    -- Se ha tentativa em andamento com lease vigente pelo relogio real
    if target_coordination.dispatch_status in ('prepared', 'dispatch_in_flight')
      and target_coordination.lease_expires_at > pg_catalog.clock_timestamp()
    then
      return query select null::uuid, false, 'dispatch_in_progress'::text;
      return;
    end if;

    -- Se o lease expirou enquanto estava em prepared ou dispatch_in_flight,
    -- classificar conservadoramente como unknown_outcome sem afirmar pre-envio
    if target_coordination.dispatch_status in ('prepared', 'dispatch_in_flight') then
      update public.platform_church_owner_invitation_dispatches
      set
        dispatch_status = 'unknown_outcome',
        failure_reason = 'network_timeout',
        lease_expires_at = null,
        cooldown_until = pg_catalog.clock_timestamp() + (target_coordination.cooldown_seconds || ' seconds')::interval,
        last_attempt_at = pg_catalog.clock_timestamp()
      where platform_church_owner_invitation_dispatches.membership_id = input_membership_id;
    end if;

    -- Uma membership com tentativa ja registrada NUNCA recebe outra aquisicao inicial.
    -- A retomada deve obrigatoriamente usar substituicao (reenvio) com novo convite/token.
    return query select null::uuid, false, 'initial_dispatch_already_acquired'::text;
    return;
  end if;

  -- 4. Validar membership
  select membership.*
  into target_membership
  from public.church_memberships membership
  where membership.id = input_membership_id
    and membership.role = 'owner'
    and membership.status in ('invited', 'active')
    and membership.accepted_at is null
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid target membership';
  end if;

  -- 5. Validar igreja
  select church.*
  into target_church
  from public.churches church
  where church.id = target_membership.church_id
    and church.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'church inactive or not found';
  end if;

  -- 6. Validar onboarding
  select onboarding.*
  into target_onboarding
  from public.platform_church_onboardings onboarding
  where onboarding.church_id = target_church.id
    and onboarding.membership_id = target_membership.id
    and onboarding.invited_auth_user_id = target_auth_user_id
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'onboarding not found';
  end if;

  -- 7. Validar convite inicial (vigente segundo clock_timestamp(), nao consumido nem revogado)
  select invitation.*
  into target_invitation
  from public.church_team_invitations invitation
  where invitation.id = input_invitation_id
    and invitation.church_id = target_church.id
    and invitation.membership_id = target_membership.id
    and invitation.consumed_at is null
    and invitation.revoked_at is null
    and invitation.expires_at > pg_catalog.clock_timestamp()
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitation not eligible';
  end if;

  v_new_attempt_id := pg_catalog.gen_random_uuid();
  v_lease_interval := (input_lease_seconds || ' seconds')::interval;
  v_cooldown_interval := (input_cooldown_seconds || ' seconds')::interval;

  insert into public.platform_church_owner_invitation_dispatches (
    membership_id,
    church_id,
    active_invitation_id,
    current_attempt_id,
    dispatch_status,
    lease_expires_at,
    cooldown_until,
    cooldown_seconds,
    last_attempt_at
  ) values (
    target_membership.id,
    target_church.id,
    target_invitation.id,
    v_new_attempt_id,
    'prepared',
    pg_catalog.clock_timestamp() + v_lease_interval,
    pg_catalog.clock_timestamp() + v_cooldown_interval,
    input_cooldown_seconds,
    pg_catalog.clock_timestamp()
  );

  return query select v_new_attempt_id, true, null::text;
end;
$function$;

-- ============================================================================
-- 3. RPC: Substituicao Transacional com Coordenacao (Reenvio)
-- ============================================================================
create or replace function public.platform_replace_church_owner_invitation_with_dispatch(
  input_operator_auth_user_id uuid,
  input_church_id uuid,
  input_membership_id uuid,
  input_token_digest bytea,
  input_expires_at timestamptz,
  input_lease_seconds integer,
  input_cooldown_seconds integer
)
returns table (
  invitation_id uuid,
  church_id uuid,
  membership_id uuid,
  expires_at timestamptz,
  requires_password boolean,
  attempt_id uuid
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
  target_coordination public.platform_church_owner_invitation_dispatches%rowtype;
  auth_email text;
  existing_profile_status text;
  created_invitation public.church_team_invitations%rowtype;
  v_new_attempt_id uuid;
  v_lease_interval interval;
  v_cooldown_interval interval;
begin
  if input_operator_auth_user_id is null
    or input_church_id is null
    or input_membership_id is null
    or input_token_digest is null
    or pg_catalog.octet_length(input_token_digest) <> 32
    or input_expires_at is null
    or input_expires_at <= pg_catalog.clock_timestamp()
    or input_expires_at > pg_catalog.clock_timestamp() + interval '7 days'
    or input_lease_seconds is null
    or input_lease_seconds < 15
    or input_lease_seconds > 120
    or input_cooldown_seconds is null
    or input_cooldown_seconds < 10
    or input_cooldown_seconds > 300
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

  -- 1. Identificar auth_user_id alvo antes dos locks de linha
  select membership.auth_user_id
  into target_auth_user_id
  from public.church_memberships membership
  where membership.id = input_membership_id
    and membership.church_id = input_church_id;

  if not found or target_auth_user_id is null then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- 2. Lock Nivel 2: lock compartilhado por usuario ANTES de locks de membership/convite
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || target_auth_user_id::text,
      0
    )
  );

  -- 3. Lock Nivel 3: linha de coordenacao para inspecionar lease/cooldown
  select coordination.*
  into target_coordination
  from public.platform_church_owner_invitation_dispatches coordination
  where coordination.membership_id = input_membership_id
  for update;

  -- 4. VERIFICACAO DE LEASE / COOLDOWN COM CLOCK_TIMESTAMP ANTES DE REVOGAR CONVITE OU ESCREVER
  if found then
    if target_coordination.dispatch_status in ('prepared', 'dispatch_in_flight')
      and target_coordination.lease_expires_at > pg_catalog.clock_timestamp()
    then
      raise exception using errcode = 'P0001', message = 'dispatch_in_progress';
    end if;

    if target_coordination.cooldown_until is not null
      and target_coordination.cooldown_until > pg_catalog.clock_timestamp()
    then
      raise exception using errcode = 'P0001', message = 'cooldown_active';
    end if;
  end if;

  -- 5. Lock Nivel 4: membership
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

  -- 6. Lock Nivel 5: igreja, onboarding e perfis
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
      and invitation.expires_at > pg_catalog.clock_timestamp()
  ) then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Revalidar input_expires_at com clock_timestamp() apos obtencao dos locks
  -- e imediatamente antes de qualquer escrita que revogue ou substitua o convite
  if input_expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- 7. Substituicao: Revogar convites anteriores e emitir novo
  update public.church_team_invitations invitation
  set revoked_at = pg_catalog.clock_timestamp()
  where invitation.membership_id = target_membership.id
    and invitation.consumed_at is null
    and invitation.revoked_at is null;

  update public.church_memberships membership
  set
    invited_at = pg_catalog.clock_timestamp(),
    accepted_at = null,
    updated_at = pg_catalog.clock_timestamp()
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

  -- 8. Registrar nova tentativa na mesma transacao
  v_new_attempt_id := pg_catalog.gen_random_uuid();
  v_lease_interval := (input_lease_seconds || ' seconds')::interval;
  v_cooldown_interval := (input_cooldown_seconds || ' seconds')::interval;

  if target_coordination.membership_id is not null then
    update public.platform_church_owner_invitation_dispatches
    set
      active_invitation_id = created_invitation.id,
      current_attempt_id = v_new_attempt_id,
      dispatch_status = 'prepared',
      lease_expires_at = pg_catalog.clock_timestamp() + v_lease_interval,
      cooldown_until = pg_catalog.clock_timestamp() + v_cooldown_interval,
      cooldown_seconds = input_cooldown_seconds,
      last_attempt_at = pg_catalog.clock_timestamp(),
      provider_message_id = null,
      failure_reason = null
    where platform_church_owner_invitation_dispatches.membership_id = target_membership.id;
  else
    insert into public.platform_church_owner_invitation_dispatches (
      membership_id,
      church_id,
      active_invitation_id,
      current_attempt_id,
      dispatch_status,
      lease_expires_at,
      cooldown_until,
      cooldown_seconds,
      last_attempt_at
    ) values (
      target_membership.id,
      target_church.id,
      created_invitation.id,
      v_new_attempt_id,
      'prepared',
      pg_catalog.clock_timestamp() + v_lease_interval,
      pg_catalog.clock_timestamp() + v_cooldown_interval,
      input_cooldown_seconds,
      pg_catalog.clock_timestamp()
    );
  end if;

  return query select
    created_invitation.id,
    created_invitation.church_id,
    created_invitation.membership_id,
    created_invitation.expires_at,
    created_invitation.requires_password,
    v_new_attempt_id;
end;
$function$;

-- ============================================================================
-- 4. RPC: Marcacao in_flight
-- ============================================================================
create or replace function public.platform_mark_owner_invitation_dispatch_in_flight(
  input_operator_auth_user_id uuid,
  input_membership_id uuid,
  input_attempt_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  active_operator_id uuid;
  target_auth_user_id uuid;
  target_coordination public.platform_church_owner_invitation_dispatches%rowtype;
begin
  if input_operator_auth_user_id is null
    or input_membership_id is null
    or input_attempt_id is null
  then
    return false;
  end if;

  select operator_row.id
  into active_operator_id
  from public.platform_operators operator_row
  where operator_row.auth_user_id = input_operator_auth_user_id
    and operator_row.status = 'active'
  for share;

  if not found then
    return false;
  end if;

  select membership.auth_user_id
  into target_auth_user_id
  from public.church_memberships membership
  where membership.id = input_membership_id;

  if not found or target_auth_user_id is null then
    return false;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || target_auth_user_id::text,
      0
    )
  );

  select coordination.*
  into target_coordination
  from public.platform_church_owner_invitation_dispatches coordination
  where coordination.membership_id = input_membership_id
  for update;

  if not found then
    return false;
  end if;

  -- Somente tentativa corrente em prepared e lease vigente pelo clock_timestamp
  if target_coordination.current_attempt_id is distinct from input_attempt_id
    or target_coordination.dispatch_status <> 'prepared'
    or target_coordination.lease_expires_at is null
    or target_coordination.lease_expires_at <= pg_catalog.clock_timestamp()
  then
    return false;
  end if;

  -- Revalidar elegibilidade do convite
  if not exists (
    select 1
    from public.church_team_invitations invitation
    where invitation.id = target_coordination.active_invitation_id
      and invitation.membership_id = input_membership_id
      and invitation.consumed_at is null
      and invitation.revoked_at is null
      and invitation.expires_at > pg_catalog.clock_timestamp()
  ) then
    return false;
  end if;

  -- Revalidar elegibilidade da membership
  if not exists (
    select 1
    from public.church_memberships membership
    where membership.id = input_membership_id
      and membership.status in ('invited', 'active')
      and membership.accepted_at is null
  ) then
    return false;
  end if;

  update public.platform_church_owner_invitation_dispatches
  set
    dispatch_status = 'dispatch_in_flight',
    last_attempt_at = pg_catalog.clock_timestamp()
  where platform_church_owner_invitation_dispatches.membership_id = input_membership_id;

  return true;
end;
$function$;

-- ============================================================================
-- 5. RPC: Finalizacao Condicionada
-- ============================================================================
create or replace function public.platform_finalize_owner_invitation_dispatch(
  input_operator_auth_user_id uuid,
  input_membership_id uuid,
  input_attempt_id uuid,
  input_status text,
  input_provider_message_id text default null,
  input_failure_reason text default null
)
returns table (
  finalized boolean,
  was_stale boolean,
  current_status text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  active_operator_id uuid;
  target_auth_user_id uuid;
  target_coordination public.platform_church_owner_invitation_dispatches%rowtype;
begin
  if input_operator_auth_user_id is null
    or input_membership_id is null
    or input_attempt_id is null
    or input_status is null
    or input_status not in (
      'accepted_by_provider',
      'confirmed_failure',
      'rate_limited',
      'unknown_outcome',
      'interrupted_pre_send'
    )
  then
    raise exception using errcode = 'P0001', message = 'invalid finalization parameters';
  end if;

  -- Validacao de payload em conformidade com o status terminal
  if input_status = 'accepted_by_provider' then
    if input_provider_message_id is null
      or pg_catalog.octet_length(input_provider_message_id) < 1
      or pg_catalog.octet_length(input_provider_message_id) > 255
      or input_failure_reason is not null
    then
      raise exception using errcode = 'P0001', message = 'invalid accepted payload';
    end if;
  else
    if input_provider_message_id is not null then
      raise exception using errcode = 'P0001', message = 'provider_message_id not allowed for non-accepted status';
    end if;

    if input_status = 'interrupted_pre_send' then
      if input_failure_reason is not null
        and input_failure_reason not in (
          'client_aborted',
          'bad_request'
        )
      then
        raise exception using errcode = 'P0001', message = 'invalid failure reason';
      end if;
    else
      if input_failure_reason is null
        or input_failure_reason not in (
          'bad_request',
          'unauthorized',
          'forbidden',
          'unprocessable_entity',
          'rate_limited',
          'gateway_timeout',
          'network_timeout',
          'connection_error',
          'service_unavailable',
          'internal_provider_error',
          'unknown_provider_error',
          'client_aborted'
        )
      then
        raise exception using errcode = 'P0001', message = 'invalid failure reason';
      end if;
    end if;
  end if;

  select operator_row.id
  into active_operator_id
  from public.platform_operators operator_row
  where operator_row.auth_user_id = input_operator_auth_user_id
    and operator_row.status = 'active'
  for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform operator';
  end if;

  select membership.auth_user_id
  into target_auth_user_id
  from public.church_memberships membership
  where membership.id = input_membership_id;

  if not found or target_auth_user_id is null then
    raise exception using errcode = 'P0001', message = 'membership not found';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || target_auth_user_id::text,
      0
    )
  );

  select coordination.*
  into target_coordination
  from public.platform_church_owner_invitation_dispatches coordination
  where coordination.membership_id = input_membership_id
  for update;

  if not found then
    return query select false, true, null::text;
    return;
  end if;

  -- Tentativa antiga nao sobrescreve tentativa nova
  if target_coordination.current_attempt_id is distinct from input_attempt_id then
    return query select false, true, target_coordination.dispatch_status;
    return;
  end if;

  -- Protecao de estados terminais: imutaveis, repeticao identica idempotente, payload conflitante rejeitado
  if target_coordination.dispatch_status in (
    'accepted_by_provider',
    'confirmed_failure',
    'rate_limited',
    'unknown_outcome',
    'interrupted_pre_send'
  ) then
    if target_coordination.dispatch_status = input_status
      and target_coordination.provider_message_id is not distinct from input_provider_message_id
      and target_coordination.failure_reason is not distinct from input_failure_reason
    then
      return query select true, false, target_coordination.dispatch_status;
      return;
    else
      return query select false, false, target_coordination.dispatch_status;
      return;
    end if;
  end if;

  -- Validacao estrita de transicoes permitidas a partir dos estados nao-terminais:
  -- prepared: apenas interrupted_pre_send ou unknown_outcome
  -- dispatch_in_flight: apenas accepted_by_provider, confirmed_failure, rate_limited ou unknown_outcome
  if target_coordination.dispatch_status = 'prepared' then
    if input_status not in ('interrupted_pre_send', 'unknown_outcome') then
      raise exception using errcode = 'P0001', message = 'invalid transition from prepared';
    end if;
  elsif target_coordination.dispatch_status = 'dispatch_in_flight' then
    if input_status not in ('accepted_by_provider', 'confirmed_failure', 'rate_limited', 'unknown_outcome') then
      raise exception using errcode = 'P0001', message = 'invalid transition from dispatch_in_flight';
    end if;
  else
    raise exception using errcode = 'P0001', message = 'invalid dispatch state';
  end if;

  update public.platform_church_owner_invitation_dispatches
  set
    dispatch_status = input_status,
    provider_message_id = input_provider_message_id,
    failure_reason = input_failure_reason,
    lease_expires_at = null,
    cooldown_until = pg_catalog.clock_timestamp() + (target_coordination.cooldown_seconds || ' seconds')::interval,
    last_attempt_at = pg_catalog.clock_timestamp()
  where platform_church_owner_invitation_dispatches.membership_id = input_membership_id;

  return query select true, false, input_status;
end;
$function$;

-- ============================================================================
-- 6. Permissoes, Owners e Verificacao de Catalogo
-- ============================================================================
do $functions$
declare
  function_identity text;
begin
  foreach function_identity in array array[
    'public.platform_acquire_initial_owner_invitation_dispatch(uuid,uuid,uuid,integer,integer)',
    'public.platform_replace_church_owner_invitation_with_dispatch(uuid,uuid,uuid,bytea,timestamptz,integer,integer)',
    'public.platform_mark_owner_invitation_dispatch_in_flight(uuid,uuid,uuid)',
    'public.platform_finalize_owner_invitation_dispatch(uuid,uuid,uuid,text,text,text)'
  ] loop
    execute format('alter function %s owner to postgres', function_identity);
    execute format('revoke all on function %s from public, anon, authenticated', function_identity);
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
    where oid = 'public.platform_church_owner_invitation_dispatches'::regclass
  ) then
    raise exception 'platform_church_owner_invitation_dispatches RLS validation failed';
  end if;

  if has_table_privilege('anon', 'public.platform_church_owner_invitation_dispatches', 'select')
    or has_table_privilege('authenticated', 'public.platform_church_owner_invitation_dispatches', 'select')
    or has_table_privilege('service_role', 'public.platform_church_owner_invitation_dispatches', 'select')
  then
    raise exception 'platform_church_owner_invitation_dispatches table privilege validation failed';
  end if;

  foreach fn_identity in array array[
    'public.platform_acquire_initial_owner_invitation_dispatch(uuid,uuid,uuid,integer,integer)',
    'public.platform_replace_church_owner_invitation_with_dispatch(uuid,uuid,uuid,bytea,timestamptz,integer,integer)',
    'public.platform_mark_owner_invitation_dispatch_in_flight(uuid,uuid,uuid)',
    'public.platform_finalize_owner_invitation_dispatch(uuid,uuid,uuid,text,text,text)'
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

-- ==============================================================================
-- ===== [6/36] supabase/migrations/20261015110000_platform_initial_password_and_acceptance_resumption.sql =====
-- ==============================================================================
-- ============================================================================
-- Migration: 20261015110000_platform_initial_password_and_acceptance_resumption.sql
-- Descrição: Controle persistente de senha inicial e retomada idempotente do aceite
--
-- Regras implementadas:
-- 1. Estado persistente associado à identidade Auth e vínculo (membership_id),
--    sem depender do ID de um convite substituível.
-- 2. Máquina de estados com 4 estados estritos:
--    - not_started
--    - in_progress (com lease e attempt_id)
--    - confirmed
--    - unknown_outcome (fail-closed, bloqueia novas tentativas automáticas)
-- 3. Confirmação exige o attempt_id exato e lease vigente.
-- 4. Expiração de lease transita para unknown_outcome e não autoriza redefinição.
-- 5. Preservação no reenvio: convite reenviado após confirmed ou unknown_outcome
--    não exige nem autoriza redefinição de senha. Reenvio é bloqueado enquanto
--    in_progress com lease ativo (sem revogar o convite anterior em caso de erro).
-- 6. Bloqueio no aceite: accept_team_invitation bloqueia se o registro de controle
--    estiver em in_progress ou unknown_outcome, mesmo se o convite tiver requires_password = false.
-- 7. Aceite repetido idempotente em accept_team_invitation e RPC de retomada.
-- 8. Preservação integral dos contratos e travas de 20261012193000 e 20261013200000.
-- ============================================================================


-- ============================================================================
-- 1. Tabela de Controle de Senha Inicial
-- ============================================================================
create table if not exists public.church_team_initial_password_intents (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete restrict,
  membership_id uuid not null unique,
  auth_user_id uuid not null references auth.users(id) on delete restrict,
  state text not null default 'not_started',
  current_attempt_id uuid,
  lease_expires_at timestamptz,
  last_attempt_at timestamptz,
  confirmed_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint church_team_initial_password_intents_membership_church_fkey
    foreign key (membership_id, church_id)
    references public.church_memberships(id, church_id)
    on delete restrict,
  constraint church_team_initial_password_intents_state_check
    check (state in ('not_started', 'in_progress', 'confirmed', 'unknown_outcome')),
  constraint church_team_initial_password_intents_attempt_consistency
    check (
      (state = 'not_started' and current_attempt_id is null and lease_expires_at is null)
      or (state = 'in_progress' and current_attempt_id is not null and lease_expires_at is not null)
      or (state = 'confirmed' and confirmed_at is not null and lease_expires_at is null)
      or (state = 'unknown_outcome' and lease_expires_at is null)
    )
);

create index if not exists church_team_initial_password_intents_church_idx
  on public.church_team_initial_password_intents(church_id);

create index if not exists church_team_initial_password_intents_auth_user_idx
  on public.church_team_initial_password_intents(auth_user_id);

alter table public.church_team_initial_password_intents enable row level security;
alter table public.church_team_initial_password_intents force row level security;
alter table public.church_team_initial_password_intents owner to postgres;

revoke all on table public.church_team_initial_password_intents
  from public, anon, authenticated, service_role;

-- Trigger para updated_at
create or replace function public.touch_church_team_initial_password_intent_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$function$;

alter function public.touch_church_team_initial_password_intent_updated_at() owner to postgres;
revoke all on function public.touch_church_team_initial_password_intent_updated_at()
  from public, anon, authenticated, service_role;

drop trigger if exists before_church_team_initial_password_intent_updated_at
  on public.church_team_initial_password_intents;

create trigger before_church_team_initial_password_intent_updated_at
before update on public.church_team_initial_password_intents
for each row execute function public.touch_church_team_initial_password_intent_updated_at();

-- ============================================================================
-- 2. RPC: Aquisição de Tentativa de Senha Inicial
-- ============================================================================
create or replace function public.platform_acquire_initial_password_attempt(
  input_membership_id uuid,
  input_token_digest bytea,
  input_auth_user_id uuid,
  input_lease_seconds integer default 60
)
returns table (
  attempt_id uuid,
  state text,
  allowed boolean,
  rejection_reason text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_invitation public.church_team_invitations%rowtype;
  target_membership public.church_memberships%rowtype;
  target_church public.churches%rowtype;
  existing_intent public.church_team_initial_password_intents%rowtype;
  v_lease_seconds integer := coalesce(input_lease_seconds, 60);
  v_new_attempt_id uuid;
  v_lease_expires_at timestamptz;
begin
  if input_membership_id is null
    or input_token_digest is null
    or input_auth_user_id is null
    or pg_catalog.octet_length(input_token_digest) <> 32
  then
    return query select null::uuid, 'invalid_input'::text, false, 'invalid_arguments'::text;
    return;
  end if;

  if v_lease_seconds < 10 or v_lease_seconds > 300 then
    v_lease_seconds := 60;
  end if;

  -- Lock advisory serializando por usuario
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || input_auth_user_id::text,
      0
    )
  );

  -- 1. Validar convite pelo token_digest
  select invitation.*
  into target_invitation
  from public.church_team_invitations invitation
  where invitation.token_digest = input_token_digest
  for update;

  if not found then
    return query select null::uuid, 'not_found'::text, false, 'invitation_not_found'::text;
    return;
  end if;

  if target_invitation.membership_id is distinct from input_membership_id
    or target_invitation.invited_auth_user_id is distinct from input_auth_user_id
  then
    return query select null::uuid, 'mismatch'::text, false, 'invitation_identity_mismatch'::text;
    return;
  end if;

  if target_invitation.revoked_at is not null then
    return query select null::uuid, 'revoked'::text, false, 'invitation_revoked'::text;
    return;
  end if;

  if target_invitation.consumed_at is not null then
    return query select null::uuid, 'consumed'::text, false, 'invitation_already_consumed'::text;
    return;
  end if;

  if target_invitation.expires_at <= pg_catalog.clock_timestamp() then
    return query select null::uuid, 'expired'::text, false, 'invitation_expired'::text;
    return;
  end if;

  if not target_invitation.requires_password then
    return query select null::uuid, 'not_required'::text, false, 'password_not_required'::text;
    return;
  end if;

  -- 2. Validar igreja
  select church.*
  into target_church
  from public.churches church
  where church.id = target_invitation.church_id
    and church.status = 'active'
  for share;

  if not found then
    return query select null::uuid, 'church_inactive'::text, false, 'church_inactive'::text;
    return;
  end if;

  -- 3. Validar membership
  select membership.*
  into target_membership
  from public.church_memberships membership
  where membership.id = input_membership_id
    and membership.church_id = target_invitation.church_id
    and membership.auth_user_id = input_auth_user_id
  for update;

  if not found then
    return query select null::uuid, 'membership_not_found'::text, false, 'membership_not_found'::text;
    return;
  end if;

  if target_membership.status not in ('active', 'invited')
    or target_membership.accepted_at is not null
  then
    return query select null::uuid, 'membership_ineligible'::text, false, 'membership_ineligible'::text;
    return;
  end if;

  -- 4. Consultar / bloquear registro de controle de senha
  select intent.*
  into existing_intent
  from public.church_team_initial_password_intents intent
  where intent.membership_id = input_membership_id
  for update;

  if found then
    if existing_intent.state = 'confirmed' then
      return query select null::uuid, 'confirmed'::text, false, 'password_already_confirmed'::text;
      return;
    end if;

    if existing_intent.state = 'unknown_outcome' then
      return query select null::uuid, 'unknown_outcome'::text, false, 'password_state_uncertain'::text;
      return;
    end if;

    if existing_intent.state = 'in_progress' then
      -- Se lease ainda esta vigente
      if existing_intent.lease_expires_at > pg_catalog.clock_timestamp() then
        return query select null::uuid, 'in_progress'::text, false, 'attempt_in_progress'::text;
        return;
      end if;

      -- Lease expirou sem confirmacao -> resultado desconhecido (fail-closed, NAO autoriza nova alteracao!)
      update public.church_team_initial_password_intents
      set
        state = 'unknown_outcome',
        failure_reason = 'lease_expired',
        lease_expires_at = null
      where public.church_team_initial_password_intents.membership_id = input_membership_id;

      return query select null::uuid, 'unknown_outcome'::text, false, 'lease_expired_uncertain'::text;
      return;
    end if;

    -- Se state = 'not_started'
    v_new_attempt_id := pg_catalog.gen_random_uuid();
    v_lease_expires_at := pg_catalog.clock_timestamp() + (v_lease_seconds || ' seconds')::interval;

    update public.church_team_initial_password_intents
    set
      state = 'in_progress',
      current_attempt_id = v_new_attempt_id,
      lease_expires_at = v_lease_expires_at,
      last_attempt_at = pg_catalog.clock_timestamp(),
      failure_reason = null
    where public.church_team_initial_password_intents.membership_id = input_membership_id;

    return query select v_new_attempt_id, 'in_progress'::text, true, null::text;
    return;
  else
    -- Primeiro registro para esta membership
    v_new_attempt_id := pg_catalog.gen_random_uuid();
    v_lease_expires_at := pg_catalog.clock_timestamp() + (v_lease_seconds || ' seconds')::interval;

    insert into public.church_team_initial_password_intents (
      church_id,
      membership_id,
      auth_user_id,
      state,
      current_attempt_id,
      lease_expires_at,
      last_attempt_at
    ) values (
      target_invitation.church_id,
      target_membership.id,
      input_auth_user_id,
      'in_progress',
      v_new_attempt_id,
      v_lease_expires_at,
      pg_catalog.clock_timestamp()
    );

    return query select v_new_attempt_id, 'in_progress'::text, true, null::text;
    return;
  end if;
end;
$function$;

-- ============================================================================
-- 3. RPC: Confirmação de Tentativa de Senha Inicial
-- ============================================================================
create or replace function public.platform_confirm_initial_password_attempt(
  input_membership_id uuid,
  input_auth_user_id uuid,
  input_attempt_id uuid
)
returns table (
  confirmed boolean,
  state text,
  rejection_reason text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  existing_intent public.church_team_initial_password_intents%rowtype;
begin
  if input_membership_id is null
    or input_auth_user_id is null
    or input_attempt_id is null
  then
    return query select false, 'invalid_input'::text, 'invalid_arguments'::text;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || input_auth_user_id::text,
      0
    )
  );

  select intent.*
  into existing_intent
  from public.church_team_initial_password_intents intent
  where intent.membership_id = input_membership_id
    and intent.auth_user_id = input_auth_user_id
  for update;

  if not found then
    return query select false, 'not_found'::text, 'record_not_found'::text;
    return;
  end if;

  -- Se ja confirmado
  if existing_intent.state = 'confirmed' then
    if existing_intent.current_attempt_id = input_attempt_id then
      return query select true, 'confirmed'::text, null::text;
      return;
    else
      return query select false, 'confirmed'::text, 'attempt_mismatch'::text;
      return;
    end if;
  end if;

  if existing_intent.state <> 'in_progress' then
    return query select false, existing_intent.state, 'not_in_progress'::text;
    return;
  end if;

  if existing_intent.current_attempt_id is distinct from input_attempt_id then
    return query select false, existing_intent.state, 'attempt_mismatch'::text;
    return;
  end if;

  if existing_intent.lease_expires_at <= pg_catalog.clock_timestamp() then
    update public.church_team_initial_password_intents
    set
      state = 'unknown_outcome',
      failure_reason = 'lease_expired_before_confirmation',
      lease_expires_at = null
    where public.church_team_initial_password_intents.membership_id = input_membership_id;

    return query select false, 'unknown_outcome'::text, 'lease_expired'::text;
    return;
  end if;

  update public.church_team_initial_password_intents
  set
    state = 'confirmed',
    confirmed_at = pg_catalog.clock_timestamp(),
    lease_expires_at = null,
    failure_reason = null
  where public.church_team_initial_password_intents.membership_id = input_membership_id;

  return query select true, 'confirmed'::text, null::text;
end;
$function$;

-- ============================================================================
-- 4. RPC: Marcação de Resultado Desconhecido (Timeout / Erro de Rede)
-- ============================================================================
create or replace function public.platform_record_initial_password_attempt_unknown(
  input_membership_id uuid,
  input_auth_user_id uuid,
  input_attempt_id uuid,
  input_reason text default 'network_or_client_timeout'
)
returns table (
  recorded boolean,
  state text,
  rejection_reason text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  existing_intent public.church_team_initial_password_intents%rowtype;
begin
  if input_membership_id is null
    or input_auth_user_id is null
    or input_attempt_id is null
  then
    return query select false, 'invalid_input'::text, 'invalid_arguments'::text;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || input_auth_user_id::text,
      0
    )
  );

  select intent.*
  into existing_intent
  from public.church_team_initial_password_intents intent
  where intent.membership_id = input_membership_id
    and intent.auth_user_id = input_auth_user_id
  for update;

  if not found then
    return query select false, 'not_found'::text, 'record_not_found'::text;
    return;
  end if;

  -- Se ja confirmado, nao regride para unknown_outcome
  if existing_intent.state = 'confirmed' then
    return query select false, 'confirmed'::text, 'already_confirmed'::text;
    return;
  end if;

  if existing_intent.current_attempt_id is distinct from input_attempt_id then
    return query select false, existing_intent.state, 'attempt_mismatch'::text;
    return;
  end if;

  update public.church_team_initial_password_intents
  set
    state = 'unknown_outcome',
    failure_reason = coalesce(input_reason, 'network_or_client_timeout'),
    lease_expires_at = null
  where public.church_team_initial_password_intents.membership_id = input_membership_id;

  return query select true, 'unknown_outcome'::text, null::text;
end;
$function$;

-- ============================================================================
-- 5. RPC: Consulta de Retomada do Convite com Dados Mínimos
-- ============================================================================
create or replace function public.platform_get_team_invitation_resumption_state(
  input_token_digest bytea,
  input_auth_user_id uuid
)
returns table (
  can_resume boolean,
  is_already_accepted boolean,
  requires_password boolean,
  password_state text,
  church_id uuid,
  membership_id uuid,
  church_name text,
  rejection_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  target_invitation public.church_team_invitations%rowtype;
  target_membership public.church_memberships%rowtype;
  target_church public.churches%rowtype;
  target_intent public.church_team_initial_password_intents%rowtype;
  auth_email text;
  v_computed_pwd_state text;
begin
  if input_token_digest is null
    or input_auth_user_id is null
    or pg_catalog.octet_length(input_token_digest) <> 32
  then
    return query select false, false, false, null::text, null::uuid, null::uuid, null::text, 'invalid_arguments'::text;
    return;
  end if;

  select invitation.*
  into target_invitation
  from public.church_team_invitations invitation
  where invitation.token_digest = input_token_digest;

  if not found then
    return query select false, false, false, null::text, null::uuid, null::uuid, null::text, 'invitation_not_found'::text;
    return;
  end if;

  if target_invitation.invited_auth_user_id is distinct from input_auth_user_id then
    return query select false, false, false, null::text, null::uuid, null::uuid, null::text, 'identity_mismatch'::text;
    return;
  end if;

  select pg_catalog.lower(pg_catalog.btrim(auth_user.email))
  into auth_email
  from auth.users auth_user
  where auth_user.id = input_auth_user_id;

  if auth_email is null or auth_email is distinct from target_invitation.invited_email_normalized then
    return query select false, false, false, null::text, null::uuid, null::uuid, null::text, 'email_mismatch'::text;
    return;
  end if;

  select church.*
  into target_church
  from public.churches church
  where church.id = target_invitation.church_id
    and church.status = 'active';

  if not found then
    return query select false, false, false, null::text, null::uuid, null::uuid, null::text, 'church_inactive'::text;
    return;
  end if;

  select membership.*
  into target_membership
  from public.church_memberships membership
  where membership.id = target_invitation.membership_id
    and membership.church_id = target_invitation.church_id
    and membership.auth_user_id = input_auth_user_id;

  if not found then
    return query select false, false, false, null::text, null::uuid, null::uuid, null::text, 'membership_not_found'::text;
    return;
  end if;

  if target_membership.status in ('suspended', 'revoked') then
    return query select false, false, false, null::text, target_church.id, target_membership.id, target_church.name, 'membership_suspended_or_revoked'::text;
    return;
  end if;

  -- Consultar estado real de controle de senha
  select intent.*
  into target_intent
  from public.church_team_initial_password_intents intent
  where intent.membership_id = target_membership.id;

  if target_intent.state is not null then
    if target_intent.state = 'in_progress' and target_intent.lease_expires_at <= pg_catalog.clock_timestamp() then
      v_computed_pwd_state := 'unknown_outcome';
    else
      v_computed_pwd_state := target_intent.state;
    end if;
  elsif not target_invitation.requires_password then
    v_computed_pwd_state := 'not_required';
  else
    v_computed_pwd_state := 'not_started';
  end if;

  -- CASO 1: Convite JA CONSUMIDO com sucesso por este usuario e token
  -- Mesmo que target_invitation.expires_at <= pg_catalog.clock_timestamp(),
  -- o token consumido comprova aceite historico legitimo se o vinculo e a igreja continuam ativos.
  if target_invitation.consumed_at is not null then
    if target_invitation.revoked_at is null
      and target_invitation.accepted_by_auth_user_id = input_auth_user_id
      and target_membership.accepted_at is not null
      and target_membership.status = 'active'
    then
      return query select true, true, false, v_computed_pwd_state, target_church.id, target_membership.id, target_church.name, null::text;
      return;
    else
      return query select false, false, false, null::text, target_church.id, target_membership.id, target_church.name, 'consumed_by_other_or_inconsistent'::text;
      return;
    end if;
  end if;

  -- CASO 2: Convite REVOGADO
  if target_invitation.revoked_at is not null then
    return query select false, false, false, null::text, target_church.id, target_membership.id, target_church.name, 'invitation_revoked'::text;
    return;
  end if;

  -- CASO 3: Convite EXPIRADO (nao consumido)
  if target_invitation.expires_at <= pg_catalog.clock_timestamp() then
    return query select false, false, false, null::text, target_church.id, target_membership.id, target_church.name, 'invitation_expired'::text;
    return;
  end if;

  -- CASO 4: Vinculo ja aceito por outro convite
  if target_membership.accepted_at is not null then
    return query select false, false, false, null::text, target_church.id, target_membership.id, target_church.name, 'membership_already_accepted_by_other'::text;
    return;
  end if;

  -- CASO 5: Convite ativo nao consumido — verificar bloqueio por estado de senha
  if v_computed_pwd_state = 'unknown_outcome' then
    return query select false, false, false, 'unknown_outcome'::text, target_church.id, target_membership.id, target_church.name, 'password_state_uncertain'::text;
    return;
  elsif v_computed_pwd_state = 'in_progress' then
    return query select false, false, target_invitation.requires_password, 'in_progress'::text, target_church.id, target_membership.id, target_church.name, 'password_attempt_in_progress'::text;
    return;
  elsif v_computed_pwd_state = 'confirmed' then
    return query select true, false, false, 'confirmed'::text, target_church.id, target_membership.id, target_church.name, null::text;
    return;
  else
    -- not_started ou not_required
    return query select true, false, target_invitation.requires_password, v_computed_pwd_state, target_church.id, target_membership.id, target_church.name, null::text;
    return;
  end if;
end;
$function$;

-- ============================================================================
-- 6. RPC: Aceite de Convite com Idempotência Estrita no Aceite Repetido
-- Preservando integralmente as travas de 20261012193000
-- ============================================================================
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
  target_intent public.church_team_initial_password_intents%rowtype;
  auth_email text;
  profile_status text;
  normalized_name text;
  target_person_id uuid;
  eligible_person_count integer;
  person_was_created boolean := false;
  affected_rows integer;
begin
  normalized_name := pg_catalog.btrim(coalesce(input_display_name, ''));

  if input_auth_user_id is null
    or pg_catalog.length(normalized_name) < 3
    or pg_catalog.length(normalized_name) > 140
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

  if not found or target_invitation.revoked_at is not null then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  -- ==========================================================================
  -- ACEITE REPETIDO: reconhecer sucesso anterior com idempotencia estrita
  -- ==========================================================================
  if target_invitation.consumed_at is not null then
    if target_invitation.accepted_by_auth_user_id = input_auth_user_id
      and target_invitation.invited_auth_user_id = input_auth_user_id
    then
      select membership.*
      into target_membership
      from public.church_memberships membership
      where membership.id = target_invitation.membership_id
        and membership.church_id = target_invitation.church_id
        and membership.auth_user_id = input_auth_user_id;

      if found
        and target_membership.accepted_at is not null
        and target_membership.status = 'active'
      then
        -- Validar se igreja e perfil continuam ativos
        if exists (
          select 1 from public.churches church
          where church.id = target_membership.church_id
            and church.status = 'active'
        ) and exists (
          select 1 from public.user_profiles profile
          where profile.auth_user_id = input_auth_user_id
            and profile.status = 'active'
        ) then
          -- Sucesso idempotente: retorna sem reativar vinculo suspenso, sem alterar papel e sem duplicar person
          return query select target_membership.church_id, target_membership.id;
          return;
        end if;
      end if;
    end if;

    -- Qualquer outra hipotese com convite ja consumido eh rejeitada
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  -- ==========================================================================
  -- FLUXO INICIAL DE CONSUMO DO CONVITE
  -- ==========================================================================
  if target_invitation.expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = 'P0001', message = 'invalid invitation';
  end if;

  select pg_catalog.lower(pg_catalog.btrim(auth_user.email))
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

  -- ==========================================================================
  -- TRAVA DE SENHA INICIAL: Bloquear se houver tentativa em andamento ou
  -- resultado desconhecido para esta membership (mesmo com requires_password=false)
  -- ==========================================================================
  select intent.*
  into target_intent
  from public.church_team_initial_password_intents intent
  where intent.membership_id = target_membership.id
  for update;

  if found then
    if target_intent.state in ('in_progress', 'unknown_outcome') then
      raise exception using errcode = 'P0001', message = 'invalid invitation';
    end if;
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
    updated_at = pg_catalog.clock_timestamp()
  where public.user_profiles.status = 'active';

  update public.people person
  set
    full_name = normalized_name,
    updated_at = pg_catalog.clock_timestamp()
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
    accepted_at = pg_catalog.clock_timestamp(),
    suspended_at = null,
    updated_at = pg_catalog.clock_timestamp()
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
    consumed_at = pg_catalog.clock_timestamp(),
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
    pg_catalog.jsonb_build_object('accepted', false),
    pg_catalog.jsonb_build_object(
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

-- ============================================================================
-- 7. RPC: Substituição de Convite com Preservação de Senha no Reenvio
-- Preservando integralmente os contratos e isolamentos de 20261013200000
-- ============================================================================
create or replace function public.platform_replace_church_owner_invitation_with_dispatch(
  input_operator_auth_user_id uuid,
  input_church_id uuid,
  input_membership_id uuid,
  input_token_digest bytea,
  input_expires_at timestamptz,
  input_lease_seconds integer default 30,
  input_cooldown_seconds integer default 15
)
returns table (
  invitation_id uuid,
  church_id uuid,
  membership_id uuid,
  expires_at timestamptz,
  requires_password boolean,
  attempt_id uuid
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  active_operator_id uuid;
  target_auth_user_id uuid;
  target_coordination public.platform_church_owner_invitation_dispatches%rowtype;
  target_membership public.church_memberships%rowtype;
  target_church public.churches%rowtype;
  target_onboarding public.platform_church_onboardings%rowtype;
  created_invitation public.church_team_invitations%rowtype;
  target_intent public.church_team_initial_password_intents%rowtype;
  auth_email text;
  existing_profile_status text;
  v_effective_requires_password boolean;
  v_new_attempt_id uuid;
  v_lease_interval interval;
  v_cooldown_interval interval;
begin
  if input_operator_auth_user_id is null
    or input_church_id is null
    or input_membership_id is null
    or input_token_digest is null
    or pg_catalog.octet_length(input_token_digest) <> 32
    or input_expires_at is null
    or input_expires_at <= pg_catalog.clock_timestamp()
    or input_expires_at > pg_catalog.clock_timestamp() + interval '7 days'
    or input_lease_seconds is null
    or input_lease_seconds < 15
    or input_lease_seconds > 120
    or input_cooldown_seconds is null
    or input_cooldown_seconds < 10
    or input_cooldown_seconds > 300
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

  -- 1. Identificar auth_user_id alvo antes dos locks de linha
  select membership.auth_user_id
  into target_auth_user_id
  from public.church_memberships membership
  where membership.id = input_membership_id
    and membership.church_id = input_church_id;

  if not found or target_auth_user_id is null then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- 2. Lock Nivel 2: lock compartilhado por usuario ANTES de locks de membership/convite
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'church_member_user_lock:' || target_auth_user_id::text,
      0
    )
  );

  -- 3. Lock Nivel 3: linha de coordenacao para inspecionar lease/cooldown
  select coordination.*
  into target_coordination
  from public.platform_church_owner_invitation_dispatches coordination
  where coordination.membership_id = input_membership_id
  for update;

  -- 4. Verificacao de lease/cooldown com clock_timestamp() antes de revogar convite ou escrever
  if found then
    if target_coordination.dispatch_status in ('prepared', 'dispatch_in_flight')
      and target_coordination.lease_expires_at > pg_catalog.clock_timestamp()
    then
      raise exception using errcode = 'P0001', message = 'dispatch_in_progress';
    end if;

    if target_coordination.cooldown_until is not null
      and target_coordination.cooldown_until > pg_catalog.clock_timestamp()
    then
      raise exception using errcode = 'P0001', message = 'cooldown_active';
    end if;
  end if;

  -- 5. Lock Nivel 4: membership
  perform 1
  from public.church_memberships membership
  where membership.auth_user_id = target_auth_user_id
  for update;

  select membership.*
  into target_membership
  from public.church_memberships membership
  where membership.id = input_membership_id
    and membership.church_id = input_church_id
    and membership.role = 'owner'
    and membership.status in ('invited', 'active')
    and membership.accepted_at is null
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- 6. Lock Nivel 5: igreja, onboarding e perfis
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
    and onboarding.invited_auth_user_id = target_auth_user_id
  for share;

  if not found then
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
      and invitation.expires_at > pg_catalog.clock_timestamp()
  ) then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- Revalidar input_expires_at com clock_timestamp() apos obtencao dos locks
  if input_expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = 'P0001', message = 'invalid platform church invitation';
  end if;

  -- ==========================================================================
  -- 7. INSPEÇÃO E TRAVA DO ESTADO DE SENHA INICIAL ANTES DE QUALQUER ESCRITA
  -- ==========================================================================
  select intent.*
  into target_intent
  from public.church_team_initial_password_intents intent
  where intent.membership_id = target_membership.id
  for update;

  if found then
    if target_intent.state = 'in_progress' then
      if target_intent.lease_expires_at > pg_catalog.clock_timestamp() then
        -- Bloqueia reenvio se ha tentativa em andamento com lease ativo (NAO revoga o convite anterior!)
        raise exception using errcode = 'P0001', message = 'initial_password_attempt_in_progress';
      else
        -- Lease expirado: transita para unknown_outcome e NAO autoriza alteracao automatica de senha
        update public.church_team_initial_password_intents
        set
          state = 'unknown_outcome',
          failure_reason = 'lease_expired_on_resend',
          lease_expires_at = null
        where public.church_team_initial_password_intents.membership_id = target_membership.id;

        v_effective_requires_password := false;
      end if;
    elsif target_intent.state = 'confirmed' then
      -- Senha ja confirmada anteriormente: novo convite nao exige redefinicao
      v_effective_requires_password := false;
    elsif target_intent.state = 'unknown_outcome' then
      -- Resultado incerto: reenvio nao pode restabelecer autorizacao para sobrescrever senha
      v_effective_requires_password := false;
    else
      -- state = 'not_started'
      v_effective_requires_password := target_onboarding.requires_password;
    end if;
  else
    v_effective_requires_password := target_onboarding.requires_password;
  end if;

  -- ==========================================================================
  -- 8. SUBSTITUIÇÃO: Revogar convites anteriores e emitir novo
  -- ==========================================================================
  update public.church_team_invitations invitation
  set revoked_at = pg_catalog.clock_timestamp()
  where invitation.membership_id = target_membership.id
    and invitation.consumed_at is null
    and invitation.revoked_at is null;

  update public.church_memberships membership
  set
    invited_at = pg_catalog.clock_timestamp(),
    accepted_at = null,
    updated_at = pg_catalog.clock_timestamp()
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
    v_effective_requires_password,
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

  v_new_attempt_id := pg_catalog.gen_random_uuid();
  v_lease_interval := (input_lease_seconds || ' seconds')::interval;
  v_cooldown_interval := (input_cooldown_seconds || ' seconds')::interval;

  if target_coordination.membership_id is not null then
    update public.platform_church_owner_invitation_dispatches
    set
      active_invitation_id = created_invitation.id,
      current_attempt_id = v_new_attempt_id,
      dispatch_status = 'prepared',
      lease_expires_at = pg_catalog.clock_timestamp() + v_lease_interval,
      cooldown_until = pg_catalog.clock_timestamp() + v_cooldown_interval,
      cooldown_seconds = input_cooldown_seconds,
      last_attempt_at = pg_catalog.clock_timestamp(),
      provider_message_id = null,
      failure_reason = null
    where platform_church_owner_invitation_dispatches.membership_id = target_membership.id;
  else
    insert into public.platform_church_owner_invitation_dispatches (
      membership_id,
      church_id,
      active_invitation_id,
      current_attempt_id,
      dispatch_status,
      lease_expires_at,
      cooldown_until,
      cooldown_seconds,
      last_attempt_at
    ) values (
      target_membership.id,
      target_church.id,
      created_invitation.id,
      v_new_attempt_id,
      'prepared',
      pg_catalog.clock_timestamp() + v_lease_interval,
      pg_catalog.clock_timestamp() + v_cooldown_interval,
      input_cooldown_seconds,
      pg_catalog.clock_timestamp()
    );
  end if;

  return query select
    created_invitation.id,
    created_invitation.church_id,
    created_invitation.membership_id,
    created_invitation.expires_at,
    created_invitation.requires_password,
    v_new_attempt_id;
end;
$function$;

-- ============================================================================
-- 9. Grants e Permissões Seguras
-- ============================================================================
alter function public.platform_acquire_initial_password_attempt(uuid, bytea, uuid, integer) owner to postgres;
revoke all on function public.platform_acquire_initial_password_attempt(uuid, bytea, uuid, integer) from public, anon, authenticated;
grant execute on function public.platform_acquire_initial_password_attempt(uuid, bytea, uuid, integer) to service_role;

alter function public.platform_confirm_initial_password_attempt(uuid, uuid, uuid) owner to postgres;
revoke all on function public.platform_confirm_initial_password_attempt(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.platform_confirm_initial_password_attempt(uuid, uuid, uuid) to service_role;

alter function public.platform_record_initial_password_attempt_unknown(uuid, uuid, uuid, text) owner to postgres;
revoke all on function public.platform_record_initial_password_attempt_unknown(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.platform_record_initial_password_attempt_unknown(uuid, uuid, uuid, text) to service_role;

alter function public.platform_get_team_invitation_resumption_state(bytea, uuid) owner to postgres;
revoke all on function public.platform_get_team_invitation_resumption_state(bytea, uuid) from public, anon, authenticated;
grant execute on function public.platform_get_team_invitation_resumption_state(bytea, uuid) to service_role;

alter function public.accept_team_invitation(bytea, uuid, text) owner to postgres;
revoke all on function public.accept_team_invitation(bytea, uuid, text) from public, anon, authenticated;
grant execute on function public.accept_team_invitation(bytea, uuid, text) to service_role;

alter function public.platform_replace_church_owner_invitation_with_dispatch(uuid, uuid, uuid, bytea, timestamptz, integer, integer) owner to postgres;
revoke all on function public.platform_replace_church_owner_invitation_with_dispatch(uuid, uuid, uuid, bytea, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.platform_replace_church_owner_invitation_with_dispatch(uuid, uuid, uuid, bytea, timestamptz, integer, integer) to service_role;

-- ==============================================================================
-- ===== [7/36] supabase/proposed_migrations/202610190001_lifes_and_members.sql =====
-- ==============================================================================
-- ==============================================================================
-- Proposta de Migração: 202610190001_lifes_and_members.sql
-- Módulo: Lifes e Células (Pequenos Grupos)
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================


CREATE TABLE IF NOT EXISTS public.lifes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    leader_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    co_leader_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    host_name TEXT,
    address TEXT,
    neighborhood TEXT,
    meeting_day TEXT,
    meeting_time TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.life_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    life_id UUID NOT NULL REFERENCES public.lifes(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member', -- 'leader', 'co_leader', 'host', 'member', 'visitor'
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT life_members_life_person_unique UNIQUE (life_id, person_id)
);

-- Índices de desempenho e isolamento
CREATE INDEX IF NOT EXISTS idx_lifes_church_id ON public.lifes(church_id);
CREATE INDEX IF NOT EXISTS idx_lifes_leader_id ON public.lifes(leader_person_id);
CREATE INDEX IF NOT EXISTS idx_life_members_life_id ON public.life_members(life_id);
CREATE INDEX IF NOT EXISTS idx_life_members_person_id ON public.life_members(person_id);

-- Ativação de RLS
ALTER TABLE public.lifes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.life_members ENABLE ROW LEVEL SECURITY;

-- Políticas de RLS para Lifes
DROP POLICY IF EXISTS "lifes_select_isolation" ON public.lifes;
CREATE POLICY "lifes_select_isolation" ON public.lifes
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "lifes_modify_isolation" ON public.lifes;
CREATE POLICY "lifes_modify_isolation" ON public.lifes
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

-- Políticas de RLS para Membros de Lifes
DROP POLICY IF EXISTS "life_members_select_isolation" ON public.life_members;
CREATE POLICY "life_members_select_isolation" ON public.life_members
    FOR SELECT TO authenticated
    USING (
        life_id IN (SELECT id FROM public.lifes)
    );

DROP POLICY IF EXISTS "life_members_modify_isolation" ON public.life_members;
CREATE POLICY "life_members_modify_isolation" ON public.life_members
    FOR ALL TO authenticated
    USING (
        life_id IN (
            SELECT id FROM public.lifes
            WHERE church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid() 
                  AND status = 'active'
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

-- Permissões de roles do Supabase
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lifes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.life_members TO authenticated;
GRANT ALL ON TABLE public.lifes TO service_role;
GRANT ALL ON TABLE public.life_members TO service_role;

-- ==============================================================================
-- ===== [8/36] supabase/proposed_migrations/202610190002_ministry_scales.sql =====
-- ==============================================================================
-- ==============================================================================
-- Proposta de Migração: 202610190002_ministry_scales.sql
-- Módulo: Escalas Ministeriais e Alocações
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================


CREATE TABLE IF NOT EXISTS public.ministry_scales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    ministry_id UUID NOT NULL REFERENCES public.ministries(id) ON DELETE CASCADE,
    event_name TEXT NOT NULL,
    event_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft', -- 'draft', 'published', 'canceled'
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.scale_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scale_id UUID NOT NULL REFERENCES public.ministry_scales(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    role_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'assigned', -- 'assigned', 'confirmed', 'declined'
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT scale_assignments_unique_assignment UNIQUE (scale_id, person_id, role_name)
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_scales_church_date ON public.ministry_scales(church_id, event_date);
CREATE INDEX IF NOT EXISTS idx_scales_ministry_id ON public.ministry_scales(ministry_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_scale_id ON public.scale_assignments(scale_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_person_id ON public.scale_assignments(person_id);

-- Ativação de RLS
ALTER TABLE public.ministry_scales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_assignments ENABLE ROW LEVEL SECURITY;

-- Políticas RLS para Escalas
DROP POLICY IF EXISTS "ministry_scales_select_isolation" ON public.ministry_scales;
CREATE POLICY "ministry_scales_select_isolation" ON public.ministry_scales
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "ministry_scales_modify_isolation" ON public.ministry_scales;
CREATE POLICY "ministry_scales_modify_isolation" ON public.ministry_scales
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
        )
    );

-- Políticas RLS para Alocações de Escala
DROP POLICY IF EXISTS "scale_assignments_select_isolation" ON public.scale_assignments;
CREATE POLICY "scale_assignments_select_isolation" ON public.scale_assignments
    FOR SELECT TO authenticated
    USING (
        scale_id IN (SELECT id FROM public.ministry_scales)
    );

DROP POLICY IF EXISTS "scale_assignments_modify_isolation" ON public.scale_assignments;
CREATE POLICY "scale_assignments_modify_isolation" ON public.scale_assignments
    FOR ALL TO authenticated
    USING (
        scale_id IN (
            SELECT id FROM public.ministry_scales
            WHERE church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid() 
                  AND status = 'active'
                  AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
            )
        )
    );

-- Permissões
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ministry_scales TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scale_assignments TO authenticated;
GRANT ALL ON TABLE public.ministry_scales TO service_role;
GRANT ALL ON TABLE public.scale_assignments TO service_role;

-- ==============================================================================
-- ===== [9/36] supabase/proposed_migrations/202610190003_events_and_registrations.sql =====
-- ==============================================================================
-- ==============================================================================
-- Proposta de Migração: 202610190003_events_and_registrations.sql
-- Módulo: Eventos e Inscrições
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================


CREATE TABLE IF NOT EXISTS public.events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    event_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME,
    location TEXT,
    max_capacity INTEGER,
    requires_registration BOOLEAN NOT NULL DEFAULT true,
    is_published BOOLEAN NOT NULL DEFAULT false,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'confirmed', -- 'confirmed', 'waitlist', 'checked_in', 'cancelled'
    checked_in_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT event_registrations_unique_person UNIQUE (event_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_events_church_date ON public.events(church_id, event_date);
CREATE INDEX IF NOT EXISTS idx_event_registrations_event ON public.event_registrations(event_id);

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "events_select_isolation" ON public.events;
CREATE POLICY "events_select_isolation" ON public.events
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "events_modify_isolation" ON public.events;
CREATE POLICY "events_modify_isolation" ON public.events
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS "event_registrations_select_isolation" ON public.event_registrations;
CREATE POLICY "event_registrations_select_isolation" ON public.event_registrations
    FOR SELECT TO authenticated
    USING (
        event_id IN (SELECT id FROM public.events)
    );

DROP POLICY IF EXISTS "event_registrations_modify_isolation" ON public.event_registrations;
CREATE POLICY "event_registrations_modify_isolation" ON public.event_registrations
    FOR ALL TO authenticated
    USING (
        event_id IN (
            SELECT id FROM public.events
            WHERE church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid() 
                  AND status = 'active'
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_registrations TO authenticated;
GRANT ALL ON TABLE public.events TO service_role;
GRANT ALL ON TABLE public.event_registrations TO service_role;

-- ==============================================================================
-- ===== [10/36] supabase/proposed_migrations/202610190004_courses_and_leadership.sql =====
-- ==============================================================================
-- ==============================================================================
-- Proposta de Migração: 202610190004_courses_and_leadership.sql
-- Módulo: Cursos e Formação de Líderes
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================


CREATE TABLE IF NOT EXISTS public.courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    instructor_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    workload_hours INTEGER DEFAULT 4,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.course_modules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    order_index INTEGER NOT NULL DEFAULT 1,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.course_enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'enrolled', -- 'enrolled', 'in_progress', 'completed', 'dropped'
    completed_at TIMESTAMPTZ,
    grade NUMERIC(4,2),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT course_enrollments_unique UNIQUE (course_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_courses_church ON public.courses(church_id);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_person ON public.course_enrollments(person_id);

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "courses_select_isolation" ON public.courses;
CREATE POLICY "courses_select_isolation" ON public.courses
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "courses_modify_isolation" ON public.courses;
CREATE POLICY "courses_modify_isolation" ON public.courses
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS "course_modules_select_isolation" ON public.course_modules;
CREATE POLICY "course_modules_select_isolation" ON public.course_modules
    FOR SELECT TO authenticated
    USING (
        course_id IN (SELECT id FROM public.courses)
    );

DROP POLICY IF EXISTS "course_enrollments_select_isolation" ON public.course_enrollments;
CREATE POLICY "course_enrollments_select_isolation" ON public.course_enrollments
    FOR SELECT TO authenticated
    USING (
        course_id IN (SELECT id FROM public.courses)
    );

DROP POLICY IF EXISTS "course_enrollments_modify_isolation" ON public.course_enrollments;
CREATE POLICY "course_enrollments_modify_isolation" ON public.course_enrollments
    FOR ALL TO authenticated
    USING (
        course_id IN (
            SELECT id FROM public.courses
            WHERE church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid() 
                  AND status = 'active'
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.courses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_enrollments TO authenticated;
GRANT ALL ON TABLE public.courses TO service_role;
GRANT ALL ON TABLE public.course_modules TO service_role;
GRANT ALL ON TABLE public.course_enrollments TO service_role;

-- ==============================================================================
-- ===== [11/36] supabase/proposed_migrations/202610190005_notifications_and_preferences.sql =====
-- ==============================================================================
-- ==============================================================================
-- Proposta de Migração: 202610190005_notifications_and_preferences.sql
-- Módulo: Comunicação e Notificações Transacionais
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================


CREATE TABLE IF NOT EXISTS public.notification_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    recipient_phone TEXT,
    recipient_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    notification_type TEXT NOT NULL, -- 'visitor_welcome', 'scale_reminder', 'prayer_alert', 'next_step_assigned'
    channel TEXT NOT NULL DEFAULT 'email', -- 'email', 'sms', 'whatsapp', 'push'
    status TEXT NOT NULL DEFAULT 'queued', -- 'queued', 'sent', 'failed', 'delivered'
    idempotency_key TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT notification_logs_idempotency_unique UNIQUE (church_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_notifications_church ON public.notification_logs(church_id);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notification_logs(recipient_person_id);
CREATE INDEX IF NOT EXISTS idx_notifications_status ON public.notification_logs(status);

ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_isolation" ON public.notification_logs;
CREATE POLICY "notifications_select_isolation" ON public.notification_logs
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "notifications_insert_isolation" ON public.notification_logs;
CREATE POLICY "notifications_insert_isolation" ON public.notification_logs
    FOR INSERT TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

GRANT SELECT, INSERT ON TABLE public.notification_logs TO authenticated;
GRANT ALL ON TABLE public.notification_logs TO service_role;

-- ==============================================================================
-- ===== [12/36] supabase/proposed_rpc/202610210001_link_church_membership_person.sql =====
-- ==============================================================================
-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202610210001_link_church_membership_person.sql
-- Finalidade: Permitir vinculação segura de contas (auth.users) a cadastros de pessoas (people)
-- Isolamento: Estritamente multi-tenant por church_id
-- Controle de Acesso: Apenas usuário com vínculo ativo pode associar sua conta
-- Titularidade Comprovada: Exige e-mail confirmado no Supabase Auth (auth.users.email_confirmed_at)
-- Anti-usurpação: Proíbe vinculação a terceiros sem correspondência comprovada de e-mail confirmado
-- Anti-ambiguidade: Bloqueia busca automática com erro explícito se múltiplos cadastros compartilharem o mesmo e-mail
-- Anti-duplicidade: Índice único parcial impede que uma mesma pessoa seja associada a duas contas ativas
-- Concorrência: Bloqueios transacionais FOR UPDATE evitam condições de corrida
-- Status: PROPOSTO (NÃO EXECUTAR EM PRODUÇÃO OU STAGING SEM AUTORIZAÇÃO EXPRESSA)
-- ==============================================================================


-- 1. Garantir índice único de proteção contra duplicação de vínculos ativos
CREATE UNIQUE INDEX IF NOT EXISTS idx_church_memberships_unique_active_person
ON public.church_memberships (church_id, person_id)
WHERE person_id IS NOT NULL AND status = 'active';

-- 2. Definição da RPC com SECURITY DEFINER e isolamento rigoroso
CREATE OR REPLACE FUNCTION "public"."link_church_membership_person"(
  "target_church_id" "uuid",
  "target_person_id" "uuid" DEFAULT NULL::"uuid"
)
RETURNS TABLE (
  "membership_id" "uuid",
  "church_id" "uuid",
  "auth_user_id" "uuid",
  "person_id" "uuid",
  "person_name" "text",
  "status" "text"
)
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  caller_auth_user_id uuid;
  caller_email text;
  caller_email_confirmed boolean := false;
  caller_auth_user record;
  caller_profile record;
  caller_membership record;
  target_person record;
  existing_membership_with_person record;
  new_person_id uuid;
  final_person_name text;
  target_person_email text := '';
  matching_candidate_count int := 0;
  matching_person_id uuid;
begin
  -- 1. Validar usuário chamador autenticado via JWT criptográfico
  caller_auth_user_id := auth.uid();
  if caller_auth_user_id is null then
    raise exception 'Sessão não autenticada.';
  end if;

  -- 2. Obter e validar dados reais do usuário diretamente de auth.users (sem confiar apenas em claims)
  select
    u.id,
    nullif(trim(lower(coalesce(u.email, ''))), '') as email,
    (u.email_confirmed_at is not null) as is_email_confirmed
  into caller_auth_user
  from auth.users u
  where u.id = caller_auth_user_id;

  if caller_auth_user.id is null then
    raise exception 'Conta de autenticação não encontrada.';
  end if;

  caller_email := caller_auth_user.email;
  caller_email_confirmed := coalesce(caller_auth_user.is_email_confirmed, false);

  -- 3. Obter perfil do usuário chamador para complementar dados de contato
  select
    up.display_name,
    nullif(trim(coalesce(up.preferences->>'phone', '')), '') as phone
  into caller_profile
  from public.user_profiles up
  where up.auth_user_id = caller_auth_user_id;

  -- 4. Validar vínculo ativo na igreja informada com bloqueio transacional FOR UPDATE
  select cm.id, cm.church_id, cm.auth_user_id, cm.person_id, cm.role, cm.status
  into caller_membership
  from public.church_memberships cm
  where cm.auth_user_id = caller_auth_user_id
    and cm.church_id = target_church_id
    and cm.status = 'active'
  for update;

  if caller_membership.id is null then
    raise exception 'Vínculo ativo com a igreja informada não encontrado.';
  end if;

  -- 5. Idempotência: se a conta já possui person_id vinculado
  if caller_membership.person_id is not null then
    if target_person_id is null or target_person_id = caller_membership.person_id then
      select p.full_name into final_person_name
      from public.people p
      where p.id = caller_membership.person_id;

      return query
      select
        caller_membership.id as membership_id,
        target_church_id as church_id,
        caller_auth_user_id as auth_user_id,
        caller_membership.person_id as person_id,
        coalesce(final_person_name, 'Membro') as person_name,
        'already_linked'::text as status;
      return;
    else
      raise exception 'Esta conta já possui uma pessoa vinculada nesta igreja. Não é permitida a troca direta de identidade.';
    end if;
  end if;

  -- 6. Caso target_person_id seja fornecido: vincular a registro existente com validação anti-usurpação
  if target_person_id is not null then
    select p.id, p.church_id, p.full_name, p.situation, p.email, p.phone, p.metadata
    into target_person
    from public.people p
    where p.id = target_person_id
      and p.church_id = target_church_id
      and p.situation <> 'archived'
    for update;

    if target_person.id is null then
      raise exception 'Pessoa não encontrada na igreja ativa ou registro está arquivado.';
    end if;

    select cm.id, cm.auth_user_id
    into existing_membership_with_person
    from public.church_memberships cm
    where cm.church_id = target_church_id
      and cm.person_id = target_person_id
      and cm.id <> caller_membership.id
      and cm.status = 'active';

    if existing_membership_with_person.id is not null then
      raise exception 'Esta pessoa já está associada a outra conta de acesso.';
    end if;

    target_person_email := nullif(trim(lower(coalesce(target_person.email, ''))), '');

    -- Validação Anti-Usurpação Estrita:
    -- Permitido se:
    -- A) Proveniência explícita: metadata->>'created_for_auth_user_id' coincide com o chamador
    -- B) Correspondência exata de e-mail E confirmação efetiva de titularidade no Supabase Auth
    if coalesce(target_person.metadata->>'created_for_auth_user_id', '') <> caller_auth_user_id::text then
      if caller_email is null or target_person_email is null or caller_email <> target_person_email then
        raise exception 'Não é permitido vincular uma pessoa cujos dados comprovados de contato não correspondem à conta autenticada.';
      end if;

      if not caller_email_confirmed then
        raise exception 'A vinculação a cadastro preexistente exige que o e-mail da conta de acesso esteja confirmado no Supabase Auth.';
      end if;
    end if;

    new_person_id := target_person.id;
    final_person_name := target_person.full_name;

    update public.people
    set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'linked_by_auth_user_id', caller_auth_user_id,
          'linked_at', now()
        ),
        updated_at = now()
    where id = new_person_id;

  -- 7. Caso target_person_id seja NULL: busca automática diferenciando ausência, unicidade e ambiguidade
  else
    if caller_email is not null then
      -- Verificar se existem cadastros com este e-mail nesta igreja
      select count(*)
      into matching_candidate_count
      from public.people p
      where p.church_id = target_church_id
        and p.situation <> 'archived'
        and lower(trim(p.email)) = caller_email;

      -- Ambiguidade: mais de uma pessoa encontrada com o mesmo e-mail nesta igreja
      if matching_candidate_count > 1 then
        raise exception 'Foram encontrados múltiplos cadastros com este e-mail nesta igreja. Resolução administrativa necessária.';
      end if;

      -- Correspondência única encontrada
      if matching_candidate_count = 1 then
        -- Buscar e bloquear o único cadastro correspondente se estiver disponível para vínculo
        select p.id, p.full_name
        into matching_person_id, final_person_name
        from public.people p
        where p.church_id = target_church_id
          and p.situation <> 'archived'
          and lower(trim(p.email)) = caller_email
          and not exists (
            select 1 from public.church_memberships cm
            where cm.church_id = target_church_id
              and cm.person_id = p.id
              and cm.status = 'active'
          )
        for update;

        -- Se o único registro já estiver associado a outra conta ativa
        if matching_person_id is null then
          raise exception 'O cadastro correspondente a este e-mail já está associado a outra conta de acesso.';
        end if;

        -- Exigir confirmação efetiva de e-mail no Auth antes de associar ao cadastro preexistente
        if not caller_email_confirmed then
          raise exception 'Existe um cadastro com este e-mail, mas o e-mail da conta de acesso ainda não foi confirmado no Supabase Auth. Confirme seu e-mail antes de vincular.';
        end if;

        new_person_id := matching_person_id;

        update public.people
        set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
              'linked_by_auth_user_id', caller_auth_user_id,
              'linked_at', now()
            ),
            updated_at = now()
        where id = new_person_id;
      end if;
    end if;

    -- Nenhuma correspondência preexistente: criar novo cadastro seguro individual
    if new_person_id is null then
      insert into public.people (
        church_id,
        full_name,
        preferred_name,
        email,
        phone,
        origin,
        situation,
        metadata
      )
      values (
        target_church_id,
        coalesce(caller_profile.display_name, 'Membro ' || caller_membership.role),
        coalesce(caller_profile.display_name, 'Membro'),
        caller_email,
        caller_profile.phone,
        'account_link',
        'active',
        jsonb_build_object(
          'created_for_auth_user_id', caller_auth_user_id,
          'role', caller_membership.role,
          'linked_at', now()
        )
      )
      returning id, full_name into new_person_id, final_person_name;
    end if;
  end if;

  -- 8. Atualizar church_memberships com o person_id
  update public.church_memberships
  set person_id = new_person_id,
      updated_at = now()
  where id = caller_membership.id;

  return query
  select
    caller_membership.id as membership_id,
    target_church_id as church_id,
    caller_auth_user_id as auth_user_id,
    new_person_id as person_id,
    coalesce(final_person_name, 'Membro') as person_name,
    'linked'::text as status;
end;
$$;

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN ALTER FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") OWNER TO "postgres"; END IF; END $$;
REVOKE ALL ON FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."link_church_membership_person"("target_church_id" "uuid", "target_person_id" "uuid") TO "service_role";

-- ==============================================================================
-- ===== [13/36] supabase/proposed_migrations/202610240001_photo_self_service_and_hmac_sync.sql =====
-- ==============================================================================
-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202610240001_photo_self_service_and_hmac_sync.sql
-- PACOTE 75.11.1: DESBLOQUEIO SEGURO DE FOTOS E PREPARAÇÃO DA HOMOLOGAÇÃO
-- OBJETIVO:
-- 1. Sincronizar o ambiente Supabase Staging com a assinatura canônica de 7 parâmetros
--    com prova criptográfica HMAC (resolvendo o erro de upload na Web Preview).
-- 2. Habilitar autoatendimento seguro (self-service): permitir que membros comuns
--    atualizem ou removam a sua PRÓPRIA foto de perfil, mantendo o controle total
--    da liderança (owner, administrator, pastor) para fotos de pessoas sob cuidado.
-- 3. Atualizar as políticas de storage para permitir upload e deleção de arquivos
--    vinculados a intenções legítimas tanto por administradores quanto pelo próprio titular.
-- ==============================================================================

-- 1. Infraestrutura Criptográfica Privada

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.photo_validation_keys (
  kid uuid PRIMARY KEY,
  secret_key text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE private.photo_validation_keys FROM PUBLIC, anon, authenticated;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Pré-requisitos idempotentes da Fase 2J (bucket, enum, tabela de intenções e expiração)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-photos',
  'profile-photos',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  CREATE TYPE public.photo_intent_status AS ENUM ('pending', 'active', 'obsolete');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_id_church_id_key'
  ) THEN
    ALTER TABLE public.people
      ADD CONSTRAINT people_id_church_id_key UNIQUE (id, church_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.person_photo_intents (
  file_path text PRIMARY KEY,
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  person_id uuid NOT NULL,
  status public.photo_intent_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_person_photo_intents_person
    FOREIGN KEY (person_id, church_id)
    REFERENCES public.people(id, church_id)
    ON DELETE CASCADE
);

REVOKE ALL ON TABLE public.person_photo_intents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.person_photo_intents TO authenticated;
GRANT ALL ON TABLE public.person_photo_intents TO service_role;

ALTER TABLE public.person_photo_intents ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_person_photo_intents_status ON public.person_photo_intents(status);
CREATE INDEX IF NOT EXISTS idx_person_photo_intents_person_id ON public.person_photo_intents(person_id);

DROP POLICY IF EXISTS "Leitura de intents da própria igreja" ON public.person_photo_intents;
CREATE POLICY "Leitura de intents da própria igreja" ON public.person_photo_intents
  FOR SELECT TO authenticated
  USING (
    church_id IN (
      SELECT church_id FROM public.church_memberships
      WHERE auth_user_id = auth.uid()
        AND status = 'active'
        AND accepted_at IS NOT NULL
    )
  );

CREATE OR REPLACE FUNCTION public.expire_pending_photo_intents(p_person_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.person_photo_intents
  SET status = 'obsolete', updated_at = now()
  WHERE person_id = p_person_id
    AND status = 'pending'
    AND created_at < now() - interval '1 hour';
END;
$$;

REVOKE ALL ON FUNCTION public.expire_pending_photo_intents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_photo_intents(uuid) TO service_role;

-- 2. Atualização de prepare_profile_photo_upload com Suporte a Autoatendimento
CREATE OR REPLACE FUNCTION public.prepare_profile_photo_upload(
  p_church_id uuid,
  p_person_id uuid,
  p_ext text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uuid uuid;
  v_file_path text;
  v_caller_user_id uuid;
  v_caller_role text;
  v_caller_person_id uuid;
  v_is_authorized boolean := false;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  -- Identificar vínculo e papel do usuário na igreja ativa
  SELECT role, person_id
  INTO v_caller_role, v_caller_person_id
  FROM public.church_memberships
  WHERE auth_user_id = v_caller_user_id
    AND church_id = p_church_id
    AND status = 'active'
    AND accepted_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Acesso negado: Membro inativo ou igreja não vinculada';
  END IF;

  -- Autorização: Liderança OU Autoatendimento (próprio membro)
  IF v_caller_role IN ('owner', 'administrator', 'pastor') THEN
    v_is_authorized := true;
  ELSIF v_caller_person_id IS NOT NULL AND v_caller_person_id = p_person_id THEN
    v_is_authorized := true;
  END IF;

  IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'Acesso negado: Permissão insuficiente para alterar foto de terceiros';
  END IF;

  -- Validar pertencimento da pessoa à igreja
  IF NOT EXISTS (
    SELECT 1 FROM public.people
    WHERE id = p_person_id AND church_id = p_church_id
  ) THEN
    RAISE EXCEPTION 'Pessoa não encontrada na igreja';
  END IF;

  IF p_ext NOT IN ('jpg', 'png', 'webp', 'jpeg') THEN
    RAISE EXCEPTION 'Extensão inválida';
  END IF;

  v_uuid := gen_random_uuid();
  v_file_path := p_church_id::text || '/' || p_person_id::text || '/' || v_uuid::text || '.' || p_ext;

  INSERT INTO public.person_photo_intents (file_path, church_id, person_id, status)
  VALUES (v_file_path, p_church_id, p_person_id, 'pending');

  RETURN v_file_path;
END;
$$;

-- 3. Atualização de confirm_profile_photo com HMAC e Autoatendimento
-- Preservamos temporariamente a assinatura legada de 4 parâmetros para garantir zero downtime durante o deploy da Preview
-- DROP FUNCTION IF EXISTS public.confirm_profile_photo(uuid, uuid, text, text);

CREATE OR REPLACE FUNCTION public.confirm_profile_photo(
  p_church_id uuid,
  p_person_id uuid,
  p_file_path text,
  p_expected_photo text,
  p_proof_kid uuid,
  p_proof_exp bigint,
  p_proof_signature text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_church_member public.church_memberships%ROWTYPE;
  v_current_photo text;
  v_intent public.person_photo_intents%ROWTYPE;
  v_secret text;
  v_user_id uuid;
  v_payload text;
  v_expected_normalized text;
  v_computed_hmac text;
  v_now_epoch bigint;
  v_is_authorized boolean := false;
BEGIN
  -- 1. Identificação básica e Validações de Entrada
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  IF p_church_id IS NULL OR p_person_id IS NULL OR p_file_path IS NULL THEN
    RAISE EXCEPTION 'Campos obrigatórios (church_id, person_id, file_path) não podem ser NULL.';
  END IF;

  IF p_expected_photo = '' THEN
    RAISE EXCEPTION 'expectedPhotoUrl não pode ser uma string vazia (use NULL para vínculo inicial).';
  END IF;

  IF p_file_path !~ ('^' || p_church_id::text || '/' || p_person_id::text || '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp|jpeg)$') THEN
    RAISE EXCEPTION 'O caminho do arquivo não pertence à igreja e pessoa informadas ou não tem formato UUID.';
  END IF;

  IF p_expected_photo IS NOT NULL AND p_expected_photo !~ ('^' || p_church_id::text || '/' || p_person_id::text || '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp|jpeg)$') THEN
    RAISE EXCEPTION 'O caminho do arquivo esperado possui formato inválido.';
  END IF;

  -- 2. Recuperação da chave e Validação Criptográfica HMAC
  IF p_proof_kid IS NULL OR p_proof_signature IS NULL OR p_proof_exp IS NULL THEN
    RAISE EXCEPTION 'Prova de validação ausente ou malformada.';
  END IF;

  IF length(p_proof_signature) != 64 OR p_proof_signature !~ '^[0-9a-fA-F]+$' THEN
    RAISE EXCEPTION 'Assinatura inválida: deve conter exatamente 64 caracteres hexadecimais.';
  END IF;

  SELECT secret_key INTO v_secret
  FROM private.photo_validation_keys
  WHERE kid = p_proof_kid AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave de validação desconhecida ou inativa.';
  END IF;

  IF length(v_secret) < 64 OR length(v_secret) % 2 != 0 OR v_secret !~ '^[0-9a-fA-F]+$' THEN
    RAISE EXCEPTION 'Segredo configurado incorretamente. Exigido mínimo 32 bytes em hexadecimal e comprimento par.';
  END IF;

  v_now_epoch := extract(epoch from now())::bigint;
  IF p_proof_exp <= v_now_epoch OR p_proof_exp > (v_now_epoch + 300) THEN
    RAISE EXCEPTION 'Prova de validação expirada ou com validade superior ao limite.';
  END IF;

  -- Para o HMAC, expectedPhotoUrl nulo é representado como vazio
  v_expected_normalized := COALESCE(p_expected_photo, '');
  v_payload := 'v1|' || p_proof_kid::text || '|' || v_user_id::text || '|' || p_church_id::text || '|' || p_person_id::text || '|' || p_file_path || '|' || v_expected_normalized || '|' || p_proof_exp::text;

  v_computed_hmac := encode(extensions.hmac(v_payload::bytea, decode(v_secret, 'hex'), 'sha256'), 'hex');

  IF v_computed_hmac != p_proof_signature THEN
    RAISE EXCEPTION 'Prova de validação adulterada ou inválida.';
  END IF;

  -- 3. Autorização de Negócio Dinâmica (Liderança OU Autoatendimento)
  SELECT * INTO v_church_member
  FROM public.church_memberships
  WHERE church_id = p_church_id
    AND auth_user_id = v_user_id
    AND status = 'active'
    AND accepted_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permissão negada. Vínculo com a igreja não encontrado.';
  END IF;

  IF v_church_member.role IN ('owner', 'administrator', 'pastor') THEN
    v_is_authorized := true;
  ELSIF v_church_member.person_id IS NOT NULL AND v_church_member.person_id = p_person_id THEN
    v_is_authorized := true;
  END IF;

  IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'Permissão negada. Apenas administradores ou o próprio titular podem confirmar fotos.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.people WHERE id = p_person_id AND church_id = p_church_id
  ) THEN
    RAISE EXCEPTION 'Pessoa não encontrada ou não pertence a esta igreja.';
  END IF;

  -- 4. Idempotência e Confirmação
  SELECT photo_url INTO v_current_photo FROM public.people WHERE id = p_person_id AND church_id = p_church_id FOR UPDATE;

  IF v_current_photo IS NOT DISTINCT FROM p_file_path THEN
    RETURN; -- Idempotente: já foi confirmado (retry legítimo).
  END IF;

  IF p_expected_photo IS NULL THEN
    IF v_current_photo IS NOT NULL THEN
      RAISE EXCEPTION 'Conflito de concorrência: a pessoa já possui uma foto vinculada.';
    END IF;
  ELSE
    IF v_current_photo IS DISTINCT FROM p_expected_photo THEN
      RAISE EXCEPTION 'Conflito de concorrência: a foto atual não coincide com o estado esperado.';
    END IF;
  END IF;

  SELECT * INTO v_intent
  FROM public.person_photo_intents
  WHERE file_path = p_file_path
    AND church_id = p_church_id
    AND person_id = p_person_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Intenção de upload não encontrada para este arquivo.';
  END IF;

  IF v_intent.status != 'pending' THEN
    RAISE EXCEPTION 'Esta intenção de upload já foi utilizada ou está obsoleta.';
  END IF;

  UPDATE public.people
  SET photo_url = p_file_path, updated_at = now()
  WHERE id = p_person_id AND church_id = p_church_id;

  UPDATE public.person_photo_intents
  SET status = 'active', updated_at = now()
  WHERE file_path = p_file_path;

  UPDATE public.person_photo_intents
  SET status = 'obsolete', updated_at = now()
  WHERE person_id = p_person_id
    AND status = 'active'
    AND file_path != p_file_path;

  PERFORM public.expire_pending_photo_intents(p_person_id);
END;
$$;

-- 4. Atualização de remove_profile_photo com Suporte a Autoatendimento
CREATE OR REPLACE FUNCTION public.remove_profile_photo(
  p_church_id uuid,
  p_person_id uuid,
  p_expected_photo text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_photo text;
  v_caller_user_id uuid;
  v_caller_role text;
  v_caller_person_id uuid;
  v_is_authorized boolean := false;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT role, person_id
  INTO v_caller_role, v_caller_person_id
  FROM public.church_memberships
  WHERE auth_user_id = v_caller_user_id
    AND church_id = p_church_id
    AND status = 'active'
    AND accepted_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Acesso negado: Membro inativo ou igreja não vinculada';
  END IF;

  IF v_caller_role IN ('owner', 'administrator', 'pastor') THEN
    v_is_authorized := true;
  ELSIF v_caller_person_id IS NOT NULL AND v_caller_person_id = p_person_id THEN
    v_is_authorized := true;
  END IF;

  IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'Acesso negado: Permissão insuficiente para remover foto de terceiros';
  END IF;

  SELECT photo_url INTO v_current_photo FROM public.people
  WHERE id = p_person_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pessoa não encontrada';
  END IF;

  IF v_current_photo IS NULL THEN
    RETURN;
  END IF;

  IF p_expected_photo IS NOT NULL AND p_expected_photo IS DISTINCT FROM v_current_photo THEN
    RAISE EXCEPTION 'Conflito: A foto vigente é diferente da esperada';
  END IF;

  UPDATE public.person_photo_intents
  SET status = 'obsolete', updated_at = now()
  WHERE file_path = v_current_photo
    AND church_id = p_church_id
    AND person_id = p_person_id;

  UPDATE public.people
  SET photo_url = NULL, updated_at = now()
  WHERE id = p_person_id AND church_id = p_church_id;
END;
$$;

-- 5. Atualização das Políticas RLS do Storage para profile-photos (Suporte a Autoatendimento)
DROP POLICY IF EXISTS "Leitura de foto ativa" ON storage.objects;
DROP POLICY IF EXISTS "Permitir leitura de fotos da própria igreja" ON storage.objects;
CREATE POLICY "Leitura de foto ativa" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'active'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
    )
  );

DROP POLICY IF EXISTS "Leitura de foto obsolete por editores" ON storage.objects;
CREATE POLICY "Leitura de foto obsolete por editores" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'obsolete'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
        AND (
          cm.role IN ('owner', 'administrator', 'pastor')
          OR (cm.person_id IS NOT NULL AND cm.person_id = ppi.person_id)
        )
    )
  );

DROP POLICY IF EXISTS "Upload permitido apenas para intenção pending" ON storage.objects;
DROP POLICY IF EXISTS "Upload permitido apenas para intenção pending ou titular" ON storage.objects;
DROP POLICY IF EXISTS "Permitir inserção de fotos para administradores" ON storage.objects;
CREATE POLICY "Upload permitido apenas para intenção pending" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'pending'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
        AND (
          cm.role IN ('owner', 'administrator', 'pastor')
          OR (cm.person_id IS NOT NULL AND cm.person_id = ppi.person_id)
        )
    )
  );

DROP POLICY IF EXISTS "Leitura de foto pending por editores ou titular" ON storage.objects;
DROP POLICY IF EXISTS "Leitura de foto pending por editores" ON storage.objects;
CREATE POLICY "Leitura de foto pending por editores ou titular" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'pending'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
        AND (
          cm.role IN ('owner', 'administrator', 'pastor')
          OR (cm.person_id IS NOT NULL AND cm.person_id = ppi.person_id)
        )
    )
  );

DROP POLICY IF EXISTS "Deleção permitida apenas para obsoletas" ON storage.objects;
DROP POLICY IF EXISTS "Deleção permitida apenas para obsoletas ou titular" ON storage.objects;
DROP POLICY IF EXISTS "Permitir exclusão de fotos para administradores" ON storage.objects;
CREATE POLICY "Deleção permitida apenas para obsoletas" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'obsolete'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
        AND (
          cm.role IN ('owner', 'administrator', 'pastor')
          OR (cm.person_id IS NOT NULL AND cm.person_id = ppi.person_id)
        )
    )
  );

-- 6. Permissões de Execução Segura
REVOKE ALL ON FUNCTION public.prepare_profile_photo_upload(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_profile_photo_upload(uuid, uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regprocedure('public.confirm_profile_photo(uuid,uuid,text,text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.remove_profile_photo(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_profile_photo(uuid, uuid, text) TO authenticated, service_role;

-- ==============================================================================
-- ===== [14/36] supabase/proposed_rpc/202610270001_review_milestone_completion.sql =====
-- ==============================================================================
-- ==============================================================================
-- PACOTE 75.21 — RPC DE REVISÃO DE CONCLUSÃO DE MARCOS NA JORNADA
-- Arquivo: supabase/proposed_rpc/202610270001_review_milestone_completion.sql
-- Objetivo: Permitir que perfis autorizados (owner, administrator, pastor)
--           revisem e reabram etapas concluídas com justificativa obrigatória,
--           preservando o histórico e recalculando o progresso fidedignamente.
-- ==============================================================================


CREATE OR REPLACE FUNCTION "public"."review_journey_milestone_completion"(
  "target_person_journey_id" "uuid",
  "target_milestone_id" "uuid",
  "review_reason" "text"
)
RETURNS TABLE(
  "person_journey_id" "uuid",
  "person_id" "uuid",
  "church_id" "uuid",
  "milestone_id" "uuid",
  "milestone_name" "text",
  "previous_status" "text",
  "new_status" "text",
  "progress_percent" numeric,
  "journey_completed" boolean
)
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_model_id uuid;
  resolved_caller_person_id uuid;
  resolved_event_type_id uuid;

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;

  clean_reason text;
  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para revisar a conclusão de uma etapa.';
  end if;

  clean_reason := trim(coalesce(review_reason, ''));
  if length(clean_reason) < 5 then
    raise exception 'É obrigatório informar uma justificativa detalhada (mínimo de 5 caracteres) para revisar a conclusão.';
  end if;

  -- 1. Validar e travar a jornada
  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  -- 2. Validar permissão estrita (apenas owner, administrator e pastor)
  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor']
  ) then
    raise exception 'Somente pastores e administradores possuem permissão para revisar conclusões de etapas.';
  end if;

  -- 3. Localizar e travar o registro do marco
  select
    pjm.id,
    pjm.status,
    coalesce(jm.display_name, 'Etapa')
  into
    current_milestone_state_id,
    current_milestone_status,
    current_milestone_name
  from public.person_journey_milestones pjm
  left join public.journey_milestones jm
    on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update of pjm;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  if current_milestone_status <> 'completed' then
    raise exception 'Somente etapas concluídas podem ser revisadas.';
  end if;

  -- 4. Reabrir o marco para "in_progress"
  update public.person_journey_milestones
  set
    status = 'in_progress',
    completed_at = null,
    notes = case
      when notes is null or notes = '' then 'Revisão: ' || clean_reason
      else notes || E'\n[Revisão em ' || to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') || ']: ' || clean_reason
    end,
    updated_at = now()
  where id = current_milestone_state_id;

  -- 5. Registrar evento de auditoria imutável na timeline da pessoa
  select jet.id
  into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_milestone_completed'
    and (jet.church_id is null or jet.church_id = resolved_church_id)
  order by case when jet.church_id = resolved_church_id then 0 else 1 end, jet.created_at
  limit 1;

  if resolved_event_type_id is null then
    select jet.id into resolved_event_type_id
    from public.journey_event_types jet
    where jet.is_active = true
    limit 1;
  end if;

  if resolved_event_type_id is not null then
    insert into public.journey_events (
      church_id,
      person_id,
      person_journey_id,
      event_type_id,
      title,
      description,
      metadata,
      occurred_at,
      status
    )
    values (
      resolved_church_id,
      resolved_person_id,
      target_person_journey_id,
      resolved_event_type_id,
      'Conclusão revisada: ' || current_milestone_name,
      'Etapa reaberta para revisão pastoral. Justificativa: ' || clean_reason,
      jsonb_build_object(
        'action', 'review_milestone_completion',
        'milestone_id', target_milestone_id,
        'milestone_name', current_milestone_name,
        'previous_status', 'completed',
        'new_status', 'in_progress',
        'review_reason', clean_reason,
        'reviewed_by_auth_user_id', current_auth_user_id
      ),
      now(),
      'valid'
    );
  end if;

  -- 6. Recalcular contagem e percentual
  select count(*)
  into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    total_milestones_count := 10;
  end if;

  select count(*)
  into completed_milestones_count
  from public.person_journey_milestones pjm
  where pjm.person_journey_id = target_person_journey_id
    and pjm.status = 'completed';

  resolved_progress_percent := round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2);

  -- 7. Atualizar a jornada (restaurar status 'active' e apontar marco corrente)
  update public.person_journeys
  set
    status = 'active',
    completed_at = null,
    current_milestone_id = target_milestone_id,
    progress_percent = resolved_progress_percent,
    last_progress_at = now(),
    updated_at = now()
  where id = target_person_journey_id;

  -- 8. Retorno da tabela
  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    current_milestone_name,
    'completed'::text,
    'in_progress'::text,
    resolved_progress_percent,
    false::boolean;
end;
$$;

REVOKE ALL ON FUNCTION "public"."review_journey_milestone_completion"("uuid", "uuid", "text") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."review_journey_milestone_completion"("uuid", "uuid", "text") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."review_journey_milestone_completion"("uuid", "uuid", "text") TO authenticated, service_role;

-- ==============================================================================
-- ===== [15/36] supabase/proposed_rpc/202610270002_create_manual_next_step_with_milestone.sql =====
-- ==============================================================================
-- ==============================================================================
-- PACOTE 75.22 — RPC VERSIONADA DE PRÓXIMOS PASSOS COM COMPATIBILIDADE TOTAL
-- Arquivo: supabase/proposed_rpc/202610270002_create_manual_next_step_with_milestone.sql
-- Objetivo: Implementar a versão 2 (v2) com suporte a vínculo contextual atômico
--           (target_milestone_id e target_action_key), PRESERVANDO a assinatura canônica
--           de 8 parâmetros de create_manual_next_step para compatibilidade com clientes
--           existentes (Android v8, scripts e testes).
-- ==============================================================================


-- 1. Cria a RPC versionada v2 (10 parâmetros) com vínculo contextual de marco
CREATE OR REPLACE FUNCTION "public"."create_manual_next_step_v2"(
  "target_person_id" "uuid",
  "step_title" "text",
  "client_request_id" "uuid",
  "step_description" "text" DEFAULT NULL::"text",
  "step_reason" "text" DEFAULT NULL::"text",
  "step_priority" "text" DEFAULT 'medium'::"text",
  "step_due_at" timestamp with time zone DEFAULT NULL::timestamp with time zone,
  "target_responsible_person_id" "uuid" DEFAULT NULL::"uuid",
  "target_milestone_id" "uuid" DEFAULT NULL::"uuid",
  "target_action_key" "text" DEFAULT NULL::"text"
)
RETURNS TABLE("next_step_id" "uuid", "person_id" "uuid", "church_id" "uuid")
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;

  resolved_church_id uuid;
  resolved_journey_id uuid;
  resolved_journey_model_id uuid;
  resolved_milestone_id uuid := null;
  resolved_action_key text := null;

  existing_step_id uuid;
  created_step_id uuid;

  clean_title text;
  clean_description text;
  clean_reason text;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para criar um próximo passo.';
  end if;

  if client_request_id is null then
    raise exception 'Identificador da solicitação não informado.';
  end if;

  -- 1. Idempotência / Anti-duplicação (por client_request_id e autor)
  select ns.id
  into existing_step_id
  from public.next_steps ns
  where ns.created_by_auth_user_id = current_auth_user_id
    and ns.client_request_id = create_manual_next_step_v2.client_request_id
  limit 1;

  if existing_step_id is not null then
    select ns.church_id
    into resolved_church_id
    from public.next_steps ns
    where ns.id = existing_step_id;

    return query
    select
      existing_step_id,
      target_person_id,
      resolved_church_id;
    return;
  end if;

  -- 2. Validar pessoa alvo e igreja
  select p.church_id
  into resolved_church_id
  from public.people p
  where p.id = target_person_id
    and p.situation <> 'archived';

  if resolved_church_id is null then
    raise exception 'A pessoa não foi encontrada ou está arquivada.';
  end if;

  -- 3. Validar permissões pastorais e de liderança
  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para criar ações pastorais nesta igreja.';
  end if;

  -- 4. Validar conteúdo
  clean_title := trim(coalesce(step_title, ''));
  clean_description := nullif(trim(coalesce(step_description, '')), '');
  clean_reason := nullif(trim(coalesce(step_reason, '')), '');

  if length(clean_title) < 3 then
    raise exception 'O título deve possuir pelo menos 3 caracteres.';
  end if;

  if length(clean_title) > 180 then
    raise exception 'O título deve possuir no máximo 180 caracteres.';
  end if;

  if clean_description is not null and length(clean_description) > 2000 then
    raise exception 'A descrição deve possuir no máximo 2000 caracteres.';
  end if;

  if clean_reason is not null and length(clean_reason) > 1500 then
    raise exception 'O motivo deve possuir no máximo 1500 caracteres.';
  end if;

  if step_priority not in ('low', 'medium', 'high', 'urgent') then
    raise exception 'Prioridade inválida.';
  end if;

  if step_due_at is not null and step_due_at < (now() - interval '24 hours') then
    raise exception 'O prazo não pode estar no passado.';
  end if;

  -- 5. Validar responsável quando informado
  if target_responsible_person_id is not null and not exists (
    select 1
    from public.people responsible
    where responsible.id = target_responsible_person_id
      and responsible.church_id = resolved_church_id
      and responsible.situation <> 'archived'
  ) then
    raise exception 'O responsável não pertence à mesma igreja.';
  end if;

  -- 6. Localizar a Jornada da pessoa
  select
    pj.id,
    pj.journey_model_id
  into
    resolved_journey_id,
    resolved_journey_model_id
  from public.person_journeys pj
  where pj.person_id = target_person_id
    and pj.church_id = resolved_church_id
    and pj.status in ('not_started', 'active', 'paused')
  order by
    case when pj.status = 'active' then 0 else 1 end,
    pj.updated_at desc
  limit 1;

  -- 7. Resolução Atômica e Rigorosa do Marco (sem herança cega)
  resolved_action_key := nullif(trim(target_action_key), '');

  if target_milestone_id is not null then
    if exists (
      select 1
      from public.journey_milestones jm
      join public.journey_models jmod on jmod.id = jm.journey_model_id
      where jm.id = target_milestone_id
        and jmod.church_id = resolved_church_id
        and jm.is_active = true
    ) then
      resolved_milestone_id := target_milestone_id;
    else
      raise exception 'O marco informado não pertence à jornada ativa desta igreja.';
    end if;
  elsif resolved_action_key is not null then
    select jm.id
    into resolved_milestone_id
    from public.journey_milestones jm
    join public.journey_models jmod on jmod.id = jm.journey_model_id
    where jmod.church_id = resolved_church_id
      and (jm.internal_key = resolved_action_key or jm.internal_key = replace(resolved_action_key, '_test', ''))
      and jm.is_active = true
    limit 1;
  else
    resolved_milestone_id := null;
  end if;

  -- 8. Inserção Atômica com Vínculo Correto na Origem
  insert into public.next_steps (
    church_id,
    person_id,
    person_journey_id,
    milestone_id,
    action_key,
    title,
    description,
    reason,
    priority,
    origin,
    status,
    responsible_person_id,
    due_at,
    visibility,
    created_by_auth_user_id,
    updated_by_auth_user_id,
    client_request_id,
    metadata
  )
  values (
    resolved_church_id,
    target_person_id,
    resolved_journey_id,
    resolved_milestone_id,
    resolved_action_key,
    clean_title,
    clean_description,
    clean_reason,
    step_priority,
    'manual',
    'pending',
    target_responsible_person_id,
    step_due_at,
    'pastoral',
    current_auth_user_id,
    current_auth_user_id,
    create_manual_next_step_v2.client_request_id,
    jsonb_build_object(
      'source', 'create_manual_next_step_v2',
      'created_via', 'rpc',
      'has_explicit_milestone', (resolved_milestone_id is not null)
    )
  )
  returning next_steps.id
  into created_step_id;

  return query
  select
    created_step_id,
    target_person_id,
    resolved_church_id;
end;
$$;

-- 2. Mantém e compatibiliza a assinatura canônica de 8 parâmetros delegando para a v2
CREATE OR REPLACE FUNCTION "public"."create_manual_next_step"(
  "target_person_id" "uuid",
  "step_title" "text",
  "client_request_id" "uuid",
  "step_description" "text" DEFAULT NULL::"text",
  "step_reason" "text" DEFAULT NULL::"text",
  "step_priority" "text" DEFAULT 'medium'::"text",
  "step_due_at" timestamp with time zone DEFAULT NULL::timestamp with time zone,
  "target_responsible_person_id" "uuid" DEFAULT NULL::"uuid"
)
RETURNS TABLE("next_step_id" "uuid", "person_id" "uuid", "church_id" "uuid")
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
begin
  -- Delega para a versão v2 passando milestone_id e action_key como NULL
  -- Preservando integralmente clientes legados (Android v8, scripts e testes)
  return query
  select * from public.create_manual_next_step_v2(
    target_person_id,
    step_title,
    client_request_id,
    step_description,
    step_reason,
    step_priority,
    step_due_at,
    target_responsible_person_id,
    null::uuid,
    null::text
  );
end;
$$;

-- 3. Permissões e Revogações em ambas as RPCs
REVOKE ALL ON FUNCTION "public"."create_manual_next_step_v2"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid", "uuid", "text") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."create_manual_next_step_v2"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid", "uuid", "text") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."create_manual_next_step_v2"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid", "uuid", "text") TO authenticated, service_role;

REVOKE ALL ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") TO authenticated, service_role;

-- ==============================================================================
-- ===== [16/36] supabase/proposed_rpc/202610270004_auto_complete_gifts_milestone_on_finish.sql =====
-- ==============================================================================
-- ==============================================================================
-- PACOTE 75.22 — CONCLUSÃO AUTOMÁTICA E EXCLUSIVA DO MARCO TESTE DE DONS
-- Arquivo: supabase/proposed_rpc/202610270004_auto_complete_gifts_milestone_on_finish.sql
-- Objetivo: Garantir que a conclusão do marco spiritual_gifts_test aconteça
--           EXCLUSIVAMENTE a partir da finalização comprovada do Teste de Dons,
--           exigindo questionário oficial integralmente respondido (90 respostas válidas),
--           identidade autenticada autorizada, resultado calculado (18 pontuações),
--           participante registrado com completed_at, vinculando o resultado real
--           sem aceitar dados simulados e registrando auditoria imutável.
-- ==============================================================================


CREATE OR REPLACE FUNCTION "public"."sync_spiritual_gifts_journey_milestone"(
  "target_person_id" "uuid",
  "target_church_id" "uuid",
  "target_result_id" "uuid" DEFAULT NULL::"uuid"
)
RETURNS TABLE(
  "success" boolean,
  "milestone_id" "uuid",
  "status" "text",
  "progress_percent" numeric,
  "message" "text"
)
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  is_trusted_service boolean := false;

  active_journey_id uuid;
  active_journey_model_id uuid;
  active_current_milestone_id uuid;
  gifts_milestone_rec record;
  first_gifts_milestone_id uuid;
  completed_gifts_ids uuid[] := array[]::uuid[];
  gifts_milestone_state_id uuid;
  current_state_status text;

  verified_result_id uuid;
  verified_completed_at timestamptz;
  resolved_event_type_id uuid;
  resolved_next_milestone_id uuid;

  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
  resolved_journey_completed boolean := false;
begin
  -- 1. Identidade autenticada ou execução confiável via service_role (fluxo oficial /api/public-test/finish)
  current_auth_user_id := auth.uid();
  is_trusted_service := (
    coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    or current_user in ('service_role', 'postgres', 'supabase_admin')
  );

  if current_auth_user_id is null and not is_trusted_service then
    raise exception 'É necessário estar autenticado para sincronizar o marco de dons.';
  end if;

  if not is_trusted_service and not (
    exists (
      select 1
      from public.church_memberships cm
      where cm.auth_user_id = current_auth_user_id
        and cm.church_id = target_church_id
        and cm.person_id = target_person_id
        and cm.status = 'active'
    )
    or public.has_church_role(
      target_church_id,
      array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
    )
  ) then
    raise exception 'Você não possui permissão para sincronizar o marco de dons desta pessoa.';
  end if;

  -- 2. Validar que existe questionário oficial integralmente concluído com evidência real
  -- Exige: participante com completed_at, 90 respostas válidas (0-3), 18 scores válidos (0-100) e 18 top_gifts
  if target_result_id is not null then
    select r.id, coalesce(part.completed_at, r.created_at)
    into verified_result_id, verified_completed_at
    from public.results r
    join public.participants part on part.id = r.participant_id
    where r.id = target_result_id
      and r.person_id = target_person_id
      and r.church_id = target_church_id
      and part.person_id = target_person_id
      and part.church_id = target_church_id
      and part.completed_at is not null
      and r.answers is not null
      and jsonb_typeof(r.answers) = 'object'
      and (select count(*) from jsonb_object_keys(r.answers)) = 90
      and not exists (select 1 from jsonb_each_text(r.answers) where value !~ '^[0-3]$')
      and r.scores is not null
      and jsonb_typeof(r.scores) = 'object'
      and (select count(*) from jsonb_object_keys(r.scores)) = 18
      and not exists (select 1 from jsonb_each_text(r.scores) where value !~ '^(100|[0-9]{1,2})$')
      and r.top_gifts is not null
      and jsonb_typeof(r.top_gifts) = 'array'
      and jsonb_array_length(r.top_gifts) = 18;
  else
    select r.id, coalesce(part.completed_at, r.created_at)
    into verified_result_id, verified_completed_at
    from public.results r
    join public.participants part on part.id = r.participant_id
    where r.person_id = target_person_id
      and r.church_id = target_church_id
      and part.person_id = target_person_id
      and part.church_id = target_church_id
      and part.completed_at is not null
      and r.answers is not null
      and jsonb_typeof(r.answers) = 'object'
      and (select count(*) from jsonb_object_keys(r.answers)) = 90
      and not exists (select 1 from jsonb_each_text(r.answers) where value !~ '^[0-3]$')
      and r.scores is not null
      and jsonb_typeof(r.scores) = 'object'
      and (select count(*) from jsonb_object_keys(r.scores)) = 18
      and not exists (select 1 from jsonb_each_text(r.scores) where value !~ '^(100|[0-9]{1,2})$')
      and r.top_gifts is not null
      and jsonb_typeof(r.top_gifts) = 'array'
      and jsonb_array_length(r.top_gifts) = 18
    order by r.created_at desc
    limit 1;
  end if;

  if verified_result_id is null then
    return query
    select false, null::uuid, 'not_found'::text, 0::numeric, 'Nenhum resultado legítimo com questionário oficial integralmente respondido (90 respostas válidas) foi localizado para esta pessoa.'::text;
    return;
  end if;

  -- 3. Localizar e travar a Jornada da pessoa
  select
    pj.id,
    pj.journey_model_id,
    pj.current_milestone_id
  into
    active_journey_id,
    active_journey_model_id,
    active_current_milestone_id
  from public.person_journeys pj
  where pj.person_id = target_person_id
    and pj.church_id = target_church_id
    and pj.status in ('not_started', 'active', 'paused')
  order by
    case when pj.status = 'active' then 0 else 1 end,
    pj.updated_at desc
  limit 1
  for update;

  if active_journey_id is null then
    return query
    select true, null::uuid, 'saved_without_journey'::text, 0::numeric, 'Resultado validado e comprovado. A pessoa ainda não possui jornada iniciada.'::text;
    return;
  end if;

  -- 4 & 5. Localizar e concluir todos os marcos vinculados ao Teste de Dons / Descoberta do Chamado
  for gifts_milestone_rec in
    select jm.id, jm.display_name
    from public.journey_milestones jm
    where jm.journey_model_id = active_journey_model_id
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and (
        lower(replace(replace(coalesce(jm.internal_key, ''), '-', '_'), ' ', '_')) in (
          'spiritual_gifts_test',
          'spiritual_gifts',
          'gifts_test',
          'descobrir_dons',
          'descoberta_de_dons',
          'descoberta_dons',
          'teste_de_dons',
          'teste_dons',
          'dons',
          'dons_espirituais',
          'dons_ministeriais',
          'calling_discovery',
          'descoberta_do_chamado',
          'descoberta_chamado',
          'descobrir_chamado',
          'chamado'
        )
        or lower(coalesce(jm.completion_type, 'manual')) in ('spiritual_gifts_test', 'gifts_test')
        or translate(lower(coalesce(jm.display_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
          ~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)'
      )
    order by jm.position asc
  loop
    if first_gifts_milestone_id is null then
      first_gifts_milestone_id := gifts_milestone_rec.id;
    end if;
    completed_gifts_ids := array_append(completed_gifts_ids, gifts_milestone_rec.id);

    gifts_milestone_state_id := null;
    current_state_status := null;

    -- Nota: completion_source = 'module' respeita a check constraint person_journey_milestones_completion_source_check
    select pjm.id, pjm.status
    into gifts_milestone_state_id, current_state_status
    from public.person_journey_milestones pjm
    where pjm.person_journey_id = active_journey_id
      and pjm.milestone_id = gifts_milestone_rec.id
    for update of pjm;

    if gifts_milestone_state_id is null then
      insert into public.person_journey_milestones (
        person_journey_id,
        milestone_id,
        status,
        started_at,
        completed_at,
        completion_source,
        notes,
        metadata
      )
      values (
        active_journey_id,
        gifts_milestone_rec.id,
        'completed',
        coalesce(verified_completed_at, now()),
        coalesce(verified_completed_at, now()),
        'module',
        'Concluído automaticamente pelo fluxo oficial do Teste de Dons Espirituais.',
        jsonb_build_object(
          'source', 'sync_spiritual_gifts_journey_milestone',
          'auto_completed', true,
          'result_id', verified_result_id,
          'completed_at', verified_completed_at
        )
      )
      returning person_journey_milestones.id, person_journey_milestones.status into gifts_milestone_state_id, current_state_status;
    else
      update public.person_journey_milestones
      set
        status = 'completed',
        started_at = coalesce(started_at, verified_completed_at, now()),
        completed_at = coalesce(completed_at, verified_completed_at, now()),
        completion_source = 'module',
        notes = case
          when notes is null or notes = '' then 'Concluído automaticamente pelo Teste de Dons Espirituais.'
          when position('Teste de Dons' in notes) > 0 then notes
          else notes || ' [Concluído automaticamente pelo Teste de Dons Espirituais]'
        end,
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'auto_completed', true,
          'result_id', verified_result_id,
          'completed_at', verified_completed_at
        ),
        updated_at = now()
      where id = gifts_milestone_state_id;
    end if;
  end loop;

  if first_gifts_milestone_id is null then
    return query
    select true, null::uuid, 'no_gifts_milestone_in_model'::text, 0::numeric, 'O modelo desta igreja não inclui a etapa de Teste de Dons.'::text;
    return;
  end if;

  -- 6. Recalcular total e progresso fidedigno (apenas marcos ativos, não arquivados e obrigatórios)
  select count(*)
  into total_milestones_count
  from public.journey_milestones jm
  where jm.journey_model_id = active_journey_model_id
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and coalesce(jm.is_required, true) = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    resolved_progress_percent := 0;
  else
    select count(*)
    into completed_milestones_count
    from public.person_journey_milestones pjm
    join public.journey_milestones jm on jm.id = pjm.milestone_id
    where pjm.person_journey_id = active_journey_id
      and pjm.status = 'completed'
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and coalesce(jm.is_required, true) = true;

    resolved_progress_percent := least(100, round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2));
    resolved_journey_completed := completed_milestones_count >= total_milestones_count;
  end if;

  resolved_next_milestone_id := active_current_milestone_id;
  if resolved_journey_completed then
    resolved_next_milestone_id := null;
  elsif resolved_next_milestone_id is null or resolved_next_milestone_id = any(completed_gifts_ids) then
    select jm.id
    into resolved_next_milestone_id
    from public.journey_milestones jm
    left join public.person_journey_milestones pjm
      on pjm.person_journey_id = active_journey_id
     and pjm.milestone_id = jm.id
    where jm.journey_model_id = active_journey_model_id
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and coalesce(pjm.status, 'pending') <> 'completed'
      and not (
        lower(replace(replace(coalesce(jm.internal_key, ''), '-', '_'), ' ', '_')) in (
          'spiritual_gifts_test',
          'spiritual_gifts',
          'gifts_test',
          'descobrir_dons',
          'descoberta_de_dons',
          'descoberta_dons',
          'teste_de_dons',
          'teste_dons',
          'dons',
          'dons_espirituais',
          'dons_ministeriais',
          'calling_discovery',
          'descoberta_do_chamado',
          'descoberta_chamado',
          'descobrir_chamado',
          'chamado'
        )
        or lower(coalesce(jm.completion_type, 'manual')) in ('spiritual_gifts_test', 'gifts_test')
        or translate(lower(coalesce(jm.display_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
          ~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)'
      )
    order by case when pjm.status = 'in_progress' then 0 else 1 end, jm.position asc
    limit 1;
  end if;

  update public.person_journeys
  set
    status = case when resolved_journey_completed then 'completed' else 'active' end,
    started_at = coalesce(started_at, verified_completed_at, now()),
    completed_at = case when resolved_journey_completed then now() else null end,
    current_milestone_id = resolved_next_milestone_id,
    progress_percent = resolved_progress_percent,
    last_progress_at = now(),
    updated_at = now()
  where id = active_journey_id;

  -- 7. Registrar evento de timeline imutável
  select jet.id
  into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_milestone_completed'
    and (jet.church_id is null or jet.church_id = target_church_id)
  order by case when jet.church_id = target_church_id then 0 else 1 end, jet.created_at
  limit 1;

  if resolved_event_type_id is null then
    select jet.id into resolved_event_type_id
    from public.journey_event_types jet
    where jet.is_active = true
    limit 1;
  end if;

  if resolved_event_type_id is not null then
    insert into public.journey_events (
      church_id,
      person_id,
      person_journey_id,
      event_type_id,
      title,
      description,
      occurred_at,
      origin,
      source_table,
      source_record_id,
      visibility,
      status,
      metadata
    )
    values (
      target_church_id,
      target_person_id,
      active_journey_id,
      resolved_event_type_id,
      'Teste de Dons concluído',
      'Conclusão comprovada pelo questionário oficial (90 respostas persistidas).',
      coalesce(verified_completed_at, now()),
      'assessments',
      'results',
      verified_result_id::text,
      'person',
      'valid',
      jsonb_build_object(
        'assessment', 'spiritual_gifts',
        'result_id', verified_result_id,
        'milestone_id', first_gifts_milestone_id,
        'completed_milestone_ids', to_jsonb(completed_gifts_ids),
        'completion_source', 'module'
      )
    )
    on conflict (source_table, source_record_id)
    do update set
      metadata = excluded.metadata,
      updated_at = now();
  end if;

  -- 8. Concluir automaticamente ações pastorais abertas de realização de teste de dons
  update public.next_steps ns
  set
    status = 'completed',
    completed_at = now(),
    metadata = coalesce(ns.metadata, '{}'::jsonb) || jsonb_build_object('auto_completed_by', 'spiritual_gifts_test', 'result_id', verified_result_id)
  where ns.person_id = target_person_id
    and ns.church_id = target_church_id
    and (
      ns.action_key in ('spiritual_gifts_test', 'spiritual_gifts', 'descobrir_dons', 'calling_discovery', 'descoberta_do_chamado')
      or ns.milestone_id = any(completed_gifts_ids)
    )
    and ns.status in ('pending', 'in_progress');

  return query
  select true, first_gifts_milestone_id, 'completed'::text, resolved_progress_percent, 'Marco Teste de Dons / Descoberta do Chamado concluído com sucesso a partir do teste legítimo.'::text;
end;
$$;

REVOKE ALL ON FUNCTION "public"."sync_spiritual_gifts_journey_milestone"("uuid", "uuid", "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."sync_spiritual_gifts_journey_milestone"("uuid", "uuid", "uuid") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."sync_spiritual_gifts_journey_milestone"("uuid", "uuid", "uuid") TO authenticated, service_role;

-- ==============================================================================
-- ===== [17/36] supabase/proposed_migrations/202610290001_leadership_hierarchy_configurable.sql =====
-- ==============================================================================
-- ==============================================================================
-- Proposta de Migração: 202610290001_leadership_hierarchy_configurable.sql
-- Módulo: Hierarquia de Liderança Configurável
-- Autor: Antigravity / Meu Chamado — Pacote 75.24 Fase 4
-- Status: PROPOSTO — NÃO APLICADO REMOTAMENTE
-- Aprovação necessária antes de qualquer execução em Staging ou Produção.
-- ==============================================================================


-- ==============================================================================
-- 1. NÍVEIS DE LIDERANÇA CONFIGURÁVEIS POR IGREJA
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.leadership_levels (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id     UUID        NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name          TEXT        NOT NULL,
    description   TEXT,
    rank          INTEGER     NOT NULL DEFAULT 10,
    is_leadership BOOLEAN     NOT NULL DEFAULT false,
    color_hex     TEXT,
    metadata      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    is_active     BOOLEAN     NOT NULL DEFAULT true,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT leadership_levels_rank_positive  CHECK (rank > 0),
    CONSTRAINT leadership_levels_color_format   CHECK (color_hex IS NULL OR color_hex ~ '^#[0-9A-Fa-f]{6}$'),
    CONSTRAINT leadership_levels_name_church_unique UNIQUE (church_id, name)
);

COMMENT ON TABLE  public.leadership_levels IS 'Níveis hierárquicos configuráveis por igreja (Pastor, Coordenador, Líder, etc.).';
COMMENT ON COLUMN public.leadership_levels.rank IS 'Posição na hierarquia: maior = mais alto (ex: 100=Pastor Sênior, 10=Membro).';
COMMENT ON COLUMN public.leadership_levels.is_leadership IS 'true = esta posição representa liderança formal na estrutura da igreja.';

CREATE INDEX IF NOT EXISTS idx_leadership_levels_church_rank
    ON public.leadership_levels(church_id, rank DESC);

CREATE INDEX IF NOT EXISTS idx_leadership_levels_church_active
    ON public.leadership_levels(church_id) WHERE is_active = true;

-- ==============================================================================
-- 2. ATRIBUIÇÕES DE POSIÇÕES HIERÁRQUICAS (COM VALIDADE TEMPORAL)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.leadership_assignments (
    id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id                   UUID        NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id                   UUID        NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    level_id                    UUID        NOT NULL REFERENCES public.leadership_levels(id) ON DELETE RESTRICT,
    supervisor_assignment_id    UUID        REFERENCES public.leadership_assignments(id) ON DELETE SET NULL,
    -- Escopo de atuação (opcional)
    scope_type                  TEXT,       -- 'global', 'group', 'region', 'ministry'
    scope_id                    UUID,       -- ID do objeto de escopo (FK polimórfica)
    -- Validade
    started_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at                    TIMESTAMPTZ,
    -- Auditoria
    assigned_by_person_id       UUID        REFERENCES public.people(id),
    notes                       TEXT,
    metadata                    JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT la_valid_period      CHECK (ended_at IS NULL OR ended_at > started_at),
    CONSTRAINT la_scope_type_check  CHECK (scope_type IS NULL OR scope_type = ANY(
        ARRAY['global', 'group', 'region', 'ministry']
    )),
    CONSTRAINT la_scope_consistency CHECK (
        (scope_type IS NULL AND scope_id IS NULL) OR
        (scope_type IS NOT NULL AND scope_id IS NOT NULL)
    )
);

COMMENT ON TABLE  public.leadership_assignments IS 'Atribuições temporais de posições hierárquicas a pessoas.';
COMMENT ON COLUMN public.leadership_assignments.supervisor_assignment_id IS 'Referência ao assignment do supervisor direto (grafo acíclico).';
COMMENT ON COLUMN public.leadership_assignments.scope_type IS 'Escopo de atuação: global (toda a igreja), group, region ou ministry.';

-- Índices de desempenho
CREATE INDEX IF NOT EXISTS idx_la_church_person
    ON public.leadership_assignments(church_id, person_id);
CREATE INDEX IF NOT EXISTS idx_la_church_level
    ON public.leadership_assignments(church_id, level_id);
CREATE INDEX IF NOT EXISTS idx_la_supervisor
    ON public.leadership_assignments(supervisor_assignment_id);
CREATE INDEX IF NOT EXISTS idx_la_active
    ON public.leadership_assignments(church_id, person_id)
    WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_la_church_active_level
    ON public.leadership_assignments(church_id, level_id)
    WHERE ended_at IS NULL;

-- ==============================================================================
-- 3. LOG DE MOVIMENTAÇÕES (IMUTÁVEL — APENAS INSERT)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.leadership_movement_log (
    id                                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id                           UUID        NOT NULL REFERENCES public.churches(id),
    assignment_id                       UUID        NOT NULL REFERENCES public.leadership_assignments(id),
    person_id                           UUID        NOT NULL REFERENCES public.people(id),
    action                              TEXT        NOT NULL,
    previous_level_id                   UUID        REFERENCES public.leadership_levels(id),
    new_level_id                        UUID        REFERENCES public.leadership_levels(id),
    previous_supervisor_assignment_id   UUID,
    new_supervisor_assignment_id        UUID,
    actor_person_id                     UUID        REFERENCES public.people(id),
    actor_auth_user_id                  UUID,
    reason                              TEXT,
    occurred_at                         TIMESTAMPTZ NOT NULL DEFAULT now(),
    metadata                            JSONB       NOT NULL DEFAULT '{}'::jsonb,

    CONSTRAINT lml_action_check CHECK (action = ANY(ARRAY[
        'assigned', 'transferred', 'promoted', 'demoted', 'ended',
        'supervisor_changed', 'scope_changed'
    ]))
);

COMMENT ON TABLE public.leadership_movement_log IS 'Trilha de auditoria imutável de movimentações hierárquicas.';

CREATE INDEX IF NOT EXISTS idx_lml_church_person
    ON public.leadership_movement_log(church_id, person_id);
CREATE INDEX IF NOT EXISTS idx_lml_occurred_at
    ON public.leadership_movement_log(occurred_at DESC);

-- ==============================================================================
-- 4. FUNÇÃO DE DETECÇÃO DE CIRCULARIDADE
-- Executar ANTES de INSERT/UPDATE em leadership_assignments.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.check_leadership_circular_reference(
    p_assignment_id UUID,
    p_supervisor_id UUID
) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
    ancestor_count INTEGER;
BEGIN
    -- Se não há supervisor, não há circularidade
    IF p_supervisor_id IS NULL THEN
        RETURN;
    END IF;

    -- CTE recursiva: sobe a cadeia de supervisores a partir do candidato
    -- até encontrar p_assignment_id (= circularidade) ou esgotar a árvore
    WITH RECURSIVE ancestry AS (
        -- Ponto de partida: o supervisor proposto
        SELECT a.id, a.supervisor_assignment_id, 1 AS depth
        FROM public.leadership_assignments a
        WHERE a.id = p_supervisor_id

        UNION ALL

        -- Sobe um nível por vez
        SELECT a.id, a.supervisor_assignment_id, anc.depth + 1
        FROM public.leadership_assignments a
        INNER JOIN ancestry anc ON a.id = anc.supervisor_assignment_id
        WHERE anc.depth < 50  -- proteção contra loops pré-existentes
    )
    SELECT COUNT(*) INTO ancestor_count
    FROM ancestry
    WHERE id = p_assignment_id;

    IF ancestor_count > 0 THEN
        RAISE EXCEPTION
            'Circularidade detectada na hierarquia de liderança. '
            'O assignment % já é ancestral de %.',
            p_assignment_id, p_supervisor_id
        USING ERRCODE = 'P0001';
    END IF;
END;
$$;

-- Trigger de proteção
CREATE OR REPLACE FUNCTION public.trg_leadership_assignments_anti_circular()
RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
AS $$
BEGIN
    IF NEW.supervisor_assignment_id IS NOT NULL THEN
        PERFORM public.check_leadership_circular_reference(
            NEW.id,
            NEW.supervisor_assignment_id
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_la_anti_circular ON public.leadership_assignments;
CREATE TRIGGER trg_la_anti_circular
    BEFORE INSERT OR UPDATE OF supervisor_assignment_id
    ON public.leadership_assignments
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_leadership_assignments_anti_circular();

-- ==============================================================================
-- 5. RLS — ISOLAMENTO MULTI-IGREJAS
-- ==============================================================================
ALTER TABLE public.leadership_levels      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadership_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadership_movement_log ENABLE ROW LEVEL SECURITY;

-- leadership_levels: SELECT para membros ativos da mesma igreja
DROP POLICY IF EXISTS "ll_select_own_church" ON public.leadership_levels;
CREATE POLICY "ll_select_own_church" ON public.leadership_levels
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

-- leadership_levels: escrita somente para owner/administrator/pastor
DROP POLICY IF EXISTS "ll_modify_authorized" ON public.leadership_levels;
CREATE POLICY "ll_modify_authorized" ON public.leadership_levels
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor')
        )
    );

-- leadership_assignments: SELECT para membros ativos
DROP POLICY IF EXISTS "la_select_own_church" ON public.leadership_assignments;
CREATE POLICY "la_select_own_church" ON public.leadership_assignments
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

-- leadership_assignments: escrita para owner/administrator/pastor
DROP POLICY IF EXISTS "la_modify_authorized" ON public.leadership_assignments;
CREATE POLICY "la_modify_authorized" ON public.leadership_assignments
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor')
        )
    );

-- leadership_movement_log: somente SELECT para pastor+, sem DELETE
DROP POLICY IF EXISTS "lml_select_authorized" ON public.leadership_movement_log;
CREATE POLICY "lml_select_authorized" ON public.leadership_movement_log
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor')
        )
    );

-- ==============================================================================
-- 6. GRANTS
-- ==============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leadership_levels       TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leadership_assignments   TO authenticated;
GRANT SELECT, INSERT                 ON public.leadership_movement_log  TO authenticated;
GRANT ALL ON public.leadership_levels       TO service_role;
GRANT ALL ON public.leadership_assignments  TO service_role;
GRANT ALL ON public.leadership_movement_log TO service_role;

-- ==============================================================================
-- ===== [18/36] supabase/proposed_migrations/202611050001_ensure_spiritual_gifts_journey_event_type.sql =====
-- ==============================================================================
-- ==============================================================================
-- Migração: 202611050001_ensure_spiritual_gifts_journey_event_type.sql
-- Módulo: Teste de Dons Espirituais / Jornada Ministerial
-- Finalidade: Assegurar a existência do tipo de evento canônico de sistema
--             'spiritual_gifts_test_completed' em public.journey_event_types,
--             garantindo a integridade transacional de complete_spiritual_gifts_assessment.
-- Status: PREPARADA LOCALMENTE (NÃO APLICADA REMOTAMENTE SEM AUTORIZAÇÃO)
-- ==============================================================================


INSERT INTO public.journey_event_types (
  id,
  church_id,
  internal_key,
  display_name,
  description,
  category,
  icon_name,
  color_hex,
  affects_journey,
  is_system,
  is_active,
  settings,
  created_at,
  updated_at
)
VALUES (
  '40000000-0000-4000-8000-000000000001',
  NULL,
  'spiritual_gifts_test_completed',
  'Teste de Dons concluído',
  'Registro oficial de conclusão do Teste de Dons Espirituais.',
  'journey',
  'Sparkles',
  '#C4A35A',
  false,
  true,
  true,
  '{}'::jsonb,
  now(),
  now()
)
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  icon_name = EXCLUDED.icon_name,
  color_hex = EXCLUDED.color_hex,
  is_system = true,
  is_active = true,
  updated_at = now();

-- ==============================================================================
-- ===== [19/36] supabase/proposed_rpc/202611050002_atomic_life_leadership_and_roles.sql =====
-- ==============================================================================
-- ==============================================================================
-- Proposta de RPC: 202611050002_atomic_life_leadership_and_roles.sql
-- Módulo: Gestão Transacional de Liderança, Auxiliares e Papéis em Lifes
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (APLICAÇÃO STAGING AUTORIZADA NO PACOTE 75.72.5)
-- ==============================================================================


-- ------------------------------------------------------------------------------
-- 1. Procedure: public.set_life_leader
-- Transação atômica em PostgreSQL com row-level lock (FOR UPDATE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_life_leader(
    p_life_id UUID,
    p_leader_person_id UUID,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_person_record RECORD;
    v_previous_leader_id UUID;
    v_user_role TEXT;
BEGIN
    -- 1. Validação de parâmetros obrigatórios
    IF p_life_id IS NULL OR p_leader_person_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_leader.'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Resolução segura da identidade do executor (proteção contra spoofing)
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Validação RBAC estrita no banco: apenas pastores, administradores e owners
    SELECT role INTO v_user_role
    FROM public.church_memberships
    WHERE auth_user_id = v_executor_id
      AND church_id = p_church_id
      AND status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        RAISE EXCEPTION 'Permissão negada. Apenas administradores e pastores podem definir o líder do grupo.'
            USING ERRCODE = '42501';
    END IF;

    -- 4. Lock explícito na linha do grupo para evitar concorrência e race conditions
    SELECT id, church_id, leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 5. Validação da pessoa na congregação (isolamento multi-tenant)
    SELECT id, church_id, situation, full_name
    INTO v_person_record
    FROM public.people
    WHERE id = p_leader_person_id AND church_id = p_church_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pessoa não encontrada na congregação informada.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_person_record.situation = 'archived' THEN
        RAISE EXCEPTION 'A pessoa selecionada está arquivada e não pode ser definida como líder.'
            USING ERRCODE = '22000';
    END IF;

    v_previous_leader_id := v_life_record.leader_person_id;

    -- 6. Atualiza lifes.leader_person_id (fonte canônica de liderança)
    UPDATE public.lifes
    SET leader_person_id = p_leader_person_id,
        updated_at = now()
    WHERE id = p_life_id;

    -- 7. Se o novo líder constava como co_leader (auxiliar), limpa o campo titular
    IF v_life_record.co_leader_person_id = p_leader_person_id THEN
        UPDATE public.lifes
        SET co_leader_person_id = NULL,
            updated_at = now()
        WHERE id = p_life_id;
    END IF;

    -- 8. Se havia líder anterior diferente, rebaixa para participante comum ('member')
    IF v_previous_leader_id IS NOT NULL AND v_previous_leader_id <> p_leader_person_id THEN
        UPDATE public.life_members
        SET role = 'member'
        WHERE life_id = p_life_id AND person_id = v_previous_leader_id;
    END IF;

    -- 9. Assegura que o novo líder está registrado com role = 'leader'
    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_leader_person_id, 'leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'leader';

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'leader_person_id', p_leader_person_id,
        'previous_leader_person_id', v_previous_leader_id
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Procedure: public.set_life_auxiliary
-- Transação atômica em PostgreSQL para atribuição de Auxiliar
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_life_auxiliary(
    p_life_id UUID,
    p_person_id UUID,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_person_record RECORD;
    v_user_role TEXT;
    v_executor_person_id UUID;
    v_is_assigned_leader BOOLEAN := false;
BEGIN
    -- 1. Validação de parâmetros obrigatórios
    IF p_life_id IS NULL OR p_person_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_auxiliary.'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Resolução segura do usuário executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Lock explícito na linha do grupo
    SELECT id, church_id, leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 4. Validação RBAC: Gestores globais ou líder responsável deste grupo
    SELECT cm.role, cm.person_id INTO v_user_role, v_executor_person_id
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL THEN
        RAISE EXCEPTION 'Usuário sem vínculo ativo nesta congregação.'
            USING ERRCODE = '42501';
    END IF;

    IF v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        IF v_user_role = 'leader' THEN
            IF v_executor_person_id IS NOT NULL AND (
                (v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = v_executor_person_id) OR
                (v_life_record.co_leader_person_id IS NOT NULL AND v_life_record.co_leader_person_id = v_executor_person_id)
            ) THEN
                v_is_assigned_leader := true;
            END IF;

            IF NOT v_is_assigned_leader THEN
                RAISE EXCEPTION 'Você só pode gerenciar auxiliares dos seus próprios pequenos grupos.'
                    USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'Permissão negada para definir auxiliar do grupo.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 5. Validação da pessoa na congregação
    SELECT id, church_id, situation, full_name
    INTO v_person_record
    FROM public.people
    WHERE id = p_person_id AND church_id = p_church_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pessoa não encontrada na congregação informada.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_person_record.situation = 'archived' THEN
        RAISE EXCEPTION 'A pessoa selecionada está arquivada e não pode ser definida como auxiliar.'
            USING ERRCODE = '22000';
    END IF;

    -- 6. Bloqueia atribuir o próprio líder principal como auxiliar dele mesmo
    IF v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = p_person_id THEN
        RAISE EXCEPTION 'Esta pessoa já é o líder principal deste Pequeno Grupo.'
            USING ERRCODE = '22000';
    END IF;

    -- 7. Insere ou atualiza vínculo em life_members com role = 'co_leader'
    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_person_id, 'co_leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'co_leader';

    -- 8. Atualiza lifes.co_leader_person_id
    UPDATE public.lifes
    SET co_leader_person_id = p_person_id,
        updated_at = now()
    WHERE id = p_life_id;

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'co_leader_person_id', p_person_id
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. Procedure: public.update_life_member_role
-- Transação atômica em PostgreSQL para alteração de papéis em life_members
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_life_member_role(
    p_life_id UUID,
    p_member_id UUID,
    p_target_role TEXT,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_member_record RECORD;
    v_user_role TEXT;
    v_executor_person_id UUID;
    v_is_assigned_leader BOOLEAN := false;
BEGIN
    -- 1. Validação de parâmetros obrigatórios
    IF p_life_id IS NULL OR p_member_id IS NULL OR p_target_role IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para update_life_member_role.'
            USING ERRCODE = '22023';
    END IF;

    IF p_target_role NOT IN ('co_leader', 'host', 'member') THEN
        RAISE EXCEPTION 'Função inválida. Escolha entre Auxiliar, Anfitrião ou Participante.'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Resolução segura do executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Lock explícito na linha do grupo
    SELECT id, church_id, leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 4. Validação RBAC
    SELECT cm.role, cm.person_id INTO v_user_role, v_executor_person_id
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL THEN
        RAISE EXCEPTION 'Usuário sem vínculo ativo nesta congregação.'
            USING ERRCODE = '42501';
    END IF;

    IF v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        IF v_user_role = 'leader' THEN
            IF v_executor_person_id IS NOT NULL AND (
                (v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = v_executor_person_id) OR
                (v_life_record.co_leader_person_id IS NOT NULL AND v_life_record.co_leader_person_id = v_executor_person_id)
            ) THEN
                v_is_assigned_leader := true;
            END IF;

            IF NOT v_is_assigned_leader THEN
                RAISE EXCEPTION 'Você só pode alterar funções em pequenos grupos sob sua responsabilidade.'
                    USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'Permissão negada para alterar funções de participantes neste grupo.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 5. Busca o membro no grupo
    SELECT id, life_id, person_id, role
    INTO v_member_record
    FROM public.life_members
    WHERE id = p_member_id AND life_id = p_life_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Participante não encontrado neste grupo.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 6. Bloqueia alteração direta do líder titular (exige procedimento set_life_leader)
    IF v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = v_member_record.person_id THEN
        RAISE EXCEPTION 'O líder principal não pode ter sua função alterada diretamente. Substitua a liderança do grupo primeiro.'
            USING ERRCODE = '22000';
    END IF;

    -- 7. Atualiza o papel em life_members
    UPDATE public.life_members
    SET role = p_target_role
    WHERE id = p_member_id;

    -- 8. Mantém lifes.co_leader_person_id sincronizado
    IF v_member_record.role = 'co_leader' AND p_target_role <> 'co_leader' THEN
        IF v_life_record.co_leader_person_id = v_member_record.person_id THEN
            UPDATE public.lifes
            SET co_leader_person_id = NULL,
                updated_at = now()
            WHERE id = p_life_id;
        END IF;
    ELSIF p_target_role = 'co_leader' THEN
        UPDATE public.lifes
        SET co_leader_person_id = v_member_record.person_id,
            updated_at = now()
        WHERE id = p_life_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'member_id', p_member_id,
        'role', p_target_role
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. Permissões de Execução (Princípio do Menor Privilégio)
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) TO service_role;

-- ==============================================================================
-- ===== [20/36] supabase/proposed_rpc/202611060001_atomic_create_person_and_add_to_life.sql =====
-- ==============================================================================
-- ==============================================================================
-- Proposta de RPC: 202611060001_atomic_create_person_and_add_to_life.sql
-- Módulo: Cadastro Atômico e Vinculação de Pessoa Diretamente ao Pequeno Grupo (Life)
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (ESTRITAMENTE LOCAL / NÃO APLICADO REMOTAMENTE)
-- ==============================================================================


CREATE OR REPLACE FUNCTION public.create_person_and_add_to_life(
    p_life_id UUID,
    p_church_id UUID,
    p_full_name TEXT,
    p_preferred_name TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_situation TEXT DEFAULT 'active',
    p_role TEXT DEFAULT 'member',
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_executor_person_id UUID;
    v_life_record RECORD;
    v_clean_email TEXT := NULL;
    v_clean_phone TEXT := NULL;
    v_clean_situation TEXT;
    v_clean_role TEXT;
    v_existing_person_id UUID;
    v_existing_person_name TEXT;
    v_existing_created_at TIMESTAMPTZ;
    v_existing_member_id UUID;
    v_new_person_id UUID;
    v_new_member_id UUID;
BEGIN
    -- 1. Validação de parâmetros obrigatórios
    IF p_life_id IS NULL OR p_church_id IS NULL OR p_full_name IS NULL OR trim(p_full_name) = '' THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para create_person_and_add_to_life.'
            USING ERRCODE = '22023';
    END IF;

    IF length(trim(p_full_name)) > 150 THEN
        RAISE EXCEPTION 'O nome não pode exceder 150 caracteres.'
            USING ERRCODE = '22000';
    END IF;

    IF p_preferred_name IS NOT NULL AND length(trim(p_preferred_name)) > 100 THEN
        RAISE EXCEPTION 'O nome preferido não pode exceder 100 caracteres.'
            USING ERRCODE = '22000';
    END IF;

    IF p_phone IS NOT NULL AND length(trim(p_phone)) > 30 THEN
        RAISE EXCEPTION 'O telefone não pode exceder 30 caracteres.'
            USING ERRCODE = '22000';
    END IF;

    IF p_phone IS NOT NULL AND trim(p_phone) <> '' THEN
        v_clean_phone := trim(p_phone);
    END IF;

    IF p_email IS NOT NULL AND trim(p_email) <> '' THEN
        v_clean_email := lower(trim(p_email));
        IF length(v_clean_email) > 255 OR v_clean_email !~ '^[a-zA-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$' THEN
            RAISE EXCEPTION 'Formato de e-mail inválido.'
                USING ERRCODE = '22000';
        END IF;
    END IF;

    -- Normalização e validação de situation
    IF p_situation IS NULL OR p_situation NOT IN ('active', 'visitor', 'member', 'inactive', 'archived') THEN
        v_clean_situation := 'active';
    ELSE
        v_clean_situation := p_situation;
    END IF;

    -- Normalização e validação de role
    IF p_role IS NULL OR p_role NOT IN ('member', 'co_leader', 'host') THEN
        v_clean_role := 'member';
    ELSE
        v_clean_role := p_role;
    END IF;

    -- 2. Resolução segura da identidade do executor (anti-spoofing)
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Validação RBAC estrita na igreja informada
    SELECT cm.role, cm.person_id INTO v_user_role, v_executor_person_id
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND coalesce(c.status, 'active') NOT IN ('suspended', 'inactive', 'archived')
    LIMIT 1;

    IF v_user_role IS NULL THEN
        RAISE EXCEPTION 'Permissão negada. Usuário não possui vínculo ativo com esta congregação.'
            USING ERRCODE = '42501';
    END IF;

    -- 4. Validação e Lock explícito do Pequeno Grupo (isolamento multi-tenant + concorrência)
    SELECT id, church_id, leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    -- Locks adicionais contra concorrência por e-mail ou telefone na mesma igreja
    IF v_clean_email IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_email:' || p_church_id::text || ':' || v_clean_email));
    END IF;
    IF v_clean_phone IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_phone:' || p_church_id::text || ':' || v_clean_phone));
    END IF;

    -- 5. Checagem de permissão sobre o Life específico para líderes
    IF v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        IF v_user_role = 'leader' THEN
            IF v_life_record.leader_person_id IS DISTINCT FROM v_executor_person_id
               AND v_life_record.co_leader_person_id IS DISTINCT FROM v_executor_person_id THEN
                RAISE EXCEPTION 'Você só pode cadastrar e adicionar pessoas aos seus próprios pequenos grupos.'
                    USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'Permissão negada para cadastrar pessoas neste grupo.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 6. Prevenção de duplicidade por e-mail na mesma igreja e recuperação idempotente
    IF v_clean_email IS NOT NULL THEN
        SELECT id, full_name, created_at INTO v_existing_person_id, v_existing_person_name, v_existing_created_at
        FROM public.people
        WHERE church_id = p_church_id
          AND (
            lower(email) = v_clean_email
            OR email_normalized = public.normalize_identity_email(v_clean_email)
          )
        LIMIT 1;

        IF FOUND THEN
            -- Verifica se já está vinculado a este mesmo grupo
            SELECT id INTO v_existing_member_id
            FROM public.life_members
            WHERE life_id = p_life_id AND person_id = v_existing_person_id;

            IF FOUND THEN
                -- Se foi criado recentemente (últimos 60 segundos), trata como duplo clique idempotente
                IF v_existing_created_at > (now() - interval '60 seconds') THEN
                    RETURN jsonb_build_object(
                        'success', true,
                        'person_id', v_existing_person_id,
                        'member_id', v_existing_member_id,
                        'full_name', trim(p_full_name),
                        'email', v_clean_email,
                        'phone', v_clean_phone,
                        'situation', v_clean_situation,
                        'role', v_clean_role,
                        'is_idempotent', true
                    );
                END IF;

                RAISE EXCEPTION 'A pessoa % já está cadastrada e participa deste Pequeno Grupo.', v_existing_person_name
                    USING ERRCODE = '23505';
            ELSE
                RAISE EXCEPTION 'Já existe uma pessoa cadastrada com o e-mail % nesta congregação. Localize-a na opção "Pessoa Existente".', v_clean_email
                    USING ERRCODE = '23505';
            END IF;
        END IF;
    END IF;

    -- 7. Proteção anti-dupla submissão recente por telefone ou nome na janela de 60 segundos
    IF v_clean_phone IS NOT NULL THEN
        SELECT id, created_at INTO v_existing_person_id, v_existing_created_at
        FROM public.people
        WHERE church_id = p_church_id
          AND lower(trim(full_name)) = lower(trim(p_full_name))
          AND (
            phone = v_clean_phone
            OR phone_normalized = public.normalize_identity_phone(v_clean_phone)
          )
          AND created_at > (now() - interval '60 seconds')
        LIMIT 1;

        IF FOUND THEN
            SELECT id INTO v_existing_member_id
            FROM public.life_members
            WHERE life_id = p_life_id AND person_id = v_existing_person_id;

            IF FOUND THEN
                RETURN jsonb_build_object(
                    'success', true,
                    'person_id', v_existing_person_id,
                    'member_id', v_existing_member_id,
                    'full_name', trim(p_full_name),
                    'email', v_clean_email,
                    'phone', v_clean_phone,
                    'situation', v_clean_situation,
                    'role', v_clean_role,
                    'is_idempotent', true
                );
            END IF;
        END IF;
    ELSIF v_clean_email IS NULL AND v_clean_phone IS NULL THEN
        -- Caso sem e-mail e sem telefone: previne duplo clique com mesmo nome nos últimos 60 segundos
        SELECT id, created_at INTO v_existing_person_id, v_existing_created_at
        FROM public.people
        WHERE church_id = p_church_id
          AND lower(trim(full_name)) = lower(trim(p_full_name))
          AND email IS NULL
          AND phone IS NULL
          AND origin = 'life'
          AND created_at > (now() - interval '60 seconds')
        LIMIT 1;

        IF FOUND THEN
            SELECT id INTO v_existing_member_id
            FROM public.life_members
            WHERE life_id = p_life_id AND person_id = v_existing_person_id;

            IF FOUND THEN
                RETURN jsonb_build_object(
                    'success', true,
                    'person_id', v_existing_person_id,
                    'member_id', v_existing_member_id,
                    'full_name', trim(p_full_name),
                    'email', v_clean_email,
                    'phone', v_clean_phone,
                    'situation', v_clean_situation,
                    'role', v_clean_role,
                    'is_idempotent', true
                );
            END IF;
        END IF;
    END IF;

    -- 8. Inserção Atômica em public.people
    INSERT INTO public.people (
        church_id,
        full_name,
        preferred_name,
        email,
        phone,
        situation,
        origin,
        metadata,
        created_at,
        updated_at
    ) VALUES (
        p_church_id,
        trim(p_full_name),
        nullif(trim(p_preferred_name), ''),
        v_clean_email,
        v_clean_phone,
        v_clean_situation,
        'life',
        jsonb_build_object(
            'created_via', 'life_detail_modal',
            'life_id', p_life_id,
            'created_by_role', v_user_role
        ),
        now(),
        now()
    )
    RETURNING id INTO v_new_person_id;

    -- 9. Inserção Atômica em public.life_members
    INSERT INTO public.life_members (
        life_id,
        person_id,
        role,
        joined_at
    ) VALUES (
        p_life_id,
        v_new_person_id,
        v_clean_role,
        now()
    )
    RETURNING id INTO v_new_member_id;

    -- 10. Atualização do titular de auxiliar caso aplicável
    IF v_clean_role = 'co_leader' AND v_life_record.co_leader_person_id IS NULL THEN
        UPDATE public.lifes
        SET co_leader_person_id = v_new_person_id,
            updated_at = now()
        WHERE id = p_life_id;
    END IF;

    -- 11. Retorno estruturado de sucesso
    RETURN jsonb_build_object(
        'success', true,
        'person_id', v_new_person_id,
        'member_id', v_new_member_id,
        'full_name', trim(p_full_name),
        'email', v_clean_email,
        'phone', v_clean_phone,
        'situation', v_clean_situation,
        'role', v_clean_role,
        'is_atomic', true
    );
END;
$$;

-- Permissões mínimas necessárias
REVOKE ALL ON FUNCTION public.create_person_and_add_to_life(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_person_and_add_to_life(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_person_and_add_to_life(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated, service_role;

COMMENT ON FUNCTION public.create_person_and_add_to_life(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) IS
'Cadastra atomicamente uma pessoa em public.people e a vincula a public.life_members com isolamento multi-tenant, row-level lock e RBAC estrito.';

-- ==============================================================================
-- ===== [21/36] supabase/proposed_migrations/202611080001_configurable_church_journey_milestones.sql =====
-- ==============================================================================
-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611080001_configurable_church_journey_milestones.sql
-- PACOTE 75.73.2 — FUNDAÇÃO DA JORNADA PERSONALIZÁVEL POR IGREJA
-- Objetivo:
--   1. Evoluir a estrutura de journey_milestones para suportar personalização por igreja:
--      - is_archived (soft archive / preservação histórica)
--      - archived_at (timestamp de arquivamento lógico)
--      - is_custom (identificação de marco customizado vs canônico)
--      - completion_type (manual, spiritual_gifts_test, course_completion, event_attendance)
--      - estimated_days (prazo estimado em dias)
--   2. Garantir os tipos de eventos de auditoria em public.journey_event_types.
--   3. Implementar as 6 procedures atômicas de gestão da jornada e a procedure
--      de recálculo canônico de progresso:
--      - create_church_journey_milestone
--      - update_church_journey_milestone
--      - reorder_church_journey_milestones
--      - archive_church_journey_milestone
--      - restore_church_journey_milestone
--      - apply_journey_model_template
--      - recalculate_church_journeys_progress
--   4. Preservar estritamente o isolamento multi-tenant, autorização RBAC
--      (['owner', 'administrator', 'pastor'] / ['owner', 'administrator']),
--      e a REGRA CRÍTICA P0 do Teste de Dons (bloqueio de conclusão manual).
-- Status: PROPOSTO LOCALMENTE (NÃO APLICAR REMOTAMENTE NO STAGING OU PRODUÇÃO)
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. ESTRUTURA: Adicionar novas colunas em public.journey_milestones
-- -----------------------------------------------------------------------------
ALTER TABLE public.journey_milestones 
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS is_custom BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS completion_type TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS estimated_days INTEGER NULL;

-- Constraints de validação para novos campos
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'journey_milestones_completion_type_check'
  ) THEN
    ALTER TABLE public.journey_milestones
      ADD CONSTRAINT journey_milestones_completion_type_check
      CHECK (completion_type IN ('manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'journey_milestones_estimated_days_check'
  ) THEN
    ALTER TABLE public.journey_milestones
      ADD CONSTRAINT journey_milestones_estimated_days_check
      CHECK (estimated_days IS NULL OR (estimated_days > 0 AND estimated_days <= 3650));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. AJUSTE DE CONSTRAINTS PARA SOFT ARCHIVE
-- -----------------------------------------------------------------------------
-- Substituir unicidade rígida por índices parciais ativos (apenas is_archived = false)
ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_key_unique;
ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_position_unique;

-- Ajustar constraint de posição para permitir position = 0 quando arquivado
ALTER TABLE public.journey_milestones DROP CONSTRAINT IF EXISTS journey_milestones_position_check;
ALTER TABLE public.journey_milestones ADD CONSTRAINT journey_milestones_position_check 
  CHECK (is_archived = true OR position > 0);

-- Índices parciais de unicidade e performance
DROP INDEX IF EXISTS public.uq_journey_milestones_active_key;
CREATE UNIQUE INDEX uq_journey_milestones_active_key 
ON public.journey_milestones (journey_model_id, internal_key) 
WHERE (is_archived = false);

DROP INDEX IF EXISTS public.uq_journey_milestones_active_position;
CREATE UNIQUE INDEX uq_journey_milestones_active_position 
ON public.journey_milestones (journey_model_id, position) 
WHERE (is_archived = false);

CREATE INDEX IF NOT EXISTS idx_journey_milestones_model_pos 
ON public.journey_milestones (journey_model_id, position) 
WHERE (is_archived = false);

-- Atualizar completion_type para marcos de dons já existentes
UPDATE public.journey_milestones
SET completion_type = 'spiritual_gifts_test'
WHERE internal_key IN ('spiritual_gifts_test', 'spiritual_gifts', 'descobrir_dons')
  AND completion_type = 'manual';

-- -----------------------------------------------------------------------------
-- 3. TIPOS DE EVENTOS DE AUDITORIA EM public.journey_event_types
-- -----------------------------------------------------------------------------
INSERT INTO public.journey_event_types (
  id, church_id, internal_key, display_name, description, category,
  icon_name, color_hex, affects_journey, is_system, is_active, settings, created_at, updated_at
) VALUES
  ('40000000-0000-4000-8000-000000000010', NULL, 'journey_milestone_created', 'Etapa Criada', 'Etapa adicionada à jornada ministerial.', 'journey', 'plus-circle', '#0D9488', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000011', NULL, 'journey_milestone_updated', 'Etapa Atualizada', 'Configurações de etapa ministerial atualizadas.', 'journey', 'edit-3', '#2563EB', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000012', NULL, 'journey_milestone_reordered', 'Etapas Reordenadas', 'Ordem da trilha ministerial reorganizada.', 'journey', 'arrow-up-down', '#4F46E5', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000013', NULL, 'journey_milestone_archived', 'Etapa Arquivada', 'Etapa ministerial arquivada logicamente.', 'journey', 'archive', '#D97706', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000014', NULL, 'journey_milestone_restored', 'Etapa Restaurada', 'Etapa ministerial desarquivada e reativada.', 'journey', 'refresh-cw', '#059669', false, true, true, '{}'::jsonb, now(), now()),
  ('40000000-0000-4000-8000-000000000015', NULL, 'journey_template_applied', 'Template Aplicado', 'Novo modelo padrão de etapas aplicado à igreja.', 'journey', 'layers', '#9333EA', false, true, true, '{}'::jsonb, now(), now())
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  is_system = true,
  is_active = true,
  updated_at = now();

-- -----------------------------------------------------------------------------
-- 4. PROCEDURE AUXILIAR: recalculate_church_journeys_progress
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalculate_church_journeys_progress(
  p_church_id UUID,
  p_model_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total_required INTEGER;
BEGIN
  -- Obter total de marcos obrigatórios ativos no modelo
  SELECT count(*) INTO v_total_required
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_required = true
    AND is_active = true
    AND is_archived = false;

  -- Se não houver marcos obrigatórios, define 0.00% (jornada não configurada) sem divisão por zero
  IF v_total_required IS NULL OR v_total_required = 0 THEN
    UPDATE public.person_journeys pj
    SET progress_percent = 0.00,
        updated_at = now()
    WHERE pj.church_id = p_church_id
      AND pj.journey_model_id = p_model_id;
    RETURN;
  END IF;

  -- Atualizar todas as person_journeys com base nas etapas obrigatórias ativas concluídas
  WITH person_counts AS (
    SELECT 
      pj.id AS person_journey_id,
      count(pjm.id) AS completed_required_count
    FROM public.person_journeys pj
    LEFT JOIN public.person_journey_milestones pjm 
      ON pjm.person_journey_id = pj.id
      AND pjm.status = 'completed'
    JOIN public.journey_milestones jm 
      ON jm.id = pjm.milestone_id
      AND jm.journey_model_id = p_model_id
      AND jm.is_required = true
      AND jm.is_active = true
      AND jm.is_archived = false
    WHERE pj.church_id = p_church_id
      AND pj.journey_model_id = p_model_id
    GROUP BY pj.id
  )
  UPDATE public.person_journeys pj
  SET progress_percent = round(
        (least(coalesce(pc.completed_required_count, 0), v_total_required)::numeric / v_total_required::numeric) * 100.00, 
        2
      ),
      status = CASE 
        WHEN coalesce(pc.completed_required_count, 0) >= v_total_required THEN 'completed'
        ELSE 'active'
      END,
      completed_at = CASE
        WHEN coalesce(pc.completed_required_count, 0) >= v_total_required THEN coalesce(pj.completed_at, now())
        ELSE NULL
      END,
      last_progress_at = now(),
      updated_at = now()
  FROM person_counts pc
  WHERE pj.id = pc.person_journey_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. PROCEDURE ATÔMICA: create_church_journey_milestone
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_church_journey_milestone(
  p_church_id UUID,
  p_display_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT TRUE,
  p_position INTEGER DEFAULT NULL,
  p_internal_key TEXT DEFAULT NULL,
  p_icon_name TEXT DEFAULT 'check-circle',
  p_color_hex TEXT DEFAULT '#0D9488',
  p_completion_type TEXT DEFAULT 'manual',
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
  v_final_key TEXT;
  v_final_position INTEGER;
  v_new_milestone_id UUID;
  v_max_position INTEGER;
  v_clean_name TEXT;
BEGIN
  -- 1. Validar autenticação
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  -- 2. Validar autorização RBAC (liderança sênior)
  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para gerenciar a jornada desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  v_clean_name := trim(coalesce(p_display_name, ''));
  IF length(v_clean_name) < 2 OR length(v_clean_name) > 100 THEN
    RAISE EXCEPTION 'Nome da etapa deve ter entre 2 e 100 caracteres.' USING ERRCODE = 'MC400';
  END IF;

  IF p_completion_type NOT IN ('manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance') THEN
    RAISE EXCEPTION 'Tipo de conclusão inválido: "%".', p_completion_type USING ERRCODE = 'MC400';
  END IF;

  -- 3. Obter e travar modelo ativo da igreja (FOR UPDATE)
  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id
    AND is_default = true
    AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    RAISE EXCEPTION 'Modelo de jornada ativo não encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  -- 4. Tratar e validar internal_key
  IF p_internal_key IS NULL OR trim(p_internal_key) = '' THEN
    v_final_key := lower(regexp_replace(v_clean_name, '[^a-zA-Z0-9]+', '_', 'g'));
    v_final_key := trim(both '_' from v_final_key);
    IF v_final_key = '' THEN
      v_final_key := 'etapa';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.journey_milestones 
      WHERE journey_model_id = v_model_id 
        AND internal_key = v_final_key 
        AND is_archived = false
    ) THEN
      v_final_key := v_final_key || '_' || substr(md5(random()::text), 1, 4);
    END IF;
  ELSE
    v_final_key := lower(regexp_replace(trim(p_internal_key), '[^a-zA-Z0-9_]+', '', 'g'));
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones 
      WHERE journey_model_id = v_model_id 
        AND internal_key = v_final_key 
        AND is_archived = false
    ) THEN
      RAISE EXCEPTION 'Já existe uma etapa ativa com a chave identificadora "%".', v_final_key USING ERRCODE = 'MC409';
    END IF;
  END IF;

  -- REGRA P0: Se completion_type = spiritual_gifts_test, impedir duplicidade de marco de dons ativo
  IF p_completion_type = 'spiritual_gifts_test' OR v_final_key IN ('spiritual_gifts_test', 'spiritual_gifts') THEN
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND (completion_type = 'spiritual_gifts_test' OR internal_key IN ('spiritual_gifts_test', 'spiritual_gifts'))
        AND is_archived = false
    ) THEN
      RAISE EXCEPTION 'A jornada já possui uma etapa ativa vinculada ao Teste de Dons.' USING ERRCODE = 'MC400';
    END IF;
  END IF;

  -- 5. Definir posição ordinal
  SELECT coalesce(max(position), 0) INTO v_max_position
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  IF p_position IS NULL OR p_position > (v_max_position + 1) THEN
    v_final_position := v_max_position + 1;
  ELSIF p_position < 1 THEN
    v_final_position := 1;
  ELSE
    v_final_position := p_position;
  END IF;

  -- Deslocar posições subsequentes se inserido no meio
  IF v_final_position <= v_max_position THEN
    UPDATE public.journey_milestones
    SET position = position + 1,
        updated_at = now()
    WHERE journey_model_id = v_model_id
      AND position >= v_final_position
      AND is_archived = false;
  END IF;

  -- 6. Inserir o novo marco
  INSERT INTO public.journey_milestones (
    journey_model_id,
    internal_key,
    display_name,
    description,
    position,
    is_required,
    is_active,
    is_archived,
    is_custom,
    completion_type,
    estimated_days,
    icon_name,
    color_hex,
    created_at,
    updated_at
  ) VALUES (
    v_model_id,
    v_final_key,
    v_clean_name,
    trim(p_description),
    v_final_position,
    coalesce(p_is_required, true),
    true,
    false,
    true,
    coalesce(p_completion_type, 'manual'),
    p_estimated_days,
    coalesce(p_icon_name, 'check-circle'),
    coalesce(p_color_hex, '#0D9488'),
    now(),
    now()
  )
  RETURNING id INTO v_new_milestone_id;

  -- 7. Incrementar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  -- 8. Recalcular progresso das jornadas ativas se o marco for obrigatório
  IF coalesce(p_is_required, true) THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', v_new_milestone_id,
    'model_id', v_model_id,
    'internal_key', v_final_key,
    'position', v_final_position,
    'version', v_model_version + 1
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. PROCEDURE ATÔMICA: update_church_journey_milestone
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID,
  p_display_name TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT NULL,
  p_icon_name TEXT DEFAULT NULL,
  p_color_hex TEXT DEFAULT NULL,
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_curr_milestone RECORD;
  v_required_changed BOOLEAN := false;
  v_clean_name TEXT;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para alterar a jornada desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_curr_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = false
  FOR UPDATE OF jm;

  IF v_curr_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa não encontrada ou já arquivada nesta igreja.' USING ERRCODE = 'MC404';
  END IF;

  IF p_display_name IS NOT NULL THEN
    v_clean_name := trim(p_display_name);
    IF length(v_clean_name) < 2 OR length(v_clean_name) > 100 THEN
      RAISE EXCEPTION 'Nome da etapa deve ter entre 2 e 100 caracteres.' USING ERRCODE = 'MC400';
    END IF;
  ELSE
    v_clean_name := v_curr_milestone.display_name;
  END IF;

  IF p_is_required IS NOT NULL AND p_is_required <> v_curr_milestone.is_required THEN
    v_required_changed := true;
  END IF;

  UPDATE public.journey_milestones
  SET display_name = v_clean_name,
      description = coalesce(trim(p_description), description),
      is_required = coalesce(p_is_required, is_required),
      icon_name = coalesce(p_icon_name, icon_name),
      color_hex = coalesce(p_color_hex, color_hex),
      estimated_days = coalesce(p_estimated_days, estimated_days),
      updated_at = now()
  WHERE id = p_milestone_id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_curr_milestone.journey_model_id;

  IF v_required_changed THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_curr_milestone.journey_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', p_milestone_id,
    'recalculated', v_required_changed
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. PROCEDURE ATÔMICA: reorder_church_journey_milestones
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reorder_church_journey_milestones(
  p_church_id UUID,
  p_model_id UUID,
  p_milestone_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_expected_count INTEGER;
  v_given_count INTEGER;
  v_idx INTEGER;
  v_mid UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para reordenar as etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  PERFORM 1 FROM public.journey_models 
  WHERE id = p_model_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo de jornada não encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  SELECT count(*) INTO v_expected_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  v_given_count := coalesce(array_length(p_milestone_ids, 1), 0);

  IF v_expected_count <> v_given_count THEN
    RAISE EXCEPTION 'A lista fornecida (%) não corresponde ao total de etapas ativas da jornada (%).', 
      v_given_count, v_expected_count USING ERRCODE = 'MC400';
  END IF;

  -- Deslocar posições para faixa negativa para evitar colisão na constraint/índice de unicidade
  UPDATE public.journey_milestones
  SET position = -1 * (position + 1000)
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Atribuir posições sequenciais ordinais 1..N
  v_idx := 1;
  FOREACH v_mid IN ARRAY p_milestone_ids
  LOOP
    UPDATE public.journey_milestones
    SET position = v_idx,
        updated_at = now()
    WHERE id = v_mid
      AND journey_model_id = p_model_id
      AND is_archived = false;
    
    IF NOT FOUND THEN
      RAISE EXCEPTION 'O identificador "%" não pertence às etapas ativas deste modelo.', v_mid USING ERRCODE = 'MC400';
    END IF;

    v_idx := v_idx + 1;
  END LOOP;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = p_model_id;

  RETURN jsonb_build_object(
    'success', true,
    'reordered_count', v_given_count
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. PROCEDURE ATÔMICA: archive_church_journey_milestone (Soft Archive)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.archive_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_milestone RECORD;
  v_active_count INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para arquivar etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = false
  FOR UPDATE OF jm;

  IF v_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa não encontrada ou já arquivada.' USING ERRCODE = 'MC404';
  END IF;

  -- Garantir que a igreja não fique sem nenhuma etapa ativa
  SELECT count(*) INTO v_active_count
  FROM public.journey_milestones
  WHERE journey_model_id = v_milestone.journey_model_id
    AND is_archived = false;

  IF v_active_count <= 1 THEN
    RAISE EXCEPTION 'Não é permitido arquivar a única etapa ativa da jornada da igreja.' USING ERRCODE = 'MC400';
  END IF;

  -- Arquivamento lógico (soft archive): preserva 100% dos registros de person_journey_milestones
  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE id = p_milestone_id;

  -- Recompactar as posições ordinais das etapas ativas restantes
  WITH ordered AS (
    SELECT id, row_number() OVER (ORDER BY position ASC) AS new_pos
    FROM public.journey_milestones
    WHERE journey_model_id = v_milestone.journey_model_id
      AND is_archived = false
  )
  UPDATE public.journey_milestones jm
  SET position = o.new_pos,
      updated_at = now()
  FROM ordered o
  WHERE jm.id = o.id;

  -- Incrementar versão
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_milestone.journey_model_id;

  -- Recalcular o progresso das pessoas vinculado ao modelo ativo
  PERFORM public.recalculate_church_journeys_progress(p_church_id, v_milestone.journey_model_id);

  RETURN jsonb_build_object(
    'success', true,
    'archived_milestone_id', p_milestone_id,
    'model_id', v_milestone.journey_model_id
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. PROCEDURE ATÔMICA: restore_church_journey_milestone
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.restore_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_milestone RECORD;
  v_max_pos INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para restaurar etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = true
  FOR UPDATE OF jm;

  IF v_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa arquivada não encontrada.' USING ERRCODE = 'MC404';
  END IF;

  -- Calcular próxima posição ordinal ativa
  SELECT coalesce(max(position), 0) + 1 INTO v_max_pos
  FROM public.journey_milestones
  WHERE journey_model_id = v_milestone.journey_model_id
    AND is_archived = false;

  -- Restaurar etapa
  UPDATE public.journey_milestones
  SET is_archived = false,
      is_active = true,
      archived_at = NULL,
      position = v_max_pos,
      updated_at = now()
  WHERE id = p_milestone_id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_milestone.journey_model_id;

  IF v_milestone.is_required THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_milestone.journey_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'restored_milestone_id', p_milestone_id,
    'new_position', v_max_pos
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. PROCEDURE ATÔMICA: apply_journey_model_template
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_journey_model_template(
  p_church_id UUID,
  p_template_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  -- Apenas proprietários e administradores podem aplicar templates de jornada
  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator']) THEN
    RAISE EXCEPTION 'Apenas Proprietários e Administradores podem aplicar templates à jornada da igreja.' USING ERRCODE = 'MC403';
  END IF;

  IF p_template_key NOT IN ('padrao_nacional', 'paz_church', 'quadrangular') THEN
    RAISE EXCEPTION 'Template inválido: "%". Opções: padrao_nacional, paz_church, quadrangular.', p_template_key USING ERRCODE = 'MC400';
  END IF;

  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    RAISE EXCEPTION 'Modelo ativo não localizado para esta igreja.' USING ERRCODE = 'MC404';
  END IF;

  -- Arquivamento seguro de todas as etapas ativas anteriores (SEM perda de histórico de membros)
  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  -- Inserir marcos do template escolhido
  IF p_template_key = 'padrao_nacional' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'primeira_visita', 'Primeira Visita', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'novo_convertido', 'Decisão por Jesus', 2, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'integrado_life', 'Integração em Pequeno Grupo', 3, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'discipulado', 'Discipulado Inicial', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'batismo', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'membro_oficial', 'Membro Oficial', 6, true, 'award', '#7C3AED', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descoberta de Dons', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'voluntario', 'Voluntariado Ministerial', 8, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'escola_lideres', 'Escola de Líderes', 9, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lider_life', 'Liderança de Life', 10, false, 'crown', '#EA580C', 'manual');

  ELSIF p_template_key = 'paz_church' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante_culto', 'Visitante no Culto', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'participante_life', 'Participante de Life', 2, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'decisao_cristo', 'Decisão por Cristo', 3, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'encontro_com_deus', 'Encontro com Deus', 4, true, 'sun', '#EA580C', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'escola_vida', 'Escola da Vida', 6, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'descobrir_dons', 'Teste de Dons Ministeriais', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'lider_treinamento', 'Líder em Treinamento', 8, true, 'shield-check', '#7C3AED', 'manual'),
      (v_model_id, 'lider_life_ativo', 'Líder de Life Ativo', 9, false, 'crown', '#059669', 'manual');

  ELSIF p_template_key = 'quadrangular' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante', 'Visitante', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'salvacao', 'Jesus Salva (Decisão)', 2, true, 'cross', '#DC2626', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 3, true, 'droplet', '#2563EB', 'manual'),
      (v_model_id, 'discipulado_crescimento', 'Discipulado de Crescimento', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'comunhao_pg', 'Comunhão no Grupo Missionário', 5, true, 'users', '#0D9488', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descobrir Dons Espirituais', 6, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'servico_cristao', 'Serviço Cristão', 7, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'instituto_teologico', 'ITQ / Formação de Líderes', 8, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lideranca_ativa', 'Liderança de Grupo / Departamento', 9, false, 'crown', '#EA580C', 'manual');
  END IF;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  -- Recalcular progresso das pessoas da igreja
  PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);

  RETURN jsonb_build_object(
    'success', true,
    'template_applied', p_template_key,
    'model_id', v_model_id,
    'new_version', v_model_version + 1
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. PRIVILÉGIOS E PERMISSÕES (EXECUTE MÍNIMO)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.recalculate_church_journeys_progress(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recalculate_church_journeys_progress(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.recalculate_church_journeys_progress(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_church_journey_milestone(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_church_journey_milestone(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT, TEXT, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_church_journey_milestone(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT, TEXT, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.apply_journey_model_template(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_journey_model_template(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.apply_journey_model_template(UUID, TEXT) TO authenticated, service_role;

-- ==============================================================================
-- ===== [22/36] supabase/proposed_migrations/202611090001_fix_reorder_church_journey_milestones.sql =====
-- ==============================================================================
-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611090001_fix_reorder_church_journey_milestones.sql
-- PACOTE 75.73.6 — CORREÇÕES DE ESTABILIDADE E UX DA JORNADA PERSONALIZÁVEL
-- Objetivo:
--   1. Corrigir a procedure public.reorder_church_journey_milestones para eliminar
--      a violação da constraint journey_milestones_position_check.
--   2. Em vez de deslocar posições para números negativos (o que viola position > 0),
--      deslocar para uma faixa estritamente positiva (position + offset positivo),
--      onde offset = max(position) + 10000.
--   3. Validar duplicidade de IDs, integridade dos IDs pertencentes ao modelo e contagem.
--   4. Reatribuir posições sequenciais contíguas 1..N de forma atômica e segura.
--   5. Incrementar a versão do modelo (journey_models.version).
--   6. Preservar estritamente SECURITY DEFINER, search_path = public, pg_temp,
--      e privilégios mínimos (sem acesso anon ou PUBLIC).
-- ==============================================================================


CREATE OR REPLACE FUNCTION public.reorder_church_journey_milestones(
  p_church_id UUID,
  p_model_id UUID,
  p_milestone_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_expected_count INTEGER;
  v_given_count INTEGER;
  v_unique_count INTEGER;
  v_matched_count INTEGER;
  v_offset INTEGER;
  v_idx INTEGER;
  v_mid UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para reordenar as etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  PERFORM 1 FROM public.journey_models 
  WHERE id = p_model_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo de jornada não encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  -- Contagem de etapas ativas reais no modelo
  SELECT count(*) INTO v_expected_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  v_given_count := coalesce(array_length(p_milestone_ids, 1), 0);

  IF v_expected_count <> v_given_count THEN
    RAISE EXCEPTION 'A lista fornecida (%) não corresponde ao total de etapas ativas da jornada (%).', 
      v_given_count, v_expected_count USING ERRCODE = 'MC400';
  END IF;

  -- Se houver 0 ou 1 etapa ativa, a reordenação é trivial e já está concluída
  IF v_expected_count <= 1 THEN
    RETURN jsonb_build_object(
      'success', true,
      'reordered_count', v_expected_count
    );
  END IF;

  -- Validar se não há IDs duplicados na lista fornecida
  SELECT count(DISTINCT m_id) INTO v_unique_count
  FROM unnest(p_milestone_ids) AS m_id;

  IF v_unique_count <> v_expected_count THEN
    RAISE EXCEPTION 'A lista de reordenação contém identificadores duplicados.' USING ERRCODE = 'MC400';
  END IF;

  -- Validar se todos os IDs pertencem a etapas ativas deste modelo
  SELECT count(*) INTO v_matched_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false
    AND id = ANY(p_milestone_ids);

  IF v_matched_count <> v_expected_count THEN
    RAISE EXCEPTION 'Um ou mais identificadores fornecidos não pertencem às etapas ativas deste modelo.' USING ERRCODE = 'MC400';
  END IF;

  -- Calcular deslocamento estritamente positivo para não violar journey_milestones_position_check (> 0)
  -- e não colidir com uq_journey_milestones_active_position
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Atribuir posições sequenciais ordinais 1..N na ordem de p_milestone_ids
  v_idx := 1;
  FOREACH v_mid IN ARRAY p_milestone_ids
  LOOP
    UPDATE public.journey_milestones
    SET position = v_idx,
        updated_at = now()
    WHERE id = v_mid
      AND journey_model_id = p_model_id
      AND is_archived = false;

    v_idx := v_idx + 1;
  END LOOP;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = p_model_id;

  RETURN jsonb_build_object(
    'success', true,
    'reordered_count', v_given_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) TO authenticated, service_role;

-- ==============================================================================
-- ===== [23/36] supabase/proposed_migrations/202611090002_atomic_journey_position_management.sql =====
-- ==============================================================================
-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611090002_atomic_journey_position_management.sql
-- PACOTE 75.73.7 — CORREÇÃO DEFINITIVA DO ARQUIVAMENTO E INTEGRIDADE DAS POSIÇÕES DA JORNADA
-- Objetivo:
--   1. Eliminar definitivamente qualquer colisão no índice único parcial
--      uq_journey_milestones_active_position (journey_model_id, position) WHERE (is_archived = false).
--   2. Criar a procedure canônica de recompactação atômica e segura:
--      recompact_church_journey_milestones_positions(p_model_id UUID).
--   3. Corrigir archive_church_journey_milestone para utilizar a recompactação atômica.
--   4. Corrigir restore_church_journey_milestone com desambiguação de chaves e recompactação.
--   5. Corrigir create_church_journey_milestone para inserção intermediária sem colisão.
--   6. Recompactar e padronizar reorder_church_journey_milestones.
--   7. Preservar estritamente SECURITY DEFINER, search_path = public, pg_temp,
--      isolamento multi-tenant, bloqueios FOR UPDATE e privilégios mínimos (sem acesso anon).
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. PROCEDURE CANÔNICA DE RECOMPACTAÇÃO ATÔMICA DE POSIÇÕES ATIVAS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recompact_church_journey_milestones_positions(p_model_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_offset INTEGER;
  v_count INTEGER;
BEGIN
  -- Contagem de etapas ativas reais no modelo
  SELECT count(*) INTO v_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  IF v_count <= 0 THEN
    RETURN 0;
  END IF;

  -- Passo 1: Deslocar todas as etapas ativas deste modelo para uma faixa estritamente positiva (> 10000)
  -- Isso garante que nenhuma etapa ocupe a faixa 1..N durante a atualização e satisfaz CHECK (position > 0)
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Passo 2: Reatribuir posições sequenciais contíguas 1..N respeitando a ordenação prévia
  WITH ordered AS (
    SELECT id, row_number() OVER (ORDER BY position ASC, created_at ASC) AS new_pos
    FROM public.journey_milestones
    WHERE journey_model_id = p_model_id
      AND is_archived = false
  )
  UPDATE public.journey_milestones jm
  SET position = o.new_pos,
      updated_at = now()
  FROM ordered o
  WHERE jm.id = o.id;

  RETURN v_count;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. PROCEDURE ATÔMICA: archive_church_journey_milestone (Soft Archive Blindado)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.archive_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_milestone RECORD;
  v_active_count INTEGER;
  v_model_id UUID;
  v_recompacted_count INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para arquivar etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = false
  FOR UPDATE OF jm;

  IF v_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa não encontrada ou já arquivada.' USING ERRCODE = 'MC404';
  END IF;

  v_model_id := v_milestone.journey_model_id;

  -- Bloquear o modelo concorrente
  PERFORM 1 FROM public.journey_models
  WHERE id = v_model_id
  FOR UPDATE;

  -- REGRA CRÍTICA P0: Bloquear arquivamento da etapa vinculada ao Teste de Dons
  IF v_milestone.completion_type = 'spiritual_gifts_test' OR v_milestone.internal_key IN ('spiritual_gifts_test', 'spiritual_gifts') THEN
    RAISE EXCEPTION 'A etapa vinculada ao Teste de Dons é canônica e não pode ser arquivada.' USING ERRCODE = 'MC400';
  END IF;

  -- Garantir que a igreja não fique sem nenhuma etapa ativa
  SELECT count(*) INTO v_active_count
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  IF v_active_count <= 1 THEN
    RAISE EXCEPTION 'Não é permitido arquivar a única etapa ativa da jornada da igreja.' USING ERRCODE = 'MC400';
  END IF;

  -- 1. Arquivamento lógico (soft archive): position = 0 e is_archived = true
  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE id = p_milestone_id;

  -- 2. Recompactar de forma atômica e segura as posições das etapas ativas restantes (1..N)
  v_recompacted_count := public.recompact_church_journey_milestones_positions(v_model_id);

  -- 3. Incrementar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  -- 4. Recalcular o progresso das pessoas vinculado ao modelo ativo se a etapa for obrigatória
  IF v_milestone.is_required THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'archived_milestone_id', p_milestone_id,
    'model_id', v_model_id,
    'remaining_active_count', v_recompacted_count
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. PROCEDURE ATÔMICA: restore_church_journey_milestone (Restauração Blindada)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.restore_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_milestone RECORD;
  v_model_id UUID;
  v_max_pos INTEGER;
  v_recompacted_count INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para restaurar etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = true
  FOR UPDATE OF jm;

  IF v_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa arquivada não encontrada.' USING ERRCODE = 'MC404';
  END IF;

  v_model_id := v_milestone.journey_model_id;

  -- Bloquear o modelo concorrente
  PERFORM 1 FROM public.journey_models
  WHERE id = v_model_id
  FOR UPDATE;

  -- Verificar se já existe etapa ativa com a mesma chave identificadora
  IF EXISTS (
    SELECT 1 FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND internal_key = v_milestone.internal_key
      AND is_archived = false
      AND id <> p_milestone_id
  ) THEN
    -- Desambiguar chave com timestamp para permitir restauração segura sem violar uq_journey_milestones_active_key
    UPDATE public.journey_milestones
    SET internal_key = internal_key || '_restored_' || to_char(now(), 'YYYYMMDDHH24MISS')
    WHERE id = p_milestone_id;
  END IF;

  -- Calcular próxima posição ordinal
  SELECT coalesce(max(position), 0) + 1 INTO v_max_pos
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  -- Restaurar etapa para a trilha ativa
  UPDATE public.journey_milestones
  SET is_archived = false,
      is_active = true,
      archived_at = NULL,
      position = v_max_pos,
      updated_at = now()
  WHERE id = p_milestone_id;

  -- Recompactar para garantir contiguidade absoluta (1..N)
  v_recompacted_count := public.recompact_church_journey_milestones_positions(v_model_id);

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  IF v_milestone.is_required THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'restored_milestone_id', p_milestone_id,
    'model_id', v_model_id,
    'new_position', v_recompacted_count
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PROCEDURE ATÔMICA: create_church_journey_milestone (Inserção Intermediária Segura)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_church_journey_milestone(
  p_church_id UUID,
  p_display_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT true,
  p_position INTEGER DEFAULT NULL,
  p_internal_key TEXT DEFAULT NULL,
  p_icon_name TEXT DEFAULT 'check-circle',
  p_color_hex TEXT DEFAULT '#0D9488',
  p_completion_type TEXT DEFAULT 'manual',
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
  v_clean_name TEXT;
  v_final_key TEXT;
  v_max_position INTEGER;
  v_final_position INTEGER;
  v_offset INTEGER;
  v_new_milestone_id UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para adicionar etapas nesta igreja.' USING ERRCODE = 'MC403';
  END IF;

  v_clean_name := trim(p_display_name);
  IF v_clean_name IS NULL OR length(v_clean_name) < 2 OR length(v_clean_name) > 100 THEN
    RAISE EXCEPTION 'O nome da etapa deve ter entre 2 e 100 caracteres.' USING ERRCODE = 'MC400';
  END IF;

  IF p_completion_type NOT IN ('manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance') THEN
    RAISE EXCEPTION 'Tipo de conclusão inválido: "%".', p_completion_type USING ERRCODE = 'MC400';
  END IF;

  -- 2. Localizar modelo ativo com bloqueio FOR UPDATE
  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id AND status = 'active'
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_model_id IS NULL THEN
    RAISE EXCEPTION 'Nenhum modelo ativo encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  -- 3. Gerar ou validar internal_key
  IF p_internal_key IS NOT NULL AND trim(p_internal_key) <> '' THEN
    v_final_key := lower(regexp_replace(trim(p_internal_key), '[^a-zA-Z0-9_]', '_', 'g'));
  ELSE
    v_final_key := lower(regexp_replace(v_clean_name, '[^a-zA-Z0-9_]', '_', 'g'));
    v_final_key := regexp_replace(v_final_key, '_+', '_', 'g');
    v_final_key := trim(BOTH '_' FROM v_final_key);
    IF length(v_final_key) < 2 THEN
      v_final_key := 'etapa_' || substr(gen_random_uuid()::text, 1, 8);
    END IF;
  END IF;

  -- 4. Validar unicidade de internal_key entre etapas ativas
  IF EXISTS (
    SELECT 1 FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND internal_key = v_final_key
      AND is_archived = false
  ) THEN
    IF p_internal_key IS NOT NULL AND trim(p_internal_key) <> '' THEN
      RAISE EXCEPTION 'Já existe uma etapa ativa com a chave identificadora "%".', v_final_key USING ERRCODE = 'MC409';
    ELSE
      v_final_key := v_final_key || '_' || substr(gen_random_uuid()::text, 1, 6);
    END IF;
  END IF;

  -- REGRA P0: Se completion_type = spiritual_gifts_test, impedir duplicidade de marco de dons ativo
  IF p_completion_type = 'spiritual_gifts_test' OR v_final_key IN ('spiritual_gifts_test', 'spiritual_gifts') THEN
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND (completion_type = 'spiritual_gifts_test' OR internal_key IN ('spiritual_gifts_test', 'spiritual_gifts'))
        AND is_archived = false
    ) THEN
      RAISE EXCEPTION 'A jornada já possui uma etapa ativa vinculada ao Teste de Dons.' USING ERRCODE = 'MC400';
    END IF;
  END IF;

  -- 5. Definir posição ordinal
  SELECT coalesce(max(position), 0) INTO v_max_position
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  IF p_position IS NULL OR p_position > (v_max_position + 1) THEN
    v_final_position := v_max_position + 1;
  ELSIF p_position < 1 THEN
    v_final_position := 1;
  ELSE
    v_final_position := p_position;
  END IF;

  -- Deslocar posições subsequentes de forma atômica e segura se inserido no meio
  IF v_final_position <= v_max_position THEN
    SELECT coalesce(max(position), 0) + 10000 INTO v_offset
    FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND is_archived = false;

    UPDATE public.journey_milestones
    SET position = position + v_offset
    WHERE journey_model_id = v_model_id
      AND is_archived = false;

    WITH ordered AS (
      SELECT id,
             CASE
               WHEN (position - v_offset) < v_final_position THEN (position - v_offset)
               ELSE (position - v_offset) + 1
             END AS new_pos
      FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND is_archived = false
    )
    UPDATE public.journey_milestones jm
    SET position = o.new_pos,
        updated_at = now()
    FROM ordered o
    WHERE jm.id = o.id;
  END IF;

  -- 6. Inserir o novo marco na posição desocupada
  INSERT INTO public.journey_milestones (
    journey_model_id,
    internal_key,
    display_name,
    description,
    position,
    is_required,
    is_active,
    is_archived,
    is_custom,
    completion_type,
    estimated_days,
    icon_name,
    color_hex,
    created_at,
    updated_at
  ) VALUES (
    v_model_id,
    v_final_key,
    v_clean_name,
    trim(p_description),
    v_final_position,
    coalesce(p_is_required, true),
    true,
    false,
    true,
    coalesce(p_completion_type, 'manual'),
    p_estimated_days,
    coalesce(p_icon_name, 'check-circle'),
    coalesce(p_color_hex, '#0D9488'),
    now(),
    now()
  )
  RETURNING id INTO v_new_milestone_id;

  -- 7. Garantir recompactação ordinal 1..N
  PERFORM public.recompact_church_journey_milestones_positions(v_model_id);

  -- 8. Incrementar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  -- 9. Recalcular progresso das jornadas ativas se o marco for obrigatório
  IF coalesce(p_is_required, true) THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', v_new_milestone_id,
    'model_id', v_model_id,
    'internal_key', v_final_key,
    'position', v_final_position,
    'version', v_model_version + 1
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. PROCEDURE ATÔMICA: reorder_church_journey_milestones (Reordenação Reforçada)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reorder_church_journey_milestones(
  p_church_id UUID,
  p_model_id UUID,
  p_milestone_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_expected_count INTEGER;
  v_given_count INTEGER;
  v_unique_count INTEGER;
  v_matched_count INTEGER;
  v_offset INTEGER;
  v_idx INTEGER;
  v_mid UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para reordenar as etapas desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  PERFORM 1 FROM public.journey_models 
  WHERE id = p_model_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo de jornada não encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  -- Contagem de etapas ativas reais no modelo
  SELECT count(*) INTO v_expected_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  v_given_count := coalesce(array_length(p_milestone_ids, 1), 0);

  IF v_expected_count <> v_given_count THEN
    RAISE EXCEPTION 'A lista fornecida (%) não corresponde ao total de etapas ativas da jornada (%).', 
      v_given_count, v_expected_count USING ERRCODE = 'MC400';
  END IF;

  -- Se houver 0 ou 1 etapa ativa, a reordenação é trivial e já está concluída
  IF v_expected_count <= 1 THEN
    RETURN jsonb_build_object(
      'success', true,
      'reordered_count', v_expected_count
    );
  END IF;

  -- Validar se não há IDs duplicados na lista fornecida
  SELECT count(DISTINCT m_id) INTO v_unique_count
  FROM unnest(p_milestone_ids) AS m_id;

  IF v_unique_count <> v_expected_count THEN
    RAISE EXCEPTION 'A lista de reordenação contém identificadores duplicados.' USING ERRCODE = 'MC400';
  END IF;

  -- Validar se todos os IDs pertencem a etapas ativas deste modelo
  SELECT count(*) INTO v_matched_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false
    AND id = ANY(p_milestone_ids);

  IF v_matched_count <> v_expected_count THEN
    RAISE EXCEPTION 'Um ou mais identificadores fornecidos não pertencem às etapas ativas deste modelo.' USING ERRCODE = 'MC400';
  END IF;

  -- Passo 1: Deslocar posições para faixa positiva segura (> 10000)
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Passo 2: Atribuir posições sequenciais ordinais 1..N na ordem de p_milestone_ids
  v_idx := 1;
  FOREACH v_mid IN ARRAY p_milestone_ids
  LOOP
    UPDATE public.journey_milestones
    SET position = v_idx,
        updated_at = now()
    WHERE id = v_mid
      AND journey_model_id = p_model_id
      AND is_archived = false;

    v_idx := v_idx + 1;
  END LOOP;

  -- Passo 3: Recompactação de segurança garantindo 1..N contíguo
  PERFORM public.recompact_church_journey_milestones_positions(p_model_id);

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = p_model_id;

  RETURN jsonb_build_object(
    'success', true,
    'reordered_count', v_given_count
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. PRIVILÉGIOS E PERMISSÕES (EXECUTE MÍNIMO)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.recompact_church_journey_milestones_positions(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recompact_church_journey_milestones_positions(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.recompact_church_journey_milestones_positions(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.archive_church_journey_milestone(UUID, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.restore_church_journey_milestone(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.reorder_church_journey_milestones(UUID, UUID, UUID[]) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. RECOMPACTAÇÃO INICIAL DE MODELOS ATIVOS
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (SELECT id FROM public.journey_models WHERE status = 'active')
  LOOP
    PERFORM public.recompact_church_journey_milestones_positions(r.id);
  END LOOP;
END $$;

-- ==============================================================================
-- ===== [24/36] supabase/proposed_migrations/202611130001_visitor_consent_and_reception_foundation.sql =====
-- ==============================================================================
-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611130001_visitor_consent_and_reception_foundation.sql
-- PACOTE 75.74.1 — MVP DE ACOLHIMENTO: CADASTRO CONSENTIDO E FUNDAÇÃO SEGURA
-- Objetivo:
--   1. Criar a estrutura relacional de auditoria de consentimento LGPD:
--      public.person_contact_consents.
--   2. Criar a procedure atômica public.register_visitor_with_consent para
--      persistência transacional consistente entre Visitante, Consentimento e Próximo Passo.
--   3. Garantir que a ausência de consentimento impeça a criação de tarefas de contato.
--   4. Criar a procedure atômica public.revoke_visitor_contact_consent para revogação
--      segura e cancelamento das tarefas abertas.
--   5. Preservar estritamente isolamento multi-tenant (church_id), RLS, SECURITY DEFINER
--      e privilégios mínimos (sem acesso anon).
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. TABELA RELACIONAL DE CONSENTIMENTO E PRIVACIDADE (AUDITORIA LGPD)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.person_contact_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL DEFAULT 'welcome_contact',
    status TEXT NOT NULL DEFAULT 'granted',
    channel_preference TEXT NOT NULL DEFAULT 'whatsapp',
    visit_origin TEXT NOT NULL DEFAULT 'sunday_service',
    origin_details TEXT,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ,
    registered_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    revoked_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT person_contact_consents_purpose_check
        CHECK (purpose IN ('welcome_contact', 'pastoral_care', 'ministry_invite', 'general_contact')),
    CONSTRAINT person_contact_consents_status_check
        CHECK (status IN ('granted', 'denied', 'revoked')),
    CONSTRAINT person_contact_consents_channel_check
        CHECK (channel_preference IN ('whatsapp', 'phone_call', 'email', 'none')),
    CONSTRAINT person_contact_consents_origin_check
        CHECK (visit_origin IN ('sunday_service', 'weekday_service', 'life_group', 'event', 'referral', 'other'))
);

-- Índices otimizados para busca e auditoria
CREATE INDEX IF NOT EXISTS idx_person_contact_consents_lookup
    ON public.person_contact_consents (church_id, person_id, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_person_contact_consents_status
    ON public.person_contact_consents (church_id, status, purpose);

-- -----------------------------------------------------------------------------
-- 2. POLÍTICAS DE ROW LEVEL SECURITY (RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.person_contact_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS person_contact_consents_select_policy ON public.person_contact_consents;
CREATE POLICY person_contact_consents_select_policy ON public.person_contact_consents
    FOR SELECT
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer')
        )
    );

DROP POLICY IF EXISTS person_contact_consents_insert_policy ON public.person_contact_consents;
CREATE POLICY person_contact_consents_insert_policy ON public.person_contact_consents
    FOR INSERT
    WITH CHECK (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer')
        )
    );

DROP POLICY IF EXISTS person_contact_consents_update_policy ON public.person_contact_consents;
CREATE POLICY person_contact_consents_update_policy ON public.person_contact_consents
    FOR UPDATE
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

-- -----------------------------------------------------------------------------
-- 3. PROCEDURE ATÔMICA: register_visitor_with_consent
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_visitor_with_consent(
    p_church_id UUID,
    p_full_name TEXT,
    p_preferred_name TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_city TEXT DEFAULT NULL,
    p_state TEXT DEFAULT NULL,
    p_consent_status TEXT DEFAULT 'denied',
    p_channel_preference TEXT DEFAULT 'whatsapp',
    p_visit_origin TEXT DEFAULT 'sunday_service',
    p_origin_details TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_clean_name TEXT;
    v_clean_pref_name TEXT;
    v_clean_phone TEXT := NULL;
    v_clean_email TEXT := NULL;
    v_clean_consent TEXT;
    v_clean_channel TEXT;
    v_clean_origin TEXT;
    v_existing_person RECORD;
    v_person_id UUID;
    v_consent_id UUID;
    v_next_step_id UUID := NULL;
    v_is_existing BOOLEAN := false;
    v_is_idempotent BOOLEAN := false;
    v_existing_step_id UUID;
BEGIN
    -- 1. Validações de entrada
    IF p_church_id IS NULL THEN
        RAISE EXCEPTION 'O identificador da igreja é obrigatório.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_name := trim(p_full_name);
    IF v_clean_name IS NULL OR length(v_clean_name) < 2 OR length(v_clean_name) > 150 THEN
        RAISE EXCEPTION 'O nome completo do visitante deve ter entre 2 e 150 caracteres.' USING ERRCODE = 'MC400';
    END IF;

    IF p_preferred_name IS NOT NULL AND trim(p_preferred_name) <> '' THEN
        v_clean_pref_name := trim(p_preferred_name);
        IF length(v_clean_pref_name) > 100 THEN
            RAISE EXCEPTION 'O nome preferido não pode exceder 100 caracteres.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    IF p_phone IS NOT NULL AND trim(p_phone) <> '' THEN
        v_clean_phone := trim(p_phone);
        IF length(v_clean_phone) > 30 THEN
            RAISE EXCEPTION 'O telefone não pode exceder 30 caracteres.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    IF p_email IS NOT NULL AND trim(p_email) <> '' THEN
        v_clean_email := lower(trim(p_email));
        IF length(v_clean_email) > 255 OR v_clean_email !~ '^[a-zA-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$' THEN
            RAISE EXCEPTION 'Formato de e-mail inválido.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    -- Normalização de status de consentimento: Ausência de consentimento = 'denied'
    v_clean_consent := coalesce(lower(trim(p_consent_status)), 'denied');
    IF v_clean_consent NOT IN ('granted', 'denied') THEN
        RAISE EXCEPTION 'Status de consentimento inválido: deve ser "granted" ou "denied".' USING ERRCODE = 'MC400';
    END IF;

    -- Se consentimento for concedido ('granted'), exige ao menos um meio de contato
    IF v_clean_consent = 'granted' AND v_clean_phone IS NULL AND v_clean_email IS NULL THEN
        RAISE EXCEPTION 'Para autorizar contato de acolhimento, informe ao menos um telefone ou e-mail.' USING ERRCODE = 'MC400';
    END IF;

    -- Normalização de canal preferencial
    v_clean_channel := coalesce(lower(trim(p_channel_preference)), 'whatsapp');
    IF v_clean_channel NOT IN ('whatsapp', 'phone_call', 'email', 'none') THEN
        v_clean_channel := 'whatsapp';
    END IF;

    -- Se não autorizou contato, o canal é automaticamente 'none'
    IF v_clean_consent = 'denied' THEN
        v_clean_channel := 'none';
    END IF;

    -- Normalização de origem da visita
    v_clean_origin := coalesce(lower(trim(p_visit_origin)), 'sunday_service');
    IF v_clean_origin NOT IN ('sunday_service', 'weekday_service', 'life_group', 'event', 'referral', 'other') THEN
        v_clean_origin := 'sunday_service';
    END IF;

    -- 2. Resolução segura do executor (anti-spoofing)
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    -- 3. Validação RBAC estrita na igreja
    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para cadastrar visitantes nesta igreja.' USING ERRCODE = 'MC403';
    END IF;

    -- 4. Locks transacionais contra concorrência por e-mail, telefone ou nome
    IF v_clean_email IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_email:' || p_church_id::text || ':' || v_clean_email));
    ELSIF v_clean_phone IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_phone:' || p_church_id::text || ':' || v_clean_phone));
    ELSE
        PERFORM pg_advisory_xact_lock(hashtext('church_name:' || p_church_id::text || ':' || lower(v_clean_name)));
    END IF;

    -- 5. Checagem de pessoa já existente e idempotência contra duplo clique recente (60s)
    IF v_clean_email IS NOT NULL OR v_clean_phone IS NOT NULL THEN
        SELECT p.id, p.full_name, p.situation, p.created_at
        INTO v_existing_person
        FROM public.people p
        WHERE p.church_id = p_church_id
          AND (
            (v_clean_email IS NOT NULL AND (lower(p.email) = v_clean_email OR p.email_normalized = public.normalize_identity_email(v_clean_email)))
            OR
            (v_clean_phone IS NOT NULL AND (p.phone = v_clean_phone OR p.phone_normalized = public.normalize_identity_phone(v_clean_phone)))
          )
        ORDER BY p.created_at DESC
        LIMIT 1;

        IF v_existing_person.id IS NOT NULL THEN
            -- Se criada nos últimos 60 segundos com o mesmo nome, trata como idempotente (duplo clique)
            IF v_existing_person.created_at > (now() - interval '60 seconds')
               AND lower(trim(v_existing_person.full_name)) = lower(v_clean_name) THEN
                v_person_id := v_existing_person.id;
                v_is_idempotent := true;
                v_is_existing := true;

                -- Obter consentimento recente se houver
                SELECT id INTO v_consent_id
                FROM public.person_contact_consents
                WHERE church_id = p_church_id AND person_id = v_person_id
                ORDER BY created_at DESC LIMIT 1;

                -- Obter próximo passo recente se houver
                SELECT id INTO v_next_step_id
                FROM public.next_steps
                WHERE church_id = p_church_id AND person_id = v_person_id AND status = 'pending'
                ORDER BY created_at DESC LIMIT 1;

                RETURN jsonb_build_object(
                    'success', true,
                    'person_id', v_person_id,
                    'consent_id', v_consent_id,
                    'consent_status', v_clean_consent,
                    'channel_preference', v_clean_channel,
                    'next_step_id', v_next_step_id,
                    'task_created', (v_next_step_id IS NOT NULL),
                    'is_existing_person', true,
                    'is_idempotent', true
                );
            END IF;

            -- Pessoa já existe na igreja: reutiliza o person_id sem duplicar
            v_person_id := v_existing_person.id;
            v_is_existing := true;
        END IF;
    END IF;

    -- 6. Inserir ou atualizar registro de pessoa
    IF v_person_id IS NULL THEN
        INSERT INTO public.people (
            church_id,
            full_name,
            preferred_name,
            email,
            phone,
            city,
            state,
            situation,
            origin,
            metadata,
            created_at,
            updated_at
        ) VALUES (
            p_church_id,
            v_clean_name,
            v_clean_pref_name,
            v_clean_email,
            v_clean_phone,
            trim(p_city),
            trim(p_state),
            'visitor',
            'visitor',
            jsonb_build_object(
                'registered_by', v_executor_id,
                'visit_origin', v_clean_origin,
                'origin_details', trim(p_origin_details)
            ),
            now(),
            now()
        )
        RETURNING id INTO v_person_id;
    ELSE
        -- Se a pessoa já existia e era 'visitor', atualiza dados complementares se fornecidos
        UPDATE public.people
        SET preferred_name = coalesce(v_clean_pref_name, preferred_name),
            city = coalesce(trim(p_city), city),
            state = coalesce(trim(p_state), state),
            updated_at = now()
        WHERE id = v_person_id;
    END IF;

    -- 7. Registrar formalmente o histórico de consentimento auditável
    INSERT INTO public.person_contact_consents (
        church_id,
        person_id,
        purpose,
        status,
        channel_preference,
        visit_origin,
        origin_details,
        granted_at,
        registered_by_auth_user_id,
        notes,
        metadata
    ) VALUES (
        p_church_id,
        v_person_id,
        'welcome_contact',
        v_clean_consent,
        v_clean_channel,
        v_clean_origin,
        trim(p_origin_details),
        now(),
        v_executor_id,
        trim(p_notes),
        jsonb_build_object(
            'has_phone', (v_clean_phone IS NOT NULL),
            'has_email', (v_clean_email IS NOT NULL),
            'ip_or_source', 'web_visitor_registration'
        )
    )
    RETURNING id INTO v_consent_id;

    -- 8. REGRA CRÍTICA P0: Criação condicional de Próximo Passo
    -- Apenas gera tarefa no next_steps se o consentimento for estritamente 'granted'
    -- E a pessoa NÃO for membro pré-existente
    IF v_clean_consent = 'granted' AND (v_existing_person.situation IS NULL OR v_existing_person.situation <> 'member') THEN
        -- Verificar se a pessoa já possui tarefa de primeiro acolhimento pendente
        SELECT id INTO v_existing_step_id
        FROM public.next_steps
        WHERE church_id = p_church_id
          AND person_id = v_person_id
          AND status IN ('pending', 'in_progress')
          AND (origin = 'visitor_welcome' OR title = 'Primeiro Contato com Visitante')
        LIMIT 1;

        IF v_existing_step_id IS NULL THEN
            INSERT INTO public.next_steps (
                church_id,
                person_id,
                title,
                description,
                reason,
                priority,
                origin,
                status,
                visibility,
                due_at,
                created_by_auth_user_id,
                metadata,
                created_at,
                updated_at,
                status_updated_at
            ) VALUES (
                p_church_id,
                v_person_id,
                'Primeiro Contato com Visitante',
                'Acolhimento e boas-vindas do visitante ' || v_clean_name || ' (' || coalesce(trim(p_origin_details), v_clean_origin) || '). Preferência: ' || v_clean_channel,
                'Primeiro contato de acolhimento pastoral autorizado em até 24 horas.',
                'high',
                'visitor_welcome',
                'pending',
                'public',
                now() + interval '24 hours', -- SLA de 24 horas corridas
                v_executor_id,
                jsonb_build_object(
                    'consent_id', v_consent_id,
                    'channel_preference', v_clean_channel,
                    'visit_origin', v_clean_origin,
                    'origin_details', trim(p_origin_details)
                ),
                now(),
                now(),
                now()
            )
            RETURNING id INTO v_next_step_id;
        ELSE
            v_next_step_id := v_existing_step_id;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'person_id', v_person_id,
        'consent_id', v_consent_id,
        'consent_status', v_clean_consent,
        'channel_preference', v_clean_channel,
        'next_step_id', v_next_step_id,
        'task_created', (v_next_step_id IS NOT NULL),
        'is_existing_person', v_is_existing,
        'is_idempotent', false
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PROCEDURE ATÔMICA: revoke_visitor_contact_consent
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_visitor_contact_consent(
    p_church_id UUID,
    p_person_id UUID,
    p_purpose TEXT DEFAULT 'welcome_contact',
    p_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_revoked_count INTEGER := 0;
    v_cancelled_tasks INTEGER := 0;
BEGIN
    -- 1. Resolução segura do executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    -- 2. Validação RBAC estrita na igreja
    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para revogar consentimento nesta igreja.' USING ERRCODE = 'MC403';
    END IF;

    -- 3. Revogar consentimentos ativos concedidos anteriormente para esta finalidade
    UPDATE public.person_contact_consents
    SET status = 'revoked',
        revoked_at = now(),
        revoked_by_auth_user_id = v_executor_id,
        notes = coalesce(notes || ' | Revogado: ' || trim(p_notes), trim(p_notes)),
        updated_at = now()
    WHERE church_id = p_church_id
      AND person_id = p_person_id
      AND purpose = coalesce(p_purpose, 'welcome_contact')
      AND status = 'granted';

    GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

    -- Se não havia consentimento 'granted', registra consentimento explícito 'revoked' para histórico
    IF v_revoked_count = 0 THEN
        INSERT INTO public.person_contact_consents (
            church_id,
            person_id,
            purpose,
            status,
            channel_preference,
            visit_origin,
            revoked_at,
            registered_by_auth_user_id,
            revoked_by_auth_user_id,
            notes
        ) VALUES (
            p_church_id,
            p_person_id,
            coalesce(p_purpose, 'welcome_contact'),
            'revoked',
            'none',
            'other',
            now(),
            v_executor_id,
            v_executor_id,
            coalesce('Revogação direta: ' || trim(p_notes), 'Consentimento revogado pelo titular.')
        );
        v_revoked_count := 1;
    END IF;

    -- 4. Cancelar tarefas de contato pendentes dependentes da autorização revogada
    UPDATE public.next_steps
    SET status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = 'Consentimento de contato revogado pelo titular/visitante.',
        cancelled_by_auth_user_id = v_executor_id,
        status_updated_at = now()
    WHERE church_id = p_church_id
      AND person_id = p_person_id
      AND status IN ('pending', 'in_progress')
      AND (
        origin = 'visitor_welcome'
        OR title = 'Primeiro Contato com Visitante'
        OR (metadata->>'consent_id') IS NOT NULL
      );

    GET DIAGNOSTICS v_cancelled_tasks = ROW_COUNT;

    RETURN jsonb_build_object(
        'success', true,
        'person_id', p_person_id,
        'revoked_count', v_revoked_count,
        'cancelled_tasks_count', v_cancelled_tasks
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. PRIVILÉGIOS E PERMISSÕES (EXECUTE MÍNIMO)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) TO authenticated, service_role;

-- ==============================================================================
-- ===== [25/36] supabase/proposed_migrations/202611130002_fix_visitor_next_steps_origin_and_visibility.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO CORRETIVA: 202611130002_fix_visitor_next_steps_origin_and_visibility.sql
-- PACOTE 75.74.1 — CORREÇÃO P0: ALINHAMENTO DE CONSTRAINTS EM NEXT_STEPS
-- Objetivo:
--   1. Corrigir os valores inseridos pela RPC register_visitor_with_consent na
--      tabela public.next_steps:
--      - origin: 'module' (canônico, aceito por next_steps_origin_check)
--      - visibility: 'pastoral' (canônico, aceito por next_steps_visibility_check)
--   2. Preservar estritamente as constraints existentes sem enfraquecer o schema.
--   3. Atualizar a procedure revoke_visitor_contact_consent para compatibilidade.
--   4. Manter SECURITY DEFINER, search_path seguro e privilégios mínimos.
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. ATUALIZAÇÃO DA PROCEDURE: register_visitor_with_consent
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_visitor_with_consent(
    p_church_id UUID,
    p_full_name TEXT,
    p_preferred_name TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_city TEXT DEFAULT NULL,
    p_state TEXT DEFAULT NULL,
    p_consent_status TEXT DEFAULT 'denied',
    p_channel_preference TEXT DEFAULT 'whatsapp',
    p_visit_origin TEXT DEFAULT 'sunday_service',
    p_origin_details TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_clean_name TEXT;
    v_clean_pref_name TEXT;
    v_clean_phone TEXT := NULL;
    v_clean_email TEXT := NULL;
    v_clean_consent TEXT;
    v_clean_channel TEXT;
    v_clean_origin TEXT;
    v_existing_person RECORD;
    v_person_id UUID;
    v_consent_id UUID;
    v_next_step_id UUID := NULL;
    v_is_existing BOOLEAN := false;
    v_is_idempotent BOOLEAN := false;
    v_existing_step_id UUID;
BEGIN
    -- 1. Validações de entrada
    IF p_church_id IS NULL THEN
        RAISE EXCEPTION 'O identificador da igreja é obrigatório.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_name := trim(p_full_name);
    IF v_clean_name IS NULL OR length(v_clean_name) < 2 OR length(v_clean_name) > 150 THEN
        RAISE EXCEPTION 'O nome completo do visitante deve ter entre 2 e 150 caracteres.' USING ERRCODE = 'MC400';
    END IF;

    IF p_preferred_name IS NOT NULL AND trim(p_preferred_name) <> '' THEN
        v_clean_pref_name := trim(p_preferred_name);
        IF length(v_clean_pref_name) > 100 THEN
            RAISE EXCEPTION 'O nome preferido não pode exceder 100 caracteres.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    IF p_phone IS NOT NULL AND trim(p_phone) <> '' THEN
        v_clean_phone := trim(p_phone);
        IF length(v_clean_phone) > 30 THEN
            RAISE EXCEPTION 'O telefone não pode exceder 30 caracteres.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    IF p_email IS NOT NULL AND trim(p_email) <> '' THEN
        v_clean_email := lower(trim(p_email));
        IF length(v_clean_email) > 255 OR v_clean_email !~ '^[a-zA-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$' THEN
            RAISE EXCEPTION 'Formato de e-mail inválido.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    -- Normalização de status de consentimento: Ausência de consentimento = 'denied'
    v_clean_consent := coalesce(lower(trim(p_consent_status)), 'denied');
    IF v_clean_consent NOT IN ('granted', 'denied') THEN
        RAISE EXCEPTION 'Status de consentimento inválido: deve ser "granted" ou "denied".' USING ERRCODE = 'MC400';
    END IF;

    -- Se consentimento for concedido ('granted'), exige ao menos um meio de contato
    IF v_clean_consent = 'granted' AND v_clean_phone IS NULL AND v_clean_email IS NULL THEN
        RAISE EXCEPTION 'Para autorizar contato de acolhimento, informe ao menos um telefone ou e-mail.' USING ERRCODE = 'MC400';
    END IF;

    -- Normalização de canal preferencial
    v_clean_channel := coalesce(lower(trim(p_channel_preference)), 'whatsapp');
    IF v_clean_channel NOT IN ('whatsapp', 'phone_call', 'email', 'none') THEN
        v_clean_channel := 'whatsapp';
    END IF;

    -- Se não autorizou contato, o canal é automaticamente 'none'
    IF v_clean_consent = 'denied' THEN
        v_clean_channel := 'none';
    END IF;

    -- Normalização de origem da visita
    v_clean_origin := coalesce(lower(trim(p_visit_origin)), 'sunday_service');
    IF v_clean_origin NOT IN ('sunday_service', 'weekday_service', 'life_group', 'event', 'referral', 'other') THEN
        v_clean_origin := 'sunday_service';
    END IF;

    -- 2. Resolução segura do executor (anti-spoofing)
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    -- 3. Validação RBAC estrita na igreja
    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para cadastrar visitantes nesta igreja.' USING ERRCODE = 'MC403';
    END IF;

    -- 4. Locks transacionais contra concorrência por e-mail, telefone ou nome
    IF v_clean_email IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_email:' || p_church_id::text || ':' || v_clean_email));
    ELSIF v_clean_phone IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_phone:' || p_church_id::text || ':' || v_clean_phone));
    ELSE
        PERFORM pg_advisory_xact_lock(hashtext('church_name:' || p_church_id::text || ':' || lower(v_clean_name)));
    END IF;

    -- 5. Checagem de pessoa já existente e idempotência contra duplo clique recente (60s)
    IF v_clean_email IS NOT NULL OR v_clean_phone IS NOT NULL THEN
        SELECT p.id, p.full_name, p.situation, p.created_at
        INTO v_existing_person
        FROM public.people p
        WHERE p.church_id = p_church_id
          AND (
            (v_clean_email IS NOT NULL AND (lower(p.email) = v_clean_email OR p.email_normalized = public.normalize_identity_email(v_clean_email)))
            OR
            (v_clean_phone IS NOT NULL AND (p.phone = v_clean_phone OR p.phone_normalized = public.normalize_identity_phone(v_clean_phone)))
          )
        ORDER BY p.created_at DESC
        LIMIT 1;

        IF v_existing_person.id IS NOT NULL THEN
            -- Se criada nos últimos 60 segundos com o mesmo nome, trata como idempotente (duplo clique)
            IF v_existing_person.created_at > (now() - interval '60 seconds')
               AND lower(trim(v_existing_person.full_name)) = lower(v_clean_name) THEN
                v_person_id := v_existing_person.id;
                v_is_idempotent := true;
                v_is_existing := true;

                -- Obter consentimento recente se houver
                SELECT id INTO v_consent_id
                FROM public.person_contact_consents
                WHERE church_id = p_church_id AND person_id = v_person_id
                ORDER BY created_at DESC LIMIT 1;

                -- Obter próximo passo recente se houver
                SELECT id INTO v_next_step_id
                FROM public.next_steps
                WHERE church_id = p_church_id AND person_id = v_person_id AND status = 'pending'
                ORDER BY created_at DESC LIMIT 1;

                RETURN jsonb_build_object(
                    'success', true,
                    'person_id', v_person_id,
                    'consent_id', v_consent_id,
                    'consent_status', v_clean_consent,
                    'channel_preference', v_clean_channel,
                    'next_step_id', v_next_step_id,
                    'task_created', (v_next_step_id IS NOT NULL),
                    'is_existing_person', true,
                    'is_idempotent', true
                );
            END IF;

            -- Pessoa já existe na igreja: reutiliza o person_id sem duplicar
            v_person_id := v_existing_person.id;
            v_is_existing := true;
        END IF;
    END IF;

    -- 6. Inserir ou atualizar registro de pessoa
    IF v_person_id IS NULL THEN
        INSERT INTO public.people (
            church_id,
            full_name,
            preferred_name,
            email,
            phone,
            city,
            state,
            situation,
            origin,
            metadata,
            created_at,
            updated_at
        ) VALUES (
            p_church_id,
            v_clean_name,
            v_clean_pref_name,
            v_clean_email,
            v_clean_phone,
            trim(p_city),
            trim(p_state),
            'visitor',
            'visitor',
            jsonb_build_object(
                'registered_by', v_executor_id,
                'visit_origin', v_clean_origin,
                'origin_details', trim(p_origin_details)
            ),
            now(),
            now()
        )
        RETURNING id INTO v_person_id;
    ELSE
        -- Se a pessoa já existia e era 'visitor', atualiza dados complementares se fornecidos
        UPDATE public.people
        SET preferred_name = coalesce(v_clean_pref_name, preferred_name),
            city = coalesce(trim(p_city), city),
            state = coalesce(trim(p_state), state),
            updated_at = now()
        WHERE id = v_person_id;
    END IF;

    -- 7. Registrar formalmente o histórico de consentimento auditável
    INSERT INTO public.person_contact_consents (
        church_id,
        person_id,
        purpose,
        status,
        channel_preference,
        visit_origin,
        origin_details,
        granted_at,
        registered_by_auth_user_id,
        notes,
        metadata
    ) VALUES (
        p_church_id,
        v_person_id,
        'welcome_contact',
        v_clean_consent,
        v_clean_channel,
        v_clean_origin,
        trim(p_origin_details),
        now(),
        v_executor_id,
        trim(p_notes),
        jsonb_build_object(
            'has_phone', (v_clean_phone IS NOT NULL),
            'has_email', (v_clean_email IS NOT NULL),
            'ip_or_source', 'web_visitor_registration'
        )
    )
    RETURNING id INTO v_consent_id;

    -- 8. REGRA CRÍTICA P0: Criação condicional de Próximo Passo
    -- Apenas gera tarefa no next_steps se o consentimento for estritamente 'granted'
    -- E a pessoa NÃO for membro pré-existente
    IF v_clean_consent = 'granted' AND (v_existing_person.situation IS NULL OR v_existing_person.situation <> 'member') THEN
        -- Verificar se a pessoa já possui tarefa de primeiro acolhimento pendente
        SELECT id INTO v_existing_step_id
        FROM public.next_steps
        WHERE church_id = p_church_id
          AND person_id = v_person_id
          AND status IN ('pending', 'in_progress')
          AND (
            title = 'Primeiro Contato com Visitante'
            OR (origin = 'module' AND (metadata->>'module') = 'visitors')
            OR (origin = 'visitor_welcome')
          )
        LIMIT 1;

        IF v_existing_step_id IS NULL THEN
            -- Inserção 100% aderente às constraints de next_steps:
            -- origin = 'module' (aceito por next_steps_origin_check)
            -- visibility = 'pastoral' (aceito por next_steps_visibility_check)
            -- priority = 'high' (aceito por next_steps_priority_check)
            -- status = 'pending' (aceito por next_steps_status_check)
            INSERT INTO public.next_steps (
                church_id,
                person_id,
                title,
                description,
                reason,
                priority,
                origin,
                status,
                visibility,
                due_at,
                created_by_auth_user_id,
                metadata,
                created_at,
                updated_at,
                status_updated_at
            ) VALUES (
                p_church_id,
                v_person_id,
                'Primeiro Contato com Visitante',
                'Acolhimento e boas-vindas do visitante ' || v_clean_name || ' (' || coalesce(trim(p_origin_details), v_clean_origin) || '). Preferência: ' || v_clean_channel,
                'Primeiro contato de acolhimento pastoral autorizado em até 24 horas.',
                'high',
                'module',
                'pending',
                'pastoral',
                now() + interval '24 hours', -- SLA de 24 horas corridas
                v_executor_id,
                jsonb_build_object(
                    'source', 'visitor_reception',
                    'module', 'visitors',
                    'consent_id', v_consent_id,
                    'channel_preference', v_clean_channel,
                    'visit_origin', v_clean_origin,
                    'origin_details', trim(p_origin_details)
                ),
                now(),
                now(),
                now()
            )
            RETURNING id INTO v_next_step_id;
        ELSE
            v_next_step_id := v_existing_step_id;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'person_id', v_person_id,
        'consent_id', v_consent_id,
        'consent_status', v_clean_consent,
        'channel_preference', v_clean_channel,
        'next_step_id', v_next_step_id,
        'task_created', (v_next_step_id IS NOT NULL),
        'is_existing_person', v_is_existing,
        'is_idempotent', false
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. ATUALIZAÇÃO DA PROCEDURE: revoke_visitor_contact_consent
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_visitor_contact_consent(
    p_church_id UUID,
    p_person_id UUID,
    p_purpose TEXT DEFAULT 'welcome_contact',
    p_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_revoked_count INTEGER := 0;
    v_cancelled_tasks INTEGER := 0;
BEGIN
    -- 1. Resolução segura do executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    -- 2. Validação RBAC estrita na igreja
    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para revogar consentimento nesta igreja.' USING ERRCODE = 'MC403';
    END IF;

    -- 3. Revogar consentimentos ativos concedidos anteriormente para esta finalidade
    UPDATE public.person_contact_consents
    SET status = 'revoked',
        revoked_at = now(),
        revoked_by_auth_user_id = v_executor_id,
        notes = coalesce(notes || ' | Revogado: ' || trim(p_notes), trim(p_notes)),
        updated_at = now()
    WHERE church_id = p_church_id
      AND person_id = p_person_id
      AND purpose = coalesce(p_purpose, 'welcome_contact')
      AND status = 'granted';

    GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

    -- Se não havia consentimento 'granted', registra consentimento explícito 'revoked' para histórico
    IF v_revoked_count = 0 THEN
        INSERT INTO public.person_contact_consents (
            church_id,
            person_id,
            purpose,
            status,
            channel_preference,
            visit_origin,
            revoked_at,
            registered_by_auth_user_id,
            revoked_by_auth_user_id,
            notes
        ) VALUES (
            p_church_id,
            p_person_id,
            coalesce(p_purpose, 'welcome_contact'),
            'revoked',
            'none',
            'other',
            now(),
            v_executor_id,
            v_executor_id,
            coalesce('Revogação direta: ' || trim(p_notes), 'Consentimento revogado pelo titular.')
        );
        v_revoked_count := 1;
    END IF;

    -- 4. Cancelar tarefas de contato pendentes dependentes da autorização revogada
    UPDATE public.next_steps
    SET status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = 'Consentimento de contato revogado pelo titular/visitante.',
        cancelled_by_auth_user_id = v_executor_id,
        status_updated_at = now()
    WHERE church_id = p_church_id
      AND person_id = p_person_id
      AND status IN ('pending', 'in_progress')
      AND (
        title = 'Primeiro Contato com Visitante'
        OR (metadata->>'consent_id') IS NOT NULL
        OR (origin = 'module' AND (metadata->>'module') = 'visitors')
        OR (origin = 'visitor_welcome')
      );

    GET DIAGNOSTICS v_cancelled_tasks = ROW_COUNT;

    RETURN jsonb_build_object(
        'success', true,
        'person_id', p_person_id,
        'revoked_count', v_revoked_count,
        'cancelled_tasks_count', v_cancelled_tasks
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. PRIVILÉGIOS E PERMISSÕES (EXECUTE MÍNIMO)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
) TO authenticated, service_role;

-- ==============================================================================
-- ===== [26/36] supabase/proposed_migrations/202611210001_welcome_contact_attempts_and_sla.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO: 202611210001_welcome_contact_attempts_and_sla.sql
-- PACOTE 75.74.2 — SLA 24H, REGISTRO DE TENTATIVAS, ALERTAS E ESCALONAMENTO
-- Objetivo:
--   1. Criar a tabela public.welcome_contact_attempts com RLS por church_id.
--   2. Criar RPC SECURITY DEFINER register_welcome_contact_attempt(...) validando
--      consentimento 'granted', registrando histórico e atualizando next_steps.
--   3. Criar RPC SECURITY DEFINER escalate_welcome_next_step(...) para atribuir
--      ou escalar tarefas vencidas/sem responsável preservando histórico em metadata.
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. TABELA DE HISTÓRICO DE TENTATIVAS DE CONTATO DE ACOLHIMENTO
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.welcome_contact_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    next_step_id UUID REFERENCES public.next_steps(id) ON DELETE SET NULL,
    responsible_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    attempted_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    channel TEXT NOT NULL,
    outcome TEXT NOT NULL,
    next_action TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT welcome_contact_attempts_channel_check
        CHECK (channel IN ('whatsapp', 'phone_call', 'email', 'in_person')),
    CONSTRAINT welcome_contact_attempts_outcome_check
        CHECK (outcome IN (
            'contacted',
            'no_answer',
            'message_sent',
            'wrong_phone',
            'opted_out',
            'needs_callback',
            'pastoral_referral'
        ))
);

CREATE INDEX IF NOT EXISTS idx_welcome_contact_attempts_person
    ON public.welcome_contact_attempts (church_id, person_id, attempted_at DESC);

CREATE INDEX IF NOT EXISTS idx_welcome_contact_attempts_step
    ON public.welcome_contact_attempts (church_id, next_step_id, attempted_at DESC);

ALTER TABLE public.welcome_contact_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS welcome_contact_attempts_select_policy ON public.welcome_contact_attempts;
CREATE POLICY welcome_contact_attempts_select_policy ON public.welcome_contact_attempts
    FOR SELECT
    TO authenticated
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer')
        )
    );

DROP POLICY IF EXISTS welcome_contact_attempts_insert_policy ON public.welcome_contact_attempts;
CREATE POLICY welcome_contact_attempts_insert_policy ON public.welcome_contact_attempts
    FOR INSERT
    TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer')
        )
    );

-- -----------------------------------------------------------------------------
-- 2. RPC ATÔMICA: register_welcome_contact_attempt
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_welcome_contact_attempt(
    p_church_id UUID,
    p_person_id UUID,
    p_next_step_id UUID DEFAULT NULL,
    p_channel TEXT DEFAULT 'whatsapp',
    p_outcome TEXT DEFAULT 'contacted',
    p_next_action TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_clean_channel TEXT;
    v_clean_outcome TEXT;
    v_clean_next_action TEXT;
    v_clean_notes TEXT;
    v_consent_status TEXT;
    v_target_step_id UUID;
    v_step_responsible_id UUID;
    v_step_status TEXT;
    v_step_metadata JSONB;
    v_attempt_id UUID;
    v_attempts_count INTEGER;
    v_new_step_status TEXT;
    v_cancelled_count INTEGER := 0;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Identificador da igreja e da pessoa são obrigatórios.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_channel := lower(trim(coalesce(p_channel, '')));
    IF v_clean_channel NOT IN ('whatsapp', 'phone_call', 'email', 'in_person') THEN
        RAISE EXCEPTION 'Canal de contato inválido.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_outcome := lower(trim(coalesce(p_outcome, '')));
    IF v_clean_outcome NOT IN (
        'contacted',
        'no_answer',
        'message_sent',
        'wrong_phone',
        'opted_out',
        'needs_callback',
        'pastoral_referral'
    ) THEN
        RAISE EXCEPTION 'Resultado da tentativa inválido.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_next_action := nullif(trim(coalesce(p_next_action, '')), '');
    v_clean_notes := nullif(trim(coalesce(p_notes, '')), '');

    -- Resolução segura do executor
    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    -- Validação RBAC estrita
    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para registrar tentativa de acolhimento.' USING ERRCODE = 'MC403';
    END IF;

    -- Validar pessoa pertence à igreja
    IF NOT EXISTS (
        SELECT 1
        FROM public.people p
        WHERE p.id = p_person_id
          AND p.church_id = p_church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Pessoa não encontrada ou arquivada nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    -- Validar consentimento LGPD estrito para welcome_contact
    SELECT pcc.status INTO v_consent_status
    FROM public.person_contact_consents pcc
    WHERE pcc.church_id = p_church_id
      AND pcc.person_id = p_person_id
      AND pcc.purpose = 'welcome_contact'
    ORDER BY pcc.created_at DESC
    LIMIT 1;

    IF v_consent_status IS DISTINCT FROM 'granted' THEN
        RAISE EXCEPTION 'Contato bloqueado: esta pessoa não possui consentimento ativo (granted) para acolhimento.' USING ERRCODE = 'MC403';
    END IF;

    -- Localizar next_step vinculado
    IF p_next_step_id IS NOT NULL THEN
        SELECT ns.id, ns.responsible_person_id, ns.status, ns.metadata
        INTO v_target_step_id, v_step_responsible_id, v_step_status, v_step_metadata
        FROM public.next_steps ns
        WHERE ns.id = p_next_step_id
          AND ns.church_id = p_church_id
          AND ns.person_id = p_person_id
        FOR UPDATE;

        IF v_target_step_id IS NULL THEN
            RAISE EXCEPTION 'Tarefa de acolhimento informada não encontrada para esta pessoa.' USING ERRCODE = 'MC404';
        END IF;
    ELSE
        SELECT ns.id, ns.responsible_person_id, ns.status, ns.metadata
        INTO v_target_step_id, v_step_responsible_id, v_step_status, v_step_metadata
        FROM public.next_steps ns
        WHERE ns.church_id = p_church_id
          AND ns.person_id = p_person_id
          AND ns.status IN ('pending', 'in_progress')
          AND (
            ns.title = 'Primeiro Contato com Visitante'
            OR (ns.origin = 'module' AND (ns.metadata->>'module') = 'visitors')
          )
        ORDER BY ns.created_at DESC
        LIMIT 1
        FOR UPDATE;
    END IF;

    -- Inserir tentativa preservando histórico completo
    INSERT INTO public.welcome_contact_attempts (
        church_id,
        person_id,
        next_step_id,
        responsible_person_id,
        attempted_by_user_id,
        attempted_at,
        channel,
        outcome,
        next_action,
        notes
    ) VALUES (
        p_church_id,
        p_person_id,
        v_target_step_id,
        v_step_responsible_id,
        v_executor_id,
        now(),
        v_clean_channel,
        v_clean_outcome,
        v_clean_next_action,
        v_clean_notes
    )
    RETURNING id INTO v_attempt_id;

    v_new_step_status := coalesce(v_step_status, 'pending');

    IF v_clean_outcome = 'contacted' AND v_target_step_id IS NOT NULL THEN
        v_attempts_count := coalesce((v_step_metadata->>'attempts_count')::int, 0) + 1;
        v_new_step_status := 'completed';

        UPDATE public.next_steps
        SET status = 'completed',
            completed_at = now(),
            completed_by_auth_user_id = v_executor_id,
            completion_notes = coalesce(v_clean_notes, 'Primeiro contato de acolhimento realizado.'),
            status_updated_at = now(),
            updated_at = now(),
            updated_by_auth_user_id = v_executor_id,
            metadata = coalesce(v_step_metadata, '{}'::jsonb) || jsonb_build_object(
                'last_attempt_id', v_attempt_id,
                'last_attempt_at', now(),
                'last_attempt_channel', v_clean_channel,
                'last_attempt_outcome', v_clean_outcome,
                'last_attempt_next_action', v_clean_next_action,
                'attempts_count', v_attempts_count
            )
        WHERE id = v_target_step_id;

    ELSIF v_clean_outcome = 'opted_out' THEN
        v_new_step_status := 'cancelled';

        UPDATE public.person_contact_consents
        SET status = 'revoked',
            revoked_at = now(),
            revoked_by_auth_user_id = v_executor_id,
            notes = coalesce(notes || ' | ', '') || coalesce('Opt-out na tentativa de contato: ' || v_clean_notes, 'Opt-out informado durante tentativa de acolhimento.'),
            updated_at = now()
        WHERE church_id = p_church_id
          AND person_id = p_person_id
          AND purpose = 'welcome_contact'
          AND status = 'granted';

        UPDATE public.next_steps
        SET status = 'cancelled',
            cancelled_at = now(),
            cancellation_reason = 'Visitante optou por não receber novos contatos (opted_out).',
            cancelled_by_auth_user_id = v_executor_id,
            status_updated_at = now(),
            updated_at = now(),
            updated_by_auth_user_id = v_executor_id,
            metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
                'last_attempt_id', v_attempt_id,
                'last_attempt_at', now(),
                'last_attempt_channel', v_clean_channel,
                'last_attempt_outcome', v_clean_outcome
            )
        WHERE church_id = p_church_id
          AND person_id = p_person_id
          AND status IN ('pending', 'in_progress')
          AND (
            id = v_target_step_id
            OR title = 'Primeiro Contato com Visitante'
            OR (metadata->>'consent_id') IS NOT NULL
            OR (origin = 'module' AND (metadata->>'module') = 'visitors')
          );

        GET DIAGNOSTICS v_cancelled_count = ROW_COUNT;

    ELSIF v_target_step_id IS NOT NULL THEN
        v_attempts_count := coalesce((v_step_metadata->>'attempts_count')::int, 0) + 1;
        v_new_step_status := CASE WHEN v_step_status = 'pending' THEN 'in_progress' ELSE v_step_status END;

        UPDATE public.next_steps
        SET status = v_new_step_status,
            started_at = coalesce(started_at, now()),
            started_by_auth_user_id = coalesce(started_by_auth_user_id, v_executor_id),
            priority = CASE WHEN v_clean_outcome = 'pastoral_referral' THEN 'urgent' ELSE priority END,
            status_updated_at = now(),
            updated_at = now(),
            updated_by_auth_user_id = v_executor_id,
            metadata = coalesce(v_step_metadata, '{}'::jsonb) || jsonb_build_object(
                'last_attempt_id', v_attempt_id,
                'last_attempt_at', now(),
                'last_attempt_channel', v_clean_channel,
                'last_attempt_outcome', v_clean_outcome,
                'last_attempt_next_action', v_clean_next_action,
                'attempts_count', v_attempts_count
            )
        WHERE id = v_target_step_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'attempt_id', v_attempt_id,
        'next_step_id', v_target_step_id,
        'next_step_status', v_new_step_status,
        'outcome', v_clean_outcome,
        'consent_revoked', (v_clean_outcome = 'opted_out'),
        'cancelled_tasks_count', v_cancelled_count
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC ATÔMICA: escalate_welcome_next_step
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.escalate_welcome_next_step(
    p_church_id UUID,
    p_next_step_id UUID,
    p_new_responsible_person_id UUID,
    p_reason TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_step RECORD;
    v_responsible_name TEXT;
    v_was_overdue BOOLEAN;
    v_escalation_entry JSONB;
    v_prev_history JSONB;
    v_clean_reason TEXT;
BEGIN
    IF p_church_id IS NULL OR p_next_step_id IS NULL OR p_new_responsible_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja, tarefa e novo responsável são obrigatórios.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Escalonamento operacional de SLA / atribuição.');

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: apenas liderança/pastores podem atribuir ou escalar tarefas.' USING ERRCODE = 'MC403';
    END IF;

    SELECT ns.id, ns.person_id, ns.responsible_person_id, ns.due_at, ns.status, ns.priority, ns.metadata
    INTO v_step
    FROM public.next_steps ns
    WHERE ns.id = p_next_step_id
      AND ns.church_id = p_church_id
      AND ns.status IN ('pending', 'in_progress')
    FOR UPDATE;

    IF v_step.id IS NULL THEN
        RAISE EXCEPTION 'Tarefa ativa não encontrada nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    -- Validar que o novo responsável é membro interno ativo elegível (compatível com trigger de next_steps)
    SELECT p.full_name INTO v_responsible_name
    FROM public.church_memberships cm
    JOIN public.people p ON p.id = cm.person_id
    WHERE cm.church_id = p_church_id
      AND cm.person_id = p_new_responsible_person_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
      AND p.church_id = p_church_id
      AND p.situation <> 'archived'
    LIMIT 1;

    IF v_responsible_name IS NULL THEN
        RAISE EXCEPTION 'O responsável selecionado não é um usuário interno ativo elegível nesta igreja.' USING ERRCODE = 'MC400';
    END IF;

    v_was_overdue := (v_step.due_at IS NOT NULL AND v_step.due_at < now());
    v_prev_history := coalesce(v_step.metadata->'escalation_history', '[]'::jsonb);
    IF jsonb_typeof(v_prev_history) <> 'array' THEN
        v_prev_history := '[]'::jsonb;
    END IF;

    v_escalation_entry := jsonb_build_object(
        'escalated_at', now(),
        'escalated_by_auth_user_id', v_executor_id,
        'previous_responsible_person_id', v_step.responsible_person_id,
        'new_responsible_person_id', p_new_responsible_person_id,
        'new_responsible_name', v_responsible_name,
        'was_overdue', v_was_overdue,
        'reason', v_clean_reason
    );

    UPDATE public.next_steps
    SET responsible_person_id = p_new_responsible_person_id,
        priority = CASE WHEN v_was_overdue THEN 'urgent' ELSE priority END,
        updated_at = now(),
        updated_by_auth_user_id = v_executor_id,
        metadata = coalesce(v_step.metadata, '{}'::jsonb) || jsonb_build_object(
            'last_escalated_at', now(),
            'last_escalated_to', p_new_responsible_person_id,
            'last_escalation_reason', v_clean_reason,
            'escalation_history', v_prev_history || jsonb_build_array(v_escalation_entry)
        )
    WHERE id = v_step.id;

    RETURN jsonb_build_object(
        'success', true,
        'next_step_id', v_step.id,
        'person_id', v_step.person_id,
        'previous_responsible_person_id', v_step.responsible_person_id,
        'new_responsible_person_id', p_new_responsible_person_id,
        'new_responsible_name', v_responsible_name,
        'was_overdue', v_was_overdue
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PRIVILÉGIOS MÍNIMOS (SEM ANON)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.register_welcome_contact_attempt(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.register_welcome_contact_attempt(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_welcome_contact_attempt(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.escalate_welcome_next_step(
    UUID, UUID, UUID, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.escalate_welcome_next_step(
    UUID, UUID, UUID, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.escalate_welcome_next_step(
    UUID, UUID, UUID, TEXT, UUID
) TO authenticated, service_role;

-- ==============================================================================
-- ===== [27/36] supabase/proposed_migrations/202611210002_caregiver_profiles_and_assignments.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO: 202611210002_caregiver_profiles_and_assignments.sql
-- PACOTE 75.74.3 — CUIDADOR DE REFERÊNCIA (APROVAÇÃO, VÍNCULO RESTRITO E PAINEL)
-- Objetivo:
--   1. Criar public.caregiver_profiles e public.person_caregiver_assignments
--      com RLS estrito por church_id e isolamento de sigilo pastoral.
--   2. Garantir no máximo 1 vínculo 'active' por (church_id, person_id),
--      preservando histórico de substituições ('transferred' / 'ended').
--   3. Criar RPCs SECURITY DEFINER para aprovar/gerir cuidadores, designar
--      cuidador aprovado (sem tocar em people.primary_leader_id) e solicitar
--      encaminhamento pastoral ao supervisor/pastor.
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. PERFIS DE CUIDADORES DE REFERÊNCIA
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.caregiver_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    approved_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    supervisor_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    training_notes TEXT,
    max_care_load INTEGER NOT NULL DEFAULT 5,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT caregiver_profiles_status_check
        CHECK (status IN ('pending', 'approved', 'suspended', 'revoked')),
    CONSTRAINT caregiver_profiles_max_load_check
        CHECK (max_care_load >= 1 AND max_care_load <= 50),
    CONSTRAINT uq_caregiver_profiles_church_person
        UNIQUE (church_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_caregiver_profiles_church_status
    ON public.caregiver_profiles (church_id, status);

ALTER TABLE public.caregiver_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS caregiver_profiles_select_policy ON public.caregiver_profiles;
CREATE POLICY caregiver_profiles_select_policy ON public.caregiver_profiles
    FOR SELECT
    TO authenticated
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND (
                cm.role IN ('owner', 'administrator', 'pastor', 'leader')
                OR cm.person_id = caregiver_profiles.person_id
              )
        )
    );

DROP POLICY IF EXISTS caregiver_profiles_insert_policy ON public.caregiver_profiles;
CREATE POLICY caregiver_profiles_insert_policy ON public.caregiver_profiles
    FOR INSERT
    TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS caregiver_profiles_update_policy ON public.caregiver_profiles;
CREATE POLICY caregiver_profiles_update_policy ON public.caregiver_profiles
    FOR UPDATE
    TO authenticated
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

-- -----------------------------------------------------------------------------
-- 2. VÍNCULOS DE PESSOAS COM CUIDADOR DE REFERÊNCIA
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.person_caregiver_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    caregiver_profile_id UUID NOT NULL REFERENCES public.caregiver_profiles(id) ON DELETE RESTRICT,
    supervisor_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ,
    handoff_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT person_caregiver_assignments_status_check
        CHECK (status IN ('active', 'transferred', 'ended')),
    CONSTRAINT person_caregiver_assignments_period_check
        CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- No máximo 1 vínculo ativo por pessoa na igreja
CREATE UNIQUE INDEX IF NOT EXISTS uq_person_caregiver_active_assignment
    ON public.person_caregiver_assignments (church_id, person_id)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_person_caregiver_assignments_caregiver
    ON public.person_caregiver_assignments (church_id, caregiver_profile_id, status);

ALTER TABLE public.person_caregiver_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS person_caregiver_assignments_select_policy ON public.person_caregiver_assignments;
CREATE POLICY person_caregiver_assignments_select_policy ON public.person_caregiver_assignments
    FOR SELECT
    TO authenticated
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
        OR (
            status = 'active'
            AND EXISTS (
                SELECT 1
                FROM public.caregiver_profiles cp
                JOIN public.church_memberships cm
                  ON cm.church_id = cp.church_id
                 AND cm.person_id = cp.person_id
                WHERE cp.id = person_caregiver_assignments.caregiver_profile_id
                  AND cp.church_id = person_caregiver_assignments.church_id
                  AND cp.status = 'approved'
                  AND cm.auth_user_id = auth.uid()
                  AND cm.status = 'active'
                  AND cm.accepted_at IS NOT NULL
            )
        )
    );

DROP POLICY IF EXISTS person_caregiver_assignments_insert_policy ON public.person_caregiver_assignments;
CREATE POLICY person_caregiver_assignments_insert_policy ON public.person_caregiver_assignments
    FOR INSERT
    TO authenticated
    WITH CHECK (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS person_caregiver_assignments_update_policy ON public.person_caregiver_assignments;
CREATE POLICY person_caregiver_assignments_update_policy ON public.person_caregiver_assignments
    FOR UPDATE
    TO authenticated
    USING (
        church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

-- -----------------------------------------------------------------------------
-- 3. RPC ATÔMICA: upsert_caregiver_profile
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_caregiver_profile(
    p_church_id UUID,
    p_person_id UUID,
    p_status TEXT DEFAULT 'approved',
    p_supervisor_person_id UUID DEFAULT NULL,
    p_training_notes TEXT DEFAULT NULL,
    p_max_care_load INTEGER DEFAULT 5,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_clean_status TEXT;
    v_profile_id UUID;
    v_load INTEGER;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja e pessoa são obrigatórias.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_status := lower(trim(coalesce(p_status, 'approved')));
    IF v_clean_status NOT IN ('pending', 'approved', 'suspended', 'revoked') THEN
        RAISE EXCEPTION 'Status de cuidador inválido.' USING ERRCODE = 'MC400';
    END IF;

    v_load := coalesce(p_max_care_load, 5);
    IF v_load < 1 OR v_load > 50 THEN
        RAISE EXCEPTION 'Carga máxima deve estar entre 1 e 50 pessoas.' USING ERRCODE = 'MC400';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND coalesce(c.status, 'active') NOT IN ('suspended', 'inactive', 'archived')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: apenas liderança/pastores podem gerir cuidadores.' USING ERRCODE = 'MC403';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = p_person_id AND p.church_id = p_church_id AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Pessoa selecionada não pertence à igreja ou está arquivada.' USING ERRCODE = 'MC404';
    END IF;

    IF p_supervisor_person_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.people s
        WHERE s.id = p_supervisor_person_id AND s.church_id = p_church_id AND s.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Supervisor informado não pertence à mesma igreja.' USING ERRCODE = 'MC400';
    END IF;

    INSERT INTO public.caregiver_profiles (
        church_id,
        person_id,
        status,
        approved_by_user_id,
        approved_at,
        supervisor_person_id,
        training_notes,
        max_care_load,
        updated_at
    ) VALUES (
        p_church_id,
        p_person_id,
        v_clean_status,
        CASE WHEN v_clean_status = 'approved' THEN v_executor_id ELSE NULL END,
        CASE WHEN v_clean_status = 'approved' THEN now() ELSE NULL END,
        p_supervisor_person_id,
        nullif(trim(coalesce(p_training_notes, '')), ''),
        v_load,
        now()
    )
    ON CONFLICT (church_id, person_id) DO UPDATE SET
        status = EXCLUDED.status,
        approved_by_user_id = CASE
            WHEN EXCLUDED.status = 'approved' THEN v_executor_id
            ELSE caregiver_profiles.approved_by_user_id
        END,
        approved_at = CASE
            WHEN EXCLUDED.status = 'approved' THEN coalesce(caregiver_profiles.approved_at, now())
            ELSE caregiver_profiles.approved_at
        END,
        supervisor_person_id = coalesce(EXCLUDED.supervisor_person_id, caregiver_profiles.supervisor_person_id),
        training_notes = coalesce(EXCLUDED.training_notes, caregiver_profiles.training_notes),
        max_care_load = EXCLUDED.max_care_load,
        updated_at = now()
    RETURNING id INTO v_profile_id;

    RETURN jsonb_build_object(
        'success', true,
        'caregiver_profile_id', v_profile_id,
        'person_id', p_person_id,
        'status', v_clean_status
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. RPC ATÔMICA: assign_person_caregiver
--    (Nunca altera people.primary_leader_id; preserva histórico ao substituir)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_person_caregiver(
    p_church_id UUID,
    p_person_id UUID,
    p_caregiver_profile_id UUID DEFAULT NULL,
    p_handoff_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_profile RECORD;
    v_active_count INTEGER;
    v_new_assignment_id UUID := NULL;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja e pessoa são obrigatórias.' USING ERRCODE = 'MC400';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND coalesce(c.status, 'active') NOT IN ('suspended', 'inactive', 'archived')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: apenas liderança/pastores podem designar cuidadores.' USING ERRCODE = 'MC403';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = p_person_id AND p.church_id = p_church_id AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Pessoa não encontrada ou arquivada nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    -- Se p_caregiver_profile_id for NULL, encerra o vínculo ativo sem designar novo
    IF p_caregiver_profile_id IS NULL THEN
        UPDATE public.person_caregiver_assignments
        SET status = 'ended',
            ended_at = now(),
            handoff_notes = coalesce(nullif(trim(coalesce(p_handoff_notes, '')), ''), handoff_notes)
        WHERE church_id = p_church_id
          AND person_id = p_person_id
          AND status = 'active';

        RETURN jsonb_build_object(
            'success', true,
            'assignment_id', null,
            'cleared', true
        );
    END IF;

    SELECT cp.id, cp.person_id, cp.status, cp.supervisor_person_id, cp.max_care_load
    INTO v_profile
    FROM public.caregiver_profiles cp
    WHERE cp.id = p_caregiver_profile_id
      AND cp.church_id = p_church_id
    FOR UPDATE;

    IF v_profile.id IS NULL THEN
        RAISE EXCEPTION 'Cuidador não encontrado nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    IF v_profile.status <> 'approved' THEN
        RAISE EXCEPTION 'Somente cuidadores com status "approved" podem ser designados.' USING ERRCODE = 'MC400';
    END IF;

    IF v_profile.person_id = p_person_id THEN
        RAISE EXCEPTION 'Uma pessoa não pode ser designada como cuidadora de si mesma.' USING ERRCODE = 'MC400';
    END IF;

    SELECT count(*) INTO v_active_count
    FROM public.person_caregiver_assignments pca
    WHERE pca.church_id = p_church_id
      AND pca.caregiver_profile_id = v_profile.id
      AND pca.status = 'active'
      AND pca.person_id <> p_person_id;

    IF v_active_count >= v_profile.max_care_load THEN
        RAISE EXCEPTION 'Este cuidador já atingiu sua carga máxima configurada (% pessoas).', v_profile.max_care_load USING ERRCODE = 'MC400';
    END IF;

    -- Transferir vínculo ativo anterior preservando histórico
    UPDATE public.person_caregiver_assignments
    SET status = 'transferred',
        ended_at = now()
    WHERE church_id = p_church_id
      AND person_id = p_person_id
      AND status = 'active';

    INSERT INTO public.person_caregiver_assignments (
        church_id,
        person_id,
        caregiver_profile_id,
        supervisor_person_id,
        status,
        started_at,
        handoff_notes
    ) VALUES (
        p_church_id,
        p_person_id,
        v_profile.id,
        v_profile.supervisor_person_id,
        'active',
        now(),
        nullif(trim(coalesce(p_handoff_notes, '')), '')
    )
    RETURNING id INTO v_new_assignment_id;

    RETURN jsonb_build_object(
        'success', true,
        'assignment_id', v_new_assignment_id,
        'caregiver_profile_id', v_profile.id,
        'supervisor_person_id', v_profile.supervisor_person_id,
        'cleared', false
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPC ATÔMICA: request_caregiver_pastoral_referral
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_caregiver_pastoral_referral(
    p_church_id UUID,
    p_person_id UUID,
    p_mode TEXT DEFAULT 'follow_up', -- 'follow_up' | 'pastoral_referral'
    p_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_membership RECORD;
    v_assignment RECORD;
    v_clean_mode TEXT;
    v_clean_notes TEXT;
    v_next_step_id UUID;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja e pessoa são obrigatórias.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_mode := lower(trim(coalesce(p_mode, 'follow_up')));
    IF v_clean_mode NOT IN ('follow_up', 'pastoral_referral') THEN
        RAISE EXCEPTION 'Modo de registro inválido.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_notes := nullif(trim(coalesce(p_notes, '')), '');

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role, cm.person_id INTO v_membership
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND coalesce(c.status, 'active') NOT IN ('suspended', 'inactive', 'archived')
    LIMIT 1;

    IF v_membership.role IS NULL THEN
        RAISE EXCEPTION 'Acesso negado à igreja.' USING ERRCODE = 'MC403';
    END IF;

    SELECT pca.id, pca.supervisor_person_id, cp.person_id AS caregiver_person_id
    INTO v_assignment
    FROM public.person_caregiver_assignments pca
    JOIN public.caregiver_profiles cp ON cp.id = pca.caregiver_profile_id
    WHERE pca.church_id = p_church_id
      AND pca.person_id = p_person_id
      AND pca.status = 'active'
    LIMIT 1;

    IF v_membership.role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        IF v_assignment.id IS NULL OR v_assignment.caregiver_person_id IS DISTINCT FROM v_membership.person_id THEN
            RAISE EXCEPTION 'Acesso negado: você só pode registrar acompanhamento de pessoas ativamente vinculadas a você.' USING ERRCODE = 'MC403';
        END IF;
    END IF;

    INSERT INTO public.next_steps (
        church_id,
        person_id,
        title,
        description,
        reason,
        priority,
        origin,
        status,
        visibility,
        responsible_person_id,
        due_at,
        created_by_auth_user_id,
        metadata
    ) VALUES (
        p_church_id,
        p_person_id,
        CASE
            WHEN v_clean_mode = 'pastoral_referral' THEN 'Encaminhamento Pastoral Solicitado (Cuidador)'
            ELSE 'Acompanhamento de Cuidador de Referência'
        END,
        coalesce(v_clean_notes, 'Registro operacional de cuidado contínuo.'),
        CASE
            WHEN v_clean_mode = 'pastoral_referral' THEN 'Solicitação de intervenção ou orientação pastoral do supervisor.'
            ELSE 'Continuidade do acolhimento próximo pelo cuidador de referência.'
        END,
        CASE WHEN v_clean_mode = 'pastoral_referral' THEN 'urgent' ELSE 'medium' END,
        'module',
        'pending',
        CASE WHEN v_clean_mode = 'pastoral_referral' THEN 'pastoral' ELSE 'leaders' END,
        CASE WHEN v_clean_mode = 'pastoral_referral' THEN v_assignment.supervisor_person_id ELSE v_assignment.caregiver_person_id END,
        CASE WHEN v_clean_mode = 'pastoral_referral' THEN now() + interval '24 hours' ELSE now() + interval '7 days' END,
        v_executor_id,
        jsonb_build_object(
            'module', 'caregivers',
            'source', v_clean_mode,
            'assignment_id', v_assignment.id
        )
    )
    RETURNING id INTO v_next_step_id;

    RETURN jsonb_build_object(
        'success', true,
        'next_step_id', v_next_step_id,
        'mode', v_clean_mode
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. PRIVILÉGIOS MÍNIMOS
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.upsert_caregiver_profile(UUID, UUID, TEXT, UUID, TEXT, INTEGER, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.upsert_caregiver_profile(UUID, UUID, TEXT, UUID, TEXT, INTEGER, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.upsert_caregiver_profile(UUID, UUID, TEXT, UUID, TEXT, INTEGER, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.assign_person_caregiver(UUID, UUID, UUID, TEXT, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assign_person_caregiver(UUID, UUID, UUID, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.assign_person_caregiver(UUID, UUID, UUID, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.request_caregiver_pastoral_referral(UUID, UUID, TEXT, TEXT, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.request_caregiver_pastoral_referral(UUID, UUID, TEXT, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.request_caregiver_pastoral_referral(UUID, UUID, TEXT, TEXT, UUID) TO authenticated, service_role;

-- ==============================================================================
-- ===== [28/36] supabase/proposed_migrations/202611210003_discipleship_meetings_and_visibility.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO: 202611210003_discipleship_meetings_and_visibility.sql
-- PACOTE: MÓDULO DE DISCIPULADO FUNCIONAL SOBRE O MOTOR CANÔNICO (FASE 1)
-- Objetivo:
--   1. Garantir o journey_event_type canônico 'discipleship_meeting' (category = 'relationship').
--   2. Criar RPC SECURITY DEFINER public.record_discipleship_meeting(...) gravando em
--      public.journey_events (origin = 'discipleship', visibility = 'leaders' | 'pastoral'),
--      atualizando person_journeys.last_progress_at e opcionalmente criando next_steps.
--   3. Permitir que 'leader' também atribua discipulador em assign_journey_responsible
--      além de owner/administrator/pastor (sem alterar contratos de retorno).
--   4. Zero tabelas paralelas criadas (reaproveita person_journeys, journey_events e next_steps).
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. TIPO DE EVENTO CANÔNICO: discipleship_meeting
-- -----------------------------------------------------------------------------
INSERT INTO public.journey_event_types (
    id,
    church_id,
    internal_key,
    display_name,
    description,
    category,
    icon_name,
    color_hex,
    affects_journey,
    is_system,
    is_active,
    settings,
    created_at,
    updated_at
)
VALUES (
    '40000000-0000-4000-8000-000000000002',
    NULL,
    'discipleship_meeting',
    'Encontro de Discipulado',
    'Registro de encontro e acompanhamento espiritual no discipulado.',
    'relationship',
    'HeartHandshake',
    '#9B7C39',
    false,
    true,
    true,
    '{}'::jsonb,
    now(),
    now()
)
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
    display_name = EXCLUDED.display_name,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    icon_name = EXCLUDED.icon_name,
    color_hex = EXCLUDED.color_hex,
    is_system = true,
    is_active = true,
    updated_at = now();

-- -----------------------------------------------------------------------------
-- 2. ATUALIZAÇÃO DE PERMISSÃO EM assign_journey_responsible (+ 'leader')
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_journey_responsible(
    target_person_journey_id UUID,
    target_membership_id UUID DEFAULT NULL::UUID
)
RETURNS TABLE(
    person_journey_id UUID,
    person_id UUID,
    church_id UUID,
    previous_responsible_person_id UUID,
    responsible_person_id UUID,
    responsible_name TEXT,
    assignment_cleared BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_status text;
  resolved_previous_person_id uuid;
  resolved_previous_name text;
  resolved_new_person_id uuid;
  resolved_new_name text;
  resolved_membership_role text;
  resolved_event_type_id uuid;
begin
  current_auth_user_id := auth.uid();

  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para definir o responsável.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.status,
    pj.responsible_person_id
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_status,
    resolved_previous_person_id
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  -- Agora inclui 'leader' além de 'owner', 'administrator', 'pastor'
  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader']
  ) then
    raise exception 'Você não possui permissão para definir o responsável.';
  end if;

  if resolved_journey_status not in ('not_started', 'active', 'paused') then
    raise exception 'Não é possível alterar o responsável de uma jornada encerrada.';
  end if;

  if resolved_previous_person_id is not null then
    select previous_person.full_name
    into resolved_previous_name
    from public.people previous_person
    where previous_person.id = resolved_previous_person_id;
  end if;

  if target_membership_id is not null then
    select
      cm.person_id,
      cm.role,
      responsible.full_name
    into
      resolved_new_person_id,
      resolved_membership_role,
      resolved_new_name
    from public.church_memberships cm
    join public.people responsible
      on responsible.id = cm.person_id
    where cm.id = target_membership_id
      and cm.church_id = resolved_church_id
      and cm.status = 'active'
      and cm.person_id is not null
      and cm.role in ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
      and responsible.church_id = resolved_church_id
      and responsible.situation <> 'archived'
    limit 1;

    if resolved_new_person_id is null then
      raise exception 'O líder selecionado não está disponível para esta igreja.';
    end if;
  else
    resolved_new_person_id := null;
    resolved_new_name := null;
    resolved_membership_role := null;
  end if;

  if resolved_previous_person_id is not distinct from resolved_new_person_id then
    return query
    select
      target_person_journey_id,
      resolved_person_id,
      resolved_church_id,
      resolved_previous_person_id,
      resolved_new_person_id,
      resolved_new_name,
      resolved_new_person_id is null;
    return;
  end if;

  update public.person_journeys pj_update
  set
    responsible_person_id = resolved_new_person_id,
    metadata = coalesce(pj_update.metadata, '{}'::jsonb) || jsonb_build_object(
      'responsible_changed_at', now(),
      'responsible_changed_by_auth_user_id', current_auth_user_id,
      'responsible_membership_id', target_membership_id,
      'responsible_membership_role', resolved_membership_role
    ),
    updated_at = now()
  where pj_update.id = target_person_journey_id;

  select jet.id
  into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_responsible_changed'
    and jet.is_active = true
    and (jet.church_id is null or jet.church_id = resolved_church_id)
  order by
    case when jet.church_id = resolved_church_id then 0 else 1 end,
    jet.created_at
  limit 1;

  if resolved_event_type_id is null then
    raise exception 'O tipo de evento de responsável não está configurado.';
  end if;

  insert into public.journey_events (
    church_id,
    person_id,
    person_journey_id,
    event_type_id,
    title,
    description,
    occurred_at,
    origin,
    source_table,
    source_record_id,
    visibility,
    status,
    metadata
  )
  values (
    resolved_church_id,
    resolved_person_id,
    target_person_journey_id,
    resolved_event_type_id,
    case
      when resolved_new_person_id is null then 'Responsável removido da jornada'
      when resolved_previous_person_id is null then 'Líder responsável definido'
      else 'Líder responsável alterado'
    end,
    case
      when resolved_new_person_id is null then format('O responsável %s foi removido da jornada.', coalesce(resolved_previous_name, 'anterior'))
      when resolved_previous_person_id is null then format('%s foi definido como líder responsável pela jornada.', resolved_new_name)
      else format('O responsável pela jornada foi alterado de %s para %s.', coalesce(resolved_previous_name, 'Não definido'), resolved_new_name)
    end,
    now(),
    'manual',
    'person_journeys',
    target_person_journey_id::text,
    'leaders',
    'valid',
    jsonb_build_object(
      'previous_responsible_person_id', resolved_previous_person_id,
      'previous_responsible_name', resolved_previous_name,
      'responsible_person_id', resolved_new_person_id,
      'responsible_name', resolved_new_name,
      'responsible_membership_id', target_membership_id,
      'responsible_membership_role', resolved_membership_role,
      'changed_by_auth_user_id', current_auth_user_id
    )
  );

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    resolved_previous_person_id,
    resolved_new_person_id,
    resolved_new_name,
    resolved_new_person_id is null;
end;
$function$;

-- -----------------------------------------------------------------------------
-- 3. RPC ATÔMICA: record_discipleship_meeting
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_discipleship_meeting(
    p_church_id UUID,
    p_person_id UUID,
    p_person_journey_id UUID DEFAULT NULL,
    p_title TEXT DEFAULT 'Encontro de Discipulado',
    p_summary TEXT DEFAULT NULL,
    p_pastoral_note TEXT DEFAULT NULL,
    p_occurred_at TIMESTAMPTZ DEFAULT now(),
    p_create_next_step BOOLEAN DEFAULT false,
    p_next_step_title TEXT DEFAULT NULL,
    p_next_step_due_at TIMESTAMPTZ DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_membership RECORD;
    v_journey RECORD;
    v_event_type_id UUID;
    v_clean_title TEXT;
    v_clean_summary TEXT;
    v_clean_pastoral_note TEXT;
    v_occurred TIMESTAMPTZ;
    v_meeting_event_id UUID;
    v_pastoral_event_id UUID := NULL;
    v_next_step_id UUID := NULL;
    v_step_responsible_id UUID := NULL;
BEGIN
    IF p_church_id IS NULL OR p_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja e discípulo são obrigatórios.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_title := coalesce(nullif(trim(coalesce(p_title, '')), ''), 'Encontro de Discipulado');
    v_clean_summary := nullif(trim(coalesce(p_summary, '')), '');
    v_clean_pastoral_note := nullif(trim(coalesce(p_pastoral_note, '')), '');
    v_occurred := coalesce(p_occurred_at, now());

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role, cm.person_id INTO v_membership
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_membership.role IS NULL OR v_membership.role NOT IN ('owner', 'administrator', 'pastor', 'leader', 'discipler') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para registrar encontro de discipulado.' USING ERRCODE = 'MC403';
    END IF;

    IF p_person_journey_id IS NOT NULL THEN
        SELECT pj.id, pj.responsible_person_id, pj.status
        INTO v_journey
        FROM public.person_journeys pj
        WHERE pj.id = p_person_journey_id
          AND pj.church_id = p_church_id
          AND pj.person_id = p_person_id
        FOR UPDATE;
    ELSE
        SELECT pj.id, pj.responsible_person_id, pj.status
        INTO v_journey
        FROM public.person_journeys pj
        WHERE pj.church_id = p_church_id
          AND pj.person_id = p_person_id
          AND pj.status IN ('not_started', 'active', 'paused')
        ORDER BY pj.updated_at DESC
        LIMIT 1
        FOR UPDATE;
    END IF;

    IF v_membership.role = 'discipler' THEN
        IF v_journey.id IS NULL OR v_journey.responsible_person_id IS DISTINCT FROM v_membership.person_id THEN
            RAISE EXCEPTION 'Acesso negado: discipulador só pode registrar encontros para seus próprios discípulos.' USING ERRCODE = 'MC403';
        END IF;
    END IF;

    SELECT jet.id INTO v_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.internal_key = 'discipleship_meeting'
      AND jet.is_active = true
      AND (jet.church_id IS NULL OR jet.church_id = p_church_id)
    ORDER BY CASE WHEN jet.church_id = p_church_id THEN 0 ELSE 1 END
    LIMIT 1;

    IF v_event_type_id IS NULL THEN
        RAISE EXCEPTION 'Tipo de evento discipleship_meeting não configurado.' USING ERRCODE = 'MC500';
    END IF;

    -- 1. Registrar evento operacional do encontro (visível para discipulador/liderança)
    INSERT INTO public.journey_events (
        church_id,
        person_id,
        person_journey_id,
        event_type_id,
        title,
        description,
        occurred_at,
        origin,
        source_table,
        source_record_id,
        created_by_person_id,
        visibility,
        status,
        metadata
    ) VALUES (
        p_church_id,
        p_person_id,
        v_journey.id,
        v_event_type_id,
        v_clean_title,
        v_clean_summary,
        v_occurred,
        'discipleship',
        'person_journeys',
        coalesce(v_journey.id::text, p_person_id::text),
        v_membership.person_id,
        'leaders',
        'valid',
        jsonb_build_object(
            'module', 'discipleship',
            'recorded_by_role', v_membership.role,
            'has_pastoral_note', (v_clean_pastoral_note IS NOT NULL)
        )
    )
    RETURNING id INTO v_meeting_event_id;

    -- 2. Se houver nota confidencial pastoral, gravar separadamente com visibility = 'pastoral'
    IF v_clean_pastoral_note IS NOT NULL THEN
        INSERT INTO public.journey_events (
            church_id,
            person_id,
            person_journey_id,
            event_type_id,
            title,
            description,
            occurred_at,
            origin,
            source_table,
            source_record_id,
            created_by_person_id,
            visibility,
            status,
            metadata
        ) VALUES (
            p_church_id,
            p_person_id,
            v_journey.id,
            v_event_type_id,
            'Nota Confidencial de Discipulado',
            v_clean_pastoral_note,
            v_occurred,
            'discipleship',
            'journey_events',
            v_meeting_event_id::text,
            v_membership.person_id,
            'pastoral',
            'valid',
            jsonb_build_object(
                'module', 'discipleship',
                'confidential', true,
                'parent_meeting_event_id', v_meeting_event_id
            )
        )
        RETURNING id INTO v_pastoral_event_id;
    END IF;

    -- 3. Atualizar último progresso da jornada
    IF v_journey.id IS NOT NULL THEN
        UPDATE public.person_journeys
        SET last_progress_at = greatest(coalesce(last_progress_at, v_occurred), v_occurred),
            updated_at = now()
        WHERE id = v_journey.id;
    END IF;

    -- 4. Opcionalmente criar próximo passo vinculado
    IF p_create_next_step THEN
        SELECT cm.person_id INTO v_step_responsible_id
        FROM public.church_memberships cm
        WHERE cm.church_id = p_church_id
          AND cm.person_id = coalesce(v_journey.responsible_person_id, v_membership.person_id)
          AND cm.status = 'active'
          AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
        LIMIT 1;

        INSERT INTO public.next_steps (
            church_id,
            person_id,
            person_journey_id,
            source_event_id,
            action_key,
            title,
            description,
            reason,
            priority,
            origin,
            status,
            visibility,
            responsible_person_id,
            due_at,
            created_by_auth_user_id,
            metadata
        ) VALUES (
            p_church_id,
            p_person_id,
            v_journey.id,
            v_meeting_event_id,
            'start_discipleship',
            coalesce(nullif(trim(coalesce(p_next_step_title, '')), ''), 'Acompanhamento pós-encontro de discipulado'),
            coalesce(v_clean_summary, 'Próximo passo combinado durante encontro de discipulado.'),
            'Continuidade combinada no encontro de discipulado.',
            'medium',
            'module',
            'pending',
            'leaders',
            v_step_responsible_id,
            p_next_step_due_at,
            v_executor_id,
            jsonb_build_object(
                'module', 'discipleship',
                'meeting_event_id', v_meeting_event_id
            )
        )
        RETURNING id INTO v_next_step_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'meeting_event_id', v_meeting_event_id,
        'pastoral_event_id', v_pastoral_event_id,
        'next_step_id', v_next_step_id
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PRIVILÉGIOS MÍNIMOS
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.assign_journey_responsible(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assign_journey_responsible(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.assign_journey_responsible(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_discipleship_meeting(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, TEXT, TIMESTAMPTZ, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_discipleship_meeting(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, TEXT, TIMESTAMPTZ, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_discipleship_meeting(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, TEXT, TIMESTAMPTZ, UUID
) TO authenticated, service_role;

-- ==============================================================================
-- ===== [29/36] supabase/proposed_migrations/202611210004_visitor_visibility_and_caregiver_responsibles.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO: 202611210004_visitor_visibility_and_caregiver_responsibles.sql
-- OBJETIVO:
--   1. Permitir que papéis de recepção ('leader', 'volunteer') visualizem
--      visitantes (situation = 'visitor') da própria igreja via RLS.
--   2. Permitir que Cuidadores de Referência aprovados (caregiver_profiles
--      status = 'approved') sejam designados como responsáveis em next_steps
--      (trigger validate_next_step_responsible_membership e RPC escalate_welcome_next_step),
--      sem alterar people.primary_leader_id.
--   3. Corrigir register_visitor_with_consent para ignorar cadastros arquivados
--      na busca por contato e nunca reutilizar silenciosamente uma pessoa com
--      outro nome/situação fingindo ter criado o novo visitante.
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. RLS SELECT PARA RECEPÇÃO DE VISITANTES ('leader', 'volunteer')
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS people_select_visitors_reception_roles ON public.people;
CREATE POLICY people_select_visitors_reception_roles ON public.people
    FOR SELECT
    TO authenticated
    USING (
        situation = 'visitor'
        AND public.has_church_role(church_id, ARRAY['leader'::text, 'volunteer'::text])
    );

-- -----------------------------------------------------------------------------
-- 2. TRIGGER DE RESPONSÁVEL EM next_steps INCLUINDO CUIDADORES APROVADOS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_next_step_responsible_membership()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.responsible_person_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.church_memberships cm
        WHERE cm.church_id = NEW.church_id
          AND cm.person_id = NEW.responsible_person_id
          AND cm.status = 'active'
          AND cm.role IN (
            'owner',
            'administrator',
            'pastor',
            'leader',
            'discipler',
            'cell_leader'
          )
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.caregiver_profiles cp
        JOIN public.people p ON p.id = cp.person_id
        WHERE cp.church_id = NEW.church_id
          AND cp.person_id = NEW.responsible_person_id
          AND cp.status = 'approved'
          AND p.church_id = NEW.church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION
            'O responsável selecionado não é um líder interno ativo ou cuidador aprovado desta igreja.';
    END IF;

    RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC escalate_welcome_next_step ACEITANDO CUIDADORES APROVADOS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.escalate_welcome_next_step(
    p_church_id UUID,
    p_next_step_id UUID,
    p_new_responsible_person_id UUID,
    p_reason TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_step RECORD;
    v_responsible_name TEXT;
    v_was_overdue BOOLEAN;
    v_escalation_entry JSONB;
    v_prev_history JSONB;
    v_clean_reason TEXT;
BEGIN
    IF p_church_id IS NULL OR p_next_step_id IS NULL OR p_new_responsible_person_id IS NULL THEN
        RAISE EXCEPTION 'Igreja, tarefa e novo responsável são obrigatórios.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Escalonamento operacional de SLA / atribuição.');

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader') THEN
        RAISE EXCEPTION 'Acesso negado: apenas liderança/pastores podem atribuir ou escalar tarefas.' USING ERRCODE = 'MC403';
    END IF;

    SELECT ns.id, ns.person_id, ns.responsible_person_id, ns.due_at, ns.status, ns.priority, ns.metadata
    INTO v_step
    FROM public.next_steps ns
    WHERE ns.id = p_next_step_id
      AND ns.church_id = p_church_id
      AND ns.status IN ('pending', 'in_progress')
    FOR UPDATE;

    IF v_step.id IS NULL THEN
        RAISE EXCEPTION 'Tarefa ativa não encontrada nesta igreja.' USING ERRCODE = 'MC404';
    END IF;

    -- Validar líder interno ativo OU cuidador aprovado da mesma igreja
    SELECT p.full_name INTO v_responsible_name
    FROM public.church_memberships cm
    JOIN public.people p ON p.id = cm.person_id
    WHERE cm.church_id = p_church_id
      AND cm.person_id = p_new_responsible_person_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
      AND p.church_id = p_church_id
      AND p.situation <> 'archived'
    LIMIT 1;

    IF v_responsible_name IS NULL THEN
        SELECT p.full_name INTO v_responsible_name
        FROM public.caregiver_profiles cp
        JOIN public.people p ON p.id = cp.person_id
        WHERE cp.church_id = p_church_id
          AND cp.person_id = p_new_responsible_person_id
          AND cp.status = 'approved'
          AND p.church_id = p_church_id
          AND p.situation <> 'archived'
        LIMIT 1;
    END IF;

    IF v_responsible_name IS NULL THEN
        RAISE EXCEPTION 'O responsável selecionado não é um líder interno ativo ou cuidador aprovado nesta igreja.' USING ERRCODE = 'MC400';
    END IF;

    v_was_overdue := (v_step.due_at IS NOT NULL AND v_step.due_at < now());
    v_prev_history := coalesce(v_step.metadata->'escalation_history', '[]'::jsonb);
    IF jsonb_typeof(v_prev_history) <> 'array' THEN
        v_prev_history := '[]'::jsonb;
    END IF;

    v_escalation_entry := jsonb_build_object(
        'escalated_at', now(),
        'escalated_by_auth_user_id', v_executor_id,
        'previous_responsible_person_id', v_step.responsible_person_id,
        'new_responsible_person_id', p_new_responsible_person_id,
        'new_responsible_name', v_responsible_name,
        'was_overdue', v_was_overdue,
        'reason', v_clean_reason
    );

    UPDATE public.next_steps
    SET responsible_person_id = p_new_responsible_person_id,
        priority = CASE WHEN v_was_overdue THEN 'urgent' ELSE priority END,
        updated_at = now(),
        updated_by_auth_user_id = v_executor_id,
        metadata = coalesce(v_step.metadata, '{}'::jsonb) || jsonb_build_object(
            'last_escalated_at', now(),
            'last_escalated_to', p_new_responsible_person_id,
            'last_escalation_reason', v_clean_reason,
            'escalation_history', v_prev_history || jsonb_build_array(v_escalation_entry)
        )
    WHERE id = v_step.id;

    RETURN jsonb_build_object(
        'success', true,
        'next_step_id', v_step.id,
        'person_id', v_step.person_id,
        'previous_responsible_person_id', v_step.responsible_person_id,
        'new_responsible_person_id', p_new_responsible_person_id,
        'new_responsible_name', v_responsible_name,
        'was_overdue', v_was_overdue
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. RPC register_visitor_with_consent SEM SILENCIAR DUPLICIDADE / ARQUIVADOS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_visitor_with_consent(
    p_church_id UUID,
    p_full_name TEXT,
    p_preferred_name TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_city TEXT DEFAULT NULL,
    p_state TEXT DEFAULT NULL,
    p_consent_status TEXT DEFAULT 'denied',
    p_channel_preference TEXT DEFAULT 'whatsapp',
    p_visit_origin TEXT DEFAULT 'sunday_service',
    p_origin_details TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_user_role TEXT;
    v_clean_name TEXT;
    v_clean_pref_name TEXT;
    v_clean_phone TEXT := NULL;
    v_clean_email TEXT := NULL;
    v_clean_consent TEXT;
    v_clean_channel TEXT;
    v_clean_origin TEXT;
    v_existing_person RECORD;
    v_person_id UUID;
    v_consent_id UUID;
    v_next_step_id UUID := NULL;
    v_is_existing BOOLEAN := false;
    v_existing_step_id UUID;
BEGIN
    IF p_church_id IS NULL THEN
        RAISE EXCEPTION 'O identificador da igreja é obrigatório.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_name := trim(p_full_name);
    IF v_clean_name IS NULL OR length(v_clean_name) < 2 OR length(v_clean_name) > 150 THEN
        RAISE EXCEPTION 'O nome completo do visitante deve ter entre 2 e 150 caracteres.' USING ERRCODE = 'MC400';
    END IF;

    IF p_preferred_name IS NOT NULL AND trim(p_preferred_name) <> '' THEN
        v_clean_pref_name := trim(p_preferred_name);
        IF length(v_clean_pref_name) > 100 THEN
            RAISE EXCEPTION 'O nome preferido não pode exceder 100 caracteres.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    IF p_phone IS NOT NULL AND trim(p_phone) <> '' THEN
        v_clean_phone := trim(p_phone);
        IF length(v_clean_phone) > 30 THEN
            RAISE EXCEPTION 'O telefone não pode exceder 30 caracteres.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    IF p_email IS NOT NULL AND trim(p_email) <> '' THEN
        v_clean_email := lower(trim(p_email));
        IF length(v_clean_email) > 255 OR v_clean_email !~ '^[a-zA-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$' THEN
            RAISE EXCEPTION 'Formato de e-mail inválido.' USING ERRCODE = 'MC400';
        END IF;
    END IF;

    v_clean_consent := coalesce(lower(trim(p_consent_status)), 'denied');
    IF v_clean_consent NOT IN ('granted', 'denied') THEN
        RAISE EXCEPTION 'Status de consentimento inválido: deve ser "granted" ou "denied".' USING ERRCODE = 'MC400';
    END IF;

    IF v_clean_consent = 'granted' AND v_clean_phone IS NULL AND v_clean_email IS NULL THEN
        RAISE EXCEPTION 'Para autorizar contato de acolhimento, informe ao menos um telefone ou e-mail.' USING ERRCODE = 'MC400';
    END IF;

    v_clean_channel := coalesce(lower(trim(p_channel_preference)), 'whatsapp');
    IF v_clean_channel NOT IN ('whatsapp', 'phone_call', 'email', 'none') THEN
        v_clean_channel := 'whatsapp';
    END IF;
    IF v_clean_consent = 'denied' THEN
        v_clean_channel := 'none';
    END IF;

    v_clean_origin := coalesce(lower(trim(p_visit_origin)), 'sunday_service');
    IF v_clean_origin NOT IN ('sunday_service', 'weekday_service', 'life_group', 'event', 'referral', 'other') THEN
        v_clean_origin := 'sunday_service';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF current_user IN ('service_role', 'postgres') AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    SELECT cm.role INTO v_user_role
    FROM public.church_memberships cm
    JOIN public.churches c ON c.id = cm.church_id
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND c.status IN ('active', 'trial')
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor', 'leader', 'volunteer') THEN
        RAISE EXCEPTION 'Acesso negado: permissão insuficiente para cadastrar visitantes nesta igreja.' USING ERRCODE = 'MC403';
    END IF;

    IF v_clean_email IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_email:' || p_church_id::text || ':' || v_clean_email));
    ELSIF v_clean_phone IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('church_phone:' || p_church_id::text || ':' || v_clean_phone));
    ELSE
        PERFORM pg_advisory_xact_lock(hashtext('church_name:' || p_church_id::text || ':' || lower(v_clean_name)));
    END IF;

    IF v_clean_email IS NOT NULL OR v_clean_phone IS NOT NULL THEN
        SELECT p.id, p.full_name, p.situation, p.created_at
        INTO v_existing_person
        FROM public.people p
        WHERE p.church_id = p_church_id
          AND p.situation <> 'archived'
          AND (
            (v_clean_email IS NOT NULL AND (lower(p.email) = v_clean_email OR p.email_normalized = public.normalize_identity_email(v_clean_email)))
            OR
            (v_clean_phone IS NOT NULL AND (p.phone = v_clean_phone OR p.phone_normalized = public.normalize_identity_phone(v_clean_phone)))
          )
        ORDER BY p.created_at DESC
        LIMIT 1;

        IF v_existing_person.id IS NOT NULL THEN
            IF v_existing_person.created_at > (now() - interval '60 seconds')
               AND lower(trim(v_existing_person.full_name)) = lower(v_clean_name) THEN
                v_person_id := v_existing_person.id;

                SELECT id INTO v_consent_id
                FROM public.person_contact_consents
                WHERE church_id = p_church_id AND person_id = v_person_id
                ORDER BY created_at DESC LIMIT 1;

                SELECT id INTO v_next_step_id
                FROM public.next_steps
                WHERE church_id = p_church_id AND person_id = v_person_id AND status IN ('pending', 'in_progress')
                ORDER BY created_at DESC LIMIT 1;

                RETURN jsonb_build_object(
                    'success', true,
                    'person_id', v_person_id,
                    'consent_id', v_consent_id,
                    'consent_status', v_clean_consent,
                    'channel_preference', v_clean_channel,
                    'next_step_id', v_next_step_id,
                    'task_created', (v_next_step_id IS NOT NULL),
                    'is_existing_person', true,
                    'is_idempotent', true
                );
            END IF;

            -- Se o contato já pertence a outra pessoa (nome diferente ou não visitante), impedir criação silenciosa enganosa
            IF lower(trim(v_existing_person.full_name)) <> lower(v_clean_name)
               OR v_existing_person.situation <> 'visitor' THEN
                RAISE EXCEPTION 'Já existe um cadastro ativo nesta igreja (%) com este telefone ou e-mail.', v_existing_person.full_name
                    USING ERRCODE = 'MC409';
            END IF;

            v_person_id := v_existing_person.id;
            v_is_existing := true;
        END IF;
    END IF;

    IF v_person_id IS NULL THEN
        INSERT INTO public.people (
            church_id,
            full_name,
            preferred_name,
            email,
            phone,
            city,
            state,
            situation,
            origin,
            metadata,
            created_at,
            updated_at
        ) VALUES (
            p_church_id,
            v_clean_name,
            v_clean_pref_name,
            v_clean_email,
            v_clean_phone,
            trim(p_city),
            trim(p_state),
            'visitor',
            'visitor',
            jsonb_build_object(
                'registered_by', v_executor_id,
                'visit_origin', v_clean_origin,
                'origin_details', trim(p_origin_details)
            ),
            now(),
            now()
        )
        RETURNING id INTO v_person_id;
    ELSE
        UPDATE public.people
        SET preferred_name = coalesce(v_clean_pref_name, preferred_name),
            city = coalesce(trim(p_city), city),
            state = coalesce(trim(p_state), state),
            updated_at = now()
        WHERE id = v_person_id;
    END IF;

    INSERT INTO public.person_contact_consents (
        church_id,
        person_id,
        purpose,
        status,
        channel_preference,
        visit_origin,
        origin_details,
        granted_at,
        registered_by_auth_user_id,
        notes,
        metadata
    ) VALUES (
        p_church_id,
        v_person_id,
        'welcome_contact',
        v_clean_consent,
        v_clean_channel,
        v_clean_origin,
        trim(p_origin_details),
        now(),
        v_executor_id,
        trim(p_notes),
        jsonb_build_object(
            'has_phone', (v_clean_phone IS NOT NULL),
            'has_email', (v_clean_email IS NOT NULL),
            'ip_or_source', 'web_visitor_registration'
        )
    )
    RETURNING id INTO v_consent_id;

    IF v_clean_consent = 'granted' THEN
        SELECT id INTO v_existing_step_id
        FROM public.next_steps
        WHERE church_id = p_church_id
          AND person_id = v_person_id
          AND status IN ('pending', 'in_progress')
          AND (
            title = 'Primeiro Contato com Visitante'
            OR (origin = 'module' AND (metadata->>'module') = 'visitors')
            OR (origin = 'visitor_welcome')
          )
        LIMIT 1;

        IF v_existing_step_id IS NULL THEN
            INSERT INTO public.next_steps (
                church_id,
                person_id,
                title,
                description,
                reason,
                priority,
                origin,
                status,
                visibility,
                due_at,
                created_by_auth_user_id,
                metadata,
                created_at,
                updated_at,
                status_updated_at
            ) VALUES (
                p_church_id,
                v_person_id,
                'Primeiro Contato com Visitante',
                'Acolhimento e boas-vindas do visitante ' || v_clean_name || ' (' || coalesce(trim(p_origin_details), v_clean_origin) || '). Preferência: ' || v_clean_channel,
                'Primeiro contato de acolhimento pastoral autorizado em até 24 horas.',
                'high',
                'module',
                'pending',
                'pastoral',
                now() + interval '24 hours',
                v_executor_id,
                jsonb_build_object(
                    'source', 'visitor_reception',
                    'module', 'visitors',
                    'consent_id', v_consent_id,
                    'channel_preference', v_clean_channel,
                    'visit_origin', v_clean_origin,
                    'origin_details', trim(p_origin_details)
                ),
                now(),
                now(),
                now()
            )
            RETURNING id INTO v_next_step_id;
        ELSE
            v_next_step_id := v_existing_step_id;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'person_id', v_person_id,
        'consent_id', v_consent_id,
        'consent_status', v_clean_consent,
        'channel_preference', v_clean_channel,
        'next_step_id', v_next_step_id,
        'task_created', (v_next_step_id IS NOT NULL),
        'is_existing_person', v_is_existing,
        'is_idempotent', false
    );
END;
$$;

REVOKE ALL ON FUNCTION public.escalate_welcome_next_step(UUID, UUID, UUID, TEXT, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.escalate_welcome_next_step(UUID, UUID, UUID, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.escalate_welcome_next_step(UUID, UUID, UUID, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated, service_role;

-- ==============================================================================
-- ===== [30/36] supabase/proposed_migrations/202611210005_fix_journey_responsible_event_type.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO: 202611210005_fix_journey_responsible_event_type.sql
-- OBJETIVO:
--   1. Seed idempotente de 'journey_responsible_changed' em public.journey_event_types
--      (registro global + todas as igrejas existentes).
--   2. Atualizar public.assign_journey_responsible com fallback automático de criação
--      do tipo de evento (eliminando definitivamente "O tipo de evento de responsável
--      não está configurado.") e aceitar membros internos ativos, líderes/auxiliares
--      de Life (lifes) e cuidadores aprovados (caregiver_profiles.status = 'approved')
--      da mesma igreja (people.situation <> 'archived').
--   3. Atualizar trigger validate_next_step_responsible_membership() para também
--      aceitar líderes/auxiliares de Life além de membros internos e cuidadores aprovados.
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. SEED IDEMPOTENTE: journey_responsible_changed (GLOBAL E POR IGREJA)
-- -----------------------------------------------------------------------------
INSERT INTO public.journey_event_types (
    id,
    church_id,
    internal_key,
    display_name,
    description,
    category,
    icon_name,
    color_hex,
    affects_journey,
    is_system,
    is_active,
    settings,
    created_at,
    updated_at
)
VALUES (
    '40000000-0000-4000-8000-000000000003',
    NULL,
    'journey_responsible_changed',
    'Responsável pela Jornada Alterado',
    'Registro de atribuição ou alteração do discipulador / líder responsável pela jornada.',
    'leadership',
    'UserRoundCheck',
    '#9B7C39',
    false,
    true,
    true,
    '{}'::jsonb,
    now(),
    now()
)
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
    display_name = EXCLUDED.display_name,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    icon_name = EXCLUDED.icon_name,
    color_hex = EXCLUDED.color_hex,
    is_system = true,
    is_active = true,
    updated_at = now();

INSERT INTO public.journey_event_types (
    church_id,
    internal_key,
    display_name,
    description,
    category,
    icon_name,
    color_hex,
    affects_journey,
    is_system,
    is_active,
    settings,
    created_at,
    updated_at
)
SELECT
    c.id,
    'journey_responsible_changed',
    'Responsável pela Jornada Alterado',
    'Registro de atribuição ou alteração do discipulador / líder responsável pela jornada.',
    'leadership',
    'UserRoundCheck',
    '#9B7C39',
    false,
    true,
    true,
    '{}'::jsonb,
    now(),
    now()
FROM public.churches c
ON CONFLICT (church_id, internal_key) WHERE (church_id IS NOT NULL)
DO UPDATE SET
    is_active = true,
    updated_at = now();

-- -----------------------------------------------------------------------------
-- 2. TRIGGER DE RESPONSÁVEL EM next_steps (+ LÍDERES/AUXILIARES DE LIFE)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_next_step_responsible_membership()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.responsible_person_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.church_memberships cm
        WHERE cm.church_id = NEW.church_id
          AND cm.person_id = NEW.responsible_person_id
          AND cm.status = 'active'
          AND cm.role IN (
            'owner',
            'administrator',
            'pastor',
            'leader',
            'discipler',
            'cell_leader'
          )
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.caregiver_profiles cp
        JOIN public.people p ON p.id = cp.person_id
        WHERE cp.church_id = NEW.church_id
          AND cp.person_id = NEW.responsible_person_id
          AND cp.status = 'approved'
          AND p.church_id = NEW.church_id
          AND p.situation <> 'archived'
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.lifes l
        JOIN public.people p ON p.id = NEW.responsible_person_id
        WHERE l.church_id = NEW.church_id
          AND l.is_active = true
          AND (
            l.leader_person_id = NEW.responsible_person_id
            OR l.co_leader_person_id = NEW.responsible_person_id
          )
          AND p.church_id = NEW.church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION
            'O responsável selecionado não é um líder interno ativo, líder de Life ou cuidador aprovado desta igreja.';
    END IF;

    RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC assign_journey_responsible COM FALLBACK DE EVENT TYPE E ELEGIBILIDADE AMPLIADA
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_journey_responsible(
    target_person_journey_id UUID,
    target_membership_id UUID DEFAULT NULL::UUID
)
RETURNS TABLE(
    person_journey_id UUID,
    person_id UUID,
    church_id UUID,
    previous_responsible_person_id UUID,
    responsible_person_id UUID,
    responsible_name TEXT,
    assignment_cleared BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    current_auth_user_id UUID;
    resolved_person_id UUID;
    resolved_church_id UUID;
    resolved_journey_status TEXT;
    resolved_previous_person_id UUID;
    resolved_previous_name TEXT;
    resolved_new_person_id UUID;
    resolved_new_name TEXT;
    resolved_membership_role TEXT;
    resolved_membership_ref UUID;
    resolved_event_type_id UUID;
BEGIN
    current_auth_user_id := auth.uid();

    IF current_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'É necessário estar autenticado para definir o responsável.';
    END IF;

    SELECT
        pj.person_id,
        pj.church_id,
        pj.status,
        pj.responsible_person_id
    INTO
        resolved_person_id,
        resolved_church_id,
        resolved_journey_status,
        resolved_previous_person_id
    FROM public.person_journeys pj
    WHERE pj.id = target_person_journey_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'A jornada informada não foi encontrada.';
    END IF;

    IF NOT public.has_church_role(
        resolved_church_id,
        ARRAY['owner', 'administrator', 'pastor', 'leader']
    ) THEN
        RAISE EXCEPTION 'Você não possui permissão para definir o responsável.';
    END IF;

    IF resolved_journey_status NOT IN ('not_started', 'active', 'paused') THEN
        RAISE EXCEPTION 'Não é possível alterar o responsável de uma jornada encerrada.';
    END IF;

    IF resolved_previous_person_id IS NOT NULL THEN
        SELECT previous_person.full_name
        INTO resolved_previous_name
        FROM public.people previous_person
        WHERE previous_person.id = resolved_previous_person_id;
    END IF;

    IF target_membership_id IS NOT NULL THEN
        -- 3.1 Tentativa canônica por church_memberships.id
        SELECT
            cm.person_id,
            cm.role,
            responsible.full_name,
            cm.id
        INTO
            resolved_new_person_id,
            resolved_membership_role,
            resolved_new_name,
            resolved_membership_ref
        FROM public.church_memberships cm
        JOIN public.people responsible
          ON responsible.id = cm.person_id
        WHERE cm.id = target_membership_id
          AND cm.church_id = resolved_church_id
          AND cm.status = 'active'
          AND cm.person_id IS NOT NULL
          AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
          AND responsible.church_id = resolved_church_id
          AND responsible.situation <> 'archived'
        LIMIT 1;

        -- 3.2 Alternativa por person_id para membros internos ativos
        IF resolved_new_person_id IS NULL THEN
            SELECT
                cm.person_id,
                cm.role,
                responsible.full_name,
                cm.id
            INTO
                resolved_new_person_id,
                resolved_membership_role,
                resolved_new_name,
                resolved_membership_ref
            FROM public.church_memberships cm
            JOIN public.people responsible
              ON responsible.id = cm.person_id
            WHERE cm.person_id = target_membership_id
              AND cm.church_id = resolved_church_id
              AND cm.status = 'active'
              AND cm.role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'cell_leader')
              AND responsible.church_id = resolved_church_id
              AND responsible.situation <> 'archived'
            LIMIT 1;
        END IF;

        -- 3.3 Líder ou auxiliar de Life ativo na mesma igreja
        IF resolved_new_person_id IS NULL THEN
            SELECT
                responsible.id,
                'life_leader',
                responsible.full_name,
                NULL
            INTO
                resolved_new_person_id,
                resolved_membership_role,
                resolved_new_name,
                resolved_membership_ref
            FROM public.lifes l
            JOIN public.people responsible
              ON responsible.id = target_membership_id
            WHERE l.church_id = resolved_church_id
              AND l.is_active = true
              AND (
                l.leader_person_id = target_membership_id
                OR l.co_leader_person_id = target_membership_id
              )
              AND responsible.church_id = resolved_church_id
              AND responsible.situation <> 'archived'
            LIMIT 1;
        END IF;

        -- 3.4 Cuidador de Referência aprovado na mesma igreja
        IF resolved_new_person_id IS NULL THEN
            SELECT
                responsible.id,
                'caregiver',
                responsible.full_name,
                NULL
            INTO
                resolved_new_person_id,
                resolved_membership_role,
                resolved_new_name,
                resolved_membership_ref
            FROM public.caregiver_profiles cp
            JOIN public.people responsible
              ON responsible.id = cp.person_id
            WHERE cp.church_id = resolved_church_id
              AND cp.person_id = target_membership_id
              AND cp.status = 'approved'
              AND responsible.church_id = resolved_church_id
              AND responsible.situation <> 'archived'
            LIMIT 1;
        END IF;

        IF resolved_new_person_id IS NULL THEN
            RAISE EXCEPTION 'O líder selecionado não está disponível para esta igreja.';
        END IF;
    ELSE
        resolved_new_person_id := NULL;
        resolved_new_name := NULL;
        resolved_membership_role := NULL;
        resolved_membership_ref := NULL;
    END IF;

    IF resolved_previous_person_id IS NOT DISTINCT FROM resolved_new_person_id THEN
        RETURN QUERY
        SELECT
            target_person_journey_id,
            resolved_person_id,
            resolved_church_id,
            resolved_previous_person_id,
            resolved_new_person_id,
            resolved_new_name,
            resolved_new_person_id IS NULL;
        RETURN;
    END IF;

    UPDATE public.person_journeys pj_update
    SET
        responsible_person_id = resolved_new_person_id,
        metadata = coalesce(pj_update.metadata, '{}'::jsonb) || jsonb_build_object(
            'responsible_changed_at', now(),
            'responsible_changed_by_auth_user_id', current_auth_user_id,
            'responsible_membership_id', resolved_membership_ref,
            'responsible_membership_role', resolved_membership_role
        ),
        updated_at = now()
    WHERE pj_update.id = target_person_journey_id;

    -- Resolução segura + fallback automático para garantir que journey_responsible_changed exista
    SELECT jet.id
    INTO resolved_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.internal_key = 'journey_responsible_changed'
      AND jet.is_active = true
      AND (jet.church_id IS NULL OR jet.church_id = resolved_church_id)
    ORDER BY
        CASE WHEN jet.church_id = resolved_church_id THEN 0 ELSE 1 END,
        jet.created_at
    LIMIT 1;

    IF resolved_event_type_id IS NULL THEN
        INSERT INTO public.journey_event_types (
            church_id,
            internal_key,
            display_name,
            description,
            category,
            icon_name,
            color_hex,
            affects_journey,
            is_system,
            is_active,
            settings,
            created_at,
            updated_at
        )
        VALUES (
            resolved_church_id,
            'journey_responsible_changed',
            'Responsável pela Jornada Alterado',
            'Registro de atribuição ou alteração do discipulador / líder responsável pela jornada.',
            'leadership',
            'UserRoundCheck',
            '#9B7C39',
            false,
            true,
            true,
            '{}'::jsonb,
            now(),
            now()
        )
        ON CONFLICT (church_id, internal_key) WHERE (church_id IS NOT NULL)
        DO UPDATE SET
            is_active = true,
            updated_at = now()
        RETURNING id INTO resolved_event_type_id;
    END IF;

    INSERT INTO public.journey_events (
        church_id,
        person_id,
        person_journey_id,
        event_type_id,
        title,
        description,
        occurred_at,
        origin,
        source_table,
        source_record_id,
        visibility,
        status,
        metadata
    )
    VALUES (
        resolved_church_id,
        resolved_person_id,
        target_person_journey_id,
        resolved_event_type_id,
        CASE
            WHEN resolved_new_person_id IS NULL THEN 'Responsável removido da jornada'
            WHEN resolved_previous_person_id IS NULL THEN 'Líder responsável definido'
            ELSE 'Líder responsável alterado'
        END,
        CASE
            WHEN resolved_new_person_id IS NULL THEN format('O responsável %s foi removido da jornada.', coalesce(resolved_previous_name, 'anterior'))
            WHEN resolved_previous_person_id IS NULL THEN format('%s foi definido como líder responsável pela jornada.', resolved_new_name)
            ELSE format('O responsável pela jornada foi alterado de %s para %s.', coalesce(resolved_previous_name, 'Não definido'), resolved_new_name)
        END,
        now(),
        'manual',
        'person_journeys',
        target_person_journey_id::text,
        'leaders',
        'valid',
        jsonb_build_object(
            'previous_responsible_person_id', resolved_previous_person_id,
            'previous_responsible_name', resolved_previous_name,
            'responsible_person_id', resolved_new_person_id,
            'responsible_name', resolved_new_name,
            'responsible_membership_id', resolved_membership_ref,
            'responsible_membership_role', resolved_membership_role,
            'changed_by_auth_user_id', current_auth_user_id
        )
    );

    RETURN QUERY
    SELECT
        target_person_journey_id,
        resolved_person_id,
        resolved_church_id,
        resolved_previous_person_id,
        resolved_new_person_id,
        resolved_new_name,
        resolved_new_person_id IS NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_journey_responsible(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assign_journey_responsible(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.assign_journey_responsible(UUID, UUID) TO authenticated, service_role;

-- ==============================================================================
-- ===== [31/36] supabase/proposed_migrations/202611210007_life_meetings_attendance_and_multiplication.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO: 202611210007_life_meetings_attendance_and_multiplication.sql
-- FASE 3 COMPLETA — Encontros, Presença e Multiplicação de Lifes / Pequenos Grupos
-- OBJETIVO:
--   1. Evoluir public.lifes com parent_life_id e multiplied_at (rastreabilidade).
--   2. Criar public.life_meetings e public.life_meeting_attendances com RLS estrita
--      por church_id.
--   3. Garantir os journey_event_types 'life_meeting_recorded' e 'life_multiplied'
--      com category = 'relationship' (respeitando journey_event_types_category_check).
--   4. Criar RPCs SECURITY DEFINER:
--      - public.record_life_meeting_with_attendance(...)
--      - public.multiply_life_group(...)
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. RASTREABILIDADE DE MULTIPLICAÇÃO EM public.lifes
-- -----------------------------------------------------------------------------
ALTER TABLE public.lifes
    ADD COLUMN IF NOT EXISTS parent_life_id UUID REFERENCES public.lifes(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS multiplied_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_lifes_parent_life_id ON public.lifes(parent_life_id);

-- -----------------------------------------------------------------------------
-- 2. TABELA DE ENCONTROS DE LIFE (public.life_meetings)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.life_meetings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
    life_id UUID NOT NULL REFERENCES public.lifes(id) ON DELETE CASCADE,
    meeting_date DATE NOT NULL DEFAULT CURRENT_DATE,
    topic TEXT NOT NULL,
    notes TEXT,
    visitors_count INTEGER NOT NULL DEFAULT 0 CHECK (visitors_count >= 0),
    created_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_life_meetings_church_id ON public.life_meetings(church_id);
CREATE INDEX IF NOT EXISTS idx_life_meetings_life_date ON public.life_meetings(life_id, meeting_date DESC);

ALTER TABLE public.life_meetings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_meetings_select_isolation" ON public.life_meetings;
CREATE POLICY "life_meetings_select_isolation" ON public.life_meetings
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "life_meetings_modify_isolation" ON public.life_meetings;
CREATE POLICY "life_meetings_modify_isolation" ON public.life_meetings
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.life_meetings TO authenticated;
GRANT ALL ON TABLE public.life_meetings TO service_role;

-- -----------------------------------------------------------------------------
-- 3. TABELA DE PRESENÇAS EM ENCONTROS DE LIFE (public.life_meeting_attendances)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.life_meeting_attendances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
    meeting_id UUID NOT NULL REFERENCES public.life_meetings(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    present BOOLEAN NOT NULL DEFAULT true,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT life_meeting_attendances_meeting_person_unique UNIQUE (meeting_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_life_meeting_attendances_church_id ON public.life_meeting_attendances(church_id);
CREATE INDEX IF NOT EXISTS idx_life_meeting_attendances_meeting_id ON public.life_meeting_attendances(meeting_id);
CREATE INDEX IF NOT EXISTS idx_life_meeting_attendances_person_id ON public.life_meeting_attendances(person_id);

ALTER TABLE public.life_meeting_attendances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_meeting_attendances_select_isolation" ON public.life_meeting_attendances;
CREATE POLICY "life_meeting_attendances_select_isolation" ON public.life_meeting_attendances
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "life_meeting_attendances_modify_isolation" ON public.life_meeting_attendances;
CREATE POLICY "life_meeting_attendances_modify_isolation" ON public.life_meeting_attendances
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.life_meeting_attendances TO authenticated;
GRANT ALL ON TABLE public.life_meeting_attendances TO service_role;

-- -----------------------------------------------------------------------------
-- 4. TIPOS DE EVENTOS CANÔNICOS NA JORNADA (category = 'relationship')
-- -----------------------------------------------------------------------------
INSERT INTO public.journey_event_types (
    id, church_id, internal_key, display_name, description,
    category, icon_name, color_hex, affects_journey, is_system, is_active, settings, created_at, updated_at
)
VALUES
    (
        '40000000-0000-4000-8000-000000000004',
        NULL,
        'life_meeting_recorded',
        'Presença em Encontro de Life',
        'Registro de participação presencial em encontro de Pequeno Grupo / Life.',
        'relationship',
        'Users',
        '#122B4A',
        false,
        true,
        true,
        '{}'::jsonb,
        now(),
        now()
    ),
    (
        '40000000-0000-4000-8000-000000000005',
        NULL,
        'life_multiplied',
        'Multiplicação de Life Group',
        'Envio e integração em novo Pequeno Grupo gerado por multiplicação.',
        'relationship',
        'Sparkles',
        '#C4A35A',
        false,
        true,
        true,
        '{}'::jsonb,
        now(),
        now()
    )
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
    display_name = EXCLUDED.display_name,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    icon_name = EXCLUDED.icon_name,
    color_hex = EXCLUDED.color_hex,
    is_system = true,
    is_active = true,
    updated_at = now();

-- -----------------------------------------------------------------------------
-- 5. RPC: record_life_meeting_with_attendance
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_life_meeting_with_attendance(
    p_life_id UUID,
    p_meeting_date DATE,
    p_topic TEXT,
    p_notes TEXT DEFAULT NULL,
    p_visitors_count INTEGER DEFAULT 0,
    p_attendances JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_membership RECORD;
    v_life RECORD;
    v_clean_topic TEXT := pg_catalog.btrim(coalesce(p_topic, ''));
    v_clean_notes TEXT := nullif(pg_catalog.btrim(coalesce(p_notes, '')), '');
    v_visitors_cnt INTEGER := greatest(0, coalesce(p_visitors_count, 0));
    v_meeting_date DATE := coalesce(p_meeting_date, CURRENT_DATE);
    v_meeting_id UUID;
    v_event_type_id UUID;
    v_att JSONB;
    v_att_person_id UUID;
    v_att_present BOOLEAN;
    v_att_notes TEXT;
    v_present_count INTEGER := 0;
    v_absent_count INTEGER := 0;
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    IF v_clean_topic = '' THEN
        RAISE EXCEPTION 'Informe o tema do encontro.' USING ERRCODE = 'MC400';
    END IF;

    SELECT l.id, l.church_id, l.name, l.leader_person_id, l.co_leader_person_id
    INTO v_life
    FROM public.lifes l
    WHERE l.id = p_life_id;

    IF v_life.id IS NULL THEN
        RAISE EXCEPTION 'Pequeno grupo não encontrado.' USING ERRCODE = 'MC404';
    END IF;

    SELECT cm.id, cm.church_id, cm.person_id, cm.role
    INTO v_membership
    FROM public.church_memberships cm
    JOIN public.user_profiles up ON up.auth_user_id = cm.auth_user_id AND up.status = 'active'
    WHERE cm.auth_user_id = v_auth_uid
      AND cm.church_id = v_life.church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
    LIMIT 1;

    IF v_membership.id IS NULL THEN
        RAISE EXCEPTION 'Permissão insuficiente para registrar encontro neste grupo.' USING ERRCODE = 'MC403';
    END IF;

    IF v_membership.role = 'leader' AND NOT (
        v_life.leader_person_id = v_membership.person_id
        OR v_life.co_leader_person_id = v_membership.person_id
    ) THEN
        RAISE EXCEPTION 'Líderes só podem registrar encontros dos seus próprios grupos.' USING ERRCODE = 'MC403';
    END IF;

    INSERT INTO public.life_meetings (
        church_id,
        life_id,
        meeting_date,
        topic,
        notes,
        visitors_count,
        created_by_user_id,
        created_at,
        updated_at
    ) VALUES (
        v_life.church_id,
        v_life.id,
        v_meeting_date,
        v_clean_topic,
        v_clean_notes,
        v_visitors_cnt,
        v_auth_uid,
        now(),
        now()
    )
    RETURNING id INTO v_meeting_id;

    SELECT jet.id INTO v_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.internal_key = 'life_meeting_recorded'
      AND (jet.church_id = v_life.church_id OR jet.church_id IS NULL)
      AND jet.is_active = true
    ORDER BY (jet.church_id = v_life.church_id) DESC
    LIMIT 1;

    IF jsonb_typeof(coalesce(p_attendances, '[]'::jsonb)) = 'array' THEN
        FOR v_att IN SELECT value FROM jsonb_array_elements(coalesce(p_attendances, '[]'::jsonb))
        LOOP
            BEGIN
                v_att_person_id := (v_att->>'person_id')::UUID;
            EXCEPTION WHEN invalid_text_representation THEN
                v_att_person_id := NULL;
            END;

            IF v_att_person_id IS NULL THEN
                CONTINUE;
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.people p
                WHERE p.id = v_att_person_id
                  AND p.church_id = v_life.church_id
                  AND p.situation <> 'archived'
            ) THEN
                CONTINUE;
            END IF;

            v_att_present := coalesce((v_att->>'present')::BOOLEAN, false);
            v_att_notes := nullif(pg_catalog.btrim(coalesce(v_att->>'notes', '')), '');

            INSERT INTO public.life_meeting_attendances (
                church_id,
                meeting_id,
                person_id,
                present,
                notes
            ) VALUES (
                v_life.church_id,
                v_meeting_id,
                v_att_person_id,
                v_att_present,
                v_att_notes
            )
            ON CONFLICT (meeting_id, person_id)
            DO UPDATE SET
                present = EXCLUDED.present,
                notes = EXCLUDED.notes;

            IF v_att_present THEN
                v_present_count := v_present_count + 1;
                IF v_event_type_id IS NOT NULL THEN
                    INSERT INTO public.journey_events (
                        church_id,
                        person_id,
                        event_type_id,
                        title,
                        description,
                        occurred_at,
                        origin,
                        source_table,
                        source_record_id,
                        created_by_person_id,
                        visibility,
                        status,
                        metadata
                    ) VALUES (
                        v_life.church_id,
                        v_att_person_id,
                        v_event_type_id,
                        'Encontro no Life: ' || v_life.name,
                        'Tema: ' || v_clean_topic || ' (' || to_char(v_meeting_date, 'DD/MM/YYYY') || ')',
                        (v_meeting_date::timestamp AT TIME ZONE 'UTC'),
                        'small_groups',
                        'life_meetings',
                        v_meeting_id::text,
                        v_membership.person_id,
                        'leaders',
                        'valid',
                        jsonb_build_object(
                            'life_id', v_life.id,
                            'meeting_id', v_meeting_id,
                            'meeting_date', v_meeting_date
                        )
                    );
                END IF;
            ELSE
                v_absent_count := v_absent_count + 1;
            END IF;
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'meeting_id', v_meeting_id,
        'life_id', v_life.id,
        'present_count', v_present_count,
        'absent_count', v_absent_count,
        'visitors_count', v_visitors_cnt
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.record_life_meeting_with_attendance(UUID, DATE, TEXT, TEXT, INTEGER, JSONB) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_life_meeting_with_attendance(UUID, DATE, TEXT, TEXT, INTEGER, JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_life_meeting_with_attendance(UUID, DATE, TEXT, TEXT, INTEGER, JSONB) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. RPC: multiply_life_group
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.multiply_life_group(
    p_source_life_id UUID,
    p_new_name TEXT,
    p_new_leader_person_id UUID DEFAULT NULL,
    p_neighborhood TEXT DEFAULT NULL,
    p_meeting_day TEXT DEFAULT 'quarta',
    p_meeting_time TEXT DEFAULT '20:00',
    p_member_person_ids UUID[] DEFAULT ARRAY[]::UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_membership RECORD;
    v_source RECORD;
    v_clean_name TEXT := pg_catalog.btrim(coalesce(p_new_name, ''));
    v_clean_neighborhood TEXT := nullif(pg_catalog.btrim(coalesce(p_neighborhood, '')), '');
    v_clean_day TEXT := coalesce(nullif(pg_catalog.btrim(coalesce(p_meeting_day, '')), ''), 'quarta');
    v_clean_time TEXT := coalesce(nullif(pg_catalog.btrim(coalesce(p_meeting_time, '')), ''), '20:00');
    v_new_life_id UUID;
    v_event_type_id UUID;
    v_member_id UUID;
    v_transferred_count INTEGER := 0;
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.' USING ERRCODE = 'MC401';
    END IF;

    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Informe o nome do novo Life multiplicado.' USING ERRCODE = 'MC400';
    END IF;

    SELECT l.id, l.church_id, l.name, l.leader_person_id, l.co_leader_person_id, l.neighborhood, l.meeting_day, l.meeting_time
    INTO v_source
    FROM public.lifes l
    WHERE l.id = p_source_life_id;

    IF v_source.id IS NULL THEN
        RAISE EXCEPTION 'Grupo de origem não encontrado.' USING ERRCODE = 'MC404';
    END IF;

    SELECT cm.id, cm.church_id, cm.person_id, cm.role
    INTO v_membership
    FROM public.church_memberships cm
    JOIN public.user_profiles up ON up.auth_user_id = cm.auth_user_id AND up.status = 'active'
    WHERE cm.auth_user_id = v_auth_uid
      AND cm.church_id = v_source.church_id
      AND cm.status = 'active'
      AND cm.accepted_at IS NOT NULL
      AND cm.role IN ('owner', 'administrator', 'pastor', 'leader')
    LIMIT 1;

    IF v_membership.id IS NULL THEN
        RAISE EXCEPTION 'Permissão insuficiente para multiplicar este grupo.' USING ERRCODE = 'MC403';
    END IF;

    IF v_membership.role = 'leader' AND NOT (
        v_source.leader_person_id = v_membership.person_id
        OR v_source.co_leader_person_id = v_membership.person_id
    ) THEN
        RAISE EXCEPTION 'Líderes só podem multiplicar grupos sob sua liderança.' USING ERRCODE = 'MC403';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.lifes ex
        WHERE ex.church_id = v_source.church_id
          AND lower(pg_catalog.btrim(ex.name)) = lower(v_clean_name)
    ) THEN
        RAISE EXCEPTION 'Já existe um grupo com este nome nesta igreja.' USING ERRCODE = 'MC409';
    END IF;

    IF p_new_leader_person_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = p_new_leader_person_id
          AND p.church_id = v_source.church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION 'Líder selecionado não pertence à igreja ativa.' USING ERRCODE = 'MC400';
    END IF;

    INSERT INTO public.lifes (
        church_id,
        name,
        leader_person_id,
        neighborhood,
        meeting_day,
        meeting_time,
        is_active,
        parent_life_id,
        multiplied_at,
        metadata,
        created_at,
        updated_at
    ) VALUES (
        v_source.church_id,
        v_clean_name,
        p_new_leader_person_id,
        coalesce(v_clean_neighborhood, v_source.neighborhood),
        v_clean_day,
        v_clean_time,
        true,
        v_source.id,
        now(),
        jsonb_build_object(
            'multiplied_from_life_id', v_source.id,
            'multiplied_from_life_name', v_source.name
        ),
        now(),
        now()
    )
    RETURNING id INTO v_new_life_id;

    SELECT jet.id INTO v_event_type_id
    FROM public.journey_event_types jet
    WHERE jet.internal_key = 'life_multiplied'
      AND (jet.church_id = v_source.church_id OR jet.church_id IS NULL)
      AND jet.is_active = true
    ORDER BY (jet.church_id = v_source.church_id) DESC
    LIMIT 1;

    -- Garante novo líder como membro ativo com papel 'leader'
    IF p_new_leader_person_id IS NOT NULL THEN
        INSERT INTO public.life_members (life_id, person_id, role, joined_at)
        VALUES (v_new_life_id, p_new_leader_person_id, 'leader', now())
        ON CONFLICT (life_id, person_id) DO UPDATE SET role = 'leader';

        DELETE FROM public.life_members
        WHERE life_id = v_source.id
          AND person_id = p_new_leader_person_id;
    END IF;

    -- Transfere os membros selecionados preservando histórico de life_meeting_attendances e journey_events
    IF p_member_person_ids IS NOT NULL AND array_length(p_member_person_ids, 1) > 0 THEN
        FOREACH v_member_id IN ARRAY p_member_person_ids
        LOOP
            IF NOT EXISTS (
                SELECT 1 FROM public.people p
                WHERE p.id = v_member_id
                  AND p.church_id = v_source.church_id
                  AND p.situation <> 'archived'
            ) THEN
                CONTINUE;
            END IF;

            INSERT INTO public.life_members (life_id, person_id, role, joined_at)
            VALUES (
                v_new_life_id,
                v_member_id,
                CASE WHEN v_member_id = p_new_leader_person_id THEN 'leader' ELSE 'member' END,
                now()
            )
            ON CONFLICT (life_id, person_id) DO NOTHING;

            DELETE FROM public.life_members
            WHERE life_id = v_source.id
              AND person_id = v_member_id;

            v_transferred_count := v_transferred_count + 1;

            IF v_event_type_id IS NOT NULL THEN
                INSERT INTO public.journey_events (
                    church_id,
                    person_id,
                    event_type_id,
                    title,
                    description,
                    occurred_at,
                    origin,
                    source_table,
                    source_record_id,
                    created_by_person_id,
                    visibility,
                    status,
                    metadata
                ) VALUES (
                    v_source.church_id,
                    v_member_id,
                    v_event_type_id,
                    'Multiplicação de Life: ' || v_clean_name,
                    'Transferido do grupo ' || v_source.name || ' na multiplicação.',
                    now(),
                    'small_groups',
                    'lifes',
                    v_new_life_id::text,
                    v_membership.person_id,
                    'leaders',
                    'valid',
                    jsonb_build_object(
                        'source_life_id', v_source.id,
                        'new_life_id', v_new_life_id
                    )
                );
            END IF;
        END LOOP;
    END IF;

    -- Garante registro na jornada do novo líder caso não estivesse na lista de transferidos
    IF p_new_leader_person_id IS NOT NULL
       AND (p_member_person_ids IS NULL OR NOT (p_new_leader_person_id = ANY(p_member_person_ids)))
       AND v_event_type_id IS NOT NULL
    THEN
        INSERT INTO public.journey_events (
            church_id,
            person_id,
            event_type_id,
            title,
            description,
            occurred_at,
            origin,
            source_table,
            source_record_id,
            created_by_person_id,
            visibility,
            status,
            metadata
        ) VALUES (
            v_source.church_id,
            p_new_leader_person_id,
            v_event_type_id,
            'Liderança de novo Life multiplicado: ' || v_clean_name,
            'Novo grupo originado de ' || v_source.name || '.',
            now(),
            'small_groups',
            'lifes',
            v_new_life_id::text,
            v_membership.person_id,
            'leaders',
            'valid',
            jsonb_build_object(
                'source_life_id', v_source.id,
                'new_life_id', v_new_life_id
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'new_life_id', v_new_life_id,
        'new_life_name', v_clean_name,
        'source_life_id', v_source.id,
        'transferred_count', v_transferred_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.multiply_life_group(UUID, TEXT, UUID, TEXT, TEXT, TEXT, UUID[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.multiply_life_group(UUID, TEXT, UUID, TEXT, TEXT, TEXT, UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.multiply_life_group(UUID, TEXT, UUID, TEXT, TEXT, TEXT, UUID[]) TO authenticated, service_role;

-- ==============================================================================
-- ===== [32/36] supabase/proposed_migrations/202611210008_scales_courses_events_full_workflow.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO: 202611210008_scales_courses_events_full_workflow.sql
-- FASES 6, 7 E 8 — Escalas Ministeriais, Cursos & Formação, Eventos & Check-in
-- OBJETIVO:
--   1. Consolidar/promover public.ministry_scales e public.scale_assignments
--      com confirmation_status ('pending','confirmed','declined','substituted') e RLS.
--   2. Consolidar/promover public.courses, public.course_modules e
--      public.course_enrollments (progresso granular + conclusão) com RLS.
--   3. Consolidar/promover public.events e public.event_registrations
--      (check-in rápido + suporte a visitantes e check-in infantil) com RLS.
-- ==============================================================================


-- =============================================================================
-- 1. ESCALAS MINISTERIAIS (ministry_scales & scale_assignments)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.ministry_scales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    ministry_id UUID NOT NULL REFERENCES public.ministries(id) ON DELETE CASCADE,
    event_name TEXT NOT NULL,
    event_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    status TEXT NOT NULL DEFAULT 'published',
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.scale_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scale_id UUID NOT NULL REFERENCES public.ministry_scales(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    role_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    confirmation_status TEXT NOT NULL DEFAULT 'pending',
    substituted_by_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    confirmed_at TIMESTAMPTZ NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT scale_assignments_unique_assignment UNIQUE (scale_id, person_id, role_name)
);

ALTER TABLE public.scale_assignments
    ADD COLUMN IF NOT EXISTS church_id UUID REFERENCES public.churches(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS confirmation_status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS substituted_by_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ NULL;

UPDATE public.scale_assignments sa
SET church_id = ms.church_id
FROM public.ministry_scales ms
WHERE sa.scale_id = ms.id
  AND sa.church_id IS NULL;

UPDATE public.scale_assignments
SET confirmation_status = CASE
    WHEN status IN ('pending', 'confirmed', 'declined', 'substituted') THEN status
    WHEN status = 'assigned' THEN 'pending'
    ELSE 'pending'
END
WHERE confirmation_status NOT IN ('pending', 'confirmed', 'declined', 'substituted')
   OR (confirmation_status = 'pending' AND status IN ('confirmed', 'declined', 'substituted'));

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'scale_assignments_confirmation_status_check'
    ) THEN
        ALTER TABLE public.scale_assignments
            ADD CONSTRAINT scale_assignments_confirmation_status_check
            CHECK (confirmation_status IN ('pending', 'confirmed', 'declined', 'substituted'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_scales_church_date ON public.ministry_scales(church_id, event_date);
CREATE INDEX IF NOT EXISTS idx_scales_ministry_id ON public.ministry_scales(ministry_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_scale_id ON public.scale_assignments(scale_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_person_id ON public.scale_assignments(person_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_church_id ON public.scale_assignments(church_id);

ALTER TABLE public.ministry_scales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ministry_scales_select_isolation" ON public.ministry_scales;
CREATE POLICY "ministry_scales_select_isolation" ON public.ministry_scales
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "ministry_scales_modify_isolation" ON public.ministry_scales;
CREATE POLICY "ministry_scales_modify_isolation" ON public.ministry_scales
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
        )
    );

DROP POLICY IF EXISTS "scale_assignments_select_isolation" ON public.scale_assignments;
CREATE POLICY "scale_assignments_select_isolation" ON public.scale_assignments
    FOR SELECT TO authenticated
    USING (
        scale_id IN (SELECT id FROM public.ministry_scales)
    );

DROP POLICY IF EXISTS "scale_assignments_modify_isolation" ON public.scale_assignments;
CREATE POLICY "scale_assignments_modify_isolation" ON public.scale_assignments
    FOR ALL TO authenticated
    USING (
        scale_id IN (
            SELECT ms.id FROM public.ministry_scales ms
            WHERE ms.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
            )
        )
    )
    WITH CHECK (
        scale_id IN (
            SELECT ms.id FROM public.ministry_scales ms
            WHERE ms.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ministry_scales TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scale_assignments TO authenticated;
GRANT ALL ON TABLE public.ministry_scales TO service_role;
GRANT ALL ON TABLE public.scale_assignments TO service_role;

-- =============================================================================
-- 2. CURSOS & FORMAÇÃO DE LÍDERES (courses, course_modules, course_enrollments)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    instructor_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    workload_hours INTEGER DEFAULT 4,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.courses
    ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'leadership',
    ADD COLUMN IF NOT EXISTS target_role TEXT NOT NULL DEFAULT 'leader';

CREATE TABLE IF NOT EXISTS public.course_modules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    order_index INTEGER NOT NULL DEFAULT 1,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.course_enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'enrolled',
    completed_at TIMESTAMPTZ,
    grade NUMERIC(4,2),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT course_enrollments_unique UNIQUE (course_id, person_id)
);

ALTER TABLE public.course_enrollments
    ADD COLUMN IF NOT EXISTS completed_module_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    ADD COLUMN IF NOT EXISTS progress_percent INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'course_enrollments_progress_check'
    ) THEN
        ALTER TABLE public.course_enrollments
            ADD CONSTRAINT course_enrollments_progress_check
            CHECK (progress_percent >= 0 AND progress_percent <= 100);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_courses_church ON public.courses(church_id);
CREATE INDEX IF NOT EXISTS idx_course_modules_course ON public.course_modules(course_id, order_index);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_person ON public.course_enrollments(person_id);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_course ON public.course_enrollments(course_id);

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "courses_select_isolation" ON public.courses;
CREATE POLICY "courses_select_isolation" ON public.courses
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "courses_modify_isolation" ON public.courses;
CREATE POLICY "courses_modify_isolation" ON public.courses
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS "course_modules_select_isolation" ON public.course_modules;
CREATE POLICY "course_modules_select_isolation" ON public.course_modules
    FOR SELECT TO authenticated
    USING (
        course_id IN (SELECT id FROM public.courses)
    );

DROP POLICY IF EXISTS "course_modules_modify_isolation" ON public.course_modules;
CREATE POLICY "course_modules_modify_isolation" ON public.course_modules
    FOR ALL TO authenticated
    USING (
        course_id IN (
            SELECT c.id FROM public.courses c
            WHERE c.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    )
    WITH CHECK (
        course_id IN (
            SELECT c.id FROM public.courses c
            WHERE c.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

DROP POLICY IF EXISTS "course_enrollments_select_isolation" ON public.course_enrollments;
CREATE POLICY "course_enrollments_select_isolation" ON public.course_enrollments
    FOR SELECT TO authenticated
    USING (
        course_id IN (SELECT id FROM public.courses)
    );

DROP POLICY IF EXISTS "course_enrollments_modify_isolation" ON public.course_enrollments;
CREATE POLICY "course_enrollments_modify_isolation" ON public.course_enrollments
    FOR ALL TO authenticated
    USING (
        course_id IN (
            SELECT c.id FROM public.courses c
            WHERE c.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    )
    WITH CHECK (
        course_id IN (
            SELECT c.id FROM public.courses c
            WHERE c.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.courses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_enrollments TO authenticated;
GRANT ALL ON TABLE public.courses TO service_role;
GRANT ALL ON TABLE public.course_modules TO service_role;
GRANT ALL ON TABLE public.course_enrollments TO service_role;

-- =============================================================================
-- 3. EVENTOS & CHECK-IN RÁPIDO (events & event_registrations)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    event_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME,
    location TEXT,
    max_capacity INTEGER,
    requires_registration BOOLEAN NOT NULL DEFAULT true,
    is_published BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'general',
    ADD COLUMN IF NOT EXISTS allows_visitor_checkin BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.event_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'confirmed',
    checked_in_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT event_registrations_unique_person UNIQUE (event_id, person_id)
);

ALTER TABLE public.event_registrations
    ADD COLUMN IF NOT EXISTS is_visitor BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS is_child BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS guardian_name TEXT,
    ADD COLUMN IF NOT EXISTS checked_in_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_events_church_date ON public.events(church_id, event_date);
CREATE INDEX IF NOT EXISTS idx_event_registrations_event ON public.event_registrations(event_id);

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "events_select_isolation" ON public.events;
CREATE POLICY "events_select_isolation" ON public.events
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "events_modify_isolation" ON public.events;
CREATE POLICY "events_modify_isolation" ON public.events
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS "event_registrations_select_isolation" ON public.event_registrations;
CREATE POLICY "event_registrations_select_isolation" ON public.event_registrations
    FOR SELECT TO authenticated
    USING (
        event_id IN (SELECT id FROM public.events)
    );

DROP POLICY IF EXISTS "event_registrations_modify_isolation" ON public.event_registrations;
CREATE POLICY "event_registrations_modify_isolation" ON public.event_registrations
    FOR ALL TO authenticated
    USING (
        event_id IN (
            SELECT ev.id FROM public.events ev
            WHERE ev.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    )
    WITH CHECK (
        event_id IN (
            SELECT ev.id FROM public.events ev
            WHERE ev.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_registrations TO authenticated;
GRANT ALL ON TABLE public.events TO service_role;
GRANT ALL ON TABLE public.event_registrations TO service_role;

-- ==============================================================================
-- ===== [33/36] supabase/proposed_migrations/202611210009_church_financial_core.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO: 202611210009_church_financial_core.sql
-- FASE 14 — Módulo Financeiro da Igreja (Isolado e Estritamente Restrito)
-- OBJETIVO:
--   1. Criar public.financial_categories, public.financial_cost_centers e
--      public.financial_transactions com isolamento por church_id.
--   2. Função helper public.has_church_financial_access(uuid) restrita a
--      owner, administrator ou vínculo ativo com metadata->>'financial_access' = 'true'.
--      (Nunca visível para líderes comuns, cuidadores, discipuladores ou membros.)
--   3. Ativar RLS estrita em todas as tabelas financeiras.
-- ==============================================================================


-- -----------------------------------------------------------------------------
-- 1. FUNÇÃO DE AUTORIZAÇÃO FINANCEIRA ISOLADA POR IGREJA
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_church_financial_access(target_church_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.church_memberships cm
        JOIN public.user_profiles up
          ON up.auth_user_id = cm.auth_user_id
         AND up.status = 'active'
        WHERE cm.auth_user_id = auth.uid()
          AND cm.church_id = target_church_id
          AND cm.status = 'active'
          AND cm.accepted_at IS NOT NULL
          AND (
              cm.role IN ('owner', 'administrator')
              OR coalesce(cm.metadata->>'financial_access', 'false') = 'true'
          )
    );
$$;

REVOKE ALL ON FUNCTION public.has_church_financial_access(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.has_church_financial_access(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.has_church_financial_access(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. CATEGORIAS FINANCEIRAS (public.financial_categories)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_categories_church_name_type
    ON public.financial_categories(church_id, lower(name), type);
CREATE INDEX IF NOT EXISTS idx_financial_categories_church
    ON public.financial_categories(church_id);

ALTER TABLE public.financial_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial_categories_isolation" ON public.financial_categories;
CREATE POLICY "financial_categories_isolation" ON public.financial_categories
    FOR ALL TO authenticated
    USING (public.has_church_financial_access(church_id))
    WITH CHECK (public.has_church_financial_access(church_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_categories TO authenticated;
GRANT ALL ON TABLE public.financial_categories TO service_role;

-- -----------------------------------------------------------------------------
-- 3. CENTROS DE CUSTO (public.financial_cost_centers)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_cost_centers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_cost_centers_church_name
    ON public.financial_cost_centers(church_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_financial_cost_centers_church
    ON public.financial_cost_centers(church_id);

ALTER TABLE public.financial_cost_centers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial_cost_centers_isolation" ON public.financial_cost_centers;
CREATE POLICY "financial_cost_centers_isolation" ON public.financial_cost_centers
    FOR ALL TO authenticated
    USING (public.has_church_financial_access(church_id))
    WITH CHECK (public.has_church_financial_access(church_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_cost_centers TO authenticated;
GRANT ALL ON TABLE public.financial_cost_centers TO service_role;

-- -----------------------------------------------------------------------------
-- 4. LANÇAMENTOS FINANCEIROS (public.financial_transactions)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    category_id UUID REFERENCES public.financial_categories(id) ON DELETE SET NULL,
    cost_center_id UUID REFERENCES public.financial_cost_centers(id) ON DELETE SET NULL,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    description TEXT NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'pix' CHECK (payment_method IN ('pix', 'cash', 'card', 'transfer', 'boleto', 'other')),
    status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('pending', 'paid', 'cancelled')),
    created_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_financial_transactions_church_date
    ON public.financial_transactions(church_id, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_financial_transactions_status
    ON public.financial_transactions(church_id, status);

ALTER TABLE public.financial_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial_transactions_isolation" ON public.financial_transactions;
CREATE POLICY "financial_transactions_isolation" ON public.financial_transactions
    FOR ALL TO authenticated
    USING (public.has_church_financial_access(church_id))
    WITH CHECK (public.has_church_financial_access(church_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_transactions TO authenticated;
GRANT ALL ON TABLE public.financial_transactions TO service_role;

-- ==============================================================================
-- ===== [34/36] supabase/proposed_migrations/202611210011_mobile_device_push_tokens.sql =====
-- ==============================================================================
-- =============================================================================
-- Migration: 202611210011_mobile_device_push_tokens.sql
-- Objetivo:  Armazenar tokens Expo Push por usuário, igreja ativa e dispositivo
--            Android/iOS com isolamento estrito por auth.uid() e church_id.
-- Ambiente:  Staging (shdtswqrwrqyzrcvwcgu) — NÃO executar em Produção sem aprovação.
-- =============================================================================


CREATE TABLE IF NOT EXISTS public.device_push_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    auth_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    expo_push_token TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
    device_name TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT device_push_tokens_user_token_unique UNIQUE (auth_user_id, expo_push_token)
);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_church_active
    ON public.device_push_tokens(church_id, is_active);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_user_active
    ON public.device_push_tokens(auth_user_id, is_active);

ALTER TABLE public.device_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "device_push_tokens_select_own" ON public.device_push_tokens;
CREATE POLICY "device_push_tokens_select_own"
    ON public.device_push_tokens
    FOR SELECT
    TO authenticated
    USING (
        auth.uid() = auth_user_id
        AND church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "device_push_tokens_insert_own" ON public.device_push_tokens;
CREATE POLICY "device_push_tokens_insert_own"
    ON public.device_push_tokens
    FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = auth_user_id
        AND church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "device_push_tokens_update_own" ON public.device_push_tokens;
CREATE POLICY "device_push_tokens_update_own"
    ON public.device_push_tokens
    FOR UPDATE
    TO authenticated
    USING (
        auth.uid() = auth_user_id
        AND church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
        )
    )
    WITH CHECK (
        auth.uid() = auth_user_id
        AND church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "device_push_tokens_delete_own" ON public.device_push_tokens;
CREATE POLICY "device_push_tokens_delete_own"
    ON public.device_push_tokens
    FOR DELETE
    TO authenticated
    USING (auth.uid() = auth_user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.device_push_tokens TO authenticated;
GRANT ALL ON TABLE public.device_push_tokens TO service_role;

-- ==============================================================================
-- ===== [35/36] supabase/proposed_migrations/202611210014_church_onboarding_links_and_drafts.sql =====
-- ==============================================================================
-- ==============================================================================
-- MIGRAÇÃO PROPOSTA: 202611210014_church_onboarding_links_and_drafts.sql
-- OBJETIVO:
--   Criar tabela idempotente public.church_onboarding_links para links únicos de
--   onboarding (/onboarding/[token]) com escopo estrito por church_id, hash
--   SHA-256 do token, expiração, revogação e persistência de rascunho/resumo
--   de importação (JSONB).
--
-- OBS: Aplicar em Staging (shdtswqrwrqyzrcvwcgu) e, somente após janela
--      aprovada, em Produção (tzhtvtgzxlfdmeupcgpg). Não contém dados fictícios.
-- ==============================================================================


CREATE TABLE IF NOT EXISTS public.church_onboarding_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    token_hash BYTEA NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    label TEXT,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '14 days'),
    revoked_at TIMESTAMPTZ,
    revoked_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    draft_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_draft_saved_at TIMESTAMPTZ,
    last_imported_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    last_import_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT church_onboarding_links_token_hash_unique UNIQUE (token_hash),
    CONSTRAINT church_onboarding_links_status_check
        CHECK (status IN ('active', 'completed', 'revoked', 'expired'))
);

CREATE INDEX IF NOT EXISTS idx_church_onboarding_links_church_status
    ON public.church_onboarding_links (church_id, status, expires_at DESC);

ALTER TABLE public.church_onboarding_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_onboarding_links FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.church_onboarding_links FROM PUBLIC;
REVOKE ALL ON TABLE public.church_onboarding_links FROM anon;
REVOKE ALL ON TABLE public.church_onboarding_links FROM authenticated;

DROP POLICY IF EXISTS "church_onboarding_links_select_church_admins" ON public.church_onboarding_links;
CREATE POLICY "church_onboarding_links_select_church_admins"
    ON public.church_onboarding_links
    FOR SELECT
    TO authenticated
    USING (
        public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])
    );

DROP POLICY IF EXISTS "church_onboarding_links_update_church_admins" ON public.church_onboarding_links;
CREATE POLICY "church_onboarding_links_update_church_admins"
    ON public.church_onboarding_links
    FOR UPDATE
    TO authenticated
    USING (
        public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])
    )
    WITH CHECK (
        public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])
    );

GRANT SELECT, UPDATE ON TABLE public.church_onboarding_links TO authenticated;
GRANT ALL ON TABLE public.church_onboarding_links TO service_role;

-- ==============================================================================
-- ===== [36/36] supabase/proposed_migrations/202611240001_journey_nomenclature_and_independent_lifecycle.sql =====
-- ==============================================================================
-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202611240001_journey_nomenclature_and_independent_lifecycle.sql
-- Objetivo:
--   1. Garantir coluna churches.small_group_term (DEFAULT 'Pequeno Grupo') de forma idempotente.
--   2. Corrigir public.start_journey_milestone e public.complete_journey_milestone:
--      - Eliminar o bloqueio linear "A etapa informada não é a etapa atual da jornada."
--        permitindo concluir qualquer etapa ativa em andamento (status = 'in_progress')
--        ou apontada em current_milestone_id, e inserir person_journey_milestones se ausente.
--      - Bloquear estritamente início e conclusão manuais para marcos de Teste de Dons
--        ('spiritual_gifts_test', 'spiritual_gifts', 'descobrir_dons', completion_type = 'spiritual_gifts_test').
--      - Pular marcos de Teste de Dons ao definir next_milestone_id / auto-início.
--      - Resolver v_event_type_id NOT NULL antes de inserir em journey_events.
--      - Resolver completed_by válido em public.people antes de gravar FK.
--   3. Atualizar public.apply_journey_model_template para usar churches.small_group_term
--      no Padrão Nacional e restringir "Life" exclusivamente ao modelo Paz Church.
-- ==============================================================================


ALTER TABLE public.churches
  ADD COLUMN IF NOT EXISTS small_group_term TEXT NOT NULL DEFAULT 'Pequeno Grupo';

CREATE OR REPLACE FUNCTION public.start_journey_milestone(
  target_person_journey_id uuid,
  target_milestone_id uuid
)
RETURNS TABLE(
  person_journey_id uuid,
  person_id uuid,
  church_id uuid,
  started_milestone_id uuid,
  started_milestone_name text,
  milestone_status text,
  progress_percent numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_model_id uuid;
  resolved_journey_status text;

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;
  current_milestone_key text;
  current_completion_type text;

  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para iniciar uma etapa.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id,
    pj.status
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id,
    resolved_journey_status
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para iniciar esta etapa.';
  end if;

  if resolved_journey_status not in ('active', 'not_started', 'in_progress') then
    raise exception 'Somente uma jornada ativa pode ter etapas iniciadas.';
  end if;

  select
    jm.display_name,
    jm.internal_key,
    jm.completion_type
  into
    current_milestone_name,
    current_milestone_key,
    current_completion_type
  from public.journey_milestones jm
  where jm.id = target_milestone_id
    and (resolved_journey_model_id is null or jm.journey_model_id = resolved_journey_model_id)
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  if lower(replace(replace(coalesce(current_milestone_key, ''), '-', '_'), ' ', '_')) in (
       'spiritual_gifts_test', 'spiritual_gifts', 'gifts_test',
       'descobrir_dons', 'descoberta_de_dons', 'descoberta_dons',
       'teste_de_dons', 'teste_dons', 'dons', 'dons_espirituais', 'dons_ministeriais',
       'calling_discovery', 'descoberta_do_chamado', 'descoberta_chamado', 'descobrir_chamado', 'chamado'
     )
     or lower(coalesce(current_completion_type, 'manual')) in ('spiritual_gifts_test', 'gifts_test')
     or translate(lower(coalesce(current_milestone_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
        ~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)' then
    raise exception 'Esta etapa é concluída automaticamente quando o membro finaliza o Teste de Dons Espirituais e não pode ser iniciada manualmente. Direcione o membro para responder ao questionário oficial.';
  end if;

  select pjm.id, pjm.status
  into current_milestone_state_id, current_milestone_status
  from public.person_journey_milestones pjm
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update;

  if found then
    if current_milestone_status = 'completed' then
      raise exception 'Esta etapa já foi concluída anteriormente.';
    end if;

    update public.person_journey_milestones
    set
      status = 'in_progress',
      started_at = coalesce(started_at, now()),
      updated_at = now()
    where id = current_milestone_state_id;
  else
    insert into public.person_journey_milestones (
      person_journey_id,
      milestone_id,
      status,
      started_at,
      updated_at
    ) values (
      target_person_journey_id,
      target_milestone_id,
      'in_progress',
      now(),
      now()
    );
  end if;

  update public.person_journeys
  set
    status = 'active',
    current_milestone_id = target_milestone_id,
    updated_at = now()
  where id = target_person_journey_id;

  select count(*) into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and coalesce(jm.is_required, true) = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    total_milestones_count := 1;
  end if;

  select count(*) into completed_milestones_count
  from public.person_journey_milestones pjm
  join public.journey_milestones jm on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.status = 'completed'
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and coalesce(jm.is_required, true) = true;

  resolved_progress_percent := least(100, round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2));

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    current_milestone_name,
    'in_progress'::text,
    resolved_progress_percent;
end;
$$;

CREATE OR REPLACE FUNCTION public.complete_journey_milestone(
  target_person_journey_id uuid,
  target_milestone_id uuid
)
RETURNS TABLE(
  person_journey_id uuid,
  person_id uuid,
  church_id uuid,
  completed_milestone_id uuid,
  completed_milestone_name text,
  next_milestone_id uuid,
  next_milestone_name text,
  progress_percent numeric,
  journey_completed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_model_id uuid;
  resolved_journey_status text;
  resolved_current_milestone_id uuid;

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;
  current_milestone_key text;
  current_completion_type text;
  current_milestone_position integer;

  resolved_next_milestone_id uuid;
  resolved_next_milestone_name text;
  resolved_actor_person_id uuid;
  resolved_event_type_id uuid;

  open_next_steps_count integer;
  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
  resolved_journey_completed boolean := false;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para concluir uma etapa.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id,
    pj.status,
    pj.current_milestone_id
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id,
    resolved_journey_status,
    resolved_current_milestone_id
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para concluir esta etapa.';
  end if;

  if resolved_journey_status not in ('active', 'not_started', 'in_progress') then
    raise exception 'Somente uma jornada ativa pode avançar de etapa.';
  end if;

  select
    jm.display_name,
    jm.position,
    jm.internal_key,
    jm.completion_type
  into
    current_milestone_name,
    current_milestone_position,
    current_milestone_key,
    current_completion_type
  from public.journey_milestones jm
  where jm.id = target_milestone_id
    and (resolved_journey_model_id is null or jm.journey_model_id = resolved_journey_model_id)
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  -- REGRA P0: Bloqueio estrito no servidor para conclusão manual do Teste de Dons / Descoberta do Chamado
  if lower(replace(replace(coalesce(current_milestone_key, ''), '-', '_'), ' ', '_')) in (
       'spiritual_gifts_test', 'spiritual_gifts', 'gifts_test',
       'descobrir_dons', 'descoberta_de_dons', 'descoberta_dons',
       'teste_de_dons', 'teste_dons', 'dons', 'dons_espirituais', 'dons_ministeriais',
       'calling_discovery', 'descoberta_do_chamado', 'descoberta_chamado', 'descobrir_chamado', 'chamado'
     )
     or lower(coalesce(current_completion_type, 'manual')) in ('spiritual_gifts_test', 'gifts_test')
     or translate(lower(coalesce(current_milestone_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
        ~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)' then
    raise exception 'Esta etapa é concluída automaticamente quando o membro finaliza o Teste de Dons Espirituais. O marco Teste de Dons NÃO pode ser concluído manualmente.';
  end if;

  select pjm.id, pjm.status
  into current_milestone_state_id, current_milestone_status
  from public.person_journey_milestones pjm
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update;

  if found and current_milestone_status = 'completed' then
    raise exception 'Esta etapa já foi concluída anteriormente.';
  end if;

  if coalesce(current_milestone_status, 'pending') <> 'in_progress'
     and resolved_current_milestone_id is distinct from target_milestone_id then
    raise exception 'Somente uma etapa em andamento pode ser concluída.';
  end if;

  -- Valida apenas ações abertas vinculadas especificamente a esta etapa
  select count(*)
  into open_next_steps_count
  from public.next_steps ns
  where ns.church_id = resolved_church_id
    and ns.person_id = resolved_person_id
    and (
      ns.milestone_id = target_milestone_id
      or (ns.milestone_id is null and ns.action_key = current_milestone_key)
    )
    and ns.status in ('pending', 'in_progress');

  if open_next_steps_count > 0 then
    raise exception 'Conclua ou cancele a ação aberta antes de concluir a etapa.';
  end if;

  select p.id
  into resolved_actor_person_id
  from public.church_memberships cm
  join public.people p on p.id = cm.person_id and p.church_id = resolved_church_id
  where cm.auth_user_id = current_auth_user_id
    and cm.church_id = resolved_church_id
    and cm.status = 'active'
  limit 1;

  if current_milestone_state_id is not null then
    update public.person_journey_milestones
    set
      status = 'completed',
      started_at = coalesce(started_at, now()),
      completed_at = now(),
      completion_source = 'manual',
      completed_by = resolved_actor_person_id,
      updated_at = now()
    where id = current_milestone_state_id;
  else
    insert into public.person_journey_milestones (
      person_journey_id,
      milestone_id,
      status,
      started_at,
      completed_at,
      completion_source,
      completed_by,
      updated_at
    ) values (
      target_person_journey_id,
      target_milestone_id,
      'completed',
      now(),
      now(),
      'manual',
      resolved_actor_person_id,
      now()
    );
  end if;

  -- Preserva outra etapa manual que já esteja in_progress ou seleciona a próxima etapa manual pendente (pulando Teste de Dons)
  select jm.id, jm.display_name
  into resolved_next_milestone_id, resolved_next_milestone_name
  from public.person_journey_milestones pjm
  join public.journey_milestones jm on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.status = 'in_progress'
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and lower(replace(replace(coalesce(jm.internal_key, ''), '-', '_'), ' ', '_')) not in (
      'spiritual_gifts_test', 'spiritual_gifts', 'gifts_test',
      'descobrir_dons', 'descoberta_de_dons', 'descoberta_dons',
      'teste_de_dons', 'teste_dons', 'dons', 'dons_espirituais', 'dons_ministeriais',
      'calling_discovery', 'descoberta_do_chamado', 'descoberta_chamado', 'descobrir_chamado', 'chamado'
    )
    and lower(coalesce(jm.completion_type, 'manual')) not in ('spiritual_gifts_test', 'gifts_test')
    and translate(lower(coalesce(jm.display_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
        !~ '(descoberta do chamado|descoberta de chamado|descobrir chamado|teste de dons|descoberta de dons|descobrir dons|dons espirituais|dons ministeriais)'
  order by jm.position asc
  limit 1;

  if resolved_next_milestone_id is null then
    select jm.id, jm.display_name
    into resolved_next_milestone_id, resolved_next_milestone_name
    from public.journey_milestones jm
    left join public.person_journey_milestones pjm
      on pjm.person_journey_id = target_person_journey_id
     and pjm.milestone_id = jm.id
    where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and coalesce(pjm.status, 'pending') <> 'completed'
      and jm.internal_key not in ('spiritual_gifts_test', 'spiritual_gifts', 'descobrir_dons')
      and coalesce(jm.completion_type, 'manual') not in ('spiritual_gifts_test', 'gifts_test')
    order by (jm.position > coalesce(current_milestone_position, 0)) desc, jm.position asc
    limit 1;

    if resolved_next_milestone_id is not null then
      update public.person_journey_milestones
      set
        status = 'in_progress',
        started_at = coalesce(started_at, now()),
        updated_at = now()
      where public.person_journey_milestones.person_journey_id = target_person_journey_id
        and public.person_journey_milestones.milestone_id = resolved_next_milestone_id
        and status = 'pending';

      if not found and not exists (
        select 1 from public.person_journey_milestones
        where public.person_journey_milestones.person_journey_id = target_person_journey_id
          and public.person_journey_milestones.milestone_id = resolved_next_milestone_id
      ) then
        insert into public.person_journey_milestones (
          person_journey_id,
          milestone_id,
          status,
          started_at,
          updated_at
        ) values (
          target_person_journey_id,
          resolved_next_milestone_id,
          'in_progress',
          now(),
          now()
        );
      end if;
    end if;
  end if;

  select count(*)
  into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true
    and coalesce(jm.is_archived, false) = false
    and coalesce(jm.is_required, true) = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    resolved_progress_percent := 0;
  else
    select count(*)
    into completed_milestones_count
    from public.person_journey_milestones pjm
    join public.journey_milestones jm on jm.id = pjm.milestone_id
    where pjm.person_journey_id = target_person_journey_id
      and pjm.status = 'completed'
      and jm.is_active = true
      and coalesce(jm.is_archived, false) = false
      and coalesce(jm.is_required, true) = true;

    resolved_progress_percent := least(100, round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2));
    resolved_journey_completed := completed_milestones_count >= total_milestones_count;
  end if;

  if resolved_journey_completed then
    resolved_next_milestone_id := null;
    resolved_next_milestone_name := null;
    update public.person_journeys
    set
      status = 'completed',
      completed_at = now(),
      current_milestone_id = null,
      progress_percent = 100,
      last_progress_at = now(),
      updated_at = now()
    where id = target_person_journey_id;
  else
    update public.person_journeys
    set
      status = 'active',
      completed_at = null,
      current_milestone_id = resolved_next_milestone_id,
      progress_percent = resolved_progress_percent,
      last_progress_at = now(),
      updated_at = now()
    where id = target_person_journey_id;
  end if;

  select jet.id into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_milestone_completed'
    and jet.is_active = true
    and (jet.church_id is null or jet.church_id = resolved_church_id)
  order by jet.church_id nulls first
  limit 1;

  if resolved_event_type_id is null then
    insert into public.journey_event_types (
      church_id,
      internal_key,
      display_name,
      description,
      category,
      is_system,
      is_active
    ) values (
      null,
      'journey_milestone_completed',
      'Etapa da Jornada Concluída',
      'Etapa ministerial concluída pela liderança.',
      'journey',
      true,
      true
    )
    returning id into resolved_event_type_id;
  end if;

  if resolved_event_type_id is not null then
    insert into public.journey_events (
      church_id,
      person_id,
      person_journey_id,
      event_type_id,
      title,
      description,
      created_by_person_id,
      metadata,
      occurred_at,
      origin,
      visibility,
      status
    ) values (
      resolved_church_id,
      resolved_person_id,
      target_person_journey_id,
      resolved_event_type_id,
      'Etapa concluída: ' || current_milestone_name,
      'Etapa ministerial concluída pela liderança.',
      resolved_actor_person_id,
      jsonb_build_object(
        'completed_milestone_id', target_milestone_id,
        'completed_milestone_name', current_milestone_name,
        'next_milestone_id', resolved_next_milestone_id,
        'next_milestone_name', resolved_next_milestone_name,
        'progress_percent', resolved_progress_percent,
        'journey_completed', resolved_journey_completed,
        'completed_by_auth_user_id', current_auth_user_id
      ),
      now(),
      'manual',
      'person',
      'valid'
    );
  end if;

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    current_milestone_name,
    resolved_next_milestone_id,
    resolved_next_milestone_name,
    resolved_progress_percent,
    resolved_journey_completed;
end;
$$;

CREATE OR REPLACE FUNCTION public.apply_journey_model_template(
  p_church_id UUID,
  p_template_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
  v_term TEXT;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator']) THEN
    RAISE EXCEPTION 'Apenas Proprietários e Administradores podem aplicar templates à jornada da igreja.' USING ERRCODE = 'MC403';
  END IF;

  IF p_template_key NOT IN ('padrao_nacional', 'paz_church', 'quadrangular') THEN
    RAISE EXCEPTION 'Template inválido: "%". Opções: padrao_nacional, paz_church, quadrangular.', p_template_key USING ERRCODE = 'MC400';
  END IF;

  SELECT coalesce(nullif(trim(small_group_term), ''), 'Pequeno Grupo')
  INTO v_term
  FROM public.churches
  WHERE id = p_church_id;

  IF p_template_key = 'padrao_nacional' AND lower(coalesce(v_term, '')) = 'life' THEN
    v_term := 'Pequeno Grupo';
  END IF;

  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id AND status = 'active'
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF v_model_id IS NOT NULL THEN
      UPDATE public.journey_models
      SET is_default = true,
          status = 'active',
          updated_at = now()
      WHERE id = v_model_id;
    END IF;
  END IF;

  IF v_model_id IS NULL THEN
    INSERT INTO public.journey_models (
      church_id,
      name,
      description,
      is_default,
      status,
      version
    ) VALUES (
      p_church_id,
      'Jornada Meu Chamado',
      'Modelo oficial de desenvolvimento ministerial da igreja.',
      true,
      'active',
      1
    )
    RETURNING id, version INTO v_model_id, v_model_version;
  END IF;

  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = now(),
      position = 0,
      updated_at = now()
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  IF p_template_key = 'padrao_nacional' THEN
    UPDATE public.churches SET small_group_term = v_term WHERE id = p_church_id;
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'primeira_visita', 'Primeira Visita', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'novo_convertido', 'Decisão por Jesus', 2, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'integrado_life', 'Integração em ' || v_term, 3, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'discipulado', 'Discipulado Inicial', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'batismo', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'membro_oficial', 'Membro Oficial', 6, true, 'award', '#7C3AED', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descoberta de Dons', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'voluntario', 'Voluntariado Ministerial', 8, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'escola_lideres', 'Escola de Líderes', 9, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lider_life', 'Liderança de ' || v_term, 10, false, 'crown', '#EA580C', 'manual');

    UPDATE public.journey_models SET name = 'Jornada Meu Chamado', version = version + 1, updated_at = now() WHERE id = v_model_id;

  ELSIF p_template_key = 'paz_church' THEN
    UPDATE public.churches SET small_group_term = 'Life' WHERE id = p_church_id;
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante_culto', 'Visitante no Culto', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'participante_life', 'Participante de Life', 2, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'decisao_cristo', 'Decisão por Cristo', 3, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'encontro_com_deus', 'Encontro com Deus', 4, true, 'sun', '#EA580C', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'escola_vida', 'Escola da Vida', 6, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'descobrir_dons', 'Teste de Dons Ministeriais', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'lider_treinamento', 'Líder em Treinamento', 8, true, 'shield-check', '#7C3AED', 'manual'),
      (v_model_id, 'lider_life_ativo', 'Líder de Life Ativo', 9, false, 'crown', '#059669', 'manual');

    UPDATE public.journey_models SET name = 'Jornada Paz Church', version = version + 1, updated_at = now() WHERE id = v_model_id;

  ELSIF p_template_key = 'quadrangular' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante', 'Visitante', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'salvacao', 'Jesus Salva (Decisão)', 2, true, 'cross', '#DC2626', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 3, true, 'droplet', '#2563EB', 'manual'),
      (v_model_id, 'discipulado_crescimento', 'Discipulado de Crescimento', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'comunhao_pg', 'Comunhão no Grupo Missionário', 5, true, 'users', '#0D9488', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descobrir Dons Espirituais', 6, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'servico_cristao', 'Serviço Cristão', 7, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'instituto_teologico', 'ITQ / Formação de Líderes', 8, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lideranca_ativa', 'Liderança de Grupo / Departamento', 9, false, 'crown', '#EA580C', 'manual');

    UPDATE public.journey_models SET name = 'Jornada Quadrangular', version = version + 1, updated_at = now() WHERE id = v_model_id;
  END IF;

  IF to_regprocedure('public.recalculate_church_journeys_progress(uuid,uuid)') IS NOT NULL THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'template_applied', p_template_key,
    'model_id', v_model_id,
    'new_version', v_model_version + 1
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_church_journey_milestone(
  p_church_id UUID,
  p_display_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT true,
  p_position INTEGER DEFAULT NULL,
  p_internal_key TEXT DEFAULT NULL,
  p_icon_name TEXT DEFAULT 'check-circle',
  p_color_hex TEXT DEFAULT '#0D9488',
  p_completion_type TEXT DEFAULT 'manual',
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
  v_clean_name TEXT;
  v_completion_type TEXT;
  v_final_key TEXT;
  v_max_position INTEGER;
  v_final_position INTEGER;
  v_offset INTEGER;
  v_new_milestone_id UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor']) THEN
    RAISE EXCEPTION 'Acesso negado: você não possui permissão para adicionar etapas nesta igreja.' USING ERRCODE = 'MC403';
  END IF;

  v_clean_name := trim(p_display_name);
  IF v_clean_name IS NULL OR length(v_clean_name) < 2 OR length(v_clean_name) > 100 THEN
    RAISE EXCEPTION 'O nome da etapa deve ter entre 2 e 100 caracteres.' USING ERRCODE = 'MC400';
  END IF;

  v_completion_type := CASE
    WHEN lower(trim(coalesce(p_completion_type, 'manual'))) IN ('gifts_test', 'spiritual_gifts_test')
      THEN 'spiritual_gifts_test'
    ELSE lower(trim(coalesce(p_completion_type, 'manual')))
  END;

  IF v_completion_type NOT IN ('manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance') THEN
    RAISE EXCEPTION 'Tipo de conclusão inválido: "%".', p_completion_type USING ERRCODE = 'MC400';
  END IF;

  -- Localizar ou provisionar automaticamente o modelo ativo da igreja (FOR UPDATE)
  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id AND status = 'active'
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_model_id IS NULL THEN
    SELECT id, version INTO v_model_id, v_model_version
    FROM public.journey_models
    WHERE church_id = p_church_id
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF v_model_id IS NOT NULL THEN
      UPDATE public.journey_models
      SET is_default = true,
          status = 'active',
          updated_at = now()
      WHERE id = v_model_id;
    END IF;
  END IF;

  IF v_model_id IS NULL THEN
    INSERT INTO public.journey_models (
      church_id,
      name,
      description,
      is_default,
      status,
      version
    ) VALUES (
      p_church_id,
      'Jornada Meu Chamado',
      'Modelo oficial de desenvolvimento ministerial da igreja.',
      true,
      'active',
      1
    )
    RETURNING id, version INTO v_model_id, v_model_version;
  END IF;

  -- Gerar ou validar internal_key
  IF p_internal_key IS NOT NULL AND trim(p_internal_key) <> '' THEN
    v_final_key := lower(regexp_replace(trim(p_internal_key), '[^a-zA-Z0-9_]', '_', 'g'));
  ELSE
    v_final_key := lower(regexp_replace(v_clean_name, '[^a-zA-Z0-9_]', '_', 'g'));
    v_final_key := regexp_replace(v_final_key, '_+', '_', 'g');
    v_final_key := trim(BOTH '_' FROM v_final_key);
    IF length(v_final_key) < 2 THEN
      v_final_key := 'etapa_' || substr(gen_random_uuid()::text, 1, 8);
    END IF;
  END IF;

  -- Validar unicidade de internal_key entre etapas ativas
  IF EXISTS (
    SELECT 1 FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND internal_key = v_final_key
      AND coalesce(is_archived, false) = false
  ) THEN
    IF p_internal_key IS NOT NULL AND trim(p_internal_key) <> '' THEN
      RAISE EXCEPTION 'Já existe uma etapa ativa com a chave identificadora "%".', v_final_key USING ERRCODE = 'MC409';
    ELSE
      v_final_key := v_final_key || '_' || substr(gen_random_uuid()::text, 1, 6);
    END IF;
  END IF;

  -- REGRA P0: Impedir duplicidade de etapa de Teste de Dons ativa
  IF v_completion_type = 'spiritual_gifts_test' OR v_final_key IN ('spiritual_gifts_test', 'spiritual_gifts') THEN
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND (
          completion_type = 'spiritual_gifts_test'
          OR internal_key IN ('spiritual_gifts_test', 'spiritual_gifts')
        )
        AND coalesce(is_archived, false) = false
    ) THEN
      RAISE EXCEPTION 'A jornada já possui uma etapa ativa vinculada ao Teste de Dons.' USING ERRCODE = 'MC400';
    END IF;
  END IF;

  -- Definir posição ordinal segura
  SELECT coalesce(max(position), 0) INTO v_max_position
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND coalesce(is_archived, false) = false;

  IF p_position IS NULL OR p_position > (v_max_position + 1) THEN
    v_final_position := v_max_position + 1;
  ELSIF p_position < 1 THEN
    v_final_position := 1;
  ELSE
    v_final_position := p_position;
  END IF;

  IF v_final_position <= v_max_position THEN
    SELECT coalesce(max(position), 0) + 10000 INTO v_offset
    FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND coalesce(is_archived, false) = false;

    UPDATE public.journey_milestones
    SET position = position + v_offset
    WHERE journey_model_id = v_model_id
      AND coalesce(is_archived, false) = false;

    WITH ordered AS (
      SELECT id,
             CASE
               WHEN (position - v_offset) < v_final_position THEN (position - v_offset)
               ELSE (position - v_offset) + 1
             END AS new_pos
      FROM public.journey_milestones
      WHERE journey_model_id = v_model_id
        AND coalesce(is_archived, false) = false
    )
    UPDATE public.journey_milestones jm
    SET position = o.new_pos,
        updated_at = now()
    FROM ordered o
    WHERE jm.id = o.id;
  END IF;

  INSERT INTO public.journey_milestones (
    journey_model_id,
    internal_key,
    display_name,
    description,
    position,
    is_required,
    is_active,
    is_archived,
    is_custom,
    completion_type,
    estimated_days,
    icon_name,
    color_hex,
    created_at,
    updated_at
  ) VALUES (
    v_model_id,
    v_final_key,
    v_clean_name,
    trim(p_description),
    v_final_position,
    coalesce(p_is_required, true),
    true,
    false,
    (v_completion_type <> 'spiritual_gifts_test'),
    v_completion_type,
    p_estimated_days,
    coalesce(p_icon_name, 'check-circle'),
    coalesce(p_color_hex, '#0D9488'),
    now(),
    now()
  )
  RETURNING id INTO v_new_milestone_id;

  -- Recompactação atômica inline 1..N (sem depender de RPC externa)
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND coalesce(is_archived, false) = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = v_model_id
    AND coalesce(is_archived, false) = false;

  WITH ordered AS (
    SELECT id, row_number() OVER (ORDER BY position ASC, created_at ASC) AS new_pos
    FROM public.journey_milestones
    WHERE journey_model_id = v_model_id
      AND coalesce(is_archived, false) = false
  )
  UPDATE public.journey_milestones jm
  SET position = o.new_pos,
      updated_at = now()
  FROM ordered o
  WHERE jm.id = o.id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_model_id;

  IF coalesce(p_is_required, true)
     AND to_regprocedure('public.recalculate_church_journeys_progress(uuid,uuid)') IS NOT NULL THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', v_new_milestone_id,
    'model_id', v_model_id,
    'internal_key', v_final_key,
    'position', v_final_position,
    'version', v_model_version + 1
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_journey_milestone(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.start_journey_milestone(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.start_journey_milestone(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.complete_journey_milestone(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.complete_journey_milestone(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.complete_journey_milestone(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.apply_journey_model_template(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_journey_model_template(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.apply_journey_model_template(UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_next_step_with_optional_milestone(
  target_next_step_id uuid,
  target_person_journey_id uuid DEFAULT NULL,
  target_milestone_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_ns_result record;
  v_mj_result record;
  v_final_result jsonb;
  v_next_step record;
  v_person_journey record;
  v_milestone_state record;
BEGIN
  IF (target_person_journey_id IS NOT NULL AND target_milestone_id IS NULL) OR
     (target_person_journey_id IS NULL AND target_milestone_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Parâmetros de jornada incompletos. Forneça ambos person_journey_id e milestone_id, ou nenhum deles.';
  END IF;

  IF target_person_journey_id IS NOT NULL AND target_milestone_id IS NOT NULL THEN
    SELECT * INTO v_next_step FROM public.next_steps WHERE id = target_next_step_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Próximo passo não encontrado ou acesso negado.';
    END IF;

    IF v_next_step.person_journey_id IS NOT NULL AND v_next_step.person_journey_id <> target_person_journey_id THEN
      RAISE EXCEPTION 'Próximo passo vinculado a outra jornada.';
    END IF;

    IF v_next_step.milestone_id IS NOT NULL AND v_next_step.milestone_id <> target_milestone_id THEN
      RAISE EXCEPTION 'Próximo passo vinculado a outra etapa.';
    END IF;

    SELECT * INTO v_person_journey FROM public.person_journeys WHERE id = target_person_journey_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Jornada não encontrada ou acesso negado.';
    END IF;

    IF v_next_step.person_id <> v_person_journey.person_id THEN
      RAISE EXCEPTION 'O próximo passo pertence a uma pessoa diferente da jornada.';
    END IF;

    IF v_next_step.church_id <> v_person_journey.church_id THEN
      RAISE EXCEPTION 'O próximo passo pertence a uma igreja diferente da jornada.';
    END IF;

    SELECT * INTO v_milestone_state
    FROM public.person_journey_milestones
    WHERE person_journey_id = target_person_journey_id AND milestone_id = target_milestone_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Estado da etapa não encontrado para esta jornada.';
    END IF;

    IF coalesce(v_milestone_state.status, 'pending') <> 'in_progress'
       AND v_person_journey.current_milestone_id IS DISTINCT FROM target_milestone_id THEN
      RAISE EXCEPTION 'A etapa precisa estar em andamento (in_progress) para ser concluída simultaneamente com a ação.';
    END IF;
  END IF;

  SELECT * INTO v_ns_result
  FROM public.change_next_step_status(
    target_next_step_id,
    'completed',
    NULL
  );

  v_final_result := pg_catalog.jsonb_build_object(
    'next_step_id', v_ns_result.next_step_id,
    'person_id', v_ns_result.person_id,
    'previous_status', v_ns_result.previous_status,
    'new_status', v_ns_result.new_status
  );

  IF target_person_journey_id IS NOT NULL AND target_milestone_id IS NOT NULL THEN
    SELECT * INTO v_mj_result
    FROM public.complete_journey_milestone(
      target_person_journey_id,
      target_milestone_id
    );

    v_final_result := v_final_result || pg_catalog.jsonb_build_object(
      'person_journey_id', v_mj_result.person_journey_id,
      'completed_milestone_id', v_mj_result.completed_milestone_id,
      'completed_milestone_name', v_mj_result.completed_milestone_name,
      'next_milestone_id', v_mj_result.next_milestone_id,
      'next_milestone_name', v_mj_result.next_milestone_name,
      'progress_percent', v_mj_result.progress_percent,
      'journey_completed', v_mj_result.journey_completed
    );
  END IF;

  RETURN v_final_result;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.complete_next_step_with_optional_milestone(uuid, uuid, uuid) TO authenticated, service_role;

-- ==============================================================================
-- ===== [37/37] supabase/proposed_migrations/202611250001_life_second_leader_support.sql =====
-- ==============================================================================
ALTER TABLE public.lifes
    ADD COLUMN IF NOT EXISTS secondary_leader_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_lifes_secondary_leader_id
    ON public.lifes(secondary_leader_person_id);

CREATE OR REPLACE FUNCTION public.set_life_leader(
    p_life_id UUID,
    p_leader_person_id UUID,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_person_record RECORD;
    v_previous_leader_id UUID;
    v_user_role TEXT;
BEGIN
    IF p_life_id IS NULL OR p_leader_person_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_leader.'
            USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_user_role
    FROM public.church_memberships
    WHERE auth_user_id = v_executor_id
      AND church_id = p_church_id
      AND status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        RAISE EXCEPTION 'Permissão negada. Apenas administradores e pastores podem definir o líder do grupo.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id, church_id, leader_person_id, secondary_leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    SELECT id, church_id, situation, full_name
    INTO v_person_record
    FROM public.people
    WHERE id = p_leader_person_id AND church_id = p_church_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pessoa não encontrada na congregação informada.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_person_record.situation = 'archived' THEN
        RAISE EXCEPTION 'A pessoa selecionada está arquivada e não pode ser definida como líder.'
            USING ERRCODE = '22000';
    END IF;

    v_previous_leader_id := v_life_record.leader_person_id;

    UPDATE public.lifes
    SET leader_person_id = p_leader_person_id,
        secondary_leader_person_id = CASE
            WHEN secondary_leader_person_id = p_leader_person_id THEN NULL
            ELSE secondary_leader_person_id
        END,
        co_leader_person_id = CASE
            WHEN co_leader_person_id = p_leader_person_id THEN NULL
            ELSE co_leader_person_id
        END,
        updated_at = now()
    WHERE id = p_life_id;

    IF v_previous_leader_id IS NOT NULL
       AND v_previous_leader_id <> p_leader_person_id
       AND v_previous_leader_id IS DISTINCT FROM v_life_record.secondary_leader_person_id THEN
        UPDATE public.life_members
        SET role = 'member'
        WHERE life_id = p_life_id AND person_id = v_previous_leader_id;
    END IF;

    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_leader_person_id, 'leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'leader';

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'leader_person_id', p_leader_person_id,
        'previous_leader_person_id', v_previous_leader_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_life_secondary_leader(
    p_life_id UUID,
    p_leader_person_id UUID,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_person_record RECORD;
    v_previous_secondary_id UUID;
    v_user_role TEXT;
BEGIN
    IF p_life_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_secondary_leader.'
            USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_user_role
    FROM public.church_memberships
    WHERE auth_user_id = v_executor_id
      AND church_id = p_church_id
      AND status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL OR v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        RAISE EXCEPTION 'Permissão negada. Apenas administradores e pastores podem definir o 2º líder do grupo.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id, church_id, leader_person_id, secondary_leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    v_previous_secondary_id := v_life_record.secondary_leader_person_id;

    IF p_leader_person_id IS NULL THEN
        UPDATE public.lifes
        SET secondary_leader_person_id = NULL,
            updated_at = now()
        WHERE id = p_life_id;

        IF v_previous_secondary_id IS NOT NULL
           AND v_previous_secondary_id IS DISTINCT FROM v_life_record.leader_person_id THEN
            UPDATE public.life_members
            SET role = 'member'
            WHERE life_id = p_life_id AND person_id = v_previous_secondary_id;
        END IF;

        RETURN jsonb_build_object(
            'success', true,
            'life_id', p_life_id,
            'secondary_leader_person_id', NULL,
            'previous_secondary_leader_person_id', v_previous_secondary_id
        );
    END IF;

    IF v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = p_leader_person_id THEN
        RAISE EXCEPTION 'Esta pessoa já é o 1º líder deste Pequeno Grupo.'
            USING ERRCODE = '22000';
    END IF;

    SELECT id, church_id, situation, full_name
    INTO v_person_record
    FROM public.people
    WHERE id = p_leader_person_id AND church_id = p_church_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pessoa não encontrada na congregação informada.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_person_record.situation = 'archived' THEN
        RAISE EXCEPTION 'A pessoa selecionada está arquivada e não pode ser definida como 2º líder.'
            USING ERRCODE = '22000';
    END IF;

    UPDATE public.lifes
    SET secondary_leader_person_id = p_leader_person_id,
        co_leader_person_id = CASE
            WHEN co_leader_person_id = p_leader_person_id THEN NULL
            ELSE co_leader_person_id
        END,
        updated_at = now()
    WHERE id = p_life_id;

    IF v_previous_secondary_id IS NOT NULL
       AND v_previous_secondary_id <> p_leader_person_id
       AND v_previous_secondary_id IS DISTINCT FROM v_life_record.leader_person_id THEN
        UPDATE public.life_members
        SET role = 'member'
        WHERE life_id = p_life_id AND person_id = v_previous_secondary_id;
    END IF;

    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_leader_person_id, 'leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'leader';

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'secondary_leader_person_id', p_leader_person_id,
        'previous_secondary_leader_person_id', v_previous_secondary_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_life_auxiliary(
    p_life_id UUID,
    p_person_id UUID,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_person_record RECORD;
    v_user_role TEXT;
    v_executor_person_id UUID;
    v_is_assigned_leader BOOLEAN := false;
BEGIN
    IF p_life_id IS NULL OR p_person_id IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para set_life_auxiliary.'
            USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id, church_id, leader_person_id, secondary_leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    SELECT cm.role, cm.person_id INTO v_user_role, v_executor_person_id
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL THEN
        RAISE EXCEPTION 'Usuário sem vínculo ativo nesta congregação.'
            USING ERRCODE = '42501';
    END IF;

    IF v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        IF v_user_role = 'leader' THEN
            IF v_executor_person_id IS NOT NULL AND (
                v_life_record.leader_person_id = v_executor_person_id OR
                v_life_record.secondary_leader_person_id = v_executor_person_id OR
                v_life_record.co_leader_person_id = v_executor_person_id
            ) THEN
                v_is_assigned_leader := true;
            END IF;

            IF NOT v_is_assigned_leader THEN
                RAISE EXCEPTION 'Você só pode gerenciar auxiliares dos seus próprios pequenos grupos.'
                    USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'Permissão negada para definir auxiliar do grupo.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    SELECT id, church_id, situation, full_name
    INTO v_person_record
    FROM public.people
    WHERE id = p_person_id AND church_id = p_church_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pessoa não encontrada na congregação informada.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_person_record.situation = 'archived' THEN
        RAISE EXCEPTION 'A pessoa selecionada está arquivada e não pode ser definida como auxiliar.'
            USING ERRCODE = '22000';
    END IF;

    IF (v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = p_person_id)
       OR (v_life_record.secondary_leader_person_id IS NOT NULL AND v_life_record.secondary_leader_person_id = p_person_id) THEN
        RAISE EXCEPTION 'Esta pessoa já é líder deste Pequeno Grupo.'
            USING ERRCODE = '22000';
    END IF;

    INSERT INTO public.life_members (life_id, person_id, role, joined_at)
    VALUES (p_life_id, p_person_id, 'co_leader', now())
    ON CONFLICT (life_id, person_id)
    DO UPDATE SET role = 'co_leader';

    UPDATE public.lifes
    SET co_leader_person_id = p_person_id,
        updated_at = now()
    WHERE id = p_life_id;

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'co_leader_person_id', p_person_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_life_member_role(
    p_life_id UUID,
    p_member_id UUID,
    p_target_role TEXT,
    p_church_id UUID,
    p_performed_by UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_executor_id UUID;
    v_life_record RECORD;
    v_member_record RECORD;
    v_user_role TEXT;
    v_executor_person_id UUID;
    v_is_assigned_leader BOOLEAN := false;
BEGIN
    IF p_life_id IS NULL OR p_member_id IS NULL OR p_target_role IS NULL OR p_church_id IS NULL THEN
        RAISE EXCEPTION 'Parâmetros obrigatórios ausentes para update_life_member_role.'
            USING ERRCODE = '22023';
    END IF;

    IF p_target_role NOT IN ('co_leader', 'host', 'member') THEN
        RAISE EXCEPTION 'Função inválida. Escolha entre Auxiliar, Anfitrião ou Participante.'
            USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_executor_id := auth.uid();
    ELSIF (coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin')) AND p_performed_by IS NOT NULL THEN
        v_executor_id := p_performed_by;
    ELSE
        RAISE EXCEPTION 'Acesso não autenticado.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id, church_id, leader_person_id, secondary_leader_person_id, co_leader_person_id
    INTO v_life_record
    FROM public.lifes
    WHERE id = p_life_id AND church_id = p_church_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pequeno Grupo não encontrado nesta congregação.'
            USING ERRCODE = 'P0002';
    END IF;

    SELECT cm.role, cm.person_id INTO v_user_role, v_executor_person_id
    FROM public.church_memberships cm
    WHERE cm.auth_user_id = v_executor_id
      AND cm.church_id = p_church_id
      AND cm.status = 'active'
    LIMIT 1;

    IF v_user_role IS NULL THEN
        RAISE EXCEPTION 'Usuário sem vínculo ativo nesta congregação.'
            USING ERRCODE = '42501';
    END IF;

    IF v_user_role NOT IN ('owner', 'administrator', 'pastor') THEN
        IF v_user_role = 'leader' THEN
            IF v_executor_person_id IS NOT NULL AND (
                v_life_record.leader_person_id = v_executor_person_id OR
                v_life_record.secondary_leader_person_id = v_executor_person_id OR
                v_life_record.co_leader_person_id = v_executor_person_id
            ) THEN
                v_is_assigned_leader := true;
            END IF;

            IF NOT v_is_assigned_leader THEN
                RAISE EXCEPTION 'Você só pode alterar funções em pequenos grupos sob sua responsabilidade.'
                    USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'Permissão negada para alterar funções de participantes neste grupo.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    SELECT id, life_id, person_id, role
    INTO v_member_record
    FROM public.life_members
    WHERE id = p_member_id AND life_id = p_life_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Participante não encontrado neste grupo.'
            USING ERRCODE = 'P0002';
    END IF;

    IF (v_life_record.leader_person_id IS NOT NULL AND v_life_record.leader_person_id = v_member_record.person_id)
       OR (v_life_record.secondary_leader_person_id IS NOT NULL AND v_life_record.secondary_leader_person_id = v_member_record.person_id) THEN
        RAISE EXCEPTION 'Os líderes do grupo não podem ter sua função alterada diretamente. Substitua ou remova a liderança primeiro.'
            USING ERRCODE = '22000';
    END IF;

    UPDATE public.life_members
    SET role = p_target_role
    WHERE id = p_member_id;

    IF v_member_record.role = 'co_leader' AND p_target_role <> 'co_leader' THEN
        IF v_life_record.co_leader_person_id = v_member_record.person_id THEN
            UPDATE public.lifes
            SET co_leader_person_id = NULL,
                updated_at = now()
            WHERE id = p_life_id;
        END IF;
    ELSIF p_target_role = 'co_leader' THEN
        UPDATE public.lifes
        SET co_leader_person_id = v_member_record.person_id,
            updated_at = now()
        WHERE id = p_life_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'life_id', p_life_id,
        'member_id', p_member_id,
        'role', p_target_role
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_leader(UUID, UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_life_secondary_leader(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_secondary_leader(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_secondary_leader(UUID, UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_life_auxiliary(UUID, UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_life_member_role(UUID, UUID, TEXT, UUID, UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- Atualizar cache de schema e funções RPC no PostgREST / Supabase API
NOTIFY pgrst, 'reload schema';

COMMIT;
