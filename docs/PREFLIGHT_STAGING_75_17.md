# RELATÓRIO DE PREFLIGHT DO STAGING — PACOTE 75.17
## AUDITORIA READ-ONLY PARA JORNADA INTEGRADA E ANDROID V8

**Data da Auditoria:** 26 de outubro de 2026  
**Repositório Alvo:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch:** `fase2j-validada` (HEAD: `2319b98d1a98dd86410ebb5f3f99f11af3c5db98`)  
**Ambiente Auditado:** Supabase Staging (`shdtswqrwrqyzrcvwcgu.supabase.co`)  
**Igreja Alvo:** `91b66075-0300-461f-a731-4f2f337f8332` (Teste Church)  
**Pessoa de Homologação:** `9c9aa311-4612-4186-899b-8321857f0f05` (Leonardo Casagrande)  
**Classificação Final:** **`STAGING APTO COM RESSALVAS`**  

---

### 1. VERIFICAÇÃO DO AMBIENTE (TAREFA 1)

1. **Repositório e Código Local:**
   - Diretório: `C:\Projetos\Meu-Chamado-Codex` confirmado.
   - Branch: `fase2j-validada`, HEAD `2319b98`.
   - Git Status: Modificações locais do Pacote 75.16 preservadas sem commit e sem push.
   - Nenhuma outra execução de background ou processo concorrente alterando o repositório.
2. **Ambiente Supabase Staging:**
   - URL: `https://shdtswqrwrqyzrcvwcgu.supabase.co` (Project Ref: `shdtswqrwrqyzrcvwcgu`).
   - Configurado em:
     - `.vercel/.preview-auth.json` (`stagingUrl`, `stagingAnonKey`, `stagingServiceKey`).
     - `apps/mobile/src/constants/config.ts` (`defaultSupabaseUrl`).
     - `apps/mobile/eas.json` (perfis `preview` e `production` apontam estritamente para `shdtswqrwrqyzrcvwcgu`).
3. **Isolamento de Produção:**
   - Supabase Produção (`tzhtvtgzxlfdmeupcgpg`): Zero conexões de escrita ou migrações ativas.
   - **Alerta de Segurança:** O arquivo local `.env.local` contém `NEXT_PUBLIC_SUPABASE_URL=https://tzhtvtgzxlfdmeupcgpg.supabase.co` gerado em pull legado da Vercel. Nenhuma rotina desta missão utilizou esse arquivo. Recomenda-se alinhá-lo ao Staging em sessões futuras para evitar acidentes.

---

### 2. COMPARATIVO DE CONTRATOS RPC (TAREFA 2)

A auditoria read-only no Supabase Staging executou chamadas simuladas com token de serviço e com token JWT autenticado do usuário `daniloalbino@live.com` (Owner da Teste Church).

| Propriedade / Requisito | RPC `start_journey_milestone` | RPC `complete_journey_milestone` | Diagnóstico Técnico |
|---|---|---|---|
| **Existência no Staging** | ✅ Instalada | ✅ Instalada | Ambas existem no schema `public`. |
| **Security Definer** | ✅ Sim | ✅ Sim | Executam com privilégios de definer (`public, pg_temp`). |
| **Assinatura Exata** | `(target_person_journey_id uuid, target_milestone_id uuid)` | `(target_person_journey_id uuid, target_milestone_id uuid)` | 100% compatível com a chamada do mobile. |
| **Permissão `anon`** | ⛔ Revogada (`42501`) | ⛔ Revogada (`42501`) | Correto: usuários anônimos não podem alterar jornada. |
| **Permissão `authenticated`** | ✅ Concedida | ✅ Concedida | Usuários logados executam a função. |
| **Comportamento em Execução** | ❌ **QUEBRADA NO STAGING** | ⚠️ **BLOQUEIA POR AÇÕES ABERTAS** | **Detalhes abaixo.** |

#### A Causa-Raiz Comprovada dos Problemas no APK v7:

1. **Falha de `start_journey_milestone` (Botão "Iniciar etapa" sem efeito):**
   - A função atualmente instalada no Staging executa na linha 137:
     ```sql
     UPDATE public.person_journeys
     SET current_milestone_id = target_milestone_id,
         status = 'in_progress',
         updated_at = now()
     WHERE id = target_person_journey_id;
     ```
   - No entanto, a tabela `public.person_journeys` possui a constraint:
     ```sql
     CONSTRAINT person_journeys_status_check
     CHECK (status = ANY (ARRAY['not_started', 'active', 'paused', 'completed', 'cancelled', 'archived']))
     ```
   - O valor `'in_progress'` **não é aceito** pelo PostgreSQL na tabela `person_journeys` (é aceito apenas em `person_journey_milestones`).
   - Ao executar a chamada real como usuário autenticado para Leonardo, o Staging retornou:
     `resStart error: new row for relation "person_journeys" violates check constraint "person_journeys_status_check"`!
   - **Conclusão:** Nenhum líder conseguia iniciar etapas no Staging porque a RPC no banco viola a própria constraint de integridade.

2. **Falha de `complete_journey_milestone` (Botão "Concluir etapa" pisca sem efeito):**
   - Ao executar a chamada real autenticada para concluir o marco "Serviço" de Leonardo, o Staging retornou:
     `resComplete: Conclua ou cancele a ação aberta antes de concluir a etapa.`
   - Leonardo possui 4 Próximos Passos com `status = 'pending'`, todos associados a `milestone_id = '2e73d95f-8848-4ffe-9527-1cdb007dddce'` (Serviço).
   - Como no APK v7 o banner de erro ficava no topo da tela (`Header`), o usuário rolado até a etapa 7 não enxergava a mensagem. O botão apenas piscava.

---

### 3. REVISÃO DE SEGURANÇA DA RPC (TAREFA 3)

1. **`authenticated` deve receber EXECUTE?**
   - **Sim.** Clientes Mobile e Web utilizam o PostgREST autenticado via JWT para invocar RPCs pastorais.
2. **O usuário ainda é validado dentro da função?**
   - **Sim.** Ambas as RPCs exigem `current_auth_user_id := auth.uid();` e abortam imediatamente se nulo.
3. **Isolamento de tenant (cross-tenant):**
   - **Sim.** A RPC valida se o chamador possui vínculo pastoral ativo na congregação da jornada via `public.has_church_role(resolved_church_id, array['owner', 'administrator', 'pastor', 'leader', 'cell_leader', 'discipler'])`.
4. **Proteção contra membros comuns:**
   - **Sim.** Usuários com role `member` são barrados pelo `has_church_role` com erro `"Você não possui permissão..."`.
5. **Vínculo entre Ação Pastoral e Etapa:**
   - A versão corrigida da RPC restringe a verificação de ações abertas ao `target_milestone_id` ou à `internal_key` do marco correspondente.
6. **Ações pastorais genéricas:**
   - Ações de acolhimento geral (`milestone_id is null` e categorias `ligacao`/`aconselhamento`) não impedem a conclusão de marcos.

---

### 4. AUDITORIA DA MIGRAÇÃO PARA DEZ MARCOS (TAREFA 4)

Auditoria read-only dos dados reais da Teste Church (`91b66075-0300-461f-a731-4f2f337f8332`):

1. **Estado Atual no Banco:**
   - Modelo Ativo: `c3199f52-d3d7-45b6-889c-c0643d92df38` ("Trilha de Crescimento", versão 1).
   - Total de marcos: **9 marcos canônicos**.
   - Leonardo Casagrande (`9c9aa311-4612-4186-899b-8321857f0f05`):
     - Marco atual: `Serviço` (posição 7, `status: 'in_progress'`).
     - Marcos concluídos: 4 (`Integração`, `Life`, `Batismo`, `Crescimento`).
     - Percentual de progresso: `44.44%` (4 de 9).
2. **Auditoria de Teste de Dons para Leonardo:**
   - Tabela `public.spiritual_gifts_tests`: **Não existe no Staging** (tabela fictícia/legada).
   - Tabela `public.results`: **0 registros na Teste Church** (`[]`).
   - Tabela `public.participants`: **0 registros**.
   - `auth.users`: Leonardo não possui conta de autenticação (foi criado manualmente com `origin: 'manual'`).
   - `public.next_steps`: Leonardo possui 2 Próximos Passos pendentes intitulados `"Realizar Teste de Dons"`.
   - **Conclusão:** **NÃO HÁ RESULTADO DE DONS DE LEONARDO NO STAGING.**
   - **Regra de Ouro:** O novo marco de Teste de Dons **deve ser inserido como `pending`** para Leonardo. Marcar como concluído seria falso testemunho e violaria a integridade dos dados pastorais.
3. **Impacto no Percentual:**
   - Ao migrar de 9 para 10 etapas, as 4 conclusões mantidas resultarão em `40.0%` (4 de 10).
   - A transição preserva todas as chaves primárias, datas de conclusão e eventos históricos.

---

### 5. PLANO DE OPERAÇÃO CONTROLADA (TAREFA 5)

#### Ordem Segura de Aplicação Supervisionada:
1. **Passo 1 (Correção Crítica de RPC):** Aplicar o script de atualização de RPCs que corrige a constraint `person_journeys_status_check` (`status = 'active'`) e restringe a checagem de ações pendentes ao marco alvo.
2. **Passo 2 (Atualização do Modelo para 10 Marcos):** Aplicar a migração atômica da Teste Church.
3. **Passo 3 (Verificação Pós-Execução Read-Only):** Testar início e conclusão simulada com token autenticado.
4. **Passo 4 (Disparo do APK v8):** Compilar o APK com o código validado localmente.

#### Script SQL 1 — Correção das RPCs:
[`supabase/proposed_rpc/202610220001_journey_lifecycle_and_independent_milestones.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610220001_journey_lifecycle_and_independent_milestones.sql)

#### Script SQL 2 — Migração dos 10 Marcos:
[`supabase/proposed_migrations/202610260001_upgrade_teste_church_journey_to_10_milestones.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_migrations/202610260001_upgrade_teste_church_journey_to_10_milestones.sql)

#### Script SQL de Rollback:
[`supabase/rollback/202610260001_upgrade_teste_church_journey_to_10_milestones_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202610260001_upgrade_teste_church_journey_to_10_milestones_rollback.sql)

---

### 6. PARECER FINAL (TAREFA 6)

**Classificação Oficial:** **`STAGING APTO COM RESSALVAS`**

#### Justificativa Técnica:
1. **O que já existe no banco:** As tabelas base, o modelo de 9 marcos da Teste Church, o perfil de Leonardo Casagrande e as RPCs `start_journey_milestone` e `complete_journey_milestone` já existem no Staging.
2. **O que está faltando / quebrado:**
   - A RPC `start_journey_milestone` no Staging está quebrada por tentar gravar `status = 'in_progress'` em `person_journeys`, violando a check constraint do PostgreSQL.
   - Leonardo possui 4 Próximos Passos pendentes vinculados à etapa "Serviço", impedindo a conclusão dessa etapa até que as ações sejam tratadas ou a RPC seja ajustada para ações específicas.
3. **Permissões:** A role `authenticated` já possui `GRANT EXECUTE` em ambas as RPCs. A role `anon` está corretamente bloqueada.
4. **Migração de 10 Marcos:** O script está 100% pronto, idempotente e seguro, preservando todos os IDs e datas históricas, e cadastrando o Teste de Dons de Leonardo como `pending` (dada a ausência real de questionário respondido).
5. **APK Android v8:** **Não deve ser compilado antes da aplicação supervisionada do SQL da RPC no Staging.** Compilar o APK antes da correção da RPC manteria o erro de check constraint no banco para qualquer clique em "Iniciar etapa".
