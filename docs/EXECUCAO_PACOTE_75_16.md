# DOCUMENTO DE EXECUÇÃO TÉCNICA — PACOTE 75.16
## INTEGRAÇÃO REAL ENTRE JORNADA MINISTERIAL, PRÓXIMOS PASSOS E TESTE DE DONS

**Data de Execução:** 26/10/2026  
**Repositório Alvo:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch de Trabalho:** `fase2j-validada` (HEAD: `2319b98`)  
**Status da Entrega:** `APTO LOCALMENTE`  
**Ambientes Alvo:**
- Supabase Staging: `shdtswqrwrqyzrcvwcgu`
- Supabase Produção: `tzhtvtgzxlfdmeupcgpg` (Isolado e Intocado)
- Igreja Homologada: `91b66075-0300-461f-a731-4f2f337f8332` (Teste Church)

---

### 1. RESUMO EXECUTIVO E PRECHECK DO AMBIENTE
A missão autônoma local do Pacote 75.16 teve como objetivo resolver em nível arquitetural e de código as quebras de integração identificadas durante a homologação física do APK Android v7 no Meu Chamado.

**Precheck de Conformidade:**
- **Host / Diretório:** `C:\Projetos\Meu-Chamado-Codex` confirmado.
- **Isolamento de Projetos:** Escopo estrito e exclusivo do *Meu Chamado*. *SalãoHub* e *MeuChamadoQuiz* não foram acessados ou modificados.
- **Contenção Operacional:** Nenhuma operação remota (deploy Vercel, migração em Staging/Produção, compilação remota EAS, `git commit` ou `git push`) foi disparada, conforme instrução explícita do proprietário.

---

### 2. DIAGNÓSTICO DA CAUSA-RAIZ DOS 9 PROBLEMAS DA HOMOLOGAÇÃO FÍSICA V7

| # | Problema Observado | Causa-Raiz Técnica Diagnosticada | Correção Aplicada |
|---|-------------------|----------------------------------|-------------------|
| **1** | Falta da opção "Serviço" na lista de Próximos Passos | O catálogo `STANDARD_NEXT_STEP_OPTIONS` continha apenas 8 itens básicos e omitia modelos explícitos para o marco `servico`. | Inclusão de 2 modelos canônicos para serviço: `join_ministry` ("Inserir em Ministério de Serviço") e `ministry_initial_followup` ("Acompanhamento Inicial no Ministério"). |
| **2** | Lista continua oferecendo atividades de marcos já concluídos | O seletor de modelos pastorais exibia a lista estática sem cruzar com os marcos concluídos na jornada da pessoa (`milestones.status === 'completed'`). | Implementação de `getEligibleNextStepOptions` (Mobile) e `getEligibleNextStepTemplates` (Web), filtrando proativamente marcos concluídos (Regra A). |
| **3** | Botão "Concluir etapa" pisca mas não produz conclusão visível | **Tripla causa-raiz:** 1) A RPC `complete_journey_milestone` no Staging não possuía `GRANT EXECUTE` para a role `authenticated`; 2) O handler mobile buscava apenas `'permissão'` em minúsculas (em inglês vinha `'permission denied'`), caindo em fallback; 3) O fallback violava a constraint `person_journeys_status_check` ao tentar gravar `status: 'in_progress'` em `person_journeys` (a tabela exige `'active'`); 4) A mensagem de erro ficava no banner no topo da tela, fora da viewport do usuário ao rolar a página. | 1) Regex case-insensitive `/permission\|permissão\|unauthorized\|42501/i`; 2) Correção do status para `'active'`; 3) Exibição de feedback inline (`milestoneActionError`) logo abaixo dos botões do marco. |
| **4** | Botão "Iniciar etapa" sem efeito funcional | Mesma falha de permissão da RPC `start_journey_milestone` e tentativa de atualização de `person_journeys.status = 'in_progress'`. | Ajuste do serviço para `status: 'active'`, tratamento robusto de erros e feedback de erro diretamente sob a etapa. |
| **5** | Vários Próximos Passos criados sem mudança na Jornada | Próximos passos pastorais e marcos da jornada possuíam ciclos desacoplados; a RPC anterior bloqueava a conclusão da etapa se houvesse *qualquer* ação aberta no banco para a pessoa, em vez de avaliar apenas ações daquele marco. | Mapeamento explícito de `relatedMilestoneKey` e vinculação de `milestone_id` nas ações pastorais; a conclusão da etapa só é impedida se houver ação aberta específica daquela etapa. |
| **6** | Teste de Dons concluído mas Descoberta do Chamado continua pendente | No modelo anterior de 9 etapas, o marco era denominado "Descoberta do Chamado", enquanto o Teste de Dons era tratado como questionário solto. Pela **Regra E**, o teste é um processo técnico/individual, enquanto Descoberta do Chamado é um processo relacional/pastoral. | Criação do modelo de 10 etapas separando `spiritual_gifts_test` (Posição 6) de `calling_discovery` (Posição 7). |
| **7** | Menu de ações não acompanha o estágio real da pessoa | A tela `ActionsScreen` recebia uma lista estática e desconhecia o estado da jornada da pessoa pré-selecionada pelo Perfil 360°. | `ActionsScreen` agora recebe a `journey` e, dinamicamente, busca a jornada ativa da pessoa caso o líder altere o selecionado, reordenando as ações com prioridade para a etapa em andamento. |
| **8** | Liderança e Multiplicação precisam de várias atividades no mesmo marco | Os templates tinham granularidade de 1 ação por marco, insuficiente para etapas maduras. | Desdobramento em múltiplos modelos: `leadership_training` e `leadership_practice` para Liderança; `multiplication_prep` e `multiplication_realized` para Multiplicação. |
| **9** | Estados da Jornada insuficientemente relacionados às ações pastorais | Ações genéricas (ex.: ligação de rotina) concorriam com ações de marcos. | Categorização clara via `categoryLabel`: ações gerais (`pastoral_contact`, `pastoral_counseling`, `custom_action`) operam de forma independente sem alterar etapas. |

---

### 3. DECISÕES ARQUITETURAIS E REGRAS DE NEGÓCIO OBRIGATÓRIAS
- **REGRA A (Marcos Concluídos):** Uma etapa com `status = 'completed'` tem seus modelos pastorais automáticos removidos da lista de próximos passos (impedindo repetições indevidas). Seu histórico e selo "Concluído" (alinhado à direita com data) permanecem imutáveis.
- **REGRA B (Marcos Pendentes):** Exibe botão "Iniciar etapa". Ao clicar, dispara `journeyService.startMilestone`, garantindo transição para `in_progress`, registro na timeline e exibição imediata de erros caso ocorram.
- **REGRA C (Marcos em Andamento):** Exibe botão "Concluir etapa". A conclusão exige que não haja ações abertas pendentes *específicas* daquela etapa e recalcula o progresso proporcional.
- **REGRA D (Próximos Passos):** Ações com `relatedMilestoneKey` servem como suporte e critério da etapa. Ações gerais de pastoreio cuidam da pessoa sem manipular o ciclo da jornada ministerial.
- **REGRA E (Dons vs Chamado):** Concluir as 90 perguntas do Teste de Dons conclui a etapa técnica de dons (`spiritual_gifts_test`), mas NÃO encerra a etapa de "Descoberta do Chamado", que demanda avaliação pastoral e alinhamento vocacional.

---

### 4. MAPEAMENTO DE ESQUEMA, RPCS E PAYLOADS
1. **Constraint `person_journeys_status_check`:**
   `CHECK (status = ANY (ARRAY['not_started', 'active', 'paused', 'completed', 'cancelled', 'archived']))`.
   - Ajustado código TypeScript e RPCs para gravar estritamente `'active'` na jornada (e `'in_progress'` exclusivamente em `person_journey_milestones`).
2. **RPCs Atualizadas (`supabase/proposed_rpc/202610220001_journey_lifecycle_and_independent_milestones.sql`):**
   - `start_journey_milestone(target_person_journey_id, target_milestone_id)`: Atribui `current_milestone_id`, atualiza `status = 'active'`, cria/atualiza `person_journey_milestones` com `status = 'in_progress'`.
   - `complete_journey_milestone(target_person_journey_id, target_milestone_id)`: Valida ausência de ações abertas para aquele marco específico, conclui o marco, recalcula percentual rigoroso e adiciona evento à timeline.
   - Adicionada permissão explícita: `GRANT EXECUTE ON FUNCTION ... TO authenticated;`.

---

### 5. SINCRONIZAÇÃO E INTEGRIDADE DA JORNADA (MOBILE & WEB)
- **Mobile (`apps/mobile/src/services/journeyService.ts`):** Mapeamento canônico expandido com suporte nativo a 6, 9 e 10 etapas; tratamento de exceções de permissão em inglês e português; fallback resiliente respeitando as constraints do PostgreSQL.
- **Mobile UI (`apps/mobile/src/screens/leader/PersonDetailScreen.tsx`):**
  - Alinhamento visual dos estados concluídos à direita com badge e data.
  - Renderização de mensagem de erro inline `milestoneActionError` posicionada exatamente no bloco da etapa clicada, garantindo visibilidade imediata mesmo após rolagem da tela.
- **Web (`src/app/pessoas/[id]/page.tsx` & `MilestoneActionButtons.tsx`):** Paridade total de ciclo de vida e renderização de feedback.

---

### 6. LISTA SUSPENSA E MODELOS PASTORAIS DE PRÓXIMOS PASSOS
- **Componente (`apps/mobile/src/screens/leader/ActionsScreen.tsx`):**
  - Lista suspensa compacta nativa e acessível (`accessibilityRole="combobox"`).
  - Filtragem dinâmica via `safeUseMemo` baseada na jornada da pessoa selecionada.
  - Exibição de `categoryLabel` amigável (ex.: "Serviço Ministerial", "Formação de Liderança", "Multiplicação de Discípulos").
  - Opção "Outro (personalizado)" mantida ao final com campo de título dinâmico.

---

### 7. SEPARAÇÃO ENTRE TESTE DE DONS E DESCOBERTA DO CHAMADO
- Código canônico adicionado: `'teste_dons'` (`spiritual_gifts_test`).
- Na matriz de 10 etapas:
  - Etapa 6: Teste de Dons (técnica / plataforma).
  - Etapa 7: Descoberta do Chamado (pastoral / relacional).
- Ao salvar as 90 respostas, apenas a etapa 6 é marcada como concluída; a etapa 7 aguarda reunião pastoral e elaboração do plano ministerial.

---

### 8. PROPOSTA DE MIGRAÇÃO ATÔMICA E ROLLBACK
- **Arquivo de Migração Proposta:**
  [`supabase/proposed_migrations/202610260001_upgrade_teste_church_journey_to_10_milestones.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_migrations/202610260001_upgrade_teste_church_journey_to_10_milestones.sql)
  - Execução transacional (`BEGIN ... COMMIT`).
  - Escopo restrito: Igreja `91b66075-0300-461f-a731-4f2f337f8332` (Teste Church).
  - Preservação integral de chaves primárias e histórico.
  - Reposicionamento seguro com offset `+100` para evitar colisões de unicidade.
  - Inserção idempotente de `spiritual_gifts_test` na posição 6.
  - Recálculo proporcional do percentual de progresso (base 10 etapas).
- **Arquivo de Rollback:**
  [`supabase/rollback/202610260001_upgrade_teste_church_journey_to_10_milestones_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202610260001_upgrade_teste_church_journey_to_10_milestones_rollback.sql)
  - Desativa o marco de dons e restaura a numeração das 9 etapas clássicas sem perda de registros.

---

### 9. TRATAMENTO DE ERROS, RBAC E FEEDBACK VISUAL
- Verificação estrita de papéis pastorais (`owner`, `administrator`, `pastor`, `leader`, `cell_leader`, `discipler`). Membros comuns são bloqueados tanto no cliente quanto na RPC.
- Tratamento explícito para sessão expirada (JWT / 401).
- Feedback inline sob a linha da etapa elimina falhas silenciosas percebidas pelo usuário quando a tela está rolada.

---

### 10. PRESERVAÇÃO DE HISTÓRICO E DADOS EXISTENTES
- Nenhuma etapa existente de Leonardo ou outros membros foi excluída ou resetada.
- As datas `completed_at`, autoria e registros da tabela `journey_events` permanecem intactos.

---

### 11. MATRIZ DE TESTES AUTOMATIZADOS (22 CENÁRIOS DE INTEGRAÇÃO REAL)
Suíte criada em [`apps/mobile/tests/fase75-16-journey-integration.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/tests/fase75-16-journey-integration.test.ts):
1. **Cenário 1:** Pessoa com marco concluído não recebe opções daquele marco em Próximos Passos (Regra A) — **APROVADO**
2. **Cenário 2:** Pessoa com marco pendente exibe ação correspondente e botão Iniciar etapa (Regra B) — **APROVADO**
3. **Cenário 3:** Pessoa com marco em andamento prioriza ação no topo e permite concluir etapa (Regra C) — **APROVADO**
4. **Cenário 4:** Pessoa com Teste de Dons concluído mantém Descoberta do Chamado pendente (Regra E) — **APROVADO**
5. **Cenário 5:** Pessoa sem Teste de Dons concluído oferece realizar o teste nos próximos passos — **APROVADO**
6. **Cenário 6:** Líder autorizado pode iniciar e concluir etapas via RBAC — **APROVADO**
7. **Cenário 7:** Membro comum sem privilégios pastorais é bloqueado com mensagem clara (RBAC) — **APROVADO**
8. **Cenário 8:** Isolamento cross-tenant impede consulta e alteração entre igrejas distintas — **APROVADO**
9. **Cenário 9:** Próximo passo vinculado a marco específico mapeia relatedMilestoneKey e categoryLabel — **APROVADO**
10. **Cenário 10:** Ação pastoral genérica não possui marco vinculado e não altera etapas da jornada — **APROVADO**
11. **Cenário 11:** Marcos maduros (Liderança e Multiplicação) comportam múltiplas subatividades — **APROVADO**
12. **Cenário 12:** Conclusão de Próximo Passo individual não encerra prematuramente a etapa da jornada — **APROVADO**
13. **Cenário 13:** Iniciar etapa define status como in_progress e atualiza estado da jornada — **APROVADO**
14. **Cenário 14:** Concluir etapa marca status como completed e preserva data de conclusão — **APROVADO**
15. **Cenário 15:** Atualização rigorosa do percentual de progresso — **APROVADO**
16. **Cenário 16:** Histórico e datas de conclusão são estritamente preservados — **APROVADO**
17. **Cenário 17:** Requisições idempotentes repetidas não provocam erros nem duplicações — **APROVADO**
18. **Cenário 18:** Sessão expirada ou não autenticada rejeita com instrução clara — **APROVADO**
19. **Cenário 19:** Compatibilidade com modelo clássico de 6 etapas — **APROVADO**
20. **Cenário 20:** Compatibilidade com modelo de 9 etapas (Teste Church staging) — **APROVADO**
21. **Cenário 21:** Compatibilidade com modelo expandido de 10 etapas (Teste de Dons + Descoberta) — **APROVADO**
22. **Cenário 22:** Igreja com modelo customizado e pesos não canônicos opera normalmente — **APROVADO**

---

### 12. STATUS DE CONFORMIDADE DO REPOSITÓRIO
- **Suíte de Testes Mobile (`npm run test:mobile`):** 119 testes executados / **119 aprovados** (0 falhas).
- **Suíte de Testes Web (`npm run test:unit`):** 461 testes executados / **461 aprovados** (0 falhas).
- **Total Geral de Testes:** **580 testes automatizados aprovados**.
- **Root TypeScript Check (`npx tsc --noEmit`):** **Zero erros**.
- **Mobile TypeScript Check (`npm run typecheck` em `apps/mobile`):** **Zero erros**.
- **Expo Doctor (`npm run doctor` em `apps/mobile`):** **21/21 verificações aprovadas** sem inconformidades.

---

### 13. CLASSIFICAÇÃO TÉCNICA FINAL
**Classificação:** `APTO LOCALMENTE`

Todos os problemas apontados na homologação física v7 foram diagnosticados na causa-raiz, corrigidos no código e validados por suítes completas de testes automatizados locais.

---

### 14. PRÓXIMOS PASSOS RECOMENDADOS PARA HOMOLOGAÇÃO SUPERVISIONADA
1. **Aplicação Supervisionada de RPC e Migração no Staging:**
   - Aplicar a concessão de permissão da RPC `start_journey_milestone` e `complete_journey_milestone`.
   - Executar a migração do modelo da Teste Church caso o proprietário opte pela transição imediata para as 10 etapas.
2. **Build do APK Android v8 (ou re-teste no v7 com RPC liberada):**
   - Com o código validado localmente, disparar uma compilação EAS preview direcionada ao Staging quando autorizado pelo proprietário.
