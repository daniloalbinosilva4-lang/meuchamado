# Estado do Projeto — Meu Chamado

**Data de Atualização:** 15 de outubro de 2026
**Branch de Trabalho:** `fase2j-validada`
**HEAD Base:** `889dbba20d8e7000730cf198240d73e7d7421a41`
**Escopo Desta Etapa:** Pacote de Controle Persistente de Senha Inicial e Retomada Segura do Aceite

---

## 1. Visão Geral da Entrega

Esta etapa consolida o controle persistente no PostgreSQL para o fluxo de primeiro owner e convites de equipe, garantindo:
1. **Rastreabilidade de Senha Inicial:** Estado persistente atrelado à identidade Auth e vínculo (`membership_id`), imune a substituição de convite.
2. **Máquina de Estados Estrita:** 4 estados formais (`not_started`, `in_progress`, `confirmed`, `unknown_outcome`).
3. **Proteção Contra Sobrescrita Incerta (Fail-Closed):** Expiração de lease ou falha sem confirmação transita para `unknown_outcome`, bloqueando novas alterações automáticas.
4. **Bloqueio no Aceite:** A RPC `accept_team_invitation` bloqueia qualquer tentativa de aceite enquanto a senha estiver em `in_progress` ou `unknown_outcome`, mesmo que o convite possua `requires_password = false`. Contas preexistentes legítimas continuam aceitando normalmente.
5. **Reenvio Seguro:** A RPC `platform_replace_church_owner_invitation_with_dispatch` bloqueia o reenvio durante tentativa em andamento com lease ativo (sem revogar o convite anterior); se o lease estiver expirado, marca `unknown_outcome` e não autoriza nova redefinição de senha.
6. **Retomada Idempotente:** A RPC `platform_get_team_invitation_resumption_state` reconhece aceites concluídos (inclusive com validade temporal expirada), diferencia histórico de convites pendentes e reflete o `password_state` real.

---

## 2. Diferenciação de Ambientes

### Ambiente Local (Validado)
- **Engine:** PostgreSQL 17.11 (WSL / `docker-desktop`).
- **Migração:** `supabase/migrations/20261015110000_platform_initial_password_and_acceptance_resumption.sql` aplicada e validada com sucesso em conjunto com todas as migrações anteriores da plataforma.
- **Isolamento de Testes:** Execução 100% transacional com `BEGIN ... ROLLBACK`, sem resíduos no banco.
- **Concorrência Real:** Validada entre duas conexões independentes concorrentes no PostgreSQL, comprovando serialização por advisory lock e bloqueio com `attempt_in_progress`.
- **Compilação e Tipagem:** `npm run build` aprovado sem erros no Next.js 16.2.10 (Turbopack).

### Ambiente Remoto / Produção (Pendente)
- **Status das Migrações:** As migrações da plataforma (`20261012180000` a `20261015110000`) permanecem **unapplied** no Supabase remoto/produção.
- **Serviços Externos:** Nenhuma chamada foi feita ao Supabase Auth (GoTrue), Resend ou qualquer provedor de mensageria externa.
- **Feature Flags / Permissões:** Inalteradas em produção.

---

## 3. Detalhamento Arquitetural das Correções

### 3.1. Preservação de Contratos e Isolamento
- As versões prévias de `accept_team_invitation` (`20261012193000`) e `platform_replace_church_owner_invitation_with_dispatch` (`20261013200000`) foram integralmente preservadas em suas travas:
  - Locks advisory de serialização por usuário (`church_member_user_lock:target_auth_user_id`).
  - Locks de linha em cascata (`for update` / `for share`).
  - Revalidações estritas de `clock_timestamp()` para lease, cooldown e expiração após tomada dos locks.
  - Exclusividade de igreja por usuário e integridade de perfil e entidade `people`.

### 3.2. Bloqueio no Aceite para Senha Incerta
- Em `accept_team_invitation`:
  - Consulta `church_team_initial_password_intents` para `target_membership.id`.
  - Se `state in ('in_progress', 'unknown_outcome')`, rejeita com `errcode = 'P0001', message = 'invalid invitation'`.
  - Impede que um convite reenviado com `requires_password = false` ignore a pendência de reconciliação.

### 3.3. Reenvio com Travamento Pré-Escrita
- Em `platform_replace_church_owner_invitation_with_dispatch`:
  - Se `target_intent.state = 'in_progress'` e `lease_expires_at > clock_timestamp()`: rejeita imediatamente com `errcode = 'P0001', message = 'initial_password_attempt_in_progress'`. Como a rejeição ocorre antes do `UPDATE` de revogação, o convite anterior permanece aberto e válido.
  - Se `lease_expires_at <= clock_timestamp()`: transita para `unknown_outcome` com motivo `lease_expired_on_resend` e define `v_effective_requires_password := false`.

### 3.4. RPC de Retomada e Distinção Histórica
- Em `platform_get_team_invitation_resumption_state`:
  - **Convite Consumido:** Comprova aceite mesmo se `expires_at <= clock_timestamp()`, desde que `accepted_by_auth_user_id` coincida, o vínculo esteja aceito e ativo, e a igreja ativa.
  - **Convite Pendente:** Se `expires_at <= clock_timestamp()`, rejeita com `invitation_expired`.
  - **Estado de Senha:** Nunca retorna `password_state = 'confirmed'` por inferência de vínculo; reporta o estado real de `church_team_initial_password_intents` ou `not_required` para contas preexistentes.
  - **Bloqueio de Retomada:** Bloqueia retomada para novo aceite se a senha estiver em `in_progress` ou `unknown_outcome`.

---

## 4. Cobertura de Testes e Evidências

1. **`tests/platform-initial-password-and-acceptance-resumption.sql` (14/14 APROVADOS):**
   - `CHECK_1A_ANON_BLOQUEADO_OK`: Bloqueio estrito de role `anon` nas 4 novas RPCs.
   - `CHECK_1B_AUTHENTICATED_BLOQUEADO_OK`: Bloqueio de role `authenticated`.
   - `CHECK_1C_SERVICE_ROLE_ENCAPSULAMENTO_OK`: `service_role` possui `EXECUTE`, mas zero acesso direto à tabela de controle.
   - `CHECK_2_FIXTURE_SETUP_OK`: Setup da fixture multitenant.
   - `CHECK_3_AQUISICAO_CONCORRENTE_BLOQUEADA_OK`: Lease ativo bloqueia 2ª aquisição com `attempt_in_progress`.
   - `CHECK_4_CONFIRMACAO_E_IDEMPOTENCIA_OK`: Confirmação idempotente com `attempt_id` correto.
   - `CHECK_5_CONFIRMACAO_CONFLITANTE_REJEITADA_OK`: `attempt_id` divergente rejeitado com `attempt_mismatch`.
   - `CHECK_6_EXPIRACAO_FAIL_CLOSED_OK`: Lease expirado transita para `unknown_outcome` e bloqueia tentativas automáticas.
   - `CHECK_7_PERSISTENCIA_NO_REENVIO_E_BLOQUEIO_IN_PROGRESS_OK`: Reenvio gera `requires_password = false` para confirmed/unknown, bloqueia durante `in_progress` e preserva convite anterior.
   - `CHECK_8_BLOQUEIO_E_ACEITE_LEGITIMO_OK`: Bloqueio de aceite em `unknown_outcome`/`in_progress`; sucesso para conta preexistente e conta com senha confirmada.
   - `CHECK_9_ACEITE_REPETIDO_IDEMPOTENTE_OK`: Aceite repetido pelo mesmo usuário é idempotente, sem duplicar auditoria ou pessoas.
   - `CHECK_10_RESUMPTION_HISTORICO_E_BLOQUEIOS_OK`: Consulta histórica reconhece aceite concluído mesmo após `expires_at`, reporta `not_required` para preexistente e bloqueia `unknown_outcome`.
   - `CHECK_11_FALHA_INTERMEDIARIA_ROLLBACK_COMPROVADO_OK`: Subtransação abortada reverte integralmente modificações parciais.
   - `CHECK_12_TOKEN_REVOGADO_REJEITADO_OK`: Token revogado rejeitado com `P0001`.
   - `CHECK_13_USUARIO_DIVERGENTE_REJEITADO_OK`: Usuário divergente no aceite rejeitado com `P0001`.
   - `CHECK_14_VINCULO_SUSPENSO_NAO_REATIVA_OK`: Vínculo suspenso não é reativado por aceite repetido.

2. **Concorrência Real entre Duas Sessões Independentes (APROVADO):**
   - Execução em background com duas conexões simultâneas ao PostgreSQL 17.
   - Sessão 2 serializou no advisory lock e recebeu `attempt_in_progress`.

3. **Suíte Pré-existente Afetada (14/14 APROVADOS):**
   - `tests/platform-owner-invitation-dispatch-coordination.sql` executado sem regressões.

4. **Suítes de Aplicação e Auth (66/66 APROVADOS):**
   - `tests/marco2-secure-invitations.test.mjs` (26 testes)
   - `tests/platform-owner-accept-invite-identity.test.ts` (6 testes)
   - `tests/platform-owner-invitation-dispatch.test.ts` (34 testes)

5. **Build de Produção:**
   - `npm run build` gerou artefatos estáticos e dinâmicos com zero avisos de tipo ou linter.

---

## 5. Limitações Conhecidas e Dependências

- **Integração Auth (GoTrue):** A camada PostgreSQL está pronta e resiliente contra resultados desconhecidos. O próximo passo de integração requer ligar o serviço TypeScript (`owner-invitation-dispatch.ts`, `accept-invite/logic.ts` e páginas de aceite) às novas RPCs de controle de tentativa (`platform_acquire_initial_password_attempt`, `platform_confirm_initial_password_attempt`, `platform_record_initial_password_attempt_unknown` e `platform_get_team_invitation_resumption_state`).
- **Ambiente Remoto:** Nenhuma migração ou execução foi efetuada em banco remoto ou na nuvem Supabase.

---

## 6. Próximo Pacote Previsto

- **Pacote:** Integração TypeScript do Controle de Senha Inicial e Retomada na UI.
- **Alvo:** Consumir as novas RPCs server-side na rota `/api/auth/accept-invite` e na página `/aceitar-convite`, garantindo o ciclo seguro: `acquire` → `updateUser` → `confirm` (ou `record_unknown`) → `accept`.
