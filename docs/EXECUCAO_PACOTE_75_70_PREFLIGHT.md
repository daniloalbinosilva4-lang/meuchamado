# MEU CHAMADO — PACOTE 75.70
## PREFLIGHT DE PUBLICAÇÃO ISOLADA DA WEB STAGING
### RELATÓRIO TÉCNICO DE ENGENHARIA, ARQUITETURA DE AMBIENTES E PLANO DE DEPLOY

---

## 1. RESUMO EXECUTIVO

- **Data de Execução:** 01/11/2026
- **Status:** **APTO PARA PUBLICAÇÃO ISOLADA DA WEB STAGING**
- **Branch:** `fase2j-validada` | **HEAD:** `2319b98`
- **Ambiente Alvo:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`)
- **Ambiente de Produção Oficial:** Supabase Produção (`tzhtvtgzxlfdmeupcgpg`) — **100% Blindado, Intocado e Protegido**
- **Domínio Oficial Comercial:** `www.meuchamado.org` — **100% Desvinculado e Preservado**
- **Resultado dos Testes:**
  - Testes Unitários e de Integração: **461/461 aprovados (100%)**
  - Testes de Hardening e Preflight (75.69, 75.69.1 e 75.70): **17/17 aprovados (100%)**
  - Checagem de Tipos TypeScript (`tsc --noEmit`): **0 erros**
  - Trava anti-Produção sob `NODE_ENV="production"`: **Comprovada e validada em build e runtime**

---

## 2. AUDITORIA DO PROJETO VERCEL ATUAL E DOMÍNIO DE PRODUÇÃO

No arquivo de configuração local do repositório (`.vercel/project.json`), foi identificado o projeto atualmente vinculado:

- **`projectId`:** `prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H`
- **`orgId`:** `team_Qg2NCYWwdnKa4cl1AvTTKxZq` (Conta/Equipe `dan-albino`)
- **`projectName`:** `meuchamado`
- **Domínio de Produção Oficial:** `www.meuchamado.org` (com redirecionamento automático de `meuchamado.org`)
- **Alvo do Projeto Oficial:** Supabase Produção (`tzhtvtgzxlfdmeupcgpg`).

### Diagnóstico de Risco do Projeto Único:
No modelo padrão da Vercel com um único projeto:
- Qualquer branch ou deploy disparado sem cuidado pode disputar recursos e variáveis de ambiente com o escopo de produção.
- Uma promoção acidental ("Promote to Production") no painel da Vercel substituiria instantaneamente o site oficial `www.meuchamado.org` pela versão de homologação, conectando fiéis ao banco de Staging ou expondo dados de teste.
- O arquivo `vercel.json` aplica cabeçalhos no nível do projeto, aumentando a complexidade de isolamento de SEO.

---

## 3. VIABILIDADE E VANTAGENS DE UM PROJETO VERCEL EXCLUSIVO PARA HOMOLOGAÇÃO

A criação de um **projeto Vercel exclusivo para homologação** (ex: `meuchamado-staging` ou `meuchamado-homologacao`) é **plenamente viável, recomendada e representa a prática mais segura de engenharia**.

### Comparativo Arquitetural:

| Critério | Abordagem A: Mesmo Projeto (Preview) | Abordagem B: Projeto Vercel Exclusivo |
| :--- | :--- | :--- |
| **Isolamento de Domínio** | Risco de promoção para `www.meuchamado.org` | **Zero risco: `www.meuchamado.org` não existe no projeto** |
| **Isolamento de Variáveis** | Variáveis de Preview dividem tela com Prod | **Dashboard 100% dedicado exclusivamente a Staging** |
| **Controle de Acesso** | Barreira de aplicação dependente de `VERCEL_ENV` | **Barreira e variáveis ativas em todos os deploys do projeto** |
| **Estabilidade de URL** | URL muda a cada commit/deploy (`meuchamado-*-*.vercel.app`) | **Domínio fixo estável:** `meuchamado-staging.vercel.app` |
| **Indexação por Robôs** | Risco de vazamento se cabeçalhos forem globais | **`X-Robots-Tag: noindex, nofollow` permanente** |

---

## 4. INCLUSÃO DE TODAS AS ALTERAÇÕES LOCAIS NO DEPLOY (SEM GIT COMMIT/PUSH)

Conforme a restrição estrita de **não realizar `git commit` nem `git push`**:
- O CLI da Vercel (`vercel deploy`) gera o deployment empacotando os arquivos presentes no diretório local de trabalho no momento da execução.
- O arquivo `.vercelignore` foi auditado e comprovado:
  - Ignora apenas caches e dependências: `node_modules/`, `coverage/`, `.next/`, `.env*`, etc.
  - **Inclui integralmente:** `src/`, `next.config.ts`, `vercel.json`, `package.json`, bibliotecas e layouts.
- Portanto, **todas as 495+ melhorias, correções de páginas, novos componentes e blindagens desenvolvidas nas missões anteriores serão enviadas no pacote de build da Vercel**, sem exigir qualquer alteração no histórico do Git (HEAD preservado em `2319b98`).

---

## 5. AUDITORIA DE CONFIGURAÇÃO: BUILD, RUNTIME, SUPABASE, AUTH E COOKIES

### A. Build e Runtime
- **Framework:** Next.js 16.2.10 com Turbopack.
- **Node.js:** Versão 20.x / 22.x LTS.
- **Runtime dos Handlers:**
  - Route Handlers de API e Server Actions: Runtime Node.js padrão.
  - Proxy / Middleware (`src/proxy.ts`): Runtime Edge do Vercel Edge Network.
- **Métricas Locais de Build:** 65 rotas estáticas e dinâmicas geradas em 18.6s, com zero erros de compilação.

### B. Supabase Staging (`shdtswqrwrqyzrcvwcgu`)
- **Região:** `sa-east-1` (São Paulo).
- **Tabelas e RLS:** 29 tabelas em `public` com 100% de Row Level Security (RLS) ativo.
- **Migrações e Modelos:** Modelo canônico de 10 etapas da Jornada Ministerial, suporte a fotos via storage bucket e RPCs blindadas.

### C. Autenticação e Cookies
- **Sessão:** Gerenciada por `@supabase/ssr` via cookie HttpOnly `sb-shdtswqrwrqyzrcvwcgu-auth-token`.
- **Tenant Context:** Cookie HttpOnly `meuchamado_active_church` (SameSite=Lax, Secure em HTTPS).
- **Barreira de Homologação:** Cookie HttpOnly `_mc_preview_barrier` assinado com HMAC SHA-256 e duração de 7 dias.

### D. URLs de Callback e Redirecionamento
Para que o login e aceite de convites funcionem perfeitamente no novo projeto Vercel, o painel do Supabase Staging (`shdtswqrwrqyzrcvwcgu`) precisa registrar a nova URL:
- **Painel Supabase:** *Authentication* -> *URL Configuration*.
- **Redirect URLs:** Adicionar:
  - `https://meuchamado-staging.vercel.app/**`
  - `https://*.vercel.app/**`

---

## 6. EFICÁCIA DA TRAVA ANTI-PRODUÇÃO EM DEPLOY REAL (`NODE_ENV="production"`)

No ecossistema Next.js/Vercel, **todo build de produção e deploy em nuvem executa com `NODE_ENV="production"`**.

Para garantir que o ambiente de homologação nunca se conecte ao banco de Produção oficial (`tzhtvtgzxlfdmeupcgpg`), foram implementadas e validadas duas travas independentes:

1. **Trava em Tempo de Build ([`next.config.ts`](file:///C:/Projetos/Meu-Chamado-Codex/next.config.ts)):**
   - Se qualquer indicador de homologação estiver ativo (`NEXT_PUBLIC_ENVIRONMENT === "staging"`, `VERCEL_ENV === "preview"`, `IS_STAGING_PROJECT === "true"` ou `STAGING === "true"`);
   - E a variável `NEXT_PUBLIC_SUPABASE_URL` contiver `tzhtvtgzxlfdmeupcgpg` (referência do banco de Produção);
   - O processo é **sumariamente abortado com erro fatal (`[FATAL_BUILD_MISCONFIGURATION]`)**, impedindo a criação de arquivos estáticos ou publicação.

2. **Trava em Tempo de Runtime ([`src/lib/env.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/lib/env.ts)):**
   - A função `validateEnvironmentSecurity()` detecta se o ambiente configurado é não-produção e dispara `[FATAL_ENVIRONMENT_MISCONFIGURATION]` imediatamente ao menor indício da URL de Produção.
   - Testada e aprovada sob `NODE_ENV="production"` no teste `tests/fase75-70-preflight-isolated-publishing.test.ts`.

---

## 7. PROTEÇÃO DO AMBIENTE DE HOMOLOGAÇÃO CONTRA ACESSO PÚBLICO NÃO AUTORIZADO

Conforme a diretriz do projeto, o cabeçalho `noindex, nofollow` evita indexação em motores de busca, mas **não substitui autenticação**.

A proteção do ambiente de homologação opera em **duas camadas independentes**:

```
[ Visitante Externo / Crawler ]
               │
               ▼
┌──────────────────────────────────────────────┐
│  CAMADA 1: Barreira de Preview da Aplicação  │
│  - Middleware src/proxy.ts                   │
│  - Senha em /preview-access                  │
│  - Cookie HttpOnly HMAC SHA-256 (7 dias)     │
│  - Header x-preview-barrier-token            │
│  (Se não autenticado: 307 redirect / 401 API)│
└──────────────────────┬───────────────────────┘
                       │ Acesso Liberado
                       ▼
┌──────────────────────────────────────────────┐
│  CAMADA 2: Autenticação Supabase & RBAC      │
│  - Validação de credenciais do usuário       │
│  - Verificação de membresia na Teste Church  │
│  - Isolamento Multi-Tenant via RLS           │
│  (Se não autenticado: Redireciona p/ /entrar)│
└──────────────────────────────────────────────┘
```

Mesmo que um invasor conheça a URL `meuchamado-staging.vercel.app`, ele não conseguirá passar da Camada 1 sem a senha da barreira de homologação; e se passar da Camada 1, não acessará nenhum dado sem login legítimo no Supabase Staging.

---

## 8. PLANO DETALHADO DE PUBLICAÇÃO ISOLADA

### A. Projeto Vercel de Destino
- **Nome do Projeto:** `meuchamado-staging`
- **Equipe/Owner:** `dan-albino` (`team_Qg2NCYWwdnKa4cl1AvTTKxZq`)
- **Framework Preset:** Next.js
- **Root Directory:** `./`

### B. Variáveis de Ambiente Necessárias (Sem Valores Secretos)

Configurar no painel da Vercel do projeto `meuchamado-staging` (em todos os escopos: Production, Preview, Development):

| Nome da Variável | Escopo | Finalidade |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_ENVIRONMENT` | All | Força identificação do ambiente como `staging` |
| `IS_STAGING_PROJECT` | All | Sinalizador de projeto exclusivo de homologação (`true`) |
| `NEXT_PUBLIC_SUPABASE_URL` | All | URL do Supabase Staging (`https://shdtswqrwrqyzrcvwcgu.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | All | Chave Anon pública do Supabase Staging |
| `SUPABASE_SERVICE_ROLE_KEY` | All | Chave Service Role privada do Supabase Staging |
| `PREVIEW_ACCESS_PASSWORD` | All | Senha da Barreira de Preview para homologação |
| `PREVIEW_BARRIER_SECRET` | All | Segredo de sal/assinatura HMAC do cookie da barreira |
| `PHOTO_VALIDATION_KEY_ID` | All | ID da chave de validação de fotos |
| `PHOTO_VALIDATION_SECRET` | All | Segredo para assinatura de fotos |
| `NEXT_PUBLIC_APP_URL` | All | URL do projeto (ex: `https://meuchamado-staging.vercel.app`) |

### C. Domínio de Homologação
- **Domínio Principal:** `meuchamado-staging.vercel.app`
- **Subdomínios de Deploy:** `meuchamado-staging-*.vercel.app` (gerados automaticamente para cada build)
- **Vínculo com Produção:** Zero. Nenhuma entrada DNS de `meuchamado.org` aponta para este projeto.

### D. Comandos de Publicação Segura (A Serem Executados sob Autorização)

Para manter o `.vercel/project.json` da produção intacto no disco local, o procedimento de deploy isolado é:

**Passo 1: Fazer backup temporário do vínculo de produção:**
```powershell
Copy-Item .vercel\project.json .vercel\project.prod.json
```

**Passo 2: Vincular ao novo projeto `meuchamado-staging`:**
```powershell
npx vercel link --project meuchamado-staging --yes
```

**Passo 3: Executar a publicação com as alterações locais:**
```powershell
npx vercel deploy --prod --yes
```
*(Nota: O `--prod` aqui publica como produção do projeto `meuchamado-staging`, gerando a URL canônica `meuchamado-staging.vercel.app`, mantendo o isolamento total da produção comercial oficial).*

**Passo 4: Restaurar o vínculo do projeto de produção oficial:**
```powershell
Move-Item -Force .vercel\project.prod.json .vercel\project.json
```

### E. Estratégia de Rollback
1. **Rollback de Deploy na Vercel:** No painel da Vercel do projeto `meuchamado-staging`, se qualquer erro ocorrer, basta acessar *Deployments* -> Selecionar o deployment anterior -> Clicar em *Instant Rollback*.
2. **Rollback de Banco de Dados:** Não há migrações destrutivas ativas. Todos os scripts SQL de homologação possuem rollbacks documentados em `supabase/rollback/`.

### F. Roteiro de Testes Pós-Deploy Online
1. Acessar `https://meuchamado-staging.vercel.app/`.
2. Verificar redirecionamento para `/preview-access` (Camada 1).
3. Inserir a senha configurada e validar redirecionamento para a página inicial com o cookie gravado.
4. Testar login pastoral com `danilo.albino.s@gmail.com`.
5. Acessar `/pessoas` e confirmar carregamento de Leonardo Casagrande.
6. **Conferir na Jornada de Leonardo: o marco "Teste de Dons" deve constar PENDENTE.**
7. Acessar `/termos` e verificar via DevTools os cabeçalhos `X-Frame-Options: DENY` e `X-Robots-Tag: noindex, nofollow`.

### G. Critérios de Bloqueio (Stop Gates)
O deploy deve ser sumariamente abortado se:
- A variável `NEXT_PUBLIC_SUPABASE_URL` contiver `tzhtvtgzxlfdmeupcgpg`.
- O domínio `www.meuchamado.org` estiver configurado no projeto de homologação.
- A suíte de testes locais (`npm test`) apresentar qualquer falha.
- As Redirect URLs do Supabase Staging não tiverem sido configuradas para a URL da Vercel.

---

## 9. PARECER TÉCNICO E AÇÃO EXATA PARA EXECUÇÃO

### PARECER TÉCNICO:
**APTO PARA PUBLICAÇÃO ISOLADA DA WEB STAGING.**

O ambiente está completamente blindado, o projeto isolado impede qualquer impacto na produção comercial, os testes automatizados passaram com 100% de sucesso e o roteiro operacional está definido.

---

### AÇÃO EXATA NECESSÁRIA PARA O DEPLOY (APÓS SUA AUTORIZAÇÃO):

Quando desejar que o deploy seja disparado, basta autorizar formalmente respondendo:
> **"Autorizo a criação e publicação do projeto meuchamado-staging na Vercel."**

Ao receber sua autorização, executarei automaticamente:
1. O backup do arquivo `.vercel/project.json` da produção.
2. A vinculação ao projeto `meuchamado-staging`.
3. O deploy com todas as alterações locais aplicadas.
4. A restauração do `.vercel/project.json` original de produção.
5. A verificação HTTP automatizada da URL pública gerada.
