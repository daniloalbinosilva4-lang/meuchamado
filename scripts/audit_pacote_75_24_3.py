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
print("   MEU CHAMADO — PACOTE 75.24.3: AUDITORIA DE AUTENTICAÇÃO E ISOLAMENTO       ")
print("================================================================================\n")

# Verify project ref
with open(os.path.join(ROOT, "supabase", ".temp", "project-ref"), "r", encoding="utf-8") as f:
    pref = f.read().strip()
assert pref == "shdtswqrwrqyzrcvwcgu", f"Project ref mismatch: {pref}"
print(f"Ambiente verificado: Staging ({pref})\n")

AUDIT_SQL = """
WITH
item1_counts AS (
  SELECT json_build_object(
    'churches', (SELECT count(*) FROM churches WHERE settings->>'package' = '75.24'),
    'people', (SELECT count(*) FROM people WHERE metadata->>'package' = '75.24'),
    'lifes', (SELECT count(*) FROM lifes WHERE metadata->>'package' = '75.24'),
    'life_members', (SELECT count(*) FROM life_members lm JOIN lifes l ON lm.life_id = l.id WHERE l.metadata->>'package' = '75.24'),
    'auth_users', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'),
    'memberships', (SELECT count(*) FROM church_memberships WHERE metadata->>'package' = '75.24'),
    'next_steps', (SELECT count(*) FROM next_steps WHERE metadata->>'package' = '75.24')
  ) as data
),
item1_churches AS (
  SELECT coalesce(json_agg(json_build_object(
    'id', id,
    'name', name,
    'short_name', short_name,
    'small_group_term', small_group_term,
    'city', city,
    'state', state,
    'created_at', created_at
  ) ORDER BY id), '[]'::json) as data
  FROM churches
  WHERE settings->>'package' = '75.24'
),
item2_auth_audit AS (
  SELECT json_build_object(
    'total_synthetic', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'),
    'aud_values', (SELECT json_agg(DISTINCT aud) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'),
    'role_values', (SELECT json_agg(DISTINCT role) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'),
    'is_super_admin_count', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%' AND is_super_admin IS TRUE),
    'is_sso_user_count', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%' AND is_sso_user IS TRUE),
    'is_anonymous_count', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%' AND is_anonymous IS TRUE),
    'emails_domain_check', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%' AND email NOT LIKE '%@meuchamado.ficticio'),
    'email_confirmed_count', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%' AND email_confirmed_at IS NOT NULL),
    'recovery_token_present', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%' AND recovery_token IS NOT NULL AND recovery_token <> ''),
    'confirmation_token_present', (SELECT count(*) FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%' AND confirmation_token IS NOT NULL AND confirmation_token <> ''),
    'encrypted_password_sample', (SELECT encrypted_password FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%' LIMIT 1),
    'sample_user', (
      SELECT json_build_object(
        'id', id,
        'email', email,
        'aud', aud,
        'role', role,
        'email_confirmed_at', email_confirmed_at,
        'raw_app_meta_data', raw_app_meta_data,
        'raw_user_meta_data', raw_user_meta_data,
        'created_at', created_at
      )
      FROM auth.users
      WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'
      LIMIT 1
    )
  ) as data
),
item3_membership_roles AS (
  SELECT coalesce(json_agg(json_build_object(
    'role', role,
    'status', status,
    'is_primary', is_primary,
    'count', count
  )), '[]'::json) as data
  FROM (
    SELECT role, status, is_primary, count(*) as count
    FROM church_memberships
    WHERE metadata->>'package' = '75.24'
    GROUP BY role, status, is_primary
    ORDER BY role, is_primary DESC
  ) sub
),
item3_multi_church_leak AS (
  SELECT json_build_object(
    'auth_users_in_multiple_churches', (
      SELECT count(*)
      FROM (
        SELECT auth_user_id
        FROM church_memberships
        WHERE metadata->>'package' = '75.24'
        GROUP BY auth_user_id
        HAVING count(DISTINCT church_id) > 1
      ) sub
    ),
    'synthetic_users_in_non_seed_churches', (
      SELECT count(*)
      FROM church_memberships cm
      JOIN churches c ON cm.church_id = c.id
      WHERE cm.auth_user_id::text LIKE 'aaaaaaaa-7524-a000-%'
        AND c.settings->>'package' IS DISTINCT FROM '75.24'
    )
  ) as data
),
item4_associations AS (
  SELECT json_build_object(
    'total_memberships', (SELECT count(*) FROM church_memberships WHERE metadata->>'package' = '75.24'),
    'matching_people', (
      SELECT count(*)
      FROM church_memberships cm
      JOIN people p ON cm.person_id = p.id
      WHERE cm.metadata->>'package' = '75.24' AND cm.church_id = p.church_id
    ),
    'matching_auth_users', (
      SELECT count(*)
      FROM church_memberships cm
      JOIN auth.users u ON cm.auth_user_id = u.id
      WHERE cm.metadata->>'package' = '75.24'
    ),
    'user_profiles_created', (
      SELECT count(*)
      FROM user_profiles up
      JOIN auth.users u ON up.auth_user_id = u.id
      WHERE u.id::text LIKE 'aaaaaaaa-7524-a000-%'
    ),
    'mismatched_emails', (
      SELECT count(*)
      FROM church_memberships cm
      JOIN people p ON cm.person_id = p.id
      JOIN auth.users u ON cm.auth_user_id = u.id
      WHERE cm.metadata->>'package' = '75.24' AND p.email <> u.email
    )
  ) as data
)
SELECT json_build_object(
  'counts', (SELECT data FROM item1_counts),
  'churches', (SELECT data FROM item1_churches),
  'auth_audit', (SELECT data FROM item2_auth_audit),
  'membership_roles', (SELECT data FROM item3_membership_roles),
  'multi_church_leak', (SELECT data FROM item3_multi_church_leak),
  'associations', (SELECT data FROM item4_associations)
) as result;
"""

rows = run_query(AUDIT_SQL)
res = rows[0]['result']

print("1. CONFIRMAÇÃO READ-ONLY DAS QUANTIDADES:")
for k, v in res['counts'].items():
    print(f"   - {k}: {v}")

print("\n2. IDENTIFICADORES E CONFIGURAÇÃO DAS 4 IGREJAS:")
for ch in res['churches']:
    print(f"   - [{ch['short_name']}] {ch['name']}")
    print(f"     ID:               {ch['id']}")
    print(f"     Termo de Grupos:  '{ch['small_group_term']}'")
    print(f"     Localidade:       {ch['city']}/{ch['state']}")

print("\n3. AUDITORIA DOS 60 USUÁRIOS SINTÉTICOS EM AUTH.USERS:")
aa = res['auth_audit']
print(f"   - Total sintetizados:          {aa['total_synthetic']}")
print(f"   - Aud values:                  {aa['aud_values']}")
print(f"   - Role values:                 {aa['role_values']}")
print(f"   - É Super Admin:               {aa['is_super_admin_count']} (esperado 0)")
print(f"   - É SSO User:                  {aa['is_sso_user_count']} (esperado 0)")
print(f"   - É Anônimo:                   {aa['is_anonymous_count']} (esperado 0)")
print(f"   - Domínio não-fictício:        {aa['emails_domain_check']} (esperado 0)")
print(f"   - E-mail confirmado:           {aa['email_confirmed_count']} (confirmados para consistência)")
print(f"   - Recovery token presente:     {aa['recovery_token_present']} (esperado 0)")
print(f"   - Confirmation token presente: {aa['confirmation_token_present']} (esperado 0)")
print(f"   - Hash de senha amostra:       {aa['encrypted_password_sample']}")
print(f"   - Usuário amostra:             {json.dumps(aa['sample_user'], indent=2)}")

print("\n4. AUDITORIA DE ROLES E PRIVILÉGIOS EM CHURCH_MEMBERSHIPS:")
for mr in res['membership_roles']:
    print(f"   - Role: {mr['role']:<15} | Status: {mr['status']:<10} | Primary: {str(mr['is_primary']):<5} | Qtd: {mr['count']}")

print("\n5. AUDITORIA DE ISOLAMENTO E ACESSO CROSS-CHURCH:")
mcl = res['multi_church_leak']
print(f"   - Usuários com acesso a múltiplas igrejas:       {mcl['auth_users_in_multiple_churches']} (esperado 0)")
print(f"   - Usuários sintéticos em igrejas reais/externas: {mcl['synthetic_users_in_non_seed_churches']} (esperado 0)")

print("\n6. ASSOCIAÇÕES ENTRE AUTH.USERS, CHURCH_MEMBERSHIPS E PEOPLE:")
assoc = res['associations']
print(f"   - Memberships totais:               {assoc['total_memberships']}")
print(f"   - Pessoas correspondentes (mesma igreja): {assoc['matching_people']}")
print(f"   - Auth Users correspondentes:       {assoc['matching_auth_users']}")
print(f"   - Perfis user_profiles acionados:   {assoc['user_profiles_created']}")
print(f"   - E-mails divergentes (Pessoa vs Auth): {assoc['mismatched_emails']} (esperado 0)")
