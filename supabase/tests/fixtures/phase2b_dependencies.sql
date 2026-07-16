-- LOCAL PHASE 2B TEST FIXTURE ONLY; LOAD EXPLICITLY FROM THE TEST HARNESS.
-- This file provides only the schema dependencies required by the real,
-- versioned legacy RPCs. It contains no production data or RPC substitutes.

create function public.normalize_identity_email(raw_email text)
returns text
language sql
immutable
set search_path = ''
as $function$
  select nullif(pg_catalog.lower(pg_catalog.btrim(raw_email)), '');
$function$;

create function public.normalize_identity_phone(raw_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  digits text := pg_catalog.regexp_replace(
    coalesce(raw_phone, ''),
    '[^0-9]',
    '',
    'g'
  );
begin
  if pg_catalog.length(digits) in (12, 13)
    and pg_catalog.left(digits, 2) = '55'
  then
    digits := pg_catalog.substr(digits, 3);
  end if;

  return nullif(digits, '');
end;
$function$;

create table public.churches (
  id uuid primary key,
  status text not null
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id),
  full_name text not null,
  email text,
  phone text,
  email_normalized text generated always as (
    public.normalize_identity_email(email)
  ) stored,
  phone_normalized text generated always as (
    public.normalize_identity_phone(phone)
  ) stored,
  city text,
  origin text not null,
  situation text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.journey_models (
  id uuid primary key,
  church_id uuid not null references public.churches(id),
  is_default boolean not null default false,
  status text not null,
  created_at timestamptz not null default now()
);

create table public.journey_milestones (
  id uuid primary key,
  journey_model_id uuid not null
    references public.journey_models(id),
  is_active boolean not null default true,
  position integer not null
);

create table public.person_journeys (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id),
  person_id uuid not null references public.people(id),
  journey_model_id uuid not null
    references public.journey_models(id),
  current_milestone_id uuid
    references public.journey_milestones(id),
  status text not null,
  started_at timestamptz,
  last_progress_at timestamptz,
  progress_percent integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.person_journey_milestones (
  person_journey_id uuid not null
    references public.person_journeys(id) on delete cascade,
  milestone_id uuid not null
    references public.journey_milestones(id),
  status text not null,
  started_at timestamptz,
  completion_source text,
  metadata jsonb not null default '{}'::jsonb,
  primary key (person_journey_id, milestone_id)
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id),
  church_id uuid not null references public.churches(id),
  name text not null,
  whatsapp text not null,
  email text not null,
  church text,
  city text,
  public_access_token uuid not null unique,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.results (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null unique
    references public.participants(id) on delete cascade,
  person_id uuid not null references public.people(id),
  church_id uuid not null references public.churches(id),
  answers jsonb not null,
  scores jsonb not null,
  top_gifts jsonb not null,
  created_at timestamptz not null default now()
);

create table public.journey_event_types (
  id uuid primary key,
  church_id uuid references public.churches(id),
  internal_key text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.journey_events (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id),
  person_id uuid not null references public.people(id),
  person_journey_id uuid references public.person_journeys(id),
  event_type_id uuid not null references public.journey_event_types(id),
  title text not null,
  description text,
  occurred_at timestamptz not null,
  origin text not null,
  source_table text not null,
  source_record_id text not null,
  visibility text not null,
  status text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_table, source_record_id)
);

alter table public.participants enable row level security;
alter table public.results enable row level security;

insert into public.churches (id, status)
values ('10000000-0000-4000-8000-000000000001', 'active');

insert into public.journey_models (
  id,
  church_id,
  is_default,
  status
)
values (
  '20000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  true,
  'active'
);

insert into public.journey_milestones (
  id,
  journey_model_id,
  is_active,
  position
)
values
  (
    '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001',
    true,
    1
  ),
  (
    '30000000-0000-4000-8000-000000000002',
    '20000000-0000-4000-8000-000000000001',
    true,
    2
  );

insert into public.journey_event_types (
  id,
  church_id,
  internal_key,
  is_active
)
values (
  '40000000-0000-4000-8000-000000000001',
  null,
  'spiritual_gifts_test_completed',
  true
);
