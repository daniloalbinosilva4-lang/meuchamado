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
print("   MEU CHAMADO — PACOTE 75.25: INVESTIGAÇÃO DE DANILO, JORNADA E DONS         ")
print("================================================================================\n")

SQL = """
WITH
danilo_user AS (
  SELECT id, email, created_at, raw_user_meta_data
  FROM auth.users
  WHERE email = 'daniloalbino@live.com'
),
danilo_membership AS (
  SELECT cm.id, cm.church_id, c.name as church_name, cm.auth_user_id, cm.person_id, cm.role, cm.status
  FROM church_memberships cm
  JOIN churches c ON c.id = cm.church_id
  WHERE cm.auth_user_id IN (SELECT id FROM danilo_user)
),
danilo_person AS (
  SELECT p.id, p.church_id, p.full_name, p.preferred_name, p.email, p.phone, p.situation, p.created_at
  FROM people p
  WHERE p.id IN (SELECT person_id FROM danilo_membership)
),
danilo_journey AS (
  SELECT pj.id, pj.person_id, pj.church_id, pj.journey_model_id, pj.status, pj.progress_percent, pj.started_at, pj.completed_at
  FROM person_journeys pj
  WHERE pj.person_id IN (SELECT id FROM danilo_person)
),
danilo_milestones AS (
  SELECT pjm.id, pjm.person_journey_id, pjm.milestone_id, jm.display_name, jm.internal_key, pjm.status, pjm.completed_at, pjm.completion_source
  FROM person_journey_milestones pjm
  JOIN journey_milestones jm ON jm.id = pjm.milestone_id
  WHERE pjm.person_journey_id IN (SELECT id FROM danilo_journey)
  ORDER BY jm.position
),
teste_church_model AS (
  SELECT jm.id, jm.name, jm.version, jm.is_default
  FROM journey_models jm
  WHERE jm.church_id = '91b66075-0300-461f-a731-4f2f337f8332'
),
teste_church_milestones AS (
  SELECT jm.id, jm.display_name, jm.internal_key, jm.position, jm.is_active
  FROM journey_milestones jm
  WHERE jm.journey_model_id IN (SELECT id FROM teste_church_model)
  ORDER BY jm.position
),
danilo_gifts AS (
  SELECT *
  FROM information_schema.tables
  WHERE table_name LIKE '%gift%' OR table_name LIKE '%dom%'
),
danilo_ministries AS (
  SELECT *
  FROM information_schema.tables
  WHERE table_name LIKE '%ministr%'
)
SELECT json_build_object(
  'danilo_user', (SELECT coalesce(json_agg(danilo_user.*), '[]'::json) FROM danilo_user),
  'danilo_membership', (SELECT coalesce(json_agg(danilo_membership.*), '[]'::json) FROM danilo_membership),
  'danilo_person', (SELECT coalesce(json_agg(danilo_person.*), '[]'::json) FROM danilo_person),
  'danilo_journey', (SELECT coalesce(json_agg(danilo_journey.*), '[]'::json) FROM danilo_journey),
  'danilo_milestones', (SELECT coalesce(json_agg(danilo_milestones.*), '[]'::json) FROM danilo_milestones),
  'teste_church_model', (SELECT coalesce(json_agg(teste_church_model.*), '[]'::json) FROM teste_church_model),
  'teste_church_milestones', (SELECT coalesce(json_agg(teste_church_milestones.*), '[]'::json) FROM teste_church_milestones)
) as res;
"""

rows = run_query(SQL)
data = rows[0]['res']
print(json.dumps(data, indent=2))
