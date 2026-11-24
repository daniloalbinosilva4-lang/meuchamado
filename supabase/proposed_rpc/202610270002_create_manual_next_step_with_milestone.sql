-- ==============================================================================
-- PACOTE 75.22 — RPC VERSIONADA DE PRÓXIMOS PASSOS COM COMPATIBILIDADE TOTAL
-- Arquivo: supabase/proposed_rpc/202610270002_create_manual_next_step_with_milestone.sql
-- Objetivo: Implementar a versão 2 (v2) com suporte a vínculo contextual atômico
--           (target_milestone_id e target_action_key), PRESERVANDO a assinatura canônica
--           de 8 parâmetros de create_manual_next_step para compatibilidade com clientes
--           existentes (Android v8, scripts e testes).
-- ==============================================================================

BEGIN;

-- 1. Cria a RPC versionada v2 (10 parâmetros) com vínculo contextual de marco
CREATE OR REPLACE FUNCTION "public"."create_manual_next_step_v2"(
  "target_person_id" "uuid",
  "step_title" "text",
  "client_request_id" "uuid",
  "step_description" "text" DEFAULT NULL::"text",
  "step_reason" "text" DEFAULT NULL::"text",
  "step_priority" "text" DEFAULT 'medium'::"text",
  "step_due_at" timestamp with time zone DEFAULT NULL::timestamp with time zone,
  "target_responsible_person_id" "uuid" DEFAULT NULL::"uuid",
  "target_milestone_id" "uuid" DEFAULT NULL::"uuid",
  "target_action_key" "text" DEFAULT NULL::"text"
)
RETURNS TABLE("next_step_id" "uuid", "person_id" "uuid", "church_id" "uuid")
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;

  resolved_church_id uuid;
  resolved_journey_id uuid;
  resolved_journey_model_id uuid;
  resolved_milestone_id uuid := null;
  resolved_action_key text := null;

  existing_step_id uuid;
  created_step_id uuid;

  clean_title text;
  clean_description text;
  clean_reason text;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para criar um próximo passo.';
  end if;

  if client_request_id is null then
    raise exception 'Identificador da solicitação não informado.';
  end if;

  -- 1. Idempotência / Anti-duplicação (por client_request_id e autor)
  select ns.id
  into existing_step_id
  from public.next_steps ns
  where ns.created_by_auth_user_id = current_auth_user_id
    and ns.client_request_id = create_manual_next_step_v2.client_request_id
  limit 1;

  if existing_step_id is not null then
    select ns.church_id
    into resolved_church_id
    from public.next_steps ns
    where ns.id = existing_step_id;

    return query
    select
      existing_step_id,
      target_person_id,
      resolved_church_id;
    return;
  end if;

  -- 2. Validar pessoa alvo e igreja
  select p.church_id
  into resolved_church_id
  from public.people p
  where p.id = target_person_id
    and p.situation <> 'archived';

  if resolved_church_id is null then
    raise exception 'A pessoa não foi encontrada ou está arquivada.';
  end if;

  -- 3. Validar permissões pastorais e de liderança
  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para criar ações pastorais nesta igreja.';
  end if;

  -- 4. Validar conteúdo
  clean_title := trim(coalesce(step_title, ''));
  clean_description := nullif(trim(coalesce(step_description, '')), '');
  clean_reason := nullif(trim(coalesce(step_reason, '')), '');

  if length(clean_title) < 3 then
    raise exception 'O título deve possuir pelo menos 3 caracteres.';
  end if;

  if length(clean_title) > 180 then
    raise exception 'O título deve possuir no máximo 180 caracteres.';
  end if;

  if clean_description is not null and length(clean_description) > 2000 then
    raise exception 'A descrição deve possuir no máximo 2000 caracteres.';
  end if;

  if clean_reason is not null and length(clean_reason) > 1500 then
    raise exception 'O motivo deve possuir no máximo 1500 caracteres.';
  end if;

  if step_priority not in ('low', 'medium', 'high', 'urgent') then
    raise exception 'Prioridade inválida.';
  end if;

  if step_due_at is not null and step_due_at < (now() - interval '24 hours') then
    raise exception 'O prazo não pode estar no passado.';
  end if;

  -- 5. Validar responsável quando informado
  if target_responsible_person_id is not null and not exists (
    select 1
    from public.people responsible
    where responsible.id = target_responsible_person_id
      and responsible.church_id = resolved_church_id
      and responsible.situation <> 'archived'
  ) then
    raise exception 'O responsável não pertence à mesma igreja.';
  end if;

  -- 6. Localizar a Jornada da pessoa
  select
    pj.id,
    pj.journey_model_id
  into
    resolved_journey_id,
    resolved_journey_model_id
  from public.person_journeys pj
  where pj.person_id = target_person_id
    and pj.church_id = resolved_church_id
    and pj.status in ('not_started', 'active', 'paused')
  order by
    case when pj.status = 'active' then 0 else 1 end,
    pj.updated_at desc
  limit 1;

  -- 7. Resolução Atômica e Rigorosa do Marco (sem herança cega)
  resolved_action_key := nullif(trim(target_action_key), '');

  if target_milestone_id is not null then
    if exists (
      select 1
      from public.journey_milestones jm
      join public.journey_models jmod on jmod.id = jm.journey_model_id
      where jm.id = target_milestone_id
        and jmod.church_id = resolved_church_id
        and jm.is_active = true
    ) then
      resolved_milestone_id := target_milestone_id;
    else
      raise exception 'O marco informado não pertence à jornada ativa desta igreja.';
    end if;
  elsif resolved_action_key is not null then
    select jm.id
    into resolved_milestone_id
    from public.journey_milestones jm
    join public.journey_models jmod on jmod.id = jm.journey_model_id
    where jmod.church_id = resolved_church_id
      and (jm.internal_key = resolved_action_key or jm.internal_key = replace(resolved_action_key, '_test', ''))
      and jm.is_active = true
    limit 1;
  else
    resolved_milestone_id := null;
  end if;

  -- 8. Inserção Atômica com Vínculo Correto na Origem
  insert into public.next_steps (
    church_id,
    person_id,
    person_journey_id,
    milestone_id,
    action_key,
    title,
    description,
    reason,
    priority,
    origin,
    status,
    responsible_person_id,
    due_at,
    visibility,
    created_by_auth_user_id,
    updated_by_auth_user_id,
    client_request_id,
    metadata
  )
  values (
    resolved_church_id,
    target_person_id,
    resolved_journey_id,
    resolved_milestone_id,
    resolved_action_key,
    clean_title,
    clean_description,
    clean_reason,
    step_priority,
    'manual',
    'pending',
    target_responsible_person_id,
    step_due_at,
    'pastoral',
    current_auth_user_id,
    current_auth_user_id,
    create_manual_next_step_v2.client_request_id,
    jsonb_build_object(
      'source', 'create_manual_next_step_v2',
      'created_via', 'rpc',
      'has_explicit_milestone', (resolved_milestone_id is not null)
    )
  )
  returning next_steps.id
  into created_step_id;

  return query
  select
    created_step_id,
    target_person_id,
    resolved_church_id;
end;
$$;

-- 2. Mantém e compatibiliza a assinatura canônica de 8 parâmetros delegando para a v2
CREATE OR REPLACE FUNCTION "public"."create_manual_next_step"(
  "target_person_id" "uuid",
  "step_title" "text",
  "client_request_id" "uuid",
  "step_description" "text" DEFAULT NULL::"text",
  "step_reason" "text" DEFAULT NULL::"text",
  "step_priority" "text" DEFAULT 'medium'::"text",
  "step_due_at" timestamp with time zone DEFAULT NULL::timestamp with time zone,
  "target_responsible_person_id" "uuid" DEFAULT NULL::"uuid"
)
RETURNS TABLE("next_step_id" "uuid", "person_id" "uuid", "church_id" "uuid")
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
begin
  -- Delega para a versão v2 passando milestone_id e action_key como NULL
  -- Preservando integralmente clientes legados (Android v8, scripts e testes)
  return query
  select * from public.create_manual_next_step_v2(
    target_person_id,
    step_title,
    client_request_id,
    step_description,
    step_reason,
    step_priority,
    step_due_at,
    target_responsible_person_id,
    null::uuid,
    null::text
  );
end;
$$;

-- 3. Permissões e Revogações em ambas as RPCs
REVOKE ALL ON FUNCTION "public"."create_manual_next_step_v2"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid", "uuid", "text") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."create_manual_next_step_v2"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid", "uuid", "text") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."create_manual_next_step_v2"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid", "uuid", "text") TO authenticated, service_role;

REVOKE ALL ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") TO authenticated, service_role;

COMMIT;
