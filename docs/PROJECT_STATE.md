# Estado do Projeto — Meu Chamado

- **Data de Atualização:** 16 de outubro de 2026
- **Branch de Trabalho:** `fase2j-validada`
- **HEAD Base:** `7c301426d38d362068f8dae3f53ab4730ce7f41c`
- **Escopo Desta Etapa:** Pacote — Saneamento documental e preflight remoto (Fase 2J) (`docs/ROTEIRO_HOMOLOGACAO_REMOTA.md`, `docs/PROJECT_STATE.md`)

---

## 1. Visão Geral da Entrega

Esta etapa concluiu a homologação ponta a ponta em navegador real (Google Chrome via CDP nativo) com infraestrutura local descartável completa (PostgreSQL 17, GoTrue v2.197.0, PostgREST v16.4 e servidor Next.js em produção local), sem enfraquecimento de ACLs, sem bypass de autenticação e sem simulação de chamadas do navegador.

### Principais Realizações e Ajustes:

1. **Homologação Autenticada no Navegador Real (12/12 Cenários Aprovados):**
   - **Cenário 1 — Login e Acesso:** Operador ativo sem vínculo de igreja faz login via formulário e acessa `/platform/churches` no Chrome real (4.45s).
   - **Cenário 2 — Negação de Acesso:** Usuário comum e operador suspenso recebem tela de acesso restrito e negação HTTP 403 (13.64s).
   - **Cenário 3 — Criação de Igreja na UI:** Operador preenche formulário real de criação de igreja, gerando exatamente 1 igreja, 1 membro e despachando convite capturado no gateway de e-mails local (4.26s).
   - **Cenário 4 — Aceite de Convite e Definição de Senha:** Link de convite capturado é aberto em sessão limpa de navegador, nova senha definida e submetida com sucesso, transicionando o membro para `active` (4.26s).
   - **Cenário 5 — Login do Novo Gestor:** Novo gestor faz login com a senha recém-definida e acessa o painel `/central-pastoral` sem impedimentos (3.85s).
   - **Cenário 6 — Idempotência ao Reabrir Convite Consumido:** Reabertura do link já aceito é redirecionada com segurança via `platform_get_team_invitation_resumption_state` sem duplicar membresias (4.42s).
   - **Cenário 7 — Reenvio com Cooldown e Invalidação:** Tentativa imediata de reenvio bloqueada com HTTP 429 (`coordination_cooldown`). Após expiração do cooldown, novo convite gerado com revogação do token anterior (4.91s).
   - **Cenário 8 — Bloqueio de Reenvio Pós-Aceite:** Tentativa de reenvio para gestor com vínculo ativo rejeitada com HTTP 409 (`already_accepted`) (0.18s).
   - **Cenário 9 — Proteção Contra Sequestro de Sessão / Conta Divergente:** Usuário comum autenticado tentando consumir convite destinado ao gestor de outra igreja é barrado com HTTP 403 (`identity_mismatch`), preservando o vínculo do gestor original intacto (7.78s).
   - **Cenário 10 — Idempotência na Criação:** Replay seguro com mesma chave de idempotência retorna HTTP 200 Replay (`idempotentReplay: true`) e mesma igreja; envio com payload conflitante sob a mesma chave rejeitado com HTTP 409 (0.98s).
   - **Cenário 11 — Isolamento entre Gestores e Plataforma:** Gestor de igreja autenticado recebe HTTP 403 ao tentar requisitar rotas da plataforma (`/api/platform/churches`) (4.89s).
   - **Cenário 12 — Responsividade e Layout:** Validação de renderização e visibilidade condicional nos viewports Desktop (1280px — tabela visível) e Mobile (375px — cartões visíveis e sem overflow horizontal) (3.85s).

2. **Integridade Estrita de ACLs e Segurança de Dados:**
   - O banco descartável foi reconstruído a partir do baseline e das migrations oficiais na ordem estrita (`20261012180000` a `20261015110000`).
   - Todas as 16 verificações de ACLs foram confirmadas, mantendo o acesso direto da `service_role` restrito exclusivamente a `SELECT` na tabela `platform_operators` (conforme explicitamente concedido pela migration 1) e estritamente revogados todos os privilégios diretos da `service_role` nas tabelas `platform_church_onboardings`, `platform_onboarding_auth_intents`, `platform_church_owner_invitation_dispatches` e `church_team_initial_password_intents`.
   - Operadores de plataforma sintéticos de teste foram cadastrados exclusivamente via SQL administrativo de setup no banco descartável, enquanto a aplicação e os testes operaram sob os papéis e identidades canônicos (`authenticated`, `service_role` e `anon`).
   - As consultas de listagem e verificação na aplicação foram ajustadas para consultar tabelas de domínio acessíveis (`churches`, `church_memberships`, `church_team_invitations`, `people`), preservando o isolamento das tabelas internas de plataforma.

3. **Correção de Sequestro de Sessão no Aceite (`src/app/api/auth/accept-invite/logic.ts`):**
   - O handler de aceite agora inspeciona preventivamente `supabase.auth.getUser()`. Se já existir uma sessão autenticada ativa no navegador, não executa `verifyOtp` com o hash do token de terceiro, preservando a identidade da sessão corrente e acionando o bloqueio seguro de divergência (HTTP 403 `identity_mismatch`).

4. **Robustez, Cancelamento Ativo e Teardown Automático:**
   - Suíte configurada com cancelamento ativo via `AbortController`, limites reais por etapa (10s para diagnóstico, 30s para navegação/elementos, 90s por cenário, 5 minutos global).
   - Logs de execução com carimbos `[INÍCIO]`, `[CONCLUÍDO]` e duração individual sanitizada (sem tokens, senhas, cookies ou dados pessoais).
   - Teardown garantido em bloco `finally`, eliminando processos zumbis (Chrome, Next.js, Gateway de e-mails e profiles temporários).

---

## 2. Diferenciação Factual dos Testes Executados

- **Navegador Real Ponta a Ponta (Google Chrome via CDP):**
  - **Status:** **100% Concluído e Aprovado** na suíte `tests/platform-authenticated-browser.test.ts`.
  - Sessão real autenticada no navegador com interações completas no DOM (preenchimento de inputs, submissão de formulário, transições de rotas `/entrar`, `/platform/churches`, `/aceitar-convite`, `/central-pastoral`).
- **Handlers com Supabase e PostgREST Locais:**
  - **Status:** **100% Concluído e Aprovado** contra PostgreSQL 17 real, GoTrue real e PostgREST real rodando em containers Docker locais dedicados.
  - RPCs atômicas executadas com sucesso (`platform_onboard_church_with_owner`, `platform_claim_owner_invitation_dispatch_lease`, `platform_record_owner_invitation_dispatch_attempt`, `platform_get_team_invitation_resumption_state`).
- **Ambiente Remoto:**
  - **Status:** **Não executado nesta rodada** (por definição de escopo). Roteiro completo e estratégia conservadora de rollback descritos em `docs/ROTEIRO_HOMOLOGACAO_REMOTA.md`.

---

## 3. Matriz de Resultados das Suítes Locais

| Suíte de Testes | Arquivo | Resultado |
| :--- | :--- | :--- |
| Homologação Autenticada Real (12 Cenários) | `tests/platform-authenticated-browser.test.ts` | **1/1 aprovado — 12 cenários concluídos (100%)** |
| Homologação Visual Inicial & CDP | `tests/platform-visual-homologation.test.ts` | **8/8 aprovados (100%)** |
| Criação de Igreja e Reenvio | `tests/platform-church-creation-and-resend.test.ts` | **15/15 aprovados (100%)** |
| Convites Seguros (Regressão Marco 2) | `tests/marco2-secure-invitations.test.mjs` | **26/26 aprovados (100%)** |
| ESLint Específico | Arquivos alterados em `src/` | **0 erros, 0 warnings** |
| Build de Produção | `node tests/build-local.mjs` (Next.js Turbopack) | **Compilado com sucesso (Exit 0)** |

---

## 4. Próxima Ação

- O pacote de homologação autenticada local está integralmente aprovado.
- Seguir o roteiro em `docs/ROTEIRO_HOMOLOGACAO_REMOTA.md` quando o operador autorizar a publicação e homologação no ambiente remoto.

---

## 5. Auditoria de Continuidade — 16 de outubro de 2026

- A auditoria local confirmou que `next.config.ts` injetava variáveis de servidor no campo `env`, o que poderia incluir chaves administrativas do Supabase e a chave da API de e-mail no bundle do navegador. O campo foi removido; as rotas de servidor continuam lendo `process.env` diretamente.
- Foi acrescentado `tests/next-config-secrets.test.mjs`, que impede a reintrodução das chaves de servidor no `next.config.ts`.
- A revisão dos contratos de convite, identidade, retomada, reenvio e despacho não encontrou nova divergência entre rotas e RPCs versionadas. A elegibilidade de Auth no reenvio, os resultados ambíguos de timeout e o isolamento entre igrejas permanecem cobertos pela homologação local autenticada anterior; essa bateria não foi repetida porque a correção não alterou esses fluxos.
- Validações desta continuidade: teste de regressão do `next.config.ts` aprovado e `node tests/build-local.mjs` aprovado (Next.js 16.2.10).
- Bloqueio conhecido para um commit automático: `npx tsc --noEmit --incremental false` e `npm run lint` continuam falhando em testes preexistentes de backup/plataforma, sem relação com a correção de configuração. O build de produção, que valida o código do aplicativo, concluiu com sucesso.
- Pendência de isolamento: a evidência local anterior cobre dois gestores de igrejas distintas; a homologação equivalente com identidades e dados remotos reais permanece pendente de autorização e não foi executada nesta continuidade.

---

## 6. Homologação Multi-tenant Local A/B — 16 de outubro de 2026

- A suíte `tests/platform-multitenant-isolation.test.ts` reconstruiu um laboratório descartável com PostgreSQL, GoTrue e PostgREST locais; aplicou o baseline versionado e as seis migrations da plataforma. Os recursos `mc-test-*` e a rede `mc-test-net` foram removidos ao final.
- Foram criadas Igreja A e Igreja B, cada uma com gestor `pastor`, pessoa, ministério, vínculo ministerial, próximo passo e convite sintéticos. As operações que simulam usuários usaram JWTs individuais emitidos pelo GoTrue local; a credencial administrativa foi restrita ao preparo e à conferência final do estado.
- A e B leram apenas os próprios dados autorizados. Leituras cruzadas de pessoas, ministérios, vínculos ministeriais e próximos passos retornaram HTTP 200 com conjunto vazio por RLS. Cada gestor também recebeu apenas o próprio `church_membership`.
- Escritas cruzadas em pessoa e ministério, e a tentativa de trocar `church_id`, retornaram HTTP 200 sem linhas afetadas por RLS; a criação de vínculo ministerial da Igreja B pelo gestor A recebeu HTTP 400. A inspeção administrativa local comprovou que pessoa, igreja, ministério e contagem de vínculos da outra igreja permaneceram intactos.
- Convites de outra igreja não foram expostos (HTTP 200 com conjunto vazio por RLS). As duas sessões SSR autenticadas receberam HTTP 403 em `/api/platform/churches`.
- Não houve vazamento de conteúdo sensível nas respostas ou logs do teste. A homologação remota com identidades/dados reais continua pendente de autorização; não foi acessado nenhum ambiente remoto.

---

## 7. Saneamento Documental e Preflight Remoto — 16 de outubro de 2026

- **Saneamento Documental Concluído**:
  - `docs/ROTEIRO_HOMOLOGACAO_REMOTA.md` foi corrigido para refletir com exatidão as 6 migrations oficiais:
    1. Nome corrigido de `platform_church_onboarding_auth_intents` para `platform_onboarding_auth_intents` (Migration 3).
    2. Nome corrigido de `team_invitation_initial_passwords` para `church_team_initial_password_intents` (Migration 6).
    3. Removida menção à tabela inexistente de tentativas de despacho (`attempts` / `platform_church_owner_invitation_attempts`); o controle reside unicamente em `platform_church_owner_invitation_dispatches` (`current_attempt_id`) (Migration 5).
    4. Corrigida a exigência de permissões RPC: funções administrativas têm execução restrita a `service_role` (`GRANT EXECUTE TO service_role`), com privilégios revogados de `public`, `anon` e `authenticated`.
    5. Corrigida a declaração de ACLs de `platform_operators`: a migration 1 concede `SELECT` a `service_role`, enquanto as demais tabelas de controle têm acesso direto totalmente revogado para `service_role`.
- **Preflight Remoto (Strictly Read-Only)**:
  - **Identidade do Projeto**: Confirmada referência `tzhtvtgzxlfdmeupcgpg` (`Meu Chamado`, `https://tzhtvtgzxlfdmeupcgpg.supabase.co`).
  - **Status de Conexão Direta ao Banco Remoto**: Bloqueada / Indisponível no ambiente de execução. Não há `DATABASE_URL`, `SUPABASE_DB_PASSWORD` ou token administrativo CLI (`SUPABASE_ACCESS_TOKEN`) configurados no ambiente local. Conforme protocolo fail-closed, nenhuma credencial sensível foi solicitada em texto e nenhum contorno de segurança foi tentado.
  - **Evidências Comprovadas do Baseline de Referência (`schema_remoto.sql`)**:
    - **Tabelas Dependentes**: Comprovada a presença e conformidade estrutural de `public.churches`, `public.church_memberships`, `public.church_team_invitations`, `public.church_team_audit_logs` e `auth.users`.
    - **Unicidade de `church_memberships(id, church_id)`**: Comprovada a existência da constraint `church_memberships_id_church_unique` (`UNIQUE (id, church_id)`), necessária para as chaves estrangeiras compostas das migrations 2, 5 e 6.
    - **Extensões e UUID**: `gen_random_uuid()` disponível e utilizado no PostgreSQL 17.
    - **Owners e RLS**: Tabelas de domínio pertencem a `postgres` e possuem RLS ativada.
  - **Validação do Estado Remoto ao Vivo (Script de Preflight)**:
    - Conforme diretriz de rigor técnico, não se afirma a ausência ou presença de objetos na base remota atual exclusivamente com base em arquivos locais.
    - Foi elaborado o script SQL de diagnóstico estritamente read-only [`scripts/preflight-remoto-fase2j.sql`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/preflight-remoto-fase2j.sql), pronto para execução no SQL Editor do Supabase Dashboard.
    - O script audita em tempo real: histórico em `supabase_migrations.schema_migrations`, detecção de colisões para as 5 tabelas e 14 RPCs da plataforma, validação de constraints, integridade de `auth.users` e verificação de privilégios da sessão.
  - **Privilégios Necessários para Execução Futura**:
    - **Privilégios Efetivos Necessários**: O executor das migrations deve atuar como owner do schema `public` / role `postgres` (ou `supabase_admin`), possuindo privilégios para executar DDL (`CREATE TABLE`, `CREATE FUNCTION`), alterar ownership (`ALTER ... OWNER TO postgres`), gerenciar RLS (`ENABLE/FORCE ROW LEVEL SECURITY`) e conceder/revogar privilégios (`GRANT/REVOKE ... TO service_role`).
    - **Privilégios Pendentes de Comprovação**: O papel efetivo da sessão remota e a confirmação de superuser/ownership dependem da execução da Seção 1 do script de diagnóstico no SQL Editor do Supabase.
- **Validação da Estratégia de Implantação e Rollback**:
  - Sequência estrita validada: `20261012180000` -> `20261012193000` -> `20261012213000` -> `20261012220000` -> `20261013200000` -> `20261015110000`.
  - Plano de recuperação conservador pós-migration 6 (fail-closed, sem downgrade de RPC que retire validações de identidade pré-senha, sem updates massivos de status incerto e preferência por forward-fix) ratificado.
  - Nenhuma migration foi aplicada e nenhum dado remoto foi alterado.
