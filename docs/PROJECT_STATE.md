# Estado do Projeto — Meu Chamado

- **Data de Atualização:** 16 de outubro de 2026
- **Branch de Trabalho:** `fase2j-validada`
- **HEAD Base:** `a43b395d985a6ff1a052e448b1d9bf16c87cfd72`
- **Escopo Desta Etapa:** Pacote de Preparação Operacional para Produção (Fase 2J) (`docs/ROTEIRO_HOMOLOGACAO_REMOTA.md`, `docs/PROJECT_STATE.md`)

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

## 7. Consolidação Final do Preflight Remoto e Saneamento Documental — 16 de outubro de 2026

- **Saneamento Documental Concluído e Versionado**:
  - `docs/ROTEIRO_HOMOLOGACAO_REMOTA.md` totalmente saneado e alinhado com as 6 migrations oficiais:
    1. Nome corrigido de `platform_church_onboarding_auth_intents` para `platform_onboarding_auth_intents` (Migration 3).
    2. Nome corrigido de `team_invitation_initial_passwords` para `church_team_initial_password_intents` (Migration 6).
    3. Removida menção à tabela inexistente de tentativas de despacho (`attempts` / `platform_church_owner_invitation_attempts`); o controle reside unicamente em `platform_church_owner_invitation_dispatches` (`current_attempt_id`) (Migration 5).
    4. Corrigida a exigência de permissões RPC: funções administrativas têm execução restrita a `service_role` (`GRANT EXECUTE TO service_role`), com privilégios revogados de `public`, `anon` e `authenticated`.
    5. Corrigida a declaração de ACLs de `platform_operators`: a migration 1 concede `SELECT` a `service_role`, enquanto as demais tabelas de controle têm acesso direto totalmente revogado para `service_role`.
  - Script de diagnóstico [`scripts/preflight-remoto-fase2j.sql`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/preflight-remoto-fase2j.sql) corrigido para utilizar as colunas canônicas `version` e `name` em `supabase_migrations.schema_migrations` (eliminando o uso inválido de `inserted_at`).

- **Diferenciação Estrita: Validação Local vs. Evidência Remota Real**:
  1. **Evidências Locais Homologadas (Docker Descartável & Chrome CDP)**:
     - 12/12 cenários autenticados no navegador real (Chrome via CDP) aprovados (`tests/platform-authenticated-browser.test.ts`).
     - Isolamento multi-tenant A/B estrito e 16 verificações de ACLs aprovadas em contêineres locais isolados (`tests/platform-multitenant-isolation.test.ts`).
  2. **Evidências Remotas Comprovadas em Tempo Real (SQL Editor no Supabase `tzhtvtgzxlfdmeupcgpg`)**:
     - **Histórico de Migrations**: Nenhuma das seis migrations da Fase 2J (`20261012180000` a `20261015110000`) consta no histórico remoto (`supabase_migrations.schema_migrations`).
     - **Ausência de Conflitos de Tabelas**: Nenhuma das 5 tabelas internas (`platform_operators`, `platform_church_onboardings`, `platform_onboarding_auth_intents`, `platform_church_owner_invitation_dispatches`, `church_team_initial_password_intents`) existe no schema `public`.
     - **Ausência de Conflitos de RPCs**: Nenhuma função ou procedure com prefixo `platform_%` foi encontrada no schema `public`.
     - **Segurança de RPCs Existentes**: As 3 RPCs de convites (`accept_team_invitation`, `create_or_replace_team_invitation`, `prepare_team_invitation`) pertencem a `postgres`, utilizam `SECURITY DEFINER` e possuem `search_path = ''`.
     - **Grants em RPCs Existentes**: `anon` e `authenticated` não possuem permissão de execução (`EXECUTE`) nessas RPCs; `service_role` possui execução autorizada.
     - **Tabelas de Domínio**: As 6 tabelas principais (`churches`, `church_memberships`, `church_team_invitations`, `church_team_audit_logs`, `user_profiles`, `people`) existem no schema `public`, com owner `postgres` e RLS ativada (`ENABLE ROW LEVEL SECURITY`).
     - **Unicidade de Vínculos**: A restrição única composta `church_memberships(id, church_id)` está comprovadamente presente e ativa, atendendo às FKs das migrations 2, 5 e 6.
     - **Compatibilidade de Colunas e Tipos**: As colunas e tipos de dados das tabelas consultadas (incluindo `auth.users.id`, `auth.users.email`, `auth.users.raw_app_meta_data`) foram plenamente identificados e atendem aos tipos esperados.
     - **Ambiente e Privilégios da Sessão**: Sessão executada com usuário `postgres` no PostgreSQL 17.6, com privilégios de `CREATE` e `USAGE` no schema `public` e `USAGE` no schema `auth`.

- **Requisitos Técnicos e Operacionais Ainda Não Comprovados**:
  1. **Canal de Conexão CLI / Automação**: Conexão autenticada automatizada via CLI (`supabase db push`) ou credencial de pooler (`DATABASE_URL`) não está configurada no ambiente local (a auditoria foi conduzida via SQL Editor manual no painel).
  2. **Validação de Auth GoTrue em Runtime Remoto**: Criação e verificação de tokens reais no Auth remoto (`verifyOtp`, geração de links de convite em produção).
  3. **Provedor Transacional de E-mails**: Configuração das variáveis `RESEND_API_KEY` e `RESEND_FROM_EMAIL` na Vercel e validação de entregabilidade do domínio remetente.
  4. **Bootstrap do Operador Inicial**: Cadastro do primeiro operador na tabela `platform_operators` deve ser realizado manualmente via SQL logo após a aplicação da migration 1.

- **Checklist Objetivo de Backup e Recuperação para a Implantação Futura**:
  1. **Snapshot Pré-Deploy**: Gerar backup/snapshot lógico da base remota no console Supabase antes de rodar qualquer instrução DDL.
  2. **Execução Sequencial Transacionada**: Aplicar as 6 migrations em ordem estrita (`20261012180000` -> `20261012193000` -> `20261012213000` -> `20261012220000` -> `20261013200000` -> `20261015110000`) interrompendo imediatamente em caso de erro DDL.
  3. **Conferência Pós-DDL**: Confirmar registro das 6 versões em `supabase_migrations.schema_migrations` e criação das 5 tabelas com RLS e FORCE RLS.
  4. **Bootstrap de Operador**: Executar o script de inserção do primeiro operador em `platform_operators` com o UUID real de `auth.users`.
  5. **Deploy e Smoke Tests**: Publicar frontend na Vercel e validar os 7 cenários do roteiro no navegador.
  6. **Contingência Conservadora (Fail-Closed)**:
     - Nunca descartar tabelas de auditoria e intents (`platform_church_onboardings`, `platform_church_owner_invitation_dispatches`, `church_team_initial_password_intents`).
     - Em caso de instabilidade na aplicação após a migration 6, não executar rollback para versões legadas do código que desconsiderem os intents de senha (o que bloquearia convites pendentes com `invalid invitation`); priorizar *forward-fix* ou interrupção momentânea da rota na aplicação preservando as travas no banco.

---

## 8. Pacote de Preparação Operacional para Produção — 16 de outubro de 2026

### 8.1 Investigação de Backup e Recuperação (Supabase `tzhtvtgzxlfdmeupcgpg`)
- **Limitação de Acesso Read-Only via SQL/Local**: O catálogo interno do PostgreSQL e o endpoint PostgREST não expõem o status dos backups físicos/lógicos automatizados do Supabase (gerenciados no nível da infraestrutura da AWS / Supabase Management API). Sem credencial administrativa da Management API no ambiente local, não é possível comprovar programaticamente a frequência, retenção ou presença de PITR (Point-in-Time Recovery).
- **Bloqueio Identificado**: Impossibilidade de atestar programaticamente a disponibilidade e integridade do backup prévio sem acesso ao painel web do Supabase.
- **Procedimento Obrigatório de Conferência Manual e Salvaguarda**:
  1. Acessar `https://supabase.com/dashboard/project/tzhtvtgzxlfdmeupcgpg/settings/database`.
  2. Localizar a seção **Database > Backups**.
  3. Verificar se o plano do projeto possui PITR ou backups diários automáticos ativos.
  4. **Ação Pré-Deploy Mandatória**: Acionar o botão **Take backup** imediatamente antes de iniciar a janela de publicação, anotando o ID/timestamp gerado.
- **Procedimentos e Limitações de Recuperação**:
  - Restauração de snapshot no Supabase substitui a base de dados pelo estado do snapshot; dados gerados após o snapshot são perdidos caso o PITR não esteja contratado/ativo.
  - Usuários em `auth.users` e seus vínculos de identidade são restaurados no snapshot do banco, mas sessões JWT ativas e tokens emitidos no interim podem requerer reautenticação.
  - Arquivos em buckets do Supabase Storage não são restaurados por snapshots do banco de dados (restauração restrita aos metadados relacionais).
  - Preservação estrita: Em nenhuma hipótese aplicar comandos `DROP` em tabelas de auditoria (`platform_church_owner_invitation_dispatches`, `church_team_audit_logs`) ou intents (`church_team_initial_password_intents`).

### 8.2 Análise de Compatibilidade Banco vs. Aplicação
- **Comparativo de Código**: Versão atualmente publicada em produção (`8d3d57e8bfa50c3110b9eb043e586f89f9b746f9`) versus branch `fase2j-validada` (`HEAD`).
- **Incompatibilidade Bidirecional Identificada**:
  1. *Aplicação Nova com Banco Antigo*: O código de `fase2j-validada` invoca rotas de servidor e RPCs inexistentes no banco atual (`platform_onboard_church_with_owner`, `platform_claim_owner_invitation_dispatch_lease`, `platform_get_team_invitation_resumption_state`). O deploy prévio da aplicação geraria erros HTTP 500 fatais em `/platform/churches` e nas rotas de convite.
  2. *Banco Novo com Aplicação Antiga*: A migration 6 (`20261015110000`) reforça a RPC `accept_team_invitation` para exigir integridade de senha inicial (`church_team_initial_password_intents`). Se as migrations forem aplicadas antes do deploy, convites criados sob o fluxo legado poderão falhar no momento do aceite até que a nova aplicação esteja ativa no ar.
- **Sequência Operacional Mandatória (Janela Atômica de Manutenção)**:
  1. Executar snapshot manual no Supabase Dashboard.
  2. Aplicar as 6 migrations sequencialmente no banco.
  3. Inserir manualmente os registros em `supabase_migrations.schema_migrations` (se executado via SQL Editor).
  4. Executar o bootstrap do primeiro operador em `platform_operators`.
  5. Acionar imediatamente o deploy do frontend na Vercel (`fase2j-validada`).
  6. Executar smoke tests no navegador e liberar o tráfego regular.
- **Impacto em Dispositivos Móveis (Android / iOS)**:
  - As 6 migrations preservam a compatibilidade estrita das tabelas e colunas consumidas por eventuais clientes mobile (`people`, `church_memberships`, `next_steps`, etc.).
  - Os novos recursos (`platform_*`) são restritos à administração web. Impacto em apps móveis: **Nenhum (impacto zero / sem quebra)**.

### 8.3 Auditoria de Segredos e Variáveis de Ambiente
- **Isolamento de Segredos de Servidor**:
  - Validado via teste automatizado `tests/next-config-secrets.test.mjs` (aprovado 1/1): `next.config.ts` não expõe nem injeta credenciais administrativas (`SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`) no bundle do cliente.
  - Arquivos de infraestrutura e serviços utilizam `import "server-only";`, impedindo empacotamento indevido no lado cliente.
- **Variáveis de Ambiente Necessárias em Produção (Vercel)**:
  - `NEXT_PUBLIC_SUPABASE_URL`: URL canônica do projeto Supabase (`https://tzhtvtgzxlfdmeupcgpg.supabase.co`).
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Chave anônima pública.
  - `SUPABASE_SECRET_KEY`: Chave de serviço administrativa (`service_role`).
  - `RESEND_API_KEY`: Chave de API para envio transacional de e-mails de convite.
  - `RESEND_FROM_EMAIL`: Remetente autorizado (ex: `Meu Chamado <contato@meuchamado.org>`).

### 8.4 Critérios Formais de GO / NO-GO
- **Critérios GO**:
  1. Confirmação visual no Supabase Dashboard de snapshot manual bem-sucedido com timestamp registrado.
  2. Validação unânime de que o projeto remoto é `tzhtvtgzxlfdmeupcgpg`.
  3. Variáveis de ambiente conferidas no painel da Vercel.
  4. Janela de baixo tráfego agendada e operador disponível.
- **Critérios NO-GO**:
  1. Ausência de confirmação do backup no Supabase.
  2. Qualquer erro ou divergência durante a aplicação sequencial das migrations.
  3. Falha na autenticação do operador após o deploy.

### 8.5 Parecer Técnico Operacional: APTO COM RESSALVAS
- O projeto e a documentação estão tecnicamente preparados para a implantação das 6 migrations da Fase 2J.
- A ressalva decorre da impossibilidade de validar o backup do banco de dados por via programática read-only, tornando indispensável a verificação manual no Supabase Dashboard e o disparo de um snapshot manual prévio como condição bloqueante para o GO.

---

## 9. Homologação das Fases 75.4 e 75.5 e Decisão de Produto da Fase 12.B — 21 de outubro de 2026

- **Homologação Local Aprovada (Fases 75.4 e 75.5):**
  - Vínculo seguro de contas e persistência em 3 níveis (armazenamento local, perfil `user_profiles.preferences` e tabelas relacionais `participants`/`results`) totalmente homologados no app móvel.
  - Auditoria completa da RPC `link_church_membership_person`: implementada blindagem anti-usurpação (nem `owner` pode tomar o cadastro de outro membro se contatos divergirem), concorrência serializada via `FOR UPDATE` e índice único parcial `idx_church_memberships_unique_active_person`.
  - Matriz de testes: 10/10 cenários reais de banco isolado aprovados, 56/56 testes mobile aprovados, 454/454 testes web unitários aprovados, 21/21 verificações do Expo Doctor aprovadas.
  - Situação de Staging: Nenhuma alteração remota aplicada; aguardando autorização expressa do operador para a migração RPC e emissão do APK `versionCode: 3`.

- **Decisão de Produto Registrada (Fase 12.B — Bíblia e Leitura das Escrituras):**
  - Registrada no Roadmap oficial (`docs/ROADMAP.md`) como **FASE 12.B — BÍBLIA E LEITURA DAS ESCRITURAS**, com classificação **FUTURO PLANEJADO** (evolução entre Versões 1.0 e 2.0).
  - Decisão arquitetural formal vinculante registrada em `docs/DECISIONS.md` (**D-013**): proibido o acoplamento à tradução inicial BLIVRE. A arquitetura de dados e serviços deve nascer estritamente multiversão.
  - Referência bíblica canônica neutra que preserva anotações, destaques e sermões ao alternar traduções; soberania do membro na seleção individual da tradução de leitura; diretrizes de licenciamento Creative Commons (CC BY) para a BLIVRE e backlog de versões proprietárias (NVI, NVT, NAA) mantidas como FUTURO sujeito a autorização formal.
  - Escopo da etapa atual: estritamente documental. Nenhuma funcionalidade bíblica foi implementada.
