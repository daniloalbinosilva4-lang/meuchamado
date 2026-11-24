# MEU CHAMADO — PACOTE 75.73.4
## INTEGRAÇÃO DA JORNADA PERSONALIZÁVEL AO PERFIL 360°, PASTOREIO E DASHBOARD

**Data de Execução:** 08 de Novembro de 2026  
**Ambiente de Execução:** Local (Windows 11 / Node v26.13.0 / Next.js 16.2.10 Turbopack)  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch Ativa:** `fase2j-validada`  
**Referência de Banco:** Supabase Staging `shdtswqrwrqyzrcvwcgu` (Modo Estrito: Read-Only / Zero Escrita / Zero Migração Remota)  
**Produção:** `tzhtvtgzxlfdmeupcgpg` (100% Intocada e Preservada)  
**Status da Homologação:** ✅ **100% APROVADO LOCALMENTE (BUILD + 66 TESTES COM SUCESSO)**

---

## 1. RESUMO EXECUTIVO E MISSÃO

O **Pacote 75.73.4** realizou a integração completa e canônica da leitura das etapas personalizáveis da Jornada Ministerial nos módulos de apresentação, cuidado e análise da plataforma Meu Chamado:
1. **Perfil 360° da Pessoa (`/pessoas/[id]`):** Renderização dinâmica dos marcos configurados no modelo padrão da igreja ativa, suporte aos ícones pastorais via `JourneyIcon`, badges semânticas para etapas *Opcionais*, etapas *Históricas/Arquivadas* e marco protegido *Teste de Dons (90 perguntas)*, exibição precisa do progresso individual e histórico sem perda de eventos.
2. **Central Pastoral (`/central-pastoral`):** Filtros e listagens parametrizados estritamente pelo modelo de jornada da igreja ativa (`context.churchId`), eliminando vazamentos cross-tenant e mapeando inclusive marcos arquivados para não gerar "Não definido" para membros em etapas históricas.
3. **Dashboard Administrativo (`/painel`):** Indicador de maturidade ministerial agregado com denominador consistente e blindagem estrita contra divisão por zero (retorna `0,00%` e *"Jornada não configurada"* quando a igreja não possui etapas obrigatórias cadastradas), sem penalização por etapas opcionais.
4. **Próximos Passos (`/pessoas/[id]/proximo-passo` e `/pessoas`):** Vinculação dos templates contextuais aos marcos ativos da congregação, sem criação de passos órfãos.
5. **Proteção P0 do Teste de Dons:** Blindagem multicamada (UI, Server Actions e APIs REST) contra o início ou conclusão manual do marco `spiritual_gifts_test` / `descobrir_dons`. O avanço é exclusivo do teste oficial de 90 perguntas e 18 dons.
6. **Resiliência e Compatibilidade Reversa:** Fallback gracioso caso a migração `202611080001_configurable_church_journey_milestones.sql` ainda não tenha sido aplicada no banco remoto, operando de forma transparente com as colunas legadas sem mascarar falhas de rede ou de autorização.

---

## 2. DIAGNÓSTICO DAS DEPENDÊNCIAS FIXAS

Antes da intervenção, foi realizada uma auditoria minuciosa em todos os pontos do código que consumiam `journey_milestones`:
- **Perfil 360°:** Consultava diretamente `journey_milestones` com colunas fixas sem suporte a `is_archived`, `is_custom` e `completion_type`. Conclusões de marcos que fossem arquivados pela igreja seriam omitidas da visualização do membro.
- **Central Pastoral:** Realizava consulta global em `journey_milestones` com `.eq("is_active", true)` sem filtrar por `journey_model_id` da congregação ativa, gerando risco de colisão e mistura de etapas entre igrejas em bases compartilhadas.
- **Dashboard:** Não exibia indicador agregado de maturidade ministerial da igreja ativa e carecia de fórmula canônica de proteção contra divisão por zero para congregações recém-criadas sem etapas configuradas.
- **APIs de Etapas (`complete` e `start`):** O bloqueio do Teste de Dons verificava apenas `internal_key === 'spiritual_gifts_test' || internal_key === 'spiritual_gifts'`, não cobrindo chaves customizadas com `completion_type === 'spiritual_gifts_test'` ou `descobrir_dons`.

---

## 3. SERVIÇO CANÔNICO DE LEITURA

Foi criado o módulo central `src/lib/journey/church-journey-service.ts`, responsável por todas as consultas e cálculos de jornada da plataforma:

### Funções Exportadas:
1. `getChurchActiveJourneyModel(supabase, churchId)`:
   - Consulta o modelo de jornada ativo padrão (`is_default = true`, `status = 'active'`) isolado por `church_id`.
   - Possui fallback seguro para qualquer modelo ativo caso `is_default` não esteja marcado.
2. `getChurchJourneyMilestones(supabase, churchId, options)`:
   - Consulta os marcos do modelo da igreja ordenados por `position asc`.
   - **Tentativa 1 (Schema Moderno):** Consulta colunas completas (`id, journey_model_id, internal_key, display_name, description, position, icon_name, color_hex, is_required, is_active, is_archived, is_custom, completion_type, estimated_days, archived_at, created_at, updated_at`).
   - **Tentativa 2 (Fallback Gracioso):** Caso ocorra erro de coluna inexistente (código PostgreSQL `42703`), reexecuta a consulta apenas com as colunas legadas e mapeia os campos novos para padrões seguros (`is_archived: false`, `is_required: true`, `completion_type: manual | spiritual_gifts_test`).
   - **Proteção:** Erros de autorização (`42501`) ou conexão NÃO são mascarados.
3. `getPersonJourneyWithMilestones(supabase, churchId, personId)`:
   - Obtém a jornada da pessoa em `person_journeys`.
   - Carrega as etapas do modelo e os registros em `person_journey_milestones`.
   - **Preservação Histórica:** Se a pessoa completou no passado um marco que foi posteriormente arquivado pelo administrador, esse marco é inserido na lista com a propriedade `isArchived: true` e renderizado com a badge `[Histórico]`, preservando 100% das datas e conclusões.
   - Aplica a projeção canônica do Batismo (`projectBaptismMilestone`) para modelos legados pré-batismo.
   - Retorna objeto `PersonJourneyDetail` contendo etapas, marco atual, progresso percentual, data formatada e status de configuração.
4. `calculateJourneyProgress(milestones, completedMilestoneIds)`:
   - Fórmula oficial:
     $$\text{progresso} = \text{round}\left(\frac{\text{completed\_required}}{\text{total\_required}} \times 100, 2\right)$$
   - Se $\text{total\_required} = 0$, retorna `0.00%` e `isConfigured: false` sem divisão por zero.
   - Etapas opcionais (`is_required === false`) não entram no denominador e sua conclusão não reduz nem penaliza o progresso obrigatório.
5. `calculateChurchDashboardJourneyMetrics(journeys, requiredMilestonesCount)`:
   - Calcula métricas agregadas da congregação ativa para o Dashboard: total de jornadas, jornadas ativas, jornadas concluídas e média de maturidade.
6. `isSpiritualGiftsMilestone(milestone)`:
   - Centraliza a regra de proteção P0 de Dons para qualquer etapa onde `internal_key` seja `spiritual_gifts_test`, `spiritual_gifts`, `descobrir_dons` ou onde `completion_type === 'spiritual_gifts_test'`.

---

## 4. MODIFICAÇÕES NOS MÓDULOS

### 4.1 Perfil 360° (`src/app/pessoas/[id]/page.tsx` e `MilestoneActionButtons.tsx`)
- Integração de `getPersonJourneyWithMilestones` substituindo as consultas dispersas.
- Renderização visual rica via `JourneyIcon`:
  - Ícone dinâmico baseado em `stage.iconName` ou fallback temático pastoral.
  - Badge `Histórico` (fundo âmbar) para etapas arquivadas concluídas no passado.
  - Badge `Opcional` (fundo dourado suave) para etapas não obrigatórias.
  - Badge `Dons` com ícone de cadeado (`Lock`) para o Teste de Dons.
- No componente `MilestoneActionButtons`:
  - Recebe `completionType` e `isArchived`.
  - Exibe aviso `"Via Teste Oficial"` para qualquer marco de dons e desativa botões de avanço manual.
  - Oculta botões de início/conclusão para etapas arquivadas.
- No card de maturidade:
  - Se a igreja não tiver etapas cadastradas, exibe `0,00% (Jornada não configurada)` com mensagem explicativa.

### 4.2 Central Pastoral (`src/app/central-pastoral/page.tsx`)
- Substituição da busca aberta de `journey_milestones` pela chamada `getChurchJourneyMilestones(supabase, context.churchId, { includeArchived: true })`.
- O filtro de etapas na barra superior exibe exclusivamente os marcos ativos configurados na igreja.
- O mapeador `milestoneById` inclui também marcos arquivados para garantir que pessoas cujo `current_milestone_id` aponte para um marco antigo tenham seu nome exibido com integridade.

### 4.3 Dashboard Administrativo (`src/app/painel/page.tsx`)
- Inclusão do cálculo de maturidade média da igreja via `calculateChurchDashboardJourneyMetrics`.
- Card **Jornadas**:
  - Exibe o número de jornadas ativas.
  - Exibe subtítulo com a média percentual de maturidade da igreja (`XX,XX% maturidade média`) ou `"Jornada não configurada"` caso não existam marcos obrigatórios ativos.
  - Zero risco de divisão por zero ou exibição de `NaN`.

### 4.4 Próximos Passos (`src/app/pessoas/[id]/proximo-passo/page.tsx` e `src/app/pessoas/page.tsx`)
- Consultas parametrizadas com `getChurchJourneyMilestones` garantindo isolamento estrito por `context.churchId` e desconsiderando etapas arquivadas.

### 4.5 APIs de Ciclo de Vida (`/api/journey/milestones/complete` e `/api/journey/milestones/start`)
- Consulta resiliente do marco alvo (`select("internal_key, completion_type")` com fallback para `select("internal_key")` caso a coluna não exista).
- Bloqueio estrito no servidor (HTTP 400) para qualquer tentativa de avanço manual do marco de dons, seja via `internal_key` ou `completion_type === 'spiritual_gifts_test'`.

---

## 5. MAPA DE ARQUIVOS

### Arquivos Novos:
1. `src/lib/journey/church-journey-service.ts` — Serviço canônico de leitura, resiliência e cálculo de maturidade da jornada.
2. `tests/fase75-74-journey-integration.test.ts` — Suíte de testes automatizados com cobertura dos 20 cenários da especificação.

### Arquivos Modificados:
1. `src/app/pessoas/[id]/page.tsx` — Integração do Perfil 360° à jornada dinâmica, badges e ícones.
2. `src/app/pessoas/[id]/MilestoneActionButtons.tsx` — Suporte a `completionType`, `isArchived` e blindagem P0.
3. `src/app/central-pastoral/page.tsx` — Filtros e títulos de marcos isolados por igreja.
4. `src/app/painel/page.tsx` — Indicador seguro de maturidade ministerial no Dashboard.
5. `src/app/pessoas/[id]/proximo-passo/page.tsx` — Vínculo contextual de próximos passos com marcos dinâmicos.
6. `src/app/pessoas/page.tsx` — Mapeamento de marcos da congregação ativa na tabela de pessoas.
7. `src/app/api/journey/milestones/complete/route.ts` — Proteção P0 no servidor para `completion_type`.
8. `src/app/api/journey/milestones/start/route.ts` — Proteção P0 no servidor para início manual de dons.

### Arquivos Excluídos:
- Nenhum arquivo foi excluído.

---

## 6. RESULTADOS DOS TESTES AUTOMATIZADOS

### Suíte 1: `tests/fase75-74-journey-integration.test.ts` (20 Cenários Oficiais)
```
▶ PACOTE 75.73.4 — Integração da Jornada Personalizável ao Perfil 360°, Pastoreio e Dashboard
  ✔ 1. Igreja com dez marcos existentes
  ✔ 2. Igreja com etapas personalizadas (12 marcos)
  ✔ 3. Igreja sem etapas configuradas (0 marcos — sem divisão por zero)
  ✔ 4. Etapas obrigatórias determinam o denominador de maturidade
  ✔ 5. Conclusão de etapa opcional não distorce o percentual
  ✔ 6. Etapas arquivadas são excluídas do denominador ativo
  ✔ 7. Mudança de ordem preserva status e IDs dos marcos
  ✔ 8. Mudança de nome é refletida na interface dinamicamente
  ✔ 9. Histórico preserva conclusões mesmo de etapas arquivadas
  ✔ 10. Cálculo de progresso individual é rigoroso e formatado
  ✔ 11. Métricas do Dashboard têm denominadores consistentes e sem NaN
  ✔ 12. Central Pastoral consome marcos do modelo ativo da congregação
  ✔ 13. Próximos Passos respeita os marcos dinâmicos da igreja ativa
  ✔ 14. Regra P0: Teste de Dons protegido contra início e conclusão manual
  ✔ 15. Isolamento Multi-Tenant: church_id vazio ou divergente retorna vazio
  ✔ 16. Usuário sem autorização é bloqueado no Perfil e na Central
  ✔ 17. Compatibilidade com dados legados (fallback gracioso)
  ✔ 18. Erros reais de permissão ou rede NÃO são mascarados
  ✔ 19. Resiliência transparente à ausência da migração remota 202611080001
  ✔ 20. Contratos Web e Mobile preservam campos fundamentais
✔ 21 subtestes executados — 21 aprovados (0 falhas)
```

### Suíte 2: Regressão Completa de Jornada
- `tests/fase75-73-journey-editor.test.ts`: **14 testes aprovados**.
- `tests/fase75-73-journey-customization.test.ts`: **14 testes aprovados**.
- `tests/journey-timeline.test.ts`: **5 testes aprovados**.
- `tests/fase75-16-journey-nextsteps-gifts-integration.test.ts`: **7 testes aprovados**.
- `tests/fase75-52-journey-web-timeline.test.ts`: **3 testes aprovados**.
- **Total Acumulado de Testes de Jornada:** **64 testes executados e 64 aprovados (100% de sucesso)**.

### Suíte 3: Compilação TypeScript e Build de Produção
- `tsc --noEmit`: Executado com sucesso, **0 erros de tipagem**.
- `next build`: Executado com sucesso via Turbopack em 22.7s.
  - Todas as 68 rotas estáticas e dinâmicas compiladas e otimizadas.
  - `/pessoas/[id]`, `/central-pastoral`, `/painel` e `/admin/jornada` validadas como Dynamic SSR.

---

## 7. IMPACTOS MULTIPLATAFORMA (WEB, ANDROID E IOS)

1. **Web Platform:** Totalmente atualizada para refletir as etapas configuradas, com interface enriquecida, badges e ícones pastorais.
2. **Android App (v10):**
   - 100% preservado e não recompilado.
   - O aplicativo consome os endpoints `/api/journey/*` e `/api/pessoas/[id]`. Como os contratos de resposta preservaram integralmente campos como `personJourneyId`, `milestoneId`, `internalKey`, `status` e `progressPercent`, não há nenhuma regressão para clientes móveis.
3. **iOS:** Preparado para consumir os mesmos contratos canônicos quando o app for desenvolvido.

---

## 8. PLANO DE ATIVAÇÃO EM STAGING

Quando o proprietário aprovar a publicação remota:
1. **Fase 1 (DBA / Supabase Staging):**
   - Executar a migração `supabase/proposed_migrations/202611080001_configurable_church_journey_milestones.sql`.
   - Verificar permissões EXECUTE e índices parciais ativos.
2. **Fase 2 (Vercel Web Staging):**
   - Realizar commit e deploy na branch de staging.
   - Testar no navegador:
     - Criação de nova etapa personalizada em `/admin/jornada`.
     - Visualização imediata da nova etapa no Perfil 360° de um membro em `/pessoas/[id]`.
     - Filtro pela nova etapa na Central Pastoral em `/central-pastoral`.
     - Indicador de maturidade média no Dashboard em `/painel`.

---

## 9. COMO DESFAZER AS ALTERAÇÕES (ROLLBACK LOCAL)

Como nenhuma alteração remota foi executada, o rollback local pode ser realizado a qualquer momento via Git:
```powershell
git checkout -- src/app/pessoas/[id]/page.tsx src/app/pessoas/[id]/MilestoneActionButtons.tsx src/app/central-pastoral/page.tsx src/app/painel/page.tsx src/app/pessoas/[id]/proximo-passo/page.tsx src/app/pessoas/page.tsx src/app/api/journey/milestones/complete/route.ts src/app/api/journey/milestones/start/route.ts
Remove-Item -Recurse -Force src/lib/journey
Remove-Item -Force tests/fase75-74-journey-integration.test.ts
```
