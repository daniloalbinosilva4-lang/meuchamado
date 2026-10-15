# Estado do Projeto — Meu Chamado

- **Data de Atualização:** 15 de outubro de 2026
- **Branch de Trabalho:** `fase2j-validada`
- **HEAD Base:** `317f4cf8bd7e14d297bc94696ae373b9f366cf28`
- **Escopo Desta Etapa:** Pacote de Integração do Controle de Senha Inicial e Retomada Segura do Aceite (`logic.ts`, `page.tsx`, testes comportamentais e documentação)

---

## 1. Visão Geral da Entrega

Esta etapa conclui a integração da camada de aplicação e interface com as RPCs PostgreSQL de controle de senha inicial e retomada do aceite (`20261015110000_platform_initial_password_and_acceptance_resumption.sql`), estabelecendo garantias estritas de segurança, atomicidade e idempotência:

1. **Validação Estrita de Identidade Antes de Senha:**
   - Server-side lookup em `church_team_invitations` usando o digest do token do cookie.
   - Comparação obrigatória entre `invited_auth_user_id` e a sessão autenticada (`user.id`).
   - Bloqueio imediato com 403 e cookie limpo em caso de divergência de conta, sem chamar `updateUser` ou registrar tentativa.

2. **Consulta Server-Side de Retomada (`platform_get_team_invitation_resumption_state`):**
   - Se `is_already_accepted = true`: retorna 200 imediatamente (idempotente) com sucesso, sem chamar `updateUser` nem mutar banco.
   - Se `password_state in ('in_progress', 'unknown_outcome')`: rejeita com 409, preservando o cookie do convite para recuperação e bloqueando qualquer mutação em Auth ou vínculo.

3. **Aquisição Exclusiva de Tentativa (`platform_acquire_initial_password_attempt`):**
   - Chamada antes de qualquer invocação de `supabase.auth.updateUser`.
   - Adquire lease temporal (60 segundos) sob advisory lock atrelado ao `membership_id`.
   - Submissões concorrentes são bloqueadas com 409 (`attempt_in_progress`) antes de alcançar o Supabase Auth.

4. **Tratamento de Falha e Ambiguidade em Auth (`platform_record_initial_password_attempt_unknown`):**
   - Timeout de rede ou exceção não tratada durante `updateUser` não dispara repetições cegas.
   - O estado da tentativa é registrado no PostgreSQL como `unknown_outcome`, e a resposta retorna 503 com cookie preservado (`clearCookie = false`).

5. **Confirmação Atômica de Senha (`platform_confirm_initial_password_attempt`):**
   - Executada com o `attempt_id` adquirido.
   - **Mitigação de Resposta Perdida:** Se a chamada RPC de confirmação falhar por timeout ou erro transitório, o fluxo consulta `platform_get_team_invitation_resumption_state`. Se o estado persistido constar como `confirmed`, o fluxo prossegue com segurança ao aceite; se não for comprovado, retorna 503 sem repetir `updateUser`.

6. **Aceite Atômico e Resiliente (`accept_team_invitation`):**
   - Executado após a confirmação comprovada da senha (ou diretamente para contas preexistentes).
   - **Mitigação de Resposta Perdida no Aceite:** Se `accept_team_invitation` sofrer timeout ou resposta perdida após o commit, uma consulta de verificação à RPC de retomada reconhece `is_already_accepted = true` e conclui a requisição com 200, evitando duplicações ou falsos erros.

7. **Interface do Usuário e Experiência de Aceite (`/aceitar-convite`):**
   - Reconhecimento precoce de convite já aceito pelo titular autenticado, redirecionando para `/central-pastoral`.
   - Bloqueio claro na interface quando `password_state === 'in_progress'` ou `'unknown_outcome'`, com mensagens orientadoras que preservam o convite sem expor detalhes internos.
   - Ajuste automático de `requiresPassword = false` quando a senha já tiver sido confirmada em tentativa anterior.

---

## 2. Diferenciação de Ambientes

### Ambiente Local (Validado)
- **Engine:** PostgreSQL 17.11 (WSL / `docker-desktop`).
- **Migrações:** Todas as migrações até `20261015110000_platform_initial_password_and_acceptance_resumption.sql` aplicadas e validadas.
- **Concorrência Real:**
  - Duas sessões concorrentes no PostgreSQL comprovaram a serialização por advisory lock e bloqueio com `attempt_in_progress`.
  - Casos de disputa (tentativa vs reenvio, aceite vs reenvio, duplo aceite) validados na suíte SQL e de aplicação.
- **Compilação e Tipagem:** `npm run build` aprovado com 0 erros de TypeScript e Next.js Turbopack.
- **Suítes Locais:** 100% de aprovação (73 testes unitários e de integração + 14 checks SQL no PostgreSQL + concorrência real).

### Ambiente Remoto / Produção (Pendente)
- **Status das Migrações:** As migrações da plataforma (`20261012180000` a `20261015110000`) permanecem **unapplied** no banco remoto.
- **Serviços Externos:** Nenhuma chamada foi realizada ao Supabase Auth (GoTrue), Resend ou provedores externos.
- **Feature Flags / Permissões:** Permissões remotas inalteradas.

---

## 3. Ordem de Execução e Papéis das RPCs

```mermaid
sequenceDiagram
    autonumber
    actor User as Convidado / Browser
    participant API as /api/auth/accept-invite (logic.ts)
    participant Auth as Supabase Auth (GoTrue)
    participant PG as PostgreSQL RPCs

    User->>API: POST { displayName, password } + Cookie
    API->>API: 1. Valida Mesma Origem (CSRF)
    API->>Auth: 2. Verifica OTP se pendente (_mc_otp_hash)
    API->>Auth: 3. Obtém Sessão Atual (getUser)
    API->>PG: 4. Valida Estado Básico (get_team_invitation_state)
    API->>PG: 5. Valida Identidade do Destinatário (church_team_invitations)
    Note over API: Rejeita 403 se invited_auth_user_id != user.id

    API->>PG: 6. Consulta Retomada (platform_get_team_invitation_resumption_state)
    alt is_already_accepted = true
        API-->>User: Retorna 200 (sucesso imediato, limpa cookie)
    else password_state in ('in_progress', 'unknown_outcome')
        API-->>User: Retorna 409 (bloqueia mutação, preserva cookie)
    end

    opt Requer Senha e Estado = not_started
        API->>PG: 7. Adquire Tentativa (platform_acquire_initial_password_attempt)
        alt Concorrência ou Lease Ativo
            API-->>User: Retorna 409 (attempt_in_progress, preserva cookie)
        end
        API->>Auth: 8. Executa updateUser({ password, display_name })
        alt Timeout / Falha Ambígua no Auth
            API->>PG: 9a. Registra Unknown (platform_record_initial_password_attempt_unknown)
            API-->>User: Retorna 503 (preserva cookie, sem repetição)
        else Sucesso no Auth
            API->>PG: 9b. Confirma Tentativa (platform_confirm_initial_password_attempt)
            alt Resposta Perdida / Timeout na Confirmação
                API->>PG: 9c. Reconsulta Retomada para confirmar persistência
            end
        end
    end

    API->>PG: 10. Aceita Convite (accept_team_invitation)
    alt Resposta Perdida / Timeout no Aceite
        API->>PG: 11. Reconsulta Retomada (reconhece se commit concluiu)
    end
    API-->>User: Retorna 200 (Acesso finalizado com sucesso, limpa cookie)
```

---

## 4. Cobertura de Testes e Evidências

1. **`tests/platform-owner-accept-invite-identity.test.ts` (13/13 APROVADOS):**
   - 1. Sessão de usuário B com convite de A: rejeição com 403, 0 `updateUser` e 0 aceite.
   - 2. Sessão de A com convite de A: inicialização normal com ordem estrita de execução.
   - 3. Falha na consulta server-side do destinatário: retorno 503 e 0 alteração de senha.
   - 4. Destinatário ausente ou inválido: bloqueio com 400 e 0 alteração de senha.
   - 5. Conta existente sem necessidade de senha (`requires_password=false`): 0 alteração de senha e aceite direto.
   - 6. Submissão concorrente: aquisição bloqueada retorna 409 e 0 chamadas a `updateUser`.
   - 7. Senha confirmada anteriormente com aceite pendente: prossegue diretamente ao aceite sem reexecutar `updateUser`.
   - 8. Auth com resultado desconhecido: timeout em `updateUser` grava `unknown_outcome` no PostgreSQL e bloqueia aceite sem repetição automática.
   - 9. Confirmação PostgreSQL com resposta perdida: consulta de retomada constata `confirmed` no banco e conclui o aceite.
   - 10. Aceite com resposta perdida: consulta de retomada reconhece aceite concluído e retorna 200.
   - 11. Bloqueio em `in_progress` e `unknown_outcome`: rejeição com 409, 0 `updateUser`, 0 aceite e cookie preservado.
   - 12. Ausência de repetição de `updateUser` se confirmação não puder ser comprovada no banco.
   - 13. POST route handler rejeita request com origem inválida (CSRF).

2. **`tests/marco2-secure-invitations.test.mjs` (26/26 APROVADOS):**
   - Compatibilidade total com asserções estáticas e comportamentais do Marco 2.
   - Preservação de cookies em falhas corrigíveis e limpeza estrita em falhas definitivas.
   - Garantia de que tokens brutos nunca vazam para componentes cliente ou respostas JSON.

3. **`tests/platform-owner-invitation-dispatch.test.ts` (34/34 APROVADOS):**
   - Coordenação de despacho, substituição atômica, cooldown, leases e idempotência.

4. **`tests/platform-initial-password-and-acceptance-resumption.sql` (14/14 Checks Aprovados no PostgreSQL 17):**
   - Bloqueio por papéis (`anon`, `authenticated`, `service_role`).
   - Aquisição de tentativa concorrente, expiração fail-closed e idempotência.
   - Persistência no reenvio, bloqueio durante `in_progress` e `unknown_outcome`.
   - Rollback comprovado de efeitos parciais em falha intermediária.

5. **Concorrência Real entre Conexões Paralelas:**
   - Validada com duas conexões simultâneas via PostgreSQL: a segunda conexão aguardou o advisory lock e foi rejeitada com `attempt_in_progress`.

6. **Compilação Next.js:**
   - `npm run build` aprovado sem erros de compilação ou de tipos TypeScript.

---

## 5. Limitações Conhecidas

- **Geração de Link Auth para Primeiro Owner:** O comportamento do GoTrue/Supabase Auth na geração de links com `type: 'invite'` para usuários já criados sem senha e não confirmados depende de teste real isolado com o serviço remoto.
- **Ambiente Remoto:** Nenhuma migração ou chamada foi executada em produção.

---

## 6. Próximo Pacote Previsto

- **Pacote:** Homologação Remota e Ensaio Ponta a Ponta do Onboarding de Primeiro Owner.
- **Alvo:** Validação em ambiente de staging / homologação da esteira completa: criação de igreja via onboarding → geração de credenciais/link → entrega de e-mail → definição de senha inicial com controle persistente → aceite do vínculo e primeiro acesso.
