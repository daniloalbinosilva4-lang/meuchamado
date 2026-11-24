-- ==============================================================================
-- ROLLBACK: 202611210005_fix_journey_responsible_event_type_rollback.sql
-- ==============================================================================

BEGIN;

-- Preserva os tipos de evento caso já existam eventos vinculados em journey_events.
-- Reverte apenas a função trigger para validação estrita anterior caso necessário.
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
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.caregiver_profiles cp
        JOIN public.people p ON p.id = cp.person_id
        WHERE cp.church_id = NEW.church_id
          AND cp.person_id = NEW.responsible_person_id
          AND cp.status = 'approved'
          AND p.church_id = NEW.church_id
          AND p.situation <> 'archived'
    ) THEN
        RAISE EXCEPTION
            'O responsável selecionado não é um líder interno ativo ou cuidador aprovado desta igreja.';
    END IF;

    RETURN NEW;
END;
$$;

COMMIT;
