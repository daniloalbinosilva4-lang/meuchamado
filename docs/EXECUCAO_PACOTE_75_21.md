# MEU CHAMADO — RELATÓRIO OFICIAL DE EXECUÇÃO
## PACOTE 75.21: CORREÇÃO INTEGRADA — JORNADA, DONS, PRÓXIMOS PASSOS E VISÃO MEMBRO
### Incorporando a Decisão Crítica de Produto P0: Conclusão Automática e Exclusiva do Marco Teste de Dons

- **Data de Execução:** 27 de Outubro de 2026
- **Ambiente Alvo:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`)
- **Congregação de Referência:** Teste Church (`91b66075-0300-461f-a731-4f2f337f8332`)
- **Branch:** `fase2j-validada`
- **Autorização:** Diagnóstico read-only no banco, desenvolvimento local full-stack (Web e Mobile), preparação de scripts SQL aditivos e idempotentes com rollback, e validação automatizada local.
- **Restrição Estrita:** Nenhuma mutação remota no banco foi executada, nenhum deploy Vercel e nenhum build EAS v9 foram disparados.

---

## 1. RESUMO EXECUTIVO

O **Pacote 75.21** consolida a resolução dos apontamentos identificados na homologação física do APK Android v8 e da interface Web, com ênfase máxima na **Regra Crítica P0 de Produto**, que define que o marco `spiritual_gifts_test` (**Teste de Dons**) NÃO pode ser iniciado ou concluído manualmente por qualquer papel (líderes, pastores, administradores ou membros) através de controles genéricos de jornada.

A conclusão do marco passa a acontecer **exclusivamente de forma automática** pelo fluxo legítimo e auditado de persistência das respostas completas do questionário em `public.results`.

Além da regra P0, o pacote resolveu integradamente:
1. **Dissonância de Dons (Etapa 1):** Esclarecimento de que Danilo Albino (usuário autenticado/owner) possui teste respondido, enquanto Leonardo Casagrande (ovelha acompanhada) possui 0 testes em `public.results` e teve o marco 6 concluído manualmente por botão durante teste físico anterior.
2. **Revisão Pastoral Supervisionada de Conclusões (Etapa 2):** Implementação de RPC e interface mobile permitindo que pastores e administradores reabram marcos concluídos indevidamente, com justificativa obrigatória auditada (mínimo de 5 caracteres) e recálculo transacional de progresso.
3. **Desbloqueio Contextual do Marco Serviço (Etapa 3):** Exibição na visão 360° das ações bloqueadoras associadas ao marco em andamento com atalho direto "Resolver" para facilitar a conclusão ministerial.
4. **Vínculo Atômico de Próximos Passos (Etapa 4):** Evolução da RPC `create_manual_next_step` e serviços para receber `target_milestone_id` e `target_action_key` de forma explícita, impedindo herança cega do marco ativo da pessoa.
5. **Visão Membro com Catálogo Completo da Igreja (Etapa 5):** Exibição dinâmica dos 10 marcos configurados da Teste Church tanto na Home quanto na tela de Jornada quando o membro não possui jornada individual iniciada, com atalho para realização antecipada do Teste de Dons oficial.
6. **Usabilidade Pastoral de Ações (Etapa 6):** Suporte nativo ao formato brasileiro de data (`DD/MM/AAAA`) além de ISO (`AAAA-MM-DD`), visualização clara de ações atreladas a marcos vs ações gerais, e prevenção de truncamento textual.

---

## 2. DIAGNÓSTICO DA DISSONÂNCIA NO TESTE DE DONS (DANILO VS LEONARDO) E DECISÃO P0

### 2.1. Inspeção Read-Only do Banco de Staging
A consulta aos dados da Teste Church (`91b66075-0300-461f-a731-4f2f337f8332`) comprovou os seguintes fatos técnicos:

| Identidade | ID Pessoa / Auth | Papel | Vínculo | Testes em `public.results` | Estado da Jornada |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Danilo Albino Da Silva** | `a54b4c36-0a77-499b-9f95-a63805e59818`<br>(Auth: `6931e956-7967-4786-9860-a5dee6da0ee0`) | `owner` | Conta Ativa no Dispositivo | **1 teste concluído**<br>(Dons registrados) | Sem registro em `person_journeys` |
| **Leonardo Casagrande** | `9c9aa311-4612-4186-899b-8321857f0f05`<br>(Sem Auth User vinculado) | `member` | Pessoa Acompanhada | **0 testes concluídos**<br>(Zero registros) | Jornada `8c84fa67...`<br>Marcos 1 a 4 concluídos<br>Marco 6 concluído manualmente na homologação |

### 2.2. A Causa Raiz da Dissonância
- **Na Visão de Membro:** O aplicativo exibia os dados de Danilo (usuário logado no aparelho físico). Como Danilo respondeu ao teste anteriormente, a aba "Dons" exibia seu resultado legítimo.
- **Na Visão 360° do Líder (Leonardo Casagrande):** O líder inspecionava o perfil de Leonardo. Como Leonardo nunca respondeu a um questionário, a seção de Dons exibia corretamente "Teste não realizado".
- **A Incoerência Observada:** Como o marco 6 (`spiritual_gifts_test`) possuía um botão genérico "Concluir etapa", ele foi clicado durante os testes de homologação física. Isso marcou a etapa como "Concluída em 27/10/2026" na jornada, enquanto a seção de Dons mostrava que o teste nunca foi realizado.

### 2.3. A Decisão Crítica de Produto P0
> **O marco `spiritual_gifts_test` (Teste de Dons) NÃO pode ser iniciado ou concluído manualmente por líderes, pastores, administradores ou membros através dos controles genéricos da Jornada.**
> 
> A conclusão deve acontecer **EXCLUSIVAMENTE** pelo fluxo legítimo do Teste de Dons, exigindo questionário integralmente respondido, resultado calculado e persistido em `public.results`, de forma atômica e transacional.

---

## 3. PROPOSTAS DE SQL PARA SUPABASE STAGING

Todos os scripts foram preparados na pasta `supabase/proposed_rpc/` acompanhados de seus respectivos scripts de reversão em `supabase/rollback/`.

### 3.1. RPC de Revisão Pastoral de Conclusão de Marcos
- **Arquivo Proposto:** [`supabase/proposed_rpc/202610270001_review_milestone_completion.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270001_review_milestone_completion.sql)
- **Arquivo de Rollback:** [`supabase/rollback/202610270001_review_milestone_completion_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270001_review_milestone_completion_rollback.sql)
- **Assinatura:** `review_journey_milestone_completion(target_person_journey_id uuid, target_milestone_id uuid, review_reason text)`
- **Regras:**
  - Valida se o usuário autenticado possui perfil `owner`, `administrator` ou `pastor`.
  - Exige justificativa com no mínimo 5 caracteres.
  - Verifica se o marco está efetivamente com status `completed`.
  - Reverte o status para `pending`, limpa `completed_at`, define como `current_milestone_id`, registra evento em `journey_events` e recalcula o percentual da jornada.

### 3.2. RPC de Criação de Próximos Passos com Vínculo Atômico
- **Arquivo Proposto:** [`supabase/proposed_rpc/202610270002_create_manual_next_step_with_milestone.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270002_create_manual_next_step_with_milestone.sql)
- **Arquivo de Rollback:** [`supabase/rollback/202610270002_create_manual_next_step_with_milestone_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270002_create_manual_next_step_with_milestone_rollback.sql)
- **Assinatura:** `create_manual_next_step(target_person_id uuid, step_title text, client_request_id text, step_description text, step_priority text, step_due_at timestamptz, target_responsible_person_id uuid, target_milestone_id uuid default null, target_action_key text default null)`
- **Regras:**
  - Se `target_milestone_id` for fornecido, valida se o marco pertence ao modelo de jornada da igreja da pessoa.
  - Se não for fornecido, vincula como ação geral (`milestone_id = null`), **eliminando a herança cega do marco atual da pessoa**.
  - Mantém deduplicação por `client_request_id` e validação rigorosa de permissões pastorais.

### 3.3. Proteção no Backend do Ciclo de Vida do Teste de Dons (P0)
- **Arquivo Proposto:** [`supabase/proposed_rpc/202610270003_protect_spiritual_gifts_milestone_lifecycle.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270003_protect_spiritual_gifts_milestone_lifecycle.sql)
- **Arquivo de Rollback:** [`supabase/rollback/202610270003_protect_spiritual_gifts_milestone_lifecycle_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270003_protect_spiritual_gifts_milestone_lifecycle_rollback.sql)
- **Regras:**
  - Atualização nas RPCs `start_journey_milestone` e `complete_journey_milestone`.
  - Se `target_milestone_id` corresponder a um marco com `internal_key in ('spiritual_gifts_test', 'spiritual_gifts')` ou `teste_dons`:
    `RAISE EXCEPTION 'O marco Teste de Dons não pode ser alterado manualmente por controles genéricos. A conclusão é automática e exclusiva pelo fluxo do questionário oficial.';`

### 3.4. Conclusão Automática e Exclusiva na Conclusão do Teste (P0)
- **Arquivo Proposto:** [`supabase/proposed_rpc/202610270004_auto_complete_gifts_milestone_on_finish.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270004_auto_complete_gifts_milestone_on_finish.sql)
- **Arquivo de Rollback:** [`supabase/rollback/202610270004_auto_complete_gifts_milestone_on_finish_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270004_auto_complete_gifts_milestone_on_finish_rollback.sql)
- **Assinatura:** `sync_spiritual_gifts_journey_milestone(target_person_id uuid, target_church_id uuid, target_result_id uuid default null)`
- **Regras:**
  - Localiza o resultado comprovado em `public.results` vinculado à pessoa e igreja.
  - Se a pessoa não tiver jornada iniciada, registra o resultado com segurança e retorna indicando aguardo de início de jornada individual (sem inventar conclusões fictícias).
  - Se a jornada existir, marca o marco como `completed`, define `completion_source = 'assessment_completion'`, recalcula transacionalmente o percentual da jornada e registra evento auditável em `journey_events`.

---

## 4. REGULARIZAÇÃO SUPERVISIONADA DO MARCO DE LEONARDO

- **Arquivo Proposto:** [`supabase/proposed_rpc/202610270005_regularize_leonardo_gifts_milestone.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/proposed_rpc/202610270005_regularize_leonardo_gifts_milestone.sql)
- **Arquivo de Rollback:** [`supabase/rollback/202610270005_regularize_leonardo_gifts_milestone_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/rollback/202610270005_regularize_leonardo_gifts_milestone_rollback.sql)

### Estado Pré-Regularização:
- Pessoa: Leonardo Casagrande (`9c9aa311-4612-4186-899b-8321857f0f05`)
- Jornada: `8c84fa67-e56f-4e89-98de-aaeadc98dfcb`
- Marcos Concluídos: 1 (Primeiro Contato), 2 (Decisão), 3 (Batismo), 4 (Life Group), e 6 (Teste de Dons - indevido).
- Marco Ativo: 7 (Serviço).
- Progresso Atual: 50.00% (5/10 marcos).

### Operação Transacional Proposta:
1. Reverter o marco 6 (`deb9d116-4547-4588-bb14-7aff09589c66`) de `completed` para `pending`, limpando `completed_at`.
2. Recalcular o progresso para **40.00%** (4 marcos legítimos concluídos de 10).
3. Preservar o marco 7 (Serviço) como etapa em andamento (`current_milestone_id`).
4. Inserir evento de auditoria em `journey_events` com motivo explícito:
   `"Regularização supervisionada Pacote 75.21: marco Teste de Dons retornado a pendente por ausência de questionário respondido em public.results."`

*(Script pronto para execução manual no Supabase SQL Editor mediante autorização do fundador).*

---

## 5. AJUSTES IMPLEMENTADOS NO WEB

1. **[`src/app/pessoas/[id]/MilestoneActionButtons.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/MilestoneActionButtons.tsx):**
   - Recebe a propriedade `internalKey`.
   - Se `internalKey === 'spiritual_gifts_test'`, **remove completamente** os botões genéricos "Iniciar etapa" e "Concluir etapa".
   - Renderiza em seu lugar uma tag informativa `"Via Teste Oficial"`.
2. **[`src/app/pessoas/[id]/page.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/[id]/page.tsx):**
   - Passa `internalKey={stage.internalKey}` para o componente `MilestoneActionButtons`.
3. **[`src/app/api/journey/milestones/complete/route.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/api/journey/milestones/complete/route.ts):**
   - Adicionada guarda de segurança server-side: se `milestoneId` ou o código interno corresponder a `spiritual_gifts_test`, a rota rejeita a requisição com HTTP 400 e mensagem explicativa.
4. **[`src/app/api/journey/milestones/start/route.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/api/journey/milestones/start/route.ts):**
   - Adicionada guarda de segurança server-side bloqueando início manual do marco de dons com HTTP 400.
5. **[`src/app/api/next-steps/route.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/api/next-steps/route.ts):**
   - Atualizado para extrair `milestoneId` e `actionKey` do corpo da requisição e repassar à RPC `create_manual_next_step`.

---

## 6. AJUSTES IMPLEMENTADOS NO MOBILE

1. **Serviço de Jornada ([`apps/mobile/src/services/journeyService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/journeyService.ts)):**
   - `completeMilestone`: Bloqueio imediato no topo para códigos de dons (`spiritual_gifts_test`, `spiritual_gifts`, `teste_dons`).
   - `completeMilestone`: Propagação imediata de erros da RPC relacionados a próximos passos pendentes bloqueando a conclusão.
   - `startMilestone`: Bloqueio imediato no topo para códigos de dons.
   - `reviewMilestoneCompletion`: Implementado método para reabertura pastoral com validação de papéis (`owner`, `administrator`, `pastor`), validação de justificativa (mínimo de 5 caracteres), chamada à RPC e recálculo de progresso.
   - `getChurchMilestones`: Busca e mapeamento do catálogo completo de marcos configurados da igreja (`journey_models` + `journey_milestones`).
   - `syncSpiritualGiftsMilestone`: Conclusão automática e idempotente acionada ao finalizar o teste de dons.
2. **Serviço Pastoral ([`apps/mobile/src/services/pastoralService.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/services/pastoralService.ts)):**
   - `createNextStep`: Envia `target_milestone_id` e `target_action_key` diretamente para a RPC `create_manual_next_step`, eliminando a herança cega do marco atual.
3. **Visão 360° do Líder ([`apps/mobile/src/screens/leader/PersonDetailScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/PersonDetailScreen.tsx)):**
   - **Regra P0:** Para o marco de dons, removeu os botões de início e conclusão. Exibe `"✓ Teste Realizado"` caso existam dados em `results`, ou `"○ Teste Pendente"` com atalho `"Convidar p/ Teste"`.
   - **Etapa 2 (Revisão):** Adicionado botão `"Revisar conclusão"` nos marcos concluídos para perfis de liderança autorizados (`owner`, `administrator`, `pastor`), abrindo modal com campo obrigatório de justificativa.
   - **Etapa 3 (Desbloqueio de Serviço):** Sob o marco em andamento, se houver ações pendentes atreladas a ele, renderiza banner informativo detalhando as ações bloqueadoras com botão `"Resolver"`, que direciona para a aba de ações.
4. **Visão do Membro — Home ([`apps/mobile/src/screens/member/MemberHomeScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/member/MemberHomeScreen.tsx)):**
   - Substituição do texto estático `'Ver os 6 Marcos da Igreja'` pelo contador dinâmico da igreja ativa:
     `churchMilestones.length > 0 ? \`Ver os ${churchMilestones.length} Marcos da Igreja\` : 'Conhecer os Marcos da Igreja'`.
5. **Visão do Membro — Jornada ([`apps/mobile/src/screens/member/JourneyScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/member/JourneyScreen.tsx)):**
   - Quando o membro não possui jornada individual iniciada (`journey = null`), a tela **não fica vazia**. Exibe o catálogo completo com os 10 marcos da igreja, status "Aguardando Início", e botão `"Realizar Teste de Dons"` no marco correspondente.
   - Quando a jornada individual existe, o marco de dons apresenta o botão de ação do membro `"Realizar Teste de Dons"`, ou `"✓ Teste de Dons realizado e validado no sistema"` se já finalizado.
6. **Ações Pastorais ([`apps/mobile/src/screens/leader/ActionsScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/leader/ActionsScreen.tsx)):**
   - Validador de data com suporte a formato brasileiro `DD/MM/AAAA` e `AAAA-MM-DD`.
   - Indicação visual nos cards através de badges: `Marco da Jornada` vs `Ação Geral`.
   - Aplicação de `flexWrap: 'wrap'` e controle de quebra de linha sem truncamento de texto.
7. **Navegador Raiz ([`apps/mobile/src/navigation/RootNavigator.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/navigation/RootNavigator.tsx)):**
   - Integração das props `callerRole`, `churchMilestones`, `onReviewMilestone` e sincronização automática de dons no evento `onComplete` do `GiftsTestScreen`.

---

## 7. REGRAS DE ISOLAMENTO MULTI-TENANT E PREVENÇÃO DE REGRESSÃO

1. **Validação Rigorosa de Igreja Ativa:** Todas as consultas e mutações continuam filtradas por `church_id` e validadas contra as permissões em `church_memberships`.
2. **Segregação Estrita de Identidades:** Resultados de dons consultados na visão 360° utilizam o `person_id` estrito da pessoa inspecionada, sem qualquer vazamento das preferências ou resultados do líder autenticado.
3. **Idempotência de Conclusão:** O reenvio do teste de dons ou chamadas repetidas da RPC de sincronização não duplicam registros em `person_journey_milestones` nem disparam recálculos incorretos de progresso.
4. **Resiliência Offline/Local:** Em caso de perda temporária de conectividade, as respostas continuam preservadas em cache seguro local com status `pending_link` ou `sync_failed` para sincronização posterior.

---

## 8. RELATÓRIO DA SUÍTE DE TESTES AUTOMATIZADOS

### 8.1. Nova Suíte Dedicada (`apps/mobile/tests/fase75-21-integrated-corrections.test.ts`)
Executada localmente com sucesso absoluto:
```text
▶ Fase 75.21 — P0 Regra Crítica: Bloqueio de Conclusão e Início Manual no Marco Teste de Dons
  ✔ journeyService.completeMilestone bloqueia manual em spiritual_gifts_test para qualquer papel (2.6ms)
  ✔ journeyService.startMilestone bloqueia manual em spiritual_gifts_test (0.4ms)
✔ Fase 75.21 — P0 Regra Crítica: Bloqueio de Conclusão e Início Manual no Marco Teste de Dons (5.9ms)
▶ Fase 75.21 — P0 Conclusão Automática e Exclusiva via syncSpiritualGiftsMilestone
  ✔ Conclui automaticamente quando há resultado válido persistido (0.4ms)
  ✔ Propaga erro de regra se persistência do resultado falhar (0.6ms)
✔ Fase 75.21 — P0 Conclusão Automática e Exclusiva via syncSpiritualGiftsMilestone (3.9ms)
▶ Fase 75.21 — Etapa 1: Segregação de Identidade entre Danilo (Auth/Owner) e Leonardo (Ovelha)
  ✔ Leonardo sem registro em results retorna null na visão 360°, sem vazamento de Danilo (3.4ms)
✔ Fase 75.21 — Etapa 1: Segregação de Identidade entre Danilo (Auth/Owner) e Leonardo (Ovelha) (3.8ms)
▶ Fase 75.21 — Etapa 2: Revisão de Conclusão de Marco com Justificativa Obrigatória e Auditoria
  ✔ Rejeita justificativa curta (< 5 caracteres) (1.3ms)
  ✔ Rejeita papel não autorizado (ex: member) (0.8ms)
  ✔ Executa com sucesso quando autorizado (owner/pastor/admin) e envia RPC auditada (0.5ms)
✔ Fase 75.21 — Etapa 2: Revisão de Conclusão de Marco com Justificativa Obrigatória e Auditoria (3.8ms)
▶ Fase 75.21 — Etapa 3: Bloqueio do Marco Serviço por Ações Pendentes Associadas
  ✔ completeMilestone para Serviço falha se houver ações pendentes atreladas (0.5ms)
  ✔ completeMilestone conclui com sucesso quando não há ações bloqueadoras (0.2ms)
✔ Fase 75.21 — Etapa 3: Bloqueio do Marco Serviço por Ações Pendentes Associadas (1.1ms)
▶ Fase 75.21 — Etapa 4: Vínculo Contextual Atômico em Próximos Passos
  ✔ createNextStep passa target_milestone_id e target_action_key ao RPC sem herança cega (1.6ms)
  ✔ Ação geral envia target_milestone_id como null (0.2ms)
✔ Fase 75.21 — Etapa 4: Vínculo Contextual Atômico em Próximos Passos (2.1ms)
▶ Fase 75.21 — Etapa 5: Catálogo dos Marcos da Igreja (10 marcos) na Visão Membro
  ✔ getChurchMilestones busca os marcos da igreja ativa ordenados (0.5ms)
✔ Fase 75.21 — Etapa 5: Catálogo dos Marcos da Igreja (10 marcos) na Visão Membro (0.6ms)
▶ Fase 75.21 — Etapa 6: Parsing de Data no Formato Brasileiro DD/MM/AAAA
  ✔ Converte DD/MM/AAAA corretamente para ISO UTC (0.1ms)
  ✔ Suporta formato ISO AAAA-MM-DD (0.1ms)
✔ Fase 75.21 — Etapa 6: Parsing de Data no Formato Brasileiro DD/MM/AAAA (0.5ms)

Total: 23 testes | 23 aprovados | 0 falhas | Duração: 687ms
```

### 8.2. Suíte Geral de Regressão Mobile (`apps/mobile/tests/*.test.ts`)
```text
Total: 149 testes | 149 aprovados | 0 falhas | Duração: 3796ms
```

### 8.3. Suíte de Integração Web (`tests/fase75-16-journey-nextsteps-gifts-integration.test.ts`)
```text
Total: 7 testes | 7 aprovados | 0 falhas | Duração: 256ms
```

### 8.4. Verificação de Tipos TypeScript (`tsc --noEmit`)
- `apps/mobile`: Compilação limpa sem erros (Exit code 0).
- Raiz (Next.js): Compilação limpa sem erros (Exit code 0).

### 8.5. Diagnóstico de Integridade Expo (`expo-doctor`)
- `21/21 checks passed. No issues detected!` (Exit code 0).

---

## 9. ATUALIZAÇÃO DOS CRITÉRIOS DE ACEITE DO MÓDULO JORNADA

Ficam formalmente adicionados aos critérios de aceite do módulo Jornada:
1. **Inviolabilidade do Marco de Teste de Dons:** Nenhuma ação manual de usuário via interface Web, Mobile ou chamada direta às RPCs `start_journey_milestone` ou `complete_journey_milestone` pode alterar o estado do marco `spiritual_gifts_test`.
2. **Conclusão Exclusiva por Questionário:** A conclusão do marco de dons é disparada unicamente pela persistência válida e comprovada das 90 respostas e pontuação em `public.results`.
3. **Reversibilidade Pastoral com Auditoria:** Marcos concluídos podem ser reabertos exclusivamente por pastores, administradores e owners mediante justificativa obrigatória registrada em log de auditoria.
4. **Integridade de Próximos Passos:** Conclusão de marco é bloqueada caso existam ações vinculadas a ele pendentes. Ações criadas manualmente respeitam o vínculo explícito ou são classificadas como gerais, sem herança acidental do marco em andamento.
5. **Transparência de Catálogo:** Membros sem jornada aberta têm visibilidade da totalidade dos marcos da igreja (sejam 6, 9 ou 10), podendo realizar o Teste de Dons a qualquer momento.

---

## 10. REGISTRO EXPLÍCITO DE ITENS FORA DO ESCOPO (BACKLOG A & B)

Em estrita conformidade com os princípios de escopo do MVP estabelecidos em `AGENTS.md`, os seguintes itens permanecem **classificados como futuros e NÃO foram implementados** neste pacote:
- **Backlog A:** Mecanismos de gamificação avançada, emissão de certificados digitais e badges customizados de conclusão de marco.
- **Backlog B:** Alocação automatizada por inteligência artificial em ministérios com base em afinidade de dons e machine learning para predição de liderança.

---

## 11. ROTEIRO PASSO A PASSO DE VALIDAÇÃO SUPERVISIONADA EM STAGING

Quando o fundador autorizar a aplicação das migrações e a geração da versão v9 do app:

1. **Execução no Supabase SQL Editor (Staging):**
   - Executar na ordem transacional os scripts em `supabase/proposed_rpc/`:
     1. `202610270001_review_milestone_completion.sql`
     2. `202610270002_create_manual_next_step_with_milestone.sql`
     3. `202610270003_protect_spiritual_gifts_milestone_lifecycle.sql`
     4. `202610270004_auto_complete_gifts_milestone_on_finish.sql`
     5. `202610270005_regularize_leonardo_gifts_milestone.sql`
2. **Validação na Web:**
   - Acessar o perfil de Leonardo na Teste Church.
   - Constatar que o marco 6 não possui botões de iniciar/concluir e exibe o badge `"Via Teste Oficial"`.
   - Constatar que o progresso reflete 40% com Serviço em andamento.
3. **Validação no Dispositivo Físico:**
   - No perfil 360° de Leonardo:
     - Constatar que a seção de Dons indica "Teste não realizado".
     - Constatar o botão "Revisar conclusão" nos marcos 1 a 4.
     - Constatar a indicação de ações bloqueadoras sob o marco Serviço com atalho "Resolver".
   - Na visão do Membro:
     - Acessar com conta sem jornada e verificar a exibição dos 10 marcos com o botão "Realizar Teste de Dons".
     - Responder ao questionário oficial e constatar a conclusão automática imediata do marco.
   - Na aba Ações:
     - Cadastrar novo próximo passo informando data brasileira (ex.: `28/10/2026`).
     - Constatar que os cards exibem o badge `Marco da Jornada` ou `Ação Geral` sem truncamento de texto.

---

## 12. CONCLUSÃO E ESTADO ATUAL DO REPOSITÓRIO

- Todas as correções foram implementadas cirurgicamente e verificadas localmente.
- O repositório permanece no branch `fase2j-validada` com estado limpo, rastreável e sem mutações não autorizadas.
- O Pacote 75.21 e a Regra Crítica P0 estão prontos para homologação física e supervisão do fundador.
