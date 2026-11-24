# PACOTE 75.73.2 — RELATÓRIO DE EXECUÇÃO TÉCNICA
## FUNDAÇÃO DA JORNADA PERSONALIZÁVEL POR IGREJA

**Data:** 08 de Novembro de 2026  
**Ambiente Alvo:** Local (Preparação de scripts e contratos reversíveis)  
**Supabase Staging (`shdtswqrwrqyzrcvwcgu`):** INTOCADO (Zero migrações remotas aplicadas)  
**Produção (`tzhtvtgzxlfdmeupcgpg`):** INTOCADA (100% preservada)  
**Mobile Android v10:** INTOCADO (Compatibilidade retroativa estrita)  
**Status:** CONCLUÍDO COM SUCESSO (100%)

---

## 1. DIAGNÓSTICO FINAL

O Meu Chamado possuía uma modelagem de Jornada com tabelas ricas (`journey_models`, `journey_milestones`, `person_journeys`, `person_journey_milestones`, `journey_events`), porém configurada originalmente para 10 etapas fixas, com constraints rígidas de unicidade que impediam o arquivamento lógico de etapas e o recálculo dinâmico sem risco de colisão de dados.

O **Pacote 75.73.2** estabeleceu com precisão a base técnica da Jornada Personalizável sem criar um sistema paralelo de jornadas e sem quebrar nenhum fluxo pré-existente:
1. **Reutilização Integral da Arquitetura:** As tabelas existentes foram preservadas em sua totalidade, adicionando apenas 5 colunas essenciais em `journey_milestones` (`is_archived`, `archived_at`, `is_custom`, `completion_type`, `estimated_days`).
2. **Desacoplamento e Soft Archive:** As restrições antigas de unicidade total em `(journey_model_id, internal_key)` e `(journey_model_id, position)` foram substituídas por **índices parciais de unicidade ativa** (`WHERE is_archived = false`), permitindo que marcos arquivados assumam `position = 0` sem colisão e sem apagar nenhum histórico de membros do passado.
3. **Atomicidade e Concorrência:** Todas as 6 operações de gerenciamento de etapas foram encapsuladas em procedures PostgreSQL atômicas operando com `FOR UPDATE` (Row Locks) e controle de versão no modelo (`version = version + 1`).
4. **Proteção Rigorosa do Teste de Dons (P0):** A descoberta de dons permanece protegida contra conclusões manuais e duplicações arbitrárias, mantendo vínculo exclusivo com a validação das 90 perguntas e 18 dons via `sync_spiritual_gifts_journey_milestone`.
5. **Fórmula Canônica de Progresso Individual:** Implementada a procedure oficial `recalculate_church_journeys_progress`, que calcula o percentual estritamente sobre as etapas obrigatórias ativas, tratando bordas de igrejas sem etapas configuradas (retornando `0.00%` sem divisão por zero e sem indicar falsos 100%).

---

## 2. MODELO DE DADOS ADOTADO

### 2.1 Tabela `public.journey_milestones` (Evolução)

| Coluna | Tipo | Modificador | Finalidade |
| :--- | :--- | :--- | :--- |
| `is_archived` | `BOOLEAN` | `NOT NULL DEFAULT false` | Arquivamento lógico (soft delete). Preserva o histórico de conclusões passadas. |
| `archived_at` | `TIMESTAMPTZ` | `NULL` | Carimbo de data/hora do arquivamento da etapa. |
| `is_custom` | `BOOLEAN` | `NOT NULL DEFAULT false` | Distingue marcos canônicos de marcos criados pelos pastores da igreja. |
| `completion_type` | `TEXT` | `NOT NULL DEFAULT 'manual'` | Validação: `'manual'`, `'spiritual_gifts_test'`, `'course_completion'`, `'event_attendance'`. |
| `estimated_days` | `INTEGER` | `NULL` | Validação: entre 1 e 3650 dias (prazo estimado pastoral). |

### 2.2 Índices Parciais e Constraints de Integridade

```sql
-- Constraint de posição flexibilizada para soft archive
ALTER TABLE public.journey_milestones ADD CONSTRAINT journey_milestones_position_check 
  CHECK (is_archived = true OR position > 0);

-- Unicidade de identificador estável apenas para etapas ativas
CREATE UNIQUE INDEX uq_journey_milestones_active_key 
ON public.journey_milestones (journey_model_id, internal_key) 
WHERE (is_archived = false);

-- Unicidade de posição sequencial apenas para etapas ativas
CREATE UNIQUE INDEX uq_journey_milestones_active_position 
ON public.journey_milestones (journey_model_id, position) 
WHERE (is_archived = false);

-- Índice de performance para listagem ordenada
CREATE INDEX idx_journey_milestones_model_pos 
ON public.journey_milestones (journey_model_id, position) 
WHERE (is_archived = false);
```

### 2.3 Tipos de Eventos de Auditoria (`public.journey_event_types`)

Foram catalogados 6 tipos de eventos oficiais de sistema (`church_id IS NULL`, `is_system = true`, `category = 'journey'`, `affects_journey = false`):
- `journey_milestone_created` ("Etapa Criada")
- `journey_milestone_updated` ("Etapa Atualizada")
- `journey_milestone_reordered` ("Etapas Reordenadas")
- `journey_milestone_archived` ("Etapa Arquivada")
- `journey_milestone_restored` ("Etapa Restaurada")
- `journey_template_applied` ("Template Aplicado")

---

## 3. PROCEDURES ATÔMICAS IMPLEMENTADAS

Todas as procedures operam como `SECURITY DEFINER`, utilizam `SET search_path = public, pg_temp;`, impõem validação de `auth.uid()` com código de erro `MC401`, realizam validação multi-tenant via `public.has_church_role` (`MC403`), executam com **Row Locks (`FOR UPDATE`)** e incrementam a versão do modelo (`journey_models.version`).

### 3.1 `create_church_journey_milestone`
- **Assinatura:** `(p_church_id UUID, p_display_name TEXT, p_description TEXT, p_is_required BOOLEAN, p_position INTEGER, p_internal_key TEXT, p_icon_name TEXT, p_color_hex TEXT, p_completion_type TEXT, p_estimated_days INTEGER) RETURNS JSONB`
- **Autorização:** `ARRAY['owner', 'administrator', 'pastor']`.
- **Comportamento:** Cria o marco na posição solicitada ou ao final (`max_pos + 1`). Se inserido no meio, desloca as posições subsequentes (`position = position + 1`). Trata slug de `internal_key`. Se o marco for obrigatório, aciona automaticamente o recálculo do progresso dos membros.

### 3.2 `update_church_journey_milestone`
- **Assinatura:** `(p_church_id UUID, p_milestone_id UUID, p_display_name TEXT, p_description TEXT, p_is_required BOOLEAN, p_icon_name TEXT, p_color_hex TEXT, p_estimated_days INTEGER) RETURNS JSONB`
- **Autorização:** `ARRAY['owner', 'administrator', 'pastor']`.
- **Comportamento:** Atualiza campos descritivos e visuais com `FOR UPDATE OF jm`. Se `is_required` for alterado, dispara o recálculo do progresso individual das pessoas ativas.

### 3.3 `reorder_church_journey_milestones`
- **Assinatura:** `(p_church_id UUID, p_model_id UUID, p_milestone_ids UUID[]) RETURNS JSONB`
- **Autorização:** `ARRAY['owner', 'administrator', 'pastor']`.
- **Comportamento:** Valida se a quantidade e a identidade de IDs conferem exatamente com as etapas ativas do modelo. Utiliza técnica de deslocamento temporário negativo (`position = -1 * (position + 1000)`) para evitar qualquer colisão transitória de unicidade durante a transação, reatribuindo as posições 1..N.

### 3.4 `archive_church_journey_milestone` (Soft Archive)
- **Assinatura:** `(p_church_id UUID, p_milestone_id UUID, p_reason TEXT) RETURNS JSONB`
- **Autorização:** `ARRAY['owner', 'administrator', 'pastor']`.
- **Comportamento:** Impede o arquivamento da última etapa restante da igreja. Define `is_archived = true`, `is_active = false`, `archived_at = now()`, `position = 0`. Recompacta as posições das etapas ativas restantes (1..N). **Não exclui registros históricos de `person_journey_milestones`**. Recalcula o progresso dos membros.

### 3.5 `restore_church_journey_milestone`
- **Assinatura:** `(p_church_id UUID, p_milestone_id UUID) RETURNS JSONB`
- **Autorização:** `ARRAY['owner', 'administrator', 'pastor']`.
- **Comportamento:** Reativa a etapa (`is_archived = false`, `archived_at = NULL`), posicionando-a ao final da trilha ativa (`max_pos + 1`). Recalcula progresso se for etapa obrigatória.

### 3.6 `apply_journey_model_template`
- **Assinatura:** `(p_church_id UUID, p_template_key TEXT) RETURNS JSONB`
- **Autorização:** Restrita a **`ARRAY['owner', 'administrator']`** (não permite pastores auxiliares nem líderes ministeriais).
- **Templates Suportados:** `'padrao_nacional'` (10 marcos), `'paz_church'` (9 marcos), `'quadrangular'` (9 marcos).
- **Proteção Histórica:** Não deleta dados. Executa soft archive seguro de todas as etapas ativas anteriores e insere as etapas do template selecionado, garantindo a integridade dos vínculos anteriores.

### 3.7 `recalculate_church_journeys_progress` (Auxiliar Canônica)
- **Assinatura:** `(p_church_id UUID, p_model_id UUID) RETURNS VOID`
- **Regra:**
  $$\text{Progresso} = \text{round}\left( \frac{\text{Marcos Obrigatórios Ativos Concluídos}}{\text{Total de Marcos Obrigatórios Ativos}} \times 100, 2 \right)$$
- **Borda de 0 Marcos Obrigatórios:** Define `progress_percent = 0.00` (estado não configurado), eliminando risco de divisão por zero e sem indicar falsos 100%.
- **Marcos Opcionais:** Não compõem o denominador; sua conclusão não altera o percentual oficial exigido.
- **Marcos Arquivados:** Deixam de compor o denominador ativo imediatamente.

---

## 4. PERMISSÕES E POLÍTICAS DE SEGURANÇA

- Privilégios `GRANT EXECUTE` concedidos estritamente a `authenticated` e `service_role`.
- Privilégios explicitamente revogados de `PUBLIC` e `anon`.
- Verificação programática no início de cada procedure utilizando `public.has_church_role` contra a tabela canônica `public.church_memberships`.
- Isolamento multi-tenant garantido: parâmetros `church_id` e chaves estrangeiras são validados contra o tenant da sessão.

---

## 5. MAPA DE ARQUIVOS

### Arquivos Novos Criados
1. `supabase/proposed_migrations/202611080001_configurable_church_journey_milestones.sql`: Migração SQL completa com schema, catalogação de eventos e 7 procedures.
2. `supabase/proposed_rpc/202611080001_configurable_church_journey_milestones.sql`: Cópia espelhada no catálogo de RPCs para paridade de auditoria.
3. `supabase/rollback/202611080001_configurable_church_journey_milestones_rollback.sql`: Script de rollback transacional reversível.
4. `src/types/journey.ts`: Contratos TypeScript formais para modelos, marcos, jornadas individuais e payloads de ações.
5. `src/app/admin/jornada/actions.ts`: Server Actions completas com validação de contexto, permissões RBAC, sanitização e revalidação de cache.
6. `src/app/admin/journey/actions.ts`: Re-export para suporte transparente a rotas em inglês/português.
7. `tests/fase75-73-journey-customization.test.ts`: Suíte de 15 testes automatizados cobrindo migração, segurança, algoritmos e rollback.

### Arquivos Alterados
- Nenhum arquivo pré-existente foi modificado ou sobrescrito. Preservação de 100% dos trabalhos anteriores.

### Arquivos Removidos
- Nenhum.

---

## 6. TESTES EXECUTADOS E RESULTADOS

```bash
npx tsx --test tests/fase75-22-sql-preflight-security-validation.test.ts tests/journey-consistency.test.ts tests/fase75-73-journey-customization.test.ts
```

**Resultado:**
- `PACOTE 75.22` (Preflight de Segurança e Dons): **5/5 aprovados**
- `PACOTE 75.73.2` (Fundação da Jornada Personalizável): **15/15 aprovados**
- `Testes de Consistência de Jornada e Isolamento Multi-tenant`: **11/11 aprovados**
- **Total: 31 testes executados, 31 aprovados (0 falhas). Duração: 6.5s.**

**Validação TypeScript:**
- `npx tsc --noEmit`: **0 erros encontrados.**

### Testes Não Executados (Justificativa)
- Execução direta de migrations no banco de dados remoto Staging/Produção (estritamente vedado pelas diretrizes do pacote).

---

## 7. ANÁLISE DE IMPACTO POR MÓDULO

1. **Perfil 360° / Jornada Individual:** O schema agora suporta etapas dinâmicas; a interface Web continuará consumindo marcos ordenados sem quebrar o fluxo de exibição.
2. **Central Pastoral:** Os filtros de membros passam a se basear no conjunto dinâmico de etapas configuradas pela liderança.
3. **Pequenos Grupos (Lifes):** A exibição de progresso espiritual dos membros nos cartões de Life refletirá a fórmula oficial recalculada.
4. **Ministérios e Voluntariado:** Líderes poderão selecionar qualquer marco ativo como pré-requisito de serviço.
5. **Teste de Dons:** 100% blindado contra avanço manual; conclusão vinculada exclusivamente a `sync_spiritual_gifts_journey_milestone`.
6. **Aplicativo Mobile Android v10:** Como as colunas preexistentes de `journey_milestones` (`id`, `internal_key`, `display_name`, `position`, `icon_name`, `color_hex`) foram preservadas, o app móvel atual continua funcionando sem alterações.

---

## 8. RISCOS E MITIGAÇÕES

| Risco Identificado | Severidade | Mitigação Implementada |
| :--- | :---: | :--- |
| **Colisão de posição ordinal em soft archive** | Alta | Substituição de constraints estáticas por índices parciais ativos (`WHERE is_archived = false`) e atribuição de `position = 0` para arquivados. |
| **Tentativa de avanço manual indevido de Dons** | Crítica | Trava explícita no servidor (`MC400`) impedindo conclusão manual de etapas com `completion_type = 'spiritual_gifts_test'`. |
| **Substituição destrutiva ao aplicar templates** | Alta | A procedure `apply_journey_model_template` executa soft archive em vez de `DELETE`, preservando todo o histórico de membros. |
| **Acesso indevido por líderes ministeriais** | Média | Restrição RBAC rigorosa exigindo `owner`, `administrator` ou `pastor` nas RPCs de configuração. |

---

## 9. GUIA OPERACIONAL (APLICAÇÃO, VALIDAÇÃO E ROLLBACK)

### Como Aplicar (Quando Autorizado pela Engenharia)
```bash
# Executar a migração no Supabase local ou staging via CLI
npx supabase db execute --file supabase/proposed_migrations/202611080001_configurable_church_journey_milestones.sql
```

### Como Validar
```bash
# Executar a suíte de testes de integridade da jornada
npx tsx --test tests/fase75-73-journey-customization.test.ts
```

### Como Desfazer (Rollback Seguro)
```bash
# Reversão atômica sem deleção de registros de pessoas
npx supabase db execute --file supabase/rollback/202611080001_configurable_church_journey_milestones_rollback.sql
```

---

## 10. PARECER TÉCNICO PARA A PRÓXIMA ETAPA (PACOTE 75.73.3)

A fundação técnica, o schema PostgreSQL, as procedures atômicas, os contratos TypeScript e as Server Actions estão **completos, testados e aprovados localmente**.

O projeto está pronto para a etapa seguinte: **construção da interface visual administrativa da Jornada (`/admin/jornada`)** com listagem das etapas da igreja, modais de criação/edição, controles de reordenação visual e acionamento seguro de arquivamento.
