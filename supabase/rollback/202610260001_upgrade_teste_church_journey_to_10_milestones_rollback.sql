-- ==============================================================================
-- ROLLBACK DA MIGRAÇÃO: 202610260001_upgrade_teste_church_journey_to_10_milestones_rollback.sql
-- Objetivo: Reverter com segurança o modelo da Teste Church para os 9 marcos canônicos
-- Igreja Alvo: 91b66075-0300-461f-a731-4f2f337f8332 (Teste Church)
-- Preservação Estrita:
--   1. IDs dos marcos do modelo de 9 etapas são preservados.
--   2. Registros de conclusão permanecem válidos.
--   3. 'spiritual_gifts_test' é desativado do modelo.
--   4. Percentual de progresso é recalculado com base nas 9 etapas.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    target_church_id UUID := '91b66075-0300-461f-a731-4f2f337f8332';
    target_model_id UUID;
    sgt_id UUID;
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
        RAISE NOTICE 'Igreja % não possui modelo padrão ativo. Rollback abortado.', target_church_id;
        RETURN;
    END IF;

    -- Desativa o marco spiritual_gifts_test
    SELECT id INTO sgt_id
    FROM public.journey_milestones
    WHERE journey_model_id = target_model_id
      AND internal_key = 'spiritual_gifts_test';

    IF sgt_id IS NOT NULL THEN
        UPDATE public.journey_milestones
        SET is_active = false,
            updated_at = now()
        WHERE id = sgt_id;
    END IF;

    -- Reposiciona temporariamente
    UPDATE public.journey_milestones
    SET position = position + 100
    WHERE journey_model_id = target_model_id;

    -- Restaura posições dos 9 marcos
    UPDATE public.journey_milestones SET position = 1 WHERE journey_model_id = target_model_id AND internal_key = 'first_contact';
    UPDATE public.journey_milestones SET position = 2 WHERE journey_model_id = target_model_id AND internal_key = 'integration';
    UPDATE public.journey_milestones SET position = 3 WHERE journey_model_id = target_model_id AND internal_key = 'community_life';
    UPDATE public.journey_milestones SET position = 4 WHERE journey_model_id = target_model_id AND internal_key = 'baptism';
    UPDATE public.journey_milestones SET position = 5 WHERE journey_model_id = target_model_id AND internal_key = 'growth';
    UPDATE public.journey_milestones SET position = 6 WHERE journey_model_id = target_model_id AND internal_key = 'calling_discovery';
    UPDATE public.journey_milestones SET position = 7 WHERE journey_model_id = target_model_id AND internal_key = 'service';
    UPDATE public.journey_milestones SET position = 8 WHERE journey_model_id = target_model_id AND internal_key = 'leadership';
    UPDATE public.journey_milestones SET position = 9 WHERE journey_model_id = target_model_id AND internal_key = 'multiplication';

    -- Recalcula progresso para jornadas existentes considerando apenas marcos ativos (9)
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
        FROM public.person_journey_milestones pjm
        JOIN public.journey_milestones jm ON jm.id = pjm.milestone_id
        WHERE pjm.person_journey_id = pj_record.id
          AND pjm.status = 'completed'
          AND jm.is_active = true;

        IF total_cnt > 0 THEN
            UPDATE public.person_journeys
            SET progress_percent = round((completed_cnt::numeric / total_cnt::numeric) * 100, 2),
                updated_at = now()
            WHERE id = pj_record.id;
        END IF;
    END LOOP;

    RAISE NOTICE 'Rollback para modelo de 9 etapas concluído com sucesso.';
END $$;

COMMIT;
