-- ATENÇÃO: este rollback reabre o acesso interno para associações ativas ainda
-- não aceitas. Use somente para reversão emergencial, após avaliar o impacto de
-- isolamento multi-tenant e registrar a decisão operacional.

begin;

create or replace function public.has_active_church_membership(
  target_church_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.church_memberships cm
    where cm.auth_user_id = (select auth.uid())
      and cm.church_id = target_church_id
      and cm.status = 'active'
  );
$$;

create or replace function public.has_church_role(
  target_church_id uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.church_memberships cm
    where cm.auth_user_id = (select auth.uid())
      and cm.church_id = target_church_id
      and cm.status = 'active'
      and cm.role = any(allowed_roles)
  );
$$;

alter function public.has_active_church_membership(uuid) owner to postgres;
alter function public.has_church_role(uuid, text[]) owner to postgres;

revoke execute
on function public.has_active_church_membership(uuid),
  public.has_church_role(uuid, text[])
from public, anon;

grant execute
on function public.has_active_church_membership(uuid),
  public.has_church_role(uuid, text[])
to authenticated, service_role;

commit;
