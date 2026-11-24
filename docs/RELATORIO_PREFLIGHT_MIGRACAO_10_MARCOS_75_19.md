# MEU CHAMADO — RELATÓRIO DO PACOTE 75.19
## AUDITORIA DE PRÉ-EXECUÇÃO E ENSAIO: MIGRAÇÃO DA JORNADA PARA DEZ MARCOS

**Data:** 27 de outubro de 2026  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch:** `fase2j-validada` (HEAD: `2319b98`)  
**Ambiente Alvo:** Supabase Staging (`shdtswqrwrqyzrcvwcgu.supabase.co`)  
**Ambiente de Produção (`tzhtvtgzxlfdmeupcgpg`):** 100% Intocado e Inviolado.  
**Classificação da Fase B:** **`PRONTO PARA APROVAÇÃO (PARADA OBRIGATÓRIA DA FASE B)`**  

---

### 1. OBJETIVO TÉCNICO

Evoluir exclusivamente a Jornada Ministerial da *Teste Church* (`91b66075-0300-461f-a731-4f2f337f8332`) de 9 para 10 marcos canônicos, criando a etapa formal **Teste de Dons** (posição 6) antes de **Descoberta do Chamado** (posição 7), preservando integralmente o histórico, datas de conclusão, isolamento multi-tenant e integridade das ações pastorais abertas de Leonardo Casagrande.

---

### 2. MATRIZ DE VERIFICAÇÃO DOS 11 PONTOS DA FASE A

| Item | Critério de Pré-Voo | Status | Evidência Técnica Auditada |
|---|---|:---:|---|
| **1** | **Identidade do Staging e da Teste Church** | **CONFORME** | Project Ref: `shdtswqrwrqyzrcvwcgu`. Banco: `postgres`. Igreja: `91b66075-0300-461f-a731-4f2f337f8332` (*Teste Church*). |
| **2** | **Estado Real das Jornadas** | **CONFORME** | 1 jornada ativa no modelo: Leonardo Casagrande (`8c84fa67-e56f-4e89-98de-aaeadc98dfcb`), com 4 marcos concluídos (44,44%) e marco atual `Serviço` (`2e73d95f-8848-4ffe-9527-1cdb007dddce`). |
| **3** | **Comparação de Esquema SQL** | **CONFORME** | Esquema atual de `journey_models`, `journey_milestones`, `person_journeys` e `person_journey_milestones` 100% compatível com a migração. |
| **4** | **Validação de IDs e Constraints** | **CONFORME** | IDs existentes 100% preservados. O shift temporário `position = position + 100` previne violações de unicidade em `journey_milestones`. |
| **5** | **Preservação Histórica** | **CONFORME** | Os 4 marcos concluídos de Leonardo mantêm suas datas, fontes e status. Nenhuma exclusão é executada. |
| **6** | **Isolamento de Outras Igrejas** | **CONFORME** | `target_church_id` e `target_model_id` filtram 100% das operações de leitura, reposicionamento, inserção e recálculo. Zero impacto em outras congregações. |
| **7** | **Idempotência e Atomicidade** | **CONFORME** | Envelopado em `BEGIN; ... DO $$ ... $$; ... COMMIT;`. Proteção `ON CONFLICT DO NOTHING` em `person_journey_milestones` e verificação de existência para `sgt_id`. |
| **8** | **Ensaio e Rollback em Disposable** | **CONFORME** | Executado via [`tests/fase75-19-migration-dryrun-rehearsal.mjs`](file:///C:/Projetos/Meu-Chamado-Codex/tests/fase75-19-migration-dryrun-rehearsal.mjs). Migração, recálculo (40.00%), rollback (44.44%) e limpeza validados com 100% de sucesso. |
| **9** | **Suporte Web e Mobile para 10 Marcos** | **CONFORME** | Web renderiza dinamicamente via `displayMilestones.map`. Mobile possui `CANONICAL_JOURNEY_MILESTONES_10` e `POSITION_TO_CANONICAL_10`. 119/119 testes mobile aprovados. `tsc --noEmit` Web e Mobile com zero erros. |
| **10** | **Teste de Dons Pendente sem Resultado** | **CONFORME** | Auditada tabela `public.results`: zero registros para Leonardo. `has_completed_gifts` avalia como `false`, garantindo que o novo marco fica estritamente `pending`. |
| **11** | **Vínculo das Ações Pastorais Existentes** | **CONFORME** | As 4 ações abertas de Leonardo apontam para `milestone_id = 2e73d95f-8848-4ffe-9527-1cdb007dddce` (`Serviço`). Como o ID de `Serviço` não muda, as ações continuam vinculadas perfeitamente. |

---

### 3. APRESENTAÇÃO EXECUTIVA DA FASE B (ANTES DA EXECUÇÃO REMOTA)

#### A. Resumo do Estado Anterior
- **Modelo:** `Trilha de Crescimento` (versão 1, 9 etapas ativas).
- **Leonardo Casagrande:**
  - 4 etapas concluídas: Integração, Life, Batismo, Crescimento.
  - 1 etapa em andamento: Serviço (posição 7).
  - 4 etapas pendentes: Primeiro Contato, Descoberta do Chamado (posição 6), Liderança (posição 8), Multiplicação (posição 9).
  - Progresso: **44,44%** (4/9).
  - Ações pendentes: 4 (todas vinculadas a Serviço).

#### B. Mudanças Exatas Propostas
- **Posição 6:** Inserção de `spiritual_gifts_test` ("Teste de Dons") com `status = 'pending'`.
- **Posição 7:** Deslocamento de `calling_discovery` (Descoberta do Chamado) de 6 para 7.
- **Posição 8:** Deslocamento de `service` (Serviço) de 7 para 8 (ID inalterado).
- **Posição 9:** Deslocamento de `leadership` (Liderança) de 8 para 9 (ID inalterado).
- **Posição 10:** Deslocamento de `multiplication` (Multiplicação) de 9 para 10 (ID inalterado).
- **Posições 1 a 5:** Inalteradas (`first_contact`, `integration`, `community_life`, `baptism`, `growth`).
- **Recálculo de Progresso de Leonardo:** De 44,44% (4/9) para **40,00%** (4/10).

#### C. Resultado dos Ensaios Locais e no Staging
- **Ensaio em Ambiente Descartável:** 100% de sucesso. A migração e o rollback foram simulados em entidade sintética no banco com sucesso e sem resíduos.
- **Suíte de Testes Mobile:** 119 testes executados, 119 aprovados (**100% PASS**).
- **Suíte de Testes Web de Integração:** 7 testes executados, 7 aprovados (**100% PASS**).
- **Tipagem TypeScript:** Web e Mobile compilando sem erros (`0 errors`).

#### D. Quantidade de Registros Afetados
- `journey_milestones`: 1 inserção (`spiritual_gifts_test`), 4 atualizações de posição.
- `person_journeys`: 1 atualização (`progress_percent` de 44.44 para 40.00 na jornada de Leonardo).
- `person_journey_milestones`: 1 inserção (`spiritual_gifts_test` como `pending` para Leonardo).
- `next_steps`: **Zero registros alterados** (todos os 4 passos mantêm o vínculo a Serviço).
- Outras congregações: **Zero registros alterados**.

#### E. Riscos Remanescentes e Salvaguardas
- **Colisão de Posição:** Neutralizada pelo shift `position = position + 100`.
- **Atomicidade:** Transação única `BEGIN; ... COMMIT;`.
- **Rollback de Emergência:** Disponível e ensaiado em [`supabase/rollback/202610260001_upgrade_teste_church_journey_to_10_milestones_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202610260001_upgrade_teste_church_journey_to_10_milestones_rollback.sql).

---

### 4. PONTO DE PARADA OBRIGATÓRIA DA FASE B

> [!IMPORTANT]
> **PARADA DE SEGURANÇA:**
> Nenhum comando SQL de escrita foi executado no Supabase Staging.
> O preflight e os ensaios foram concluídos com 100% de sucesso.
> A execução da Fase C (aplicação remota da migração) aguarda sua autorização explícita.
