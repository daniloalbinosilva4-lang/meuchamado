# MEU CHAMADO — RELATÓRIO DO PACOTE 75.18
## EXECUÇÃO SUPERVISIONADA E HOMOLOGAÇÃO DAS RPCS NO SUPABASE STAGING

**Data:** 26 de outubro de 2026  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch:** `fase2j-validada` (HEAD: `2319b98`)  
**Ambiente Alvo:** Supabase Staging (`shdtswqrwrqyzrcvwcgu.supabase.co`)  
**Ambiente de Produção (`tzhtvtgzxlfdmeupcgpg`):** 100% Intocado e Inviolado.  
**Classificação Final:** **`STAGING 100% APTO PARA O PACOTE 75.19`**  

---

### 1. SUMÁRIO EXECUTIVO

Em conformidade estrita com a autorização condicionada do proprietário, a intervenção supervisionada do **Pacote 75.18** foi executada com sucesso absoluto no Supabase Staging (`shdtswqrwrqyzrcvwcgu`).

As 8 garantias prévias foram verificadas e aprovadas, o script cirúrgico de correção foi aplicado, a validação read-only foi executada com sucesso e a suíte completa de 7 testes funcionais controlados obteve **100% de aprovação (7/7 PASS)**.

Todas as restrições foram rigorosamente cumpridas:
- Supabase Production (`tzhtvtgzxlfdmeupcgpg`): Zero conexões, zero alterações.
- Migração para 10 marcos: Não executada (permanece preservada para a etapa oportuna).
- Nenhum deploy Web realizado.
- Nenhuma compilação EAS Android disparada.
- Nenhum `git commit` ou `git push` executado.
- Nenhuma exclusão ou alteração manual nos dados reais de Leonardo Casagrande.

---

### 2. AUDITORIA DAS 8 GARANTIAS PRÉ-EXECUÇÃO

| Item | Verificação Obrigatória | Resultado | Evidência Técnica |
|---|---|:---:|---|
| **1** | **Identidade do Projeto Staging** | **APROVADO** | Project Ref: `shdtswqrwrqyzrcvwcgu`. Banco: `postgres`, usuário: `postgres`. Presença confirmada da igreja `Teste Church` (`91b66075-0300-461f-a731-4f2f337f8332`). |
| **2** | **Assinaturas das Funções** | **APROVADO** | Assinaturas de entrada e tipos de retorno conferidos via `pg_proc`: `(target_person_journey_id uuid, target_milestone_id uuid)` em ambas, retornos idênticos aos exigidos pelos clientes Web e Mobile. |
| **3** | **SECURITY DEFINER e search_path** | **APROVADO** | Ambas com `prosecdef = true` e `search_path = public, pg_temp` estritamente configurados. |
| **4** | **Validação de Usuário, Igreja e RBAC** | **APROVADO** | Ambas as RPCs exigem `auth.uid()` não nulo, validam existência da jornada na congregação e aplicam `has_church_role` para papéis pastorais. |
| **5** | **Permissões authenticated e anon** | **APROVADO** | Concessão restrita a `EXECUTE`. `anon` e `public` com `REVOKE EXECUTE` explícito. |
| **6** | **Segurança do Rollback** | **APROVADO** | Script `supabase/rollback/202610260002_fix_journey_rpc_lifecycle_staging_rollback.sql` pronto para restaurar o estado pré-intervenção se necessário. |
| **7** | **Escopo Restrito** | **APROVADO** | Nenhuma alteração em tabelas, colunas, views ou outras funções. Nenhuma perda de histórico. |
| **8** | **Ausência de Processos Concorrentes** | **APROVADO** | Consulta a `pg_stat_activity` retornou zero processos de migração concorrentes ou locks ativos. |

---

### 3. ESTADO ANTERIOR E POSTERIOR DAS RPCS NO STAGING

#### RPC `start_journey_milestone`

- **Estado Anterior:**
  - Tentava executar `UPDATE public.person_journeys SET status = 'in_progress'`.
  - Violação da constraint `person_journeys_status_check` (`status` só aceita `'not_started'`, `'active'`, `'paused'`, `'completed'`, `'cancelled'`, `'archived'`).
  - *Sintoma no APK v7:* Líder clicava em "Iniciar etapa" e nada acontecia (erro 500/check constraint no backend).
- **Estado Posterior:**
  - Mantém `status = 'active'` em `person_journeys` e grava `status = 'in_progress'` exclusivamente em `person_journey_milestones`.
  - Transação transacionalmente limpa e sem erros.

#### RPC `complete_journey_milestone`

- **Estado Anterior:**
  - Validação irrestrita de ações pendentes: `select count(*) ... from public.next_steps ns where ns.person_id = resolved_person_id and ns.status in ('pending', 'in_progress')`.
  - Tentativa de atribuir `completed_by = current_auth_user_id` em `person_journey_milestones`, gerando violação de chave estrangeira `person_journey_milestones_completed_by_fkey` quando o autor possui `auth_user_id` diferente de `person_id`.
  - *Sintoma no APK v7:* Conclusão de Serviço bloqueada por 4 ações abertas de Leonardo; mensagem no topo fora de visão no mobile (botão apenas piscava).
- **Estado Posterior:**
  - Validação restrita estritamente ao marco alvo: `(ns.milestone_id = target_milestone_id or (ns.milestone_id is null and ns.action_key = jm.internal_key))`.
  - Resolução correta de `completed_by`: busca `cm.person_id` através do vínculo ativo em `church_memberships`, respeitando 100% a chave estrangeira `person_journey_milestones_completed_by_fkey`.

---

### 4. RESULTADOS DOS TESTES FUNCIONAIS CONTROLADOS (ETAPA 3)

Script de teste executado: [`tests/fase75-18-staging-rpc-homologation.mjs`](file:///C:/Projetos/Meu-Chamado-Codex/tests/fase75-18-staging-rpc-homologation.mjs)

| Teste | Descrição da Validação | Resultado | Detalhes da Execução |
|:---:|---|:---:|---|
| **0** | **Proteção PostgREST com Chave Anon** | **`PASS`** | Tentativa de invocar `start_journey_milestone` anonimamente via PostgREST resultou em bloqueio imediato com código `42501: permission denied for function start_journey_milestone`. |
| **1** | **Iniciar Etapa (Constraint 'active')** | **`PASS`** | `start_journey_milestone` executou perfeitamente. `person_journeys.status` permaneceu `'active'` e `person_journey_milestones.status` foi para `'in_progress'`. Nenhuma violação de constraint. |
| **2** | **Bloqueio Legítimo por Ação Aberta** | **`PASS`** | Criação de ação pendente vinculada ao marco alvo bloqueou legitimamente a conclusão com a mensagem esperada: `Conclua ou cancele a ação aberta vinculada a esta etapa antes de concluí-la.`. |
| **3** | **Conclusão de Etapa e Progresso** | **`PASS`** | Com a ação concluída, `complete_journey_milestone` finalizou o marco com sucesso, gravou `status = 'completed'`, vinculou `completed_by` ao `person_id` do pastor sem violar a FK e recalculou `progress_percent`. |
| **4** | **Controle de Acesso RBAC** | **`PASS`** | Usuário autenticado com perfil não pastoral (`role = 'viewer'`) foi barrado imediatamente com a exceção: `Você não possui permissão para iniciar esta etapa.`. |
| **5** | **Isolamento Multi-Tenant** | **`PASS`** | Pastor de outra congregação foi categoricamente bloqueado de operar sobre jornadas da *Teste Church* (`Você não possui permissão para iniciar esta etapa.`). |
| **6** | **Integridade de Leonardo Casagrande** | **`PASS`** | Registro real de Leonardo verificado no banco: Permanece 100% íntegro (Status: `active`, Progresso: `44.44%`, Marco atual: `Serviço`, 4 marcos concluídos de 9, 4 próximos passos pendentes). |

---

### 5. PERMISSÕES EFETIVAS CONCEDIDAS

Conferência no catálogo `pg_proc` pós-execução:
```sql
SELECT proname, proacl FROM pg_proc WHERE proname IN ('start_journey_milestone', 'complete_journey_milestone');
```
- `postgres`: All (`postgres=X/postgres`)
- `authenticated`: Apenas Execução (`authenticated=X/postgres`)
- `service_role`: Apenas Execução (`service_role=X/postgres`)
- `anon`: **REVOGADO (Sem permissão)**
- `public`: **REVOGADO (Sem permissão)**

---

### 6. EVENTUAIS BLOQUEIOS

- **Nenhum bloqueio técnico ou funcional identificado.**
- Todos os testes passaram sem efeitos colaterais.
- A integridade relacional entre `auth_user_id`, `people` e `church_memberships` está plenamente alinhada.

---

### 7. CONCLUSÃO E APTIDÃO PARA O PACOTE 75.19

> [!IMPORTANT]
> **CLASSIFICAÇÃO DO AMBIENTE: SUPABASE STAGING 100% APTO PARA O PACOTE 75.19.**
>
> A base de dados do Staging agora suporta perfeitamente o ciclo de vida completo da Jornada Ministerial (início de etapas, conclusão, atualização de status e progresso, e isolamento por ações abertas). Os dados reais da homologação física permanecem impecavelmente preservados para a continuidade do processo.
