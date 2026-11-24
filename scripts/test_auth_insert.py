import subprocess
import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')

ROOT = "C:/Projetos/Meu-Chamado-Codex"
NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe"
CLI_PATH = os.path.join(ROOT, "node_modules", "supabase", "dist", "supabase.js")

sql = """
DO $$
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous)
  VALUES ('aaaaaaaa-7524-a000-9999-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.dryrun@meuchamado.ficticio', 'dummy', now(), '{"synthetic":true}'::jsonb, '{"synthetic":true}'::jsonb, false, false);
  
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = 'aaaaaaaa-7524-a000-9999-000000000001') THEN
    RAISE EXCEPTION 'Falha ao inserir em auth.users';
  END IF;

  DELETE FROM auth.users WHERE id = 'aaaaaaaa-7524-a000-9999-000000000001';
  RAISE NOTICE 'TESTE DRY-RUN DE AUTH.USERS: SUCESSO ABSOLUTO!';
END $$;
"""

proc = subprocess.run([
    NODE_BIN, CLI_PATH, 'db', 'query', '--linked', '--workdir', ROOT, sql
], capture_output=True, text=True, encoding='utf-8')

print("STDOUT:", proc.stdout)
print("STDERR:", proc.stderr)
