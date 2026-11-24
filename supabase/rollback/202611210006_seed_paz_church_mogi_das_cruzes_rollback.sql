-- ==============================================================================
-- ROLLBACK: 202611210006_seed_paz_church_mogi_das_cruzes_rollback.sql
-- OBJETIVO: Reverter de forma segura os registros semeados pela migration
--           202611210006_seed_paz_church_mogi_das_cruzes.sql caso ainda não
--           existam dados operacionais vinculados (ex.: public.people).
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    v_church_slug CONSTANT TEXT := 'paz-church-mogi-das-cruzes';
    v_seed_tag CONSTANT TEXT := '202611210006_seed_paz_church_mogi_das_cruzes';
    v_church_id UUID;
BEGIN
    SELECT c.id
    INTO v_church_id
    FROM public.churches c
    WHERE c.settings->>'slug' = v_church_slug
    ORDER BY c.created_at ASC
    LIMIT 1;

    IF v_church_id IS NULL THEN
        RETURN;
    END IF;

    -- Só remove Life Groups e Ministérios semeados sem dependentes ativos
    DELETE FROM public.lifes l
    WHERE l.church_id = v_church_id
      AND l.metadata->>'seeded_by' = v_seed_tag
      AND NOT EXISTS (
          SELECT 1 FROM public.life_members lm WHERE lm.life_id = l.id
      );

    DELETE FROM public.ministries m
    WHERE m.church_id = v_church_id
      AND lower(m.name) IN (
          'atmosfera',
          'paz kids',
          'amor em ação',
          'paz prayer',
          'balcão de informações',
          'louvor e adoração (paz music)',
          'mídia e comunicação',
          'técnica / produção',
          'diflen',
          'diflen start',
          'paz woman',
          'c2b (connect to business)',
          'consolidação / integração'
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.ministry_memberships mm WHERE mm.ministry_id = m.id
      );

    -- Remove igreja somente se foi criada por este seed e não possui pessoas nem memberships operacionais
    IF EXISTS (
        SELECT 1
        FROM public.churches c
        WHERE c.id = v_church_id
          AND c.settings->>'seeded_by' = v_seed_tag
    ) AND NOT EXISTS (
        SELECT 1 FROM public.people p WHERE p.church_id = v_church_id
    ) THEN
        DELETE FROM public.church_memberships cm
        WHERE cm.church_id = v_church_id
          AND cm.metadata->>'seeded_by' = v_seed_tag;

        DELETE FROM public.journey_event_types jet
        WHERE jet.church_id = v_church_id
          AND jet.settings->>'seeded_by' = v_seed_tag
          AND NOT EXISTS (
              SELECT 1 FROM public.journey_events je WHERE je.event_type_id = jet.id
          );

        DELETE FROM public.journey_models jm
        WHERE jm.church_id = v_church_id
          AND jm.settings->>'seeded_by' = v_seed_tag
          AND NOT EXISTS (
              SELECT 1 FROM public.person_journeys pj WHERE pj.journey_model_id = jm.id
          );

        DELETE FROM public.churches
        WHERE id = v_church_id;
    END IF;
END $$;

COMMIT;
