-- ==============================================================================
-- ROLLBACK: 202610240002_upgrade_teste_church_journey_to_9_milestones_rollback.sql
-- Objetivo: Reverter com segurança o modelo da Teste Church de volta para as 6 etapas legadas
-- Resiliência: Suporta interações posteriores de usuários e execuções repetidas sem colisão
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    target_church_id UUID := '91b66075-0300-461f-a731-4f2f337f8332';
    target_model_id UUID;
    integration_id UUID;
    pj_record RECORD;
    completed_cnt INT;
    total_cnt INT;
BEGIN
    SELECT id INTO target_model_id
    FROM public.journey_models
    WHERE church_id = target_church_id
      AND is_default = true
      AND status = 'active'
    ORDER BY version DESC, created_at DESC
    LIMIT 1;

    IF target_model_id IS NULL THEN
        RAISE NOTICE 'Igreja % não possui modelo padrão ativo. Nenhuma alteração realizada.', target_church_id;
        RETURN;
    END IF;

    -- Obter o ID do marco de integração (primeiro marco legado)
    SELECT id INTO integration_id
    FROM public.journey_milestones
    WHERE journey_model_id = target_model_id
      AND internal_key = 'integration';

    -- Se alguma jornada estava com current_milestone_id apontando para um dos 3 marcos novos,
    -- redirecionar para integration (evitando deixar nulo caso tenha havido interação do usuário)
    IF integration_id IS NOT NULL THEN
        UPDATE public.person_journeys
        SET current_milestone_id = integration_id,
            updated_at = now()
        WHERE church_id = target_church_id
          AND journey_model_id = target_model_id
          AND current_milestone_id IN (
              SELECT id FROM public.journey_milestones
              WHERE journey_model_id = target_model_id
                AND internal_key IN ('first_contact', 'calling_discovery', 'multiplication')
          );
    END IF;

    -- 1. Remover registros de person_journey_milestones correspondentes aos 3 novos marcos
    DELETE FROM public.person_journey_milestones
    WHERE milestone_id IN (
        SELECT id FROM public.journey_milestones
        WHERE journey_model_id = target_model_id
          AND internal_key IN ('first_contact', 'calling_discovery', 'multiplication')
    );

    -- 2. Remover os 3 novos marcos de journey_milestones
    DELETE FROM public.journey_milestones
    WHERE journey_model_id = target_model_id
      AND internal_key IN ('first_contact', 'calling_discovery', 'multiplication');

    -- 3. Shift temporário para garantia total contra colisão de constraints de posição
    UPDATE public.journey_milestones
    SET position = position + 100
    WHERE journey_model_id = target_model_id;

    -- Restaurar posições dos 6 marcos legados
    UPDATE public.journey_milestones SET position = 1 WHERE journey_model_id = target_model_id AND internal_key = 'integration';
    UPDATE public.journey_milestones SET position = 2 WHERE journey_model_id = target_model_id AND internal_key = 'community_life';
    UPDATE public.journey_milestones SET position = 3 WHERE journey_model_id = target_model_id AND internal_key = 'baptism';
    UPDATE public.journey_milestones SET position = 4 WHERE journey_model_id = target_model_id AND internal_key = 'growth';
    UPDATE public.journey_milestones SET position = 5 WHERE journey_model_id = target_model_id AND internal_key = 'service';
    UPDATE public.journey_milestones SET position = 6 WHERE journey_model_id = target_model_id AND internal_key = 'leadership';

    -- 4. Recalcular percentual de progresso com base nos 6 marcos legados
    FOR pj_record IN 
        SELECT id FROM public.person_journeys 
        WHERE church_id = target_church_id 
          AND journey_model_id = target_model_id
    LOOP
        SELECT count(*) INTO total_cnt
        FROM public.journey_milestones
        WHERE journey_model_id = target_model_id
          AND is_active = true;

        SELECT count(*) INTO completed_cnt
        FROM public.person_journey_milestones
        WHERE person_journey_id = pj_record.id
          AND status = 'completed';

        IF total_cnt > 0 THEN
            UPDATE public.person_journeys
            SET progress_percent = round((completed_cnt::numeric / total_cnt::numeric) * 100, 2),
                updated_at = now()
            WHERE id = pj_record.id;
        END IF;
    END LOOP;

    RAISE NOTICE 'Rollback do modelo da Teste Church para 6 marcos concluído com sucesso.';
END $$;

COMMIT;
