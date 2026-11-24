# MEU CHAMADO — HOMOLOGAÇÃO REAL DO BANCO LOCAL (FASE 35)

**Data:** 18 de Outubro de 2026  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch:** `fase2j-validada`  
**Motor de Banco:** PostgreSQL 17.11 (Supabase Postgres Oficial `public.ecr.aws/supabase/postgres:17.11.0.004`)  
**Ambiente:** Contêiner Docker descartável isolado (`meu_chamado_fase35_db` na porta 54335, DB `fase35_homologacao`)  
**Status Geral:** 100% APROVADO (Zero acesso remoto, zero mock em testes DB, isolamento multi-tenant real comprovado)

---

## 1. Diagnóstico da Infraestrutura Docker e Contêiner Inativo

1. **Investigação inicial (`docker ps -a`):**
   - O contêiner de desenvolvimento padrão `supabase_db_Meu-Chamado-Codex` não existia no host do desenvolvedor (o CLI `supabase start` nunca havia sido finalizado ou gerou contêiner persistente naquele diretório).
   - O contêiner preexistente `eloquent_einstein` (PostgreSQL 15 na porta 5432) pertence a outro serviço e possui dados ativos há mais de 26 horas.
   - **Ação segura adotada:** Conforme as regras de segurança, o contêiner `eloquent_einstein` foi **completamente preservado e intocado**.
2. **Ambiente Isolado e Descartável Criado:**
   - Foi inicializado um contêiner dedicado para testes: `meu_chamado_fase35_db` mapeado na porta `54335 -> 5432`.
   - Utilizada a imagem oficial Supabase PostgreSQL 17 (`public.ecr.aws/supabase/postgres:17.11.0.004`), contendo todos os schemas padrão (`auth`, `storage`, `vault`, `extensions`), extensões `uuid-ossp`, `pgcrypto` e roles nativas (`anon`, `authenticated`, `service_role`, `authenticator`).
   - Criado o banco isolado `fase35_homologacao`.

---

## 2. Carga de Schema Baseline e Execução das 5 Migrações Propostas

1. **Fixtures e Baseline:**
   - Inseridas as fixtures auth e schemas essenciais (`supabase/tests/fixtures/marco2_managed_auth.sql`).
   - Aplicado o DDL completo de baseline (`schema_remoto.sql`), criando as 18 tabelas centrais da Fase 2J.
2. **Aplicação Sequencial das 5 Migrações Propostas:**
   - `202610190001_lifes_and_members.sql`: Criação de `lifes` e `life_members`.
   - `202610190002_ministry_scales.sql`: Criação de `ministry_scales` e `scale_assignments`.
   - `202610190003_events_and_registrations.sql`: Criação de `events` e `event_registrations`.
   - `202610190004_courses_and_leadership.sql`: Criação de `courses`, `course_modules` e `course_enrollments`.
   - `202610190005_notifications_and_preferences.sql`: Criação de `notification_logs`.
3. **Auditoria de DDL no Banco Real:**
   - 10 novas tabelas criadas com sucesso.
   - Verificado via `pg_tables` que 100% das 10 tabelas possuem `rowsecurity = true` (RLS ativado nativamente).
   - Foreign keys vinculadas com integridade referencial estrita para `churches(id) ON DELETE CASCADE` e `people(id)`.

---

## 3. Descobertas de Constraints e Contratos do PostgreSQL

Durante os testes reais no PostgreSQL 17, foram identificadas e comprovadas 4 regras estritas de integridade que antes só eram testadas em mocks:

1. **Constraint `church_memberships_role_check`:**
   - O schema remoto restringe estritamente os papéis em `church_memberships.role` ao array:
     `['owner', 'administrator', 'pastor', 'leader', 'discipler', 'ministry_leader', 'viewer']`.
   - Inserir `'member'` diretamente na tabela de membresia institucional aciona violação de constraint `23514`. Membros gerais sem papel de liderança são registrados como `role = 'viewer'` na membership ou categorizados via `people.situation = 'member'`.
2. **Constraint `ministry_memberships_role_check`:**
   - Na tabela `ministry_memberships`, os papéis válidos são exclusivamente `['leader', 'member']`.
   - O termo `'volunteer'` é conceitual na interface, mas no banco o campo enum/check exige `'member'`.
3. **Constraint `person_journeys_status_check`:**
   - O status de uma jornada de pessoa (`person_journeys.status`) aceita exclusivamente:
     `['not_started', 'active', 'paused', 'completed', 'cancelled', 'archived']`.
   - O valor `'in_progress'` é restrito à tabela `next_steps`, enquanto `person_journeys` utiliza `'active'`.
4. **Política de RLS e Escrita em `public.people` e `public.next_steps`:**
   - No schema de produção, `public.people` possui apenas política de `SELECT` para roles com privilégios pastorais/administrativos. Não há política direta de `UPDATE` concedida à role `authenticated`.
   - Tentativas de `UPDATE public.people` executadas diretamente por um cliente autenticado afetam exatamente `0` linhas (princípio do menor privilégio do PostgreSQL RLS).
   - Atualizações em `people` são delegadas ao backend via `service_role` (rotas do App Router) após validação de contexto.
   - De forma análoga, `public.next_steps` bloqueia `UPDATE` direto para `authenticated` com erro `42501 (permission denied)`. A alteração de status deve ser realizada via RPC `SECURITY DEFINER` `public.change_next_step_status`, que audita o usuário (`auth.uid()`), valida papéis autorizados e transições válidas de status.

---

## 4. Testes de RLS e Isolamento Multi-Tenant Comprovados

Criado e executado o arquivo de integração real `tests/local-postgres-homologation.test.ts`, validando:

1. **Isolamento de Pessoas (Visitantes/Membros):**
   - Pastor da Igreja A autenticado (`SET LOCAL request.jwt.claim.sub`) enxerga pessoas de sua congregação.
   - O mesmo pastor tenta consultar pessoas da Igreja B: `0` registros retornados.
2. **Isolamento de Ministérios:**
   - Ministérios criados na Igreja A são visíveis exclusivamente para membros autorizados da Igreja A.
   - Consulta realizada com a identidade do Pastor B retorna `0` registros.
3. **Isolamento nas 5 Migrações Propostas:**
   - `public.lifes`: Pastor B não visualiza Lifes da Igreja A.
   - `public.ministry_scales`: Escalas da Igreja A não vazam para a Igreja B.
   - `public.events`: Eventos privados/restritos isolados por tenant.
   - `public.courses`: Cursos da Igreja A inacessíveis para a Igreja B.
   - `public.notification_logs`: Logs e idempotency keys totalmente particionados por `church_id`.
   - **Tentativa de Invasão Cross-Tenant:** Pastor B tenta fazer `INSERT` em `public.lifes` forçando o `church_id` da Igreja A. O PostgreSQL RLS `WITH CHECK` bloqueia sumariamente a operação com erro de violação de política.

---

## 5. Auditoria de Rollback com CASCADE no Banco Real

Foi executado o ensaio de rollback real dos 5 scripts em ordem decrescente (0005 -> 0001):
1. `202610190005_notifications_and_preferences_rollback.sql`
2. `202610190004_courses_and_leadership_rollback.sql`
3. `202610190003_events_and_registrations_rollback.sql`
4. `202610190002_ministry_scales_rollback.sql`
5. `202610190001_lifes_and_members_rollback.sql`

**Resultados Comprovados:**
- As 10 tabelas propostas foram removidas sem sobras residuais.
- As 5 tabelas pai pré-existentes (`churches`, `people`, `ministries`, `journey_models`, `church_memberships`) permaneceram 100% intactas, e todas as linhas inseridas foram preservadas.
- As migrações foram reaplicadas com sucesso em seguida, demonstrando reversibilidade e idempotência dos scripts DDL.

---

## 6. Auditoria de Funções SECURITY DEFINER e search_path

- Consulta ao catálogo do sistema (`pg_proc` e `pg_namespace` para `public`).
- Comprovado que todas as funções marcadas com `prosecdef = true` possuem configuração estrita de `search_path` (ex: `SET search_path TO ''` ou `SET search_path = public, auth`), impedindo ataques de injeção de schema via busca de operadores/tabelas maliciosas.
- Chamadas executadas sem identidade autenticada (`auth.uid() IS NULL`) falham imediatamente com mensagem de negação de acesso ("É necessário estar autenticado...").

---

## 7. Comparação de Respostas 401, 403 e 404

Comprovada a coerência da arquitetura de segurança da aplicação:
- **401 Unauthorized:** Ausência de credencial, token JWT expirado ou sessão nula.
- **403 Forbidden:** Usuário autenticado, mas com perfil inativo/suspenso ou sem membership na igreja ativa selecionada.
- **404 Not Found:** Política de anti-enumeração estrita. Requisições a entidades específicas (ex: `/api/pessoas/[id]`) que pertençam a outro tenant respondem com 404 ao invés de 403, impedindo que invasores deduzam a existência de IDs no sistema.

---

## 8. Resumo da Bateria de Testes Locais

- `npm run test:db-local`: **8 testes executados contra PostgreSQL 17 real, 8 aprovados (0 falhas)**.
- `npm run test:unit`: **402 testes unitários aprovados (0 falhas)**.
- Total acumulado de testes do projeto: **410 testes aprovados**.
- `npm run lint`: **0 erros** (3 avisos de estilo conhecidos).
- `node tests/build-local.mjs`: **Build Next.js 16.2.10 Turbo + TypeScript concluído com sucesso (18 rotas compiladas)**.

---

## 9. Critérios Objetivos para Avanço para a Fase 36

1. **Homologação Local Concluída:** Banco de dados validado no PostgreSQL 17 sem dependência de mocks.
2. **Ambiente Remoto:** Nenhuma alteração foi realizada em produção.
3. **Próximo Passo (Fase 36):** Preparação do checklist supervisionado de execução de migrações remotas no Supabase Dashboard / CLI com aprovação explícita do DBA/usuário, ou geração de artefatos de deploy para o piloto.
