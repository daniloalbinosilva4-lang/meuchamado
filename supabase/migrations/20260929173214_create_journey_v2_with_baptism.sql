DO $$
DECLARE
    rec RECORD;
    v2_model_id UUID;
    life_pos INT;
    v1_milestone RECORD;
    target_version INT;
    new_name TEXT;
    existing_baptism_active BOOLEAN;
BEGIN
    FOR rec IN 
        SELECT m.id, m.church_id, m.version, m.name, m.description, m.settings
        FROM public.journey_models m
        WHERE m.is_default = true 
          AND m.status = 'active'
    LOOP
        -- 2. Guarda de Idempotência Principal:
        -- Verifica se o próprio modelo default já possui Batismo (independente de estar ativo)
        SELECT is_active INTO existing_baptism_active
        FROM public.journey_milestones ms
        WHERE ms.journey_model_id = rec.id
          AND ms.internal_key = 'baptism'
        LIMIT 1;

        IF FOUND THEN
            IF existing_baptism_active THEN
                RAISE NOTICE 'Church %: Default model already contains baptism.', rec.church_id;
            ELSE
                RAISE NOTICE 'Church %: Default model contains inactive baptism and requires manual review.', rec.church_id;
            END IF;
            CONTINUE;
        END IF;

        -- 5. Elegibilidade: Verifica se 'community_life' ativo existe
        SELECT position INTO life_pos
        FROM public.journey_milestones
        WHERE journey_model_id = rec.id 
          AND internal_key = 'community_life' 
          AND is_active = true
        LIMIT 1;

        IF life_pos IS NULL THEN
            CONTINUE; -- 13. Modelo sem community_life
        END IF;

        -- 3. Sucessor Pré-Existente Ambíguo
        IF EXISTS (
            SELECT 1 
            FROM public.journey_models m2
            JOIN public.journey_milestones ms2 ON ms2.journey_model_id = m2.id
            WHERE m2.church_id = rec.church_id
              AND m2.id <> rec.id
              AND m2.version > rec.version
              AND ms2.internal_key = 'baptism'
        ) THEN
            RAISE NOTICE 'SKIPPED — existing baptism successor requires manual review (church %)', rec.church_id;
            CONTINUE;
        END IF;

        -- 4. Versionamento
        SELECT COALESCE(MAX(version), 0) + 1 INTO target_version
        FROM public.journey_models
        WHERE church_id = rec.church_id;

        -- 1. Nome da v2
        new_name := rec.name || ' (v' || target_version || ')';

        IF EXISTS (
            SELECT 1
            FROM public.journey_models
            WHERE church_id = rec.church_id
              AND name = new_name
        ) THEN
            RAISE NOTICE 'Church %: Model name % already exists.', rec.church_id, new_name;
            CONTINUE;
        END IF;

        -- 6. Clone do Modelo
        v2_model_id := gen_random_uuid();

        INSERT INTO public.journey_models (
            id, church_id, name, description, is_default, status, version, settings, created_at, updated_at
        ) VALUES (
            v2_model_id, rec.church_id, new_name, rec.description, false, 'active', target_version, rec.settings, now(), now()
        );

        -- 7. Clone dos Milestones
        FOR v1_milestone IN 
            SELECT * FROM public.journey_milestones
            WHERE journey_model_id = rec.id
            ORDER BY position ASC
        LOOP
            IF v1_milestone.position <= life_pos THEN
                INSERT INTO public.journey_milestones (
                    id, journey_model_id, internal_key, display_name, description, position, icon_name, color_hex, is_required, is_active, completion_criteria, suggested_actions, created_at, updated_at
                ) VALUES (
                    gen_random_uuid(), v2_model_id, v1_milestone.internal_key, v1_milestone.display_name, v1_milestone.description, v1_milestone.position, v1_milestone.icon_name, v1_milestone.color_hex, v1_milestone.is_required, v1_milestone.is_active, v1_milestone.completion_criteria, v1_milestone.suggested_actions, now(), now()
                );
            ELSE
                INSERT INTO public.journey_milestones (
                    id, journey_model_id, internal_key, display_name, description, position, icon_name, color_hex, is_required, is_active, completion_criteria, suggested_actions, created_at, updated_at
                ) VALUES (
                    gen_random_uuid(), v2_model_id, v1_milestone.internal_key, v1_milestone.display_name, v1_milestone.description, v1_milestone.position + 1, v1_milestone.icon_name, v1_milestone.color_hex, v1_milestone.is_required, v1_milestone.is_active, v1_milestone.completion_criteria, v1_milestone.suggested_actions, now(), now()
                );
            END IF;
        END LOOP;

        -- 7. Inserir Batismo
        INSERT INTO public.journey_milestones (
            id, journey_model_id, internal_key, display_name, description, position, icon_name, color_hex, is_required, is_active, completion_criteria, suggested_actions, created_at, updated_at
        ) VALUES (
            gen_random_uuid(), v2_model_id, 'baptism', 'Batismo', 'Decisão pública de fé', life_pos + 1, 'droplet', null, true, true, '{}'::jsonb, '[]'::jsonb, now(), now()
        );

        -- 9. Default Swap
        UPDATE public.journey_models 
        SET is_default = false 
        WHERE id = rec.id;

        UPDATE public.journey_models 
        SET is_default = true 
        WHERE id = v2_model_id;

    END LOOP;
END $$;
