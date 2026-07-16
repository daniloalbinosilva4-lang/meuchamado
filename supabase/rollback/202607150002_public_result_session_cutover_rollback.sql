begin;

-- ROLLBACK DE EMERGÊNCIA.
--
-- Esta restauração reabre temporariamente o fluxo legado para clientes
-- anon e authenticated. Use somente para recuperar uma indisponibilidade
-- confirmada, enquanto a causa do fluxo seguro é corrigida.

grant execute on function
  public.start_spiritual_gifts_assessment(
    uuid, text, text, text, text, text
  )
to anon, authenticated, service_role;

grant execute on function
  public.complete_spiritual_gifts_assessment(
    uuid, uuid, jsonb, jsonb, jsonb
  )
to anon, authenticated, service_role;

do $validation$
declare
  legacy_function regprocedure;
begin
  foreach legacy_function in array array[
    'public.start_spiritual_gifts_assessment(uuid,text,text,text,text,text)'::regprocedure,
    'public.complete_spiritual_gifts_assessment(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure
  ]
  loop
    if not pg_catalog.has_function_privilege(
      'anon', legacy_function, 'execute'
    ) or not pg_catalog.has_function_privilege(
      'authenticated', legacy_function, 'execute'
    ) or not pg_catalog.has_function_privilege(
      'service_role', legacy_function, 'execute'
    ) then
      raise exception
        'Emergency legacy RPC grants were not restored.';
    end if;
  end loop;
end;
$validation$;

commit;
