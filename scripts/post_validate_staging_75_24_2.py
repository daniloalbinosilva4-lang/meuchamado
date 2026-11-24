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
print("   MEU CHAMADO — ETAPA 3: PÓS-VALIDAÇÃO NO SUPABASE STAGING                   ")
print("================================================================================\n")

BATCH_SQL = """
WITH
church_metrics AS (
  SELECT coalesce(json_agg(json_build_object(
    'id', id,
    'name', name,
    'short_name', short_name,
    'small_group_term', small_group_term,
    'city', city,
    'state', state
  ) ORDER BY name), '[]'::json) as data
  FROM churches
  WHERE settings->>'package' = '75.24'
),
counts_by_church AS (
  SELECT coalesce(json_agg(json_build_object(
    'church_id', c.id,
    'church_name', c.name,
    'people_count', (SELECT count(*) FROM people p WHERE p.church_id = c.id AND p.metadata->>'package' = '75.24'),
    'groups_count', (SELECT count(*) FROM lifes l WHERE l.church_id = c.id AND l.metadata->>'package' = '75.24'),
    'memberships_count', (SELECT count(*) FROM church_memberships cm WHERE cm.church_id = c.id AND cm.metadata->>'package' = '75.24'),
    'life_members_count', (
      SELECT count(*) 
      FROM life_members lm 
      JOIN lifes l ON lm.life_id = l.id 
      WHERE l.church_id = c.id AND l.metadata->>'package' = '75.24'
    ),
    'next_steps_count', (SELECT count(*) FROM next_steps ns WHERE ns.church_id = c.id AND ns.metadata->>'package' = '75.24')
  ) ORDER BY c.name), '[]'::json) as data
  FROM churches c
  WHERE c.settings->>'package' = '75.24'
),
total_counts AS (
  SELECT json_build_object(
    'churches', (SELECT count(*) FROM churches WHERE settings->>'package' = '75.24'),
    'people', (SELECT count(*) FROM people WHERE metadata->>'package' = '75.24'),
    'auth_users', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'),
    'memberships', (SELECT count(*) FROM church_memberships WHERE metadata->>'package' = '75.24'),
    'lifes', (SELECT count(*) FROM lifes WHERE metadata->>'package' = '75.24'),
    'life_members', (SELECT count(*) FROM life_members lm JOIN lifes l ON lm.life_id = l.id WHERE l.metadata->>'package' = '75.24'),
    'next_steps', (SELECT count(*) FROM next_steps WHERE metadata->>'package' = '75.24')
  ) as data
),
referential_integrity AS (
  SELECT json_build_object(
    'cross_church_leaders', (
      SELECT count(*)
      FROM lifes l
      JOIN people p ON l.leader_person_id = p.id
      WHERE l.metadata->>'package' = '75.24' AND l.church_id <> p.church_id
    ),
    'cross_church_co_leaders', (
      SELECT count(*)
      FROM lifes l
      JOIN people p ON l.co_leader_person_id = p.id
      WHERE l.metadata->>'package' = '75.24' AND l.church_id <> p.church_id
    ),
    'cross_church_life_members', (
      SELECT count(*)
      FROM life_members lm
      JOIN lifes l ON lm.life_id = l.id
      JOIN people p ON lm.person_id = p.id
      WHERE l.metadata->>'package' = '75.24' AND l.church_id <> p.church_id
    ),
    'cross_church_memberships', (
      SELECT count(*)
      FROM church_memberships cm
      JOIN people p ON cm.person_id = p.id
      WHERE cm.metadata->>'package' = '75.24' AND cm.church_id <> p.church_id
    ),
    'unlinked_auth_users', (
      SELECT count(*)
      FROM church_memberships cm
      LEFT JOIN auth.users u ON cm.auth_user_id = u.id
      WHERE cm.metadata->>'package' = '75.24' AND u.id IS NULL
    )
  ) as data
),
preexisting_preservation AS (
  SELECT json_build_object(
    'teste_church_exists', EXISTS (SELECT 1 FROM churches WHERE id = '91b66075-0300-461f-a731-4f2f337f8332'),
    'teste_church_name', (SELECT name FROM churches WHERE id = '91b66075-0300-461f-a731-4f2f337f8332'),
    'leonardo_exists', EXISTS (SELECT 1 FROM people WHERE id = '9c9aa311-4612-4186-899b-8321857f0f05'),
    'leonardo_name', (SELECT full_name FROM people WHERE id = '9c9aa311-4612-4186-899b-8321857f0f05'),
    'leonardo_journey_milestones_count', (
      SELECT count(*) FROM person_journey_milestones pjm 
      JOIN person_journeys pj ON pjm.person_journey_id = pj.id 
      WHERE pj.person_id = '9c9aa311-4612-4186-899b-8321857f0f05'
    ),
    'total_non_seed_churches', (SELECT count(*) FROM churches WHERE settings->>'package' IS DISTINCT FROM '75.24'),
    'total_non_seed_people', (SELECT count(*) FROM people WHERE metadata->>'package' IS DISTINCT FROM '75.24')
  ) as data
)
SELECT json_build_object(
  'church_metrics', (SELECT data FROM church_metrics),
  'counts_by_church', (SELECT data FROM counts_by_church),
  'total_counts', (SELECT data FROM total_counts),
  'referential_integrity', (SELECT data FROM referential_integrity),
  'preexisting_preservation', (SELECT data FROM preexisting_preservation)
) as post_validation;
"""

rows = run_query(BATCH_SQL)
res = rows[0]['post_validation']

print("1. TOTAIS GERAIS IMPLANTADOS NO STAGING:")
tc = res['total_counts']
print(f"   - Igrejas Fictícias:        {tc['churches']} (Esperado: 4)")
print(f"   - Pessoas Fictícias:        {tc['people']} (Esperado: 200)")
print(f"   - Usuários Auth Sintéticos: {tc['auth_users']} (Esperado: 60)")
print(f"   - Church Memberships:       {tc['memberships']} (Esperado: 60)")
print(f"   - Pequenos Grupos (lifes):  {tc['lifes']} (Esperado: 20)")
print(f"   - Participações em Grupos:  {tc['life_members']} (Esperado: 180)")
print(f"   - Próximos Passos:          {tc['next_steps']} (Esperado: 9)")

print("\n2. DISTRIBUIÇÃO EXATA POR IGREJA:")
for cbc in res['counts_by_church']:
    print(f"   [{cbc['church_name']}]:")
    print(f"     • Pessoas:        {cbc['people_count']} / 50")
    print(f"     • Grupos:         {cbc['groups_count']} / 5")
    print(f"     • Memberships:    {cbc['memberships_count']} / 15")
    print(f"     • Life Members:   {cbc['life_members_count']} / 45 (9 por grupo × 5 grupos)")
    print(f"     • Próximos Passos:{cbc['next_steps_count']}")

print("\n3. PERSONALIZAÇÃO DE TERMOS DE PEQUENOS GRUPOS:")
for cm in res['church_metrics']:
    print(f"   - {cm['name']}: ID={cm['id']}, Termo='{cm['small_group_term']}', Cidade={cm['city']}/{cm['state']}")

print("\n4. INTEGRIDADE REFERENCIAL:")
ri = res['referential_integrity']
print(f"   - Líderes cross-church inválidos:        {ri['cross_church_leaders']} (Esperado: 0)")
print(f"   - Co-líderes cross-church inválidos:     {ri['cross_church_co_leaders']} (Esperado: 0)")
print(f"   - Membros de grupo cross-church:         {ri['cross_church_life_members']} (Esperado: 0)")
print(f"   - Church memberships cross-church:       {ri['cross_church_memberships']} (Esperado: 0)")
print(f"   - Memberships sem auth_user correspond.: {ri['unlinked_auth_users']} (Esperado: 0)")

print("\n5. PRESERVAÇÃO DE DADOS PREEXISTENTES (TESTE CHURCH E OUTRAS):")
pp = res['preexisting_preservation']
print(f"   - Teste Church preservada:           {pp['teste_church_exists']} ('{pp['teste_church_name']}')")
print(f"   - Leonardo Casagrande preservado:    {pp['leonardo_exists']} ('{pp['leonardo_name']}')")
print(f"   - Marcos de Leonardo intactos:       {pp['leonardo_journey_milestones_count']} marcos")
print(f"   - Igrejas pré-existentes não-seed:   {pp['total_non_seed_churches']}")
print(f"   - Pessoas pré-existentes não-seed:   {pp['total_non_seed_people']}")

# Validação estrita de assertions
assert tc['churches'] == 4, f"Erro: {tc['churches']} igrejas"
assert tc['people'] == 200, f"Erro: {tc['people']} pessoas"
assert tc['lifes'] == 20, f"Erro: {tc['lifes']} lifes"
assert tc['life_members'] == 180, f"Erro: {tc['life_members']} life_members"
assert tc['memberships'] == 60, f"Erro: {tc['memberships']} memberships"
assert all(v == 0 for v in ri.values()), f"Erro de integridade referencial: {ri}"
assert pp['teste_church_exists'] and pp['leonardo_exists'], "Erro: dados preexistentes corrompidos!"

print("\n================================================================================")
print("✓ PÓS-VALIDAÇÃO NO SUPABASE STAGING APROVADA COM SUCESSO ABSOLUTO (100%)!")
print("================================================================================")
