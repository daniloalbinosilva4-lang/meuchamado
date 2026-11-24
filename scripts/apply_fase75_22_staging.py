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
        return data.get('rows', [])
    if proc.returncode != 0:
        raise Exception(f"SQL execution error (code {proc.returncode}): {proc.stderr} | stdout: {proc.stdout}")
    return []

def run_file(file_path):
    proc = subprocess.run([
        NODE_BIN, CLI_PATH, 'db', 'query', '--linked', '--file', file_path, '--workdir', ROOT
    ], capture_output=True, text=True, encoding='utf-8')
    out = proc.stdout
    first_brace = out.find('{')
    if first_brace != -1:
        data = json.loads(out[first_brace:])
        if '_tag' in data and data['_tag'] == 'Error':
            raise Exception(f"SQL file execution returned error: {json.dumps(data)}")
        return data.get('rows', [])
    if proc.returncode != 0:
        raise Exception(f"SQL file error (code {proc.returncode}): {proc.stderr} | stdout: {proc.stdout}")
    return []

def check_proc_permissions(proc_name):
    sql = f"""
    SELECT p.proname,
           pg_get_function_identity_arguments(p.oid) as args,
           pg_get_userbyid(p.proowner) as owner,
           p.prosecdef,
           has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_execute,
           has_function_privilege('service_role', p.oid, 'EXECUTE') as service_execute
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = '{proc_name}';
    """
    return run_query(sql)

print("================================================================================")
print("   MEU CHAMADO — PACOTE 75.22: APLICAÇÃO SUPERVISIONADA NO SUPABASE STAGING    ")
print("================================================================================\n")

SCRIPTS = [
    ("1. 202610270001_review_milestone_completion.sql",
     os.path.join(ROOT, "supabase", "proposed_rpc", "202610270001_review_milestone_completion.sql"),
     ["review_journey_milestone_completion"]),
    
    ("2. 202610270002_create_manual_next_step_with_milestone.sql",
     os.path.join(ROOT, "supabase", "proposed_rpc", "202610270002_create_manual_next_step_with_milestone.sql"),
     ["create_manual_next_step", "create_manual_next_step_v2"]),
    
    ("3. 202610270003_protect_spiritual_gifts_milestone_lifecycle.sql",
     os.path.join(ROOT, "supabase", "proposed_rpc", "202610270003_protect_spiritual_gifts_milestone_lifecycle.sql"),
     ["start_journey_milestone", "complete_journey_milestone"]),
    
    ("4. 202610270004_auto_complete_gifts_milestone_on_finish.sql",
     os.path.join(ROOT, "supabase", "proposed_rpc", "202610270004_auto_complete_gifts_milestone_on_finish.sql"),
     ["sync_spiritual_gifts_journey_milestone"]),
    
    ("5. 202610270005_regularize_leonardo_gifts_milestone.sql",
     os.path.join(ROOT, "supabase", "proposed_rpc", "202610270005_regularize_leonardo_gifts_milestone.sql"),
     [])
]

for idx, (label, path, procs_to_check) in enumerate(SCRIPTS, 1):
    print(f"\n--------------------------------------------------------------------------------")
    print(f"APLICANDO [{idx}/5]: {label}")
    print(f"Arquivo: {path}")
    print(f"--------------------------------------------------------------------------------")
    
    if not os.path.exists(path):
        print(f"ERRO CRÍTICO: Arquivo {path} não encontrado!")
        sys.exit(1)
        
    try:
        run_file(path)
        print(f"✓ Execução do script SQL concluída com sucesso.")
    except Exception as err:
        print(f"✗ FALHA NA EXECUÇÃO: {err}")
        print("PARADA IMEDIATA. Nenhum script subsequente será executado.")
        sys.exit(1)
        
    # Verificação pós-aplicação de cada script
    if procs_to_check:
        print("Verificando funções e permissões no catálogo do PostgreSQL...")
        for p in procs_to_check:
            perm_rows = check_proc_permissions(p)
            if not perm_rows:
                print(f"✗ ERRO: Função {p} não encontrada em pg_proc após aplicação!")
                sys.exit(1)
            for row in perm_rows:
                print(f"  • Função: {row['proname']}({row['args']})")
                print(f"    Owner: {row['owner']} | Security Definer: {row['prosecdef']}")
                print(f"    Permissões: anon={row['anon_execute']} (esperado: False) | auth={row['auth_execute']} (esperado: True) | service={row['service_execute']} (esperado: True)")
                if row['anon_execute'] is True:
                    print(f"✗ ERRO DE SEGURANÇA: {p} concedeu execução pública/anônima!")
                    sys.exit(1)
                if row['auth_execute'] is not True:
                    print(f"✗ ERRO DE SEGURANÇA: {p} não concedeu execução para authenticated!")
                    sys.exit(1)
        print("✓ Funções e permissões RBAC conferidas e aprovadas com sucesso.")

    if idx == 5:
        # Verificação do script 5: Estado de Leonardo Casagrande
        print("\nVerificando regularização de Leonardo Casagrande...")
        check_leo_sql = """
        SELECT 
          pj.progress_percent,
          pj.status as journey_status,
          gifts.status as gifts_status,
          gifts.completed_at as gifts_completed_at,
          gifts.completion_source as gifts_source,
          calling.status as calling_status,
          service.status as service_status
        FROM public.person_journeys pj
        JOIN public.person_journey_milestones gifts ON gifts.person_journey_id = pj.id
        JOIN public.journey_milestones jm_gifts ON jm_gifts.id = gifts.milestone_id AND jm_gifts.internal_key = 'spiritual_gifts_test'
        JOIN public.person_journey_milestones calling ON calling.person_journey_id = pj.id
        JOIN public.journey_milestones jm_calling ON jm_calling.id = calling.milestone_id AND jm_calling.internal_key = 'calling_discovery'
        JOIN public.person_journey_milestones service ON service.person_journey_id = pj.id
        JOIN public.journey_milestones jm_service ON jm_service.id = service.milestone_id AND jm_service.internal_key = 'service'
        WHERE pj.person_id = '9c9aa311-4612-4186-899b-8321857f0f05';
        """
        leo_check = run_query(check_leo_sql)
        if not leo_check:
            print("✗ ERRO: Não foi possível obter estado pós-regularização de Leonardo!")
            sys.exit(1)
        l = leo_check[0]
        print(f"  • Teste de Dons: {l['gifts_status']} (completed_at: {l['gifts_completed_at']}, source: {l['gifts_source']})")
        print(f"  • Descoberta do Chamado: {l['calling_status']}")
        print(f"  • Serviço: {l['service_status']}")
        print(f"  • Progresso da Jornada: {l['progress_percent']}%")
        
        if l['gifts_status'] != 'pending' or l['gifts_completed_at'] is not None:
            print("✗ ERRO: Teste de Dons de Leonardo não está pending/null!")
            sys.exit(1)
        if float(l['progress_percent']) != 60.00:
            print(f"✗ ERRO: Progresso de Leonardo é {l['progress_percent']}%, esperado 60.00%!")
            sys.exit(1)
        print("✓ Leonardo regularizado com precisão matemática: Teste de Dons = pending, Progresso = 60.00%.")

print("\n================================================================================")
print("   ✓ TODOS OS 5 SCRIPTS DO PACOTE 75.22 FORAM APLICADOS COM SUCESSO ABSOLUTO!   ")
print("================================================================================\n")
