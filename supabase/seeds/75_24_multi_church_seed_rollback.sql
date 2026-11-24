-- ==============================================================================
-- ROLLBACK: 75_24_multi_church_seed_rollback.sql
-- Pacote 75.24.1 — Reversão Total e Segura do Seed Multi-Igrejas
--
-- ATENÇÃO: Somente remove registros marcados com package = '75.24'
-- NUNCA utiliza TRUNCATE em tabelas compartilhadas
-- Preserva integralmente todos os registros externos ao seed
-- ==============================================================================

BEGIN;

-- 0. Guard de ambiente
DO $$
BEGIN
    IF current_setting('app.supabase_project_ref', true) = 'tzhtvtgzxlfdmeupcgpg' THEN
        RAISE EXCEPTION 'PROIBIDO: Rollback não pode ser executado em Produção!';
    END IF;
    RAISE NOTICE 'Iniciando rollback ordenado do Seed 75.24.1...';
END $$;

-- 1. Próximos Passos
DELETE FROM public.next_steps WHERE metadata->>'package' = '75.24';

-- 2. Membros dos Grupos (life_members)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'life_members') THEN
        DELETE FROM public.life_members lm
        USING public.lifes l
        WHERE lm.life_id = l.id AND l.metadata->>'package' = '75.24';
    END IF;
END $$;

-- 3. Grupos (lifes)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lifes') THEN
        DELETE FROM public.lifes WHERE metadata->>'package' = '75.24';
    END IF;
END $$;

-- 4. Church Memberships
DELETE FROM public.church_memberships WHERE metadata->>'package' = '75.24';

-- 4.5 Usuários Auth Sintéticos
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
        DELETE FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%';
        RAISE NOTICE 'Usuários auth sintéticos removidos com sucesso.';
    END IF;
END $$;

-- 5. Person Journeys & Milestones
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'person_journey_milestones') THEN
        DELETE FROM public.person_journey_milestones pjm
        USING public.person_journeys pj
        WHERE pjm.person_journey_id = pj.id AND pj.metadata->>'package' = '75.24';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'person_journeys') THEN
        DELETE FROM public.person_journeys WHERE metadata->>'package' = '75.24';
    END IF;
END $$;

-- 6. People
DELETE FROM public.people WHERE metadata->>'package' = '75.24';

-- 7. Churches
DELETE FROM public.churches WHERE settings->>'package' = '75.24';

-- 8. Conferência Final de Resíduos
DO $$
DECLARE
    v_rem_churches INTEGER;
    v_rem_people   INTEGER;
    v_rem_mem      INTEGER;
    v_rem_auth     INTEGER := 0;
BEGIN
    SELECT COUNT(*) INTO v_rem_churches FROM public.churches WHERE settings->>'package' = '75.24';
    SELECT COUNT(*) INTO v_rem_people FROM public.people WHERE metadata->>'package' = '75.24';
    SELECT COUNT(*) INTO v_rem_mem FROM public.church_memberships WHERE metadata->>'package' = '75.24';
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
        SELECT COUNT(*) INTO v_rem_auth FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%';
    END IF;
    IF v_rem_churches > 0 OR v_rem_people > 0 OR v_rem_mem > 0 OR v_rem_auth > 0 THEN
        RAISE EXCEPTION 'ERRO NO ROLLBACK: Resíduos do seed 75.24 detectados! Churches: %, People: %, Memberships: %, Auth: %', v_rem_churches, v_rem_people, v_rem_mem, v_rem_auth;
    END IF;
    RAISE NOTICE 'Rollback do Seed 75.24.1 concluído com sucesso. ZERO resíduos remanescentes.';
END $$;

COMMIT;
