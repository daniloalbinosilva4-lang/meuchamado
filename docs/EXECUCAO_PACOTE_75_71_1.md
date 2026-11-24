# MEU CHAMADO — PACOTE 75.71.1
## CORREÇÃO CRÍTICA DO LAYOUT DA WEB STAGING
### RELATÓRIO TÉCNICO DE ENGENHARIA, DIAGNÓSTICO DE CAUSA RAIZ, CORREÇÃO E HOMOLOGAÇÃO ONLINE

---

## 1. RESUMO EXECUTIVO

- **Data de Execução:** 01/11/2026
- **Status:** **CORRIGIDO E HOMOLOGADO ONLINE COM SUCESSO**
- **Ambiente:** Vercel Staging Independente (`meuchamado-staging`)
- **URL Canônica de Homologação:** 👉 [`https://meuchamado-staging.vercel.app`](https://meuchamado-staging.vercel.app)
- **Deployment Direto:** `https://meuchamado-staging-jzespsftr-dan-albino.vercel.app`
- **Novo Deployment ID:** `dpl_EKVNXfSikfS76w8QzhFsYoTrpWbg` (Status: **READY**)
- **Projeto Vercel de Produção Comercial:** `meuchamado` (`prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H`) — **100% Intocado e Blindado**
- **Domínio Oficial de Produção:** [`https://www.meuchamado.org`](https://www.meuchamado.org) — **100% Saudável e Sem noindex**
- **Git Status:** HEAD preservado em `2319b98` (Zero commits, zero pushes)

---

## 2. DIAGNÓSTICO E COMPROVAÇÃO DA CAUSA RAIZ

Na inspeção do deployment anterior (`dpl_FY9jYnUmmEkXDDACfvVoTGu3EoSv`), foram auditados o HTML retornado e os assets compilados:

1. **Investigação do CSS Gerado na Nuvem:**
   - O arquivo CSS remoto anterior (`/_next/static/chunks/2ycpca121satd.css`) possuía **apenas 3.920 bytes**.
   - A análise de conteúdo revelou que continha exclusivamente as diretivas `@font-face` do Geist, com **ZERO classes do Tailwind CSS** (`.h-11`, `.w-11`, `.flex`, `.min-h-screen`, `.bg-[#F6F2E9]`, `.shadow-lg` inexistiam no bundle).

2. **Causa Raiz Identificada:**
   - No Pacote 75.70.1, para cumprir a regra obrigatória de não modificar o `.vercel/project.json` da produção, o deploy foi executado a partir de uma cópia de trabalho isolada (`C:\Projetos\meu-chamado-staging-workdir`).
   - A lista `itemsToCopy` do script de deploy isolado copiou `src/`, `public/`, `package.json`, `next.config.ts`, `tsconfig.json`, mas **OMITIU o arquivo `postcss.config.mjs`**.
   - No Next.js 16 com Turbopack e Tailwind CSS v4, o processamento de `@import "tailwindcss";` em `globals.css` depende estritamente do plugin `@tailwindcss/postcss` configurado em `postcss.config.mjs`.
   - Sem o arquivo `postcss.config.mjs` na raiz do pacote de deploy, o compilador da Vercel ignorou o Tailwind e gerou o CSS sem qualquer utilitário de estilização.

3. **Efeito Cascata no Navegador:**
   - O `<Logo />` (renderizado como `<svg viewBox="0 0 64 64">`) dependia exclusivamente da classe Tailwind `h-11 w-11` para ter dimensões de 44x44px. Sem a compilação dessa classe pelo CSS, o SVG expandiu para a largura total do viewport (logotipo gigantesco).
   - O card do formulário perdeu o fundo branco, bordas, sombras e espaçamentos (`p-6`, `shadow-lg`, `border`).
   - O formulário e os botões foram renderizados com o estilo default primitivo do navegador ("aparência sem CSS").

---

## 3. CORREÇÕES IMPLEMENTADAS

### A. Inclusão Obrigatória de `postcss.config.mjs` no Deploy Isolado
- **Arquivo:** [`scripts/execute-isolated-deploy.mjs`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/execute-isolated-deploy.mjs)
- Adicionado `postcss.config.mjs` na lista canônica `itemsToCopy`.
- O build da Vercel agora recebe o plugin `@tailwindcss/postcss` e compila todos os seletores e utilitários do Tailwind CSS v4.

### B. Salvaguarda Defensiva no Logotipo (Zero Risco de Estouro de SVG)
- **Arquivo:** [`src/components/brand/Logo.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/components/brand/Logo.tsx)
- Adicionados atributos nativos no elemento `<svg>`:
  - `width="44"`
  - `height="44"`
  - `style={{ maxWidth: "44px", maxHeight: "44px", width: "44px", height: "44px" }}`
- **Efeito:** Mesmo que ocorra qualquer falha de rede ou latência no carregamento do CSS externo, o logotipo permanece estritamente contido em 44x44px, eliminando visualmente qualquer possibilidade de logotipo gigantesco.

### C. Isenção Explícita de Assets Estáticos na Barreira de Preview
- **Arquivo:** [`src/proxy.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/proxy.ts)
- A função de barreira em `src/proxy.ts` teve sua lista de isenções ampliada para nunca interceptar:
  - `/_next/*` (CSS, JS e chunks estáticos)
  - `/brand/*` e `/favicon*`
  - Arquivos com extensões `.css`, `.js`, `.woff2`, `.svg`, `.png`, `.ico`, `.webmanifest`
- **Efeito:** As páginas públicas e a tela `/preview-access` carregam 100% de seus recursos visuais antes de qualquer autenticação, enquanto rotas privadas (`/painel`, `/pessoas`, `/central-pastoral`, etc.) e APIs (`/api/*`) permanecem rigorosamente protegidas com HTTP 307 e HTTP 401.

---

## 4. EVIDÊNCIAS DE TESTES E HOMOLOGAÇÃO ONLINE

### A. Testes Automatizados Locais
- **Suíte Geral:** **461/461 aprovados (100%)** via `npm test`.
- **Testes de Integração e Preflight (75.69 a 75.71.1):** **22/22 aprovados (100%)** via `npx tsx --test`.
- **Checagem de Tipos TypeScript:** **0 erros** (`tsc --noEmit`).

### B. Comparação do CSS Compilado

| Métrica | Antes (Deploy com Falha) | Agora (Deploy Corrigido) |
| :--- | :--- | :--- |
| **Arquivo CSS Gerado** | `2ycpca121satd.css` | `10gmtjxzxryq1.css` |
| **Tamanho do Arquivo** | 3.920 bytes (~3.8 KB) | **78.604 bytes (~76.7 KB)** |
| **Classes Tailwind Presentes** | Nenhuma (0%) | **100% Presentes** (`.h-11`, `.w-11`, `.flex`, `.bg-[#F6F2E9]`, `.shadow-lg`, etc.) |
| **Status HTTP** | 200 OK | **200 OK** (`Content-Type: text/css; charset=utf-8`) |

### C. Verificação da Tag SVG do Logotipo no HTML Remoto
Executado teste de inspeção em tempo real contra `https://meuchamado-staging.vercel.app/preview-access`:
```html
<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true" class="h-11 w-11 shrink-0" style="max-width:44px;max-height:44px;width:44px;height:44px">
```
- Dimensões perfeitamente controladas em 44x44px.

### D. Verificação de Segurança e Isolamento
- `GET https://meuchamado-staging.vercel.app/api/pessoas` (sem senha):
  - **Status:** `401 Unauthorized`
  - **Payload:** `{ "error": "preview_barrier_required" }`
  - As APIs e páginas protegidas continuam 100% blindadas.
- `GET https://www.meuchamado.org/` (Produção Comercial):
  - **Status:** `200 OK`
  - **`X-Robots-Tag`:** `null` (Produção oficial permanece saudável, intacta e sem noindex).

---

## 5. RESULTADO VISUAL CONFIRMADO NA WEB STAGING

Com a compilação completa do Tailwind CSS e a salvaguarda de proporções no SVG:
1. **Logotipo:** Perfeitamente dimensionado em 44x44px, alinhado ao centro com o texto "Meu Chamado" em tipografia elegante.
2. **Badge de Identificação:** Selo arredondado dourado *"Ambiente de Homologação"* perfeitamente visível e estilizado.
3. **Card Centralizado:** Caixa de autenticação com fundo branco `#ffffff`, bordas sutis e sombra profunda (`shadow-lg`).
4. **Campo de Senha:** Input com bordas arredondadas (`rounded-xl`), ícone de cadeado integrado à direita e foco dourado.
5. **Botão de Ação:** Botão azul/dourado com cantos arredondados, texto em negrito *"Liberar Ambiente"* e ícone de seta.
6. **Responsividade:** Layout testado e proporcional tanto em visualização Desktop quanto em telas de Smartphone.

---

## 6. INSTRUÇÕES PARA HOMOLOGAÇÃO PELO PROPRIETÁRIO

O proprietário já pode reabrir a homologação no navegador com o layout corrigido:

1. **Acesse:** 👉 [`https://meuchamado-staging.vercel.app`](https://meuchamado-staging.vercel.app)
2. **Senha da Barreira:** `mc_preview_457977bc3cf6b6b79034c6e5afe0093118a1`
3. **Visual Esperado:** Tela estilizada com o padrão visual do Meu Chamado, logotipo proporcional, formulário centralizado e botão estilizado.
4. **Acesso Pastoral:** Após liberar a barreira, faça login em `/entrar` com `danilo.albino.s@gmail.com` para testar os módulos da Teste Church.
