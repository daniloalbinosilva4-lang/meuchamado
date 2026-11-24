import subprocess
import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')

ROOT = "C:/Projetos/Meu-Chamado-Codex"
NODE_BIN = "C:/Users/danilo.albino.GIGAMAIS/AppData/Local/OpenAI/Codex/runtimes/cua_node/fb8898c05a62885e/bin/node.exe"
CLI_PATH = os.path.join(ROOT, "node_modules", "supabase", "dist", "supabase.js")
SEED_PATH = os.path.join(ROOT, "supabase", "seeds", "75_24_multi_church_seed.sql")

print("================================================================================")
print("   MEU CHAMADO — PACOTE 75.24.2: IMPLANTAÇÃO SUPERVISIONADA EM STAGING        ")
print("================================================================================\n")

# 1. Trava estrita de segurança de ambiente
with open(os.path.join(ROOT, "supabase", ".temp", "project-ref"), "r", encoding="utf-8") as f:
    pref = f.read().strip()
print(f"1. VERIFICAÇÃO DE PROJECT REF: {pref}")
if pref != "shdtswqrwrqyzrcvwcgu":
    print(f"FATAL: Project ref '{pref}' não é o Staging autorizado (shdtswqrwrqyzrcvwcgu)! Abortando.")
    sys.exit(1)

print("   -> Staging verificado com segurança. Produção tzhtvtgzxlfdmeupcgpg NÃO conectada.")

# 2. Verificar existência do arquivo de seed
if not os.path.exists(SEED_PATH):
    print(f"FATAL: Arquivo de seed não encontrado em {SEED_PATH}!")
    sys.exit(1)

print(f"2. ARQUIVO DE SEED LOCALIZADO: {SEED_PATH}")
size = os.path.getsize(SEED_PATH)
print(f"   -> Tamanho: {size} bytes\n")

# 3. Execução supervisionada da transação
print("3. EXECUTANDO SEED 75.24 NO SUPABASE STAGING...")
proc = subprocess.run([
    NODE_BIN, CLI_PATH, 'db', 'query', '--linked', '--file', SEED_PATH, '--workdir', ROOT
], capture_output=True, text=True, encoding='utf-8')

print("STDOUT:")
print(proc.stdout)
if proc.stderr:
    print("STDERR:")
    print(proc.stderr)

if proc.returncode != 0:
    print(f"\nFATAL: Execução falhou com código {proc.returncode}!")
    sys.exit(1)

first_brace = proc.stdout.find('{')
if first_brace != -1:
    try:
        data = json.loads(proc.stdout[first_brace:])
        if '_tag' in data and data['_tag'] == 'Error':
            print(f"\nFATAL: Erro retornado pelo PostgreSQL: {json.dumps(data)}")
            sys.exit(1)
    except Exception as e:
        print(f"Aviso ao analisar JSON de retorno: {e}")

print("\n================================================================================")
print("✓ SEED 75.24 APLICADO COM SUCESSO NO STAGING!")
print("================================================================================")
