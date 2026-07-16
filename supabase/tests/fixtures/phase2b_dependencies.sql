-- LOCAL PHASE 2B TEST FIXTURE ONLY; LOAD EXPLICITLY FROM THE TEST HARNESS.
-- This file models only the legacy objects required to compile and exercise
-- 202607150001_public_result_sessions.sql in an isolated Supabase instance.
-- It is not a production schema migration and contains no real data.

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null default gen_random_uuid(),
  access_token uuid not null default gen_random_uuid(),
  church_id uuid not null,
  name text not null,
  phone text not null,
  email text not null,
  church_name text,
  city text,
  created_at timestamptz not null default now(),
  unique (access_token)
);

create table public.results (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null
    references public.participants(id) on delete cascade,
  person_id uuid not null,
  answers jsonb not null,
  scores jsonb not null,
  top_gifts jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.participants enable row level security;
alter table public.results enable row level security;

create function public.start_spiritual_gifts_assessment(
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
  created_participant public.participants%rowtype;
begin
  insert into public.participants (
    church_id,
    name,
    phone,
    email,
    church_name,
    city
  )
  values (
    target_church_id,
    submitted_name,
    submitted_phone,
    submitted_email,
    submitted_church_name,
    submitted_city
  )
  returning * into created_participant;

  return query
  select
    created_participant.id,
    created_participant.person_id,
    created_participant.access_token,
    false,
    false;
end;
$function$;

alter function public.start_spiritual_gifts_assessment(
  uuid, text, text, text, text, text
) owner to postgres;

create function public.complete_spiritual_gifts_assessment(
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
  matched_participant public.participants%rowtype;
  created_result_id uuid;
begin
  select participant_data.*
  into matched_participant
  from public.participants as participant_data
  where participant_data.id = target_participant_id
    and participant_data.access_token = target_access_token;

  if not found then
    raise exception using
      errcode = '28000',
      message = 'Assessment is not authorized.';
  end if;

  insert into public.results (
    participant_id,
    person_id,
    answers,
    scores,
    top_gifts
  )
  values (
    matched_participant.id,
    matched_participant.person_id,
    submitted_answers,
    submitted_scores,
    submitted_top_gifts
  )
  returning id into created_result_id;

  return query
  select created_result_id, matched_participant.person_id;
end;
$function$;

alter function public.complete_spiritual_gifts_assessment(
  uuid, uuid, jsonb, jsonb, jsonb
) owner to postgres;
