# MEU CHAMADO — PACOTE 75.72.2
## PUBLICAÇÃO CONTROLADA E HOMOLOGAÇÃO DE LIFES E CABEÇALHO INTELIGENTE

**Data:** 05/11/2026  
**Ambiente Publicado:** Web Staging (`meuchamado-staging`)  
**URL de Staging:** [https://meuchamado-staging.vercel.app](https://meuchamado-staging.vercel.app)  
**Ambiente de Produção (Intocado):** [https://www.meuchamado.org](https://www.meuchamado.org)  
**Supabase Staging:** `shdtswqrwrqyzrcvwcgu`  
**Supabase Produção (Intocado):** `tzhtvtgzxlfdmeupcgpg`  

---

## 1. RESUMO EXECUTIVO

O **Pacote 75.72.2** concluiu com sucesso a validação técnica, pré-deploy, publicação isolada na Vercel Staging e verificação online das duas soluções implementadas no **Pacote 75.72.1**:

1. **Gestão de Participantes dos Pequenos Grupos (Lifes):**
   - Página dinâmica dedicada `/lifes/[id]` protegida por autenticação e RBAC.
   - Componente interativo `LifeMembersManagement.tsx` com busca preditiva em tempo real de pessoas cadastradas na igreja ativa, diferenciação visual de homônimos (e-mail/telefone), adição unitária e em lote, atribuição de funções ministeriais e diálogo de confirmação para remoção.
   - Server Actions `addLifeMemberAction` e `removeLifeMemberAction` com proteção multi-tenant estrita (`church_id`), validação de integridade referencial, bloqueio de pessoas arquivadas e salvaguarda absoluta de `public.people`.

2. **Cabeçalho Público Inteligente:**
   - Server Component `Header.tsx` que resolve a sessão Supabase e o contexto da igreja antes de renderizar no servidor (`SSR`), eliminando flashes e dessincronização visual.
   - Client Component `HeaderAuthActions.tsx` integrado a `supabase.auth.onAuthStateChange`, alternando instantaneamente entre **"Entrar"** e **"Meu Painel"** (desktop e mobile) sem necessidade de refresh manual (F5) no navegador.
   - Landing Page `/` configurada como dinâmica (`force-dynamic`) para avaliação fresca dos cookies de autenticação.

---

## 2. DADOS DO DEPLOYMENT

- **Projeto Vercel Staging:** `meuchamado-staging` (`prj_dH60hLyKDUEUmKKwsrRZHh0xIKW0`)
- **Deployment ID:** `dpl_9VrSR2J8hmYXECZV24Q4whHZSPoU`
- **URL Canônica do Deploy:** [https://meuchamado-staging-1yx4060lj-dan-albino.vercel.app](https://meuchamado-staging-1yx4060lj-dan-albino.vercel.app)
- **Production Staging Alias:** [https://meuchamado-staging.vercel.app](https://meuchamado-staging.vercel.app)
- **Status do Deploy:** `READY` (Concluído com sucesso em 3m 27s)
- **Mecanismo:** Deploy isolado via `scripts/execute-isolated-deploy.mjs` com cópia de trabalho limpa, injeção de `postcss.config.mjs` e preservação integral do vínculo `.vercel/project.json` de Produção (`meuchamado`).

---

## 3. SEGURANÇA E MATRIZ DE PERMISSÕES

| Mecanismo | Validação no Servidor | Status |
| :--- | :--- | :--- |
| **Isolamento Multi-Tenant** | Checagem cruzada de `church_id` em `lifes`, `life_members` e `people`. Rejeição sumária se os registros pertencerem a igrejas distintas. | **Aprovado** |
| **RBAC para Pequenos Grupos** | `owner`, `administrator` e `pastor` podem gerenciar todos os grupos. Usuários com papel `leader` gerenciam **apenas** grupos onde constam como líder ou co-líder (`leader_person_id` ou `co_leader_person_id`). Demais papéis são barrados. | **Aprovado** |
| **Proteção do Líder do Grupo** | O líder responsável atribuído em `lifes.leader_person_id` não pode ser removido como membro comum; exige reatribuição prévia da liderança. | **Aprovado** |
| **Integridade de Pessoas** | Pessoas com `situation = 'archived'` têm a inclusão bloqueada. A remoção de participante (`removeLifeMemberAction`) exclui **apenas** a linha da associação em `public.life_members`; a tabela `public.people` **nunca é tocada nem excluída**. | **Aprovado** |
| **Concorrência e Duplicidade** | Captura e tratamento amigável de erro `23505` (`life_members_life_person_unique`), impedindo duplicidade ou corrupção de estado. | **Aprovado** |
| **Proteção de Rotas SSR** | `/lifes` e `/lifes/[id]` utilizam `require-current-church-context`, redirecionando visitantes não autenticados para `/entrar` via HTTP 307. | **Aprovado** |

---

## 4. ANÁLISE TÉCNICA DO HISTÓRICO DE PARTICIPANTES

- **Estrutura da Tabela Remota `public.life_members` no Supabase Staging:**
  - Colunas existentes: `id` (uuid, PK), `life_id` (uuid, FK), `person_id` (uuid, FK), `role` (text), `joined_at` (timestamptz).
  - Constraint: `life_members_life_person_unique UNIQUE (life_id, person_id)`.
- **Limitação Registrada:** A tabela **não** possui colunas como `ended_at`, `left_at` ou `status` para desativação lógica (soft-delete).
- **Decisão Arquitetural:** Em estrito cumprimento às diretrizes de pré-deploy, **não foi criada arquitetura paralela nem foram aplicadas migrações não autorizadas no banco remoto**.
- **Salvaguarda Implementada:** A ação `removeLifeMemberAction` exclui unicamente a tupla de relacionamento de `public.life_members`. O cadastro completo do membro em `public.people` permanece 100% íntegro e intocado. A adição futura de histórico temporal completo fica registrada no backlog de evolução pós-MVP.

---

## 5. TESTES E VERIFICAÇÕES EXECUTADAS

### 5.1. Validação Estática e Compilação Local
- **TypeScript:** `npx tsc --noEmit` executado com **0 erros**.
- **Build de Produção:** `npm run build` gerou artefatos otimizados com Turbopack em 34.9s. Rotas `/`, `/lifes` e `/lifes/[id]` compiladas como dinâmicas (`ƒ`).
- **Segredos:** `tests/next-config-secrets.test.mjs` confirmou ausência de credenciais no bundle client-side.

### 5.2. Suíte de Testes Automatizados (32 Testes Específicos — 100% Aprovados)
1. **Gestão de Participantes (`tests/lifes-members.test.ts` — 13 testes):**
   - Inclusão unitária de participante por admin.
   - Inclusão em lote de múltiplos participantes.
   - Rejeição de UUIDs malformados.
   - Bloqueio multi-tenant para grupo de outra igreja.
   - Bloqueio multi-tenant para pessoa de outra igreja.
   - Bloqueio de inclusão de pessoa arquivada.
   - Tratamento de constraint `23505` (duplicidade).
   - RBAC: líder autorizado gerencia seu próprio grupo.
   - RBAC: líder sem atribuição é bloqueado.
   - Remoção segura com integridade de `public.people`.
   - Proteção de remoção acidental do líder do grupo.
2. **Cabeçalho Inteligente (`tests/smart-header.test.ts` — 8 testes):**
   - Composição Server + Client Component.
   - Cenário 1: Visitante deslogado (exibe "Entrar" e "Fazer o teste").
   - Cenário 2: Usuário logado com igreja ativa (exibe "Meu Painel").
   - Cenário 3: Usuário logado sem igreja ativa (exibe "Cadastrar/Selecionar Igreja").
   - Cenários 4 e 5: Reatividade a eventos `SIGNED_IN`, `SIGNED_OUT` e expiração de sessão sem refresh (F5).
   - Responsividade mobile e desktop.
3. **Pequenos Grupos (`tests/lifes.test.ts` — 6 testes):**
   - Contratos e regras de criação e visualização de grupos.
4. **Páginas Públicas (`tests/public-page-validation.test.ts` — 5 testes):**
   - Integridade de rotas `/`, `/entrar`, `/cadastro`, `/teste`, `/cadastro-igreja`.

### 5.3. Regressão Global da Plataforma
- **`npm test`:** **462 de 462 testes aprovados** (0 falhas).

### 5.4. Verificação Online na Web Staging Remota (`scripts/verify-staging-online-75-72-2.mjs`)
- ✔ **Autenticação na Barreira Preview:** Sucesso com HTTP 200 e cookie `_mc_preview_barrier`.
- ✔ **CSS Tailwind Remoto:** Folha de estilos compilada e servida com tamanho superior a 70KB.
- ✔ **Bloqueio de APIs Privadas:** Requisições diretas a `/api/pessoas` sem credencial da barreira retornam HTTP 401 `preview_barrier_required`.
- ✔ **Landing Page e Cabeçalho Desconectado:** `/` responde HTTP 200, exibe link "Entrar", CTA "Fazer o teste" e módulos atualizados da plataforma.
- ✔ **Proteção da rota `/lifes`:** Redireciona anonimamente com HTTP 307 para `/entrar`.
- ✔ **Proteção da rota dinâmica `/lifes/[id]`:** Redireciona anonimamente com HTTP 307 para `/entrar`.
- ✔ **Formulário de Login (`/entrar`):** Operacional com campos e labels íntegros.
- ✔ **Cadastro de Igrejas (`/cadastro-igreja`):** Operacional e acessível.
- ✔ **Página de Resultado (`/resultado`):** UTF-8 íntegro, sem caracteres corrompidos.
- ✔ **Blindagem de Produção:** [https://www.meuchamado.org](https://www.meuchamado.org) responde HTTP 200 sem cabeçalho `noindex`, 100% intacta.

---

## 6. LIMITAÇÕES DA HOMOLOGAÇÃO ONLINE E SALVAGUARDAS

1. **Ausência de Autenticação Sintética Não Autorizada:** Em estrito cumprimento ao mandato, **não foram criadas nem excluídas contas, grupos ou participantes automaticamente no ambiente remoto**.
2. **Separação de Ambientes:** As validações remotas automatizadas confirmaram as barreiras, o roteamento SSR, a compilação de assets e os contratos públicos. A manipulação de dados reais autenticados deve ser realizada pelo proprietário por meio do roteiro de teste humano a seguir.

---

## 7. ROTEIRO DE HOMOLOGAÇÃO HUMANA (TESTE NO NAVEGADOR)

O proprietário da plataforma pode homologar visualmente o fluxo completo na Web Staging seguindo estas etapas:

### Passo 1 — Acesso Inicial e Barreira Preview
1. Abra uma janela privativa do navegador e acerte a URL:  
   `https://meuchamado-staging.vercel.app`
2. Na tela de barreira preview, insira a senha de homologação e confirme.
3. Observe a página inicial (`/`):
   - No topo direito do cabeçalho, verifique que aparecem os botões **"Entrar"** e **"Fazer o teste"** (sem o botão de painel para visitantes anônimos).

### Passo 2 — Teste de Login e Reatividade do Cabeçalho
1. Clique em **"Entrar"** (ou acerte `/entrar`).
2. Digite as credenciais do proprietário/administrador da **Teste Church** e clique em **"Entrar"**.
3. Ao concluir a autenticação e ser redirecionado para o `/painel`, navegue de volta para a Home (`/`).
4. **Verificação do Cabeçalho Inteligente:**
   - Observe que o cabeçalho agora exibe automaticamente **"Meu Painel"** em vez de "Entrar", **sem necessidade de pressionar F5**.
   - No celular (ou reduzindo a largura da janela), o menu horizontal móvel também exibe o botão **"Meu Painel"**.

### Passo 3 — Acesso aos Pequenos Grupos
1. Pelo menu do painel, clique em **"Pequenos Grupos"** (ou acerte `/lifes`).
2. Localize o grupo cadastrado na homologação anterior (ex: *"Grupo de Casais"*).
3. Observe no cartão do grupo o novo link: **"Gerenciar participantes →"**.
4. Clique no link e confirme que a URL é direcionada para `/lifes/<id-do-grupo>`.

### Passo 4 — Gestão de Participantes (Adição)
1. Na página do grupo, localize a seção **"Participantes"**.
2. Clique no botão **"+ Adicionar Pessoas"**.
3. Na janela modal que abrir:
   - Digite no campo de busca o nome de uma pessoa já cadastrada na igreja (ex: membros da Teste Church).
   - Observe que a lista filtra em tempo real exibindo foto/iniciais, nome, e-mail e telefone para identificação clara de homônimos.
   - Selecione uma ou mais pessoas marcando as caixas de seleção.
   - Escolha o papel ministerial (ex: "Membro", "Anfitrião", etc.).
   - Clique em **"Adicionar Selecionados"**.
4. Verifique que os participantes aparecem imediatamente na lista de membros do grupo.

### Passo 5 — Remoção Segura de Participante
1. Na lista de membros do grupo, clique no botão de lixeira (Remover) em um participante adicionado.
2. Confirme a remoção na caixa de diálogo de confirmação.
3. Verifique que o participante é removido da lista do Pequeno Grupo.
4. Navegue até a tela **"Pessoas"** (`/pessoas`) e confirme que o registro cadastral da pessoa continua **100% ativo e preservado na igreja**.

### Passo 6 — Logout e Alternância do Cabeçalho
1. Efetue o logout da sessão.
2. Retorne para a Home (`/`) e confirme que o cabeçalho voltou imediatamente a exibir **"Entrar"**, sem exigir F5.

---

## 8. PROCEDIMENTO DE RECUPERAÇÃO (ROLLBACK)

Caso seja detectada qualquer anomalia durante o teste humano, o rollback instantâneo para o deployment anterior (**Pacote 75.71.8**) pode ser executado em menos de 1 minuto:

1. **Via CLI Vercel:**
   ```bash
   npx vercel rollback dpl_7yC4556P225q57uG71638u289Q4f
   ```
2. **Via Painel Vercel:**  
   Acessar o projeto `meuchamado-staging` → Deployments → Localizar o deployment `dpl_7yC4556P225q57uG71638u289Q4f` → Clicar nos três pontos → **"Promote to Production"**.

---

## 9. STATUS DAS PENDÊNCIAS PARA O MVP

- [x] Login sem necessidade de recarregar a tela (F5) — **Concluído e Homologado**
- [x] Cadastro de novos Pequenos Grupos — **Concluído e Homologado**
- [x] Contraste dos botões da landing page — **Concluído e Homologado**
- [x] Sincronização e persistência do Teste de Dons — **Concluído e Auditado no Supabase Staging**
- [x] Inclusão de pessoas cadastradas aos Pequenos Grupos — **Publicado e Operacional na Web Staging**
- [x] Cabeçalho público inteligente com estado autenticado — **Publicado e Operacional na Web Staging**
- [ ] Homologação humana final pelo proprietário no navegador — **Pronta para execução**.
