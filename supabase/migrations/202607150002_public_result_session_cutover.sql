begin;

-- ESTA MIGRAÇÃO SÓ PODE SER APLICADA APÓS A ATIVAÇÃO E VALIDAÇÃO
-- DO FLUXO DE SESSÃO PÚBLICA SEGURA.
--
-- Ela encerra o acesso direto ao fluxo legado. As APIs server-side
-- continuam autorizadas por meio de service_role e dos wrappers seguros.

revoke execute on function
  public.start_spiritual_gifts_assessment(
    uuid, text, text, text, text, text
  )
from public;

revoke execute on function
  public.complete_spiritual_gifts_assessment(
    uuid, uuid, jsonb, jsonb, jsonb
  )
from public;

revoke execute on function
  public.start_spiritual_gifts_assessment(
    uuid, text, text, text, text, text
  )
from anon, authenticated;

revoke execute on function
  public.complete_spiritual_gifts_assessment(
    uuid, uuid, jsonb, jsonb, jsonb
  )
from anon, authenticated;

grant execute on function
  public.start_spiritual_gifts_assessment(
    uuid, text, text, text, text, text
  )
to service_role;

grant execute on function
  public.complete_spiritual_gifts_assessment(
    uuid, uuid, jsonb, jsonb, jsonb
  )
to service_role;

do $validation$
declare
  legacy_function regprocedure;
begin
  foreach legacy_function in array array[
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)'::regprocedure,
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure
  ]
  loop
    if pg_catalog.has_function_privilege(
      'anon', legacy_function, 'execute'
    ) or pg_catalog.has_function_privilege(
      'authenticated', legacy_function, 'execute'
    ) then
      raise exception
        'Legacy spiritual gifts RPC still has a public client grant.';
    end if;

    if not pg_catalog.has_function_privilege(
      'service_role', legacy_function, 'execute'
    ) then
      raise exception
        'Legacy spiritual gifts RPC is unavailable to service_role.';
    end if;

    if exists (
      select 1
      from pg_catalog.pg_proc as procedure_data
      cross join lateral pg_catalog.aclexplode(
        coalesce(
          procedure_data.proacl,
          pg_catalog.acldefault(
            'f', procedure_data.proowner
          )
        )
      ) as function_acl
      where procedure_data.oid = legacy_function
        and function_acl.grantee = 0
        and function_acl.privilege_type = 'EXECUTE'
    ) then
      raise exception
        'Legacy spiritual gifts RPC still grants EXECUTE to PUBLIC.';
    end if;
  end loop;
end;
$validation$;

commit;
