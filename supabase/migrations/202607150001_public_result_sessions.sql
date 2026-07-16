begin;

-- Phase 2A: private, browser-bound sessions for public test results.
-- This migration is additive. It intentionally leaves the legacy RPCs and
-- the RLS configuration of existing public tables unchanged.

-- FORCE ROW LEVEL SECURITY also applies to table owners unless the effective
-- role has BYPASSRLS. All private objects and SECURITY DEFINER functions are
-- therefore explicitly owned by postgres, matching the existing legacy RPCs.
do $precondition$
declare
  trusted_owner_bypasses_rls boolean;
begin
  select role_data.rolbypassrls
  into trusted_owner_bypasses_rls
  from pg_catalog.pg_roles as role_data
  where role_data.rolname = 'postgres';

  if not found then
    raise exception using
      errcode = '55000',
      message = 'Required trusted database owner is unavailable.';
  end if;

  if not trusted_owner_bypasses_rls then
    raise exception using
      errcode = '55000',
      message = 'Required trusted database owner cannot bypass row security.';
  end if;
end;
$precondition$;

create schema if not exists private;

alter schema private owner to postgres;

revoke all on schema private from public;
revoke all on schema private from anon;
revoke all on schema private from authenticated;

create table private.public_result_sessions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  token_digest bytea not null unique,
  status text not null default 'active',
  created_at timestamptz not null default pg_catalog.now(),
  last_seen_at timestamptz not null default pg_catalog.now(),
  idle_expires_at timestamptz not null,
  absolute_expires_at timestamptz not null,
  revoked_at timestamptz null,
  constraint public_result_sessions_token_digest_length_check
    check (pg_catalog.octet_length(token_digest) = 32),
  constraint public_result_sessions_status_check
    check (status in ('active', 'revoked', 'expired')),
  constraint public_result_sessions_expiry_order_check
    check (
      idle_expires_at > created_at
      and absolute_expires_at > created_at
      and idle_expires_at <= absolute_expires_at
      and absolute_expires_at <=
        created_at + interval '90 days'
    ),
  constraint public_result_sessions_last_seen_check
    check (last_seen_at >= created_at),
  constraint public_result_sessions_revocation_check
    check (
      (status = 'revoked' and revoked_at is not null)
      or (status <> 'revoked' and revoked_at is null)
    ),
  constraint public_result_sessions_revoked_at_check
    check (revoked_at is null or revoked_at >= created_at)
);

create index public_result_sessions_status_expiry_idx
on private.public_result_sessions (
  status,
  idle_expires_at,
  absolute_expires_at
);

create table private.public_result_session_assessments (
  session_id uuid not null
    references private.public_result_sessions(id)
    on delete cascade,
  participant_id uuid not null
    references public.participants(id)
    on delete cascade,
  person_id uuid not null,
  assessment_access_token uuid not null,
  reused_existing_person boolean not null,
  identity_review_required boolean not null,
  result_id uuid null
    references public.results(id)
    on delete cascade,
  started_at timestamptz not null default pg_catalog.now(),
  completed_at timestamptz null,
  revoked_at timestamptz null,
  constraint public_result_session_assessments_pkey
    primary key (session_id, participant_id),
  constraint public_result_session_assessments_participant_key
    unique (participant_id),
  constraint public_result_session_assessments_result_key
    unique (result_id),
  constraint public_result_session_assessments_completion_check
    check (
      (result_id is null and completed_at is null)
      or (result_id is not null and completed_at is not null)
    ),
  constraint public_result_session_assessments_completed_at_check
    check (completed_at is null or completed_at >= started_at),
  constraint public_result_session_assessments_revoked_at_check
    check (revoked_at is null or revoked_at >= started_at)
);

create index public_result_session_assessments_session_latest_idx
on private.public_result_session_assessments (
  session_id,
  completed_at desc nulls last,
  started_at desc,
  result_id desc
)
where result_id is not null
  and completed_at is not null
  and revoked_at is null;

create unique index public_result_session_assessments_open_session_key
on private.public_result_session_assessments (session_id)
where result_id is null
  and revoked_at is null;

-- The participant and result unique constraints above also provide the
-- indexes used to locate records by participant_id and result_id.

alter table private.public_result_sessions
  owner to postgres;
alter table private.public_result_session_assessments
  owner to postgres;

alter table private.public_result_sessions
  enable row level security;
alter table private.public_result_sessions
  force row level security;
alter table private.public_result_session_assessments
  enable row level security;
alter table private.public_result_session_assessments
  force row level security;

revoke all on private.public_result_sessions
from public, anon, authenticated;
revoke all on private.public_result_session_assessments
from public, anon, authenticated;

create function private.validate_public_result_assessment_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.result_id is null then
    return new;
  end if;

  perform 1
  from public.results as result_data
  where result_data.id = new.result_id
    and result_data.participant_id = new.participant_id;

  if not found then
    raise exception using
      errcode = '23514',
      message = 'Public result assessment link is invalid.';
  end if;

  return new;
end;
$function$;

alter function private.validate_public_result_assessment_link()
  owner to postgres;

create trigger validate_public_result_assessment_link
before insert or update of participant_id, result_id
on private.public_result_session_assessments
for each row
execute function private.validate_public_result_assessment_link();

revoke all on function
  private.validate_public_result_assessment_link()
from public, anon, authenticated;

create function private.require_active_public_result_session(
  session_token_digest bytea
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_session private.public_result_sessions%rowtype;
  reference_time timestamptz := pg_catalog.now();
begin
  if
    session_token_digest is null
    or pg_catalog.octet_length(session_token_digest) <> 32
  then
    raise exception using
      errcode = '28000',
      message = 'Public result session is not authorized.';
  end if;

  select session_data.*
  into current_session
  from private.public_result_sessions as session_data
  where session_data.token_digest = session_token_digest
  for update;

  if not found then
    raise exception using
      errcode = '28000',
      message = 'Public result session is not authorized.';
  end if;

  if
    current_session.status <> 'active'
    or current_session.revoked_at is not null
  then
    return null;
  end if;

  if
    current_session.idle_expires_at <= reference_time
    or current_session.absolute_expires_at <= reference_time
  then
    update private.public_result_sessions as session_data
    set status = 'expired'
    where session_data.id = current_session.id;

    return null;
  end if;

  update private.public_result_sessions as session_data
  set
    last_seen_at = reference_time,
    idle_expires_at = least(
      reference_time + interval '30 days',
      session_data.absolute_expires_at
    )
  where session_data.id = current_session.id;

  return current_session.id;
end;
$function$;

alter function private.require_active_public_result_session(bytea)
  owner to postgres;

revoke all on function
  private.require_active_public_result_session(bytea)
from public, anon, authenticated;

create function public.ensure_public_result_session(
  session_token_digest bytea,
  requested_idle_expires_at timestamptz,
  requested_absolute_expires_at timestamptz
)
returns table (session_id uuid)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  created_session_id uuid;
  reference_time timestamptz := pg_catalog.now();
begin
  if
    session_token_digest is null
    or pg_catalog.octet_length(session_token_digest) <> 32
    or requested_idle_expires_at is null
    or requested_absolute_expires_at is null
    or requested_idle_expires_at <= reference_time
    or requested_absolute_expires_at <= reference_time
    or requested_idle_expires_at > requested_absolute_expires_at
    or requested_absolute_expires_at >
      reference_time + interval '90 days'
  then
    raise exception using
      errcode = '28000',
      message = 'Public result session is not authorized.';
  end if;

  insert into private.public_result_sessions (
    token_digest,
    idle_expires_at,
    absolute_expires_at
  )
  values (
    session_token_digest,
    requested_idle_expires_at,
    requested_absolute_expires_at
  )
  on conflict (token_digest) do nothing
  returning id into created_session_id;

  if created_session_id is null then
    created_session_id :=
      private.require_active_public_result_session(
        session_token_digest
      );
  end if;

  return query
  select created_session_id
  where created_session_id is not null;
end;
$function$;

alter function public.ensure_public_result_session(
  bytea, timestamptz, timestamptz
)
  owner to postgres;

create function public.start_spiritual_gifts_assessment_with_session(
  session_token_digest bytea,
  target_church_id uuid,
  submitted_name text,
  submitted_phone text,
  submitted_email text,
  submitted_church_name text,
  submitted_city text
)
returns table (
  participant_id uuid,
  person_id uuid,
  access_token uuid,
  reused_existing_person boolean,
  identity_review_required boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  authorized_session_id uuid;
  existing_assessment record;
  assessment record;
begin
  authorized_session_id :=
    private.require_active_public_result_session(
      session_token_digest
    );

  if authorized_session_id is null then
    return;
  end if;

  select
    session_assessment.participant_id,
    session_assessment.person_id,
    session_assessment.assessment_access_token,
    session_assessment.reused_existing_person,
    session_assessment.identity_review_required
  into existing_assessment
  from private.public_result_session_assessments as session_assessment
  where session_assessment.session_id = authorized_session_id
    and session_assessment.result_id is null
    and session_assessment.revoked_at is null
  order by session_assessment.started_at desc
  limit 1
  for update;

  if found then
    return query
    select
      existing_assessment.participant_id::uuid,
      existing_assessment.person_id::uuid,
      existing_assessment.assessment_access_token::uuid,
      existing_assessment.reused_existing_person::boolean,
      existing_assessment.identity_review_required::boolean;
    return;
  end if;

  select started.*
  into strict assessment
  from public.start_spiritual_gifts_assessment(
    target_church_id =>
      start_spiritual_gifts_assessment_with_session.target_church_id,
    submitted_name =>
      start_spiritual_gifts_assessment_with_session.submitted_name,
    submitted_phone =>
      start_spiritual_gifts_assessment_with_session.submitted_phone,
    submitted_email =>
      start_spiritual_gifts_assessment_with_session.submitted_email,
    submitted_church_name =>
      start_spiritual_gifts_assessment_with_session.submitted_church_name,
    submitted_city =>
      start_spiritual_gifts_assessment_with_session.submitted_city
  ) as started;

  insert into private.public_result_session_assessments (
    session_id,
    participant_id,
    person_id,
    assessment_access_token,
    reused_existing_person,
    identity_review_required
  )
  values (
    authorized_session_id,
    assessment.participant_id,
    assessment.person_id,
    assessment.access_token,
    assessment.reused_existing_person,
    assessment.identity_review_required
  );

  return query
  select
    assessment.participant_id::uuid,
    assessment.person_id::uuid,
    assessment.access_token::uuid,
    assessment.reused_existing_person::boolean,
    assessment.identity_review_required::boolean;
end;
$function$;

alter function public.start_spiritual_gifts_assessment_with_session(
  bytea, uuid, text, text, text, text, text
)
  owner to postgres;

create function public.complete_spiritual_gifts_assessment_with_session(
  session_token_digest bytea,
  target_participant_id uuid,
  target_access_token uuid,
  submitted_answers jsonb,
  submitted_scores jsonb,
  submitted_top_gifts jsonb
)
returns table (
  result_id uuid,
  person_id uuid
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  authorized_session_id uuid;
  existing_result_id uuid;
  assessment_result record;
begin
  authorized_session_id :=
    private.require_active_public_result_session(
      session_token_digest
    );

  if authorized_session_id is null then
    return;
  end if;

  select session_assessment.result_id
  into existing_result_id
  from private.public_result_session_assessments as session_assessment
  where session_assessment.session_id = authorized_session_id
    and session_assessment.participant_id = target_participant_id
    and session_assessment.revoked_at is null
  for update;

  if not found then
    raise exception using
      errcode = '28000',
      message = 'Public result session is not authorized.';
  end if;

  if existing_result_id is not null then
    select
      result_data.id as result_id,
      result_data.person_id as person_id
    into assessment_result
    from public.results as result_data
    where result_data.id = existing_result_id
      and result_data.participant_id = target_participant_id;

    if not found then
      raise exception using
        errcode = '23514',
        message = 'Assessment result could not be confirmed.';
    end if;

    return query
    select
      assessment_result.result_id::uuid,
      assessment_result.person_id::uuid;
    return;
  end if;

  select completed.*
  into strict assessment_result
  from public.complete_spiritual_gifts_assessment(
    target_participant_id =>
      complete_spiritual_gifts_assessment_with_session.target_participant_id,
    target_access_token =>
      complete_spiritual_gifts_assessment_with_session.target_access_token,
    submitted_answers =>
      complete_spiritual_gifts_assessment_with_session.submitted_answers,
    submitted_scores =>
      complete_spiritual_gifts_assessment_with_session.submitted_scores,
    submitted_top_gifts =>
      complete_spiritual_gifts_assessment_with_session.submitted_top_gifts
  ) as completed;

  perform 1
  from public.results as result_data
  where result_data.id = assessment_result.result_id
    and result_data.participant_id = target_participant_id;

  if not found then
    raise exception using
      errcode = '23514',
      message = 'Assessment result could not be confirmed.';
  end if;

  update private.public_result_session_assessments as session_assessment
  set
    result_id = assessment_result.result_id,
    completed_at = pg_catalog.now()
  where session_assessment.session_id = authorized_session_id
    and session_assessment.participant_id = target_participant_id
    and session_assessment.revoked_at is null
    and session_assessment.result_id is null;

  if not found then
    raise exception using
      errcode = '28000',
      message = 'Public result session is not authorized.';
  end if;

  return query
  select
    assessment_result.result_id::uuid,
    assessment_result.person_id::uuid;
end;
$function$;

alter function public.complete_spiritual_gifts_assessment_with_session(
  bytea, uuid, uuid, jsonb, jsonb, jsonb
)
  owner to postgres;

create function public.get_latest_public_spiritual_gifts_result(
  session_token_digest bytea
)
returns table (
  scores jsonb,
  top_gifts jsonb,
  completed_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  authorized_session_id uuid;
begin
  authorized_session_id :=
    private.require_active_public_result_session(
      session_token_digest
    );

  if authorized_session_id is null then
    return;
  end if;

  return query
  select
    result_data.scores,
    result_data.top_gifts,
    session_assessment.completed_at
  from private.public_result_session_assessments as session_assessment
  join public.results as result_data
    on result_data.id = session_assessment.result_id
  where session_assessment.session_id = authorized_session_id
    and session_assessment.result_id is not null
    and session_assessment.completed_at is not null
    and session_assessment.revoked_at is null
  order by
    session_assessment.completed_at desc,
    session_assessment.started_at desc,
    session_assessment.result_id desc
  limit 1;
end;
$function$;

alter function public.get_latest_public_spiritual_gifts_result(bytea)
  owner to postgres;

create function public.revoke_public_result_session(
  session_token_digest bytea
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  authorized_session_id uuid;
  reference_time timestamptz := pg_catalog.now();
begin
  authorized_session_id :=
    private.require_active_public_result_session(
      session_token_digest
    );

  if authorized_session_id is null then
    return;
  end if;

  update private.public_result_sessions as session_data
  set
    status = 'revoked',
    revoked_at = reference_time,
    last_seen_at = reference_time
  where session_data.id = authorized_session_id;

  update private.public_result_session_assessments as session_assessment
  set revoked_at = coalesce(
    session_assessment.revoked_at,
    reference_time
  )
  where session_assessment.session_id = authorized_session_id;
end;
$function$;

alter function public.revoke_public_result_session(bytea)
  owner to postgres;

revoke all on function
  public.ensure_public_result_session(bytea, timestamptz, timestamptz)
from public, anon, authenticated;
revoke all on function
  public.start_spiritual_gifts_assessment_with_session(
    bytea, uuid, text, text, text, text, text
  )
from public, anon, authenticated;
revoke all on function
  public.complete_spiritual_gifts_assessment_with_session(
    bytea, uuid, uuid, jsonb, jsonb, jsonb
  )
from public, anon, authenticated;
revoke all on function
  public.get_latest_public_spiritual_gifts_result(bytea)
from public, anon, authenticated;
revoke all on function
  public.revoke_public_result_session(bytea)
from public, anon, authenticated;

grant execute on function
  public.ensure_public_result_session(bytea, timestamptz, timestamptz)
to service_role;
grant execute on function
  public.start_spiritual_gifts_assessment_with_session(
    bytea, uuid, text, text, text, text, text
  )
to service_role;
grant execute on function
  public.complete_spiritual_gifts_assessment_with_session(
    bytea, uuid, uuid, jsonb, jsonb, jsonb
  )
to service_role;
grant execute on function
  public.get_latest_public_spiritual_gifts_result(bytea)
to service_role;
grant execute on function
  public.revoke_public_result_session(bytea)
to service_role;

comment on table private.public_result_sessions is
  'Opaque HttpOnly browser sessions for public result access; stores only HMAC digests.';
comment on table private.public_result_session_assessments is
  'Binds public result sessions to specific assessment attempts and results.';

commit;
