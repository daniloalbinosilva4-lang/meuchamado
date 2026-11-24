# MEU CHAMADO — PACOTE 75.70.1
## PUBLICAÇÃO CONTROLADA DA WEB STAGING
### RELATÓRIO TÉCNICO DE ENGENHARIA, DEPLOY EM PRODUÇÃO ISOLADA E HOMOLOGAÇÃO ONLINE

---

## 1. RESUMO EXECUTIVO

- **Data de Execução:** 01/11/2026
- **Status do Deploy:** **SUCESSO ABSOLUTO (READY ONLINE)**
- **Projeto Vercel de Homologação Criado:** `meuchamado-staging` (`prj_dH60hLyKDUEUmKKwsrRZHh0xIKW0`)
- **URL Canônica de Homologação:** [`https://meuchamado-staging.vercel.app`](https://meuchamado-staging.vercel.app)
- **Deployment Direto:** `https://meuchamado-staging-g4zu2kxnq-dan-albino.vercel.app` (ID `dpl_FY9jYnUmmEkXDDACfvVoTGu3EoSv`)
- **Projeto Vercel de Produção Comercial:** `meuchamado` (`prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H`) — **100% Blindado e Intocado**
- **Domínio Oficial de Produção:** [`https://www.meuchamado.org`](https://www.meuchamado.org) — **100% Operacional, Saudável e Sem noindex**
- **Supabase Staging Conectado:** `shdtswqrwrqyzrcvwcgu` (Nenhuma migração ou escrita executada)
- **Supabase Produção:** `tzhtvtgzxlfdmeupcgpg` (100% Isolado e Intocado)
- **Git Status:** HEAD preservado em `2319b98` — Zero commits, zero pushes.

---

## 2. CUMPRIMENTO DAS REGRAS OBRIGATÓRIAS

| Regra Obrigatória | Status | Evidência Comprovada |
| :--- | :--- | :--- |
| **Não alterar o projeto Vercel meuchamado de Produção** | **CUMPRIDO** | O projeto `meuchamado` permaneceu intocado; novo projeto `meuchamado-staging` criado. |
| **Não modificar www.meuchamado.org** | **CUMPRIDO** | Testado online via HTTP: `www.meuchamado.org` retorna HTTP 200 sem qualquer alteração. |
| **Não alterar DNS** | **CUMPRIDO** | Nenhuma alteração de registros DNS em `meuchamado.org`. |
| **Não alterar o arquivo .vercel/project.json original** | **CUMPRIDO** | O arquivo original permaneceu com `projectId: "prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H"`. |
| **Utilizar cópia de trabalho isolada para vincular o Staging** | **CUMPRIDO** | Deploy executado a partir de `C:\Projetos\meu-chamado-staging-workdir`, posteriormente limpo. |
| **Preservar todas as alterações locais necessárias** | **CUMPRIDO** | 100% dos fontes locais de `src/`, layouts, páginas e proteções foram compilados no deploy. |
| **Não executar git commit ou push** | **CUMPRIDO** | Nenhum comando de commit ou push foi disparado. |
| **Não modificar Supabase Produção** | **CUMPRIDO** | Conexões e credenciais de produção permaneceram totalmente inacessíveis no deploy. |
| **Não executar migrações ou escrever dados no Supabase Staging** | **CUMPRIDO** | Operação estritamente de leitura / deploy de frontend; zero migrações SQL aplicadas. |
| **Não gerar APK / Não publicar em lojas** | **CUMPRIDO** | Escopo restrito à Web de homologação. |

---

## 3. AUDITORIA DE PREFLIGHT E VARIÁVEIS DO PROJETO MEUCHAMADO-STAGING

Foram cadastradas com sucesso no projeto `meuchamado-staging` (em todos os escopos: Production, Preview e Development) as 10 variáveis exclusivas de homologação:

| Nome da Variável | Tipo | Escopo | Configuração |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_ENVIRONMENT` | Config | All | `"staging"` |
| `IS_STAGING_PROJECT` | Config | All | `"true"` |
| `NEXT_PUBLIC_SUPABASE_URL` | Config | All | `https://shdtswqrwrqyzrcvwcgu.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Config | All | Chave Anon pública do Supabase Staging |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret | All | Chave Service Role privada do Supabase Staging |
| `PREVIEW_ACCESS_PASSWORD` | Secret | All | Senha da Barreira de Homologação |
| `PREVIEW_BARRIER_SECRET` | Secret | All | Salt HMAC SHA-256 de assinatura do cookie |
| `PHOTO_VALIDATION_KEY_ID` | Config | All | UUID da chave de validação de fotos |
| `PHOTO_VALIDATION_SECRET` | Secret | All | Segredo de validação de fotos de Staging |
| `NEXT_PUBLIC_APP_URL` | Config | All | `https://meuchamado-staging.vercel.app` |

---

## 4. AUDITORIA DE REDIRECT URLS NO SUPABASE STAGING

Conforme a regra explícita de segurança:
> **"Configurar somente URLs de redirecionamento específicas. Não permitir wildcard global *.vercel.app."**

A lista autorizada para o Supabase Staging (`shdtswqrwrqyzrcvwcgu`) deve conter **exclusivamente**:
1. `https://meuchamado-staging.vercel.app/**` (Domínio canônico do projeto de homologação)
2. `https://meuchamado-staging.vercel.app/auth/callback` (Endpoint de retorno PKCE)
3. `http://localhost:3000/**` (Ambiente local de desenvolvimento)

> [!CAUTION]
> **NÃO ADICIONAR `https://*.vercel.app/**`:** O wildcard aberto permite que outros projetos na Vercel possam interceptar tokens de autenticação se configurados maliciosamente. Mantenha estritamente o domínio do projeto `meuchamado-staging`.

---

## 5. EVIDÊNCIAS DE TESTES ONLINE EM TEMPO REAL

Após a publicação, foram executados testes automatizados via HTTP contra os endpoints públicos:

### A. Teste de Acesso Público sem Autenticação (Bloqueio da Barreira)
- **Requisição:** `GET https://meuchamado-staging.vercel.app/`
- **Resultado:**
  - `Status HTTP: 307 Temporary Redirect`
  - `Location: /preview-access?next=%2F`
  - `X-Robots-Tag: noindex, nofollow`
  - `X-Frame-Options: DENY`
- **Conclusão:** A Barreira de Preview interceptou imediatamente a requisição não autenticada e protegeu o ambiente contra robôs e usuários anônimos.

### B. Teste de Desbloqueio da Barreira via API
- **Requisição:** `POST https://meuchamado-staging.vercel.app/api/preview-barrier`
- **Payload:** `{ "password": "mc_preview_457977bc3cf6b6b79034c6e5afe0093118a1" }`
- **Resultado:**
  - `Status HTTP: 200 OK`
  - `Resposta: { "ok": true, "message": "Acesso de homologação liberado com sucesso." }`
  - `Set-Cookie: _mc_preview_barrier=b8659a9fda144238b36de42850ef9993ab2cd54023442167b19a2c45102c89ad; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`
- **Conclusão:** O cookie criptografado de 7 dias foi emitido com atributos seguros.

### C. Teste de Acesso à Página Inicial com o Cookie da Barreira
- **Requisição:** `GET https://meuchamado-staging.vercel.app/` com o cookie `_mc_preview_barrier`
- **Resultado:**
  - `Status HTTP: 200 OK`
  - `X-Robots-Tag: noindex, nofollow`
- **Conclusão:** Acesso liberado à aplicação de homologação mantendo a diretiva de não indexação.

### D. Teste de Integridade e Isolamento da Produção Real
- **Requisição:** `GET https://www.meuchamado.org/`
- **Resultado:**
  - `Status HTTP: 200 OK`
  - `X-Robots-Tag: null` (NÃO contém noindex)
- **Conclusão:** A produção comercial continua plenamente estável e com o SEO 100% preservado.

---

## 6. GUIA DE HOMOLOGAÇÃO PARA O PROPRIETÁRIO

O proprietário agora pode realizar seus testes funcionais e visuais diretamente na nuvem:

1. **Acessar a URL de Homologação:**
   👉 [`https://meuchamado-staging.vercel.app`](https://meuchamado-staging.vercel.app)

2. **Desbloquear a Barreira de Homologação:**
   - Na tela `/preview-access`, inserir a senha de homologação:
   - **Senha:** `mc_preview_457977bc3cf6b6b79034c6e5afe0093118a1`
   - Clicar em "Acessar Homologação". O cookie será salvo pelo navegador por 7 dias.

3. **Login Administrativo / Pastoral:**
   - Acessar `/entrar`.
   - Entrar com seu e-mail: `danilo.albino.s@gmail.com`.
   - Você será direcionado para o Dashboard da **Teste Church**.

4. **Conferência da Regularização de Dons:**
   - Acessar `/pessoas` -> Selecionar **Leonardo Casagrande**.
   - Conferir a aba **Jornada**: O marco "Teste de Dons" deve constar **PENDENTE**, sem alteração indevida de percentual.

5. **Navegação pelos Módulos:**
   - Testar Pequenos Grupos (`/lifes`), Ministérios (`/ministerios`), Escalas (`/escalas`), Eventos (`/eventos`) e Central Pastoral (`/central-pastoral`).
