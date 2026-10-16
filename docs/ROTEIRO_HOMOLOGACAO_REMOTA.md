# Roteiro de Homologação Remota e Preparação da Publicação

> **Status Remoto**: **PREFLIGHT EXECUTADO E APROVADO**
> **Escopo da Rodada**: Preflight de diagnóstico executado com sucesso no SQL Editor do projeto remoto `tzhtvtgzxlfdmeupcgpg` (PostgreSQL 17.6). Confirmada ausência de colisões de tabelas/RPCs, integridade de `church_memberships(id, church_id)`, conformidade de permissões para `service_role` e sessão de `postgres` com `CREATE/USAGE`. Nenhuma migration foi aplicada e nenhuma escrita foi realizada nesta rodada.

---

## 1. Migrations da Plataforma em Ordem Estrita de Dependência

A entrega do módulo administrativo da plataforma (`/platform/churches`), criação atômica de igreja, coordenação de primeiro owner e retomada segura de aceite requer a aplicação ordenada das 6 migrations abaixo.

| # | Arquivo de Migração | Descrição Resumida | Estado Remoto |
|---|---|---|---|
| 1 | `supabase/migrations/20261012180000_platform_operators.sql` | Cria tabela `platform_operators`, RLS, status (`active`, `suspended`), índice único em `auth_user_id`. Base para autorização de operadores. | **Preflight Aprovado (Pendente de Aplicação)** |
| 2 | `supabase/migrations/20261012193000_platform_create_church_with_owner_invitation.sql` | Cria tabela `platform_church_onboardings` e primeira versão da RPC `platform_create_church_with_owner_invitation`. | **Preflight Aprovado (Pendente de Aplicação)** |
| 3 | `supabase/migrations/20261012213000_platform_onboarding_auth_intents.sql` | Cria tabela `platform_onboarding_auth_intents`, adiciona colunas `invited_auth_user_id` e `requires_password` em `platform_church_onboardings`. | **Preflight Aprovado (Pendente de Aplicação)** |
| 4 | `supabase/migrations/20261012220000_platform_create_church_with_auth_intents.sql` | Implementa RPCs de intents e versão reconciliada de criação de igreja com chave de idempotência do operador. | **Preflight Aprovado (Pendente de Aplicação)** |
| 5 | `supabase/migrations/20261013200000_platform_owner_invitation_dispatch_coordination.sql` | Cria `platform_church_owner_invitation_dispatches`; implementa RPCs de lease, mark in-flight, finalização e substituição de convite (`replace_with_dispatch`). | **Preflight Aprovado (Pendente de Aplicação)** |
| 6 | `supabase/migrations/20261015110000_platform_initial_password_and_acceptance_resumption.sql` | Cria tabela `church_team_initial_password_intents`, RPCs de tentativa de senha (`acquire`, `finalize`), validação de identidade pré-senha e preservação de senha no reenvio. | **Preflight Aprovado (Pendente de Aplicação)** |

---

## 2. Variáveis de Configuração Necessárias

As seguintes variáveis de ambiente devem estar configuradas no ambiente remoto (Vercel e Supabase Dashboard). **Não utilize credenciais locais ou de desenvolvimento em produção.**

- `NEXT_PUBLIC_SUPABASE_URL`: URL canônica do projeto Supabase.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Chave pública/anônima com proteção de RLS.
- `SUPABASE_SECRET_KEY` (ou `SUPABASE_SERVICE_ROLE_KEY`): Chave com permissão de serviço para o backend (nunca exposta ao navegador).
- `RESEND_API_KEY`: Token de autorização para envio transacional de convites via Resend.
- `RESEND_FROM_EMAIL`: Remetente canônico homologado no domínio (ex.: `Meu Chamado <nao-responda@meuchamado.com.br>`).
- `NEXT_PUBLIC_SITE_URL`: Origem canônica do sistema (ex.: `https://app.meuchamado.com.br`) utilizada na montagem de links absolutos e validações CSRF/Origin.

---

## 3. Procedimento de Bootstrap do Operador Inicial

O acesso às rotas `/platform` e `/api/platform/*` é fail-closed: exige que o usuário autenticado esteja cadastrado e ativo na tabela `platform_operators`. O operador não necessita pertencer a nenhuma igreja (`church_memberships`).

### Passo a Passo:
1. Obtenha o `id` (UUID) do usuário pretendido em `auth.users` através do Supabase Dashboard ou via SQL administrativo.
2. Execute no SQL Editor do Supabase remoto a inserção controlada:

```sql
-- Bootstrap do primeiro operador da plataforma
INSERT INTO platform_operators (auth_user_id, status, created_by)
VALUES ('<UUID_DO_USUARIO_EM_AUTH_USERS>', 'active', NULL)
ON CONFLICT (auth_user_id)
DO UPDATE SET status = 'active', updated_at = timezone('utc'::text, now());
```

3. Verifique a ativação do registro:
```sql
SELECT id, auth_user_id, status, created_at
FROM platform_operators
WHERE auth_user_id = '<UUID_DO_USUARIO_EM_AUTH_USERS>';
```

---

## 4. Ordem Recomendada de Publicação e Verificação

Para garantir compatibilidade sem indisponibilidade de serviço, a publicação deve seguir estritamente o pipeline:

```mermaid
flowchart TD
    A["1. Snapshot / Backup do Banco"] --> B["2. Execução das 6 Migrations no Banco"]
    B --> C["3. Validação de Schemas e Permissões RPC"]
    C --> D["4. Bootstrap do Operador Inicial"]
    D --> E["5. Deploy Web (Next.js na Vercel)"]
    E --> F["6. Execução de Smoke Tests no Navegador"]
```

1. **Backup Pré-Deploy**: Gerar snapshot completo da base de dados remota via console Supabase.
2. **Execução das Migrations**: Executar as migrations 1 a 6 em bloco transacional controlado (`supabase db push` ou runner com validação de exit code).
3. **Validação de Permissões RPC**: Assegurar que as novas funções administrativas estejam com execução restrita a `service_role` (`GRANT EXECUTE TO service_role`), com privilégios revogados de `public`, `anon` e `authenticated`, conforme especificado nas migrations.
4. **Bootstrap do Operador**: Executar o SQL de bootstrap para a conta administrativa.
5. **Deploy da Aplicação**: Publicar o código da branch na Vercel/Ambiente de Staging.
6. **Smoke Tests no Navegador**: Executar o checklist de validação em produção.

---

## 5. Checklist de Smoke Tests

Com a conta do operador inicial em ambiente remoto:
- [ ] **Redirecionamento Seguro**: Acessar `/platform` sem login -> verificar redirecionamento para `/entrar?redirectTo=/platform/churches`.
- [ ] **Preservação de Destino**: Autenticar como operador -> confirmar que o destino `/platform/churches` é respeitado (sem desvio para `/central-pastoral`).
- [ ] **Acesso do Operador Puro**: Operador ativo sem igrejas vinculadas visualiza o formulário de cadastro e a lista de igrejas vazia.
- [ ] **Criação de Igreja com Primeiro Gestor**:
  - Preencher: Nome da Igreja, Nome do Gestor e E-mail.
  - Submeter o formulário -> confirmar resposta visual com ID da igreja gerado e badge de despacho (`accepted_by_provider`).
  - Confirmar chegada do e-mail na caixa do gestor convidado com link seguro de onboarding.
- [ ] **Validação de Viewport**: Redimensionar para mobile (375px) -> verificar legibilidade dos cartões responsivos e botões touch-friendly.
- [ ] **Bloqueio de Reenvio em Cooldown**: Clicar imediatamente em "Reenviar Convite" -> confirmar aviso de cooldown ativo (60 segundos).
- [ ] **Validação de Segurança (403)**: Fazer login com conta de usuário ou owner comum -> verificar retorno imediato de erro de permissão (403 Forbidden).

---

## 6. Critérios de Aborto, Aceite e Recuperação

### Critérios de Aceite
- Todas as 6 migrations aplicadas com sucesso sem erros de sintaxe ou violações de integridade.
- Operador cadastrado consegue autenticar e gerenciar igrejas em `/platform/churches`.
- Criação e reenvio operam respeitando idempotência e coordenação persistente.
- Usuários comuns e anônimos não conseguem acessar as rotas protegidas da plataforma.

### Critérios de Aborto Imediato
- Erro DDL/DML durante a aplicação de qualquer uma das 6 migrations no banco remoto.
- Falha de inicialização da rota Next.js com erro 500 no build ou no runtime de produção.
- Conflito ou erro de permissão (`permission denied for function platform_...`) para o role de serviço.
- Incapacidade do operador inicial acessar `/platform/churches` após o bootstrap.

### Procedimento de Recuperação
1. **Falha de Deploy da Aplicação**: Executar rollback instantâneo do deployment na Vercel para o commit anterior.
2. **Falha Parcial no Envio de E-mail**: Não reexecutar a criação de igreja para evitar duplicidade. Aguardar o término do lease/cooldown e disparar o reenvio coordenado via UI da plataforma.
3. **Falha em RPC / Banco**: Se o erro ocorrer durante a migration antes de dados serem inseridos, reverter a transação.

---

## 7. Estratégia Conservadora de Rollback e Compatibilidade de Contrato

> [!IMPORTANT]
> A migration `20261015110000_platform_initial_password_and_acceptance_resumption.sql` estabelece proteções críticas de segurança no banco de dados: verificação estrita de identidade pré-senha, bloqueio fail-closed contra sobrescrita indevida de senha em caso de resultado incerto e coordenação atômica de tentativas em `church_team_initial_password_intents`.

### 1. Incompatibilidade Concreta com Versões Antigas da Aplicação
- **Trava em `accept_team_invitation`**: A RPC atual consulta a tabela `church_team_initial_password_intents` e rejeita qualquer aceite com `invalid invitation` se o vínculo possuir tentativa em `in_progress` ou `unknown_outcome`.
- **Limitação da Versão Antiga do Código**: Versões anteriores da aplicação não conhecem as RPCs de controle de senha (`platform_acquire_initial_password_attempt` e `platform_finalize_initial_password_attempt`) e não possuem capacidade de conduzir nem resolver o ciclo de vida dos intents.
- **Risco do Rollback Isolado de Código**: Caso a aplicação seja revertida para uma versão anterior enquanto o banco executa o schema `20261015110000`, convites com tentativas pendentes ou incertas ficarão bloqueados no PostgreSQL sem tratamento adequado pela UI legada.
- **Por que a Restauração da RPC Antiga Não é Rollback Seguro**: Restaurar a definição anterior de `accept_team_invitation` (migration `20261013200000`) removeria a validação de destinatário antes da senha e permitiria que senhas fossem sobrescritas sem confirmação segura, resultando em enfraquecimento inaceitável da segurança do sistema.

### 2. Diretrizes da Estratégia Conservadora
Caso surjam problemas após a publicação remota, deve ser adotada a seguinte postura operacional:

1. **Preservar Dados, Intents e Proteções do Banco**:
   - Manter integralmente a integridade referencial, tabelas de auditoria (`platform_church_onboardings`, `platform_church_owner_invitation_dispatches`, `church_team_initial_password_intents`) e todas as regras de segurança ativas no PostgreSQL. Nenhuma tabela deve ser descartada (`DROP TABLE`).
2. **Manter Estados Incertos Bloqueados (Fail-Closed)**:
   - Registros em `unknown_outcome` ou `in_progress` devem permanecer impedidos de concluir o aceite ou sofrer nova tentativa até que sua situação real seja esclarecida. **Ausência de comprovação não pode virar confirmação**. É estritamente proibido executar comandos coletivos de atualização de status para contornar bloqueios.
3. **Preferir Correção Adiante (Forward-Fix)**:
   - Em caso de falha de interface ou de rotas Next.js, priorizar a publicação de um hotfix corretivo ou a implantação de uma versão da aplicação que permaneça estritamente alinhada aos contratos da migration `20261015110000`, evitando retroceder a aplicação para códigos legados que desconsiderem os intents de senha.
4. **Reconciliação Exclusivamente Individual e Orientada a Evidências**:
   - Qualquer intervenção operacional para resolver um convite bloqueado deve ser tratada de forma estritamente individual (caso a caso), com base em evidências técnicas comprovadas nos logs do Supabase Auth e do provedor de e-mail. Jamais executar comandos `UPDATE` ou `DELETE` em lote na tabela `church_team_initial_password_intents`.
   - **Atenção sobre Eventos do Resend**: Eventos do provedor de e-mail (como `delivered`, `opened` ou `clicked`) comprovam unicamente o trânsito e a recepção da mensagem pelo destinatário, mas **jamais comprovam a definição da senha inicial** (`initial_password_confirmed`). A confirmação de senha é um estado atômico estritamente interno, gerido e registrado exclusivamente pelas transações das RPCs do PostgreSQL e pelo Supabase Auth.
5. **Interrupção Temporária Controlada sem Enfraquecer a Autorização**:
   - Caso seja necessário conter um incidente em produção antes da liberação de uma correção definitiva, deve-se interromper temporariamente a rota ou formulário afetado na aplicação (apresentando mensagem informativa de indisponibilidade momentânea aos usuários), mantendo todas as proteções e restrições de autorização intactas no banco de dados.
