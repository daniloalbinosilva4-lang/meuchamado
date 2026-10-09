-- TESTE SQL PARA VALIDAÇÃO DA HMAC E DO ESTADO
-- Nota: Este script contém asserções executáveis e transacionais, porém
-- não foi executado localmente porque o framework não provê um banco PostgreSQL em pé
-- durante as checagens estáticas (npx tsc, npm test, etc). Ele deve ser rodado no console SQL.

BEGIN;

-- 1. Setup de Fixtures
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SET local role postgres; -- admin setup

-- Usuário fake de Auth via config
SELECT set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222"}', true);

INSERT INTO auth.users (id) VALUES ('22222222-2222-2222-2222-222222222222') ON CONFLICT DO NOTHING;

-- Chave privada
INSERT INTO private.photo_validation_keys (kid, secret_key, is_active)
VALUES ('11111111-1111-1111-1111-111111111111', '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', true);

-- Chave inativa
INSERT INTO private.photo_validation_keys (kid, secret_key, is_active)
VALUES ('88888888-8888-8888-8888-888888888888', '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', false);

-- Dados base
INSERT INTO public.churches (id, name) VALUES ('33333333-3333-3333-3333-333333333333', 'Test Church');
INSERT INTO public.church_memberships (church_id, auth_user_id, role, status, accepted_at)
VALUES ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'administrator', 'active', now());

INSERT INTO public.people (id, church_id, full_name, photo_url)
VALUES ('44444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333', 'Fulano', NULL);

INSERT INTO public.person_photo_intents (church_id, person_id, file_path, status)
VALUES ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg', 'pending');

INSERT INTO public.person_photo_intents (church_id, person_id, file_path, status)
VALUES ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/99999999-9999-9999-9999-999999999999.jpg', 'obsolete');

-- 2. Testes de Execução
SET local role authenticated;
DO $$
DECLARE
  v_kid uuid := '11111111-1111-1111-1111-111111111111';
  v_church uuid := '33333333-3333-3333-3333-333333333333';
  v_person uuid := '44444444-4444-4444-4444-444444444444';
  v_path text := '33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg';
  v_obsolete_path text := '33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/99999999-9999-9999-9999-999999999999.jpg';
  v_exp bigint := extract(epoch from now())::bigint + 300;
  v_signature text;
  v_intent_status public.photo_intent_status;
  v_person_photo text;
BEGIN
  -- A. Comparação Vetor Fixo vs Hash Esperado
  v_signature := encode(extensions.hmac(
    ('v1|' || v_kid::text || '|22222222-2222-2222-2222-222222222222|' || v_church::text || '|' || v_person::text || '|' || v_path || '||1698765432')::bytea,
    decode('00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', 'hex'),
    'sha256'
  ), 'hex');

  -- Verifica hash exato do Node
  IF v_signature IS DISTINCT FROM 'cb869c2f8dd031bc490df305379f5e245e2eaa1e8fa5f944a6a68c190d03cde7' THEN RAISE EXCEPTION 'Hash HMAC não bate com o esperado'; END IF;

  -- Recalcula assinatura para expiração atual
  v_signature := encode(extensions.hmac(
    ('v1|' || v_kid::text || '|22222222-2222-2222-2222-222222222222|' || v_church::text || '|' || v_person::text || '|' || v_path || '||' || v_exp::text)::bytea,
    decode('00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', 'hex'),
    'sha256'
  ), 'hex');

  -- B. Testes de Erros e Rejeições HMAC

  -- Sem Prova (Chamada direta)
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'Deveria ter falhado (Sem prova)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação ausente ou malformada.%' THEN RAISE EXCEPTION 'Erro inesperado sem prova: %', SQLERRM; END IF; END;

  -- Prova NULL
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, v_kid, v_exp, NULL);
    RAISE EXCEPTION 'Deveria ter falhado (Prova NULL)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação ausente ou malformada.%' THEN RAISE EXCEPTION 'Erro inesperado null: %', SQLERRM; END IF; END;

  -- Chave Desconhecida
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, '77777777-7777-7777-7777-777777777777', v_exp, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Chave Desconhecida)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Chave de validação desconhecida ou inativa.%' THEN RAISE EXCEPTION 'Erro inesperado desconhecida: %', SQLERRM; END IF; END;

  -- Chave Inativa
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, '88888888-8888-8888-8888-888888888888', v_exp, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Chave Inativa)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Chave de validação desconhecida ou inativa.%' THEN RAISE EXCEPTION 'Erro inesperado inativa: %', SQLERRM; END IF; END;

  -- Prova Expirada
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, v_kid, v_exp - 1000, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Expirado)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação expirada ou com validade superior ao limite.%' THEN RAISE EXCEPTION 'Erro inesperado expirado: %', SQLERRM; END IF; END;

  -- Expiração superior a 300s
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, v_kid, v_exp + 1000, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Expiração superior a 300s)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação expirada ou com validade superior ao limite.%' THEN RAISE EXCEPTION 'Erro inesperado superior 300: %', SQLERRM; END IF; END;

  -- Usuário assinado diferente do autenticado
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, v_kid, v_exp, encode(extensions.hmac(('v1|' || v_kid::text || '|11111111-1111-1111-1111-111111111111|' || v_church::text || '|' || v_person::text || '|' || v_path || '||' || v_exp::text)::bytea, decode('00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', 'hex'), 'sha256'), 'hex'));
    RAISE EXCEPTION 'Deveria ter falhado (Usuário diferente)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação adulterada ou inválida.%' THEN RAISE EXCEPTION 'Erro inesperado user diff: %', SQLERRM; END IF; END;

  -- Igreja, pessoa e expected alterados (caminho atualizado para corresponder aos novos IDs, garantindo que a falha seja no HMAC e não na regex do caminho)
  BEGIN
    PERFORM public.confirm_profile_photo('55555555-5555-5555-5555-555555555555', v_person, '55555555-5555-5555-5555-555555555555/44444444-4444-4444-4444-444444444444/00000000-0000-0000-0000-000000000000.jpg', NULL, v_kid, v_exp, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Igreja adulterada)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação adulterada ou inválida.%' THEN RAISE EXCEPTION 'Erro inesperado adulterado: %', SQLERRM; END IF; END;

  BEGIN
    PERFORM public.confirm_profile_photo(v_church, '66666666-6666-6666-6666-666666666666', '33333333-3333-3333-3333-333333333333/66666666-6666-6666-6666-666666666666/00000000-0000-0000-0000-000000000000.jpg', NULL, v_kid, v_exp, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Pessoa adulterada)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação adulterada ou inválida.%' THEN RAISE EXCEPTION 'Erro inesperado adulterado: %', SQLERRM; END IF; END;

  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, '33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/99999999-9999-9999-9999-999999999999.jpg', v_kid, v_exp, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Expected adulterado)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação adulterada ou inválida.%' THEN RAISE EXCEPTION 'Erro inesperado expected adulterado: %', SQLERRM; END IF; END;

  -- Adulteração (outro caminho válido estruturalmente)
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, '33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444/11111111-1111-1111-1111-111111111111.jpg', NULL, v_kid, v_exp, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Adulterado caminho)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%Prova de validação adulterada ou inválida.%' THEN RAISE EXCEPTION 'Erro inesperado caminho adulterado: %', SQLERRM; END IF; END;

  -- Expected Vazio Rejeitado
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_path, '', v_kid, v_exp, v_signature);
    RAISE EXCEPTION 'Deveria ter falhado (Expected vazio)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%expectedPhotoUrl não pode ser uma string vazia%' THEN RAISE EXCEPTION 'Erro inesperado vazio: %', SQLERRM; END IF; END;

  -- Tentar confirmar intenção Obsolete
  BEGIN
    PERFORM public.confirm_profile_photo(v_church, v_person, v_obsolete_path, NULL, v_kid, v_exp, encode(extensions.hmac(
    ('v1|' || v_kid::text || '|22222222-2222-2222-2222-222222222222|' || v_church::text || '|' || v_person::text || '|' || v_obsolete_path || '||' || v_exp::text)::bytea,
    decode('00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', 'hex'), 'sha256'), 'hex'));
    RAISE EXCEPTION 'Deveria ter falhado (Obsolete intent)';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%A intenção da foto informada não está pendente%' THEN RAISE EXCEPTION 'Erro inesperado obsolete: %', SQLERRM; END IF; END;

  -- Verifica que as rejeições NÃO alteraram o estado inicial pending do path base
  SELECT status INTO v_intent_status FROM public.person_photo_intents WHERE file_path = v_path;
  IF v_intent_status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Rejeições alteraram o estado inicial'; END IF;
  SELECT photo_url INTO v_person_photo FROM public.people WHERE id = v_person;
  IF v_person_photo IS NOT NULL THEN RAISE EXCEPTION 'Foto já foi aplicada incorretamente'; END IF;

  -- C. Testar Sucesso da Confirmação
  PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, v_kid, v_exp, v_signature);
  RAISE NOTICE 'Sucesso Confirmado';

  -- Verifica estado pós confirmação
  SELECT status INTO v_intent_status FROM public.person_photo_intents WHERE file_path = v_path;
  IF v_intent_status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'Estado pós-confirmação deveria ser active'; END IF;
  SELECT photo_url INTO v_person_photo FROM public.people WHERE id = v_person;
  IF v_person_photo IS DISTINCT FROM v_path THEN RAISE EXCEPTION 'Foto na tabela de pessoas incorreta'; END IF;

  -- D. Retry Idempotente
  PERFORM public.confirm_profile_photo(v_church, v_person, v_path, NULL, v_kid, v_exp, v_signature);
  RAISE NOTICE 'Retry Idempotente Confirmado';

  -- Verifica que estado não mudou no retry
  SELECT status INTO v_intent_status FROM public.person_photo_intents WHERE file_path = v_path;
  IF v_intent_status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'Estado não deveria mudar no retry'; END IF;

END;
$$;

ROLLBACK;
