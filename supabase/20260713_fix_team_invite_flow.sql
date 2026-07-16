begin;

-- ============================================================
-- MEU CHAMADO
-- CORREÇÃO DA MIGRAÇÃO 010
--
-- O convite do Supabase retorna a sessão no fragmento da URL.
-- A função abaixo também é corrigida para nunca reativar
-- automaticamente um acesso que foi suspenso.
-- ============================================================


create or replace function
  public.mark_team_invitation_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if
    new.email_confirmed_at is not null
    and (
      old.email_confirmed_at is null
      or old.email_confirmed_at
        is distinct from
        new.email_confirmed_at
    )
  then
    update public.church_memberships
    set
      accepted_at =
        coalesce(
          accepted_at,
          now()
        ),
      updated_at = now()
    where auth_user_id = new.id
      and status = 'active'
      and accepted_at is null;

    update public.user_profiles
    set
      status = 'active',
      updated_at = now()
    where auth_user_id = new.id;
  end if;

  return new;
end;
$function$;


commit;


select
  exists (
    select 1
    from pg_trigger trigger_data
    join pg_class table_data
      on table_data.oid =
        trigger_data.tgrelid
    join pg_namespace namespace_data
      on namespace_data.oid =
        table_data.relnamespace
    where namespace_data.nspname = 'auth'
      and table_data.relname = 'users'
      and trigger_data.tgname =
        'after_auth_user_confirms_team_invitation'
      and not trigger_data.tgisinternal
  ) as gatilho_convite_ativo;
