# MEU CHAMADO — PACOTE 75.73.6
## CORREÇÕES DE ESTABILIDADE E UX DA JORNADA PERSONALIZÁVEL

**Data de Execução:** 09 de Novembro de 2026  
**Ambiente de Homologação:** Web Staging (`meuchamado-staging.vercel.app`) / Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Deployment ID:** `dpl_CZdQDYxEeZLfgtwFNcfoqPRDqFL9` (Ready)  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch Ativa:** `fase2j-validada`  
**Produção:** `tzhtvtgzxlfdmeupcgpg` / `www.meuchamado.org` (100% Intocada e Preservada)  
**Mobile Android v10:** 100% Intocado e Preservado  
**Status da Homologação:** ✅ **100% APROVADO ONLINE (BANCO STAGING + VERCEL STAGING + 12 TESTES ONLINE VERIFICADOS)**

---

## 1. RESUMO EXECUTIVO E MISSÃO

O **Pacote 75.73.6** executou a correção integral e definitiva dos 3 pontos identificados durante a homologação da Jornada Personalizável por Igreja na Web Staging:

1. **Reordenação Atômica sem Violação de Constraint (Etapa 1):**
   - **Diagnóstico da Causa Raiz:** A procedure `reorder_church_journey_milestones` realizava um deslocamento temporário de posições multiplicando por `-1` (`SET position = -1 * (position + 1000)`), o que violava frontalmente a constraint da tabela `journey_milestones_position_check: CHECK (is_archived = true OR position > 0)` para etapas ativas (`is_archived = false`).
   - **Solução Canônica:** Foi implementada a migração `202611090001_fix_reorder_church_journey_milestones.sql`, substituindo o artifício negativo por um deslocamento estritamente positivo baseado em offset seguro: `v_offset = coalesce(max(position), 0) + 10000`. Isso garante que `position > 0` seja 100% satisfeito em todos os momentos, sem risco de colisão no índice único parcial `uq_journey_milestones_active_position`. A procedure também passou a validar duplicidade de IDs, contagem exata e pertencimento das etapas ao modelo antes de reordenar de forma contígua (1..N).

2. **Alinhamento Visual e Estabilidade da Jornada da Pessoa no Perfil 360° (Etapa 2):**
   - **Diagnóstico da Causa Raiz:** O componente `MilestoneActionButtons` retornava `null` para etapas concluídas, arquivadas ou para usuários somente-leitura, criando "buracos" que desalinhavam a régua visual. Além disso, títulos de etapas com números variados de linhas (1 a 3 linhas) empurravam os botões para baixo de forma assimétrica.
   - **Solução Implementada:** O componente `MilestoneActionButtons` foi refatorado para renderizar caixas de status padronizadas com altura uniforme de `h-8` (`32px`) para **todos** os estados da etapa (Concluído, Em andamento, Pendente, Via Teste Oficial de Dons, Arquivada e Bloqueada). No Perfil 360° (`src/app/pessoas/[id]/page.tsx`), foi implementada uma estrutura em régua com `min-h-[38px]` para títulos, `min-h-[22px]` para badges, separador visual superior `border-t border-[#122B4A]/5` e `overflow-x-auto` para visualização desktop e mobile/tablet perfeitamente responsiva e alinhada.

3. **Atualização Automática da Interface sem Exigência de F5 (Etapa 3):**
   - **Diagnóstico da Causa Raiz:** O componente `JourneyManagementClient.tsx` inicializava seu estado local via `useState(initialActive)` e `useState(initialArchived)`. Quando o App Router do Next.js executava `router.refresh()` após as Server Actions, o componente servidor trazia novos dados via SSR, mas o componente cliente ignorava as alterações de props por não possuir listeners reativos de sincronização.
   - **Solução Implementada:** Foram adicionados hooks `useEffect` observando `initialActive` e `initialArchived` para sincronizar o estado local com o SSR, somados a atualizações otimistas/locais imediatas nas ações de criação, edição, arquivamento e restauração. As Server Actions em `src/app/admin/jornada/actions.ts` também foram expandidas para revalidar `/painel`, `/pessoas` e `/central-pastoral`.

---

## 2. DIAGNÓSTICO E CORREÇÃO DA REORDENAÇÃO (ETAPA 1)

### 2.1. Causa Raiz Técnica
A tentativa anterior de evitar colisões no índice único parcial:
```sql
CREATE UNIQUE INDEX uq_journey_milestones_active_position 
ON public.journey_milestones (journey_model_id, position) 
WHERE (is_archived = false);
```
utilizava um deslocamento para valores negativos:
```sql
UPDATE public.journey_milestones
SET position = -1 * (position + 1000)
WHERE journey_model_id = p_model_id
  AND is_archived = false;
```
Porém, a constraint de integridade de linha:
```sql
ALTER TABLE public.journey_milestones ADD CONSTRAINT journey_milestones_position_check 
  CHECK (is_archived = true OR position > 0);
```
avalia cada linha atualizada antes do fim da declaração. Como `is_archived = false`, posições negativas disparavam a falha:
`new row for relation 'journey_milestones' violates check constraint 'journey_milestones_position_check'`.

### 2.2. Correção Canônica no PostgreSQL
Arquivo de migração: `supabase/proposed_migrations/202611090001_fix_reorder_church_journey_milestones.sql`.
```sql
  -- Calcular deslocamento estritamente positivo para não violar journey_milestones_position_check (> 0)
  -- e não colidir com uq_journey_milestones_active_position
  SELECT coalesce(max(position), 0) + 10000 INTO v_offset
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET position = position + v_offset
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Atribuir posições sequenciais ordinais 1..N na ordem de p_milestone_ids
  v_idx := 1;
  FOREACH v_mid IN ARRAY p_milestone_ids
  LOOP
    UPDATE public.journey_milestones
    SET position = v_idx,
        updated_at = now()
    WHERE id = v_mid
      AND journey_model_id = p_model_id
      AND is_archived = false;

    v_idx := v_idx + 1;
  END LOOP;
```

### 2.3. Validações de Entrada Adicionadas
- Verificação de lista vazia ou unielementar (`v_expected_count <= 1`): retorno imediato com sucesso sem mutação desnecessária.
- Verificação de IDs duplicados na lista fornecida (`count(DISTINCT m_id) <> v_expected_count`).
- Verificação de IDs alienígenas (`id = ANY(p_milestone_ids)` pertencentes estritamente às etapas ativas do modelo).
- Bloqueio concorrencial mantido com `SELECT ... FROM public.journey_models WHERE ... FOR UPDATE`.

---

## 3. ALINHAMENTO VISUAL NO PERFIL 360° (ETAPA 2)

### 3.1. Arquitetura das Caixas Inferiores
Em `src/app/pessoas/[id]/MilestoneActionButtons.tsx`, eliminou-se o retorno `null` vazio. Cada etapa exibe agora uma caixa visual com dimensões padronizadas:
- Altura: `h-8` (`32px`)
- Largura: `w-full` (Desktop: `max-w-[130px]`; Mobile: `w-32 sm:w-36`)
- Cantos arredondados: `rounded-lg`
- Tipografia: `text-[10px] font-bold`

### 3.2. Mapeamento Semântico de Estados
| Estado | Tipo de Caixa | Conteúdo Visual |
| :--- | :---: | :--- |
| **Concluído** | Badge | `✓ Concluído` (Verde esmeralda, border emerald-200) |
| **Em andamento (Líder/Gestor)** | Botão | `Concluir etapa` (Dourado/Gold, hover preenchido) |
| **Em andamento (Membro/Viewer)** | Badge | `Em andamento` (Âmbar com pulso luminoso) |
| **Pendente (Líder/Gestor)** | Botão | `Iniciar etapa` (Azul clássico/Bege suave) |
| **Pendente (Membro/Viewer)** | Badge | `Ainda não iniciado` (Cinza neutro com ícone de relógio) |
| **Teste de Dons (Regra P0)** | Badge | `Via Teste Oficial` (Roxo litúrgico com ícone de cadeado) |
| **Etapa Arquivada** | Badge | `Arquivada` (Cinza claro com ícone de arquivo) |
| **Bloqueada** | Badge | `Bloqueado` (Vermelho suave com escudo de proteção) |

### 3.3. Régua Alinhada no Perfil 360° (`src/app/pessoas/[id]/page.tsx`)
- Container superior com altura mínima de título: `min-h-[38px] flex items-center justify-center`.
- Container de badges com altura mínima: `min-h-[22px] flex items-center justify-center`.
- Separador e alinhador da caixa de ação: `mt-3 w-full pt-2 border-t border-[#122B4A]/5`.
- Suporte a rolagem horizontal suave no desktop (`hidden lg:flex overflow-x-auto pb-4 pt-1`) prevenindo esmagamento quando congregações configurarem mais de 10 etapas.

---

## 4. ATUALIZAÇÃO AUTOMÁTICA DA UI (ETAPA 3)

### 4.1. Sincronização Reativa em `JourneyManagementClient.tsx`
```tsx
  useEffect(() => {
    setActiveMilestones(initialActive);
  }, [initialActive]);

  useEffect(() => {
    setArchivedMilestones(initialArchived);
  }, [initialArchived]);
```

### 4.2. Mutação Local Imediata (Feedback de 0ms)
- **Criar etapa:** Cria placeholder local com ID retornado ou temporário e adiciona ao array `activeMilestones`. O modal é fechado imediatamente e `router.refresh()` sincroniza o SSR.
- **Editar etapa:** Atualiza os campos editados no array local `activeMilestones`, fecha o modal e executa `router.refresh()`.
- **Arquivar etapa:** Remove da lista ativa e insere no topo da lista arquivada com `is_archived = true` e `position = 0`.
- **Restaurar etapa:** Remove da lista arquivada e apende ao final da lista ativa.
- **Reordenar etapa:** Realiza o swap otimista imediato no array antes da requisição.

### 4.3. Revalidação Ampla nas Server Actions
Em `src/app/admin/jornada/actions.ts`:
- `revalidatePath("/admin/jornada")`
- `revalidatePath("/admin/journey")`
- `revalidatePath("/pessoas")`
- `revalidatePath("/central-pastoral")`
- `revalidatePath("/painel")`

---

## 5. HOMOLOGAÇÃO NO SUPABASE STAGING E WEB STAGING

### 5.1. Aplicação no Supabase Staging (`shdtswqrwrqyzrcvwcgu`)
A migração `202611090001_fix_reorder_church_journey_milestones.sql` foi aplicada via Supabase CLI.
- Verificação no catálogo `pg_proc`:
  - `has_v_offset = true`
  - `has_negative = false`
  - `prosecdef = true`
  - `proconfig = ["search_path=public, pg_temp"]`
  - `proacl = "{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}"` (Papel `anon` negado).

### 5.2. Publicação na Vercel Staging (`meuchamado-staging`)
- **Script:** `scripts/execute-isolated-deploy.mjs`
- **Workdir:** `C:\Projetos\meu-chamado-staging-workdir`
- **Deployment ID:** `dpl_CZdQDYxEeZLfgtwFNcfoqPRDqFL9`
- **Status:** `READY`
- **URL Canônica Staging:** `https://meuchamado-staging.vercel.app`

### 5.3. Validação Online Automatizada (`scripts/verify-staging-online-75-73-6.mjs`)
Todos os 12 testes foram executados com sucesso:
1. `✔ [OK] 1. Confirmação do Deployment ID (dpl_CZdQDYxEeZLfgtwFNcfoqPRDqFL9) e status Ready`
2. `✔ [OK] 2. Autenticação na Barreira de Homologação Staging (/api/preview-barrier)`
3. `✔ [OK] 3. CSS compilado e Tailwind ativo no build remoto (>70KB)`
4. `✔ [OK] 4. Rota /admin/jornada protegida por autenticação (Redirect 307 para /entrar)`
5. `✔ [OK] 5. Rota /painel protegida por autenticação (Redirect 307 para /entrar)`
6. `✔ [OK] 6. Rota /central-pastoral protegida por autenticação (Redirect 307 para /entrar)`
7. `✔ [OK] 7. Landing Page (/) com Cabeçalho e CTAs íntegros`
8. `✔ [OK] 8. Blindagem de Supabase Produção: Endpoint ativo é Staging (shdtswqrwrqyzrcvwcgu)`
9. `✔ [OK] 9. Confirmação da RPC reorder_church_journey_milestones corrigida (sem posições negativas)`
10. `✔ [OK] 10. Confirmação de Segurança (SECURITY DEFINER, search_path, anon negado) na RPC reorder`
11. `✔ [OK] 11. Preservação dos marcos existentes no modelo ativo da Teste Church (>= 10 marcos)`
12. `✔ [OK] 12. Preservação Absoluta de Produção Oficial (HTTP 200 em www.meuchamado.org)`

---

## 6. MATRIZ DE PRESERVAÇÃO E ISOLAMENTO

| Componente / Módulo | Status | Verificação |
| :--- | :---: | :--- |
| **Supabase Produção (`tzhtvtgzxlfdmeupcgpg`)** | 🛡️ INTOCADO | Zero conexões, zero migrações, zero alterações. |
| **Vercel Produção (`meuchamado` / `www.meuchamado.org`)** | 🛡️ INTOCADO | HTTP 200 confirmado, `project.json` raiz preservado. |
| **Mobile Android v10** | 🛡️ INTOCADO | Schemas e contratos mantidos integralmente. |
| **Regra P0 (Teste de Dons)** | 🛡️ INTOCADO | Conclusão manual bloqueada em todas as camadas. |
| **Supabase Staging (`shdtswqrwrqyzrcvwcgu`)** | ✅ ATIVADO | RPC `reorder_church_journey_milestones` corrigida. |
| **Web Staging (`meuchamado-staging.vercel.app`)** | ✅ ATIVADO | Deployment `dpl_CZdQDYxEeZLfgtwFNcfoqPRDqFL9` online e homologado. |
