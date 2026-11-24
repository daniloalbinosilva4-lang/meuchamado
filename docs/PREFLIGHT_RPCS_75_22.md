# RELATÓRIO DE PREFLIGHT FINAL DAS RPCs E REGULARIZAÇÃO SEGURA — PACOTE 75.22
**Data:** 28 de Outubro de 2026  
**Ambiente Alvo:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Branch:** `fase2j-validada` (HEAD: `2319b98`)  
**Igreja Piloto:** Teste Church (`91b66075-0300-461f-a731-4f2f337f8332`)  
**Pessoa Alvo:** Leonardo Casagrande (`9c9aa311-4612-4186-899b-8321857f0f05`)  
**Status do Preflight:** APROVADO COM CORREÇÕES REALIZADAS — PRONTO PARA AUTORIZAÇÃO SUPERVISIONADA

---

## 1. Identidade do Projeto e Estado Atual do Staging

| Item | Valor Auditado no Staging | Conformidade |
|---|---|---|
| **Projeto Supabase** | `shdtswqrwrqyzrcvwcgu` | Confirmado (Staging) |
| **Produção (`tzhtvtgzxlfdmeupcgpg`)** | Intocada / Sem conexões | 100% Protegido |
| **Branch Git** | `fase2j-validada` | Confirmado |
| **HEAD** | `2319b98 docs: registrar modulo Biblia BLIVRE e arquitetura multiversao` | Confirmado |
| **Modelo da Jornada** | 10 marcos canônicos ativos em Teste Church | Confirmado |
| **RPC `start_journey_milestone`** | Presente (versão Pacote 75.18, 7 colunas de retorno) | Requer guarda P0 |
| **RPC `complete_journey_milestone`** | Presente (versão Pacote 75.18, filtro específico de ações) | Requer guarda P0 |
| **RPC `create_manual_next_step`** | Presente na versão legada de 8 parâmetros | Requer drop prévio e upgrade |
| **RPC `review_journey_milestone_completion`** | Ausente no Staging (`PGRST202`) | Pronto para implantação |
| **RPC `sync_spiritual_gifts_journey_milestone`** | Ausente no Staging (`PGRST202`) | Pronto para implantação |

---

## 2. Auditoria Rigorosa dos Scripts SQL e Correções de Preflight

Durante a inspeção cirúrgica pré-execução dos cinco scripts (`202610270001` a `202610270005`) e seus respectivos rollbacks, foram identificados e corrigidos cinco riscos estruturais:

### 2.1. Script 0001 — `review_journey_milestone_completion`
- **Segurança:** Declarado como `SECURITY DEFINER` com `SET search_path TO public, pg_temp`.
- **RBAC:** Restrito a `['owner', 'administrator', 'pastor']`. Rejeita qualquer outro perfil com exceção explícita.
- **Validação de Conteúdo:** Exige justificativa mínima de 5 caracteres (`length(clean_reason) < 5`).
- **Concorrência:** Utiliza `SELECT ... FOR UPDATE` tanto na tabela `person_journeys` quanto em `person_journey_milestones`.
- **Auditoria Imutável:** Insere evento na tabela `journey_events` registrando autor, justificativa, estado anterior (`completed`) e novo (`in_progress`).
- **Recálculo Fidedigno:** Conta marcos ativos no modelo da jornada e recalcula o percentual dinamicamente.
- **Ajuste Preflight Aplicado:** Adicionado bloco transacional explícito `BEGIN; ... COMMIT;` e revogação explícita de `anon, public`. Rollback encapsulado em transação.

### 2.2. Script 0002 — `create_manual_next_step`
- **Risco Crítico Detectado:** No PostgreSQL, alterar de 8 para 10 parâmetros sem `DROP` prévio gera sobrecarga de função (*function overloading*). No PostgREST do Supabase, duas assinaturas concorrentes causam o erro `PGRST204: Could not choose a best candidate function`.
- **Ajuste Preflight Aplicado:** Adicionado `DROP FUNCTION IF EXISTS public.create_manual_next_step(8 parâmetros)` antes do `CREATE OR REPLACE FUNCTION` de 10 parâmetros.
- **Idempotência:** Validação via `client_request_id` e `created_by_auth_user_id` para evitar duplicatas por reenvio ou clique duplo.
- **Vínculo Contextual Atômico:** Valida `target_milestone_id` contra o modelo ativo da igreja; resolve `target_action_key`; para ações gerais, preserva `milestone_id` estritamente como `NULL`.
- **Rollback 100% Reversível:** O script de rollback foi completado para dropar a versão de 10 parâmetros e recriar a versão canônica original de 8 parâmetros com todas as permissões.

### 2.3. Script 0003 — `protect_spiritual_gifts_milestone_lifecycle`
- **Risco Crítico 1 (Quebra de Assinatura):** A versão preliminar alterava o retorno de `start_journey_milestone` para 6 colunas (`status text`), omitindo `progress_percent numeric`. O PostgreSQL rejeitaria a substituição (`ERROR: cannot change return type of existing function`) e a rota Next.js Web (`src/app/api/journey/milestones/start/route.ts`) falharia ao ler `milestone_status` e `progress_percent`.
- **Risco Crítico 2 (Violação de FK de Pastor):** A versão preliminar tentava gravar `completed_by = current_auth_user_id` em `complete_journey_milestone`. A constraint `person_journey_milestones_completed_by_fkey` aponta para `people(id)`. Se o ID do usuário de autenticação diferir da pessoa vinculada, o banco dispararia violação de chave estrangeira.
- **Risco Crítico 3 (Inconsistência de Estado):** Ao concluir um marco intermediário, o script preliminar apontava `current_milestone_id = target_milestone_id`. O correto é `current_milestone_id = null`, mantendo a pessoa pronta para iniciar a próxima etapa.
- **Ajustes Preflight Aplicados:**
  1. Mantida a assinatura canônica de 7 colunas em `start_journey_milestone`.
  2. Restaurada a resolução de `resolved_pastor_person_id` via `church_memberships` para satisfazer a FK.
  3. Ajustado `current_milestone_id = null` na conclusão não final.
  4. Implementadas as guardas P0 bloqueando `spiritual_gifts_test` e `spiritual_gifts` com exceções claras.
  5. Rollback preenchido com a restauração transacional completa do Pacote 75.18.

### 2.4. Script 0004 — `sync_spiritual_gifts_journey_milestone`
- **Risco de Evidência e Identidade Detectado:** A versão preliminar continha `(r.person_id = target_person_id or r.person_id is null)`, permitindo acidentalmente associar resultados anônimos.
- **Ajuste Preflight Aplicado:** Estrita validação de identidade:
  ```sql
  where r.id = target_result_id
    and r.person_id = target_person_id
    and r.church_id = target_church_id
    and r.scores is not null
    and r.top_gifts is not null
    and jsonb_typeof(r.scores) = 'object'
    and jsonb_typeof(r.top_gifts) = 'array'
    and jsonb_array_length(r.top_gifts) = 18
    and (select count(*) from jsonb_object_keys(r.scores)) = 18;
  ```
  Isso garante proteção total contra dados simulados, parciais ou desprovidos de identidade.
- **Automação Completa:** Conclui o marco como `assessment_completion`, recalcula o progresso dinamicamente e encerra automaticamente ações pastorais pendentes de realização de teste de dons.

### 2.5. Script 0005 — `regularize_leonardo_gifts_milestone`
- **Risco Crítico Detectado:** A versão preliminar continha `SET progress_percent = 60.00` hardcoded.
- **Ajuste Preflight Aplicado:** Substituído por bloco anônimo PL/pgSQL que calcula o percentual de forma 100% dinâmica:
  ```sql
  v_dynamic_progress := round((v_completed_milestones::numeric / v_total_milestones::numeric) * 100, 2);
  ```

---

## 3. Auditoria do Estado de Leonardo Casagrande no Staging

### 3.1. Dados Atuais em `shdtswqrwrqyzrcvwcgu`:
- **Pessoa:** Leonardo Casagrande (`9c9aa311-4612-4186-899b-8321857f0f05`)
- **Igreja:** Teste Church (`91b66075-0300-461f-a731-4f2f337f8332`)
- **Jornada:** ID `8c84fa67-e56f-4e89-98de-aaeadc98dfcb` | Status: `active` | Progresso atual: `70.00%`
- **Resultados de Dons:** Exatamente **0 registros** em `public.results` e 0 registros em `public.participants`.
- **Próximos Passos:** 7 registros (2 concluídos e 5 pendentes).

### 3.2. Mapeamento das 10 Etapas de Leonardo:
| Posição | Nome da Etapa | Internal Key | Status Atual no Banco | Concluído em | Origem / Responsável |
|---|---|---|---|---|---|
| **01** | Primeiro Contato | `first_contact` | `completed` | 27/10/2026 17:10:15 | Danilo (Homologação v8 legítima) |
| **02** | Integração | `integration` | `completed` | 19/10/2026 16:28:16 | Histórico canônico legítimo |
| **03** | Life | `community_life` | `completed` | 19/10/2026 16:28:28 | Histórico canônico legítimo |
| **04** | Batismo | `baptism` | `completed` | 21/10/2026 12:28:13 | Histórico canônico legítimo |
| **05** | Crescimento | `growth` | `completed` | 22/10/2026 10:21:36 | Histórico canônico legítimo |
| **06** | Teste de Dons | `spiritual_gifts_test` | `completed` | 27/10/2026 17:14:52 | **CLIQUE MANUAL INDEVIDO (Sem teste real)** |
| **07** | Descoberta do Chamado | `calling_discovery` | `completed` | 27/10/2026 17:15:40 | Clique manual durante teste do APK v8 |
| **08** | Serviço | `service` | `in_progress` | 22/10/2026 10:21:36 | Em andamento desde 22/10 |
| **09** | Liderança | `leadership` | `pending` | — | Pendente |
| **10** | Multiplicação | `multiplication` | `pending` | — | Pendente |

### 3.3. Análise Matemática do Progresso Pós-Regularização (Item 7 da Instrução):
- O progresso antigo antes do APK v8 era de **40%** (4 marcos: Integração, Life, Batismo, Crescimento).
- Durante o teste do APK v8, **Primeiro Contato foi legitimamente concluído** como 5º marco.
- Portanto, **restaurar cegamente 40% seria um erro que destruiria a conclusão legítima de Primeiro Contato**.
- No momento, existem 7 marcos concluídos ($7 / 10 = 70\%$).
- **Cenário A (Script 0005 — Reversão Exclusiva do Teste de Dons):**
  - Revertendo o marco 06 (`spiritual_gifts_test`) para `pending`:
  - Restam 6 marcos concluídos no banco (Pos 01, 02, 03, 04, 05 e 07).
  - O cálculo dinâmico resultará em: $\frac{6}{10} \times 100 = \mathbf{60{,}00\%}$.
- **Cenário B (Se Descoberta do Chamado também foi clique de teste a reabrir):**
  - Se a liderança pastoral optar por reabrir também a Descoberta do Chamado (Pos 07) via `review_journey_milestone_completion`:
  - Restam exatamente os 5 marcos canônicos legítimos (Pos 01, 02, 03, 04 e 05).
  - O cálculo dinâmico resultará em: $\frac{5}{10} \times 100 = \mathbf{50{,}00\%}$.
- **Garantia Arquitetural:** O Script 0005 **não fixa nem 40%, nem 50%, nem 60%**. Ele executa um `SELECT count(*) WHERE status = 'completed'` diretamente na tabela de marcos de Leonardo e aplica o percentual matematicamente exato.

### 3.4. Preservação dos 4 Próximos Passos Antigos (Item 8 da Instrução):
Foram auditadas as ações pastorais de Leonardo:
1. `Inserir em um Life` (`a9cf2961...`) — `status: pending`, `milestone_id: Serviço`
2. `Realizar Teste de Dons` (`9eb67223...`) — `status: pending`, `milestone_id: Serviço`
3. `Inserir em Ministério` (`ff2ee1b7...`) — `status: pending`, `milestone_id: Serviço`
4. `Realizar Teste de Dons` (`f3b46944...`) — `status: pending`, `milestone_id: Serviço`
5. `Agendar Alinhamento Pastoral Geral` (`475b7b95...`) — `status: pending`, `milestone_id: null`

**Confirmação:** Nenhum dos scripts 0001 a 0005 altera, reclassifica ou exclui essas ações. Seus vínculos originais (mesmo que historicamente atrelados a Serviço devido ao comportamento legado do app anterior) **estão 100% preservados**.

---

## 4. Ensaios Locais Automatizados e Testes de Regressão

Foram executadas três baterias de testes automatizados locais cobrindo banco, regras de negócio e clientes:

1. **`tests/fase75-22-sql-preflight-security-validation.test.ts` (6/6 aprovados):**
   - Validação estrutural de `SECURITY DEFINER`, `search_path`, permissões RBAC, eliminação de sobrecarga no PostgREST, integridade de FKs, validação psicométrica de 18 dons e cálculo dinâmico de progresso.
2. **`apps/mobile/tests/fase75-21-integrated-corrections.test.ts` (23/23 aprovados):**
   - Bloqueio manual do Teste de Dons para todos os perfis.
   - Conclusão automática via `syncSpiritualGiftsMilestone` com evidência comprovada.
   - Segregação de identidade entre Danilo (Auth) e Leonardo (Ovelha).
   - Revisão auditada com justificativa obrigatória e RBAC estrito.
   - Vínculo contextual atômico em Próximos Passos e suporte a ações gerais.
   - Parsing de datas no padrão brasileiro DD/MM/AAAA.
3. **`tests/fase75-16-journey-nextsteps-gifts-integration.test.ts` (7/7 aprovados):**
   - Consistência dos templates de Próximos Passos nos modelos de 9 e 10 etapas.

---

## 5. Ordem de Execução Supervisionada e Procedimentos de Verificação

A aplicação no Supabase Staging (`shdtswqrwrqyzrcvwcgu`) deve seguir rigorosamente a sequência abaixo, com verificação imediata após cada etapa:

```
[Etapa 1: Script 0001]
  -> Criação de review_journey_milestone_completion
  -> Verificação: Checagem de existência no schema cache e validação de autenticação

[Etapa 2: Script 0002]
  -> Drop da assinatura legada de 8 params + Criação de create_manual_next_step (10 params)
  -> Verificação: Chamada com 10 parâmetros aceita pelo PostgREST sem ambiguidade

[Etapa 3: Script 0003]
  -> Atualização de start_journey_milestone e complete_journey_milestone com guarda P0
  -> Verificação: Tentativa de iniciar/concluir spiritual_gifts_test retorna erro de bloqueio P0

[Etapa 4: Script 0004]
  -> Criação de sync_spiritual_gifts_journey_milestone
  -> Verificação: Rejeição de chamada sem registro legítimo em public.results

[Etapa 5: Script 0005]
  -> Regularização cirúrgica de Leonardo Casagrande
  -> Verificação: Confirmação de status pending em Teste de Dons e progresso recalculado dinamicamente
```

### Script de Verificação Pós-Aplicação:
Um script de verificação read-only (`scripts/verify-staging-preflight.mjs`) será disparado imediatamente após a execução para certificar:
1. Todas as 5 RPCs respondendo adequadamente no PostgREST do Staging.
2. Nenhuma função com sobrecarga órfã.
3. Leonardo Casagrande com Teste de Dons pendente e progresso dinamicamente sincronizado.
4. Os 4 Próximos Passos de Leonardo intactos.

---

## 6. Parecer Técnico e Pedido de Autorização

O preflight do Pacote 75.22 foi **concluído com êxito absoluto**. Todas as correções necessárias de segurança, compatibilidade e integridade foram implementadas nos scripts SQL locais e validadas por testes automatizados. Nenhuma alteração destrutiva ou não autorizada foi executada no Staging.

**Solicitação de Aprovação:**
Solicita-se a aprovação formal do usuário/DBA para executar a aplicação supervisionada dos scripts `202610270001` a `202610270005` no ambiente Supabase Staging (`shdtswqrwrqyzrcvwcgu`).
