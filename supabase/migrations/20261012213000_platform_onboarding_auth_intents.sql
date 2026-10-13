begin;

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

commit;
