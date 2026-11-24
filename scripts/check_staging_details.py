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
    raise Exception(f"Query error: {proc.stderr} | stdout: {proc.stdout}")

# 1. Check columns
cols = run_query("""
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' 
  AND table_name IN ('journey_events', 'journey_event_types', 'next_steps', 'person_journey_milestones', 'person_journeys')
ORDER BY table_name, ordinal_position;
""")
print("=== COLUNAS DAS TABELAS CHAVE ===")
for c in cols:
    print(f"{c['table_name']}.{c['column_name']} ({c['data_type']}, nullable={c['is_nullable']})")

# 2. Check journey_event_types
types = run_query("SELECT id, name, description FROM public.journey_event_types;")
print(f"\n=== JOURNEY_EVENT_TYPES ({len(types)} rows) ===")
for t in types:
    print(t)

# 3. Check journey_events sample
events = run_query("SELECT id, event_type_id, church_id, person_id, created_at FROM public.journey_events LIMIT 5;")
print(f"\n=== JOURNEY_EVENTS SAMPLE ({len(events)} rows) ===")
for e in events:
    print(e)
