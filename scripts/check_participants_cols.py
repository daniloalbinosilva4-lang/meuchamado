import subprocess
import json
import sys

sys.stdout.reconfigure(encoding='utf-8')

NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe"
CLI_PATH = "C:/Projetos/Meu-Chamado-Codex/node_modules/supabase/dist/supabase.js"
WORKDIR = "C:/Projetos/Meu-Chamado-Codex"

def run_query(sql):
    proc = subprocess.run([
        NODE_BIN, CLI_PATH, 'db', 'query', '--linked', '--workdir', WORKDIR, sql
    ], capture_output=True, text=True, encoding='utf-8')
    out = proc.stdout
    first_brace = out.find('{')
    if first_brace != -1:
        data = json.loads(out[first_brace:])
        return data.get('rows', [])
    return []

cols = run_query("""
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name IN ('churches', 'participants', 'results')
ORDER BY table_name, ordinal_position;
""")
print("=== COLUNAS ===")
for c in cols:
    print(f"{c['table_name']}.{c['column_name']} ({c['data_type']}, nullable={c['is_nullable']})")
