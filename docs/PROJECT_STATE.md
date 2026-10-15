# Estado do Projeto — Meu Chamado

- **Data de Atualização:** 15 de outubro de 2026
- **Branch de Trabalho:** `fase2j-validada`
- **HEAD Base:** `a923ef54b78cb8a2c728643f3534329951234b1d`
- **Escopo Desta Etapa:** Pacote — Homologação Visual Local e Preparação da Publicação (`src/proxy.ts`, `src/app/platform/churches/PlatformChurchesManager.tsx`, `tests/platform-visual-homologation.test.ts`, `docs/ROTEIRO_HOMOLOGACAO_REMOTA.md`, `docs/PROJECT_STATE.md`)

---

## 1. Visão Geral da Entrega

Esta etapa realizou a homologação visual e comportamental no navegador para o fluxo administrativo da plataforma (`/platform/churches`), executou correções pontuais de responsividade, acessibilidade e preservação de destino no proxy, e preparou o roteiro completo de homologação remota sem realizar qualquer operação em ambiente remoto nesta rodada.

### Componentes Entregues e Ajustados:

1. **Correção de Preservação de Destino no Proxy (`src/proxy.ts`):**
   - Adicionada a função estrita `getSafeInternalPlatformRedirect`, assegurando que destinos internos `/platform` e `/platform/*` sejam preservados durante o fluxo de login em `/entrar?redirectTo=...`.
   - Mantida estritamente a conformidade com as regras de sanitização existentes (rejeição de destinos externos, schema-relative `//` e caminhos inválidos).
   - Suíte de regressão `tests/marco2-secure-invitations.test.mjs` validada com 26/26 testes aprovados.

2. **Melhorias de Responsividade e Acessibilidade (`PlatformChurchesManager.tsx`):**
   - Implementado layout responsivo dedicado para dispositivos móveis (`block sm:hidden` com cartões formatados) em conjunto com a tabela desktop (`hidden sm:block`), evitando rolagem horizontal ou quebra visual em telas pequenas (375px).
   - Compartilhado o helper de badges de status (`getStatusBadge`) entre as duas visualizações.
   - Adicionado `aria-label` descritivo aos botões de reenvio de convite para suporte a tecnologias assistivas.
   - Botão de submissão ajustado para largura total em telas móveis (`w-full sm:w-auto`).
   - Atualização automática do estado local da listagem para `membershipStatus = "active"` caso a resposta de reenvio retorne `already_accepted`.

3. **Validação Visual com Navegador Real (Google Chrome Headless via CDP):**
   - Automação real executada via Chrome DevTools Protocol (CDP) nativo com o binário instalado do Google Chrome 155.0 (`--headless=new --remote-debugging-port=9222`) contra o servidor Next.js na porta 3456:
     - Verificado o redirecionamento automático de `/platform` para `/platform/churches` (HTTP 307).
     - Verificado o redirecionamento seguro para `/entrar?redirectTo=/platform/churches` para visitantes não autenticados.
     - Inspeção do DOM real confirmando presença do formulário, inputs de e-mail e senha com seus tipos e atributos (`required`), botão de envio e títulos legíveis.
     - Teste de viewport em Desktop (1280x800) confirmando exibição do banner lateral institucional.
     - Teste de viewport em Mobile (375x667) confirmando ocultação apropriada do banner lateral para foco exclusivo no formulário.

4. **Suíte Completa de Homologação Visual e Comportamental (`tests/platform-visual-homologation.test.ts`):**
   - 8 testes cobrindo os 9 cenários do pacote:
     - Cenário 1: Operador ativo sem membership de igreja acessa `/platform/churches` e recebe 200 OK com lista vazia.
     - Cenário 2: Proxy preserva destino `/platform/churches` para usuário autenticado.
     - Cenário 3: Owner comum de igreja e operador suspenso recebem negação (403 Forbidden).
     - Cenários 4 & 9: Criação com sucesso e suporte a múltiplas igrejas com o mesmo nome e IDs distintos.
     - Cenário 5: Repetição com a mesma chave de idempotência após timeout retorna replay (200 OK) sem duplicar e-mail.
     - Cenário 6: Falha parcial (igreja criada, envio incerto) retorna 504 unconfirmed sem perder a igreja.
     - Cenários 7 & 8: Reenvio bloqueado durante cooldown de coordenação (429) e bloqueado permanentemente após aceite do gestor (409 already_accepted).

5. **Roteiro Concreto de Homologação Remota (`docs/ROTEIRO_HOMOLOGACAO_REMOTA.md`):**
   - Documento estruturado detalhando:
     - As 6 migrations necessárias em ordem estrita de dependência (`20261012180000` a `20261015110000`), com estado explicitado como **não verificado**.
     - Nomes das variáveis de ambiente necessárias sem exposição de secrets.
     - Procedimento SQL de bootstrap do operador inicial em `platform_operators`.
     - Ordem recomendada de publicação (backup -> migrations -> grants -> bootstrap -> deploy web -> smoke tests).
     - Critérios de aceite, aborto imediato e procedimento de recuperação.
     - Estratégia conservadora de rollback (preservação de dados e proteções do banco, estados incertos bloqueados como fail-closed, reconciliação exclusivamente individual baseada em evidência e preferência por forward-fix).

---

## 2. Diferenciação Factual entre Testes Reais e Simulados

- **Navegador Real (Google Chrome via CDP):**
  - **Navegação anônima e login**: Validação em navegador real da rota `/platform` redirecionando para `/platform/churches` (307), proteção de acesso anônimo com redirecionamento para `/entrar?redirectTo=/platform/churches`, presença e integridade dos inputs e botões no DOM de login, e adaptação responsiva de viewports (Desktop vs Mobile).
- **Handlers com Supabase Simulado:**
  - **Criação, reenvio e autorização**: Execução das lógicas de aplicação (`handleCreatePlatformChurch`, `handleResendOwnerInvitation`, `handleListPlatformChurches` e `proxy`) com clientes administrativos simulados que seguem rigorosamente os retornos e contratos das RPCs e tabelas do PostgreSQL.
- **Navegador Autenticado Ponta a Ponta:**
  - **Ainda pendente**: A validação visual ponta a ponta com sessão real de operador autenticado interagindo interativamente com o formulário `/platform/churches` e executando despachos em tempo real no navegador permanece pendente da disponibilização da infraestrutura completa de autenticação local ou do ambiente remoto de homologação.
- **Infraestrutura Local e Ação Manual Necessária para o Docker:**
  - O daemon do Docker Desktop no Windows requer elevação de privilégios para inicializar o serviço do sistema (`com.docker.service`).
  - **Ação manual necessária**: Iniciar o **Docker Desktop** no Windows com privilégios de Administrador (ou executar `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe" -Verb RunAs` aceitando o UAC do Windows) e aguardar o indicador de status exibir *Engine running*. Após essa inicialização manual única, os containers de teste (PostgreSQL e GoTrue) podem ser gerenciados normalmente via CLI sem nova elevação.

---

## 3. Matriz de Resultados das Suítes Locais

| Suíte de Testes | Arquivo | Resultado |
| :--- | :--- | :--- |
| Homologação Visual & CDP | `tests/platform-visual-homologation.test.ts` | **8/8 aprovados (100%)** |
| Criação de Igreja e Reenvio | `tests/platform-church-creation-and-resend.test.ts` | **15/15 aprovados (100%)** |
| Convites Seguros (Regressão Marco 2) | `tests/marco2-secure-invitations.test.mjs` | **26/26 aprovados (100%)** |
| ESLint Específico | `src/proxy.ts`, `PlatformChurchesManager.tsx`, `tests/...` | **0 erros, 0 warnings** |
| Build de Produção | `npm run build` (Turbopack) | **Compilado com sucesso (Exit 0)** |

---

## 4. Próxima Ação

- Executar a homologação remota seguindo as instruções de `docs/ROTEIRO_HOMOLOGACAO_REMOTA.md` em ambiente de Staging com acesso autorizado ao Supabase e provedor Resend.
