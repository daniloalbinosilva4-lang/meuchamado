# Roteiro de Homologação Remota e Preparação da Publicação

> **Status Remoto**: **NÃO VERIFICADO NESTA RODADA**
> **Escopo da Rodada**: Homologação visual e comportamental local concluída com sucesso (Google Chrome CDP + testes automatizados Next.js). Nenhuma conexão de rede remota, query SQL em produção/staging, geração de credencial de produção ou disparo real de e-mails foi executada.

---

## 1. Migrations da Plataforma em Ordem Estrita de Dependência

A entrega do módulo administrativo da plataforma (`/platform/churches`), criação atômica de igreja, coordenação de primeiro owner e retomada segura de aceite requer a aplicação ordenada das 6 migrations abaixo.

| # | Arquivo de Migração | Descrição Resumida | Estado Remoto |
|---|---|---|---|
| 1 | `supabase/migrations/20261012180000_platform_operators.sql` | Cria tabela `platform_operators`, RLS, status (`active`, `suspended`), índice único em `auth_user_id`. Base para autorização de operadores. | **Não verificado** |
| 2 | `supabase/migrations/20261012193000_platform_create_church_with_owner_invitation.sql` | Cria tabela `platform_church_onboardings` e primeira versão da RPC `platform_create_church_with_owner_invitation`. | **Não verificado** |
| 3 | `supabase/migrations/20261012213000_platform_onboarding_auth_intents.sql` | Cria tabela `platform_church_onboarding_auth_intents`, adiciona colunas `invited_auth_user_id` e `requires_password` em `platform_church_onboardings`. | **Não verificado** |
| 4 | `supabase/migrations/20261012220000_platform_create_church_with_auth_intents.sql` | Implementa RPCs de intents e versão reconciliada de criação de igreja com chave de idempotência do operador. | **Não verificado** |
| 5 | `supabase/migrations/20261013200000_platform_owner_invitation_dispatch_coordination.sql` | Cria `platform_church_owner_invitation_dispatches` e `attempts`; implementa RPCs de lease, mark in-flight, finalização e substituição de convite (`replace_with_dispatch`). | **Não verificado** |
| 6 | `supabase/migrations/20261015110000_platform_initial_password_and_acceptance_resumption.sql` | Cria tabela `team_invitation_initial_passwords`, RPCs de tentativa de senha (`acquire`, `finalize`), validação de identidade pré-senha e preservação de senha no reenvio. | **Não verificado** |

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
3. **Validação de Permissões RPC**: Assegurar que as novas funções estejam com `GRANT EXECUTE TO authenticated, service_role` conforme especificado nas migrations.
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

## 7. Limitações do Rollback de Banco de Dados e Compatibilidade de Contrato

> [!WARNING]
> A migration `20261015110000_platform_initial_password_and_acceptance_resumption.sql` altera estruturalmente o contrato interno da RPC `accept_team_invitation` e da tabela `church_team_initial_password_intents`. Reverter apenas o código da aplicação sem reconciliação no banco **NÃO É TOTALMENTE COMPATÍVEL**.

### 1. Incompatibilidade Concreta de Contrato na Reversão de Aplicação:
- **Alteração em `accept_team_invitation`**: A nova versão da RPC consulta a tabela `church_team_initial_password_intents` e rejeita qualquer aceite (`raise exception 'invalid invitation'`) se o estado do vínculo for `in_progress` (tentativa em andamento com lease vigente) ou `unknown_outcome` (timeout ou resultado incerto da definição de senha).
- **Comportamento da Versão Antiga da Aplicação**: A versão anterior do código não conhece a tabela de intents nem invoca as novas RPCs de controle (`platform_acquire_initial_password_attempt` e `platform_finalize_initial_password_attempt`).
- **Impacto em Caso de Rollback Isolado da Aplicação**:
  - Se um convite tiver um registro de intent em `in_progress` ou `unknown_outcome` (gerado enquanto a nova aplicação esteve no ar), a versão antiga da aplicação falhará permanentemente ao tentar aceitar o convite, pois não possui lógica para destravar, adquirir ou finalizar o intent, recebendo `invalid invitation` do PostgreSQL.
  - Para convites sem registro de intent (ou com status `not_started`/`confirmed`), a versão antiga consegue chamar `accept_team_invitation`, mas atualizará senhas diretamente via Supabase Auth sem a proteção transacional de identidade e sem adquirir a trava de intent.

### 2. Alternativas Seguras para Rollback ou Recuperação:
Caso seja estritamente necessário reverter o deployment da aplicação para a versão anterior e a migration `20261015110000` já tiver sido aplicada no banco remoto:

- **Alternativa A — Rollback Conjunto de Schema (Recomendado se o código for revertido)**:
  Aplicar um script SQL corretivo que restaure a assinatura e o corpo de `accept_team_invitation` conforme definido na migration anterior (`20261013200000_platform_owner_invitation_dispatch_coordination.sql`), removendo a trava de bloqueio por `church_team_initial_password_intents`.
- **Alternativa B — Desbloqueio Administrativo de Intents Órfãs**:
  Se for mantido o schema `20261015110000`, deve-se executar uma consulta administrativa para reconciliar intents que possam ter ficado pendentes durante o deploy:
  ```sql
  -- Desbloquear intents pendentes para permitir que o fluxo legado conclua aceites
  UPDATE public.church_team_initial_password_intents
  SET state = 'confirmed',
      updated_at = timezone('utc'::text, now())
  WHERE state IN ('in_progress', 'unknown_outcome');
  ```
- **Alternativa C — Forward-Fix (Estratégia Preferencial)**:
  Em caso de falha de interface ou de rotas, priorizar a publicação de um hotfix corretivo mantendo o código alinhado ao contrato da migration `20261015110000`, evitando retroceder a aplicação para um estado que desative as garantias de identidade pré-senha.

### 3. Incompatibilidade de Rollback Destrutivo de Tabelas:
- Executar `DROP TABLE platform_church_onboardings`, `platform_church_owner_invitation_dispatches` ou `church_team_initial_password_intents` destruirá irremediavelmente registros de auditoria e coordenação de convites já despachados.
- Qualquer intervenção em dados deve ser feita via scripts de reconciliação ou restauração do snapshot prévio do banco.
