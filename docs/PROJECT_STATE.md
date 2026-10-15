# Estado do Projeto — Meu Chamado

- **Data de Atualização:** 15 de outubro de 2026
- **Branch de Trabalho:** `fase2j-validada`
- **HEAD Base:** `5cbcc15a4acfcd803864e769b72472227f916e85`
- **Escopo Desta Etapa:** Pacote — Adaptador Auth do Convite do Primeiro Owner (`owner-auth-adapter.ts`, integração em `owner-invitation-dispatch.ts`, suite `platform-owner-auth-adapter.test.ts`, checks 15 e 16 em `platform-initial-password-and-acceptance-resumption.sql`, e concorrência real multi-sessão no PostgreSQL 17)

---

## 1. Visão Geral da Entrega

Esta etapa implementa o adaptador server-side de integração com o Supabase Auth / GoTrue para o fluxo de convite do primeiro responsável (owner) criado via onboarding:

1. **Adaptador Auth Fail-Closed (`src/lib/platform/owner-auth-adapter.ts`):**
   - **Modo Padrão Seguro (`mode: 'blocked'`):** Como não há instância local do Supabase Auth/GoTrue em execução (Docker desligado no host), o adaptador permanece bloqueado por padrão (*fail-closed*), retornando `null` com log diagnóstico estruturado sem disparar chamadas inseguras ao Auth.
   - **Contas Preexistentes (`requiresPassword: false`):** Não invocam o Auth; geram diretamente a URL canônica `/auth/invite?invitation_token=...` mantendo o fluxo transparente e seguro.
   - **Contas Novas em Modos Validados (`verified_invite` / `verified_magiclink`):**
     - Invocam `authAdmin.generateLink` com o tipo configurado.
     - Validam formato da resposta (`hashed_token`, `verification_type`).
     - **Verificação Estrita de Identidade:** Comprovam que o `user.id` retornado pelo Auth corresponde exatamente ao `expectedAuthUserId` do vínculo; qualquer divergência aborta a geração retornando `null`.
     - Geram a URL canônica `/auth/invite?invitation_token=...&token_hash=...&type=...`.
   - **Sanitização de Logs:** Zero vazamento de tokens brutos, hashes, e-mails ou credenciais nos logs diagnósticos.

2. **Integração no Despacho de Convite (`src/lib/platform/owner-invitation-dispatch.ts`):**
   - Assinatura do `AuthLinkGenerator` estendida para suportar `expectedAuthUserId?: string | null`.
   - Parâmetro `invitedAuthUserId` propagado tanto no despacho inicial (`dispatchInitialOwnerInvitation`) quanto no reenvio (`resendOwnerInvitation`).
   - Se uma conta nova requerer senha e o gerador retornar `null` (ou o adaptador padrão bloqueado estiver ativo), o despacho aborta de forma segura antes de consumir recursos externos.

3. **Validação da Fronteira do Auth GoTrue:**
   - **Checagem de Ambiente:** Verificado que o Docker daemon não está rodando no host e não há processo local do GoTrue disponível.
   - **Princípio de Evidência Primária:** Mocks de SDK e testes sintéticos não comprovam o comportamento de runtime do GoTrue upstream diante de contas já criadas sem senha e não confirmadas (`type: 'invite'` vs `type: 'magiclink'`).
   - **Decisão Arquitetural:** O adaptador é entregue totalmente preparado e testado contra a API do SDK, mas mantido *fail-closed* por padrão até que um ensaio com instância real e descartável do GoTrue seja executado.

4. **Expansão da Cobertura PostgreSQL (Checks 15 e 16):**
   - **CHECK 15:** Tentativa de senha em andamento (`in_progress` com lease ativo) bloqueia reenvio de convite com código `P0001`, garantindo preservação total do convite original aberto.
   - **CHECK 16:** Vínculo com aceite já concluído bloqueia reenvio definitivamente com código `P0001`, impedindo criação de novos convites e corrupção do status ativo.

5. **Testes de Concorrência Real Multi-Sessão no PostgreSQL 17 (WSL):**
   - **Cenário 5A (Tentativa Concorrente):** Duas conexões paralelas ao PostgreSQL; a primeira abre transação e adquire advisory lock por 1.5s; a segunda aguarda o lock e é bloqueada com `attempt_in_progress`.
   - **Cenário 5B (Tentativa de Senha vs Reenvio):** Sessão com tentativa ativa bloqueia reenvio concorrente com `P0001`, preservando o convite aberto.
   - **Cenário 5C (Aceite vs Reenvio):** Sessão 1 inicia aceite e consome convite; Sessão 2 tenta reenvio simultâneo; Sessão 2 aguarda o advisory lock e é rejeitada com `P0001` após o commit do aceite, pois a membership já está aceita.
   - **Cenário 5D (Dois Aceites Simultâneos):** Duas sessões disparam aceite com o mesmo token simultaneamente; a Sessão 1 conclui o aceite e a Sessão 2 reconhece o aceite já concluído de forma idempotente, resultando em exatamente 1 registro de pessoa e 1 log de auditoria (zero duplicação).

---

## 2. Diferenciação de Ambientes

### Ambiente Local (Validado)
- **Engine de Banco:** PostgreSQL 17.11 em execução via WSL (`/dev/shm/pgdata`).
- **Migrações:** Todas as migrações até `20261015110000_platform_initial_password_and_acceptance_resumption.sql` aplicadas e validadas.
- **Concorrência Real:** Validados 4 cenários multi-sessão (5A, 5B, 5C, 5D) com locks transacionais e advisory locks cruzados.
- **Compilação e Tipagem:** `npm run build` aprovado com 0 erros de TypeScript e Next.js Turbopack.
- **Suítes Locais Aprovadas:**
  - `tests/platform-owner-auth-adapter.test.ts`: 11/11 aprovados.
  - `tests/platform-owner-invitation-dispatch.test.ts`: 34/34 aprovados.
  - `tests/platform-owner-accept-invite-identity.test.ts`: 13/13 aprovados.
  - `tests/marco2-secure-invitations.test.mjs`: 26/26 aprovados.
  - `tests/platform-initial-password-and-acceptance-resumption.sql`: 16/16 checks aprovados.
  - `tests/platform-owner-invitation-dispatch-coordination.sql`: 14/14 checks aprovados.

### Dependência Concreta de Bloqueio (GoTrue Local)
- **Status do Docker:** O serviço Docker Desktop não está rodando no ambiente local.
- **Impacto:** Não foi possível subir uma instância descartável do Supabase Auth / GoTrue para comprovar empiricamente a resposta exata de `generateLink({ type: 'invite' })` versus `generateLink({ type: 'magiclink' })` para conta criada previamente no PostgreSQL com `email_confirm: false` e sem senha.
- **Mitigação Aplicada:** Adaptador opera em modo `blocked` por padrão, falhando com segurança (*fail-closed*), com chaveamento explícito disponível (`mode: 'verified_invite'` / `'verified_magiclink'`) para quando a validação com a engine real for concluída.

### Ambiente Remoto / Produção (Pendente)
- **Status das Migrações:** As migrações da plataforma (`20261012180000` a `20261015110000`) permanecem **unapplied** no banco remoto.
- **Serviços Externos:** Nenhuma chamada foi realizada ao Supabase Auth remoto, Resend ou APIs de produção.

---

## 3. Fluxo de Autenticação e Aceite Integrado

```mermaid
sequenceDiagram
    autonumber
    actor Op as Operador da Plataforma
    participant Disp as Dispatch / Onboarding
    participant Ada as OwnerAuthAdapter
    participant Auth as Supabase Auth (GoTrue)
    participant Resend as Resend / Email Provider
    actor Owner as Convidado (Primeiro Owner)
    participant Accept as /api/auth/accept-invite
    participant PG as PostgreSQL RPCs

    Op->>Disp: Onboarding / Reenvio de Convite
    Disp->>Ada: createOwnerAuthLinkGenerator (requiresPassword, invitedAuthUserId)
    alt requiresPassword = false (conta existente)
        Ada-->>Disp: URL direta /auth/invite?invitation_token=...
    else requiresPassword = true e mode = 'blocked' (padrao local)
        Ada-->>Disp: null (fail-closed, previne despacho inconsistente)
    else requiresPassword = true e mode validado ('verified_invite'/'verified_magiclink')
        Ada->>Auth: generateLink({ type, email })
        Auth-->>Ada: { hashed_token, user: { id } }
        Ada->>Ada: Valida user.id === invitedAuthUserId
        Ada-->>Disp: URL canônica /auth/invite?invitation_token=...&token_hash=...&type=...
    end

    Disp->>Resend: Envia e-mail com link gerado
    Owner->>Accept: Clica no link, valida token_hash via verifyOtp e define senha
    Accept->>PG: Valida identidade antes de alterar senha
    Accept->>PG: Adquire tentativa exclusiva (platform_acquire_initial_password_attempt)
    Accept->>Auth: updateUser({ password })
    Accept->>PG: Confirma tentativa (platform_confirm_initial_password_attempt)
    Accept->>PG: Conclui aceite atômico (accept_team_invitation)
    Accept-->>Owner: 200 OK (Acesso liberado e redirecionamento para o painel)
```

---

## 4. Próximo Passo Recomendado

- **Validação Isolada do GoTrue Upstream:** Inicializar o Docker localmente para executar um teste com a imagem oficial do Supabase Auth (`supabase/gotrue`), submetendo um usuário previamente registrado e sem confirmação para registrar o comportamento primário com `type: 'invite'` vs `type: 'magiclink'`, habilitando em definitivo o modo validado no adaptador.
