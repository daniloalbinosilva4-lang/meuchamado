-- ==============================================================================
-- PROPOSTA DE MIGRAÇÃO: 202610240001_photo_self_service_and_hmac_sync.sql
-- PACOTE 75.11.1: DESBLOQUEIO SEGURO DE FOTOS E PREPARAÇÃO DA HOMOLOGAÇÃO
-- OBJETIVO:
-- 1. Sincronizar o ambiente Supabase Staging com a assinatura canônica de 7 parâmetros
--    com prova criptográfica HMAC (resolvendo o erro de upload na Web Preview).
-- 2. Habilitar autoatendimento seguro (self-service): permitir que membros comuns
--    atualizem ou removam a sua PRÓPRIA foto de perfil, mantendo o controle total
--    da liderança (owner, administrator, pastor) para fotos de pessoas sob cuidado.
-- 3. Atualizar as políticas de storage para permitir upload e deleção de arquivos
--    vinculados a intenções legítimas tanto por administradores quanto pelo próprio titular.
-- ==============================================================================

-- 1. Infraestrutura Criptográfica Privada
BEGIN;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.photo_validation_keys (
  kid uuid PRIMARY KEY,
  secret_key text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE private.photo_validation_keys FROM PUBLIC, anon, authenticated;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Pré-requisitos idempotentes da Fase 2J (bucket, enum, tabela de intenções e expiração)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-photos',
  'profile-photos',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  CREATE TYPE public.photo_intent_status AS ENUM ('pending', 'active', 'obsolete');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_id_church_id_key'
  ) THEN
    ALTER TABLE public.people
      ADD CONSTRAINT people_id_church_id_key UNIQUE (id, church_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.person_photo_intents (
  file_path text PRIMARY KEY,
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  person_id uuid NOT NULL,
  status public.photo_intent_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_person_photo_intents_person
    FOREIGN KEY (person_id, church_id)
    REFERENCES public.people(id, church_id)
    ON DELETE CASCADE
);

REVOKE ALL ON TABLE public.person_photo_intents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.person_photo_intents TO authenticated;
GRANT ALL ON TABLE public.person_photo_intents TO service_role;

ALTER TABLE public.person_photo_intents ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_person_photo_intents_status ON public.person_photo_intents(status);
CREATE INDEX IF NOT EXISTS idx_person_photo_intents_person_id ON public.person_photo_intents(person_id);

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

CREATE OR REPLACE FUNCTION public.expire_pending_photo_intents(p_person_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.person_photo_intents
  SET status = 'obsolete', updated_at = now()
  WHERE person_id = p_person_id
    AND status = 'pending'
    AND created_at < now() - interval '1 hour';
END;
$$;

REVOKE ALL ON FUNCTION public.expire_pending_photo_intents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_photo_intents(uuid) TO service_role;

-- 2. Atualização de prepare_profile_photo_upload com Suporte a Autoatendimento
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
  v_caller_user_id uuid;
  v_caller_role text;
  v_caller_person_id uuid;
  v_is_authorized boolean := false;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  -- Identificar vínculo e papel do usuário na igreja ativa
  SELECT role, person_id
  INTO v_caller_role, v_caller_person_id
  FROM public.church_memberships
  WHERE auth_user_id = v_caller_user_id
    AND church_id = p_church_id
    AND status = 'active'
    AND accepted_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Acesso negado: Membro inativo ou igreja não vinculada';
  END IF;

  -- Autorização: Liderança OU Autoatendimento (próprio membro)
  IF v_caller_role IN ('owner', 'administrator', 'pastor') THEN
    v_is_authorized := true;
  ELSIF v_caller_person_id IS NOT NULL AND v_caller_person_id = p_person_id THEN
    v_is_authorized := true;
  END IF;

  IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'Acesso negado: Permissão insuficiente para alterar foto de terceiros';
  END IF;

  -- Validar pertencimento da pessoa à igreja
  IF NOT EXISTS (
    SELECT 1 FROM public.people
    WHERE id = p_person_id AND church_id = p_church_id
  ) THEN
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

-- 3. Atualização de confirm_profile_photo com HMAC e Autoatendimento
-- Preservamos temporariamente a assinatura legada de 4 parâmetros para garantir zero downtime durante o deploy da Preview
-- DROP FUNCTION IF EXISTS public.confirm_profile_photo(uuid, uuid, text, text);

CREATE OR REPLACE FUNCTION public.confirm_profile_photo(
  p_church_id uuid,
  p_person_id uuid,
  p_file_path text,
  p_expected_photo text,
  p_proof_kid uuid,
  p_proof_exp bigint,
  p_proof_signature text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_church_member public.church_memberships%ROWTYPE;
  v_current_photo text;
  v_intent public.person_photo_intents%ROWTYPE;
  v_secret text;
  v_user_id uuid;
  v_payload text;
  v_expected_normalized text;
  v_computed_hmac text;
  v_now_epoch bigint;
  v_is_authorized boolean := false;
BEGIN
  -- 1. Identificação básica e Validações de Entrada
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  IF p_church_id IS NULL OR p_person_id IS NULL OR p_file_path IS NULL THEN
    RAISE EXCEPTION 'Campos obrigatórios (church_id, person_id, file_path) não podem ser NULL.';
  END IF;

  IF p_expected_photo = '' THEN
    RAISE EXCEPTION 'expectedPhotoUrl não pode ser uma string vazia (use NULL para vínculo inicial).';
  END IF;

  IF p_file_path !~ ('^' || p_church_id::text || '/' || p_person_id::text || '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp|jpeg)$') THEN
    RAISE EXCEPTION 'O caminho do arquivo não pertence à igreja e pessoa informadas ou não tem formato UUID.';
  END IF;

  IF p_expected_photo IS NOT NULL AND p_expected_photo !~ ('^' || p_church_id::text || '/' || p_person_id::text || '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp|jpeg)$') THEN
    RAISE EXCEPTION 'O caminho do arquivo esperado possui formato inválido.';
  END IF;

  -- 2. Recuperação da chave e Validação Criptográfica HMAC
  IF p_proof_kid IS NULL OR p_proof_signature IS NULL OR p_proof_exp IS NULL THEN
    RAISE EXCEPTION 'Prova de validação ausente ou malformada.';
  END IF;

  IF length(p_proof_signature) != 64 OR p_proof_signature !~ '^[0-9a-fA-F]+$' THEN
    RAISE EXCEPTION 'Assinatura inválida: deve conter exatamente 64 caracteres hexadecimais.';
  END IF;

  SELECT secret_key INTO v_secret
  FROM private.photo_validation_keys
  WHERE kid = p_proof_kid AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave de validação desconhecida ou inativa.';
  END IF;

  IF length(v_secret) < 64 OR length(v_secret) % 2 != 0 OR v_secret !~ '^[0-9a-fA-F]+$' THEN
    RAISE EXCEPTION 'Segredo configurado incorretamente. Exigido mínimo 32 bytes em hexadecimal e comprimento par.';
  END IF;

  v_now_epoch := extract(epoch from now())::bigint;
  IF p_proof_exp <= v_now_epoch OR p_proof_exp > (v_now_epoch + 300) THEN
    RAISE EXCEPTION 'Prova de validação expirada ou com validade superior ao limite.';
  END IF;

  -- Para o HMAC, expectedPhotoUrl nulo é representado como vazio
  v_expected_normalized := COALESCE(p_expected_photo, '');
  v_payload := 'v1|' || p_proof_kid::text || '|' || v_user_id::text || '|' || p_church_id::text || '|' || p_person_id::text || '|' || p_file_path || '|' || v_expected_normalized || '|' || p_proof_exp::text;

  v_computed_hmac := encode(extensions.hmac(v_payload::bytea, decode(v_secret, 'hex'), 'sha256'), 'hex');

  IF v_computed_hmac != p_proof_signature THEN
    RAISE EXCEPTION 'Prova de validação adulterada ou inválida.';
  END IF;

  -- 3. Autorização de Negócio Dinâmica (Liderança OU Autoatendimento)
  SELECT * INTO v_church_member
  FROM public.church_memberships
  WHERE church_id = p_church_id
    AND auth_user_id = v_user_id
    AND status = 'active'
    AND accepted_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permissão negada. Vínculo com a igreja não encontrado.';
  END IF;

  IF v_church_member.role IN ('owner', 'administrator', 'pastor') THEN
    v_is_authorized := true;
  ELSIF v_church_member.person_id IS NOT NULL AND v_church_member.person_id = p_person_id THEN
    v_is_authorized := true;
  END IF;

  IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'Permissão negada. Apenas administradores ou o próprio titular podem confirmar fotos.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.people WHERE id = p_person_id AND church_id = p_church_id
  ) THEN
    RAISE EXCEPTION 'Pessoa não encontrada ou não pertence a esta igreja.';
  END IF;

  -- 4. Idempotência e Confirmação
  SELECT photo_url INTO v_current_photo FROM public.people WHERE id = p_person_id AND church_id = p_church_id FOR UPDATE;

  IF v_current_photo IS NOT DISTINCT FROM p_file_path THEN
    RETURN; -- Idempotente: já foi confirmado (retry legítimo).
  END IF;

  IF p_expected_photo IS NULL THEN
    IF v_current_photo IS NOT NULL THEN
      RAISE EXCEPTION 'Conflito de concorrência: a pessoa já possui uma foto vinculada.';
    END IF;
  ELSE
    IF v_current_photo IS DISTINCT FROM p_expected_photo THEN
      RAISE EXCEPTION 'Conflito de concorrência: a foto atual não coincide com o estado esperado.';
    END IF;
  END IF;

  SELECT * INTO v_intent
  FROM public.person_photo_intents
  WHERE file_path = p_file_path
    AND church_id = p_church_id
    AND person_id = p_person_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Intenção de upload não encontrada para este arquivo.';
  END IF;

  IF v_intent.status != 'pending' THEN
    RAISE EXCEPTION 'Esta intenção de upload já foi utilizada ou está obsoleta.';
  END IF;

  UPDATE public.people
  SET photo_url = p_file_path, updated_at = now()
  WHERE id = p_person_id AND church_id = p_church_id;

  UPDATE public.person_photo_intents
  SET status = 'active', updated_at = now()
  WHERE file_path = p_file_path;

  UPDATE public.person_photo_intents
  SET status = 'obsolete', updated_at = now()
  WHERE person_id = p_person_id
    AND status = 'active'
    AND file_path != p_file_path;

  PERFORM public.expire_pending_photo_intents(p_person_id);
END;
$$;

-- 4. Atualização de remove_profile_photo com Suporte a Autoatendimento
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
  v_caller_user_id uuid;
  v_caller_role text;
  v_caller_person_id uuid;
  v_is_authorized boolean := false;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT role, person_id
  INTO v_caller_role, v_caller_person_id
  FROM public.church_memberships
  WHERE auth_user_id = v_caller_user_id
    AND church_id = p_church_id
    AND status = 'active'
    AND accepted_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Acesso negado: Membro inativo ou igreja não vinculada';
  END IF;

  IF v_caller_role IN ('owner', 'administrator', 'pastor') THEN
    v_is_authorized := true;
  ELSIF v_caller_person_id IS NOT NULL AND v_caller_person_id = p_person_id THEN
    v_is_authorized := true;
  END IF;

  IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'Acesso negado: Permissão insuficiente para remover foto de terceiros';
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

-- 5. Atualização das Políticas RLS do Storage para profile-photos (Suporte a Autoatendimento)
DROP POLICY IF EXISTS "Leitura de foto ativa" ON storage.objects;
DROP POLICY IF EXISTS "Permitir leitura de fotos da própria igreja" ON storage.objects;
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

DROP POLICY IF EXISTS "Leitura de foto obsolete por editores" ON storage.objects;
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
        AND (
          cm.role IN ('owner', 'administrator', 'pastor')
          OR (cm.person_id IS NOT NULL AND cm.person_id = ppi.person_id)
        )
    )
  );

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
        AND (
          cm.role IN ('owner', 'administrator', 'pastor')
          OR (cm.person_id IS NOT NULL AND cm.person_id = ppi.person_id)
        )
    )
  );

DROP POLICY IF EXISTS "Leitura de foto pending por editores ou titular" ON storage.objects;
DROP POLICY IF EXISTS "Leitura de foto pending por editores" ON storage.objects;
CREATE POLICY "Leitura de foto pending por editores ou titular" ON storage.objects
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
        AND (
          cm.role IN ('owner', 'administrator', 'pastor')
          OR (cm.person_id IS NOT NULL AND cm.person_id = ppi.person_id)
        )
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
        AND (
          cm.role IN ('owner', 'administrator', 'pastor')
          OR (cm.person_id IS NOT NULL AND cm.person_id = ppi.person_id)
        )
    )
  );

-- 6. Permissões de Execução Segura
REVOKE ALL ON FUNCTION public.prepare_profile_photo_upload(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_profile_photo_upload(uuid, uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regprocedure('public.confirm_profile_photo(uuid,uuid,text,text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.remove_profile_photo(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_profile_photo(uuid, uuid, text) TO authenticated, service_role;

COMMIT;
