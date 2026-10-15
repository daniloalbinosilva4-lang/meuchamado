# Estado do Projeto — Meu Chamado

- **Data de Atualização:** 15 de outubro de 2026
- **Branch de Trabalho:** `fase2j-validada`
- **HEAD Base:** `a8c94f1d9e4a71c906d7c64b18f469fb49b2265b`
- **Escopo Desta Etapa:** Pacote Vertical — Criação de Igreja e Convite do Primeiro Gestor (`src/app/api/platform/churches/`, `src/app/api/platform/churches/[churchId]/owner-invitation/resend/`, `src/app/platform/`, `tests/platform-church-creation-and-resend.test.ts` e documentação)

---

## 1. Visão Geral da Entrega

Esta etapa entregou o fluxo vertical administrativo completo na camada de aplicação para que um operador ativo da plataforma crie uma igreja, gere o convite do primeiro gestor (owner) e execute o reenvio de convite quando permitido.

### Componentes Entregues:

1. **Rotas e Lógicas de API:**
   - `POST /api/platform/churches`: Cria igreja via `onboardChurchWithOwnerAndDispatch`. Valida payload JSON, formato e limites de strings, e-mail do destinatário e proteção contra CSRF (verificação estrita de origem). Deriva a identidade do operador exclusivamente da sessão autenticada no servidor (`verifyPlatformOperator`), rejeitando qualquer injeção no payload.
   - `GET /api/platform/churches`: Lista as igrejas criadas pela plataforma de forma sanitizada (sem dados sensíveis de credenciais/tokens), correlacionando igreja, onboarding, membership e status do despacho.
   - `POST /api/platform/churches/[churchId]/owner-invitation/resend`: Reenvia convite para o primeiro gestor da igreja usando coordenação persistente (`resendOwnerInvitation`). Bloqueia com 409 caso a membership já esteja ativa (`already_accepted`), bloqueia em caso de lease/cooldown ativo (409/429) e proíbe reenvios paralelos.
2. **Interface Administrativa da Plataforma:**
   - `/platform`: Redireciona operadores para `/platform/churches`.
   - `/platform/churches`: Página servidora protegida que verifica o operador ativo (`verifyPlatformOperator`), exibe feedback de acesso negado quando suspenso/não-operador e carrega as igrejas registradas.
   - `PlatformChurchesManager.tsx`: Interface interativa (Client Component) que implementa:
     - Criação de igreja com retenção e preservação da mesma chave de idempotência em caso de falha/timeout (evitando duplicações acidentais).
     - Diferenciação visual transparente entre igreja criada, envio aceito pelo provedor de e-mail, envio não confirmado (timeout/resultado desconhecido) e reenvio bloqueado/em andamento.
     - Botão de reenvio de convite com badges de status de despacho e bloqueio em caso de gestor já ativo.
     - Proteção contra vazamento de tokens, senhas ou URLs brutas de convite na tela.
3. **Suíte de Testes Automatizados:**
   - `tests/platform-church-creation-and-resend.test.ts`: 15 cenários cobrindo autorização (anônimo, usuário comum, operador suspenso), CSRF/origem divergente, validações de payload, criação com despacho aceito, replay idempotente sem repetição de e-mail, falhas parciais tratadas com precisão, reenvio com substituição atômica de convite, reenvio bloqueado por membership aceita ou lease/cooldown, e listagem sanitizada.

---

## 2. Esclarecimento Factual sobre Migrations do Repositório

Em relatórios intermediários anteriores, mencionou-se uma data preliminar hipotética (`20261015100000`) para a migration de coordenação de despacho. Conforme apurado e conferido diretamente nos arquivos do repositório:
- **Migration real de coordenação de despacho:**
  `supabase/migrations/20261013200000_platform_owner_invitation_dispatch_coordination.sql` (13 de outubro de 2026, 20:00:00).
- **Migration de controle de senha inicial e retomada de aceite:**
  `supabase/migrations/20261015110000_platform_initial_password_and_acceptance_resumption.sql` (15 de outubro de 2026, 11:00:00).

Ambas estão versionadas, testadas com seus respectivos scripts SQL (`tests/*.sql`) e mantêm contratos preservados.

---

## 3. Diferenciação de Ambientes

### Ambiente Local (100% Validado)
- **Suítes de Testes Aprovadas (100% Pass):**
  - `tests/platform-church-creation-and-resend.test.ts`: **15/15 testes aprovados**.
  - `tests/platform-owner-auth-adapter.test.ts`: **11/11 testes aprovados**.
  - `tests/platform-owner-invitation-dispatch.test.ts`: **34/34 testes aprovados**.
  - `tests/platform-owner-accept-invite-identity.test.ts`: **13/13 testes aprovados**.
  - `tests/marco2-secure-invitations.test.mjs`: **26/26 testes aprovados**.
  - `tests/platform-initial-password-and-acceptance-resumption.sql`: **16/16 checks aprovados**.
  - `tests/platform-owner-invitation-dispatch-coordination.sql`: **14/14 checks aprovados**.
- **Qualidade de Código:**
  - `npx eslint`: **0 erros, 0 warnings** em todos os arquivos novos e modificados.
  - `npm run build`: **Next.js Turbopack build concluído com sucesso** (código 0, todas as rotas estáticas e dinâmicas geradas).

### Ambiente Remoto / Produção (Pendente de Homologação)
- As migrations da plataforma (`20261012180000` a `20261015110000`) continuam pendentes de aplicação no Supabase remoto.
- Nenhuma chamada a provedores externos (Resend de produção ou Auth remoto) foi efetuada durante esta validação local.

---

## 4. Matriz de Rastreabilidade

| Requisito | Comportamento Implementado | Evidência de Teste |
| :--- | :--- | :--- |
| Autorização do Operador | Sessão do operador validada no servidor; anônimo = 401, comum/suspenso = 403 | Testes 1, 2, 3 e 9 em `platform-church-creation-and-resend.test.ts` |
| Proteção CSRF / Origem | Cabeçalho `Origin` validado contra host canônico; divergência = 403 | Teste 4 em `platform-church-creation-and-resend.test.ts` |
| Validação de Payload | Campos obrigatórios, limites de caracteres e regex de e-mail verificados | Teste 5 e 10 em `platform-church-creation-and-resend.test.ts` |
| Idempotência e Retenção | Replay idempotente retorna 200 sem duplicar envio de e-mail; UI retém chave | Teste 7 em `platform-church-creation-and-resend.test.ts` |
| Diferenciação de Estados | Distinção entre criação de igreja, envio aceito pelo provedor e timeout/unconfirmed | Teste 8 em `platform-church-creation-and-resend.test.ts` |
| Reenvio Atômico | Invalida convite anterior, gera novo token e dispara despacho com coordenação | Teste 13 em `platform-church-creation-and-resend.test.ts` |
| Bloqueio de Reenvio Já Aceito | Se a membership do gestor estiver ativa (`accepted`), retorna 409 | Teste 12 em `platform-church-creation-and-resend.test.ts` |
| Bloqueio por Concorrência | Se houver lease ou cooldown ativo, retorna 409 ou 429 | Teste 14 em `platform-church-creation-and-resend.test.ts` |
| Listagem Sanitizada | Dados sensíveis (senhas, tokens, hashes) omitidos na listagem e na UI | Teste 15 em `platform-church-creation-and-resend.test.ts` |

---

## 5. Próximo Pacote Previsto

- **Pacote:** Homologação Remota e Ensaio Visual Ponta a Ponta.
- **Alvo:** Aplicação das migrations pendentes no ambiente remoto de staging/homologação e validação visual integrada do fluxo completo de criação de igreja, recebimento do convite do gestor, verificação OTP, definição inicial de senha e acesso ao painel administrativo da igreja.
