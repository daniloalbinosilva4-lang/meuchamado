import subprocess
import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')

ROOT = "C:/Projetos/Meu-Chamado-Codex"
NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe"
CLI_PATH = os.path.join(ROOT, "node_modules", "supabase", "dist", "supabase.js")

def run_query(sql):
    proc = subprocess.run([
        NODE_BIN, CLI_PATH, 'db', 'query', '--linked', '--workdir', ROOT, sql
    ], capture_output=True, text=True, encoding='utf-8')
    out = proc.stdout
    first_brace = out.find('{')
    if first_brace != -1:
        data = json.loads(out[first_brace:])
        if '_tag' in data and data['_tag'] == 'Error':
            raise Exception(f"SQL execution error: {json.dumps(data)}")
        return data.get('rows', [])
    if proc.returncode != 0:
        raise Exception(f"Process error (code {proc.returncode}): {proc.stderr} | stdout: {proc.stdout}")
    return []

print("================================================================================")
print("   MEU CHAMADO — ETAPA 5 & 6: TESTE DE SESSÕES AUTENTICADAS E RLS REAL         ")
print("================================================================================\n")

RLS_TEST_SQL = """
-- Teste de distinção entre Service Role (Admin) e Sessão Authenticated
DO $$
DECLARE
  -- Variáveis de controle
  v_admin_people_count INTEGER;
  v_admin_lifes_count INTEGER;
  
  -- Sessão Pastor Renato (Esperança Viva)
  v_iev_pastor_id uuid := 'aaaaaaaa-7524-a000-0001-000000000001';
  v_iev_church_id uuid := '11111111-7524-0001-0001-000000000001';
  v_iev_people_seen INTEGER;
  v_iev_other_people_seen INTEGER;
  v_iev_lifes_seen INTEGER;
  v_iev_other_lifes_seen INTEGER;
  v_iev_next_steps_seen INTEGER;
  v_iev_other_next_steps_seen INTEGER;
  v_iev_memberships_seen INTEGER;
  v_iev_other_memberships_seen INTEGER;

  -- Sessão Pastor Caminho (Comunidade Caminho)
  v_ca_pastor_id uuid := 'aaaaaaaa-7524-a000-0002-000000000001';
  v_ca_church_id uuid := '11111111-7524-0001-0002-000000000001';
  v_ca_people_seen INTEGER;
  v_ca_iev_people_seen INTEGER;

  -- Testes de mutação proibida (cross-tenant)
  v_cross_update_rows INTEGER;
  v_cross_delete_rows INTEGER;
BEGIN
  -- 1. CONSULTA ADMINISTRATIVA (sem RLS restritivo de usuário)
  SELECT count(*) INTO v_admin_people_count FROM people;
  SELECT count(*) INTO v_admin_lifes_count FROM lifes;

  -- 2. IMPERSONAÇÃO: Pastor Renato da Esperança Viva
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_iev_pastor_id::text, true);

  -- Pessoas da sua igreja vs outras
  SELECT count(*) INTO v_iev_people_seen FROM people WHERE church_id = v_iev_church_id;
  SELECT count(*) INTO v_iev_other_people_seen FROM people WHERE church_id <> v_iev_church_id;

  -- Grupos (lifes) da sua igreja vs outras
  SELECT count(*) INTO v_iev_lifes_seen FROM lifes WHERE church_id = v_iev_church_id;
  SELECT count(*) INTO v_iev_other_lifes_seen FROM lifes WHERE church_id <> v_iev_church_id;

  -- Próximos passos da sua igreja vs outras
  SELECT count(*) INTO v_iev_next_steps_seen FROM next_steps WHERE church_id = v_iev_church_id;
  SELECT count(*) INTO v_iev_other_next_steps_seen FROM next_steps WHERE church_id <> v_iev_church_id;

  -- Memberships da sua igreja vs outras
  SELECT count(*) INTO v_iev_memberships_seen FROM church_memberships WHERE church_id = v_iev_church_id;
  SELECT count(*) INTO v_iev_other_memberships_seen FROM church_memberships WHERE church_id <> v_iev_church_id;

  -- Tentativa de UPDATE cross-tenant (tentar alterar nome de um grupo da Caminho)
  UPDATE lifes SET name = 'Hackeado' WHERE church_id = v_ca_church_id;
  GET DIAGNOSTICS v_cross_update_rows = ROW_COUNT;

  -- Tentativa de DELETE cross-tenant (tentar deletar pessoa da Caminho)
  DELETE FROM people WHERE church_id = v_ca_church_id;
  GET DIAGNOSTICS v_cross_delete_rows = ROW_COUNT;

  -- 3. IMPERSONAÇÃO: Pastor Caminho
  PERFORM set_config('request.jwt.claim.sub', v_ca_pastor_id::text, true);
  SELECT count(*) INTO v_ca_people_seen FROM people WHERE church_id = v_ca_church_id;
  SELECT count(*) INTO v_ca_iev_people_seen FROM people WHERE church_id = v_iev_church_id;

  -- 4. VALIDAÇÕES CRÍTICAS
  IF v_iev_other_people_seen > 0 THEN
    RAISE EXCEPTION 'FALHA DE ISOLAMENTO: Pastor IEV viu % pessoas de outra igreja!', v_iev_other_people_seen;
  END IF;

  IF v_iev_other_lifes_seen > 0 THEN
    RAISE EXCEPTION 'FALHA DE ISOLAMENTO: Pastor IEV viu % lifes de outra igreja!', v_iev_other_lifes_seen;
  END IF;

  IF v_iev_other_next_steps_seen > 0 THEN
    RAISE EXCEPTION 'FALHA DE ISOLAMENTO: Pastor IEV viu % próximos passos de outra igreja!', v_iev_other_next_steps_seen;
  END IF;

  IF v_iev_other_memberships_seen > 0 THEN
    RAISE EXCEPTION 'FALHA DE ISOLAMENTO: Pastor IEV viu % memberships de outra igreja!', v_iev_other_memberships_seen;
  END IF;

  IF v_cross_update_rows > 0 THEN
    RAISE EXCEPTION 'VULNERABILIDADE: Pastor IEV conseguiu atualizar % linhas de outra igreja!', v_cross_update_rows;
  END IF;

  IF v_cross_delete_rows > 0 THEN
    RAISE EXCEPTION 'VULNERABILIDADE: Pastor IEV conseguiu deletar % linhas de outra igreja!', v_cross_delete_rows;
  END IF;

  IF v_ca_iev_people_seen > 0 THEN
    RAISE EXCEPTION 'FALHA DE ISOLAMENTO: Pastor Caminho viu % pessoas de IEV!', v_ca_iev_people_seen;
  END IF;

  RAISE NOTICE 'AUDITORIA RLS STAGING: Todos os testes de isolamento passaram com 100%% de sucesso.';
END $$;

SELECT json_build_object(
  'status', 'SUCCESS',
  'message', 'RLS isolation validated successfully under authentic authenticated sessions'
) as report;
"""

rows = run_query(RLS_TEST_SQL)
print("Resultado da validação RLS:", rows[0]['report'])
