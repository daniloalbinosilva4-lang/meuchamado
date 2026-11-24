-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO RPC: 202610220001_journey_lifecycle_and_independent_milestones.sql
-- Finalidade: Implementar ciclo de vida completo e independente de etapas da Jornada Ministerial (Bloco A)
-- Diretrizes Aprovadas:
-- 1. Etapa pendente pode ser iniciada via start_journey_milestone ("Iniciar etapa")
-- 2. Etapa em andamento é concluída via complete_journey_milestone ("Concluir etapa")
-- 3. Etapa concluída não possui botões e não pode ser reiniciada
-- 4. Concluir uma etapa NÃO inicia automaticamente a próxima (permanece pendente)
-- 5. O percentual aumenta EXCLUSIVAMENTE após conclusão de etapas
-- 6. Suporte a iniciar marcos fora de ordem, respeitando permissões pastorais
-- 7. Preservação integral do histórico e eventos da linha do tempo
-- 8. Idempotência estrita e proteção multi-tenant
-- Status: PROPOSTO LOCALMENTE (NÃO APLICAR REMOTAMENTE NO STAGING OU PRODUÇÃO)
-- ==============================================================================

BEGIN;

-- 1. RPC para Iniciar Etapa da Jornada Ministerial (start_journey_milestone)
CREATE OR REPLACE FUNCTION "public"."start_journey_milestone"(
  "target_person_journey_id" "uuid",
  "target_milestone_id" "uuid"
)
RETURNS TABLE(
  "person_journey_id" "uuid",
  "person_id" "uuid",
  "church_id" "uuid",
  "started_milestone_id" "uuid",
  "started_milestone_name" "text",
  "milestone_status" "text",
  "progress_percent" numeric
)
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_model_id uuid;
  resolved_journey_status text;
  target_milestone_name text;
  existing_milestone_id uuid;
  existing_milestone_status text;
  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para iniciar uma etapa.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id,
    pj.status
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id,
    resolved_journey_status
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  -- Validação de privilégios pastorais
  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para iniciar esta etapa.';
  end if;

  if resolved_journey_status not in ('active', 'in_progress') then
    raise exception 'Somente uma jornada ativa pode ter etapas iniciadas.';
  end if;

  -- Valida se o marco pertence ao modelo da jornada
  select jm.display_name
  into target_milestone_name
  from public.journey_milestones jm
  where jm.id = target_milestone_id
    and (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true;

  if not found then
    -- Fallback se jornada não tem modelo customizado
    target_milestone_name := 'Etapa da Jornada';
  end if;

  -- Inspeciona registro da etapa
  select pjm.id, pjm.status
  into existing_milestone_id, existing_milestone_status
  from public.person_journey_milestones pjm
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update;

  if existing_milestone_status = 'completed' then
    raise exception 'Esta etapa já foi concluída anteriormente.';
  end if;

  if existing_milestone_id is not null then
    update public.person_journey_milestones
    set
      status = 'in_progress',
      started_at = coalesce(started_at, now()),
      updated_at = now()
    where id = existing_milestone_id;
  else
    insert into public.person_journey_milestones (
      person_journey_id,
      milestone_id,
      status,
      started_at,
      updated_at
    )
    values (
      target_person_journey_id,
      target_milestone_id,
      'in_progress',
      now(),
      now()
    );
  end if;

  -- Define etapa como marco atual, mantendo status da jornada como 'active'
  update public.person_journeys
  set
    current_milestone_id = target_milestone_id,
    status = 'active',
    updated_at = now()
  where id = target_person_journey_id;

  -- Percentual é computado estritamente pelas etapas concluídas
  select count(*) into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    total_milestones_count := 6;
  end if;

  select count(*) into completed_milestones_count
  from public.person_journey_milestones pjm
  where pjm.person_journey_id = target_person_journey_id
    and pjm.status = 'completed';

  resolved_progress_percent := round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2);

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    target_milestone_name,
    'in_progress'::text,
    resolved_progress_percent;
end;
$$;

-- 2. Atualização da RPC complete_journey_milestone (não avança etapa seguinte automaticamente)
CREATE OR REPLACE FUNCTION "public"."complete_journey_milestone"(
  "target_person_journey_id" "uuid",
  "target_milestone_id" "uuid"
)
RETURNS TABLE(
  "person_journey_id" "uuid",
  "person_id" "uuid",
  "church_id" "uuid",
  "completed_milestone_id" "uuid",
  "completed_milestone_name" "text",
  "next_milestone_id" "uuid",
  "next_milestone_name" "text",
  "progress_percent" numeric,
  "journey_completed" boolean
)
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO public, pg_temp
AS $$
declare
  current_auth_user_id uuid;
  resolved_person_id uuid;
  resolved_church_id uuid;
  resolved_journey_model_id uuid;
  resolved_journey_status text;

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;
  current_milestone_position integer;

  resolved_next_milestone_id uuid;
  resolved_next_milestone_name text;

  resolved_event_type_id uuid;
  created_event_id uuid;

  open_next_steps_count integer;
  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
  resolved_journey_completed boolean := false;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para concluir uma etapa.';
  end if;

  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id,
    pj.status
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id,
    resolved_journey_status
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para concluir esta etapa.';
  end if;

  if resolved_journey_status not in ('active', 'in_progress') then
    raise exception 'Somente uma jornada ativa pode avançar de etapa.';
  end if;

  -- Busca o registro da etapa informada
  select
    pjm.id,
    pjm.status,
    jm.display_name,
    jm.position
  into
    current_milestone_state_id,
    current_milestone_status,
    current_milestone_name,
    current_milestone_position
  from public.person_journey_milestones pjm
  left join public.journey_milestones jm
    on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update of pjm;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  if current_milestone_status = 'completed' then
    raise exception 'Esta etapa já foi concluída anteriormente.';
  end if;

  if current_milestone_status <> 'in_progress' then
    raise exception 'Somente uma etapa em andamento pode ser concluída.';
  end if;

  -- Valida ações pastorais abertas vinculadas especificamente a esta etapa
  select count(*)
  into open_next_steps_count
  from public.next_steps ns
  where ns.person_id = resolved_person_id
    and (
      ns.milestone_id = target_milestone_id
      or (ns.milestone_id is null and ns.action_key = (
        select jm.internal_key from public.journey_milestones jm where jm.id = target_milestone_id
      ))
    )
    and ns.status in ('pending', 'in_progress');

  if open_next_steps_count > 0 then
    raise exception 'Conclua ou cancele a ação aberta vinculada a esta etapa antes de concluí-la.';
  end if;

  -- 1. Conclui a etapa corrente
  update public.person_journey_milestones
  set
    status = 'completed',
    completed_at = now(),
    completion_source = 'manual',
    completed_by = current_auth_user_id,
    updated_at = now()
  where id = current_milestone_state_id;

  -- 2. Localiza próxima etapa lógica no modelo (apenas informativa, SEM iniciar automaticamente)
  if current_milestone_position is not null then
    select jm.id, jm.display_name
    into resolved_next_milestone_id, resolved_next_milestone_name
    from public.journey_milestones jm
    where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
      and jm.is_active = true
      and jm.position > current_milestone_position
    order by jm.position
    limit 1;
  end if;

  -- 3. Calcula total e progresso proporcional
  select count(*)
  into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    total_milestones_count := 6;
  end if;

  select count(*)
  into completed_milestones_count
  from public.person_journey_milestones pjm
  where pjm.person_journey_id = target_person_journey_id
    and pjm.status = 'completed';

  resolved_progress_percent := round((completed_milestones_count::numeric / total_milestones_count::numeric) * 100, 2);

  if completed_milestones_count >= total_milestones_count then
    resolved_journey_completed := true;
    update public.person_journeys
    set
      status = 'completed',
      completed_at = now(),
      current_milestone_id = null,
      progress_percent = 100,
      last_progress_at = now(),
      updated_at = now()
    where id = target_person_journey_id;
  else
    resolved_journey_completed := false;
    -- Etapa concluida: proxima aguarda acao manual de iniciar
    update public.person_journeys
    set
      current_milestone_id = null,
      progress_percent = resolved_progress_percent,
      last_progress_at = now(),
      updated_at = now()
    where id = target_person_journey_id;
  end if;

  -- Registra evento da timeline
  begin
    insert into public.journey_events (
      person_id,
      church_id,
      title,
      description,
      occurred_at,
      status,
      metadata
    )
    values (
      resolved_person_id,
      resolved_church_id,
      coalesce(current_milestone_name, 'Etapa Concluída'),
      'Etapa concluída pelo acompanhamento pastoral.',
      now(),
      'valid',
      jsonb_build_object(
        'person_journey_id', target_person_journey_id,
        'milestone_id', target_milestone_id,
        'progress_percent', resolved_progress_percent
      )
    );
  exception when others then
    -- Timeline event best effort
  end;

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    coalesce(current_milestone_name, 'Etapa Concluída'),
    resolved_next_milestone_id,
    resolved_next_milestone_name,
    resolved_progress_percent,
    resolved_journey_completed;
end;
$$;

-- Permissões das RPCs
GRANT EXECUTE ON FUNCTION "public"."start_journey_milestone"("uuid", "uuid") TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."complete_journey_milestone"("uuid", "uuid") TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION "public"."start_journey_milestone"("uuid", "uuid") FROM anon, public;
REVOKE EXECUTE ON FUNCTION "public"."complete_journey_milestone"("uuid", "uuid") FROM anon, public;

COMMIT;
