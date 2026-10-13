begin;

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

commit;
