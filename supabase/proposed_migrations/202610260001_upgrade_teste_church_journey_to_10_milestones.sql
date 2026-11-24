-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202610260001_upgrade_teste_church_journey_to_10_milestones.sql
-- Objetivo: Evolução do modelo da Teste Church para 10 etapas canônicas com
--           distinção estrita entre Teste de Dons (6) e Descoberta do Chamado (7)
-- Igreja Alvo: 91b66075-0300-461f-a731-4f2f337f8332 (Teste Church)
-- Preservação Estrita:
--   1. IDs de marcos existentes são 100% mantidos (chaves primárias preservadas).
--   2. Registros de conclusão (datas, autor, eventos da timeline) permanecem intactos.
--   3. 'spiritual_gifts_test' é inserido na posição 6 (distinto de 'calling_discovery').
--   4. 'calling_discovery' (7), 'service' (8), 'leadership' (9) e 'multiplication' (10)
--      são reposicionados preservando status.
--   5. Percentual de progresso é recalculado com base nas 10 etapas ativas.
--   6. Total isolamento multi-tenant (nenhuma outra igreja é alterada).
-- Status: PROPOSTO LOCALMENTE (NÃO APLICAR REMOTAMENTE NO STAGING/PRODUÇÃO SEM AUTORIZAÇÃO)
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
    has_completed_gifts BOOLEAN;
BEGIN
    -- 1. Localizar o modelo ativo padrão da Teste Church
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

    -- 2. Reposicionar temporariamente para evitar colisão na constraint de unicidade ou ordem:
    UPDATE public.journey_milestones
    SET position = position + 100
    WHERE journey_model_id = target_model_id;

    -- Atribui as posições definitivas no modelo de 10 etapas:
    -- 1: Primeiro Contato
    -- 2: Integração
    -- 3: Vida em Comunidade (Life)
    -- 4: Batismo
    -- 5: Crescimento
    -- 6: Teste de Dons Espirituais (Novo marco canônico)
    -- 7: Descoberta do Chamado (Pastoral e Vocacional)
    -- 8: Serviço Ministerial
    -- 9: Liderança
    -- 10: Multiplicação
    UPDATE public.journey_milestones SET position = 1 WHERE journey_model_id = target_model_id AND internal_key = 'first_contact';
    UPDATE public.journey_milestones SET position = 2 WHERE journey_model_id = target_model_id AND internal_key = 'integration';
    UPDATE public.journey_milestones SET position = 3 WHERE journey_model_id = target_model_id AND internal_key = 'community_life';
    UPDATE public.journey_milestones SET position = 4 WHERE journey_model_id = target_model_id AND internal_key = 'baptism';
    UPDATE public.journey_milestones SET position = 5 WHERE journey_model_id = target_model_id AND internal_key = 'growth';
    UPDATE public.journey_milestones SET position = 7 WHERE journey_model_id = target_model_id AND internal_key = 'calling_discovery';
    UPDATE public.journey_milestones SET position = 8 WHERE journey_model_id = target_model_id AND internal_key = 'service';
    UPDATE public.journey_milestones SET position = 9 WHERE journey_model_id = target_model_id AND internal_key = 'leadership';
    UPDATE public.journey_milestones SET position = 10 WHERE journey_model_id = target_model_id AND internal_key = 'multiplication';

    -- 3. Inserir ou atualizar o marco 'spiritual_gifts_test' (Posição 6)
    SELECT id INTO sgt_id FROM public.journey_milestones WHERE journey_model_id = target_model_id AND internal_key = 'spiritual_gifts_test';
    IF sgt_id IS NULL THEN
        sgt_id := gen_random_uuid();
        INSERT INTO public.journey_milestones (
            id,
            journey_model_id,
            internal_key,
            display_name,
            description,
            position,
            icon_name,
            is_required,
            is_active,
            created_at,
            updated_at
        ) VALUES (
            sgt_id,
            target_model_id,
            'spiritual_gifts_test',
            'Teste de Dons',
            'Realização e conclusão do teste de dons espirituais da plataforma.',
            6,
            'sparkles',
            true,
            true,
            now(),
            now()
        );
    ELSE
        UPDATE public.journey_milestones
        SET position = 6,
            display_name = 'Teste de Dons',
            is_active = true,
            updated_at = now()
        WHERE id = sgt_id;
    END IF;

    -- 4. Criar registros nas jornadas existentes da Teste Church
    FOR pj_record IN 
        SELECT pj.id, pj.person_id
        FROM public.person_journeys pj
        WHERE pj.church_id = target_church_id 
          AND pj.journey_model_id = target_model_id
    LOOP
        -- Insere marco como pending se ainda não existir
        INSERT INTO public.person_journey_milestones (
            person_journey_id,
            milestone_id,
            status,
            started_at,
            completed_at,
            completion_source,
            created_at,
            updated_at
        ) VALUES (
            pj_record.id,
            sgt_id,
            'pending',
            null,
            null,
            null,
            now(),
            now()
        )
        ON CONFLICT (person_journey_id, milestone_id) DO NOTHING;

        -- Regra E: Se a pessoa já completou o teste de dons no sistema (public.results), vincula a conclusão técnica
        -- enquanto Descoberta do Chamado permanece pendente/em andamento pastoral
        SELECT EXISTS (
            SELECT 1 FROM public.results r
            WHERE r.church_id = target_church_id
              AND r.person_id = pj_record.person_id
        ) INTO has_completed_gifts;

        IF has_completed_gifts THEN
            UPDATE public.person_journey_milestones
            SET status = 'completed',
                completed_at = coalesce(completed_at, now()),
                completion_source = coalesce(completion_source, 'gifts_test'),
                updated_at = now()
            WHERE person_journey_id = pj_record.id
              AND milestone_id = sgt_id
              AND status = 'pending';
        END IF;

        -- 5. Recalcular o progresso proporcional da jornada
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

    RAISE NOTICE 'Upgrade do modelo da Teste Church para 10 etapas concluído com sucesso.';
END $$;

COMMIT;
