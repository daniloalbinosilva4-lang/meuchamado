-- ==============================================================================
-- ROLLBACK: 202611210004_visitor_visibility_and_caregiver_responsibles_rollback.sql
-- ==============================================================================

BEGIN;

DROP POLICY IF EXISTS people_select_visitors_reception_roles ON public.people;

CREATE OR REPLACE FUNCTION public.validate_next_step_responsible_membership()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.responsible_person_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.church_memberships cm
        WHERE cm.church_id = NEW.church_id
          AND cm.person_id = NEW.responsible_person_id
          AND cm.status = 'active'
          AND cm.role IN (
            'owner',
            'administrator',
            'pastor',
            'leader',
            'discipler',
            'cell_leader'
          )
    ) THEN
        RAISE EXCEPTION
            'O responsável selecionado não é um usuário interno ativo desta igreja.';
    END IF;

    RETURN NEW;
END;
$$;

COMMIT;
