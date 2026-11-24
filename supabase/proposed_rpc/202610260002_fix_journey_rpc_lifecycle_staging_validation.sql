-- ==============================================================================
-- VALIDAÇÃO READ-ONLY: 202610260002_fix_journey_rpc_lifecycle_staging_validation.sql
-- Objetivo: Verificar se a correção supervisionada das RPCs foi aplicada com sucesso
-- ==============================================================================

DO $$
DECLARE
    start_src text;
    complete_src text;
    has_active_status boolean;
    has_targeted_check boolean;
BEGIN
    -- 1. Obter código fonte de start_journey_milestone
    SELECT prosrc INTO start_src
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'start_journey_milestone';

    IF start_src IS NULL THEN
        RAISE EXCEPTION 'FALHA: Função start_journey_milestone não encontrada no schema public.';
    END IF;

    -- Verifica se grava status = 'active'
    has_active_status := (start_src ILIKE '%status = ''active''%');
    IF NOT has_active_status THEN
        RAISE EXCEPTION 'FALHA: start_journey_milestone ainda não possui a correção para status = ''active''.';
    END IF;
    RAISE NOTICE '✓ start_journey_milestone validada: grava status = ''active'' em person_journeys.';

    -- 2. Obter código fonte de complete_journey_milestone
    SELECT prosrc INTO complete_src
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'complete_journey_milestone';

    IF complete_src IS NULL THEN
        RAISE EXCEPTION 'FALHA: Função complete_journey_milestone não encontrada no schema public.';
    END IF;

    -- Verifica se filtra pelo target_milestone_id
    has_targeted_check := (complete_src ILIKE '%ns.milestone_id = target_milestone_id%');
    IF NOT has_targeted_check THEN
        RAISE EXCEPTION 'FALHA: complete_journey_milestone ainda não filtra ações por target_milestone_id.';
    END IF;
    RAISE NOTICE '✓ complete_journey_milestone validada: validação de ações abertas restrita ao marco alvo.';

    RAISE NOTICE '=======================================================';
    RAISE NOTICE '  TODAS AS VALIDAÇÕES DAS RPCS PASSARAM COM SUCESSO!   ';
    RAISE NOTICE '=======================================================';
END $$;
