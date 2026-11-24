# MEU CHAMADO — PACOTE 75.72.6
## CORREÇÃO DO CABEÇALHO E CADASTRO DE NOVAS PESSOAS DIRETAMENTE NO LIFE

**Data de Execução:** 05/11/2026  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Ambientes Autorizados:**
- **Supabase Staging:** `shdtswqrwrqyzrcvwcgu`
- **Vercel Staging:** `meuchamado-staging` (`https://meuchamado-staging.vercel.app`)

**Ambientes Estritamente Preservados e Proibidos:**
- **Supabase Produção:** `tzhtvtgzxlfdmeupcgpg`
- **Vercel Produção:** `meuchamado`
- **Domínio Oficial de Produção:** `https://www.meuchamado.org`

---

### 1. OBJETIVO E ESCOPO

Corrigir dois pontos centrais reportados na homologação visual do proprietário:

1. **Duplicidade dos acessos no cabeçalho:**
   - Remoção dos botões duplicados "Meu Painel" e "Sair" exibidos simultaneamente fora e dentro do dropdown e na barra móvel secundária.
   - Apresentação estrita conforme contrato:
     - **Visitante:** `Entrar` + `Fazer o teste`.
     - **Autenticado:** `Fazer o teste` + `Menu de Conta` (contendo `Meu Painel` e `Sair`).
   - Navegação por teclado, tecla `Escape`, fechamento ao interagir fora e responsividade sem quebras ou sobreposições.

2. **Cadastro de novas pessoas diretamente no Life:**
   - No modal "Adicionar Pessoas", disponibilização de duas opções:
     - **Opção A — Pessoa Existente:** busca e seleção múltipla de pessoas já cadastradas na igreja.
     - **Opção B — Cadastrar Nova Pessoa:** formulário direto para registrar uma nova pessoa na igreja ativa e vinculá-la imediatamente ao Pequeno Grupo com papel de Participante, Auxiliar ou Anfitrião.
   - Exibição instantânea do novo participante na listagem sem necessidade de recarregar a página (F5).

---

### 2. ALTERAÇÕES IMPLEMENTADAS

#### A. Cabeçalho Inteligente Simplificado e Responsivo
- **`src/components/layout/HeaderAuthActions.tsx`**:
  - Reestruturado para exibir unicamente:
    - Visitante: Botão/link de texto `Entrar` (`/entrar`) e botão principal `Fazer o teste` (`/cadastro`).
    - Usuário Autenticado: Botão `Fazer o teste` e botão `Minha Conta` com ícone de avatar e chevron.
  - Dropdown acessível via clique e teclado (`Escape` para fechar com retorno de foco, `mousedown` e `touchstart` externos).
  - O dropdown contém `Meu Painel` (direcionando para a congregação ativa) e `Sair` (com fluxo seguro de logout que invalida o cookie de igreja e a sessão Supabase Auth sem fingir sucesso).
  - Remoção de qualquer duplicação fora do menu e eliminação de duplicação na barra de navegação secundária mobile (`isMobileNav={true}`).

#### B. Cadastro de Pessoa e Vinculação ao Life
- **`src/app/lifes/actions.ts`**:
  - Implementada a Server Action `createPersonAndAddToLifeAction`:
    - Validação de identificador UUID do grupo e campos da pessoa (`full_name`, `preferred_name`, `email`, `phone`, `situation`, `role`).
    - Resolução estrita do contexto multi-tenant (`church_id`) da sessão ativa.
    - RBAC: pastores, administradores e proprietários têm acesso irrestrito; líderes têm permissão sobre os grupos aos quais foram designados.
    - Gravação atômica da pessoa em `public.people` com `origin: 'life'` e `metadata: { created_via: 'life_detail_modal', life_id }`.
    - Tratamento de duplicidade de e-mail (Constraint 23505) com mensagem amigável orientando o uso de "Pessoa Existente".
    - Vinculação imediata em `public.life_members`. Se o papel for Auxiliar (`co_leader`) e não houver titular, sincroniza `lifes.co_leader_person_id`.
    - Revalidação das rotas `/lifes`, `/lifes/${lifeId}` e `/pessoas`.

- **`src/components/lifes/LifeMembersManagement.tsx`**:
  - Atualizado o modal "Adicionar Pessoas" com seletor de abas:
    - **Pessoa Existente:** fluxo original de pesquisa, filtro em tempo real e seleção múltipla.
    - **Cadastrar Nova Pessoa:** formulário limpo e intuitivo para inserção de dados cadastrais obrigatórios e opcionais, seleção de situação na igreja e função no grupo.
  - Atualização otimista e reativa do estado local: ao cadastrar, o participante aparece imediatamente na lista sem F5.

---

### 3. MATRIZ DE TESTES AUTOMATIZADOS

- **`tests/smart-header.test.ts`**: 13 testes unitários (100% aprovados).
  - Cenários de visitante, usuário com e sem igreja ativa.
  - Logout seguro e atualização sem F5.
  - Eliminação de duplicidades fora do menu.
  - Acessibilidade por teclado (Escape) e toque externo.
- **`tests/lifes-members.test.ts`**: 31 testes unitários (100% aprovados).
  - Inclusão e remoção segura de participantes.
  - Isolamento multi-tenant e RBAC.
  - Delegação atômica para RPCs PostgreSQL de liderança (Pacote 75.72.5).
  - Cadastro de nova pessoa diretamente no Life com papel configurável e tratamento de duplicidade.

Total: **44 testes executados e aprovados** com zero falhas.
