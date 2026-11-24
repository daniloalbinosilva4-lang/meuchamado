# MEU CHAMADO — PACOTE 75.72.8
## ATIVAÇÃO DO CADASTRO ATÔMICO DE PESSOAS DIRETAMENTE NOS LIFES

**Data de Execução:** 06/11/2026  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Ambientes de Destino Autorizados:**
- **Supabase Staging:** `shdtswqrwrqyzrcvwcgu`
- **Vercel Staging:** `meuchamado-staging` (`https://meuchamado-staging.vercel.app`)

**Ambientes Estritamente Preservados e Proibidos:**
- **Supabase Produção:** `tzhtvtgzxlfdmeupcgpg`
- **Vercel Produção:** `meuchamado`
- **Domínio Oficial de Produção:** `https://www.meuchamado.org`
- **Mobile / Android:** v10 (100% intocado)

---

### 1. OBJETIVO E ESCOPO

Ativar com segurança o fluxo completo de cadastro de uma nova pessoa diretamente em um Pequeno Grupo (Life) com persistência atômica no banco de dados:

1. **Validação de Segurança Estrita:** Auditoria completa da procedure contra 20 requisitos formais de consistência, RBAC, RLS, concorrência, idempotência e isolamento multi-tenant.
2. **Aplicação Supervisionada no Staging:** Instalação exclusiva da procedure `create_person_and_add_to_life` no Supabase Staging (`shdtswqrwrqyzrcvwcgu`).
3. **Publicação Isolada na Web Staging:** Deploy da aplicação compilada com Turbopack para `meuchamado-staging` na Vercel via script isolado.
4. **Verificação Online Automatizada:** Bateria de testes de homologação contra o ambiente remoto ativo, sem criação de registros artificiais no banco.

---

### 2. RESULTADO DA REVISÃO DE SEGURANÇA (ETAPA 1)

A procedure `create_person_and_add_to_life` foi submetida à auditoria dos 20 itens de conformidade:

| # | Requisito de Segurança | Status | Mecanismo de Implementação |
| :-: | :--- | :-: | :--- |
| **1** | Consistência com o schema real do Staging | **CONFORME** | Colunas validadas via `information_schema.columns` (`people`, `lifes`, `life_members`). |
| **2** | Transação PostgreSQL única | **CONFORME** | Bloco único `PL/pgSQL` com tratamento atômico (`BEGIN ... EXCEPTION ... END`). |
| **3** | Validação da congregação ativa no servidor | **CONFORME** | Consulta em `church_memberships` combinada com `churches.status IN ('active', 'trial')`. |
| **4** | Validação de permissões de cadastro e Life | **CONFORME** | Pastor/Admin/Owner com acesso total; Líder restrito aos grupos sob sua responsabilidade. |
| **5** | Isolamento multi-tenant intransigente | **CONFORME** | `church_id` canônico da sessão vinculado a todas as consultas e inserts. |
| **6** | Validação dos campos oficiais de Pessoas | **CONFORME** | Validação de tamanho (150 chars), regex de e-mail e restrições de situação (`people_situation_check`). |
| **7** | Proteção contra duplicidades de e-mail | **CONFORME** | Checagem de existência prévia na congregação com mensagem orientando para "Pessoa Existente". |
| **8** | Idempotência e proteção contra concorrência | **CONFORME** | `pg_advisory_xact_lock` por e-mail/telefone e recuperação idempotente na janela de 60 segundos. |
| **9** | Rollback integral em falhas | **CONFORME** | Falhas na vinculação abortam a transação sem criar pessoa órfã em `public.people`. |
| **10** | Proteção de cadastros preexistentes | **CONFORME** | Bloqueia sobrescrita de pessoas cadastradas anteriormente fora da janela recente. |
| **11** | Row locks no grupo | **CONFORME** | `SELECT ... FROM public.lifes ... FOR UPDATE` serializa requisições concorrentes no grupo. |
| **12** | Compatibilidade com `life_members` | **CONFORME** | Gravação correta de `(life_id, person_id, role, joined_at)`. |
| **13** | Segurança de `SECURITY DEFINER` | **CONFORME** | Executa com privilégios de `postgres`, contornando RLS com validação interna estrita. |
| **14** | `search_path` restrito | **CONFORME** | `SET search_path = public, pg_temp;` previne ataques de busca de caminho. |
| **15** | Referências SQL qualificadas | **CONFORME** | Todas as tabelas qualificadas explicitamente como `public.<tabela>`. |
| **16** | Permissões `EXECUTE` mínimas | **CONFORME** | `REVOKE ALL FROM PUBLIC; REVOKE ALL FROM anon; GRANT TO authenticated, service_role`. |
| **17** | `church_id` confiável | **CONFORME** | Validado contra a associação do usuário (`v_executor_id`) em `church_memberships`. |
| **18** | Impossibilidade de mutação cross-tenant | **CONFORME** | Filtro obrigatório `WHERE id = p_life_id AND church_id = p_church_id`. |
| **19** | Rollback SQL seguro | **CONFORME** | Script de reversão limpo via `DROP FUNCTION IF EXISTS`. |
| **20** | Inexistência de impacto em outros módulos | **CONFORME** | Nenhuma alteração estrutural em tabelas, triggers ou rotinas de outros módulos. |

---

### 3. APLICAÇÃO CONTROLADA NO SUPABASE STAGING (ETAPA 3)

A procedure foi instalada com sucesso no Supabase Staging (`shdtswqrwrqyzrcvwcgu`):
- **Script Aplicado:** `supabase/proposed_rpc/202611060001_atomic_create_person_and_add_to_life.sql`
- **Assinatura Verificada:**
  ```sql
  create_person_and_add_to_life(
    p_life_id uuid,
    p_church_id uuid,
    p_full_name text,
    p_preferred_name text DEFAULT NULL,
    p_email text DEFAULT NULL,
    p_phone text DEFAULT NULL,
    p_situation text DEFAULT 'active',
    p_role text DEFAULT 'member',
    p_performed_by uuid DEFAULT NULL
  ) RETURNS jsonb
  ```
- **Proprietário:** `postgres`
- **Security Definer:** `true`
- **search_path:** `public, pg_temp`
- **ACL / Permissões:**
  `postgres=X/postgres, authenticated=X/postgres, service_role=X/postgres` (acesso de `anon` estritamente bloqueado).

---

### 4. PUBLICAÇÃO WEB STAGING (ETAPA 4)

- **Mecanismo:** Deploy isolado via `scripts/execute-isolated-deploy.mjs` com cópia limpa em `C:\Projetos\meu-chamado-staging-workdir`.
- **Preservação de Produção:** `.vercel/project.json` da raiz manteve intocado o vínculo com `meuchamado` (`prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H`).
- **Deployment ID:** `dpl_2h6T8fvdW58PDocoLGEMg75szvaG`
- **Status Vercel:** `READY` (alocado em `productionUrl: https://meuchamado-staging.vercel.app`)
- **Direct Preview URL:** `https://meuchamado-staging-ime9fqzmz-dan-albino.vercel.app`
- **Production Alias Ativo:** `https://meuchamado-staging.vercel.app`

#### Arquivos Publicados:
1. `src/app/lifes/actions.ts`: Invocação exclusiva da RPC `create_person_and_add_to_life` (sem fallbacks REST fragmentados).
2. `src/components/lifes/LifeMembersManagement.tsx`: Modal integrado com abas "Pessoa Existente" e "Cadastrar Nova Pessoa", suporte a papéis e atualização reativa do estado sem F5.
3. `src/components/layout/HeaderAuthActions.tsx` e `Header.tsx`: Cabeçalho inteligente simplificado, acessível e sem duplicidades.

---

### 5. MATRIZ DE TESTES E RESULTADOS (ETAPAS 2 E 5)

#### A. Testes Unitários e Estáticos
- **`tests/lifes-members.test.ts`**: 37 testes unitários (100% aprovados).
  - Inclui cenários de criação válida, papéis (`member`, `co_leader`, `host`), concorrência simulada, bloqueio RBAC para membros comuns, isolamento multi-tenant, duplicidade de e-mail e rollback integral contra registros órfãos.
- **`tests/smart-header.test.ts`**: 13 testes unitários (100% aprovados).
- **Tipagem TypeScript (`tsc --noEmit`)**: 0 erros.
- **Build de Produção (`next build` Turbopack)**: Compilado com sucesso em 34.7s; 18 rotas estáticas e 48 dinâmicas geradas sem erros.

#### B. Testes Online na Web Staging (`scripts/verify-staging-online-75-72-8.mjs`)
Executados 11 testes de integração online contra `https://meuchamado-staging.vercel.app`:
1. `✔ Confirmação do Deployment ID (dpl_2h6T8fvdW58PDocoLGEMg75szvaG) e status Ready`
2. `✔ Autenticação na Barreira de Homologação Staging (/api/preview-barrier)`
3. `✔ CSS compilado e Tailwind ativo no build remoto (>70KB)`
4. `✔ Rota /lifes protegida por autenticação (Redirect 307 para /entrar)`
5. `✔ Rota dinâmica /lifes/[id] protegida por autenticação (Redirect 307 para /entrar)`
6. `✔ Rota /painel protegida por autenticação (Redirect 307 para /entrar)`
7. `✔ Landing Page (/) e Cabeçalho com 'Entrar' e 'Fazer o teste' íntegros`
8. `✔ Blindagem de Supabase Produção: Endpoint ativo é Staging (shdtswqrwrqyzrcvwcgu)`
9. `✔ Confirmação das 4 Procedures Atômicas em public no Supabase Staging`
10. `✔ Confirmação de Permissões e Segurança da RPC create_person_and_add_to_life (sem anon)`
11. `✔ Preservação Absoluta de Produção Oficial (HTTP 200 em www.meuchamado.org)`

**Total:** 11/11 testes online aprovados com 100% de sucesso.  
**Salvaguarda Cumprida:** Nenhum registro fictício de teste foi criado no banco durante as verificações automatizadas.

#### C. Testes Não Executados e Limitações
- **Ambiente PostgreSQL descartável local (Docker):** Não disponível no ambiente host local. A validação transacional e concorrência foi atestada através de unit tests com mock estrito e pela auditoria formal de locks (`FOR UPDATE` + advisory locks) e schemas na instância remota de Staging.
- **Gravação de dados reais via automação:** Restrita por diretriz para preservar o banco de Staging; a homologação funcional fim a fim deve ser realizada manualmente pelo proprietário.

---

### 6. ESTADO DE PRODUÇÃO E RISCOS RESTANTES

- **Produção Oficial (`www.meuchamado.org`):** **100% INTOCADA**.
  - O projeto Supabase de Produção (`tzhtvtgzxlfdmeupcgpg`) permaneceu isolado.
  - O projeto Vercel `meuchamado` permaneceu intocado.
- **Riscos Restantes:**
  - Baixo risco em Staging: a procedure encontra-se instalada e ativa com locks transacionais completos. O único risco residual em caso de instabilidade de rede é a exibição de mensagem de erro amigável ao usuário, sem risco de corrupção ou órfãos no banco de dados.

---

### 7. PROCEDIMENTO DE RECUPERAÇÃO E ROLLBACK

Caso seja necessária a reversão da funcionalidade:

1. **Rollback da Procedure no Supabase Staging:**
   Executar no SQL Editor de Staging o script:
   `supabase/rollback/202611060001_atomic_create_person_and_add_to_life_rollback.sql`
   ```sql
   BEGIN;
   DROP FUNCTION IF EXISTS public.create_person_and_add_to_life(
       UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
   );
   COMMIT;
   ```
2. **Rollback do Deploy na Vercel:**
   No diretório de trabalho isolado ou via painel Vercel:
   `npx vercel rollback dpl_BeBWFokZhJb6Ez6vjG3FQqt9eewH` (deployment homologado do Pacote 75.72.4).

---

### 8. ROTEIRO DE HOMOLOGAÇÃO HUMANA

Para validar visualmente e operacionalmente na Web Staging:

1. Acessar `https://meuchamado-staging.vercel.app` e desbloquear com a senha da barreira Preview.
2. Fazer login como Pastor/Administrador (ou Líder responsável por um grupo).
3. Navegar até a lista de Pequenos Grupos (`/lifes`) e abrir os detalhes de um grupo.
4. Clicar no botão **"Adicionar Pessoas"** no topo da listagem de participantes.
5. No modal, selecionar a aba **"Cadastrar Nova Pessoa"**.
6. Preencher os dados:
   - **Nome Completo:** Ex.: *"Mariana dos Santos"*
   - **Nome Preferido (opcional):** *"Mari"*
   - **E-mail (opcional):** *"mariana.teste@igreja.com"*
   - **Telefone (opcional):** *"(11) 98888-1234"*
   - **Situação:** Selecionar *"Visitante"* ou *"Membro"*
   - **Função no Life:** Selecionar *"Participante"*, *"Auxiliar"* ou *"Anfitrião"*
7. Clicar em **"Cadastrar e Adicionar"**.
8. **Verificar os resultados esperados:**
   - O modal se fecha suavemente com mensagem de sucesso.
   - A pessoa aparece instantaneamente na lista de membros do grupo sem necessidade de F5.
   - Navegando para a página de **Pessoas** (`/pessoas`), a nova pessoa também consta cadastrada na congregação com `Origem: Life`.
