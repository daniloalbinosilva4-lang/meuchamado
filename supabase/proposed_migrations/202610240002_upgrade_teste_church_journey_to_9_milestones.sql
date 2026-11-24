-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202610240002_upgrade_teste_church_journey_to_9_milestones.sql
-- Objetivo: Atualizar explicitamente o modelo legado da Teste Church para os 9 marcos canônicos
-- Igreja Alvo: 91b66075-0300-461f-a731-4f2f337f8332 (Teste Church)
-- Preservação Estrita:
--   1. IDs de marcos existentes são 100% mantidos (chave primária preservada).
--   2. Registros de conclusão (datas, autor, eventos) permanecem intactos.
--   3. Novos marcos são inseridos como 'pending' (NÃO concluídos automaticamente).
--   4. Percentual de progresso é recalculado com base nas 9 etapas.
--   5. Total isolamento multi-tenant (outras congregações não são afetadas).
-- Status: PROPOSTO LOCALMENTE (NÃO APLICAR REMOTAMENTE NO STAGING SEM AUTORIZAÇÃO)
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    target_church_id UUID := '91b66075-0300-461f-a731-4f2f337f8332';
    target_model_id UUID;
    fc_id UUID;
    cd_id UUID;
    mult_id UUID;
    pj_record RECORD;
    completed_cnt INT;
    total_cnt INT;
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

    -- 2. Reposicionar marcos existentes para abrir espaço aos novos marcos:
    --    Posição 1 -> reservada para 'first_contact'
    --    Posição 6 -> reservada para 'calling_discovery'
    --    Posição 9 -> reservada para 'multiplication'
    
    -- Atualização temporária para evitar colisão na constraint de unicidade ou ordem:
    UPDATE public.journey_milestones
    SET position = position + 100
    WHERE journey_model_id = target_model_id;

    -- Atribui as posições definitivas no modelo de 9 etapas
    UPDATE public.journey_milestones SET position = 2 WHERE journey_model_id = target_model_id AND internal_key = 'integration';
    UPDATE public.journey_milestones SET position = 3 WHERE journey_model_id = target_model_id AND internal_key = 'community_life';
    UPDATE public.journey_milestones SET position = 4 WHERE journey_model_id = target_model_id AND internal_key = 'baptism';
    UPDATE public.journey_milestones SET position = 5 WHERE journey_model_id = target_model_id AND internal_key = 'growth';
    UPDATE public.journey_milestones SET position = 7 WHERE journey_model_id = target_model_id AND internal_key = 'service';
    UPDATE public.journey_milestones SET position = 8 WHERE journey_model_id = target_model_id AND internal_key = 'leadership';

    -- 3. Inserir os 3 novos marcos canônicos se não existirem
    -- 3.1 Primeiro Contato (Posição 1)
    SELECT id INTO fc_id FROM public.journey_milestones WHERE journey_model_id = target_model_id AND internal_key = 'first_contact';
    IF fc_id IS NULL THEN
        fc_id := gen_random_uuid();
        INSERT INTO public.journey_milestones (
            id, journey_model_id, internal_key, display_name, description, position, icon_name, is_required, is_active, created_at, updated_at
        ) VALUES (
            fc_id, target_model_id, 'first_contact', 'Primeiro Contato', 'Acolhimento e recepção de novos visitantes na igreja.', 1, 'heart-handshake', true, true, now(), now()
        );
    ELSE
        UPDATE public.journey_milestones SET position = 1, is_active = true WHERE id = fc_id;
    END IF;

    -- 3.2 Descoberta do Chamado (Posição 6)
    SELECT id INTO cd_id FROM public.journey_milestones WHERE journey_model_id = target_model_id AND internal_key = 'calling_discovery';
    IF cd_id IS NULL THEN
        cd_id := gen_random_uuid();
        INSERT INTO public.journey_milestones (
            id, journey_model_id, internal_key, display_name, description, position, icon_name, is_required, is_active, created_at, updated_at
        ) VALUES (
            cd_id, target_model_id, 'calling_discovery', 'Descoberta do Chamado', 'Identificação de dons espirituais, talentos e vocação ministerial.', 6, 'compass', true, true, now(), now()
        );
    ELSE
        UPDATE public.journey_milestones SET position = 6, is_active = true WHERE id = cd_id;
    END IF;

    -- 3.3 Multiplicação (Posição 9)
    SELECT id INTO mult_id FROM public.journey_milestones WHERE journey_model_id = target_model_id AND internal_key = 'multiplication';
    IF mult_id IS NULL THEN
        mult_id := gen_random_uuid();
        INSERT INTO public.journey_milestones (
            id, journey_model_id, internal_key, display_name, description, position, icon_name, is_required, is_active, created_at, updated_at
        ) VALUES (
            mult_id, target_model_id, 'multiplication', 'Multiplicação', 'Formação de novos discípulos, discipulado reprodutivo e expansão ministerial.', 9, 'star', true, true, now(), now()
        );
    ELSE
        UPDATE public.journey_milestones SET position = 9, is_active = true WHERE id = mult_id;
    END IF;

    -- 4. Criar registros 'pending' para os novos marcos nas jornadas existentes da Teste Church
    --    (Regra estrita: NÃO concluir automaticamente etapas novas)
    FOR pj_record IN 
        SELECT id FROM public.person_journeys 
        WHERE church_id = target_church_id 
          AND journey_model_id = target_model_id
    LOOP
        INSERT INTO public.person_journey_milestones (
            person_journey_id, milestone_id, status, started_at, completed_at, completion_source, created_at, updated_at
        ) VALUES
            (pj_record.id, fc_id, 'pending', null, null, null, now(), now()),
            (pj_record.id, cd_id, 'pending', null, null, null, now(), now()),
            (pj_record.id, mult_id, 'pending', null, null, null, now(), now())
        ON CONFLICT (person_journey_id, milestone_id) DO NOTHING;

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

    RAISE NOTICE 'Upgrade do modelo da Teste Church para 9 marcos concluído com sucesso.';
END $$;

COMMIT;
