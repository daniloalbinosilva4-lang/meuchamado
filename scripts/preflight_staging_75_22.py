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
    print("STDOUT len:", len(out), "STDERR len:", len(proc.stderr))
    if len(out) < 300:
        print("STDOUT:", out)
    if len(proc.stderr) > 0:
        print("STDERR:", proc.stderr)
    first_brace = out.find('{')
    if first_brace != -1:
        data = json.loads(out[first_brace:])
        return data.get('rows', [])
    if proc.returncode != 0:
        raise Exception(f"Query error (code {proc.returncode}): {proc.stderr} | stdout: {proc.stdout}")
    return []

print("================================================================================")
print("   MEU CHAMADO — ETAPA 1: VERIFICAÇÃO FINAL PRÉ-APLICAÇÃO NO SUPABASE STAGING   ")
print("================================================================================\n")

BATCH_SQL = """
WITH
ident AS (
  SELECT json_build_object(
    'database', current_database(),
    'user', current_user,
    'inet_server_addr', inet_server_addr(),
    'inet_server_port', inet_server_port(),
    'version', version()
  ) as data
),
active_q AS (
  SELECT coalesce(json_agg(json_build_object(
    'pid', pid,
    'usename', usename,
    'client_addr', client_addr,
    'state', state,
    'query', query
  )), '[]'::json) as data
  FROM pg_stat_activity 
  WHERE state = 'active' AND pid <> pg_backend_pid()
),
funcs AS (
  SELECT coalesce(json_agg(json_build_object(
    'proname', p.proname,
    'args', pg_get_function_identity_arguments(p.oid),
    'owner', pg_get_userbyid(p.proowner)
  ) ORDER BY p.proname), '[]'::json) as data
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' 
    AND p.proname IN (
      'review_journey_milestone_completion',
      'create_manual_next_step',
      'create_manual_next_step_v2',
      'start_journey_milestone',
      'complete_journey_milestone',
      'sync_spiritual_gifts_journey_milestone'
    )
),
leo_person AS (
  SELECT coalesce(json_agg(json_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'church_id', p.church_id,
    'church_name', c.name,
    'situation', p.situation,
    'created_at', p.created_at
  )), '[]'::json) as data
  FROM public.people p
  LEFT JOIN public.churches c ON c.id = p.church_id
  WHERE p.id = '9c9aa311-4612-4186-899b-8321857f0f05'
),
leo_journey AS (
  SELECT coalesce(json_agg(json_build_object(
    'person_journey_id', pj.id,
    'person_id', pj.person_id,
    'church_id', pj.church_id,
    'status', pj.status,
    'progress_percent', pj.progress_percent,
    'current_milestone_id', pj.current_milestone_id,
    'started_at', pj.started_at,
    'completed_at', pj.completed_at
  )), '[]'::json) as data
  FROM public.person_journeys pj
  WHERE pj.person_id = '9c9aa311-4612-4186-899b-8321857f0f05'
),
leo_milestones AS (
  SELECT coalesce(json_agg(json_build_object(
    'id', pjm.id,
    'position', jm.position,
    'display_name', jm.display_name,
    'internal_key', jm.internal_key,
    'status', pjm.status,
    'completed_at', pjm.completed_at,
    'completion_source', pjm.completion_source,
    'milestone_id', pjm.milestone_id
  ) ORDER BY jm.position), '[]'::json) as data
  FROM public.person_journey_milestones pjm
  JOIN public.person_journeys pj ON pj.id = pjm.person_journey_id
  JOIN public.journey_milestones jm ON jm.id = pjm.milestone_id
  WHERE pj.person_id = '9c9aa311-4612-4186-899b-8321857f0f05'
),
leo_steps AS (
  SELECT coalesce(json_agg(json_build_object(
    'id', ns.id,
    'title', ns.title,
    'status', ns.status,
    'action_key', ns.action_key,
    'milestone_id', ns.milestone_id,
    'milestone_key', jm.internal_key,
    'created_by', ns.created_by_auth_user_id,
    'created_at', ns.created_at
  ) ORDER BY ns.created_at), '[]'::json) as data
  FROM public.next_steps ns
  LEFT JOIN public.journey_milestones jm ON jm.id = ns.milestone_id
  WHERE ns.person_id = '9c9aa311-4612-4186-899b-8321857f0f05'
),
leo_results AS (
  SELECT coalesce(json_agg(json_build_object(
    'id', r.id,
    'participant_id', r.participant_id,
    'church_id', r.church_id,
    'created_at', r.created_at
  )), '[]'::json) as data
  FROM public.results r
  WHERE r.church_id = '91b66075-0300-461f-a731-4f2f337f8332'
    AND r.participant_id IN (SELECT id FROM public.participants WHERE person_id = '9c9aa311-4612-4186-899b-8321857f0f05')
)
SELECT 
  ident.data as identity,
  active_q.data as active_queries,
  funcs.data as functions,
  leo_person.data as person,
  leo_journey.data as journey,
  leo_milestones.data as milestones,
  leo_steps.data as next_steps,
  leo_results.data as results
FROM ident, active_q, funcs, leo_person, leo_journey, leo_milestones, leo_steps, leo_results;
"""

rows = run_query(BATCH_SQL)
if not rows:
    print("ERRO: Nenhuma linha retornada.")
    sys.exit(1)

res = rows[0]

print("=== 1. IDENTIDADE DO BANCO STAGING ===")
print(json.dumps(res['identity'], indent=2))

print(f"\n=== 2. QUERIES ATIVAS (CONCORRÊNCIA) === (Total: {len(res['active_queries'])})")
for q in res['active_queries']:
    print(q)

print("\n=== 3. FUNÇÕES ATUAIS EM PG_PROC ===")
for f in res['functions']:
    print(f"- {f['proname']}({f['args']}) [owner: {f['owner']}]")

print("\n=== 4. DADOS DE LEONARDO CASAGRANDE ===")
print(json.dumps(res['person'], indent=2))

print("\n=== 5. JORNADA DE LEONARDO (PERSON_JOURNEYS) ===")
print(json.dumps(res['journey'], indent=2))

print("\n=== 6. DEZ MARCOS DE LEONARDO (PERSON_JOURNEY_MILESTONES) ===")
for m in res['milestones']:
    print(f"[{m['position']:02d}] {m['internal_key']:<25} | status: {m['status']:<12} | completed_at: {str(m['completed_at']):<25} | source: {m['completion_source']}")

print(f"\n=== 7. PRÓXIMOS PASSOS DE LEONARDO ({len(res['next_steps'])} encontrados) ===")
for ns in res['next_steps']:
    print(f"- ID: {ns['id']} | Title: {ns['title']:<35} | Status: {ns['status']:<10} | milestone: {ns['milestone_key']} ({ns['milestone_id']})")

print(f"\n=== 8. RESULTADOS DE TESTE DE DONS DE LEONARDO ===")
print(f"Total encontrados: {len(res['results'])}")
for r in res['results']:
    print(r)

print("\n✓ PREFLIGHT STAGING CONCLUÍDO COM SUCESSO ABSOLUTO!")
