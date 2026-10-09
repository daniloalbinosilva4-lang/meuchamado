-- Schema privado e Tabela de Chaves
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

-- Remover assinatura antiga
DROP FUNCTION IF EXISTS public.confirm_profile_photo(uuid, uuid, text, text);

-- Nova assinatura com prova HMAC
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
SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_church_member church_memberships;
  v_current_photo text;
  v_intent person_photo_intents%ROWTYPE;
  v_secret text;
  v_user_id uuid;
  v_payload text;
  v_expected_normalized text;
  v_computed_hmac text;
  v_now_epoch bigint;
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

  -- 2. Recuperação da chave e Validação Criptográfica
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

  -- 3. Autorização de Negócio Dinâmica
  SELECT * INTO v_church_member
  FROM public.church_memberships
  WHERE church_id = p_church_id AND auth_user_id = v_user_id AND status = 'active' AND accepted_at IS NOT NULL;

  IF NOT FOUND OR v_church_member.role NOT IN ('owner', 'administrator', 'pastor') THEN
    RAISE EXCEPTION 'Permissão negada. Apenas administradores podem confirmar fotos.';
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

  IF v_current_photo IS DISTINCT FROM p_expected_photo THEN
    RAISE EXCEPTION 'Conflito de concorrência: A foto vigente é diferente da esperada pela edição.';
  END IF;

  SELECT * INTO v_intent FROM public.person_photo_intents WHERE file_path = p_file_path FOR UPDATE;

  IF v_intent IS NULL THEN
    RAISE EXCEPTION 'Intenção de foto não encontrada para o arquivo %', p_file_path;
  END IF;

  IF v_intent.church_id != p_church_id OR v_intent.person_id != p_person_id THEN
    RAISE EXCEPTION 'A intenção de foto não pertence a esta pessoa/igreja.';
  END IF;

  IF v_intent.status != 'pending' THEN
    RAISE EXCEPTION 'A intenção da foto informada não está pendente (estado atual: %). Impossível confirmar.', v_intent.status;
  END IF;

  UPDATE public.person_photo_intents SET status = 'obsolete', updated_at = now()
  WHERE status = 'active' AND person_id = p_person_id AND church_id = p_church_id;

  UPDATE public.person_photo_intents SET status = 'active', updated_at = now()
  WHERE file_path = p_file_path;

  UPDATE public.people SET photo_url = p_file_path WHERE id = p_person_id;

  PERFORM public.expire_pending_photo_intents(p_person_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_profile_photo(uuid, uuid, text, text, uuid, bigint, text) TO authenticated;
