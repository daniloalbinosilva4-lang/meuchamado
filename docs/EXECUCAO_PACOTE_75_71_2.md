# RELATÓRIO DE EXECUÇÃO — PACOTE 75.71.2
## CORREÇÃO DO ACESSO À WEB STAGING E ROTAÇÃO SEGURA DE CREDENCIAIS

**Data:** 01/11/2026  
**Ambiente:** Homologação Web Staging (`https://meuchamado-staging.vercel.app`)  
**Status:** CONCLUÍDO E VALIDADO ONLINE COM SUCESSO (5/5 Testes Aprovados)

---

### 1. DIAGNÓSTICO DA CAUSA RAIZ

A barreira de homologação (`/preview-access` e middleware/proxy) apresentava a mensagem **"Senha de acesso incorreta"** mesmo quando o usuário inseria a credencial gerada anteriormente, devido aos seguintes fatores técnicos identificados na auditoria:

1. **Ausência de Sanitização (`.trim()`) nas Variáveis de Ambiente:**
   - Em `src/app/api/preview-barrier/route.ts` e `src/lib/auth/preview-barrier.ts`, o valor de `process.env.PREVIEW_ACCESS_PASSWORD` era lido diretamente sem tratamento de caracteres de controle de fim de linha (`\r`, `\n`) ou espaços adicionais.
   - Ao injetar variáveis de ambiente via stdin da Vercel CLI no sistema operacional Windows (`cmd`/PowerShell), um retorno de carro invisível (`\r`) foi concatenado ao final da string da variável (`mc_preview_...48chars...\r` = 49 bytes).
   - O validador de tempo constante (`timingSafeEqualStr` usando `crypto.timingSafeEqual`) exige estritamente que os comprimentos dos buffers sejam idênticos (`a.length === b.length`). Como a entrada do formulário possuía 48 caracteres e a variável de ambiente continha 49 bytes com o `\r`, o validador falhava imediatamente na comparação de tamanho, retornando `false` e disparando a mensagem "Senha de acesso incorreta".

2. **Divergência e Rotação do Segredo de Assinatura:**
   - O segredo de assinatura de cookies (`PREVIEW_BARRIER_SECRET`) precisava de sincronização idêntica entre o runtime Vercel e as funções de borda, além de exigir rotação para invalidar quaisquer tentativas de spoofing ou cookies remanescentes.

---

### 2. AÇÕES EXECUTADAS E CORREÇÕES DE CÓDIGO

#### A. Blindagem do Código de Autenticação contra Caracteres de Controle
Foram adicionadas regras estritas de sanitização (`.trim()`) em todos os pontos de consumo das credenciais:
1. `src/app/api/preview-barrier/route.ts`:
   - Sanitização de `configuredPassword` e `secret` com `.trim()`.
   - Limpeza e validação de `password` recebido no corpo da requisição com `.trim()`.
2. `src/lib/auth/preview-barrier.ts`:
   - Aplicação de `.trim()` em `getExpectedBarrierToken` e `isRequestAuthorized` para sanitizar `secret`, `configuredPassword` e tokens recebidos via cookies/headers.
3. `src/proxy.ts`:
   - Passagem de `(process.env.PREVIEW_ACCESS_PASSWORD || "").trim()` e `(process.env.PREVIEW_BARRIER_SECRET || "").trim()`.

#### B. Rotação Segura de Credenciais com Alta Entropia
Foi executado script criptográfico dedicado (`scripts/rotate-staging-credentials.mjs`):
- **Nova Senha de Acesso:** Gerada com prefixo identificador e 32 bytes hexadecimais aleatórios via `crypto.randomBytes(16).toString("hex")` (128 bits de entropia criptográfica).
- **Novo Segredo de Assinatura HMAC:** Gerado com 32 bytes aleatórios via `crypto.randomBytes(32).toString("hex")` (256 bits de entropia).
- **Aplicação Exclusiva no Projeto Staging:** Injetada via Vercel CLI com a flag `--sensitive` diretamente no projeto `meuchamado-staging` (`prj_dH60hLyKDUEUmKKwsrRZHh0xIKW0`) para todos os ambientes (`production`, `preview`, `development`).
- **Segurança Estrita de Sigilo:** A nova credencial NÃO foi impressa nos logs, NÃO foi registrada no chat e NÃO foi versionada no Git. Ela foi armazenada com permissões locais exclusivamente no arquivo privado fora do repositório:
  `C:\Projetos\.preview-access-staging.key`

#### C. Deploy Isolado e Ativação na Vercel
Foi acionado o deploy do projeto `meuchamado-staging` com o novo bundle corrigido e as variáveis atualizadas:
- **ID do Deploy:** `dpl_AQvAHZts5PrfrP9FFqHLoMYi9GKs`
- **Ambiente:** `production` (Target do projeto de homologação `meuchamado-staging`)
- **Ready State:** `READY`
- **URL Canônica:** `https://meuchamado-staging.vercel.app`
- **URL Imutável:** `https://meuchamado-staging-6ep0hlaqi-dan-albino.vercel.app`

---

### 3. EVIDÊNCIAS DE VALIDAÇÃO ONLINE

Foi executado o script de verificação funcional ponta a ponta `scripts/test-staging-auth-online.mjs` conectado diretamente a `https://meuchamado-staging.vercel.app`:

```
=== INICIANDO VALIDAÇÃO ONLINE DA BARREIRA DE HOMOLOGAÇÃO ===
Chave carregada do arquivo local seguro fora do repositório.
Comprimento da nova senha: 43

[TESTE 1] Tentando autenticação com a SENHA ANTIGA (revogada)...
✓ SUCESSO: Senha antiga rejeitada com HTTP 401: "Senha de acesso incorreta." (Tentativas restantes: 4).

[TESTE 2] Tentando autenticação com a NOVA SENHA...
✓ SUCESSO: Nova senha aceita com HTTP 200: "Acesso de homologação liberado com sucesso.".
Set-Cookie presente: true
✓ Cookie de barreira _mc_preview_barrier emitido com sucesso.

[TESTE 3] Acesso a /api/pessoas SEM cookie de barreira...
✓ SUCESSO: API bloqueada corretamente com HTTP 401 (preview_barrier_required).

[TESTE 4] Acesso a /api/pessoas COM cookie de barreira...
✓ SUCESSO: Barreira transposta com o cookie! Resposta HTTP 401 recebida da aplicação.

[TESTE 5] Verificando integridade da Produção (https://www.meuchamado.org)...
✓ SUCESSO: Produção respondendo HTTP 200 OK sem restrições de noindex.

=== RESUMO: 5 APROVADOS, 0 FALHAS ===
```

Além disso, foram validados os fluxos de navegação Web:
- **Acesso anônimo a `/`:** Retorna HTTP `307 Temporary Redirect` para `/preview-access?next=%2F`.
- **Acesso autenticado a `/` com o cookie `_mc_preview_barrier`:** Retorna HTTP `200 OK`, liberando o carregamento completo da interface da aplicação.

---

### 4. GARANTIA DE ISOLAMENTO E INTEGRIDADE DA PRODUÇÃO

1. **Projeto Vercel de Produção:** O projeto `meuchamado` (`prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H`) e o arquivo `.vercel/project.json` original não sofreram qualquer modificação.
2. **Domínio Comercial:** O domínio `https://www.meuchamado.org` responde HTTP 200 OK, com cabeçalhos e indexação intactos.
3. **Supabase Produção:** O banco `tzhtvtgzxlfdmeupcgpg` permanece 100% inalterado.
4. **Repositório Git:** Nenhum commit ou push foi executado; o repositório permanece no branch `fase2j-validada` e commit `2319b98`.
5. **Cópia de Trabalho Temporária:** O diretório de build isolado `C:\Projetos\meu-chamado-staging-workdir` foi removido após a publicação.

---

### 5. INSTRUÇÕES SEGURAS PARA O PROPRIETÁRIO

Para acessar a Web de Homologação em `https://meuchamado-staging.vercel.app`:

1. **Obter a Nova Senha Segura:**
   A credencial não é enviada por canais abertos. O proprietário pode consultá-la em qualquer um dos dois locais protegidos sob seu controle:
   - **Opção Local (Recomendada):** Abrir o arquivo privado fora do repositório:
     `C:\Projetos\.preview-access-staging.key`
     (Copiar o valor correspondente ao campo `PREVIEW_ACCESS_PASSWORD`).
   - **Opção Vercel Dashboard:** Acessar o projeto `meuchamado-staging` na Vercel:
     `https://vercel.com/dan-albino/meuchamado-staging/settings/environment-variables`
     (Visualizar o valor da variável sensível `PREVIEW_ACCESS_PASSWORD`).

2. **Acesso à Homologação:**
   - Navegar até: `https://meuchamado-staging.vercel.app`
   - Na tela de bloqueio com layout padronizado Meu Chamado, colar a nova senha no campo correspondente e clicar em **"Entrar na Homologação"**.
   - O acesso será liberado instantaneamente com sessão gravada no cookie seguro `_mc_preview_barrier`, permitindo a navegação e homologação das telas do sistema conectadas ao Supabase Staging (`shdtswqrwrqyzrcvwcgu`).
