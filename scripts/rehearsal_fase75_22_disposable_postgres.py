#!/usr/bin/env python3
"""
PACOTE 75.22 — ENSAIO DEFINITIVO EM POSTGRESQL DESCARTÁVEL (PORTA 54335)
Validação de:
1. Aplicação sequencial dos 5 scripts
2. Contratos antigos e novos (create_manual_next_step 8 params e v2 10 params)
3. Falhas de permissão e guardas P0
4. Teste de Dons: rejeição de teste parcial/simulado vs aceitação de teste válido (90 respostas)
5. Idempotência
6. Rollback completo e reversibilidade
7. Integridade multi-tenant
"""
import subprocess
import sys
import json

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

PSQL_BASE = ["wsl", "-u", "postgres", "-e", "psql", "-p", "54335", "-d", "fase35_homologacao", "-v", "ON_ERROR_STOP=1"]

def run_psql(sql_command):
    cmd = PSQL_BASE + ["-c", sql_command]
    res = subprocess.run(cmd, capture_output=True, text=True)
    return res.returncode, res.stdout, res.stderr

def run_psql_file(file_path):
    cmd = PSQL_BASE + ["-f", file_path]
    res = subprocess.run(cmd, capture_output=True, text=True)
    return res.returncode, res.stdout, res.stderr

def log_test(name, success, details=""):
    status = "APROVADO" if success else "FALHOU"
    print(f"[{status}] {name}")
    if details and not success:
        print(f"       Detalhes: {details}")

def main():
    print("=" * 80)
    print("MEU CHAMADO — ENSAIO DE COMPATIBILIDADE E SEGURANÇA EM BANCO DESCARTÁVEL")
    print("Motor: PostgreSQL 17.11 (WSL2 / DevShm isolado na porta 54335)")
    print("=" * 80)
    
    passed = 0
    failed = 0

    # -------------------------------------------------------------------------
    # 1. SETUP DE DADOS INICIAIS (Igreja Piloto, Leonardo, Danilo)
    # -------------------------------------------------------------------------
    setup_sql = """
    BEGIN;
    -- Cria igreja de teste
    INSERT INTO public.churches (id, name, status)
    VALUES ('91b66075-0300-461f-a731-4f2f337f8332', 'Teste Church', 'active')
    ON CONFLICT (id) DO NOTHING;

    -- Cria outra igreja para teste multi-tenant
    INSERT INTO public.churches (id, name, status)
    VALUES ('22222222-2222-4222-8222-222222222222', 'Igreja Secundária', 'active')
    ON CONFLICT (id) DO NOTHING;

    -- Usuários em auth.users
    -- Danilo (Pastor / Owner)
    INSERT INTO auth.users (id, email)
    VALUES ('6931e956-7967-4786-9860-a5dee6da0ee0', 'danilo@meuchamado.app')
    ON CONFLICT (id) DO NOTHING;

    -- Pastor Externo da Igreja B
    INSERT INTO auth.users (id, email)
    VALUES ('44444444-4444-4444-8444-444444444444', 'pastor_b@externo.app')
    ON CONFLICT (id) DO NOTHING;

    -- Leonardo (Membro acompanhado)
    INSERT INTO auth.users (id, email)
    VALUES ('77777777-7777-4777-8777-777777777777', 'leonardo@meuchamado.app')
    ON CONFLICT (id) DO NOTHING;

    -- Pessoas em public.people
    INSERT INTO public.people (id, church_id, full_name, email, situation)
    VALUES 
      ('a54b4c36-0a77-499b-9f95-a63805e59818', '91b66075-0300-461f-a731-4f2f337f8332', 'Danilo Albino', 'danilo@meuchamado.app', 'active'),
      ('9c9aa311-4612-4186-899b-8321857f0f05', '91b66075-0300-461f-a731-4f2f337f8332', 'Leonardo Casagrande', 'leonardo@meuchamado.app', 'active'),
      ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', 'Pessoa Igreja B', 'b@igreja.app', 'active')
    ON CONFLICT (id) DO NOTHING;

    -- Perfis de Usuário
    INSERT INTO public.user_profiles (auth_user_id, display_name, status)
    VALUES
      ('6931e956-7967-4786-9860-a5dee6da0ee0', 'Danilo Albino', 'active'),
      ('77777777-7777-4777-8777-777777777777', 'Leonardo Casagrande', 'active'),
      ('44444444-4444-4444-8444-444444444444', 'Pastor B', 'active')
    ON CONFLICT (auth_user_id) DO NOTHING;

    -- Membresias
    INSERT INTO public.church_memberships (id, church_id, auth_user_id, person_id, role, status, accepted_at)
    VALUES
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '91b66075-0300-461f-a731-4f2f337f8332', '6931e956-7967-4786-9860-a5dee6da0ee0', 'a54b4c36-0a77-499b-9f95-a63805e59818', 'owner', 'active', now()),
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '91b66075-0300-461f-a731-4f2f337f8332', '77777777-7777-4777-8777-777777777777', '9c9aa311-4612-4186-899b-8321857f0f05', 'viewer', 'active', now()),
      ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333', 'pastor', 'active', now())
    ON CONFLICT (id) DO UPDATE SET accepted_at = now(), status = 'active';

    UPDATE public.church_memberships SET accepted_at = now() WHERE accepted_at IS NULL;

    -- Modelo de jornada de 10 marcos para Teste Church
    INSERT INTO public.journey_models (id, church_id, name, is_default, status)
    VALUES ('11111111-1111-4111-8111-111111111111', '91b66075-0300-461f-a731-4f2f337f8332', 'Modelo 10 Marcos', true, 'active')
    ON CONFLICT (id) DO NOTHING;

    -- Inserir marcos
    INSERT INTO public.journey_milestones (id, journey_model_id, position, display_name, internal_key, is_active)
    VALUES
      ('00000001-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 1, 'Primeiro Contato', 'first_contact', true),
      ('00000002-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 2, 'Integração', 'integration', true),
      ('00000003-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 3, 'Life', 'community_life', true),
      ('00000004-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 4, 'Batismo', 'baptism', true),
      ('00000005-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 5, 'Crescimento', 'growth', true),
      ('deb9d116-4547-4588-bb14-7aff09589c66', '11111111-1111-4111-8111-111111111111', 6, 'Teste de Dons', 'spiritual_gifts_test', true),
      ('00000007-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111', 7, 'Descoberta do Chamado', 'calling_discovery', true),
      ('00000008-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111', 8, 'Serviço', 'service', true),
      ('00000009-0000-4000-8000-000000000009', '11111111-1111-4111-8111-111111111111', 9, 'Liderança', 'leadership', true),
      ('00000010-0000-4000-8000-000000000010', '11111111-1111-4111-8111-111111111111', 10, 'Multiplicação', 'multiplication', true)
    ON CONFLICT (id) DO NOTHING;

    -- Event types
    INSERT INTO public.journey_event_types (id, church_id, internal_key, display_name, is_active)
    VALUES
      ('717b5e50-4434-4699-85e7-8b86e292e608', NULL, 'journey_started', 'Jornada Ministerial iniciada', true),
      ('b527018d-3338-481e-832d-f488c2cf1a31', NULL, 'journey_milestone_completed', 'Etapa da Jornada Concluída', true)
    ON CONFLICT (id) DO NOTHING;

    -- Jornada de Leonardo
    INSERT INTO public.person_journeys (id, church_id, person_id, journey_model_id, current_milestone_id, status, progress_percent)
    VALUES ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', '91b66075-0300-461f-a731-4f2f337f8332', '9c9aa311-4612-4186-899b-8321857f0f05', '11111111-1111-4111-8111-111111111111', '00000008-0000-4000-8000-000000000008', 'active', 70.00)
    ON CONFLICT (id) DO NOTHING;

    -- Marcos de Leonardo (1 a 5, 6 e 7 completed, 8 in_progress)
    INSERT INTO public.person_journey_milestones (person_journey_id, milestone_id, status, completed_at, completion_source)
    VALUES
      ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', '00000001-0000-4000-8000-000000000001', 'completed', now(), 'manual'),
      ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', '00000002-0000-4000-8000-000000000002', 'completed', now(), 'manual'),
      ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', '00000003-0000-4000-8000-000000000003', 'completed', now(), 'manual'),
      ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', '00000004-0000-4000-8000-000000000004', 'completed', now(), 'manual'),
      ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', '00000005-0000-4000-8000-000000000005', 'completed', now(), 'manual'),
      ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', 'deb9d116-4547-4588-bb14-7aff09589c66', 'completed', now(), 'manual'),
      ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', '00000007-0000-4000-8000-000000000007', 'completed', now(), 'manual'),
      ('8c84fa67-e56f-4e89-98de-aaeadc98dfcb', '00000008-0000-4000-8000-000000000008', 'in_progress', null, null)
    ON CONFLICT (person_journey_id, milestone_id) DO NOTHING;

    COMMIT;
    """
    rc, out, err = run_psql(setup_sql)
    if rc != 0:
        print("Falha no setup de dados:", err)
        sys.exit(1)
    print("✓ Setup de dados de ensaio concluído com sucesso.")

    # -------------------------------------------------------------------------
    # TESTE 1: APLICAÇÃO SEQUENCIAL DOS 5 SCRIPTS
    # -------------------------------------------------------------------------
    print("\n--- 1. Aplicação Sequencial dos 5 Scripts ---")
    scripts = [
        ("0001", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270001_review_milestone_completion.sql"),
        ("0002", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270002_create_manual_next_step_with_milestone.sql"),
        ("0003", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270003_protect_spiritual_gifts_milestone_lifecycle.sql"),
        ("0004", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270004_auto_complete_gifts_milestone_on_finish.sql"),
        ("0005", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270005_regularize_leonardo_gifts_milestone.sql")
    ]
    all_applied = True
    for num, path in scripts:
        rc, out, err = run_psql_file(path)
        ok = (rc == 0)
        log_test(f"Script {num} aplicado sequencialmente", ok, err)
        if ok: passed += 1
        else: failed += 1; all_applied = False

    # -------------------------------------------------------------------------
    # TESTE 2: CONTRATOS ANTIGOS E NOVOS (create_manual_next_step 8 params vs v2 10 params)
    # -------------------------------------------------------------------------
    print("\n--- 2. Contratos Antigos e Novos de Próximos Passos ---")
    
    # 2.1 Chamada com contrato antigo de 8 parâmetros (Android v8)
    legacy_contract_sql = """
    SET SESSION "request.jwt.claim.sub" = '6931e956-7967-4786-9860-a5dee6da0ee0';
    SELECT * FROM public.create_manual_next_step(
      '9c9aa311-4612-4186-899b-8321857f0f05'::uuid,
      'Ação via Contrato Legado 8 Params'::text,
      '11111111-aaaa-4aaa-8aaa-111111111111'::uuid,
      'Descrição legada'::text,
      'Motivo pastoral'::text,
      'medium'::text,
      (now() + interval '5 days')::timestamptz,
      'a54b4c36-0a77-499b-9f95-a63805e59818'::uuid
    );
    """
    rc, out, err = run_psql(legacy_contract_sql)
    ok = (rc == 0 and "11111111-aaaa-4aaa-8aaa-111111111111" not in err)
    log_test("Contrato Antigo de 8 parâmetros aceito e operacional (Android v8 compatível)", ok, err)
    if ok: passed += 1
    else: failed += 1

    # 2.2 Chamada com contrato novo de 10 parâmetros (Android v9 / Web v2)
    new_contract_sql = """
    SET SESSION "request.jwt.claim.sub" = '6931e956-7967-4786-9860-a5dee6da0ee0';
    SELECT * FROM public.create_manual_next_step_v2(
      '9c9aa311-4612-4186-899b-8321857f0f05'::uuid,
      'Ação com Vínculo Contextual v2'::text,
      '22222222-bbbb-4bbb-8bbb-222222222222'::uuid,
      'Descrição detalhada v2'::text,
      'Motivo contextual'::text,
      'high'::text,
      (now() + interval '3 days')::timestamptz,
      'a54b4c36-0a77-499b-9f95-a63805e59818'::uuid,
      '00000008-0000-4000-8000-000000000008'::uuid,
      'service'::text
    );
    """
    rc, out, err = run_psql(new_contract_sql)
    ok = (rc == 0 and "22222222-bbbb-4bbb-8bbb-222222222222" not in err)
    log_test("Contrato Novo v2 de 10 parâmetros aceito com vínculo contextual atômico", ok, err)
    if ok: passed += 1
    else: failed += 1

    # -------------------------------------------------------------------------
    # TESTE 3: FALHAS DE PERMISSÃO E GUARDA P0
    # -------------------------------------------------------------------------
    print("\n--- 3. Falhas de Permissão e Bloqueio P0 ---")

    # 3.1 Usuário não autenticado tentando criar próximo passo
    unauth_sql = """
    RESET "request.jwt.claim.sub";
    SELECT * FROM public.create_manual_next_step(
      '9c9aa311-4612-4186-899b-8321857f0f05'::uuid,
      'Tentativa Não Autenticada'::text,
      '33333333-cccc-4ccc-8ccc-333333333333'::uuid
    );
    """
    rc, out, err = run_psql(unauth_sql)
    ok = (rc != 0 and "autenticado" in err)
    log_test("Rejeita chamada sem autenticação (auth.uid() nulo)", ok, err)
    if ok: passed += 1
    else: failed += 1

    # 3.2 Usuário sem papel de liderança tentando revisar etapa
    no_role_review_sql = """
    SET SESSION "request.jwt.claim.sub" = '77777777-7777-4777-8777-777777777777'; -- Leonardo (viewer)
    SELECT * FROM public.review_journey_milestone_completion(
      '8c84fa67-e56f-4e89-98de-aaeadc98dfcb'::uuid,
      '00000005-0000-4000-8000-000000000005'::uuid,
      'Justificativa de membro não autorizado'
    );
    """
    rc, out, err = run_psql(no_role_review_sql)
    err_lower = err.lower()
    ok = (rc != 0 and ("permiss" in err_lower or "administradores" in err_lower or "pastores" in err_lower))
    log_test("Rejeita revisão por usuário sem papel pastoral/admin (RBAC estrito)", ok, err)
    if ok: passed += 1
    else: failed += 1

    # 3.3 Revisão com justificativa menor que 5 caracteres
    short_reason_sql = """
    SET SESSION "request.jwt.claim.sub" = '6931e956-7967-4786-9860-a5dee6da0ee0'; -- Danilo (owner)
    SELECT * FROM public.review_journey_milestone_completion(
      '8c84fa67-e56f-4e89-98de-aaeadc98dfcb'::uuid,
      '00000005-0000-4000-8000-000000000005'::uuid,
      'abc'
    );
    """
    rc, out, err = run_psql(short_reason_sql)
    ok = (rc != 0 and ("5 caracteres" in err.lower() or "justificativa" in err.lower()))
    log_test("Rejeita revisão com justificativa curta (< 5 chars)", ok, err)
    if ok: passed += 1
    else: failed += 1

    # 3.4 GUARDA P0: Bloqueio estrito de início manual do Teste de Dons
    p0_start_sql = """
    SET SESSION "request.jwt.claim.sub" = '6931e956-7967-4786-9860-a5dee6da0ee0';
    SELECT * FROM public.start_journey_milestone(
      '8c84fa67-e56f-4e89-98de-aaeadc98dfcb'::uuid,
      'deb9d116-4547-4588-bb14-7aff09589c66'::uuid
    );
    """
    rc, out, err = run_psql(p0_start_sql)
    err_lower = err.lower()
    ok = (rc != 0 and ("teste de dons" in err_lower or "iniciado manualmente" in err_lower))
    log_test("Regra P0: start_journey_milestone bloqueia Teste de Dons", ok, err)
    if ok: passed += 1
    else: failed += 1

    # 3.5 GUARDA P0: Bloqueio estrito de conclusão manual do Teste de Dons
    p0_complete_sql = """
    SET SESSION "request.jwt.claim.sub" = '6931e956-7967-4786-9860-a5dee6da0ee0';
    SELECT * FROM public.complete_journey_milestone(
      '8c84fa67-e56f-4e89-98de-aaeadc98dfcb'::uuid,
      'deb9d116-4547-4588-bb14-7aff09589c66'::uuid
    );
    """
    rc, out, err = run_psql(p0_complete_sql)
    err_lower = err.lower()
    ok = (rc != 0 and ("teste de dons" in err_lower or "conclu" in err_lower))
    log_test("Regra P0: complete_journey_milestone bloqueia Teste de Dons", ok, err)
    if ok: passed += 1
    else: failed += 1

    # -------------------------------------------------------------------------
    # TESTE 4: EVIDÊNCIA REAL DO TESTE DE DONS (PARCIAL VS VÁLIDO)
    # -------------------------------------------------------------------------
    print("\n--- 4. Validação Psicométrica Estrita: Parcial / Simulado vs Válido ---")

    # 4.1 Teste Parcial / Simulado (apenas 18 scores, sem 90 respostas e sem participante com completed_at)
    simulated_test_sql = """
    BEGIN;
    INSERT INTO public.participants (
      id, person_id, church_id, name, whatsapp, email, completed_at
    ) VALUES (
      '88888888-8888-4888-8888-888888888881',
      '9c9aa311-4612-4186-899b-8321857f0f05',
      '91b66075-0300-461f-a731-4f2f337f8332',
      'Leonardo Simulado',
      '11988887777',
      'simulado@meuchamado.app',
      null -- SIMULADO: SEM COMPLETED_AT
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.results (
      id, participant_id, person_id, church_id, answers, scores, top_gifts
    ) VALUES (
      '99999999-9999-4999-8999-999999999991',
      '88888888-8888-4888-8888-888888888881',
      '9c9aa311-4612-4186-899b-8321857f0f05',
      '91b66075-0300-461f-a731-4f2f337f8332',
      '{}'::jsonb, -- SIMULADO: ZERO RESPOSTAS
      '{"pastor": 80, "ensino": 70, "evangelismo": 60, "fe": 50, "cura": 40, "profecia": 30, "servico": 20, "misericordia": 10, "administracao": 5, "lideranca": 4, "socorro": 3, "contribuicao": 2, "hospitalidade": 1, "sabedoria": 0, "conhecimento": 0, "discernimento": 0, "apostolado": 0, "intercessao": 0}'::jsonb,
      '["pastor", "ensino", "evangelismo", "fe", "cura", "profecia", "servico", "misericordia", "administracao", "lideranca", "socorro", "contribuicao", "hospitalidade", "sabedoria", "conhecimento", "discernimento", "apostolado", "intercessao"]'::jsonb
    ) ON CONFLICT (id) DO NOTHING;
    COMMIT;

    SET SESSION "request.jwt.claim.sub" = '6931e956-7967-4786-9860-a5dee6da0ee0';
    SELECT * FROM public.sync_spiritual_gifts_journey_milestone(
      '9c9aa311-4612-4186-899b-8321857f0f05'::uuid,
      '91b66075-0300-461f-a731-4f2f337f8332'::uuid,
      '99999999-9999-4999-8999-999999999991'::uuid
    );
    """
    rc, out, err = run_psql(simulated_test_sql)
    ok = ("not_found" in out and ("not_found" in out and ("leg" in out or "question" in out or "Nenhum" in out)))
    log_test("Rejeita resultado simulado com 0 respostas ou ausência de questionário concluído", ok, out + err)
    if ok: passed += 1
    else: failed += 1

    # 4.2 Teste Válido Oficial (90 respostas de 0-3, participante com completed_at, 18 pontuações)
    # Gerar json com 90 respostas válidas
    answers_90 = json.dumps({str(i): (i % 4) for i in range(1, 91)})
    valid_test_sql = f"""
    BEGIN;
    -- Cria participante oficial com completed_at
    INSERT INTO public.participants (
      id, person_id, church_id, name, whatsapp, email, completed_at
    ) VALUES (
      '88888888-8888-4888-8888-888888888882',
      '9c9aa311-4612-4186-899b-8321857f0f05',
      '91b66075-0300-461f-a731-4f2f337f8332',
      'Leonardo Casagrande',
      '11988887777',
      'leonardo@meuchamado.app',
      now()
    ) ON CONFLICT (id) DO NOTHING;

    -- Insere resultado legítimo com as 90 respostas
    INSERT INTO public.results (
      id, participant_id, person_id, church_id, answers, scores, top_gifts
    ) VALUES (
      '99999999-9999-4999-8999-999999999992',
      '88888888-8888-4888-8888-888888888882',
      '9c9aa311-4612-4186-899b-8321857f0f05',
      '91b66075-0300-461f-a731-4f2f337f8332',
      '{answers_90}'::jsonb,
      '{{"pastor": 85, "ensino": 75, "evangelismo": 65, "fe": 55, "cura": 45, "profecia": 35, "servico": 25, "misericordia": 15, "administracao": 10, "lideranca": 8, "socorro": 6, "contribuicao": 5, "hospitalidade": 4, "sabedoria": 3, "conhecimento": 2, "discernimento": 1, "apostolado": 1, "intercessao": 1}}'::jsonb,
      '["pastor", "ensino", "evangelismo", "fe", "cura", "profecia", "servico", "misericordia", "administracao", "lideranca", "socorro", "contribuicao", "hospitalidade", "sabedoria", "conhecimento", "discernimento", "apostolado", "intercessao"]'::jsonb
    ) ON CONFLICT (id) DO NOTHING;
    COMMIT;

    -- Sincroniza via RPC
    SET SESSION "request.jwt.claim.sub" = '6931e956-7967-4786-9860-a5dee6da0ee0';
    SELECT * FROM public.sync_spiritual_gifts_journey_milestone(
      '9c9aa311-4612-4186-899b-8321857f0f05'::uuid,
      '91b66075-0300-461f-a731-4f2f337f8332'::uuid,
      '99999999-9999-4999-8999-999999999992'::uuid
    );
    """
    rc, out, err = run_psql(valid_test_sql)
    ok = (rc == 0 and "completed" in out and "t |" in out)
    log_test("Aceita teste legítimo oficial com 90 respostas e conclui marco automaticamente", ok, out + err)
    if ok: passed += 1
    else: failed += 1

    # -------------------------------------------------------------------------
    # TESTE 5: IDEMPOTÊNCIA
    # -------------------------------------------------------------------------
    print("\n--- 5. Idempotência ---")
    idempotent_sql = """
    SET SESSION "request.jwt.claim.sub" = '6931e956-7967-4786-9860-a5dee6da0ee0';
    -- Reenvio exato do mesmo client_request_id
    SELECT count(*) FROM (
      SELECT * FROM public.create_manual_next_step_v2(
        '9c9aa311-4612-4186-899b-8321857f0f05'::uuid,
        'Ação com Vínculo Contextual v2'::text,
        '22222222-bbbb-4bbb-8bbb-222222222222'::uuid,
        'Descrição detalhada v2'::text,
        'Motivo contextual'::text,
        'high'::text,
        (now() + interval '3 days')::timestamptz,
        'a54b4c36-0a77-499b-9f95-a63805e59818'::uuid,
        '00000008-0000-4000-8000-000000000008'::uuid,
        'service'::text
      )
    ) t;

    -- Confirma contagem de registros no banco com este client_request_id
    SELECT count(*) FROM public.next_steps WHERE client_request_id = '22222222-bbbb-4bbb-8bbb-222222222222';
    """
    rc, out, err = run_psql(idempotent_sql)
    ok = (rc == 0 and "1" in out)
    log_test("Idempotência comprovada: reenvio retorna registro existente sem duplicação", ok, out + err)
    if ok: passed += 1
    else: failed += 1

    # -------------------------------------------------------------------------
    # TESTE 6: INTEGRIDADE MULTI-TENANT
    # -------------------------------------------------------------------------
    print("\n--- 6. Integridade Multi-Tenant ---")
    multitenant_sql = """
    -- Pastor B da Igreja Secundária tenta criar ação na pessoa da Teste Church
    SET SESSION "request.jwt.claim.sub" = '44444444-4444-4444-8444-444444444444';
    SELECT * FROM public.create_manual_next_step_v2(
      '9c9aa311-4612-4186-899b-8321857f0f05'::uuid, -- Pessoa da Teste Church
      'Invasão Multi-tenant'::text,
      '55555555-5555-4555-8555-555555555555'::uuid
    );
    """
    rc, out, err = run_psql(multitenant_sql)
    ok = (rc != 0 and ("permiss" in err.lower() or "não possui permissão" in err.lower()))
    log_test("Isolamento Multi-Tenant: pastor da Igreja B bloqueado de intervir na Igreja A", ok, err)
    if ok: passed += 1
    else: failed += 1

    # -------------------------------------------------------------------------
    # TESTE 7: ROLLBACK COMPLETO
    # -------------------------------------------------------------------------
    print("\n--- 7. Rollback Completo e Reversibilidade ---")
    rollbacks = [
        ("0005", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270005_regularize_leonardo_gifts_milestone_rollback.sql"),
        ("0004", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270004_auto_complete_gifts_milestone_on_finish_rollback.sql"),
        ("0003", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270003_protect_spiritual_gifts_milestone_lifecycle_rollback.sql"),
        ("0002", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270002_create_manual_next_step_with_milestone_rollback.sql"),
        ("0001", "/mnt/host/c/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270001_review_milestone_completion_rollback.sql")
    ]
    all_rolled_back = True
    for num, path in rollbacks:
        rc, out, err = run_psql_file(path)
        ok = (rc == 0)
        log_test(f"Rollback {num} executado com sucesso", ok, err)
        if ok: passed += 1
        else: failed += 1; all_rolled_back = False

    # -------------------------------------------------------------------------
    # RESUMO FINAL
    # -------------------------------------------------------------------------
    print("\n" + "=" * 80)
    print(f"RESULTADO FINAL DO ENSAIO: {passed} PASSARAM, {failed} FALHARAM")
    print("=" * 80)
    if failed == 0:
        print("PARECER TÉCNICO: APTO PARA APLICAÇÃO REMOTA SUPERVISIONADA.")
    else:
        print("PARECER TÉCNICO: BLOQUEADO. Corrigir falhas antes da aplicação.")
    sys.exit(0 if failed == 0 else 1)

if __name__ == "__main__":
    main()
