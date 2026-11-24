import subprocess
import json
import sys

sys.stdout.reconfigure(encoding='utf-8')

ROOT = "C:/Projetos/Meu-Chamado-Codex"
NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe"
CLI_PATH = f"{ROOT}/node_modules/supabase/dist/supabase.js"

def run_query(sql):
    proc = subprocess.run([
        NODE_BIN, CLI_PATH, 'db', 'query', '--linked', '--workdir', ROOT, sql
    ], capture_output=True, text=True, encoding='utf-8')
    out = proc.stdout
    first_brace = out.find('{')
    if first_brace != -1:
        data = json.loads(out[first_brace:])
        return data.get('rows', [])
    return []

print("================================================================================")
print("   MEU CHAMADO — ETAPA 4: AUDITORIA DO ESTADO ATUALIZADO DE LEONARDO CASAGRANDE ")
print("================================================================================\n")

LEONARDO_ID = "9c9aa311-4612-4186-899b-8321857f0f05"

leo_sql = f"""
SELECT 
  pj.id as journey_id,
  pj.progress_percent,
  pj.status as journey_status,
  pj.current_milestone_id,
  jm_cur.display_name as current_milestone_name,
  pj.started_at,
  pj.updated_at
FROM public.person_journeys pj
LEFT JOIN public.journey_milestones jm_cur ON jm_cur.id = pj.current_milestone_id
WHERE pj.person_id = '{LEONARDO_ID}';
"""
print("=== JORNADA DE LEONARDO ===")
journey = run_query(leo_sql)
print(json.dumps(journey, indent=2))

m_sql = f"""
SELECT jm.position, jm.internal_key, jm.display_name, pjm.status, pjm.completed_at, pjm.completion_source, pjm.notes
FROM public.person_journey_milestones pjm
JOIN public.person_journeys pj ON pj.id = pjm.person_journey_id
JOIN public.journey_milestones jm ON jm.id = pjm.milestone_id
WHERE pj.person_id = '{LEONARDO_ID}'
ORDER BY jm.position;
"""
print("\n=== DEZ MARCOS DE LEONARDO ===")
for m in run_query(m_sql):
    notes = f" (Notas: {m['notes'][:45]}...)" if m['notes'] else ""
    print(f"[{m['position']:02d}] {m['internal_key']:<25} | status: {m['status']:<12} | completed_at: {str(m['completed_at']):<25} | source: {str(m['completion_source']):<8}{notes}")

ns_sql = f"""
SELECT ns.id, ns.title, ns.status, ns.action_key, jm.display_name as milestone_name, ns.created_at
FROM public.next_steps ns
LEFT JOIN public.journey_milestones jm ON jm.id = ns.milestone_id
WHERE ns.person_id = '{LEONARDO_ID}'
ORDER BY ns.created_at;
"""
print(f"\n=== PRÓXIMOS PASSOS DE LEONARDO ===")
steps = run_query(ns_sql)
print(f"Total: {len(steps)}")
for ns in steps:
    m_name = ns['milestone_name'] or "Ação Geral"
    print(f"- {ns['title']:<38} | status: {ns['status']:<10} | marco: {m_name}")

ev_sql = f"""
SELECT je.id, je.title, je.description, je.occurred_at, je.metadata
FROM public.journey_events je
WHERE je.person_id = '{LEONARDO_ID}'
ORDER BY je.occurred_at DESC
LIMIT 3;
"""
print(f"\n=== EVENTOS AUDITADOS NA TIMELINE DE LEONARDO ===")
for ev in run_query(ev_sql):
    print(f"- [{ev['occurred_at']}] {ev['title']}\n  Descrição: {ev['description']}\n  Metadata: {json.dumps(ev['metadata'])}\n")
