-- ==============================================================================
-- ROLLBACK: PACOTE 75.21 — CRIAÇÃO DE PRÓXIMO PASSO COM VÍNCULO DE MARCO
-- Arquivo: supabase/rollback/202610270002_create_manual_next_step_with_milestone_rollback.sql
-- ==============================================================================

BEGIN;

-- 1. Remove a versão v2 (10 parâmetros)
DROP FUNCTION IF EXISTS "public"."create_manual_next_step_v2"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid", "uuid", "text");
DROP FUNCTION IF EXISTS "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid", "uuid", "text");

-- 2. Restaura a assinatura original canônica de 8 parâmetros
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
declare
  current_auth_user_id uuid;

  resolved_church_id uuid;
  resolved_journey_id uuid;
  resolved_milestone_id uuid;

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

  select ns.id
  into existing_step_id
  from public.next_steps ns
  where ns.created_by_auth_user_id = current_auth_user_id
    and ns.client_request_id = create_manual_next_step.client_request_id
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

  select p.church_id
  into resolved_church_id
  from public.people p
  where p.id = target_person_id
    and p.situation <> 'archived';

  if resolved_church_id is null then
    raise exception 'A pessoa não foi encontrada ou está arquivada.';
  end if;

  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para criar ações pastorais nesta igreja.';
  end if;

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

  if target_responsible_person_id is not null and not exists (
    select 1
    from public.people responsible
    where responsible.id = target_responsible_person_id
      and responsible.church_id = resolved_church_id
      and responsible.situation <> 'archived'
  ) then
    raise exception 'O responsável não pertence à mesma igreja.';
  end if;

  select
    pj.id,
    pj.current_milestone_id
  into
    resolved_journey_id,
    resolved_milestone_id
  from public.person_journeys pj
  where pj.person_id = target_person_id
    and pj.church_id = resolved_church_id
    and pj.status in ('not_started', 'active', 'paused')
  order by
    case when pj.status = 'active' then 0 else 1 end,
    pj.updated_at desc
  limit 1;

  insert into public.next_steps (
    church_id,
    person_id,
    person_journey_id,
    milestone_id,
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
    clean_title,
    clean_description,
    clean_reason,
    step_priority,
    'manual',
    'pending',
    target_responsible_person_id,
    step_due_at,
    'church',
    current_auth_user_id,
    current_auth_user_id,
    create_manual_next_step.client_request_id,
    jsonb_build_object(
      'created_via', 'platform',
      'created_by_auth_user_id', current_auth_user_id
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

REVOKE ALL ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."create_manual_next_step"("uuid", "text", "uuid", "text", "text", "text", timestamp with time zone, "uuid") TO authenticated, service_role;

COMMIT;
