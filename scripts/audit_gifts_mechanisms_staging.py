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

print("=== AUDITORIA DE MECANISMOS DE DONS NO STAGING ===")

# 1. Total de registros em public.results
rows = run_query("SELECT count(*) as total_results FROM public.results;")
print(f"Total em public.results: {rows}")

# 2. Total de participantes com completed_at
rows = run_query("SELECT count(*) as total_participants_completed FROM public.participants WHERE completed_at IS NOT NULL;")
print(f"Participantes com completed_at: {rows}")

# 3. Total de user_profiles com preferences->spiritual_gifts
rows = run_query("SELECT count(*) as total_profiles_with_gifts FROM public.user_profiles WHERE preferences->'spiritual_gifts' IS NOT NULL;")
print(f"Perfis com preferences.spiritual_gifts: {rows}")

# 4. Detalhes de Danilo
rows = run_query("""
SELECT 
  auth_user_id,
  preferences->'spiritual_gifts'->>'completedAt' as completed_at,
  preferences->'spiritual_gifts'->>'syncStatus' as sync_status,
  preferences->'spiritual_gifts'->>'churchId' as church_id,
  jsonb_array_length(preferences->'spiritual_gifts'->'topGifts') as top_gifts_count,
  jsonb_array_length(preferences->'spiritual_gifts'->'scores') as scores_count,
  case when preferences->'spiritual_gifts'->'rawAnswers' is not null 
       then jsonb_typeof(preferences->'spiritual_gifts'->'rawAnswers') 
       else 'null' end as raw_answers_type,
  case when preferences->'spiritual_gifts'->'rawAnswers' is not null 
       then (select count(*) from jsonb_object_keys(preferences->'spiritual_gifts'->'rawAnswers')) 
       else 0 end as raw_answers_count
FROM public.user_profiles
WHERE auth_user_id = '6931e956-7967-4786-9860-a5dee6da0ee0';
""")
print(f"Danilo gifts profile: {json.dumps(rows, indent=2)}")

# 5. Leonardo
rows = run_query("""
SELECT 
  p.id as person_id,
  p.full_name,
  p.church_id,
  (SELECT count(*) FROM public.results r WHERE r.person_id = p.id) as results_count,
  (SELECT count(*) FROM public.participants part WHERE part.person_id = p.id) as participants_count
FROM public.people p
WHERE p.full_name ILIKE '%Leonardo Casagrande%';
""")
print(f"Leonardo audit: {json.dumps(rows, indent=2)}")
