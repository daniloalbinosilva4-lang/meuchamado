-- ==============================================================================
-- Proposta de Migração: 202610290001_leadership_hierarchy_configurable.sql
-- Módulo: Hierarquia de Liderança Configurável
-- Autor: Antigravity / Meu Chamado — Pacote 75.24 Fase 4
-- Status: PROPOSTO — NÃO APLICADO REMOTAMENTE
-- Aprovação necessária antes de qualquer execução em Staging ou Produção.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. NÍVEIS DE LIDERANÇA CONFIGURÁVEIS POR IGREJA
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.leadership_levels (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id     UUID        NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name          TEXT        NOT NULL,
    description   TEXT,
    rank          INTEGER     NOT NULL DEFAULT 10,
    is_leadership BOOLEAN     NOT NULL DEFAULT false,
    color_hex     TEXT,
    metadata      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    is_active     BOOLEAN     NOT NULL DEFAULT true,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT leadership_levels_rank_positive  CHECK (rank > 0),
    CONSTRAINT leadership_levels_color_format   CHECK (color_hex IS NULL OR color_hex ~ '^#[0-9A-Fa-f]{6}$'),
    CONSTRAINT leadership_levels_name_church_unique UNIQUE (church_id, name)
);

COMMENT ON TABLE  public.leadership_levels IS 'Níveis hierárquicos configuráveis por igreja (Pastor, Coordenador, Líder, etc.).';
COMMENT ON COLUMN public.leadership_levels.rank IS 'Posição na hierarquia: maior = mais alto (ex: 100=Pastor Sênior, 10=Membro).';
COMMENT ON COLUMN public.leadership_levels.is_leadership IS 'true = esta posição representa liderança formal na estrutura da igreja.';

CREATE INDEX IF NOT EXISTS idx_leadership_levels_church_rank
    ON public.leadership_levels(church_id, rank DESC);

CREATE INDEX IF NOT EXISTS idx_leadership_levels_church_active
    ON public.leadership_levels(church_id) WHERE is_active = true;

-- ==============================================================================
-- 2. ATRIBUIÇÕES DE POSIÇÕES HIERÁRQUICAS (COM VALIDADE TEMPORAL)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.leadership_assignments (
    id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id                   UUID        NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id                   UUID        NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    level_id                    UUID        NOT NULL REFERENCES public.leadership_levels(id) ON DELETE RESTRICT,
    supervisor_assignment_id    UUID        REFERENCES public.leadership_assignments(id) ON DELETE SET NULL,
    -- Escopo de atuação (opcional)
    scope_type                  TEXT,       -- 'global', 'group', 'region', 'ministry'
    scope_id                    UUID,       -- ID do objeto de escopo (FK polimórfica)
    -- Validade
    started_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at                    TIMESTAMPTZ,
    -- Auditoria
    assigned_by_person_id       UUID        REFERENCES public.people(id),
    notes                       TEXT,
    metadata                    JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT la_valid_period      CHECK (ended_at IS NULL OR ended_at > started_at),
    CONSTRAINT la_scope_type_check  CHECK (scope_type IS NULL OR scope_type = ANY(
        ARRAY['global', 'group', 'region', 'ministry']
    )),
    CONSTRAINT la_scope_consistency CHECK (
        (scope_type IS NULL AND scope_id IS NULL) OR
        (scope_type IS NOT NULL AND scope_id IS NOT NULL)
    )
);

COMMENT ON TABLE  public.leadership_assignments IS 'Atribuições temporais de posições hierárquicas a pessoas.';
COMMENT ON COLUMN public.leadership_assignments.supervisor_assignment_id IS 'Referência ao assignment do supervisor direto (grafo acíclico).';
COMMENT ON COLUMN public.leadership_assignments.scope_type IS 'Escopo de atuação: global (toda a igreja), group, region ou ministry.';

-- Índices de desempenho
CREATE INDEX IF NOT EXISTS idx_la_church_person
    ON public.leadership_assignments(church_id, person_id);
CREATE INDEX IF NOT EXISTS idx_la_church_level
    ON public.leadership_assignments(church_id, level_id);
CREATE INDEX IF NOT EXISTS idx_la_supervisor
    ON public.leadership_assignments(supervisor_assignment_id);
CREATE INDEX IF NOT EXISTS idx_la_active
    ON public.leadership_assignments(church_id, person_id)
    WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_la_church_active_level
    ON public.leadership_assignments(church_id, level_id)
    WHERE ended_at IS NULL;

-- ==============================================================================
-- 3. LOG DE MOVIMENTAÇÕES (IMUTÁVEL — APENAS INSERT)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.leadership_movement_log (
    id                                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id                           UUID        NOT NULL REFERENCES public.churches(id),
    assignment_id                       UUID        NOT NULL REFERENCES public.leadership_assignments(id),
    person_id                           UUID        NOT NULL REFERENCES public.people(id),
    action                              TEXT        NOT NULL,
    previous_level_id                   UUID        REFERENCES public.leadership_levels(id),
    new_level_id                        UUID        REFERENCES public.leadership_levels(id),
    previous_supervisor_assignment_id   UUID,
    new_supervisor_assignment_id        UUID,
    actor_person_id                     UUID        REFERENCES public.people(id),
    actor_auth_user_id                  UUID,
    reason                              TEXT,
    occurred_at                         TIMESTAMPTZ NOT NULL DEFAULT now(),
    metadata                            JSONB       NOT NULL DEFAULT '{}'::jsonb,

    CONSTRAINT lml_action_check CHECK (action = ANY(ARRAY[
        'assigned', 'transferred', 'promoted', 'demoted', 'ended',
        'supervisor_changed', 'scope_changed'
    ]))
);

COMMENT ON TABLE public.leadership_movement_log IS 'Trilha de auditoria imutável de movimentações hierárquicas.';

CREATE INDEX IF NOT EXISTS idx_lml_church_person
    ON public.leadership_movement_log(church_id, person_id);
CREATE INDEX IF NOT EXISTS idx_lml_occurred_at
    ON public.leadership_movement_log(occurred_at DESC);

-- ==============================================================================
-- 4. FUNÇÃO DE DETECÇÃO DE CIRCULARIDADE
-- Executar ANTES de INSERT/UPDATE em leadership_assignments.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.check_leadership_circular_reference(
    p_assignment_id UUID,
    p_supervisor_id UUID
) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
    ancestor_count INTEGER;
BEGIN
    -- Se não há supervisor, não há circularidade
    IF p_supervisor_id IS NULL THEN
        RETURN;
    END IF;

    -- CTE recursiva: sobe a cadeia de supervisores a partir do candidato
    -- até encontrar p_assignment_id (= circularidade) ou esgotar a árvore
    WITH RECURSIVE ancestry AS (
        -- Ponto de partida: o supervisor proposto
        SELECT a.id, a.supervisor_assignment_id, 1 AS depth
        FROM public.leadership_assignments a
        WHERE a.id = p_supervisor_id

        UNION ALL

        -- Sobe um nível por vez
        SELECT a.id, a.supervisor_assignment_id, anc.depth + 1
        FROM public.leadership_assignments a
        INNER JOIN ancestry anc ON a.id = anc.supervisor_assignment_id
        WHERE anc.depth < 50  -- proteção contra loops pré-existentes
    )
    SELECT COUNT(*) INTO ancestor_count
    FROM ancestry
    WHERE id = p_assignment_id;

    IF ancestor_count > 0 THEN
        RAISE EXCEPTION
            'Circularidade detectada na hierarquia de liderança. '
            'O assignment % já é ancestral de %.',
            p_assignment_id, p_supervisor_id
        USING ERRCODE = 'P0001';
    END IF;
END;
$$;

-- Trigger de proteção
CREATE OR REPLACE FUNCTION public.trg_leadership_assignments_anti_circular()
RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
AS $$
BEGIN
    IF NEW.supervisor_assignment_id IS NOT NULL THEN
        PERFORM public.check_leadership_circular_reference(
            NEW.id,
            NEW.supervisor_assignment_id
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_la_anti_circular ON public.leadership_assignments;
CREATE TRIGGER trg_la_anti_circular
    BEFORE INSERT OR UPDATE OF supervisor_assignment_id
    ON public.leadership_assignments
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_leadership_assignments_anti_circular();

-- ==============================================================================
-- 5. RLS — ISOLAMENTO MULTI-IGREJAS
-- ==============================================================================
ALTER TABLE public.leadership_levels      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadership_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadership_movement_log ENABLE ROW LEVEL SECURITY;

-- leadership_levels: SELECT para membros ativos da mesma igreja
DROP POLICY IF EXISTS "ll_select_own_church" ON public.leadership_levels;
CREATE POLICY "ll_select_own_church" ON public.leadership_levels
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

-- leadership_levels: escrita somente para owner/administrator/pastor
DROP POLICY IF EXISTS "ll_modify_authorized" ON public.leadership_levels;
CREATE POLICY "ll_modify_authorized" ON public.leadership_levels
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor')
        )
    );

-- leadership_assignments: SELECT para membros ativos
DROP POLICY IF EXISTS "la_select_own_church" ON public.leadership_assignments;
CREATE POLICY "la_select_own_church" ON public.leadership_assignments
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

-- leadership_assignments: escrita para owner/administrator/pastor
DROP POLICY IF EXISTS "la_modify_authorized" ON public.leadership_assignments;
CREATE POLICY "la_modify_authorized" ON public.leadership_assignments
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor')
        )
    );

-- leadership_movement_log: somente SELECT para pastor+, sem DELETE
DROP POLICY IF EXISTS "lml_select_authorized" ON public.leadership_movement_log;
CREATE POLICY "lml_select_authorized" ON public.leadership_movement_log
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor')
        )
    );

-- ==============================================================================
-- 6. GRANTS
-- ==============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leadership_levels       TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leadership_assignments   TO authenticated;
GRANT SELECT, INSERT                 ON public.leadership_movement_log  TO authenticated;
GRANT ALL ON public.leadership_levels       TO service_role;
GRANT ALL ON public.leadership_assignments  TO service_role;
GRANT ALL ON public.leadership_movement_log TO service_role;

COMMIT;
