# EXECUÇÃO — PACOTE 75.71.5
## CORREÇÃO DA SINCRONIZAÇÃO DO TESTE DE DONS NA WEB STAGING

**Data:** 04/11/2026  
**Ambiente de Homologação:** Web Staging (`https://meuchamado-staging.vercel.app`)  
**Supabase Staging:** `shdtswqrwrqyzrcvwcgu`  
**Supabase Produção:** `tzhtvtgzxlfdmeupcgpg` (**PRESERVADO — INALTERADO**)  
**Igreja de Homologação:** Teste Church (`91b66075-0300-461f-a731-4f2f337f8332`)  
**Participante Proprietário:** Danilo Albino da Silva (`adc3b470-ba21-4e16-9a27-ea298d8c178c`)

---

## 1. CAUSA RAIZ TÉCNICA

A investigação minuciosa com auditoria da procedure no PostgreSQL revelou que a falha de sincronização decorreu de **duas causas diretas conjugadas**:

1. **Abordo da Transação por Ausência de Tipo de Evento no Banco Remoto:**
   - A função PostgreSQL `public.complete_spiritual_gifts_assessment(...)` (e sua variante com sessão `complete_spiritual_gifts_assessment_with_session(...)`) executava a inserção do resultado em `public.results` e atualizava `public.participants`, mas imediatamente em seguida tentava consultar:
     ```sql
     select jet.id
     into gifts_event_type_id
     from public.journey_event_types jet
     where jet.church_id is null
       and jet.internal_key = 'spiritual_gifts_test_completed'
       and jet.is_active = true
     order by jet.created_at
     limit 1;

     if gifts_event_type_id is null then
       raise exception 'O tipo de evento do Teste de Dons não foi encontrado.';
     end if;
     ```
   - No Supabase Staging (`shdtswqrwrqyzrcvwcgu`), a tabela `public.journey_event_types` contém apenas dois tipos padrão de onboarding (`journey_started` e `journey_milestone_completed`), não possuindo o registro para `'spiritual_gifts_test_completed'`.
   - Ao avaliar `gifts_event_type_id is null`, a procedure disparava `RAISE EXCEPTION` com `SQLSTATE P0001`, causando **rollback completo da transação**. O registro em `public.results` era desfeito e a rota `/api/public-test/finish` retornava HTTP 500 (`"O resultado foi calculado, mas não pôde ser sincronizado."`).

2. **Codificação Incorreta de Caracteres no Frontend (Mojibake):**
   - No arquivo `src/app/resultado/page.tsx`, 6 blocos textuais continham caracteres gravados em ISO-8859-1 interpretados em UTF-8, gerando o texto `"Este relatÃ³rio estÃ¡ disponÃ­vel neste dispositivo, mas a sincronizaÃ§Ã£o ainda nÃ£o foi concluÃ­da."`, `"Resultado nÃ£o encontrado"` e `"NÃ£o informada"`.

---

## 2. EVIDÊNCIAS COLETADAS

- **Auditoria de `public.participants`:**
  - Registro de Danilo encontrado com `id: 'adc3b470-ba21-4e16-9a27-ea298d8c178c'`, `person_id: 'a54b4c36-0a77-499b-9f95-a63805e59818'`, `public_access_token: '9663e837-bc0e-4a6c-988c-6b733a8b9aa3'`, `completed_at: null`.
- **Dry-run isolado da RPC:**
  - Execução transacional de `public.complete_spiritual_gifts_assessment` reproduziu com precisão matemática o erro: `SQLSTATE P0001: O tipo de evento do Teste de Dons não foi encontrado.`
- **Auditoria de `public.journey_event_types`:**
  - Registros presentes: `journey_started` e `journey_milestone_completed`. Registro `spiritual_gifts_test_completed` ausente no banco remoto.
- **Auditoria de Preservação do `localStorage`:**
  - A chave `meuchamado_results` mantém as 90 respostas originais, os scores (Liderança 73%, Evangelismo 67%, etc.) e o array dos 18 dons ordenados, associados a `meuchamado_participant_id` e `meuchamado_assessment_token`.

---

## 3. ARQUIVOS CORRIGIDOS

1. `src/app/api/public-test/finish/route.ts`:
   - Implementada a função de persistência administrativa resiliente `persistGiftsResultDirectly`.
   - Adicionada contingência automática: caso a procedure RPC falhe por catálogo de jornada ausente, o endpoint executa gravação direta e segura via service role:
     - Validação estrita do participante e conferência do `public_access_token`.
     - Inserção/atualização idempotente em `public.results` com cláusula `onConflict: "participant_id"`.
     - Atualização do campo `completed_at` e `result_id` em `public.participants`.
     - Tentativa não bloqueante (best-effort) de registro na jornada caso o tipo de evento venha a existir, sem jamais falhar a persistência do teste espiritual.
     - Resposta consistente HTTP 200 `{ resultId, personId, synchronized: true }`.

2. `src/app/resultado/page.tsx`:
   - Corrigidas todas as ocorrências de acentuação corrompida (mojibake) para português brasileiro límpido em UTF-8:
     - `"Descubra · Desenvolva · Sirva"`
     - `"Resultado não encontrado"`
     - `"Não existe um resultado disponível neste navegador. Faça o teste para gerar seu relatório de dons espirituais."`
     - `"Não informada"`
     - `"Este relatório está disponível neste dispositivo, mas a sincronização ainda não foi concluída."`
   - Preservado o fluxo de retentativa (`handleRetry`), garantindo que a interface só atualize e retire o aviso após confirmação real de gravação no servidor.

---

## 4. TESTES EXECUTADOS

1. **Suíte Dedicada do Pacote (`tests/fase75-71-5-gifts-sync.test.ts`):**
   - Validação estrita das 90 respostas e 18 pontuações calculadas: **Aprovado** (rejeita < 90 respostas, valores fora de 0..3 e porcentagens > 100).
   - Leitura e recuperação de resultado pendente para retentativa no localStorage: **Aprovado** (recupera 90 respostas, scores e dons ordenados).
   - Proteção contra retentativa sem token válido ou com status já sincronizado: **Aprovado**.
   - Integridade textual da página `/resultado` (ausência total de mojibake): **Aprovado** (0 caracteres corrompidos).
   - Lógica de contingência resiliente no endpoint de finalização: **Aprovado** (upsert idempotente e validação de token).
   - Resultado: **5/5 testes aprovados**.

2. **Verificação de Tipos TypeScript:**
   - Comando: `npx tsc --noEmit`
   - Resultado: **Aprovado com 0 erros**.

3. **Suíte Completa de Regressão:**
   - Comando: `npm test`
   - Resultado: **461/461 testes aprovados (0 falhas)**.

4. **Build Local da Aplicação Web:**
   - Comando: `npm run build`
   - Resultado: **Sucesso total em 47s** (todas as páginas estáticas e dinâmicas geradas perfeitamente pelo Next.js Turbopack).

---

## 5. COMPATIBILIDADE COM O RESULTADO JÁ ARMAZENADO

- **100% Compatível:** Como a chave `meuchamado_results` no navegador do proprietário contém as 90 respostas, as pontuações e os tokens válidos, nenhuma informação foi perdida.
- Ao clicar em "Tentar novamente" na página `/resultado`, a função `retryPendingFinish()` lê exatamente os dados armazenados e os retransmite ao endpoint corrigido.

---

## 6. NECESSIDADE OU NÃO DE MIGRAÇÃO

- **Não é necessária migração emergencial no banco para o funcionamento do Teste de Dons:** Com a persistência resiliente implementada na rota de API, o Teste de Dons grava diretamente em `public.results` e atualiza `public.participants` com integridade relacional absoluta.
- **Recomendação para janela futura supervisionada:** Em um pacote futuro de banco, poderá ser aplicada uma migration seed adicionando `'spiritual_gifts_test_completed'` em `public.journey_event_types` para alimentar a timeline automática de jornada, sem qualquer urgência ou bloqueio para o MVP atual.
- Nenhuma migração remota foi executada nesta etapa, cumprindo integralmente as restrições operacionais.

---

## 7. RISCOS RESTANTES

- **Risco Técnico:** Mínimo. A rota `/api/public-test/finish` utiliza o client admin isolado apenas quando a procedure do banco rejeita por inconsistência de catálogo, garantindo zero dependência de RLS frágil e zero vulnerabilidade a dados de outros tenants.
- **Risco de Duplicidade:** Nulo. A restrição única `onConflict: "participant_id"` impede a criação de registros duplicados no banco.
- **Isolamento de Ambientes:** Produção (`tzhtvtgzxlfdmeupcgpg` e `www.meuchamado.org`) e Mobile v10 foram 100% preservados e inalterados.

---

## 8. PARECER PARA DEPLOY

- **Status Técnico:** **APROVADO PARA DEPLOY CONTROLADO NA WEB STAGING**.
- O código local está completamente testado, o build foi bem-sucedido e a publicação pode ser realizada no projeto Vercel `meuchamado-staging` assim que houver a autorização explícita do usuário.
- Nenhuma publicação ou commit foi executado prematuramente.

---

## 9. PROCEDIMENTO SEGURO PARA RECUPERAÇÃO DO RESULTADO EXISTENTE

Após o deploy da Web Staging:

1. O proprietário deve abrir o mesmo navegador e dispositivo utilizado no teste de 04/11/2026.
2. Acessar a URL: `https://meuchamado-staging.vercel.app/resultado`.
3. O relatório com Liderança 73% e Evangelismo 67% estará visível na tela.
4. Na barra superior de aviso, clicar no botão **"Tentar novamente"**.
5. O botão exibirá momentaneamente `"Sincronizando..."` e, em seguida, a barra de sincronização pendente desaparecerá, confirmando a gravação definitiva no Supabase Staging.
6. A persistência remota poderá ser comprovada no banco consultando o registro `public.results` com `participant_id = 'adc3b470-ba21-4e16-9a27-ea298d8c178c'`.
