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

begin;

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

commit;
