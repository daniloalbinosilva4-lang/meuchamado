-- supabase/migrations/20261001161500_person_photo_intents.sql

-- Criar enum de status (pode já existir se rodado antes, portanto protegemos)
DO $$ BEGIN
    CREATE TYPE photo_intent_status AS ENUM ('pending', 'active', 'obsolete');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

ALTER TABLE public.people
  ADD CONSTRAINT people_id_church_id_key UNIQUE (id, church_id);

-- Criar tabela de intents
CREATE TABLE IF NOT EXISTS public.person_photo_intents (
  file_path text PRIMARY KEY,
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  person_id uuid NOT NULL,
  status photo_intent_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_person_photo_intents_person FOREIGN KEY (person_id, church_id) REFERENCES public.people(id, church_id) ON DELETE CASCADE
);

REVOKE ALL ON TABLE public.person_photo_intents
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.person_photo_intents
TO authenticated;

-- Ativar RLS
ALTER TABLE public.person_photo_intents ENABLE ROW LEVEL SECURITY;

-- Índices
CREATE INDEX IF NOT EXISTS idx_person_photo_intents_status ON public.person_photo_intents(status);
CREATE INDEX IF NOT EXISTS idx_person_photo_intents_person_id ON public.person_photo_intents(person_id);

-- RLS policies para a tabela
DROP POLICY IF EXISTS "Leitura de intents da própria igreja" ON public.person_photo_intents;
CREATE POLICY "Leitura de intents da própria igreja" ON public.person_photo_intents
  FOR SELECT TO authenticated
  USING (
    church_id IN (
      SELECT church_id FROM public.church_memberships
      WHERE auth_user_id = auth.uid()
        AND status = 'active'
        AND accepted_at IS NOT NULL
    )
  );


-- Limpeza Condicional (Coordenada com confirmação)
CREATE OR REPLACE FUNCTION expire_pending_photo_intents(p_person_id uuid) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Marca como obsolete as intenções pending mais velhas que 1 hora para essa pessoa
  UPDATE person_photo_intents
  SET status = 'obsolete', updated_at = now()
  WHERE person_id = p_person_id
    AND status = 'pending'
    AND created_at < now() - interval '1 hour';
END;
$$;


-- 1. Preparar upload
CREATE OR REPLACE FUNCTION prepare_profile_photo_upload(
  p_church_id uuid,
  p_person_id uuid,
  p_ext text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uuid uuid;
  v_file_path text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  -- Validar igreja e role real
  IF NOT EXISTS (
    SELECT 1 FROM church_memberships
    WHERE auth_user_id = auth.uid()
      AND church_id = p_church_id
      AND status = 'active'
      AND accepted_at IS NOT NULL
      AND role IN ('owner', 'administrator', 'pastor')
  ) THEN
    RAISE EXCEPTION 'Acesso negado: Papel sem permissão ou membro inativo';
  END IF;

  -- Validar pertencimento da pessoa à igreja
  IF NOT EXISTS (SELECT 1 FROM people WHERE id = p_person_id AND church_id = p_church_id) THEN
    RAISE EXCEPTION 'Pessoa não encontrada na igreja';
  END IF;

  IF p_ext NOT IN ('jpg', 'png', 'webp', 'jpeg') THEN
    RAISE EXCEPTION 'Extensão inválida';
  END IF;

  v_uuid := gen_random_uuid();
  v_file_path := p_church_id::text || '/' || p_person_id::text || '/' || v_uuid::text || '.' || p_ext;

  INSERT INTO person_photo_intents (file_path, church_id, person_id, status)
  VALUES (v_file_path, p_church_id, p_person_id, 'pending');

  RETURN v_file_path;
END;
$$;

-- 2. Confirmar upload
CREATE OR REPLACE FUNCTION confirm_profile_photo(
  p_church_id uuid,
  p_person_id uuid,
  p_file_path text,
  p_expected_photo text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_photo text;
  v_intent_status photo_intent_status;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM church_memberships
    WHERE auth_user_id = auth.uid()
      AND church_id = p_church_id
      AND status = 'active'
      AND accepted_at IS NOT NULL
      AND role IN ('owner', 'administrator', 'pastor')
  ) THEN
    RAISE EXCEPTION 'Acesso negado: Papel sem permissão ou membro inativo';
  END IF;

  -- Expira intents abandonados antigos desta pessoa
  PERFORM expire_pending_photo_intents(p_person_id);

  -- Bloquear a linha da pessoa
  SELECT photo_url INTO v_current_photo FROM people
  WHERE id = p_person_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pessoa não encontrada';
  END IF;

  IF v_current_photo IS NOT DISTINCT FROM p_file_path THEN
    RETURN;
  END IF;

  -- Aceita NULL ou URL string via IS DISTINCT FROM
  IF p_expected_photo IS DISTINCT FROM v_current_photo THEN
    RAISE EXCEPTION 'Conflito: A foto vigente é diferente da esperada';
  END IF;

  -- Bloquear a intenção
  SELECT status INTO v_intent_status FROM person_photo_intents
  WHERE file_path = p_file_path AND person_id = p_person_id
  FOR UPDATE;

  IF NOT FOUND OR v_intent_status != 'pending' THEN
    RAISE EXCEPTION 'Intenção inválida ou não pendente';
  END IF;

  IF v_current_photo IS NOT NULL THEN
    UPDATE person_photo_intents SET status = 'obsolete', updated_at = now()
    WHERE file_path = v_current_photo;
  END IF;

  UPDATE person_photo_intents SET status = 'active', updated_at = now()
  WHERE file_path = p_file_path;

  UPDATE people SET photo_url = p_file_path, updated_at = now()
  WHERE id = p_person_id;
END;
$$;

-- 3. Remover foto
CREATE OR REPLACE FUNCTION remove_profile_photo(
  p_church_id uuid,
  p_person_id uuid,
  p_expected_photo text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_photo text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM church_memberships
    WHERE auth_user_id = auth.uid()
      AND church_id = p_church_id
      AND status = 'active'
      AND accepted_at IS NOT NULL
      AND role IN ('owner', 'administrator', 'pastor')
  ) THEN
    RAISE EXCEPTION 'Acesso negado: Papel sem permissão ou membro inativo';
  END IF;

  SELECT photo_url INTO v_current_photo FROM people
  WHERE id = p_person_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pessoa não encontrada';
  END IF;

  IF v_current_photo IS NULL THEN
    RETURN;
  END IF;

  -- Se expected for explicitamente passado null e v_current_photo não for nulo, impede a remoção!
  IF p_expected_photo IS DISTINCT FROM v_current_photo THEN
    RAISE EXCEPTION 'Conflito: A foto vigente é diferente da esperada';
  END IF;

  UPDATE person_photo_intents SET status = 'obsolete', updated_at = now()
  WHERE file_path = p_expected_photo;

  UPDATE people SET photo_url = NULL, updated_at = now()
  WHERE id = p_person_id;
END;
$$;

-- Revogar execução pública e garantir apenas a logados
REVOKE EXECUTE ON FUNCTION prepare_profile_photo_upload FROM PUBLIC;
GRANT EXECUTE ON FUNCTION prepare_profile_photo_upload TO authenticated;

REVOKE ALL ON FUNCTION
public.confirm_profile_photo(uuid, uuid, text, text)
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION remove_profile_photo FROM PUBLIC;
GRANT EXECUTE ON FUNCTION remove_profile_photo TO authenticated;

REVOKE EXECUTE ON FUNCTION expire_pending_photo_intents FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION expire_pending_photo_intents FROM authenticated;


-- 4. Storage Policies Exclusivas baseadas em Intents

-- Excluir policies residuais e equivocadas
DROP POLICY IF EXISTS "Qualquer pessoa logada pode ver fotos de perfil" ON storage.objects;
DROP POLICY IF EXISTS "Apenas Owner, Admin e Pastor podem fazer upload" ON storage.objects;
DROP POLICY IF EXISTS "Apenas Owner, Admin e Pastor podem atualizar" ON storage.objects;
DROP POLICY IF EXISTS "Apenas Owner, Admin e Pastor podem apagar" ON storage.objects;
DROP POLICY IF EXISTS "Apenas Owner, Admin e Pastor podem apagar desde que a foto não esteja vinculada" ON storage.objects;

-- Excluir as criadas na migration base da Fase 2J
DROP POLICY IF EXISTS "Permitir leitura de fotos da própria igreja" ON storage.objects;
DROP POLICY IF EXISTS "Permitir inserção de fotos para administradores" ON storage.objects;
DROP POLICY IF EXISTS "Permitir exclusão de fotos para administradores" ON storage.objects;

-- Dropar temporariamente as nossas da tentativa anterior para garantir
DROP POLICY IF EXISTS "Leitura de foto ativa ou pendente" ON storage.objects;
DROP POLICY IF EXISTS "Upload permitido apenas para intenção pending" ON storage.objects;
DROP POLICY IF EXISTS "Deleção permitida apenas para obsoletas" ON storage.objects;


-- POLICY: Leitura active
-- Qualquer membro ativo da igreja pode ver fotos ativas.
CREATE POLICY "Leitura de foto ativa" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'active'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
    )
  );

-- POLICY: Leitura pending
-- Apenas editores (owner/admin/pastor) podem ver fotos pending (necessário pro validator backend no download do storage).
CREATE POLICY "Leitura de foto pending por editores" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'pending'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
        AND cm.role IN ('owner', 'administrator', 'pastor')
    )
  );

-- POLICY: Leitura obsolete
-- Apenas editores (owner/admin/pastor) podem ver fotos obsolete (necessário para a listagem na verificação de exclusão).
CREATE POLICY "Leitura de foto obsolete por editores" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'obsolete'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
        AND cm.role IN ('owner', 'administrator', 'pastor')
    )
  );

-- POLICY: Upload (INSERT)
CREATE POLICY "Upload permitido apenas para intenção pending" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'pending'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
        AND cm.role IN ('owner', 'administrator', 'pastor')
    )
  );

-- POLICY: Exclusão (DELETE)
CREATE POLICY "Deleção permitida apenas para obsoletas" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    EXISTS (
      SELECT 1 FROM public.person_photo_intents ppi
      JOIN public.church_memberships cm ON cm.church_id = ppi.church_id
      WHERE ppi.file_path = name
        AND ppi.status = 'obsolete'
        AND cm.auth_user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.accepted_at IS NOT NULL
        AND cm.role IN ('owner', 'administrator', 'pastor')
    )
  );
