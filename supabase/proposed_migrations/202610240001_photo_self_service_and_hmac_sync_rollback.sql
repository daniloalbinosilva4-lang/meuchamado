-- ==============================================================================
-- ROLLBACK DA PROPOSTA DE MIGRAÇÃO: 202610240001_photo_self_service_and_hmac_sync_rollback.sql
-- PACOTE 75.11.1: DESBLOQUEIO SEGURO DE FOTOS E PREPARAÇÃO DA HOMOLOGAÇÃO
-- OBJETIVO: Reverter as alterações de autoatendimento e restaurar o estado restrito à liderança.
-- ==============================================================================

-- 1. Restaurar prepare_profile_photo_upload restrito apenas à liderança
BEGIN;

CREATE OR REPLACE FUNCTION public.prepare_profile_photo_upload(
  p_church_id uuid,
  p_person_id uuid,
  p_ext text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uuid uuid;
  v_file_path text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.church_memberships
    WHERE auth_user_id = auth.uid()
      AND church_id = p_church_id
      AND status = 'active'
      AND accepted_at IS NOT NULL
      AND role IN ('owner', 'administrator', 'pastor')
  ) THEN
    RAISE EXCEPTION 'Acesso negado: Papel sem permissão ou membro inativo';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = p_person_id AND church_id = p_church_id) THEN
    RAISE EXCEPTION 'Pessoa não encontrada na igreja';
  END IF;

  IF p_ext NOT IN ('jpg', 'png', 'webp', 'jpeg') THEN
    RAISE EXCEPTION 'Extensão inválida';
  END IF;

  v_uuid := gen_random_uuid();
  v_file_path := p_church_id::text || '/' || p_person_id::text || '/' || v_uuid::text || '.' || p_ext;

  INSERT INTO public.person_photo_intents (file_path, church_id, person_id, status)
  VALUES (v_file_path, p_church_id, p_person_id, 'pending');

  RETURN v_file_path;
END;
$$;

-- 2. Restaurar confirm_profile_photo legada (4 parâmetros) e remover a sobrecarga de 7 parâmetros
DROP FUNCTION IF EXISTS public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text);

CREATE OR REPLACE FUNCTION public.confirm_profile_photo(
  p_church_id uuid,
  p_person_id uuid,
  p_file_path text,
  p_expected_photo text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_photo text;
  v_intent_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.church_memberships
    WHERE auth_user_id = auth.uid()
      AND church_id = p_church_id
      AND status = 'active'
      AND accepted_at IS NOT NULL
      AND role IN ('owner', 'administrator', 'pastor')
  ) THEN
    RAISE EXCEPTION 'Acesso negado: Papel sem permissão ou membro inativo';
  END IF;

  SELECT photo_url INTO v_current_photo FROM public.people
  WHERE id = p_person_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pessoa não encontrada';
  END IF;

  IF v_current_photo IS NOT DISTINCT FROM p_file_path THEN
    RETURN;
  END IF;

  IF p_expected_photo IS DISTINCT FROM v_current_photo THEN
    RAISE EXCEPTION 'Conflito: A foto vigente é diferente da esperada';
  END IF;

  SELECT status INTO v_intent_status FROM public.person_photo_intents
  WHERE file_path = p_file_path AND person_id = p_person_id
  FOR UPDATE;

  IF NOT FOUND OR v_intent_status != 'pending' THEN
    RAISE EXCEPTION 'Intenção inválida ou não pendente';
  END IF;

  IF v_current_photo IS NOT NULL THEN
    UPDATE public.person_photo_intents SET status = 'obsolete', updated_at = now()
    WHERE file_path = v_current_photo;
  END IF;

  UPDATE public.people
  SET photo_url = p_file_path, updated_at = now()
  WHERE id = p_person_id AND church_id = p_church_id;

  UPDATE public.person_photo_intents
  SET status = 'active', updated_at = now()
  WHERE file_path = p_file_path;
END;
$$;

-- 3. Restaurar remove_profile_photo restrito apenas à liderança
CREATE OR REPLACE FUNCTION public.remove_profile_photo(
  p_church_id uuid,
  p_person_id uuid,
  p_expected_photo text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_photo text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.church_memberships
    WHERE auth_user_id = auth.uid()
      AND church_id = p_church_id
      AND status = 'active'
      AND accepted_at IS NOT NULL
      AND role IN ('owner', 'administrator', 'pastor')
  ) THEN
    RAISE EXCEPTION 'Acesso negado: Papel sem permissão ou membro inativo';
  END IF;

  SELECT photo_url INTO v_current_photo FROM public.people
  WHERE id = p_person_id AND church_id = p_church_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pessoa não encontrada';
  END IF;

  IF v_current_photo IS NULL THEN
    RETURN;
  END IF;

  IF p_expected_photo IS NOT NULL AND p_expected_photo IS DISTINCT FROM v_current_photo THEN
    RAISE EXCEPTION 'Conflito: A foto vigente é diferente da esperada';
  END IF;

  UPDATE public.person_photo_intents
  SET status = 'obsolete', updated_at = now()
  WHERE file_path = v_current_photo
    AND church_id = p_church_id
    AND person_id = p_person_id;

  UPDATE public.people
  SET photo_url = NULL, updated_at = now()
  WHERE id = p_person_id AND church_id = p_church_id;
END;
$$;

-- 4. Restaurar Policies de Storage restritas apenas à liderança
DROP POLICY IF EXISTS "Upload permitido apenas para intenção pending" ON storage.objects;
DROP POLICY IF EXISTS "Upload permitido apenas para intenção pending ou titular" ON storage.objects;
DROP POLICY IF EXISTS "Permitir inserção de fotos para administradores" ON storage.objects;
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

DROP POLICY IF EXISTS "Leitura de foto pending por editores ou titular" ON storage.objects;
DROP POLICY IF EXISTS "Leitura de foto pending por editores" ON storage.objects;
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

DROP POLICY IF EXISTS "Deleção permitida apenas para obsoletas" ON storage.objects;
DROP POLICY IF EXISTS "Deleção permitida apenas para obsoletas ou titular" ON storage.objects;
DROP POLICY IF EXISTS "Permitir exclusão de fotos para administradores" ON storage.objects;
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

-- 5. Restaurar Permissões Seguras
REVOKE ALL ON FUNCTION public.prepare_profile_photo_upload(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_profile_photo_upload(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.remove_profile_photo(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_profile_photo(uuid, uuid, text) TO authenticated;

COMMIT;
