import subprocess
import json
import sys
import os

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
print("   MEU CHAMADO — ETAPA 1: PREFLIGHT REMOTO READ-ONLY (PACOTE 75.24.2)          ")
print("================================================================================\n")

# 1. Project ref
with open(os.path.join(ROOT, "supabase", ".temp", "project-ref"), "r", encoding="utf-8") as f:
    pref = f.read().strip()
print(f"1. PROJECT REF CONFIRMADO: {pref}")
assert pref == "shdtswqrwrqyzrcvwcgu", f"ERRO CRÍTICO: Project ref não é Staging! Ref={pref}"
print("   -> Staging verificado com segurança. Produção tzhtvtgzxlfdmeupcgpg NÃO conectada.\n")

BATCH_SQL = """
WITH
ident AS (
  SELECT json_build_object(
    'database', current_database(),
    'user', current_user,
    'inet_server_addr', inet_server_addr(),
    'version', version()
  ) as data
),
existing_churches AS (
  SELECT coalesce(json_agg(json_build_object('id', id, 'name', name, 'created_at', created_at)), '[]'::json) as data
  FROM churches
),
tables_cols AS (
  SELECT coalesce(json_agg(json_build_object(
    'table_name', table_name,
    'columns', cols
  )), '[]'::json) as data
  FROM (
    SELECT table_name, json_agg(column_name ORDER BY ordinal_position) as cols
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name IN ('churches', 'people', 'church_memberships', 'lifes', 'life_members', 'next_steps')
    GROUP BY table_name
  ) sub
),
seed_presence AS (
  SELECT json_build_object(
    'churches', (SELECT count(*) FROM churches WHERE id::text LIKE '11111111-7524-%'),
    'people', (SELECT count(*) FROM people WHERE id::text LIKE '22222222-7524-%'),
    'memberships', (SELECT count(*) FROM church_memberships WHERE id::text LIKE '33333333-7524-%'),
    'lifes', (SELECT count(*) FROM lifes WHERE id::text LIKE '44444444-7524-%'),
    'life_members', (SELECT count(*) FROM life_members WHERE id::text LIKE '44444444-7524-m000-%'),
    'next_steps', (SELECT count(*) FROM next_steps WHERE id::text LIKE '55555555-7524-%')
  ) as data
),
rls_info AS (
  SELECT coalesce(json_agg(json_build_object(
    'table_name', relname,
    'rls_enabled', relrowsecurity
  )), '[]'::json) as data
  FROM pg_class
  WHERE relname IN ('churches', 'people', 'church_memberships', 'lifes', 'life_members', 'next_steps')
    AND relnamespace = 'public'::regnamespace
),
small_group_term_support AS (
  SELECT json_build_object(
    'has_column', EXISTS (
      SELECT 1 FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'churches' AND column_name = 'small_group_term'
    )
  ) as data
)
SELECT json_build_object(
  'ident', (SELECT data FROM ident),
  'existing_churches', (SELECT data FROM existing_churches),
  'tables_cols', (SELECT data FROM tables_cols),
  'seed_presence', (SELECT data FROM seed_presence),
  'rls_info', (SELECT data FROM rls_info),
  'small_group_term_support', (SELECT data FROM small_group_term_support)
) as preflight_result;
"""

rows = run_query(BATCH_SQL)
res = rows[0]['preflight_result']

print("2. IDENTIDADE DA SESSÃO:")
print(json.dumps(res['ident'], indent=2))

print("\n3. ORGANIZAÇÕES PREEXISTENTES NO STAGING:")
for ch in res['existing_churches']:
    print(f"   - {ch['name']} (ID: {ch['id']}, Criado em: {ch.get('created_at')})")

print("\n4. ESTRUTURA REAL DAS TABELAS NO STAGING:")
for tc in res['tables_cols']:
    print(f"   - Tabela '{tc['table_name']}' ({len(tc['columns'])} colunas): {', '.join(tc['columns'])}")

print(f"\n   -> Suporte a churches.small_group_term: {res['small_group_term_support']['has_column']}")

print("\n5. STATUS DE RLS NAS TABELAS:")
for r in res['rls_info']:
    print(f"   - {r['table_name']}: RLS ativo = {r['rls_enabled']}")

print("\n6. AUSÊNCIA DE IDENTIFICADORES DO SEED NO BANCO (CLEAN SLATE):")
sp = res['seed_presence']
print(f"   - Igrejas do seed encontradas: {sp['churches']}")
print(f"   - Pessoas do seed encontradas: {sp['people']}")
print(f"   - Memberships do seed encontradas: {sp['memberships']}")
print(f"   - Lifes do seed encontradas: {sp['lifes']}")
print(f"   - Life members do seed encontradas: {sp['life_members']}")
print(f"   - Next steps do seed encontradas: {sp['next_steps']}")

all_zero = all(v == 0 for v in sp.values())
if all_zero:
    print("\n   ✓ NENHUM REGISTRO DO SEED EXISTE NO BANCO. ESTADO LIMPO CONFIRMADO!")
else:
    print("\n   ⚠ ATENÇÃO: Alguns identificadores do seed já existem no banco!")

print("\n================================================================================")
print("✓ ETAPA 1 (PREFLIGHT REMOTO READ-ONLY) CONCLUÍDA COM SUCESSO!")
print("================================================================================")
