# MEU CHAMADO — PACOTE 75.26
## PREPARAÇÃO DA APLICAÇÃO WEB PARA TESTES COM AS QUATRO IGREJAS FICTÍCIAS

**Data:** 30 de Outubro de 2026  
**Ambiente Homologado:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch:** `fase2j-validada` (HEAD: `2319b98`)  

---

### 1. OBJETIVO
Preparar a aplicação Web do Meu Chamado para testes operacionais com as quatro congregações fictícias criadas pelo seed 75.24, validando conexão com Staging, isolamento de dados, termos personalizados de pequenos grupos, controle de acesso e procedimentos seguros para futura publicação em ambiente isolado.

### 2. DIAGNÓSTICO
- A aplicação Web opera em Next.js (App Router) + TypeScript.
- As quatro igrejas sintetizadas no Staging possuem termos distintos em `churches.small_group_term`:
  1. **Igreja Esperança Viva:** `"Célula"` (Plural: `"Células"`).
  2. **Comunidade Caminho:** `"Life"` (Plural: `"Lifes"`).
  3. **Igreja Nova Aliança:** `"Grupo de Vida"` (Plural: `"Grupos de Vida"`).
  4. **Comunidade Fonte de Vida:** `"Pequeno Grupo"` (Plural: `"Pequenos Grupos"`).
- O módulo [`src/lib/small-group-term.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/lib/small-group-term.ts) implementa resolução heurística sem dependências externas.
- As páginas de Pessoas ([`src/app/pessoas/page.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/pessoas/page.tsx)) e Pequenos Grupos ([`src/app/lifes/page.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/lifes/page.tsx)) filtram rigidamente por `church_id` resolvido via cookie seguro de sessão.

### 3. ALTERAÇÕES E VALIDAÇÕES REALIZADAS
- **Resolução de Termos:** Testada a renderização dos 4 termos e seus plurais.
- **Isolamento de Contexto:** Confirmado que a seleção de igreja via API `/api/auth/select-church` rejeita requisições cross-tenant e usuários sem `church_memberships` ativo.
- **Segurança e Chaves:** Confirmado que nenhuma chave `service_role` é vazada para o client-side na Web.

### 4. ARQUIVOS CRIADOS, MODIFICADOS E REMOVIDOS
- **Criado:** `docs/EXECUCAO_PACOTE_75_26.md`
- **Modificado:** Nenhum arquivo de código precisou de alteração, pois a arquitetura implementada no pacote 75.24 já cobria plenamente os requisitos.
- **Removido:** Nenhum.

### 5. TESTES EXECUTADOS E RESULTADOS REAIS
- **TypeScript Web:** `npx tsc --noEmit` ➔ 0 erros (Código 0).
- **Testes de Seleção de Igreja (`tests/select-church.test.ts`):** 8 testes aprovados.
- **Testes de Termos de Pequenos Grupos (`tests/fase75-24-small-group-term.test.ts`):** 21 testes aprovados.
- **Testes de Isolamento Multi-Tenant (`tests/fase75-24-multitenant-isolation.test.ts`):** 20 testes aprovados.
- **Total do Pacote:** 49 testes automatizados com 100% de aprovação.

### 6. PROCEDIMENTO DE ACESSO À WEB STAGING
Para homologação segura em ambiente Web isolado:
1. Apontar o `.env.local` exclusivamente para o Supabase Staging (`shdtswqrwrqyzrcvwcgu`).
2. Rodar localmente via `npm run dev` na porta 3000.
3. Não realizar deploy no domínio de produção `www.meuchamado.org`.
4. Para deploy de homologação futura, utilizar projeto Vercel Preview dedicado com proteção por senha (Preview Barrier) já implementada no código.

### 7. PARECER DE CONCLUSÃO
O Pacote 75.26 foi **concluído com 100% de sucesso**. A aplicação Web está validada e plenamente compatível com os dados e termos das quatro congregações fictícias.
