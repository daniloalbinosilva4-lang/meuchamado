import subprocess
import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')

ROOT = "C:/Projetos/Meu-Chamado-Codex"
NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe"
CLI_PATH = os.path.join(ROOT, "node_modules", "supabase", "dist", "supabase.js")

sql = """
SELECT conname, conrelid::regclass as tbl, pg_get_constraintdef(oid) as def
FROM pg_constraint
WHERE conrelid::regclass::text IN ('churches', 'people', 'church_memberships', 'lifes', 'life_members', 'next_steps')
  AND contype IN ('f', 'c')
ORDER BY conrelid::regclass::text, conname;
"""

proc = subprocess.run([
    NODE_BIN, CLI_PATH, 'db', 'query', '--linked', '--workdir', ROOT, sql
], capture_output=True, text=True, encoding='utf-8')

first_brace = proc.stdout.find('{')
if first_brace != -1:
    data = json.loads(proc.stdout[first_brace:])
    for r in data.get('rows', []):
        print(f"{r['tbl']}: {r['conname']} -> {r['def']}")
else:
    print("Erro:", proc.stderr, proc.stdout)
