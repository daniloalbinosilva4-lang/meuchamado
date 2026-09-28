-- 1. Tabela de Ministérios
CREATE TABLE IF NOT EXISTS public.ministries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  church_id uuid NOT NULL,
  name text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT ministries_church_id_fkey FOREIGN KEY (church_id) REFERENCES public.churches(id) ON DELETE RESTRICT,
  CONSTRAINT ministries_church_id_id_key UNIQUE (church_id, id),
  CONSTRAINT ministries_name_not_empty CHECK (length(trim(name)) > 0)
);

ALTER TABLE public.ministries OWNER TO postgres;

CREATE UNIQUE INDEX ministries_name_church_idx ON public.ministries (church_id, lower(name));

-- 2. Tabela de Vínculos Ministeriais (Participação)
CREATE TABLE IF NOT EXISTS public.ministry_memberships (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  church_id uuid NOT NULL,
  ministry_id uuid NOT NULL,
  person_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member',
  status text NOT NULL DEFAULT 'active',
  joined_at timestamp with time zone NOT NULL DEFAULT now(),
  ended_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT ministry_memberships_role_check CHECK (role IN ('leader', 'member')),
  CONSTRAINT ministry_memberships_status_check CHECK (status IN ('active', 'inactive')),
  CONSTRAINT ministry_memberships_status_ended_at_check CHECK (
    (status = 'active' AND ended_at IS NULL) OR
    (status = 'inactive' AND ended_at IS NOT NULL AND ended_at >= joined_at)
  ),

  CONSTRAINT ministry_memberships_church_id_fkey FOREIGN KEY (church_id) REFERENCES public.churches(id) ON DELETE RESTRICT,
  CONSTRAINT ministry_memberships_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT,
  
  -- Tenant-Aware FK para ministry
  CONSTRAINT ministry_memberships_tenant_ministry_fkey FOREIGN KEY (church_id, ministry_id) REFERENCES public.ministries(church_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.ministry_memberships OWNER TO postgres;

-- 3. Índices (Histórico, Único e Relacionais)
-- Participação ativa única
CREATE UNIQUE INDEX ministry_memberships_single_active_idx 
ON public.ministry_memberships (church_id, ministry_id, person_id) 
WHERE status = 'active';

-- Otimizar busca de todos os participantes/histórico de um Ministério específico
CREATE INDEX ministry_memberships_ministry_idx ON public.ministry_memberships (church_id, ministry_id);

-- Otimizar busca do Perfil 360 buscando as participações/histórico de uma pessoa
CREATE INDEX ministry_memberships_person_idx ON public.ministry_memberships (church_id, person_id);

-- 4. Função e Trigger Tenant-Aware para Person
CREATE FUNCTION public.check_ministry_membership_person_tenant() 
RETURNS trigger
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = NEW.person_id) THEN
    RAISE EXCEPTION 'A pessoa selecionada não existe.';
  END IF;

  IF (SELECT church_id FROM public.people WHERE id = NEW.person_id) != NEW.church_id THEN
    RAISE EXCEPTION 'A pessoa selecionada não pertence à mesma igreja (Tenant Clash).';
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.check_ministry_membership_person_tenant() OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION public.check_ministry_membership_person_tenant() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.check_ministry_membership_person_tenant() FROM anon;

CREATE TRIGGER before_insert_or_update_ministry_membership_person_tenant
BEFORE INSERT OR UPDATE ON public.ministry_memberships
FOR EACH ROW EXECUTE FUNCTION public.check_ministry_membership_person_tenant();

-- 5. Função e Triggers Genéricos de Updated_At (Específicos para Ministérios MVP)
CREATE FUNCTION public.sync_ministry_updated_at()
RETURNS trigger
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.sync_ministry_updated_at() OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION public.sync_ministry_updated_at() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.sync_ministry_updated_at() FROM anon;

CREATE TRIGGER trigger_ministries_sync_updated_at
BEFORE UPDATE ON public.ministries
FOR EACH ROW EXECUTE FUNCTION public.sync_ministry_updated_at();

CREATE TRIGGER trigger_ministry_memberships_sync_updated_at
BEFORE UPDATE ON public.ministry_memberships
FOR EACH ROW EXECUTE FUNCTION public.sync_ministry_updated_at();

-- 6. RLS e Políticas
ALTER TABLE public.ministries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ministry_memberships ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ministries_all_management_roles" ON public.ministries 
FOR ALL TO authenticated 
USING (public.has_church_role(church_id, ARRAY['owner', 'administrator', 'pastor']))
WITH CHECK (public.has_church_role(church_id, ARRAY['owner', 'administrator', 'pastor']));

CREATE POLICY "ministry_memberships_all_management_roles" ON public.ministry_memberships 
FOR ALL TO authenticated 
USING (public.has_church_role(church_id, ARRAY['owner', 'administrator', 'pastor']))
WITH CHECK (public.has_church_role(church_id, ARRAY['owner', 'administrator', 'pastor']));

-- 7. Privilégios Básicos e Service Role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ministries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ministry_memberships TO authenticated;

GRANT ALL ON TABLE public.ministries TO service_role;
GRANT ALL ON TABLE public.ministry_memberships TO service_role;
