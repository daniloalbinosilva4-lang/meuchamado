# MEU CHAMADO — PACOTE 75.72.7
## AUDITORIA DIRECIONADA DE PERSISTÊNCIA E ALTERAÇÕES REMOTAS

**Data de Execução:** 06/11/2026  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Ambiente Auditado (Modo Read-Only):**
- **Supabase Staging:** `shdtswqrwrqyzrcvwcgu`
- **Vercel Staging:** `meuchamado-staging` (`https://meuchamado-staging.vercel.app`)

**Ambientes Estritamente Preservados e Proibidos:**
- **Supabase Produção:** `tzhtvtgzxlfdmeupcgpg`
- **Vercel Produção:** `meuchamado`
- **Domínio Oficial de Produção:** `https://www.meuchamado.org`

---

### 1. OBJETIVO E ESCOPO DA AUDITORIA

Revisar a integridade da operação de cadastro de pessoa diretamente no Pequeno Grupo (Life) e auditar com precisão quais alterações remotas ocorreram nos ciclos anteriores (Pacotes 75.72.5 e 75.72.6), respondendo a quatro pontos fundamentais:

1. **Auditoria Remota Read-Only:** Quais procedures estão ativas no Supabase Staging, quais suas assinaturas, permissões, donos e SECURITY DEFINER, e se correspondem aos scripts propostos.
2. **Avaliação Crítica de Transacionalidade:** Análise da Server Action `createPersonAndAddToLifeAction`, riscos de inconsistência/órfãos e necessidade de procedure PostgreSQL.
3. **Solução Arquitetural Segura:** Preparação de script SQL atômico e rollback localmente, com refatoração da Server Action eliminando fallbacks não atômicos.
4. **Validação de Testes e Segurança:** Garantia de 100% de integridade com testes automatizados, TypeScript estrito e zero efeitos colaterais.

---

### 2. RELATÓRIO DA ETAPA 1 — ALTERAÇÕES REMOTAS NO STAGING (READ-ONLY)

A auditoria foi realizada via queries SQL diretas no catálogo do PostgreSQL (`information_schema.routines` e `pg_proc`) no projeto Supabase Staging (`shdtswqrwrqyzrcvwcgu`).

#### A. Procedures Identificadas no Staging
Durante o ciclo do Pacote 75.72.5/75.72.6, foram aplicadas exatamente **três procedures** no schema `public`:

| Procedure | Assinatura Canônica | Owner | Security Definer | Permissões Concedidas |
| :--- | :--- | :--- | :--- | :--- |
| `set_life_leader` | `(p_church_id uuid, p_life_id uuid, p_new_leader_person_id uuid, p_performed_by uuid DEFAULT NULL::uuid) -> jsonb` | `postgres` | `SIM` | `REVOKE FROM PUBLIC; GRANT TO authenticated, service_role` |
| `set_life_auxiliary` | `(p_church_id uuid, p_life_id uuid, p_auxiliary_person_id uuid, p_performed_by uuid DEFAULT NULL::uuid) -> jsonb` | `postgres` | `SIM` | `REVOKE FROM PUBLIC; GRANT TO authenticated, service_role` |
| `update_life_member_role` | `(p_church_id uuid, p_life_id uuid, p_person_id uuid, p_new_role text, p_performed_by uuid DEFAULT NULL::uuid) -> jsonb` | `postgres` | `SIM` | `REVOKE FROM PUBLIC; GRANT TO authenticated, service_role` |

#### B. Conformidade com os Scripts Preparados
- As 3 procedures coincidem 100% com o arquivo canônico preparado em:
  `supabase/proposed_rpc/202611050002_atomic_life_leadership_and_roles.sql`.
- O search path de todas as três funções está travado em `search_path = public, pg_temp`, eliminando riscos de search-path injection.
- A procedure `create_person_and_add_to_life` **NÃO** estava presente no banco remoto. Em 75.72.6, ela foi executada localmente através de chamadas REST sequenciais.

#### C. Inexistência de Alterações Adicionais Não Previstas
- Não foram criadas novas tabelas, views, triggers ou extensões.
- Nenhuma alteração estrutural (ALTER TABLE) ocorreu nas tabelas `public.lifes`, `public.life_members` ou `public.people`.
- As políticas de RLS pré-existentes permanecem idênticas.

#### D. Separação de Ambientes
- O ambiente de Produção (`tzhtvtgzxlfdmeupcgpg` / `www.meuchamado.org`) permanece **100% isolado e intocado**. Nenhuma conexão de escrita ou migração foi direcionada à Produção.

---

### 3. RELATÓRIO DA ETAPA 2 — ANÁLISE CRÍTICA DE `createPersonAndAddToLifeAction`

A inspeção detalhada da implementação do Pacote 75.72.6 revelou o seguinte diagnóstico:

1. **Gravações Parciais e Ausência de Transacionalidade:**
   - No formato anterior, a ação executava:
     1. `adminClient.from('people').insert(...)`
     2. `adminClient.from('life_members').insert(...)`
     3. (Opcional) `adminClient.from('lifes').update(...)` para registrar co-líder.
   - Entre essas três chamadas HTTP REST, **não havia transação PostgreSQL**.

2. **Risco de Registros Órfãos:**
   - Se a inserção da pessoa em `people` tivesse êxito, mas a inclusão em `life_members` falhasse (ex.: timeout de rede, violação de constraint no grupo ou desconexão transitória), a pessoa permanecia cadastrada em `people` sem qualquer associação ao grupo (registro órfão).

3. **Dupla Submissão e Cliques Repetidos:**
   - Caso um usuário clicasse repetidamente no botão "Cadastrar e Adicionar" para um contato sem e-mail (apenas nome e telefone), o sistema realizava múltiplos `inserts` independentes em `people`, gerando duplicatas indesejadas no cadastro geral da igreja.

4. **Multi-tenant e RBAC:**
   - A validação de congregação e papel era feita estritamente na camada TypeScript antes das chamadas REST. Embora funcional, confiar exclusivamente na aplicação para manter a integridade relacional entre congregação, pessoa e membro contraria o padrão canônico do Meu Chamado.

5. **Parecer de Engenharia:**
   - **A operação composta DEVE ser estritamente transacional via procedure PostgreSQL.** Gravações parciais não são sustentáveis para ambientes de produção com concorrência real.

---

### 4. RELATÓRIO DA ETAPA 3 — CORREÇÃO ARQUITETURAL LOCAL

Para resolver definitivamente as vulnerabilidades apontadas, foi desenvolvida a solução canônica no banco de dados, sem aplicação remota neste ciclo.

#### A. Script SQL Atômico Proposto
Arquivo: `supabase/proposed_rpc/202611060001_atomic_create_person_and_add_to_life.sql`
- **Assinatura:**
  ```sql
  create_person_and_add_to_life(
    p_church_id uuid,
    p_life_id uuid,
    p_full_name text,
    p_preferred_name text DEFAULT NULL,
    p_email text DEFAULT NULL,
    p_phone text DEFAULT NULL,
    p_situation text DEFAULT 'visitor',
    p_role text DEFAULT 'member',
    p_performed_by uuid DEFAULT NULL
  ) RETURNS jsonb
  ```
- **Garantias Implementadas:**
  1. **Transação Única:** Toda a operação ocorre em um bloco atômico no PostgreSQL (`BEGIN ... EXCEPTION ... END`). Se qualquer etapa falhar, o rollback é 100% automático e nenhuma pessoa órfã é criada.
  2. **Row-Level Lock:** Executa `SELECT id FROM public.lifes WHERE id = p_life_id AND church_id = p_church_id FOR UPDATE`, serializando acessos concorrentes ao mesmo grupo.
  3. **Segurança Anti-Spoofing & RBAC:**
     - Determina o executor canônico priorizando `auth.uid()`.
     - Verifica se o usuário é Pastor/Admin/Owner da igreja OU se é o Líder Titular/Auxiliar do grupo especificado.
  4. **Proteção Anti-Duplicidade de E-mail (Constraint 23505):**
     - Checa existência prévia de e-mail na mesma igreja antes do insert.
     - Retorna mensagem amigável instruindo o operador a selecionar a pessoa na aba "Pessoa Existente".
  5. **Idempotência Anti-Duplo Clique:**
     - Detecta se nos últimos 60 segundos uma pessoa com exatamente o mesmo nome completo e telefone já foi cadastrada e vinculada a esse mesmo grupo. Em caso afirmativo, recupera o vínculo com sucesso sem duplicar linhas.
  6. **Integridade de Liderança Auxiliar:**
     - Se o papel for `co_leader`, e o grupo estiver sem co-líder oficial, atualiza atomicamente `lifes.co_leader_person_id`.
  7. **Privilégios Mínimos:**
     - `REVOKE ALL ON FUNCTION public.create_person_and_add_to_life FROM PUBLIC;`
     - `GRANT EXECUTE ON FUNCTION public.create_person_and_add_to_life TO authenticated, service_role;`

#### B. Script de Rollback Seguro
Arquivo: `supabase/rollback/202611060001_atomic_create_person_and_add_to_life_rollback.sql`
- Remove a função de forma limpa e idempotente (`DROP FUNCTION IF EXISTS public.create_person_and_add_to_life(...)`), preservando todos os dados preexistentes.

#### C. Refatoração da Server Action
Arquivo: `src/app/lifes/actions.ts`
- `createPersonAndAddToLifeAction` foi adaptada para invocar estritamente `create_person_and_add_to_life` via RPC.
- **Eliminação de Fallback Parcial:** Não há mais fallback para chamadas REST fragmentadas. Se a procedure ainda não estiver instalada no servidor, o sistema retorna erro amigável orientando a aplicação pelo DBA, garantindo que o banco de dados nunca seja corrompido com registros parciais.

---

### 5. RELATÓRIO DA ETAPA 4 — TESTES AUTOMATIZADOS E CONFORMIDADE

Foi realizada a ampliação da suíte de testes com cobertura completa dos novos comportamentos transacionais.

#### A. Cobertura de Testes Unitários (`tests/lifes-members.test.ts`)
Foram testados 35 cenários específicos para gestão de membros e cadastro no Life:
- **Testes 1 a 13:** Inclusão e remoção segura de participantes, lotes, RBAC de líderes, preservação de `public.people`.
- **Testes 14 a 25:** Liderança, auxiliares e alteração de papéis via RPCs atômicas (Pacote 75.72.5).
- **Testes 26 a 35 (Novos):**
  - `26. createPersonAndAddToLifeAction cria nova pessoa e vincula atomicamente via RPC`
  - `27. createPersonAndAddToLifeAction vincula como Auxiliar (co_leader) via RPC`
  - `28. Multi-tenant: rejeita cadastro se grupo for de outra congregação`
  - `29. RBAC: líder do próprio grupo pode cadastrar; líder de outro grupo é bloqueado`
  - `30. Duplicidade de e-mail (Constraint 23505) orienta a usar 'Pessoa Existente'`
  - `31. Validação de campos obrigatórios e formatos inválidos`
  - `32. Erro amigável quando RPC de cadastro no Life não está disponível no servidor`
  - `33. Rollback integral: falha na vinculação não gera pessoa órfã`
  - `34. Proteção anti-dupla submissão (recuperação idempotente via RPC)`
  - `35. Compatibilidade com Perfil 360° e metadados de auditoria`

#### B. Cobertura de Testes do Cabeçalho Inteligente (`tests/smart-header.test.ts`)
- 13 testes unitários cobrindo todos os cenários de login, logout sem F5, eliminação de duplicidades e acessibilidade.

#### C. Resultado da Execução
```text
✔ Gestão de Participantes (13 testes) — 100% aprovados
✔ Liderança e Auxiliares (12 testes) — 100% aprovados
✔ Cadastro de Pessoas no Life (10 testes) — 100% aprovados
✔ Cabeçalho Inteligente (13 testes) — 100% aprovados

Total: 48 testes executados e aprovados (0 falhas)
Duração: 756ms
TypeScript: tsc --noEmit finalizado com 0 erros
```

---

### 6. MATRIZ DE ARQUIVOS E ROTEIRO OPERACIONAL

#### Arquivos Modificados / Criados:
1. `supabase/proposed_rpc/202611060001_atomic_create_person_and_add_to_life.sql` *(Novo — Script SQL atômico)*
2. `supabase/rollback/202611060001_atomic_create_person_and_add_to_life_rollback.sql` *(Novo — Script de reversão)*
3. `src/app/lifes/actions.ts` *(Modificado — Server Action delegando à RPC atômica)*
4. `tests/lifes-members.test.ts` *(Modificado — Suíte de testes atualizada com cenários 26-35)*
5. `docs/EXECUCAO_PACOTE_75_72_7.md` *(Novo — Este relatório de auditoria e conformidade)*

#### Roteiro para Aplicação Supervisionada Futura (Quando autorizada pelo Usuário):
1. Abrir o Supabase SQL Editor em Staging (`shdtswqrwrqyzrcvwcgu`).
2. Executar o script `supabase/proposed_rpc/202611060001_atomic_create_person_and_add_to_life.sql`.
3. Validar a presença e permissões da rotina via query:
   ```sql
   SELECT routine_name, routine_type, security_type
   FROM information_schema.routines
   WHERE routine_schema = 'public' AND routine_name = 'create_person_and_add_to_life';
   ```
4. Caso necessária reversão, executar `supabase/rollback/202611060001_atomic_create_person_and_add_to_life_rollback.sql`.

---

### 7. DECLARAÇÃO DE CONFORMIDADE E SALVAGUARDAS

- **Modo Exclusivamente Read-Only no Banco Remoto:** Respeitado integralmente. Nenhuma migração ou mutação foi realizada no Supabase Staging.
- **Deploy na Vercel:** NÃO executado.
- **Produção:** Intocada e preservada em isolamento absoluto.
- **Git:** Nenhum commit ou push foi efetuado.
- **Android v10:** Preservado sem modificações.
