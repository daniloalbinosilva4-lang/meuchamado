# MEU CHAMADO — PACOTE 75.73.7
## RELATÓRIO DE EXECUÇÃO: CORREÇÃO DEFINITIVA DO ARQUIVAMENTO E INTEGRIDADE DAS POSIÇÕES DA JORNADA

**Data**: 09/11/2026  
**Ambiente**: Web Staging (`meuchamado-staging`) & Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Repositório**: `C:\Projetos\Meu-Chamado-Codex`  
**Branch**: `fase2j-validada`  
**Deploy Vercel ID**: `dpl_7htfqz7f67EqXV57yG437raZqnMa`  
**Status**: 100% HOMOLOGADO E CONCLUÍDO COM SUCESSO  

---

### 1. DIAGNÓSTICO E CAUSA RAIZ

Durante os testes na Teste Church, a tentativa de arquivar etapas ativas intermediárias (como *Etapa Piloto — Jornada* na posição 10 ou *Discipulado 1* na posição 4) disparava o erro PostgreSQL:
```
duplicate key value violates unique constraint "uq_journey_milestones_active_position"
```

#### Causa Raiz Identificada:
1. **Índice Único Parcial Imediato (Non-deferrable)**:
   A tabela `public.journey_milestones` possui a constraint:
   ```sql
   CONSTRAINT uq_journey_milestones_active_position UNIQUE (journey_model_id, position) WHERE (is_archived = false)
   ```
2. **Colisão de Tuplas em Tempo de Execução (`UPDATE ... SET position = ...`)**:
   Na procedure anterior, após definir `is_archived = true` e `position = 0` na etapa arquivada, as etapas ativas subsequentes eram atualizadas diretamente na mesma faixa `1..N`:
   ```sql
   UPDATE public.journey_milestones jm
   SET position = o.new_pos
   FROM ordered o
   WHERE jm.id = o.id;
   ```
   No PostgreSQL, comandos `UPDATE` avaliam constraints de unicidade tupla a tupla. Quando uma linha na posição `k` é atualizada para `k - 1` antes que a linha `k - 1` tenha sido atualizada ou deslocada, ocorre uma colisão imediata contra `uq_journey_milestones_active_position`.

---

### 2. SOLUÇÃO ARQUITETURAL CANÔNICA IMPLEMENTADA

Foi implementado um padrão transacional de 2 fases via deslocamento positivo seguro (**Safe Positive Offset**), que elimina 100% do risco de colisão em nível de tupla e respeita a constraint `journey_milestones_position_check (position > 0)`:

#### Procedure Canônica: `public.recompact_church_journey_milestones_positions(p_model_id UUID)`
1. **Cálculo de Offset Seguro**:
   Calcula `v_offset = coalesce(max(position), 0) + 10000`.
2. **Fase 1 (Deslocamento Provisório)**:
   Desloca todas as etapas ativas para uma faixa estritamente positiva (`position = position + v_offset`). Nenhuma etapa permanece na faixa `1..N`, liberando todos os slots ordinais sem violar o `CHECK (position > 0)`.
3. **Fase 2 (Reatribuição Contígua 1..N)**:
   Aplica `row_number() OVER (ORDER BY position ASC, created_at ASC)` para atribuir posições ordinais estritas `1..N`. Como nenhum registro na tabela se encontra na faixa `1..N`, colisões tornam-se matematicamente impossíveis.
4. **Acoplamento Atômico**:
   Integrado com bloqueios `FOR UPDATE` em:
   - `archive_church_journey_milestone`: soft archive (`position = 0, is_archived = true`), validação P0 do Teste de Dons, validação de etapa única e recompactação atômica.
   - `restore_church_journey_milestone`: desambiguação de `internal_key` caso já exista etapa ativa com mesmo identificador, restauração no final e recompactação atômica.
   - `create_church_journey_milestone`: inserção intermediária usando deslocamento positivo antes da inserção e recompactação ordinal final.
   - `reorder_church_journey_milestones`: validação de unicidade, integridade de modelo, deslocamento positivo e recompactação final.

---

### 3. PROTEÇÃO P0 DO TESTE DE DONS

A integridade do motor canônico de Dons Espirituais foi rigorosamente preservada:
- **Bloqueio de Arquivamento**: A procedure `archive_church_journey_milestone` bloqueia explicitamente o arquivamento de qualquer etapa com `completion_type = 'spiritual_gifts_test'` ou `internal_key IN ('spiritual_gifts_test', 'spiritual_gifts')`.
- **Bloqueio de Duplicação**: `create_church_journey_milestone` impede a criação de uma segunda etapa de dons ativa.
- **Teste de Dons na Teste Church**: Confirmado ativo, canônico e íntegro na posição 7.

---

### 4. TRATAMENTO AMIGÁVEL DE ERROS NAS SERVER ACTIONS

Em [actions.ts](file:///C:/Projetos/Meu-Chamado-Codex/src/app/admin/jornada/actions.ts), adicionamos a função `formatJourneyRpcError`:
- Traduz violações de chave única de banco para mensagens claras em português.
- Impede a exibição de nomes técnicos de índices (`uq_journey_milestones_active_position`) aos pastores e administradores.
- Revalida integralmente as rotas `/admin/jornada`, `/admin/journey`, `/pessoas`, `/central-pastoral` e `/painel`.

---

### 5. ARQUIVOS CRIADOS E ATUALIZADOS

1. **Migração Oficial**:
   [202611090002_atomic_journey_position_management.sql](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_migrations/202611090002_atomic_journey_position_management.sql)
2. **Espelho de RPC**:
   [202611090002_atomic_journey_position_management.sql](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202611090002_atomic_journey_position_management.sql)
3. **Rollback Determinístico**:
   [202611090002_atomic_journey_position_management_rollback.sql](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202611090002_atomic_journey_position_management_rollback.sql)
4. **Server Actions**:
   [actions.ts](file:///C:/Projetos/Meu-Chamado-Codex/src/app/admin/jornada/actions.ts)
5. **Suíte de Testes Automatizados**:
   [fase75-77-journey-atomic-archive-positions.test.ts](file:///C:/Projetos/Meu-Chamado-Codex/tests/fase75-77-journey-atomic-archive-positions.test.ts)
6. **Script de Homologação Online**:
   [verify-staging-online-75-73-7.mjs](file:///C:/Projetos/Meu-Chamado-Codex/scripts/verify-staging-online-75-73-7.mjs)

---

### 6. RESULTADOS DOS TESTES E HOMOLOGAÇÃO

#### Testes Unitários e de Integridade (`node --test`)
- **8/8 asserções aprovadas** cobrindo migração, recompactação atômica, soft archive, regras P0 de dons e tratamento de erros.
- **30/30 testes de regressão** das fases 75.73.3, 75.73.5 e 75.73.6 aprovados com sucesso.
- **Next.js Production Build**: `Compiled successfully in 35.4s`, TypeScript 0 erros.

#### Teste Real de Arquivamento e Restauração no Supabase Staging
- Arquivamento da *Etapa Piloto — Jornada* (`95e7a58e-3f48-4d86-aae6-9a1dff335c55`):
  - Etapa arquivada com sucesso: `position = 0, is_archived = true`.
  - Etapas remanescentes recompactadas contiguamente de 1 a 11.
- Restauração da *Etapa Piloto — Jornada*:
  - Restaurada com sucesso para a posição 12 (`position = 12, is_archived = false`).
  - Sequência 1..12 contígua e perfeitamente ordenada.

#### Homologação Online na Web Staging (`verify-staging-online-75-73-7.mjs`)
- ✔ **1. Confirmação do Deployment ID (`dpl_7htfqz7f67EqXV57yG437raZqnMa`) e status Ready**: Aprovado.
- ✔ **2. Autenticação na Barreira de Homologação Staging (`/api/preview-barrier`)**: Aprovado.
- ✔ **3. CSS compilado e Tailwind ativo no build remoto (>70KB)**: Aprovado.
- ✔ **4. Rota `/admin/jornada` protegida com redirecionamento de autenticação**: Aprovado.
- ✔ **5. Rota legada `/admin/journey` protegida com redirecionamento de autenticação**: Aprovado.
- ✔ **6. Integridade das 5 Procedures Atômicas no Supabase Staging**: Aprovado (todas com `SECURITY DEFINER` e `anon` revogado).
- ✔ **7. Posições contíguas (1..N) e sem duplicidade no modelo ativo da Teste Church**: Aprovado (12 etapas contíguas).
- ✔ **8. Regra P0 do Teste de Dons: Etapa ativa e canônica presente na Teste Church**: Aprovado.
- ✔ **9. Isolamento de Produção: `.vercel/project.json` original intocado**: Aprovado.

**Total**: 9 testes online | **Sucesso**: 9 (100%) | **Falhas**: 0.

---

### 7. SALVAGUARDAS E AMBIENTES PRESERVADOS

1. **Produção**: Banco `tzhtvtgzxlfdmeupcgpg` e Vercel `meuchamado` 100% INTOCADOS.
2. **Mobile Android v10**: 100% INTOCADO.
3. **Git**: 0 commits, 0 pushes.
4. **Preservação de Dados**: Nenhum dado de membro ou progresso histórico foi alterado ou apagado.
