begin;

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

commit;
