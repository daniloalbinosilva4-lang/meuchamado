-- ==============================================================================
-- PACOTE 75.21 — RPC DE REVISÃO DE CONCLUSÃO DE MARCOS NA JORNADA
-- Arquivo: supabase/proposed_rpc/202610270001_review_milestone_completion.sql
-- Objetivo: Permitir que perfis autorizados (owner, administrator, pastor)
--           revisem e reabram etapas concluídas com justificativa obrigatória,
--           preservando o histórico e recalculando o progresso fidedignamente.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION "public"."review_journey_milestone_completion"(
  "target_person_journey_id" "uuid",
  "target_milestone_id" "uuid",
  "review_reason" "text"
)
RETURNS TABLE(
  "person_journey_id" "uuid",
  "person_id" "uuid",
  "church_id" "uuid",
  "milestone_id" "uuid",
  "milestone_name" "text",
  "previous_status" "text",
  "new_status" "text",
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
  resolved_caller_person_id uuid;
  resolved_event_type_id uuid;

  current_milestone_state_id uuid;
  current_milestone_status text;
  current_milestone_name text;

  clean_reason text;
  total_milestones_count integer;
  completed_milestones_count integer;
  resolved_progress_percent numeric;
begin
  current_auth_user_id := auth.uid();
  if current_auth_user_id is null then
    raise exception 'É necessário estar autenticado para revisar a conclusão de uma etapa.';
  end if;

  clean_reason := trim(coalesce(review_reason, ''));
  if length(clean_reason) < 5 then
    raise exception 'É obrigatório informar uma justificativa detalhada (mínimo de 5 caracteres) para revisar a conclusão.';
  end if;

  -- 1. Validar e travar a jornada
  select
    pj.person_id,
    pj.church_id,
    pj.journey_model_id
  into
    resolved_person_id,
    resolved_church_id,
    resolved_journey_model_id
  from public.person_journeys pj
  where pj.id = target_person_journey_id
  for update;

  if not found then
    raise exception 'A jornada informada não foi encontrada.';
  end if;

  -- 2. Validar permissão estrita (apenas owner, administrator e pastor)
  if not public.has_church_role(
    resolved_church_id,
    array['owner', 'administrator', 'pastor']
  ) then
    raise exception 'Somente pastores e administradores possuem permissão para revisar conclusões de etapas.';
  end if;

  -- 3. Localizar e travar o registro do marco
  select
    pjm.id,
    pjm.status,
    coalesce(jm.display_name, 'Etapa')
  into
    current_milestone_state_id,
    current_milestone_status,
    current_milestone_name
  from public.person_journey_milestones pjm
  left join public.journey_milestones jm
    on jm.id = pjm.milestone_id
  where pjm.person_journey_id = target_person_journey_id
    and pjm.milestone_id = target_milestone_id
  for update of pjm;

  if not found then
    raise exception 'A etapa informada não foi encontrada na jornada da pessoa.';
  end if;

  if current_milestone_status <> 'completed' then
    raise exception 'Somente etapas concluídas podem ser revisadas.';
  end if;

  -- 4. Reabrir o marco para "in_progress"
  update public.person_journey_milestones
  set
    status = 'in_progress',
    completed_at = null,
    notes = case
      when notes is null or notes = '' then 'Revisão: ' || clean_reason
      else notes || E'\n[Revisão em ' || to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') || ']: ' || clean_reason
    end,
    updated_at = now()
  where id = current_milestone_state_id;

  -- 5. Registrar evento de auditoria imutável na timeline da pessoa
  select jet.id
  into resolved_event_type_id
  from public.journey_event_types jet
  where jet.internal_key = 'journey_milestone_completed'
    and (jet.church_id is null or jet.church_id = resolved_church_id)
  order by case when jet.church_id = resolved_church_id then 0 else 1 end, jet.created_at
  limit 1;

  if resolved_event_type_id is null then
    select jet.id into resolved_event_type_id
    from public.journey_event_types jet
    where jet.is_active = true
    limit 1;
  end if;

  if resolved_event_type_id is not null then
    insert into public.journey_events (
      church_id,
      person_id,
      person_journey_id,
      event_type_id,
      title,
      description,
      metadata,
      occurred_at,
      status
    )
    values (
      resolved_church_id,
      resolved_person_id,
      target_person_journey_id,
      resolved_event_type_id,
      'Conclusão revisada: ' || current_milestone_name,
      'Etapa reaberta para revisão pastoral. Justificativa: ' || clean_reason,
      jsonb_build_object(
        'action', 'review_milestone_completion',
        'milestone_id', target_milestone_id,
        'milestone_name', current_milestone_name,
        'previous_status', 'completed',
        'new_status', 'in_progress',
        'review_reason', clean_reason,
        'reviewed_by_auth_user_id', current_auth_user_id
      ),
      now(),
      'valid'
    );
  end if;

  -- 6. Recalcular contagem e percentual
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

  -- 7. Atualizar a jornada (restaurar status 'active' e apontar marco corrente)
  update public.person_journeys
  set
    status = 'active',
    completed_at = null,
    current_milestone_id = target_milestone_id,
    progress_percent = resolved_progress_percent,
    last_progress_at = now(),
    updated_at = now()
  where id = target_person_journey_id;

  -- 8. Retorno da tabela
  return query
  select
    target_person_journey_id,
    resolved_person_id,
    resolved_church_id,
    target_milestone_id,
    current_milestone_name,
    'completed'::text,
    'in_progress'::text,
    resolved_progress_percent,
    false::boolean;
end;
$$;

REVOKE ALL ON FUNCTION "public"."review_journey_milestone_completion"("uuid", "uuid", "text") FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "public"."review_journey_milestone_completion"("uuid", "uuid", "text") FROM anon, public;
GRANT EXECUTE ON FUNCTION "public"."review_journey_milestone_completion"("uuid", "uuid", "text") TO authenticated, service_role;

COMMIT;
