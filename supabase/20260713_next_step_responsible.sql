begin;

-- ============================================================
-- MEU CHAMADO
-- MIGRAÇÃO 009: RESPONSÁVEL PELOS PRÓXIMOS PASSOS
--
-- Esta migração garante que o responsável de uma ação:
-- 1. pertença à mesma igreja;
-- 2. seja um usuário interno ativo;
-- 3. possua um perfil autorizado para receber ações;
-- 4. seja validado no banco mesmo se a API for contornada.
-- ============================================================


create index if not exists
  church_memberships_active_person_role_idx
on public.church_memberships(
  church_id,
  person_id,
  status,
  role
);


create or replace function
  public.validate_next_step_responsible_membership()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if new.responsible_person_id is null then
    return new;
  end if;

  if not exists (
    select 1
    from public.church_memberships cm
    where cm.church_id = new.church_id
      and cm.person_id =
        new.responsible_person_id
      and cm.status = 'active'
      and cm.role in (
        'owner',
        'administrator',
        'pastor',
        'leader',
        'discipler',
        'cell_leader'
      )
  ) then
    raise exception
      'O responsável selecionado não é um usuário interno ativo desta igreja.';
  end if;

  return new;
end;
$function$;


drop trigger if exists
  before_next_steps_validate_responsible
on public.next_steps;


create trigger
  before_next_steps_validate_responsible
before insert or update of
  responsible_person_id,
  church_id
on public.next_steps
for each row
execute function
  public.validate_next_step_responsible_membership();


commit;


-- ============================================================
-- VALIDAÇÃO
-- ============================================================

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
    where namespace_data.nspname = 'public'
      and table_data.relname = 'next_steps'
      and trigger_data.tgname =
        'before_next_steps_validate_responsible'
      and not trigger_data.tgisinternal
  ) as validacao_responsavel_ativa;
