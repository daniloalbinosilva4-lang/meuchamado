# Estado do Projeto — Meu Chamado

- **Data de Atualização:** 15 de outubro de 2026
- **Branch de Trabalho:** `fase2j-validada`
- **HEAD Base:** `9cf8d91c83d2b9ac00cfb387e7b6d7dc2b24f4e9`
- **Escopo Desta Etapa:** Pacote — Validar Adaptador com Supabase Auth Real Local (`owner-auth-adapter.ts`, `tests/platform-owner-auth-integration.test.ts` e atualização documental em `PROJECT_STATE.md`)

---

## 1. Visão Geral da Entrega

Esta etapa comprovou empiricamente o comportamento do Supabase Auth (GoTrue) upstream em ambiente local descartável e isolado, habilitando em definitivo o modo comprovado `verified_invite` no adaptador do primeiro owner:

1. **Infraestrutura Local Isolada Utilizada:**
   - **GoTrue:** `public.ecr.aws/supabase/gotrue:v2.197.0` (porta `9999`, modo noop mailer local).
   - **PostgreSQL:** `public.ecr.aws/supabase/postgres:17.11.0.004` (porta `54399`, rede isolada `mc-auth-test-net`).
   - **Credenciais:** Chaves e segredos gerados exclusivamente em memória e locais; isolamento absoluto de segredos ou redes de produção.

2. **Evidências Empíricas Comprovadas no GoTrue Real:**
   - **Criação Prévia sem Senha:** `auth.admin.createUser({ email, email_confirm: false })` cria o usuário em `auth.users` com `confirmed_at = null` e senha não utilizável.
   - **Geração de Link com `type: 'invite'`:**
     - Ao contrário de suposições prévias de conflito, a engine GoTrue v2.197.0 **aceita** `generateLink({ type: 'invite', email })` para usuários já criados sem confirmação de e-mail e sem senha.
     - Retorna `verification_type: "invite"`, `hashed_token` válido e `user.id` rigorosamente idêntico ao criado.
     - **Ausência de Duplicação:** Comprovado via consulta direta ao banco que a contagem de registros em `auth.users` para o e-mail permanece estritamente igual a 1.
   - **Autenticação em Cliente Limpo (`verifyOtp`):** `verifyOtp({ token_hash, type: 'invite' })` emitido em cliente novo sem cookies prévios autentica o usuário e emite sessão válida para o titular esperado.
   - **Definição Inicial de Senha:** `updateUser({ password })` na sessão autenticada grava o hash bcrypt em `auth.users.encrypted_password`.
   - **Login Posterior:** Cliente limpo efetua login subsequente com sucesso usando `signInWithPassword({ email, password })`.
   - **Reenvio e Invalidação de Link:** A geração de um segundo link para o mesmo usuário invalida imediatamente o `token_hash` do primeiro link no GoTrue (retornando HTTP 403 `Email link is invalid or has expired`), mantendo apenas o mais recente ativo.
   - **Sessão Divergente Bloqueada:** Usuário B autenticado tentando aceitar o convite de A é rejeitado pelo PostgreSQL com `P0001` (destinatário divergente), mantendo o vínculo intacto.

3. **Habilitação do Modo Compatível no Adaptador (`owner-auth-adapter.ts`):**
   - O adaptador `createOwnerAuthLinkGenerator` foi atualizado para adotar `mode: "verified_invite"` como padrão comprovado.
   - Mantém suporte explícito a `mode: "blocked"` (para ambientes sem GoTrue configurado) e `mode: "verified_magiclink"`.

---

## 2. Diferenciação de Ambientes

### Ambiente Local (100% Validado com Serviços Reais)
- **Engine GoTrue:** GoTrue v2.197.0 via container Docker descartável local.
- **Engine de Banco:** PostgreSQL 17.11 (WSL e container Docker local).
- **Suítes de Testes Aprovadas (100% Pass):**
  - `tests/platform-owner-auth-integration.test.ts`: **7/7 testes de integração reais aprovados** (com GoTrue e PostgreSQL reais).
  - `tests/platform-owner-auth-adapter.test.ts`: **11/11 testes simulados e diagnósticos aprovados**.
  - `tests/platform-owner-invitation-dispatch.test.ts`: **34/34 testes de coordenação e despacho aprovados**.
  - `tests/platform-owner-accept-invite-identity.test.ts`: **13/13 testes de identidade e aceite aprovados**.
  - `tests/marco2-secure-invitations.test.mjs`: **26/26 testes aprovados**.
  - `tests/platform-initial-password-and-acceptance-resumption.sql`: **16/16 checks aprovados**.
  - `tests/platform-owner-invitation-dispatch-coordination.sql`: **14/14 checks aprovados**.
- **Compilação e Tipagem:** `npm run build` aprovado sem erros (Next.js Turbopack).

### Ambiente Remoto / Produção (Pendente de Aplicação)
- **Status das Migrações:** Migrações da plataforma (`20261012180000` a `20261015110000`) continuam pendentes de aplicação no banco remoto.
- **Integração Externa:** Nenhuma chamada foi realizada ao Supabase Auth remoto ou Resend em produção.

---

## 3. Matriz de Rastreabilidade

| Requisito / Comportamento | Resultado Real GoTrue v2.197.0 | Evidência |
| :--- | :--- | :--- |
| `createUser` sem senha e não confirmado | Sucesso: `id` gerado, `confirmed_at = null` | Teste 1 em `platform-owner-auth-integration.test.ts` |
| `generateLink(type: 'invite')` para usuário existente | Sucesso: emite `token_hash` e `type: 'invite'` | Teste 2 em `platform-owner-auth-integration.test.ts` |
| Ausência de duplicação de usuário | Sucesso: `count(*) = 1` no PostgreSQL | Teste 2 em `platform-owner-auth-integration.test.ts` |
| `verifyOtp` em cliente limpo | Sucesso: sessão emitida para `user.id` esperado | Teste 3 em `platform-owner-auth-integration.test.ts` |
| Definição de senha via `updateUser` | Sucesso: grava bcrypt em `encrypted_password` | Teste 4 em `platform-owner-auth-integration.test.ts` |
| Login posterior via `signInWithPassword` | Sucesso: autentica e emite sessão | Teste 4 em `platform-owner-auth-integration.test.ts` |
| Integração completa com RPCs PostgreSQL | Sucesso: adquire lease, confirma e aceita vínculo | Teste 5 em `platform-owner-auth-integration.test.ts` |
| Reenvio invalida link anterior | Sucesso: link anterior retorna HTTP 403 | Teste 6 em `platform-owner-auth-integration.test.ts` |
| Sessão divergente rejeitada | Sucesso: aborta com `P0001`, vínculo inalterado | Teste 7 em `platform-owner-auth-integration.test.ts` |

---

## 4. Próximo Pacote Previsto

- **Pacote:** Ensaio Ponta a Ponta do Onboarding de Primeiro Owner e Homologação de Staging.
- **Alvo:** Aplicação das migrações da plataforma no ambiente de homologação remoto e validação do fluxo visual completo via navegador (criação de igreja → recebimento de convite → verificação OTP → definição de senha → acesso ao painel).
