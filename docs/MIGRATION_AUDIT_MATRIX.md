# Matriz de Auditoria e Riscos de Migrações SQL — Meu Chamado

**Data da Auditoria:** 18 de Outubro de 2026  
**Branch:** `fase2j-validada`  
**Escopo:** Migrações Existentes / Históricas (`supabase/migrations/`), Migrações Propostas (`supabase/proposed_migrations/`), Scripts de Reversão (`supabase/rollback/`) e Integridade Multi-Tenant.  
**Classificação Operacional:** Auditoria Estática e Contratual Pré-Piloto (Sem execução remota).

---

## 1. Inventário Geral de Migrações

### 1.1 Migrações Existentes e Históricas (20 Migrações)

| Prefixo / Timestamp | Nome do Arquivo | Objeto Principal / Propósito | RLS | Multi-Tenancy (`church_id`) | Idempotência |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `202607150000` | `legacy_spiritual_gifts_rpcs.sql` | RPCs históricas de teste de dons | N/A (RPC) | Sim (por payload) | `CREATE OR REPLACE` |
| `202607150001` | `public_result_sessions.sql` | Sessões de teste público com token hash | Ativo | Desacoplado (público) | `IF NOT EXISTS` |
| `202607150002` | `public_result_session_cutover.sql` | Cutover e transição de sessões | Ativo | N/A (sessões anônimas) | `IF EXISTS` |
| `202607160001` | `security_hardening_grants.sql` | Revogação de privilégios públicos | N/A | Global | `REVOKE ... GRANT` |
| `202607160002` | `require_accepted_membership.sql` | RLS exigindo `membership.status = 'active'` | Ativo | Sim (`church_id`) | `DROP/CREATE POLICY` |
| `202607160003` | `secure_team_invitations.sql` | Gestão de convites seguros de equipe | Ativo | Sim (`church_id`) | `IF NOT EXISTS` |
| `202607160004` | `fix_get_team_invitation_state.sql` | Correção na RPC de consulta de estado de convite | N/A (RPC) | Sim | `CREATE OR REPLACE` |
| `202607160005` | `ministries_mvp.sql` | Tabelas `ministries` e `ministry_memberships` | Ativo | Sim (`church_id`) | `IF NOT EXISTS` |
| `20260929173214`| `create_journey_v2_with_baptism.sql` | `journey_models`, `milestones`, `person_journeys` | Ativo | Sim (`church_id`) | `IF NOT EXISTS` |
| `20260930110909`| `complete_next_step_with_optional_milestone.sql` | RPC de conclusão de próximo passo com marco | N/A (RPC) | Sim | `CREATE OR REPLACE` |
| `20261001103000`| `setup_profile_photos_storage.sql` | Bucket de fotos de perfil com RLS Storage | Ativo | Sim (prefixo/path) | `IF NOT EXISTS` |
| `20261001161500`| `person_photo_intents.sql` | Registro de intenções de upload de fotos | Ativo | Sim (`church_id`) | `IF NOT EXISTS` |
| `20261001183000`| `photo_hmac.sql` | Verificação de HMAC em fotos | Ativo | Sim (`church_id`) | `IF NOT EXISTS` |
| `20261009091000`| `secure_rpc_grants.sql` | Endurecimento de permissões em RPCs | N/A | Global | `REVOKE/GRANT` |
| `20261012180000`| `platform_operators.sql` | Operadores da plataforma Meu Chamado | Ativo | Plataforma | `IF NOT EXISTS` |
| `20261012193000`| `platform_create_church_with_owner_invitation.sql` | Criação de igreja com convite de owner | N/A (RPC) | Multi-church | `CREATE OR REPLACE` |
| `20261012213000`| `platform_onboarding_auth_intents.sql` | Intenções de autenticação de onboarding | Ativo | Plataforma | `IF NOT EXISTS` |
| `20261012220000`| `platform_create_church_with_auth_intents.sql` | Criação transacional de igreja + owner | N/A (RPC) | Multi-church | `CREATE OR REPLACE` |
| `20261013200000`| `platform_owner_invitation_dispatch_coordination.sql` | Coordenação e lock de envio de convites | Ativo | Sim (`church_id`) | `IF NOT EXISTS` |
| `20261015110000`| `platform_initial_password_and_acceptance_resumption.sql` | Aceite de convite e senha inicial | N/A (RPC) | Sim (`church_id`) | `CREATE OR REPLACE` |

---

### 1.2 Migrações Propostas para Expansão do Piloto (5 Migrações)

| Prefixo | Arquivo | Tabelas Criadas | Dependências Diretas | RLS Ativo? | Política de Isolamento Multi-Tenant | Script de Rollback |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| `202610190001` | `lifes_and_members.sql` | `public.lifes`<br>`public.life_members` | `churches(id)`<br>`people(id)`<br>`church_memberships` | **SIM** | `lifes.church_id IN (SELECT church_id FROM church_memberships WHERE auth_user_id = auth.uid() AND status = 'active')` | `202610190001_lifes_and_members_rollback.sql` |
| `202610190002` | `ministry_scales.sql` | `public.ministry_scales`<br>`public.scale_assignments` | `churches(id)`<br>`ministries(id)`<br>`people(id)` | **SIM** | `ministry_scales.church_id IN (SELECT church_id FROM church_memberships WHERE auth_user_id = auth.uid() AND status = 'active')` | `202610190002_ministry_scales_rollback.sql` |
| `202610190003` | `events_and_registrations.sql` | `public.events`<br>`public.event_registrations` | `churches(id)`<br>`people(id)` | **SIM** | `events.church_id IN (SELECT church_id FROM church_memberships WHERE auth_user_id = auth.uid() AND status = 'active')` | `202610190003_events_and_registrations_rollback.sql` |
| `202610190004` | `courses_and_leadership.sql` | `public.courses`<br>`public.course_modules`<br>`public.course_enrollments` | `churches(id)`<br>`people(id)` | **SIM** | `courses.church_id IN (SELECT church_id FROM church_memberships WHERE auth_user_id = auth.uid() AND status = 'active')` | `202610190004_courses_and_leadership_rollback.sql` |
| `202610190005` | `notifications_and_preferences.sql` | `public.notification_logs` | `churches(id)`<br>`people(id)` | **SIM** | `notification_logs.church_id IN (SELECT church_id FROM church_memberships WHERE auth_user_id = auth.uid() AND status = 'active')` | `202610190005_notifications_and_preferences_rollback.sql` |

---

## 2. Árvore de Dependências e Ordem Estrita de Execução

```
[public.churches]
  │
  ├───► [public.church_memberships] (necessário para políticas RLS de todas as tabelas)
  │
  ├───► [public.people] (referenciado como líderes, membros, voluntários, alunos)
  │       │
  │       ├───► [202610190001] public.lifes
  │       │       └───► public.life_members (FK: life_id, person_id)
  │       │
  │       ├───► [public.ministries]
  │       │       └───► [202610190002] public.ministry_scales
  │       │               └───► public.scale_assignments (FK: scale_id, person_id)
  │       │
  │       ├───► [202610190003] public.events
  │       │       └───► public.event_registrations (FK: event_id, person_id)
  │       │
  │       ├───► [202610190004] public.courses
  │       │       ├───► public.course_modules (FK: course_id)
  │       │       └───► public.course_enrollments (FK: course_id, person_id)
  │       │
  │       └───► [202610190005] public.notification_logs (FK: church_id, recipient_person_id)
```

**Regra de Precedência:** Nenhuma migração proposta pode ser executada fora da ordem cronológica (0001 -> 0002 -> 0003 -> 0004 -> 0005).

---

## 3. Análise de RLS e Isolamento Multi-Tenant

1. **Proteção de Leitura (`SELECT`):**
   - Usuário autenticado só enxerga registros pertencentes a igrejas onde possui `church_memberships.status = 'active'`.
   - Tabelas filhas (`life_members`, `scale_assignments`, `event_registrations`, `course_enrollments`, `course_modules`) herdam o isolamento através de subqueries contra a tabela pai (`WHERE life_id IN (SELECT id FROM public.lifes)`).
2. **Proteção de Escrita (`INSERT`, `UPDATE`, `DELETE`):**
   - Apenas usuários com papéis autorizados (`owner`, `administrator`, `pastor`, `leader`, e `ministry_leader` para escalas) podem modificar dados de suas respectivas igrejas.
   - Tentativas de injeção de `church_id` alheio são barradas pelo RLS via cláusula `USING` / `WITH CHECK`.
3. **Privilégios de Serviço (`service_role`):**
   - Todas as tabelas concedem `ALL` explicitamente a `service_role`, garantindo que jobs de background e webhooks com secret seguro possam operar sob estrita autorização.

---

## 4. Análise de Idempotência e Limites de Rollback

| Migração | Idempotência de Criação | Comportamento em Caso de Erro | Estratégia de Rollback | Limite de Rollback |
| :--- | :---: | :---: | :--- | :--- |
| `202610190001` | `IF NOT EXISTS` | Aborto com `ROLLBACK` de transação | `DROP TABLE IF EXISTS public.life_members CASCADE; DROP TABLE IF EXISTS public.lifes CASCADE;` | Executar apenas se não houver dados de produção a preservar ou após backup. |
| `202610190002` | `IF NOT EXISTS` | Aborto com `ROLLBACK` de transação | `DROP TABLE IF EXISTS public.scale_assignments CASCADE; DROP TABLE IF EXISTS public.ministry_scales CASCADE;` | Idem. |
| `202610190003` | `IF NOT EXISTS` | Aborto com `ROLLBACK` de transação | `DROP TABLE IF EXISTS public.event_registrations CASCADE; DROP TABLE IF EXISTS public.events CASCADE;` | Idem. |
| `202610190004` | `IF NOT EXISTS` | Aborto com `ROLLBACK` de transação | `DROP TABLE IF EXISTS public.course_enrollments, course_modules, courses CASCADE;` | Idem. |
| `202610190005` | `IF NOT EXISTS` | Aborto com `ROLLBACK` de transação | `DROP TABLE IF EXISTS public.notification_logs CASCADE;` | Idem. |

---

## 5. Matriz de Riscos de Migração

| ID | Descrição do Risco | Severidade | Probabilidade | Impacto | Mitigação Implementada |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **R-01** | Aplicação remota prematura sem validação humana do DBA | **CRÍTICA** | Baixa | Perda ou corrupção de schema remoto | Scripts mantidos isolados em `supabase/proposed_migrations/`, proibição absoluta de execução autônoma em banco remoto. |
| **R-02** | Vazamento de dados entre igrejas (quebra multi-tenant) | **ALTA** | Baixa | Violação de privacidade entre congregações | RLS com checagem estrita de `church_memberships.status = 'active'` em 100% das tabelas. |
| **R-03** | Aplicação web quebra se tabelas ainda não existirem | **MÉDIA** | Alta | Erro 500 ou tela branca no frontend | Implementação de fallback gracioso (componentes mostram empty states e banner informativo sem crash). |
| **R-04** | Conflito de chaves em re-execução de scripts | **BAIXA** | Baixa | Falha de idempotência no script | Uso sistemático de `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `DROP POLICY IF EXISTS`. |
| **R-05** | Rollback executado fora de ordem (ex: apagar lifes antes de life_members) | **MÉDIA** | Baixa | Erro de integridade referencial | Scripts de rollback usam `CASCADE` e estão ordenados explicitamente no checklist do DBA. |
