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

begin;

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

commit;
