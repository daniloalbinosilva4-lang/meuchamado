-- ==============================================================================
-- PACOTE 75.21 — PROTEÇÃO E BLOQUEIO DE CICLO MANUAL NO MARCO TESTE DE DONS
-- Arquivo: supabase/proposed_rpc/202610270003_protect_spiritual_gifts_milestone_lifecycle.sql
-- Objetivo: Garantir que o marco spiritual_gifts_test NÃO possa ser iniciado
--           ou concluído manualmente pelas RPCs genéricas start_journey_milestone
--           e complete_journey_milestone (REGRA CRÍTICA P0), preservando a assinatura
--           de 7 colunas em start_journey_milestone e a resolução correta de FKs.
-- ==============================================================================

BEGIN;

-- 1. Atualização da RPC start_journey_milestone com guarda P0 e assinatura de 7 colunas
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

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;
  current_milestone_key text;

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

  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler']
  ) then
    raise exception 'Você não possui permissão para iniciar esta etapa.';
  end if;

  if resolved_journey_status not in ('active', 'not_started', 'in_progress') then
    raise exception 'Somente uma jornada ativa pode iniciar etapas.';
  end if;

  select
    pjm.id,
    pjm.status,
    jm.display_name,
    jm.internal_key
  into
    current_milestone_state_id,
    current_milestone_status,
    current_milestone_name,
    current_milestone_key
  from public.person_journey_milestones pjm
  left join public.journey_milestones jm
    on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update of pjm;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  -- REGRA P0: Bloqueio estrito no servidor para Teste de Dons
  if current_milestone_key in ('spiritual_gifts_test', 'spiritual_gifts') then
    raise exception 'O marco Teste de Dons possui ciclo de vida automatizado e não pode ser iniciado manualmente. Direcione o membro para responder ao questionário oficial.';
  end if;

  if current_milestone_status = 'completed' then
    raise exception 'Esta etapa já foi concluída anteriormente.';
  end if;

  if current_milestone_status = 'in_progress' then
    raise exception 'Esta etapa já está em andamento.';
  end if;

  -- Atualiza o marco para in_progress
  update public.person_journey_milestones
  set
    status = 'in_progress',
    started_at = coalesce(started_at, now()),
    updated_at = now()
  where id = current_milestone_state_id;

  update public.person_journeys
  set
    status = 'active',
    current_milestone_id = target_milestone_id,
    updated_at = now()
  where id = target_person_journey_id;

  -- Recalcula progresso
  select count(*) into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    total_milestones_count := 10;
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
    current_milestone_name,
    'in_progress'::text,
    resolved_progress_percent;
end;
$$;

-- 2. Atualização da RPC complete_journey_milestone com guarda P0 e resolução de completed_by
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
  current_milestone_key text;
  current_milestone_position integer;

  resolved_next_milestone_id uuid;
  resolved_next_milestone_name text;
  resolved_pastor_person_id uuid;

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

  select
    pjm.id,
    pjm.status,
    jm.display_name,
    jm.position,
    jm.internal_key
  into
    current_milestone_state_id,
    current_milestone_status,
    current_milestone_name,
    current_milestone_position,
    current_milestone_key
  from public.person_journey_milestones pjm
  left join public.journey_milestones jm
    on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update of pjm;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  -- REGRA P0: Bloqueio estrito no servidor para conclusão manual do Teste de Dons
  if current_milestone_key in ('spiritual_gifts_test', 'spiritual_gifts') then
    raise exception 'O marco Teste de Dons NÃO pode ser concluído manualmente por líderes ou administradores. A conclusão ocorre exclusivamente de forma automática após a finalização legítima do teste pelo membro.';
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

  -- Resolve o vínculo da pessoa do pastor para satisfazer person_journey_milestones_completed_by_fkey
  select cm.person_id
  into resolved_pastor_person_id
  from public.church_memberships cm
  where cm.auth_user_id = current_auth_user_id
    and cm.church_id = resolved_church_id
    and cm.status = 'active'
  limit 1;

  -- Conclui a etapa corrente
  update public.person_journey_milestones
  set
    status = 'completed',
    completed_at = now(),
    completion_source = 'manual',
    completed_by = coalesce(resolved_pastor_person_id, (select p.id from public.people p where p.id = current_auth_user_id)),
    updated_at = now()
  where id = current_milestone_state_id;

  -- Localiza próxima etapa lógica no modelo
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

  -- Calcula total e progresso proporcional
  select count(*)
  into total_milestones_count
  from public.journey_milestones jm
  where (jm.journey_model_id = resolved_journey_model_id or resolved_journey_model_id is null)
    and jm.is_active = true;

  if total_milestones_count is null or total_milestones_count = 0 then
    total_milestones_count := 10;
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
    update public.person_journeys
    set
      status = 'active',
      current_milestone_id = null,
      progress_percent = resolved_progress_percent,
      last_progress_at = now(),
      updated_at = now()
    where id = target_person_journey_id;
  end if;

  -- Inserir evento na timeline
  insert into public.journey_events (
    church_id,
    person_id,
    title,
    description,
    metadata,
    occurred_at,
    status
  )
  values (
    resolved_church_id,
    resolved_person_id,
    'Etapa concluída: ' || current_milestone_name,
    'Etapa ministerial concluída pela liderança.',
    jsonb_build_object(
      'completed_milestone_id', target_milestone_id,
      'completed_milestone_name', current_milestone_name,
      'next_milestone_id', resolved_next_milestone_id,
      'next_milestone_name', resolved_next_milestone_name,
      'progress_percent', resolved_progress_percent,
      'journey_completed', resolved_journey_completed,
      'completed_by_auth_user_id', current_auth_user_id
    ),
    now(),
    'valid'
  );

  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    current_milestone_name,
    resolved_next_milestone_id,
    resolved_next_milestone_name,
    resolved_progress_percent,
    resolved_journey_completed;
end;
$$;

-- 3. Permissões e Revogações
REVOKE ALL ON FUNCTION "public"."start_journey_milestone"("uuid", "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."start_journey_milestone"("uuid", "uuid") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."start_journey_milestone"("uuid", "uuid") TO authenticated, service_role;

REVOKE ALL ON FUNCTION "public"."complete_journey_milestone"("uuid", "uuid") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."complete_journey_milestone"("uuid", "uuid") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."complete_journey_milestone"("uuid", "uuid") TO authenticated, service_role;

COMMIT;
