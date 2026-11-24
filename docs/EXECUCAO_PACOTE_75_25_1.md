# MEU CHAMADO — PACOTE 75.25.1
## CONSISTÊNCIA OFICIAL DO TESTE DE DONS E PREPARAÇÃO DO ANDROID V10

**Data:** 30 de Outubro de 2026  
**Ambiente Homologado:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`) — Modo Read-Only  
**Ambiente Produção (Blindado/Intocado):** Supabase Production (`tzhtvtgzxlfdmeupcgpg`)  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch:** `fase2j-validada` (HEAD: `2319b98`)  
**Regime de Execução:** Autônomo, Read-Only no Staging, sem emissão de APK, sem migrações remotas.

---

## 1. DIAGNÓSTICO E AUDITORIA DOS MECANISMOS DE DONS

A auditoria read-only executada diretamente no Supabase Staging (`scripts/audit_gifts_mechanisms_staging.py`) comparou os dois mecanismos de armazenamento de resultados psicométricos:

### A. Tabela Relacional Oficial (`public.results` e `public.participants`)
- **Total no Staging:** `0` registros em `public.results` e `0` participantes com `completed_at` preenchido.
- **Estrutura Canônica Exigida pela RPC `sync_spiritual_gifts_journey_milestone`:**
  - Participante registrado com `person_id`, `church_id` e `completed_at IS NOT NULL`.
  - Mapa de 90 respostas individuais (`answers`) com valores inteiros de 0 a 3 (`^[0-3]$`).
  - Mapa de 18 pontuações percentuais (`scores`) com valores de 0 a 100 (`^(100|[0-9]{1,2})$`).
  - Lista de 18 dons ranqueados (`top_gifts`) em array JSONB.
  - Vínculo direto de integridade referencial com a tabela `people`.

### B. Perfil do Usuário (`public.user_profiles.preferences.spiritual_gifts`)
- **Total no Staging:** `1` registro legítimo ativo (referente a Danilo Albino, `auth_user_id = 6931e956-7967-4786-9860-a5dee6da0ee0`).
- **Conteúdo Auditado de Danilo:**
  - `churchId`: `"91b66075-0300-461f-a731-4f2f337f8332"` (Teste Church)
  - `completedAt`: `"2026-10-21T15:49:07.028Z"`
  - `syncStatus`: `"synced"`
  - `scores_count`: `18` (18 pontuações completas calculadas pelo motor psicométrico)
  - `top_gifts_count`: `3` (Top 3: Sabedoria 87%, Contribuição 67%, Evangelismo 67%)
  - `raw_answers`: `null` (respostas individuais não foram gravadas em preferências, apenas o snapshot dos scores e dons)

### C. Comportamento da RPC `sync_spiritual_gifts_journey_milestone`
- A RPC foi projetada na Fase 75.22 para ser a **única via autorizada** a marcar o marco `spiritual_gifts_test` como `completed` na jornada ministerial.
- Ao ser invocada, a RPC busca exclusivamente em `public.results` e `public.participants`.
- Como Danilo possui seus resultados persistidos em `user_profiles.preferences.spiritual_gifts`, e ainda não possui linha em `public.results` nem jornada individual iniciada em `person_journeys`, a RPC não marca o marco como concluído.
- Portanto, **o marco oficial da Jornada Ministerial de Danilo não está concluído no banco de dados**, embora o resultado do Teste de Dons esteja plenamente disponível e seguro para consulta em seu perfil.

---

## 2. CORREÇÃO DA SEMÂNTICA NO APLICATIVO

Para sanar a divergência visual e respeitar rigorosamente as três esferas de verdade do sistema, a interface do aplicativo móvel foi corrigida para distinguir categoricamente:

| Esfera de Verdade | Definição | Apresentação Visual no App |
| :--- | :--- | :--- |
| **A. Resultado Salvo / Disponível** | O membro respondeu o teste e os scores estão salvos no perfil ou no aparelho para consulta. | Badge **`Resultado disponível`** (variante `gold`) e botão **`Ver Meus Dons`** (`outline`). **NUNCA** exibe "Concluído" no marco se a jornada não o concluiu. |
| **B. Teste Oficialmente Validado** | O teste possui registro com comprovação psicométrica em `public.results`. | Reconhecido pelo backend como elegível para vinculação formal. |
| **C. Marco da Jornada Concluído** | A liderança iniciou a jornada e a RPC `sync_spiritual_gifts_journey_milestone` concluiu oficialmente o marco (`status: 'completed'`). | Badge **`Concluído`** (`success`), mensagem *"✓ Teste de Dons oficialmente validado e marco concluído na jornada."* e recálculo dinâmico do percentual de progresso. |

### Alterações Específicas nos Componentes:
1. **`JourneyScreen.tsx` (Catálogo Institucional — `!journey`):**
   - Substituído o badge equivocado `"Concluído"` por **`"Resultado disponível"`** quando `hasGiftsResult === true`.
   - Se `hasGiftsResult === false`: exibe **`"Aguardando Início"`** e botão `"Realizar Teste de Dons"`.
2. **`JourneyScreen.tsx` (Jornada Ativa — `journey !== null`):**
   - O Badge superior do card reflete estritamente o status oficial da jornada (`m.status`): `"Pendente"`, `"Em Andamento"` ou `"Concluído"`.
   - Se o marco ainda não está concluído na jornada (`m.status !== 'completed'`), mas o membro já tem resultado prévio (`hasGiftsResult === true`), exibe a orientação pedagógica:
     > *"Resultado disponível para consulta no seu perfil. O marco oficial da jornada será validado pela liderança pastoral."*
     com o botão `"Ver Meus Dons"`.
   - Se o marco está oficialmente concluído (`m.status === 'completed'`), exibe:
     > *"✓ Teste de Dons oficialmente validado e marco concluído na jornada."*
3. **`CommunityScreen.tsx` (Comunidade > Ministérios):**
   - Mantida a personalização de 4 estados sem afirmar que o membro tem ministério ou que a etapa foi concluída, orientando o diálogo pastoral com base nos dons revelados.

---

## 3. PRESERVAÇÃO INTEGRAL DO HISTÓRICO

Durante toda a execução:
- Os resultados de Danilo Albino em `user_profiles.preferences.spiritual_gifts` foram **100% preservados**.
- A jornada de Leonardo Casagrande no Staging permaneceu **completamente intocada** (60% de progresso, marco de dons pendente com histórico de regularização P0 e marco de serviço em andamento com ações bloqueadoras).
- Nenhum resultado sintético ou artificial foi inserido nas tabelas de staging.
- Nenhum marco foi alterado manualmente no banco.

---

## 4. PROPOSTA DE RECONCILIAÇÃO FUTURA DE RESULTADOS HISTÓRICOS

Para permitir que resultados históricos legítimos (como o de Danilo) possam ser promovidos ao mecanismo oficial sem violação de regras e sem execução remota neste pacote, fica estabelecido o seguinte protocolo técnico:

### Critérios de Elegibilidade para Reconciliação:
1. **Comprovação Psicométrica:** Existência de snapshot de 18 scores válidos (0 a 100) e Top 3 dons em `preferences.spiritual_gifts`.
2. **Data Histórica Confiável:** Campo `completedAt` preenchido no momento da conclusão real.
3. **Isolamento de Igreja:** O `churchId` gravado nas preferências deve coincidir estritamente com o `church_id` ativo da pessoa em `church_memberships`.
4. **Vínculo Pastoral Existente:** Existência de registro válido em `public.people` para o membro.
5. **Idempotência Estrita:** Se já existir participante e resultado em `public.results`, a rotina não duplica registros.

### Fluxo Atômico Proposto (Script Futuro de Migração Supervisionada):
```sql
-- Exemplo de estrutura segura para futura migração supervisionada:
-- 1. Cria participante histórico preservando completed_at original
-- 2. Insere em public.results com metadados de auditoria: metadata = '{"reconciliation_source": "user_profiles_preferences"}'
-- 3. Invoca public.sync_spiritual_gifts_journey_milestone(person_id, church_id, result_id)
-- 4. Grava evento de auditoria imutável na timeline pastoral
```
*Nota: Nenhuma reconciliação remota foi disparada neste pacote, respeitando a diretriz de não-escrita.*

---

## 5. VALIDAÇÃO DOS CONTRATOS SQL DE PRIORIDADE

Foi realizada a auditoria cruzada dos contratos SQL referentes ao campo `priority` de Próximos Passos:
- **Tabela `public.next_steps`:**
  ```sql
  "priority" "text" DEFAULT 'medium'::"text" NOT NULL,
  CONSTRAINT "next_steps_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text", 'urgent'::"text"])))
  ```
- **RPC `create_manual_next_step_v2`:**
  ```sql
  if step_priority not in ('low', 'medium', 'high', 'urgent') then
    raise exception 'Prioridade inválida. Utilize: low, medium, high ou urgent.';
  end if;
  ```
- **Alinhamento Mobile e Web:**
  - Valores enviados e recebidos: `'low'`, `'medium'`, `'high'`, `'urgent'`.
  - Rótulos amigáveis: `Baixa`, `Média` (padrão), `Alta`, `Urgente`.
  - Formulário mobile envia a prioridade selecionada via chips e a listagem exibe o respectivo `Badge` colorido.

---

## 6. ARQUIVOS ALTERADOS

1. [`apps/mobile/src/screens/member/JourneyScreen.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/src/screens/member/JourneyScreen.tsx):
   - Refinamento semântico no catálogo: badge `"Resultado disponível"` (e não `"Concluído"`).
   - Ajuste textual na jornada ativa para explicitar que o resultado está disponível para consulta enquanto a jornada mantém seu status oficial.
2. [`apps/mobile/tests/fase75-25-homologation-corrections.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/apps/mobile/tests/fase75-25-homologation-corrections.test.ts):
   - Ajuste dos testes para verificar estritamente o badge `"Resultado disponível"`, a não-falsificação do status oficial da jornada e o uso de códigos canônicos (`teste_dons`).
3. [`scripts/audit_gifts_mechanisms_staging.py`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/audit_gifts_mechanisms_staging.py):
   - Script de auditoria read-only dos mecanismos de dons no Staging.

---

## 7. TESTES EXECUTADOS E CONTAGEM EXATA (DESDUPLICADA)

### Verificação de Tipos (TypeScript):
- `apps/mobile`: `npx tsc --noEmit` ➔ **0 erros (Código 0)**.
- Raiz / Web: `npx tsc --noEmit` ➔ **0 erros (Código 0)**.

### Suíte Completa de Testes Mobile (`apps/mobile/tests/*.test.ts`):
Execução global desduplicada (cada teste contabilizado estritamente uma única vez):
- `fase75-15-next-steps-integrity.test.ts`: **16 testes**
- `fase75-16-journey-integration.test.ts`: **22 testes**
- `fase75-20-nextsteps-milestone-linkage.test.ts`: **7 testes**
- `fase75-21-integrated-corrections.test.ts`: **16 testes**
- `fase75-25-homologation-corrections.test.ts`: **9 testes**
- `fase75-8-1-physical-homologation.test.ts`: **34 testes**
- `fase75-profile-and-gifts.test.ts`: **17 testes**
- `journey-progress.test.ts`: **7 testes**
- `mobile-auth-flow.test.ts`: **8 testes**
- `mobile-contracts.test.ts`: **7 testes**
- `mobile-screens.test.ts`: **9 testes**
- `rbac.test.ts`: **6 testes**
- `spiritual-gifts-engine.test.ts`: **3 testes**
- **Subtotal Mobile:** **158 testes aprovados (0 falhas)**.

### Suítes de Isolamento Multi-Igrejas e Termos (`tests/*.test.ts`):
- `fase75-24-multitenant-isolation.test.ts`: **20 testes**
- `fase75-24-small-group-term.test.ts`: **20 testes**
- **Subtotal Multi-Tenant:** **40 testes aprovados (0 falhas)**.

### Total Global Desduplicado:
- **198 testes automatizados executados e 100% aprovados (0 falhas)**.

---

## 8. RISCOS REMANESCENTES

1. **Tentativa de Início Manual do Marco de Dons pela Liderança:** A RPC `complete_journey_milestone` e `start_journey_milestone` já contam com a trava P0 que impede avanço manual no marco `spiritual_gifts_test`. Risco mitigado no banco.
2. **Dispositivos com Cache Offline Muito Antigo:** Podem conter chaves locais legadas (`@gifts_last_result`). O método `syncPendingResult` e `getLastResult` já possuem fallback em cascata ordenado para priorizar o perfil atual do usuário. Risco mitigado.

---

## 9. CRITÉRIOS DE ACEITE E CHECKLIST PARA HOMOLOGAÇÃO FÍSICA

### Checklist de Verificação no Dispositivo Físico:
- [ ] **Visão Membro — Jornada Não Iniciada:**
  - Acessar com a conta de Danilo (sem jornada iniciada).
  - Abrir a tela de Marcos da Igreja.
  - Verificar que o marco "Teste de Dons" exibe o badge dourado **"Resultado disponível"** (e **NÃO** "Concluído").
  - Tocar no botão **"Ver Meus Dons"** e confirmar navegação direta para a tela do gráfico com Sabedoria 87%.
- [ ] **Visão Membro — Comunidade > Ministérios:**
  - Abrir a aba Comunidade > Ministérios.
  - Verificar que a mensagem reconhece o teste disponível sem acusar ausência do teste.
  - Tocar no botão "Ver Meus Dons" e certificar-se da exibição dos dons.
- [ ] **Visão Líder — Criação de Próximo Passo com Prioridade:**
  - Abrir o Painel da Liderança > Próximos Passos > Novo Próximo Passo.
  - Selecionar uma pessoa acompanhada e uma ação pastoral.
  - Testar a seleção de prioridade: tocar em **Alta** ou **Urgente**.
  - Salvar o próximo passo e verificar na lista de Ações em Aberto o badge colorido correspondente (**Alta** em amarelo, **Urgente** em vermelho).

---

## 10. PARECER SOBRE A LIBERAÇÃO DO ANDROID V10

O código-fonte local do aplicativo móvel encontra-se **estabilizado, com semântica estrita corrigida, zero erros de compilação e 100% dos testes unitários e de integração aprovados**.

**Recomendação Técnica:**
Assim que o proprietário concluir a rodada de homologação física do Android v9 atual, o repositório estará **apto para a geração do build do Android v10** via EAS (`eas build --profile preview --platform android`), consolidando todas as melhorias e correções dos pacotes 75.25 e 75.25.1.
